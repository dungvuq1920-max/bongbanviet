const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const ExcelJS = require('exceljs');
const db = require('./db');
const articlePages = require('./article-pages');
const { publicArticlePath, slugify } = articlePages;
const seoPages = require('./seo-pages');
const newsImport = require('./news-import');
const crypto = require('crypto');

function loadLocalEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    const key = match[1];
    if (process.env[key] !== undefined) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

loadLocalEnvFile();

const app = express();
app.disable('x-powered-by');
// Railway injects PORT at runtime; local development uses the dedicated BBV port.
const PORT = Number(process.env.PORT) || 24680;
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : __dirname;
const PUBLIC_SITE_URL = (process.env.PUBLIC_SITE_URL || 'https://bongbanviet.com').replace(/\/+$/, '');
const IS_MANAGED_DEPLOY =
  !!(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PROJECT_ID || process.env.RENDER || process.env.FLY_APP_NAME);
const IS_LOCAL_DEV = process.env.BBV_LOCAL_DEV === '1' || (!IS_MANAGED_DEPLOY && process.env.NODE_ENV !== 'production');
const CORS_ALLOWED_ORIGINS = new Set([
  PUBLIC_SITE_URL,
  `http://localhost:${PORT}`,
  `http://127.0.0.1:${PORT}`,
  ...(process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean),
]);

function isAllowedRequestOrigin(req) {
  const origin = req.get('origin');
  return !origin || CORS_ALLOWED_ORIGINS.has(origin);
}

app.use(cors({
  origin(origin, callback) {
    if (!origin || CORS_ALLOWED_ORIGINS.has(origin)) return callback(null, true);
    return callback(null, false);
  },
}));
app.use(express.json({ limit: process.env.JSON_BODY_LIMIT || '5mb' }));
app.use((req, _res, next) => {
  if (req.body && ['POST', 'PUT'].includes(req.method) && /^\/api\/(products|combos|articles)(\/|$)/.test(req.path)) normalizeImageInput(req.body);
  next();
});
app.use((req, res, next) => {
  if (/^www\./i.test(req.hostname || '') && req.method === 'GET') return res.redirect(301, PUBLIC_SITE_URL + req.originalUrl);
  next();
});
app.use((req, res, next) => {
  if (isAllowedRequestOrigin(req)) return next();
  res.status(403).json({ error: 'Origin không được phép' });
});

// ─── Admin Auth ──────────────────────────────────────────────────────────────

const ADMIN_SESSION_HOURS = Math.max(1, Math.min(168, Number(process.env.ADMIN_SESSION_HOURS) || 24));
const loginAttempts = new Map();

function tokenHash(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function passwordHash(password, salt = crypto.randomBytes(16).toString('hex')) {
  return `${salt}:${crypto.scryptSync(String(password), salt, 64).toString('hex')}`;
}

function passwordMatches(password, stored) {
  if (!String(stored || '').startsWith('scrypt$')) return String(password) === String(stored || '');
  const [salt, expectedHex] = String(stored).slice(7).split(':');
  if (!salt || !expectedHex) return false;
  const actual = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function createAdminSession(hours = ADMIN_SESSION_HOURS) {
  const token = crypto.randomUUID() + crypto.randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + hours * 3600000).toISOString();
  db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').run(new Date().toISOString());
  db.prepare('INSERT INTO admin_sessions (token_hash,expires_at) VALUES (?,?)').run(tokenHash(token), expiresAt);
  return token;
}

function validAdminToken(token) {
  if (!token) return false;
  return !!db.prepare('SELECT 1 FROM admin_sessions WHERE token_hash=? AND expires_at>?').get(tokenHash(token), new Date().toISOString());
}

function hasAdminAccess(req) {
  const token = req.headers['x-admin-token'];
  return (IS_LOCAL_DEV && isLocalRequest(req) && isAllowedRequestOrigin(req)) || validAdminToken(token);
}

function getAdminPassword() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'admin_password'").get();
  return row ? row.value : (process.env.ADMIN_PASSWORD || 'admin');
}

function isDefaultPassword() {
  return !process.env.ADMIN_PASSWORD && !db.prepare("SELECT value FROM settings WHERE key = 'admin_password'").get();
}

function requireAuth(req, res, next) {
  if (hasAdminAccess(req)) return next();
  res.status(401).json({ error: 'Chưa đăng nhập' });
}

app.post('/api/admin/login', (req, res) => {
  if (IS_MANAGED_DEPLOY && isDefaultPassword()) {
    return res.status(503).json({ error: 'Admin chưa được cấu hình. Hãy đặt ADMIN_PASSWORD trong Railway Variables.' });
  }
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (loginAttempts.get(key) || []).filter(time => now - time < 15 * 60 * 1000);
  if (recent.length >= 10) return res.status(429).json({ error: 'Quá nhiều lần đăng nhập. Vui lòng thử lại sau.' });
  const password = String(req.body?.password || '');
  const stored = getAdminPassword();
  if (passwordMatches(password, stored)) {
    loginAttempts.delete(key);
    if (!String(stored).startsWith('scrypt$') && !isDefaultPassword()) {
      db.prepare("UPDATE settings SET value=?,updated_at=datetime('now') WHERE key='admin_password'").run(`scrypt$${passwordHash(password)}`);
    }
    // "remember": app lịch tập trên điện thoại của chủ shop giữ đăng nhập 30 ngày.
    const token = createAdminSession(req.body?.remember === true ? 24 * 30 : ADMIN_SESSION_HOURS);
    res.json({ token, firstLogin: isDefaultPassword() });
  } else {
    recent.push(now);
    loginAttempts.set(key, recent);
    res.status(401).json({ error: 'Sai mật khẩu' });
  }
});

app.get('/api/admin/verify', (req, res) => {
  if (hasAdminAccess(req)) {
    res.json({ ok: true, firstLogin: isDefaultPassword() });
  } else {
    res.status(401).json({ ok: false });
  }
});

app.post('/api/admin/change-password', requireAuth, (req, res) => {
  const { newPassword } = req.body;
  if (!newPassword || newPassword.length < 10) {
    return res.status(400).json({ error: 'Mật khẩu phải có ít nhất 10 ký tự' });
  }
  db.prepare(`INSERT INTO settings (key, value, updated_at) VALUES ('admin_password', ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`)
    .run(`scrypt$${passwordHash(newPassword)}`);
  const currentToken = req.headers['x-admin-token'];
  db.prepare('DELETE FROM admin_sessions WHERE token_hash<>?').run(tokenHash(currentToken));
  res.json({ ok: true });
});

app.post('/api/admin/logout', (req, res) => {
  const token = req.headers['x-admin-token'];
  if (token) db.prepare('DELETE FROM admin_sessions WHERE token_hash=?').run(tokenHash(token));
  res.json({ ok: true });
});

const immutableStaticOptions = {
  maxAge: '30d',
  immutable: true,
};
const uploadedImageStaticOptions = {
  maxAge: '1d',
  setHeaders(res) {
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
  },
};

// Serve uploaded images from persistent volume first
app.use('/images/optimized', express.static(path.join(__dirname, 'images', 'optimized'), immutableStaticOptions));
app.use('/images/products', express.static(path.join(DATA_DIR, 'images', 'products'), uploadedImageStaticOptions));
if (path.resolve(DATA_DIR) !== path.resolve(__dirname)) {
  app.use('/images/products', express.static(path.join(__dirname, 'images', 'products'), uploadedImageStaticOptions));
}
app.use('/images/banners', express.static(path.join(DATA_DIR, 'images', 'banners'), uploadedImageStaticOptions));
app.get('/images/products/:file', (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=60');
  res.status(404).end();
});
// Serve vandon order management page
app.get(['/vandon', '/vandon/'], (req, res) => {
  res.sendFile(path.join(__dirname, 'vandon', 'index.html'));
});
app.use('/vandon', express.static(path.join(__dirname, 'vandon')));

// ─── Lịch tập (app quản lý học viên) ─────────────────────────────────────────
// Dữ liệu học viên chỉ đọc/ghi khi đăng nhập admin. Mỗi lần ghi giữ lại bản cũ (tối đa 30 bản).
const LICHTAP_FILE = path.join(DATA_DIR, 'lichtap-data.json');
const LICHTAP_BACKUP_DIR = path.join(DATA_DIR, 'lichtap-backups');
function readLichtap() {
  try {
    const data = JSON.parse(fs.readFileSync(LICHTAP_FILE, 'utf8'));
    if (data && !data.updatedAt) data.updatedAt = Math.floor(fs.statSync(LICHTAP_FILE).mtimeMs);
    return data;
  } catch { return null; }
}
app.get('/api/lichtap', requireAuth, (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ data: readLichtap() });
});
app.post('/api/lichtap', requireAuth, (req, res) => {
  const data = req.body && req.body.data;
  if (!data || !Array.isArray(data.students)) return res.status(400).json({ error: 'Dữ liệu không hợp lệ' });
  const current = readLichtap();
  if (current && (+current.updatedAt || 0) > (+data.updatedAt || 0)) return res.status(409).json({ error: 'Đã có bản mới hơn', data: current });
  try {
    fs.mkdirSync(LICHTAP_BACKUP_DIR, { recursive: true });
    if (fs.existsSync(LICHTAP_FILE)) {
      fs.copyFileSync(LICHTAP_FILE, path.join(LICHTAP_BACKUP_DIR, `lichtap-${new Date().toISOString().replace(/[:.]/g, '-')}.json`));
      const old = fs.readdirSync(LICHTAP_BACKUP_DIR).filter(f => f.endsWith('.json')).sort();
      old.slice(0, Math.max(0, old.length - 30)).forEach(f => fs.unlinkSync(path.join(LICHTAP_BACKUP_DIR, f)));
    }
    const tmp = LICHTAP_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, LICHTAP_FILE);
    res.json({ ok: true, updatedAt: data.updatedAt });
  } catch (e) {
    res.status(500).json({ error: 'Lỗi lưu dữ liệu: ' + e.message });
  }
});
app.get(['/lichtap', '/lichtap/', '/lichtap/index.html'], (_req, res) => {
  let html = fs.readFileSync(path.join(__dirname, 'lichtap', 'index.html'), 'utf8');
  const clientId = JSON.stringify(process.env.GDRIVE_WEB_CLIENT_ID || '');
  html = html.replace('<head>', `<head><base href="/lichtap/"><meta name="robots" content="noindex, nofollow"><script>window.__GDRIVE_CLIENT_ID__=${clientId};</script>`);
  const gis = process.env.GDRIVE_WEB_CLIENT_ID ? '<script src="https://accounts.google.com/gsi/client" async defer></script>' : '';
  html = html.replace('</body>', `<script src="js/server-sync.js?v=1"></script>${gis}</body>`);
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(html);
});
app.use('/lichtap', express.static(path.join(__dirname, 'lichtap')));

function isLocalRequest(req) {
  const host = String(req.hostname || req.get('host') || '').split(':')[0].toLowerCase();
  return ['localhost', '127.0.0.1', '::1'].includes(host);
}

const CATALOG_ROUTE_PAGES = new Set(['cot-vot', 'mat-vot', 'bong', 'ban', 'do-thi-dau', 'do-cu']);
function publicProductPath(product) {
  const category = String(product?.category_slug || '').trim();
  const brand = String(product?.brand_slug || '').trim();
  const slug = String(product?.slug || '').trim();
  if (CATALOG_ROUTE_PAGES.has(category) && brand && brand !== 'khac' && slug) {
    return `/${encodeURIComponent(category)}/${encodeURIComponent(brand)}/${encodeURIComponent(slug)}`;
  }
  return `/san-pham.html?id=${encodeURIComponent(slug)}`;
}

const PUBLIC_PAGE_META = {
  'index.html': {
    title: 'BÓNG BÀN VIỆT | Dụng cụ bóng bàn chính hãng, tư vấn theo lối chơi',
    description: 'BÓNG BÀN VIỆT cung cấp cốt vợt, mặt vợt, bóng, bàn và combo vợt bóng bàn chính hãng. Tư vấn chọn dụng cụ theo trình độ, lối chơi và ngân sách.',
    image: '/images/optimized/banner-homepage-1600.webp',
  },
  'cot-vot.html': {
    title: 'Cốt vợt bóng bàn chính hãng | BÓNG BÀN VIỆT',
    description: 'Cốt vợt bóng bàn chính hãng Butterfly, Tibhar, Unrex, Yinhe. Tư vấn chọn cốt theo trình độ, lối chơi, ngân sách và cảm giác bóng.',
    image: '/images/optimized/banner-cot-vot-card.webp',
  },
  'mat-vot.html': {
    title: 'Mặt vợt bóng bàn chính hãng | BÓNG BÀN VIỆT',
    description: 'Mặt vợt bóng bàn chính hãng cho tấn công, kiểm soát, giật xoáy và phòng thủ. Tư vấn độ cứng, độ dày, speed, spin, control.',
    image: '/images/optimized/banner-mat-vot-card.webp',
  },
  'bong.html': {
    title: 'Bóng bóng bàn tập luyện và thi đấu | BÓNG BÀN VIỆT',
    description: 'Bóng bóng bàn tập luyện và thi đấu chính hãng, bóng 3 sao, bóng ITTF, hộp và thùng cho cá nhân, CLB, học viện.',
    image: '/images/optimized/banner-bong-card.webp',
  },
  'ban.html': {
    title: 'Bàn bóng bàn gia đình, CLB và thi đấu | BÓNG BÀN VIỆT',
    description: 'Bàn bóng bàn trong nhà, ngoài trời, bàn gia đình, CLB và thi đấu. Tư vấn độ dày mặt bàn, không gian đặt bàn và lắp đặt.',
    image: '/images/optimized/banner-ban-card.webp',
  },
  'do-thi-dau.html': {
    title: 'Đồ thi đấu bóng bàn | Giày, áo, quần, phụ kiện',
    description: 'Đồ thi đấu bóng bàn gồm giày, áo, quần, vớ và phụ kiện. Tư vấn trang bị phù hợp tập luyện, thi đấu phong trào và CLB.',
    image: '/images/optimized/banner-do-thi-dau-card.webp',
  },
  'combo-vot.html': {
    title: 'Combo vợt bóng bàn khuyên dùng theo trình độ | BÓNG BÀN VIỆT',
    description: 'Combo vợt bóng bàn gồm cốt, mặt thuận tay, mặt trái tay được gợi ý theo trình độ, lối chơi và ngân sách. Hỗ trợ lắp vợt.',
    image: '/images/optimized/banner-combo-vot-card.webp',
  },
  'do-cu.html': {
    title: 'Đồ bóng bàn đã qua sử dụng | BÓNG BÀN VIỆT',
    description: 'Đồ bóng bàn đã qua sử dụng được kiểm tra tình trạng, mô tả rõ ràng và tư vấn minh bạch trước khi mua.',
    image: '/images/optimized/banner-cot-vot-card.webp',
  },
  'tin-tuc.html': {
    title: 'Tin tức bóng bàn trong nước, quốc tế | BÓNG BÀN VIỆT',
    description: 'Tin tức bóng bàn cập nhật: kết quả giải đấu WTT, ITTF, tay vợt Việt Nam và thế giới, dụng cụ mới ra mắt. Mỗi bài đều ghi rõ nguồn.',
    image: '/images/optimized/banner-homepage-1600.webp',
  },
  'kien-thuc.html': {
    title: 'Kiến thức bóng bàn, hướng dẫn chọn vợt | BÓNG BÀN VIỆT',
    description: 'Kiến thức bóng bàn, hướng dẫn chọn cốt vợt, mặt vợt, combo, kỹ thuật tập luyện và kinh nghiệm thi đấu thực tế.',
    image: '/images/optimized/chia-se-kien-thuc-card.webp',
  },
  'huong-dan-mua-hang.html': {
    title: 'Hướng dẫn mua hàng tại BÓNG BÀN VIỆT',
    description: 'Hướng dẫn mua hàng, tư vấn sản phẩm, xác nhận đơn, giao hàng, COD, chuyển khoản và hỗ trợ sau mua tại BÓNG BÀN VIỆT.',
    image: '/logo_bongbanviet.png',
  },
  'chinh-sach-doi-tra.html': {
    title: 'Chính sách đổi trả và hoàn tiền | BÓNG BÀN VIỆT',
    description: 'Chính sách đổi trả, hoàn tiền, bảo hành và quy trình xử lý khi sản phẩm lỗi, giao sai hoặc hư hỏng vận chuyển.',
    image: '/logo_bongbanviet.png',
  },
  'lien-he.html': {
    title: 'Liên hệ BÓNG BÀN VIỆT | Tư vấn dụng cụ bóng bàn',
    description: 'Liên hệ BÓNG BÀN VIỆT tại 286 Nguyễn Xiển, Thanh Liệt, Hà Nội. Hotline và Zalo 096.1269.386 để được tư vấn dụng cụ bóng bàn.',
    image: '/logo_bongbanviet.png',
  },
  'san-pham.html': {
    title: 'Chi tiết sản phẩm bóng bàn | BÓNG BÀN VIỆT',
    description: 'Chi tiết sản phẩm bóng bàn tại BÓNG BÀN VIỆT. Xem thông số, hình ảnh và nhận tư vấn chọn dụng cụ phù hợp.',
    image: '/logo_bongbanviet.png',
  },
};

function escapeHtmlAttr(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function stripHtml(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function absolutePublicUrl(pathname = '/') {
  if (/^https?:\/\//i.test(pathname)) return pathname;
  return PUBLIC_SITE_URL + (String(pathname).startsWith('/') ? pathname : `/${pathname}`);
}

function upsertHeadTag(html, test, tag) {
  if (test.test(html)) return html;
  return html.replace(/<\/head>/i, `  ${tag}\n</head>`);
}

function metaForProductRequest(req) {
  const pathMatch = req.path.match(/^\/(cot-vot|mat-vot|bong|ban|do-thi-dau|do-cu)\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)(?:\.html)?$/);
  const slug = String(req.query.id || req.query.slug || pathMatch?.[3] || '').trim();
  if (!slug) return null;

  const product = db.prepare('SELECT * FROM products WHERE slug = ? OR id = ?').get(slug, slug);
  if (product) {
    const p = productRow(product);
    const description = stripHtml(p.description).slice(0, 158) || `${p.name} tại BÓNG BÀN VIỆT. Tư vấn thông số, giá và cách phối đồ phù hợp.`;
    return {
      title: `${p.name} | BÓNG BÀN VIỆT`,
      description,
      image: p.images?.[0] || '/logo_bongbanviet.png',
      canonicalPath: publicProductPath(p),
      type: 'product',
    };
  }

  const combo = db.prepare('SELECT * FROM combos WHERE slug = ? OR id = ?').get(slug, slug);
  if (combo) {
    const description = stripHtml(combo.description).slice(0, 158) || `${combo.name}: combo cốt vợt và mặt vợt được tư vấn theo trình độ tại BÓNG BÀN VIỆT.`;
    const images = parseJSON(combo.images, []);
    return {
      title: `${combo.name} | Combo vợt BÓNG BÀN VIỆT`,
      description,
      image: images[0] || '/images/optimized/banner-combo-vot-card.webp',
      canonicalPath: `/san-pham.html?id=${encodeURIComponent(combo.slug)}`,
      type: 'product',
    };
  }
  return null;
}

function injectSeoMeta(html, req, filePath, metaName, pageMeta) {
  const fileName = metaName || path.basename(filePath);
  const baseMeta = PUBLIC_PAGE_META[fileName] || {};
  const productMeta = fileName === 'san-pham.html' ? metaForProductRequest(req) : null;
  const meta = { ...baseMeta, ...productMeta, ...pageMeta };
  if (!meta.title && !meta.description) return html;

  const catalogMatch = req.path.match(/^\/(cot-vot|mat-vot|bong|ban|do-thi-dau|do-cu)\/([A-Za-z0-9_-]+)(?:\.html)?$/);
  const canonicalPath = meta.canonicalPath || (catalogMatch ? req.path : (fileName === 'index.html' ? '/' : `/${fileName}`));
  const canonical = absolutePublicUrl(canonicalPath);
  const image = absolutePublicUrl(meta.image || '/logo_bongbanviet.png');
  const title = meta.title || baseMeta.title || 'BÓNG BÀN VIỆT';
  const description = meta.description || baseMeta.description || '';

  html = html.replace(/src=(["'])logo_bongbanviet\.png\1/g, 'src=$1/logo_bongbanviet.png$1');
  html = html.replace(/href=(["'])\/favicon\.png\1/g, 'href=$1/images/optimized/favicon-96.png$1');
  html = html.replace(/href=(["'])\/?favicon\.png\1/g, 'href=$1/images/optimized/favicon-96.png$1');
  if (/<title>.*?<\/title>/is.test(html)) {
    html = html.replace(/<title>.*?<\/title>/is, `<title>${escapeHtmlAttr(title)}</title>`);
  } else {
    html = upsertHeadTag(html, /<title>/i, `<title>${escapeHtmlAttr(title)}</title>`);
  }

  if (/<meta\s+name=["']description["'][^>]*>/i.test(html)) {
    html = html.replace(/<meta\s+name=["']description["'][^>]*>/i,
      `<meta name="description" content="${escapeHtmlAttr(description)}">`);
  } else if (description) {
    html = upsertHeadTag(html, /<meta\s+name=["']description["']/i,
      `<meta name="description" content="${escapeHtmlAttr(description)}">`);
  }

  if (/<link\s+rel=["']canonical["'][^>]*>/i.test(html)) {
    html = html.replace(/<link\s+rel=["']canonical["'][^>]*>/i,
      `<link rel="canonical" href="${escapeHtmlAttr(canonical)}">`);
  } else {
    html = upsertHeadTag(html, /<link\s+rel=["']canonical["']/i,
      `<link rel="canonical" href="${escapeHtmlAttr(canonical)}">`);
  }

  const ogTags = [
    ['og:type', meta.type || 'website'],
    ['og:title', title],
    ['og:description', description],
    ['og:url', canonical],
    ['og:image', image],
    ['twitter:card', 'summary_large_image'],
    ['twitter:title', title],
    ['twitter:description', description],
    ['twitter:image', image],
  ];
  for (const [property, content] of ogTags) {
    if (!content) continue;
    const attr = property.startsWith('twitter:') ? 'name' : 'property';
    const re = new RegExp(`<meta\\s+${attr}=["']${property.replace(/[-/:]/g, '\\$&')}["'][^>]*>`, 'i');
    const tag = `<meta ${attr}="${property}" content="${escapeHtmlAttr(content)}">`;
    html = re.test(html) ? html.replace(re, tag) : upsertHeadTag(html, re, tag);
  }

  return html;
}

function sendThemedHtml(req, res, filePath, metaName, pageMeta, fill) {
  let html = fs.readFileSync(filePath, 'utf8');
  if (html.includes('data-bbv-shell')) {
    html = seoPages.shell(html, req.path);
    // Giao diện 2026: tự quản CSS/JS, không chèn theme cũ hay giỏ hàng.
    html = injectSeoMeta(html, req, filePath, metaName, pageMeta);
    if (fill) html = fill(html);
    res.setHeader('Cache-Control', IS_LOCAL_DEV ? 'no-store' : 'public, max-age=60, stale-while-revalidate=600');
    return res.type('html').send(html);
  }
  // Trang nội bộ (admin…): không cache, không chèn gì thêm.
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(html);
}

function sitemapUrl(pathname, priority = '0.7', changefreq = 'weekly', lastmod = '') {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(String(lastmod || ''))?.[0];
  return `  <url><loc>${escapeHtmlAttr(absolutePublicUrl(pathname))}</loc>${day ? `<lastmod>${day}</lastmod>` : ''}<changefreq>${changefreq}</changefreq><priority>${priority}</priority></url>`;
}

// ─── Bài kiến thức: mỗi bài một trang ─────────────────────────────────────────
const seo = seoPages(db, { productRow, publicProductPath, absolutePublicUrl, articlesFor: (terms, n) => articles.articlesFor(terms, n) });

// Thẻ sản phẩm cho bài viết: tên sản phẩm xuất hiện nguyên vẹn trong bài. Tên ngắn hoặc trùng từ thường gặp thì bỏ qua.
function productsFor(text) {
  const hay = ` ${seoPages.fold(text).replace(/[^a-z0-9]+/g, ' ')} `;
  return db.prepare('SELECT * FROM products WHERE in_stock=1').all()
    .map(r => ({ r, key: seoPages.fold(r.name).replace(/[^a-z0-9]+/g, ' ').trim() }))
    .filter(x => x.key.length >= 7 && hay.includes(` ${x.key} `))
    .sort((a, b) => b.key.length - a.key.length).slice(0, 4).map(x => seo.card(productRow(x.r)));
}

const articles = articlePages(app, db, {
  absolutePublicUrl,
  productsFor,
  sendPage: (req, res, filePath, pageMeta, fill) => sendThemedHtml(req, res, filePath, undefined, pageMeta, fill),
});

app.get(['/kien-thuc', '/kien-thuc.html'], (req, res) => {
  sendThemedHtml(req, res, path.join(__dirname, 'kien-thuc.html'), undefined, undefined,
    html => html.replace('<!--KL-LIST-->', () => articles.listHtml()));
});

newsImport.run(db, __dirname);
newsImport.keyRoute(app);

app.get('/robots.txt', (_req, res) => {
  res.type('text/plain').send([
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin.html',
    'Disallow: /vandon/',
    'Disallow: /lichtap/',
    'Disallow: /admin-don-hang.html',
    `Sitemap: ${absolutePublicUrl('/sitemap.xml')}`,
    `Sitemap: ${absolutePublicUrl('/sitemap-tin-tuc.xml')}`,
    '',
  ].join('\n'));
});

// Mọi địa chỉ công khai: [đường dẫn, ngày sửa, độ ưu tiên, nhịp đổi]. Dùng cho sitemap và IndexNow.
function sitemapEntries() {
  const publicPages = [
    ['/', '1.0', 'daily'],
    ['/cot-vot.html', '0.9', 'daily'],
    ['/mat-vot.html', '0.9', 'daily'],
    ['/bong.html', '0.8', 'weekly'],
    ['/ban.html', '0.8', 'weekly'],
    ['/do-thi-dau.html', '0.8', 'weekly'],
    ['/combo-vot.html', '0.8', 'weekly'],
    ['/do-cu.html', '0.6', 'weekly'],
    ['/tin-tuc.html', '0.8', 'daily'],
    ['/kien-thuc.html', '0.8', 'daily'],
    ['/huong-dan-mua-hang.html', '0.6', 'monthly'],
    ['/chinh-sach-doi-tra.html', '0.5', 'monthly'],
    ['/lien-he.html', '0.7', 'monthly'],
  ];
  const urls = publicPages.map(([pathname, priority, changefreq]) => [pathname, '', priority, changefreq]);

  for (const [pathname, mod, news] of articles.sitemapPages()) urls.push([pathname, mod, news ? '0.7' : '0.6', 'monthly']);

  const catalogBrands = db.prepare(`
    SELECT DISTINCT category_slug, brand_slug
    FROM products
    WHERE in_stock=1
      AND category_slug IS NOT NULL
      AND brand_slug IS NOT NULL
      AND TRIM(brand_slug) <> ''
  `).all();
  for (const row of catalogBrands) {
    const category = String(row.category_slug || '').trim();
    const brand = String(row.brand_slug || '').trim();
    if (CATALOG_ROUTE_PAGES.has(category) && brand) {
      urls.push([`/${category}/${encodeURIComponent(brand)}.html`, '', '0.75', 'weekly']);
    }
  }

  const products = db.prepare(`SELECT slug, category_slug, brand_slug, updated_at FROM products WHERE in_stock=1 ORDER BY updated_at DESC LIMIT 1000`).all();
  for (const product of products) {
    urls.push([publicProductPath(product), product.updated_at, '0.7', 'weekly']);
  }

  const combos = db.prepare(`SELECT slug FROM combos WHERE in_stock=1 ORDER BY sort_order ASC LIMIT 100`).all();
  for (const combo of combos) {
    urls.push([`/san-pham.html?id=${encodeURIComponent(combo.slug)}`, '', '0.6', 'weekly']);
  }
  return urls;
}

app.get('/sitemap.xml', (_req, res) => {
  const urls = sitemapEntries().map(([pathname, mod, priority, changefreq]) => sitemapUrl(pathname, priority, changefreq, mod));

  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
});

// Địa chỉ của web đời cũ vẫn còn trên công cụ tìm kiếm
app.get('/index.aspx', (req, res) => {
  const page = String(req.query.page || '');
  res.redirect(301, String(req.query.cid) === '4' ? '/cot-vot.html' : page === 'xem-tin' ? '/tin-tuc.html' : '/');
});
app.get('/index.html', (_req, res) => res.redirect(301, '/'));
app.get(/^\/(cot-vot|mat-vot|bong|ban|do-thi-dau|do-cu)(\/[A-Za-z0-9_-]+)?\/index\.html$/, (req, res) => res.redirect(301, `/${req.params[0]}${req.params[1] || ''}.html`));

app.get('/', (req, res) => {
  sendThemedHtml(req, res, path.join(__dirname, 'index.html'), undefined, undefined, html => {
    const news = articles.latestNews(3);
    return html.replace('</head>', () => `  ${seo.homeLd()}\n</head>`)
      .replace('<!--HOME-NEWS-->', () => (news.length ? `<section class="dm-sheet dm-sheet--white dm-news" aria-labelledby="news-title"><div class="wrap"><div class="dm-head dm-head--split"><div><p class="dm-label">Tin tức</p><h2 id="news-title">Bóng bàn tuần này</h2></div><a class="btn btn--ghost" href="/tin-tuc.html">Xem tất cả tin</a></div><div class="ngrid">${news.map(a => articles.newsCard(a).replace(/h2>/g, 'h3>')).join('')}</div></div></section>` : ''))
      .replace('<!--KT-LIST-->', () => articles.homeList(5));
  });
});
app.get(['/lien-he', '/lien-he.html'], (req, res) => {
  sendThemedHtml(req, res, path.join(__dirname, 'lien-he.html'), undefined, undefined, html => html.replace('</head>', () => `  ${seo.contactLd()}\n</head>`));
});

function notFoundPage(req, res) {
  res.status(404);
  sendThemedHtml(req, res, path.join(__dirname, 'templates', '404.html'), undefined, { title: 'Không tìm thấy trang | BÓNG BÀN VIỆT', canonicalPath: req.path });
}

function sendProduct(req, res, slug) {
  const row = db.prepare('SELECT * FROM products WHERE slug = ? OR id = ?').get(slug, slug);
  if (!row) return notFoundPage(req, res);
  const p = productRow(row), url = publicProductPath(p);
  // Một sản phẩm chỉ có một địa chỉ; giữ lại tham số quảng cáo (utm…) nếu có
  if (req.path !== url && url.startsWith('/san-pham') === false) {
    const q = new URLSearchParams(req.query); q.delete('id'); q.delete('slug');
    return res.redirect(301, url + (q.size ? `?${q}` : ''));
  }
  sendThemedHtml(req, res, path.join(__dirname, 'san-pham.html'), undefined, seo.productMeta(p), html => seo.fillProduct(html, p));
}
app.get(['/san-pham', '/san-pham.html'], (req, res) => {
  const slug = String(req.query.id || req.query.slug || '').trim();
  if (!slug) return res.redirect(301, '/');
  if (db.prepare('SELECT 1 FROM combos WHERE slug = ? OR id = ?').get(slug, slug)) {
    const combo = comboRowAsProduct(db.prepare('SELECT * FROM combos WHERE slug = ? OR id = ?').get(slug, slug));
    return sendThemedHtml(req, res, path.join(__dirname, 'san-pham.html'), undefined, undefined, html => seo.fillProduct(html, combo));
  }
  sendProduct(req, res, slug);
});

// Bản thử trang chủ cũ đã thành trang chủ chính thức
app.get(['/demo', '/demo.html'], (_req, res) => res.redirect(301, '/'));

// Trang chi tiết sản phẩm: /{danh-muc}/{hang}/{slug}
app.get(/^\/(cot-vot|mat-vot|bong|ban|do-thi-dau|do-cu)\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)(?:\.html)?$/, (req, res) => sendProduct(req, res, req.params[2]));

// Trang danh mục (một template cho mọi danh mục): /cot-vot.html, /cot-vot/butterfly.html
app.get(/^\/(cot-vot|mat-vot|bong|ban|do-thi-dau|do-cu|combo-vot)(?:\/([A-Za-z0-9_-]+))?(?:\.html)?$/, (req, res) => {
  const view = seo.category(req.params[0], req.params[1]);
  if (!view) return notFoundPage(req, res);
  const url = `/${req.params[0]}${req.params[1] ? '/' + req.params[1] : ''}.html`;
  sendThemedHtml(req, res, path.join(__dirname, 'danh-muc.html'), `${req.params[0]}.html`, { ...view.meta, canonicalPath: url }, html => seo.fillCategory(html, view));
});

app.get(/^\/[A-Za-z0-9_-]+(?:\.html)?$/, (req, res, next) => {
  const rawName = req.path.slice(1);
  const htmlName = rawName.toLowerCase().endsWith('.html') ? rawName : `${rawName}.html`;
  const filePath = path.join(__dirname, htmlName);
  if (!filePath.startsWith(__dirname) || !fs.existsSync(filePath)) return next();
  sendThemedHtml(req, res, filePath);
});

// Chỉ phục vụ thư mục tài nguyên công khai. KHÔNG serve cả thư mục gốc
// (tránh lộ server.js, *.json chứa API key, dữ liệu học viên, log…).
const staticOptions = {
  setHeaders(res, filePath) {
    if (IS_LOCAL_DEV && /\.(?:css|js|html)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-store');
    } else if (/\.(?:css|js|webp|png|jpe?g|svg|ico|woff2?)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=2592000');
    }
  },
};
for (const dir of ['css', 'js', 'vendor', 'images']) {
  app.use(`/${dir}`, express.static(path.join(__dirname, dir), staticOptions));
}
// Ảnh/icon nằm ở thư mục gốc (logo, favicon)
app.get(/^\/[A-Za-z0-9_.-]+\.(?:png|jpe?g|webp|ico|svg)$/i, (req, res, next) => {
  const filePath = path.join(__dirname, path.basename(req.path));
  if (!fs.existsSync(filePath)) return next();
  res.setHeader('Cache-Control', 'public, max-age=604800');
  res.sendFile(filePath);
});

// ─── Chatbot (kho tri thức + API chat) ───────────────────────────────────────
const chatbot = require('./chatbot')(app, db, { requireAuth, publicProductPath, PUBLIC_SITE_URL, ROOT_DIR: __dirname, resolveImage: resolveProductImage });

// ─── Chuẩn hoá ảnh sản phẩm ─────────────────────────────────────────────────
require('./image-tools')(app, db, { requireAuth, DATA_DIR, ROOT_DIR: __dirname, PUBLIC_SITE_URL, IS_MANAGED_DEPLOY, resolveImage: resolveProductImage,
  autoBatch: process.env.IMAGE_AUTO_BATCH !== '0', onBatchDone: () => chatbot.syncFromDb() });

// ─── Image Upload Setup ──────────────────────────────────────────────────────

const imgDir = path.join(DATA_DIR, 'images', 'products');
fs.mkdirSync(imgDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, imgDir),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + ext);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (/^image\//i.test(file.mimetype)) cb(null, true);
    else cb(new Error('Chỉ chấp nhận file ảnh'));
  },
});

app.post('/api/upload', requireAuth, upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Không có file' });
  res.json({ path: '/images/products/' + req.file.filename });
});

// ─── Helpers ────────────────────────────────────────────────────────────────

// Bỏ dấu tiếng Việt để tìm kiếm: "Bàn Unrex" → "ban unrex"
function foldVi(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
}
const BRAND_SEARCH = { butterfly: 'Butterfly', tibhar: 'Tibhar', unrex: 'Unrex', yinhe: 'Yinhe', dhs: 'DHS', dawei: 'Dawei', palio: 'Palio', avx: 'AVX' };
const CATEGORY_SEARCH = {
  'cot-vot': 'cốt vợt cot vot', 'mat-vot': 'mặt vợt mat vot', bong: 'bóng', ban: 'bàn',
  'do-thi-dau': 'đồ thi đấu', 'do-cu': 'đồ cũ', 'combo-vot': 'combo',
};

function parseJSON(val, fallback) {
  if (val !== null && typeof val === 'object') return val;
  try { return JSON.parse(val); } catch { return fallback; }
}

function publicImageExists(src) {
  if (!src) return false;
  const value = String(src).trim();
  if (/^https?:\/\//i.test(value)) return true;
  if (!value.startsWith('/images/')) return true;
  const normalized = value.replace(/[?#].*$/, '').replace(/^\/+/, '').replace(/[\\/]+/g, path.sep);
  const candidates = [
    path.join(DATA_DIR, normalized),
    path.join(__dirname, normalized),
  ];
  return candidates.some((candidate) => fs.existsSync(candidate));
}

function filterExistingImages(images) {
  if (!Array.isArray(images)) return [];
  return images.map(resolveProductImage).filter(Boolean);
}

function resolveProductImage(src) {
  if (!src) return '';
  if (publicImageExists(src)) return src;
  const value = String(src).trim();
  // Uploaded assets live on the Railway Volume. Local development can reuse
  // the shop's own production asset when that upload is not checked into Git.
  if (!IS_MANAGED_DEPLOY && value.startsWith('/images/products/')) {
    return `${PUBLIC_SITE_URL}${value}`;
  }
  return '';
}

function localImagePath(src) {
  const v = String(src || '').trim();
  return v.startsWith(PUBLIC_SITE_URL + '/images/') ? v.slice(PUBLIC_SITE_URL.length) : v;
}
function normalizeImageInput(body) {
  if (!body || typeof body !== 'object') return body;
  if (Array.isArray(body.images)) body.images = body.images.map(localImagePath).filter(Boolean);
  if (Array.isArray(body.variants)) body.variants = body.variants.map(v => (v && v.image ? { ...v, image: localImagePath(v.image) } : v));
  if (typeof body.cover_image === 'string') body.cover_image = localImagePath(body.cover_image);
  return body;
}

function productRow(row) {
  if (!row) return null;
  const images = filterExistingImages(parseJSON(row.images, []));
  const variants = parseJSON(row.variants, []).map((variant) => {
    if (!variant || typeof variant !== 'object') return variant;
    if (!variant.image) return variant;
    const resolvedImage = resolveProductImage(variant.image);
    if (resolvedImage) return { ...variant, image: resolvedImage };
    const { image: _brokenImage, ...withoutBrokenImage } = variant;
    return withoutBrokenImage;
  });
  return {
    ...row,
    specs: parseJSON(row.specs, {}),
    images,
    variants,
    featured: !!row.featured,
    in_stock: row.in_stock !== 0,
  };
}

function comboRowAsProduct(row) {
  if (!row) return null;
  const images = filterExistingImages(parseJSON(row.images, []));
  const specs = {
    'Trình độ': row.level,
    'Cốt vợt': row.blade || 'Tư vấn theo tay đánh',
    'Mặt thuận tay': row.rubber_fh || 'Tư vấn theo lối chơi',
    'Mặt trái tay': row.rubber_bh || 'Tư vấn theo lối chơi',
  };
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category_slug: 'combo-vot',
    brand_slug: '',
    gear_subcategory: row.level,
    description: row.description || '',
    specs,
    images,
    featured: true,
    condition: 'new',
    badge: row.badge || 'Khuyên dùng',
    sort_order: row.sort_order || 0,
    price: row.price || '',
    in_stock: row.in_stock !== 0,
    variants: [],
    created_at: '',
    updated_at: '',
  };
}

function ensureDefaultCombos() {
  const count = db.prepare('SELECT COUNT(*) as c FROM combos').get().c;
  if (count > 0) return;
  const now = Date.now().toString(36);
  const combos = [
    {
      id: `combo-${now}-beginner`,
      slug: 'combo-beginner-control',
      name: 'Combo Beginner Control',
      level: 'beginner',
      blade: 'Cốt 5 lớp gỗ all-round',
      rubber_fh: 'Mặt bám xoáy mềm vừa',
      rubber_bh: 'Mặt kiểm soát dễ chặn',
      description: 'Combo khởi điểm cho người mới chơi cần cảm giác bóng rõ, dễ kiểm soát lực và học kỹ thuật nền tảng. Phù hợp tập giao bóng, gò, đôi công và giật cơ bản.',
      images: JSON.stringify(['/images/optimized/banner-combo-vot-card.webp']),
      badge: 'Dễ chơi',
      sort_order: 1,
      price: 'từ 950.000',
      in_stock: 1,
    },
    {
      id: `combo-${now}-loop`,
      slug: 'combo-allround-loop',
      name: 'Combo All-round Loop',
      level: 'intermediate',
      blade: 'Cốt all-round/offensive có độ flex',
      rubber_fh: 'Mặt thuận tay bám xoáy 47°',
      rubber_bh: 'Mặt trái tay cân bằng 45°',
      description: 'Combo cân bằng cho người chơi phong trào đã đánh đều hai càng, muốn tăng chất lượng topspin nhưng vẫn giữ độ an toàn khi vào trận.',
      images: JSON.stringify(['/images/optimized/banner-combo-vot-card.webp']),
      badge: 'Bán chạy',
      sort_order: 2,
      price: 'từ 1.650.000',
      in_stock: 1,
    },
    {
      id: `combo-${now}-offensive`,
      slug: 'combo-offensive-carbon',
      name: 'Combo Offensive Carbon',
      level: 'advanced',
      blade: 'Cốt carbon tấn công',
      rubber_fh: 'Mặt tốc độ cao, xoáy mạnh',
      rubber_bh: 'Mặt nảy nhanh, dễ phản công',
      description: 'Combo cho người chơi đã có lực tay và timing tốt, cần tốc độ cao hơn trong đôi công, giật bóng xa bàn và kết thúc điểm.',
      images: JSON.stringify(['/images/optimized/banner-combo-vot-card.webp']),
      badge: 'Tấn công',
      sort_order: 3,
      price: 'từ 2.500.000',
      in_stock: 1,
    },
    {
      id: `combo-${now}-coach`,
      slug: 'combo-club-coach',
      name: 'Combo Club & Coach',
      level: 'pro',
      blade: 'Cấu hình theo giáo án/CLB',
      rubber_fh: 'Tùy biến theo lối chơi học viên',
      rubber_bh: 'Tùy biến theo bài tập',
      description: 'Combo tư vấn riêng cho HLV, CLB và học viện cần cấu hình đồng bộ theo nhóm trình độ, ngân sách và mục tiêu huấn luyện.',
      images: JSON.stringify(['/images/optimized/banner-combo-vot-card.webp']),
      badge: 'Tư vấn riêng',
      sort_order: 4,
      price: 'Liên hệ',
      in_stock: 1,
    },
  ];
  const stmt = db.prepare(`INSERT OR IGNORE INTO combos
    (id, slug, name, level, blade, rubber_fh, rubber_bh, description, images, badge, sort_order, price, in_stock)
    VALUES (@id, @slug, @name, @level, @blade, @rubber_fh, @rubber_bh, @description, @images, @badge, @sort_order, @price, @in_stock)`);
  const tx = db.transaction((rows) => rows.forEach((row) => stmt.run(row)));
  tx(combos);
}

ensureDefaultCombos();

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// ─── Categories ─────────────────────────────────────────────────────────────

app.get('/api/categories', (req, res) => {
  const rows = db.prepare('SELECT * FROM categories ORDER BY sort_order').all();
  res.json(rows);
});

// ─── Brands ─────────────────────────────────────────────────────────────────

app.get('/api/brands', (req, res) => {
  const rows = db.prepare('SELECT * FROM brands ORDER BY sort_order').all();
  res.json(rows);
});

// ─── Products ───────────────────────────────────────────────────────────────

app.get('/api/products', (req, res) => {
  const { category, brand, featured, condition, gear_subcategory, q, in_stock, sort = 'default' } = req.query;
  const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 100));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  let sql = 'SELECT * FROM products WHERE 1=1';
  const params = [];

  if (category)         { sql += ' AND category_slug = ?';    params.push(category); }
  if (brand)            { sql += ' AND brand_slug = ?';        params.push(brand); }
  if (featured)         { sql += ' AND featured = 1'; }
  if (condition)        { sql += ' AND condition = ?';         params.push(condition); }
  if (gear_subcategory) { sql += ' AND gear_subcategory = ?';  params.push(gear_subcategory); }
  if (in_stock === '1' || in_stock === 'true') { sql += ' AND in_stock = 1'; }
  if (in_stock === '0' || in_stock === 'false') { sql += ' AND in_stock = 0'; }
  // Tìm kiếm không phân biệt dấu ("ban" khớp "Bàn", "giay" khớp "Giày"): SQLite LIKE không bỏ dấu
  // nên lọc bằng JS trên tập đã lọc bởi các điều kiện khác (kho vài trăm mã, rất nhẹ).
  const words = q ? foldVi(String(q).trim().slice(0, 100)).split(/\s+/).filter(Boolean) : [];
  const matchQ = (row) => {
    const head = foldVi([row.name, row.slug, row.brand_slug, row.category_slug, BRAND_SEARCH[row.brand_slug] || '',
      CATEGORY_SEARCH[row.category_slug] || ''].join(' '));
    const desc = foldVi(String(row.description || '').replace(/<[^>]+>/g, ' '));
    // Từ ngắn ("ban", "bong") chỉ so với tên/hãng/danh mục — trong mô tả "bạn", "bóng bàn" xuất hiện khắp nơi
    return words.every((w) => head.includes(w) || (w.length >= 4 && desc.includes(w)));
  };
  const total = words.length
    ? db.prepare(sql).all(...params).filter(matchQ).length
    : db.prepare(sql.replace('SELECT *', 'SELECT COUNT(*) AS count')).get(...params).count;
  res.setHeader('X-Total-Count', String(total));
  res.setHeader('Access-Control-Expose-Headers', 'X-Total-Count');

  const orderBy = {
    'price-asc': "CAST(REPLACE(REPLACE(REPLACE(price,'.',''),'đ',''),'₫','') AS INTEGER) ASC, name COLLATE NOCASE",
    'price-desc': "CAST(REPLACE(REPLACE(REPLACE(price,'.',''),'đ',''),'₫','') AS INTEGER) DESC, name COLLATE NOCASE",
    'name-asc': 'name COLLATE NOCASE ASC',
    'newest': 'created_at DESC',
  }[sort];
  sql += orderBy ? ` ORDER BY ${orderBy}` : ` ORDER BY
    CASE WHEN images IS NOT NULL AND TRIM(images) NOT IN ('', '[]') THEN 0 ELSE 1 END,
    featured DESC,
    sort_order,
    created_at DESC`;

  if (words.length) {
    // Khớp ở tên xếp trước khớp ở mô tả; giữ thứ tự SQL trong mỗi nhóm
    const rows = db.prepare(sql).all(...params).filter(matchQ);
    const inName = (r) => words.every((w) => foldVi(`${r.name} ${BRAND_SEARCH[r.brand_slug] || ''} ${CATEGORY_SEARCH[r.category_slug] || ''}`).includes(w));
    const ranked = rows.filter(inName).concat(rows.filter((r) => !inName(r)));
    return res.json(ranked.slice(offset, offset + limit).map(productRow));
  }

  sql += ' LIMIT ? OFFSET ?';
  params.push(limit, offset);

  const rows = db.prepare(sql).all(...params);
  res.json(rows.map(productRow));
});

app.get('/api/products/:slug', (req, res) => {
  const row = db.prepare('SELECT * FROM products WHERE slug = ? OR id = ?')
    .get(req.params.slug, req.params.slug);
  if (!row) {
    const combo = db.prepare('SELECT * FROM combos WHERE slug = ? OR id = ?')
      .get(req.params.slug, req.params.slug);
    if (combo) return res.json(comboRowAsProduct(combo));
    return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
  }
  res.json(productRow(row));
});

app.post('/api/products', requireAuth, (req, res) => {
  const { name, category_slug, brand_slug, gear_subcategory, description,
          specs, images, variants, featured, condition, badge, slug, price, in_stock, sort_order } = req.body;

  if (!name || !category_slug) {
    return res.status(400).json({ error: 'Thiếu tên hoặc danh mục' });
  }

  const id = generateId();
  const finalSlug = uniqueSlug(slug || name.toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), 'products');

  db.prepare(`INSERT INTO products
    (id, slug, name, category_slug, brand_slug, gear_subcategory, description,
     specs, images, variants, featured, condition, badge, price, in_stock, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, finalSlug, name, category_slug, brand_slug || null,
      gear_subcategory || null, description || '',
      JSON.stringify(specs || {}), JSON.stringify(images || []),
      JSON.stringify(variants || []),
      featured ? 1 : 0, condition || 'new', badge || null,
      price || '', in_stock !== undefined ? (in_stock ? 1 : 0) : 1,
      sort_order !== undefined ? Number(sort_order) : 0);

  const created = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  res.status(201).json(productRow(created));
});

app.put('/api/products/:id', requireAuth, (req, res) => {
  const { name, category_slug, brand_slug, gear_subcategory, description,
          specs, images, variants, featured, condition, badge, slug, price, in_stock, sort_order } = req.body;

  const existing = db.prepare('SELECT * FROM products WHERE id = ? OR slug = ?')
    .get(req.params.id, req.params.id);
  if (!existing) return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });

  db.prepare(`UPDATE products SET
    name = ?, category_slug = ?, brand_slug = ?, gear_subcategory = ?,
    description = ?, specs = ?, images = ?, variants = ?, featured = ?,
    condition = ?, badge = ?, slug = ?, price = ?, in_stock = ?, sort_order = ?,
    updated_at = datetime('now')
    WHERE id = ?`)
    .run(
      name ?? existing.name,
      category_slug ?? existing.category_slug,
      brand_slug ?? existing.brand_slug,
      gear_subcategory ?? existing.gear_subcategory,
      description ?? existing.description,
      JSON.stringify(specs ?? parseJSON(existing.specs, {})),
      JSON.stringify(images ?? parseJSON(existing.images, [])),
      JSON.stringify(variants ?? parseJSON(existing.variants, [])),
      featured !== undefined ? (featured ? 1 : 0) : existing.featured,
      condition ?? existing.condition,
      badge ?? existing.badge,
      slug ? uniqueSlug(slug, 'products', existing.id) : existing.slug,
      price !== undefined ? price : (existing.price || ''),
      in_stock !== undefined ? (in_stock ? 1 : 0) : existing.in_stock,
      sort_order !== undefined ? Number(sort_order) : (existing.sort_order || 0),
      existing.id
    );

  const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(existing.id);
  res.json(productRow(updated));
});

app.delete('/api/products/:id', requireAuth, (req, res) => {
  const info = db.prepare('DELETE FROM products WHERE id = ? OR slug = ?').run(req.params.id, req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
  res.json({ success: true });
});

// ─── Combos ─────────────────────────────────────────────────────────────────

app.get('/api/combos', (req, res) => {
  const { level } = req.query;
  let sql = 'SELECT * FROM combos';
  const params = [];
  if (level) { sql += ' WHERE level = ?'; params.push(level); }
  sql += ' ORDER BY sort_order';
  const rows = db.prepare(sql).all(...params);
  res.json(rows.map(r => ({ ...r, images: parseJSON(r.images, []), in_stock: r.in_stock !== 0 })));
});

app.post('/api/combos', requireAuth, (req, res) => {
  const { name, level, blade, rubber_fh, rubber_bh, description, images, badge, slug, price, in_stock, sort_order } = req.body;
  if (!name || !level) return res.status(400).json({ error: 'Thiếu tên hoặc level' });

  const id = generateId();
  const finalSlug = uniqueSlug(slug || name.toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), 'combos');

  db.prepare(`INSERT INTO combos (id, slug, name, level, blade, rubber_fh, rubber_bh, description, images, badge, price, in_stock, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, finalSlug, name, level, blade || '', rubber_fh || '', rubber_bh || '',
      description || '', JSON.stringify(images || []), badge || null,
      price || '', in_stock !== undefined ? (in_stock ? 1 : 0) : 1,
      sort_order !== undefined ? Number(sort_order) : 0);

  res.status(201).json({ id, slug: finalSlug, name, level });
});

app.put('/api/combos/:id', requireAuth, (req, res) => {
  const existing = db.prepare('SELECT * FROM combos WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Không tìm thấy combo' });

  const { name, level, blade, rubber_fh, rubber_bh, description, images, badge, price, in_stock, sort_order } = req.body;
  db.prepare(`UPDATE combos SET name=?, level=?, blade=?, rubber_fh=?, rubber_bh=?,
    description=?, images=?, badge=?, price=?, in_stock=?, sort_order=? WHERE id=?`)
    .run(name ?? existing.name, level ?? existing.level,
      blade ?? existing.blade, rubber_fh ?? existing.rubber_fh,
      rubber_bh ?? existing.rubber_bh, description ?? existing.description,
      JSON.stringify(images ?? parseJSON(existing.images, [])),
      badge ?? existing.badge,
      price !== undefined ? price : (existing.price || ''),
      in_stock !== undefined ? (in_stock ? 1 : 0) : existing.in_stock,
      sort_order !== undefined ? Number(sort_order) : (existing.sort_order || 0),
      existing.id);

  res.json({ success: true });
});

app.delete('/api/combos/:id', requireAuth, (req, res) => {
  const info = db.prepare('DELETE FROM combos WHERE id = ? OR slug = ?').run(req.params.id, req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'Không tìm thấy combo' });
  res.json({ success: true });
});

// ─── Articles ────────────────────────────────────────────────────────────────

app.get('/api/articles', (req, res) => {
  const { q, category, limit = 50, offset = 0 } = req.query;
  let sql = 'SELECT * FROM articles WHERE 1=1';
  const params = [];
  if (q) { sql += ' AND (title LIKE ? OR excerpt LIKE ?)'; params.push(`%${q}%`, `%${q}%`); }
  if (category) { sql += ' AND category = ?'; params.push(String(category)); }
  sql += ' ORDER BY published_at DESC, created_at DESC LIMIT ? OFFSET ?';
  params.push(Number(limit), Number(offset));
  const rows = db.prepare(sql).all(...params);
  res.json(rows.map(r => ({ ...r, tags: parseJSON(r.tags, []), url: publicArticlePath(r) })));
});

app.get('/api/articles/:slug', (req, res) => {
  const row = db.prepare('SELECT * FROM articles WHERE slug = ? OR id = ?')
    .get(req.params.slug, req.params.slug);
  if (!row) return res.status(404).json({ error: 'Không tìm thấy bài viết' });
  res.json({ ...row, tags: parseJSON(row.tags, []), url: publicArticlePath(row) });
});

app.post('/api/articles', requireAuth, (req, res) => {
  const { title, excerpt, content, cover_image, category, tags, slug, published_at } = req.body;
  if (!title) return res.status(400).json({ error: 'Thiếu tiêu đề' });

  const id = generateId();
  const finalSlug = uniqueSlug(slug || slugify(title).slice(0, 90).replace(/-+$/, ''), 'articles');

  db.prepare(`INSERT INTO articles (id, slug, title, excerpt, content, cover_image, category, tags, published_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, finalSlug, title, excerpt || '', content || '',
      cover_image || '', category || 'kien-thuc',
      JSON.stringify(tags || []), published_at || new Date().toISOString().split('T')[0]);

  res.status(201).json({ id, slug: finalSlug, title });
});

app.put('/api/articles/:id', requireAuth, (req, res) => {
  const existing = db.prepare('SELECT * FROM articles WHERE id = ? OR slug = ?')
    .get(req.params.id, req.params.id);
  if (!existing) return res.status(404).json({ error: 'Không tìm thấy bài viết' });

  const { title, excerpt, content, cover_image, category, tags, published_at } = req.body;
  db.prepare(`UPDATE articles SET title=?, excerpt=?, content=?, cover_image=?,
    category=?, tags=?, published_at=?, updated_at=datetime('now') WHERE id=?`)
    .run(title ?? existing.title, excerpt ?? existing.excerpt,
      content ?? existing.content, cover_image ?? existing.cover_image,
      category ?? existing.category,
      JSON.stringify(tags ?? parseJSON(existing.tags, [])),
      published_at ?? existing.published_at, existing.id);

  res.json({ success: true });
});

app.delete('/api/articles/:id', requireAuth, (req, res) => {
  const info = db.prepare('DELETE FROM articles WHERE id = ? OR slug = ?').run(req.params.id, req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'Không tìm thấy bài viết' });
  res.json({ success: true });
});

// ─── Orders ──────────────────────────────────────────────────────────────────

function storefrontPrice(value) {
  const digits = String(value || '').replace(/[^0-9]/g, '');
  return digits ? Number(digits) : 0;
}

const checkoutAttempts = new Map();
function checkoutRateLimit(req, res, next) {
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (checkoutAttempts.get(key) || []).filter(time => now - time < 600000);
  if (recent.length >= 8) return res.status(429).json({ error: 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.' });
  recent.push(now);
  checkoutAttempts.set(key, recent);
  next();
}

// Public COD checkout: prices and availability are always resolved from the old DB.
// Thanh toán online đang tạm ẩn. Bật lại: đặt CHECKOUT_ENABLED=1 trong Railway Variables
// và window.BBV_CHECKOUT_ENABLED = true ở frontend.
const CHECKOUT_ENABLED = process.env.CHECKOUT_ENABLED === '1';
app.post('/api/storefront/checkout', checkoutRateLimit, (req, res) => {
  if (!CHECKOUT_ENABLED) {
    return res.status(503).json({ error: 'Đặt hàng online đang tạm dừng. Vui lòng nhắn Zalo 096.1269.386 để đặt hàng.' });
  }
  const body = req.body || {};
  const customerName = String(body.customer_name || '').trim().slice(0, 120);
  const customerPhone = String(body.customer_phone || '').replace(/\s+/g, '').trim().slice(0, 20);
  const customerAddress = String(body.customer_address || '').trim().slice(0, 300);
  const province = String(body.customer_province || '').trim().slice(0, 100);
  const district = String(body.customer_district || '').trim().slice(0, 100);
  const ward = String(body.customer_ward || '').trim().slice(0, 100);
  const note = String(body.notes || '').trim().slice(0, 500);
  const requestedItems = Array.isArray(body.items) ? body.items.slice(0, 50) : [];
  if (customerName.length < 2) return res.status(400).json({ error: 'Vui lòng nhập họ tên.' });
  if (!/^(?:\+?84|0)[0-9]{8,10}$/.test(customerPhone)) return res.status(400).json({ error: 'Số điện thoại chưa hợp lệ.' });
  if (customerAddress.length < 5 || !province) return res.status(400).json({ error: 'Vui lòng nhập đầy đủ địa chỉ.' });
  if (!requestedItems.length) return res.status(400).json({ error: 'Giỏ hàng đang trống.' });

  const rawRequestId = String(body.request_id || '').trim();
  const requestId = /^[A-Za-z0-9_-]{8,80}$/.test(rawRequestId) ? rawRequestId : crypto.randomUUID();
  const orderId = `WEB-${requestId}`;
  const existing = db.prepare('SELECT id,total_amount FROM orders WHERE id=?').get(orderId);
  if (existing) return res.json({ ok: true, id: existing.id, total_amount: existing.total_amount, duplicate: true });

  try {
    const items = requestedItems.map(requested => {
      const slug = String(requested.slug || '').trim();
      const productRowValue = db.prepare('SELECT * FROM products WHERE slug=?').get(slug);
      const comboRowValue = productRowValue ? null : db.prepare('SELECT * FROM combos WHERE slug=?').get(slug);
      const product = productRowValue || (comboRowValue ? comboRowAsProduct(comboRowValue) : null);
      if (!product || !product.in_stock) throw new Error(`Sản phẩm ${slug || 'không xác định'} hiện không còn hàng.`);
      const variants = parseJSON(product.variants, []);
      const variantName = String(requested.variant || '').trim();
      const variant = variantName ? variants.find(v => String(v.name || '').trim() === variantName) : null;
      if (variantName && !variant) throw new Error(`Lựa chọn của ${product.name} không còn tồn tại.`);
      const quantity = Math.max(1, Math.min(20, parseInt(requested.quantity, 10) || 1));
      const unitPrice = storefrontPrice(variant?.price || product.price);
      if (!unitPrice) throw new Error(`${product.name} chưa có giá trực tuyến. Vui lòng liên hệ shop.`);
      return { product_id: product.id, slug, name: product.name, variant: variant?.name || '', image: parseJSON(product.images, [])[0] || '', quantity, unit_price: unitPrice, line_total: unitPrice * quantity };
    });
    const totalQty = items.reduce((sum, item) => sum + item.quantity, 0);
    const totalAmount = items.reduce((sum, item) => sum + item.line_total, 0);
    db.prepare(`INSERT INTO orders (id,customer_name,customer_phone,customer_address,customer_province,customer_district,customer_ward,carrier,tracking_code,status,items,notes,order_date,total_qty,total_amount,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'),datetime('now'))`)
      .run(orderId, customerName, customerPhone, customerAddress, province, district, ward, 'Shop xác nhận', '', 'pending', JSON.stringify(items), `[Website COD] ${note}`.trim(), new Date().toISOString().slice(0, 10), totalQty, totalAmount);
    res.status(201).json({ ok: true, id: orderId, total_amount: totalAmount });
  } catch (error) {
    res.status(400).json({ error: error.message || 'Không thể tạo đơn hàng.' });
  }
});

app.get('/api/storefront/orders/:id', checkoutRateLimit, (req, res) => {
  const id = String(req.params.id || '').trim().slice(0, 100);
  const phone = String(req.query.phone || '').replace(/\s+/g, '').trim().slice(0, 20);
  if (!id || !/^(?:\+?84|0)[0-9]{8,10}$/.test(phone)) return res.status(400).json({ error: 'Mã đơn hoặc số điện thoại chưa hợp lệ.' });
  const row = db.prepare('SELECT id,status,total_qty,total_amount,carrier,tracking_code,created_at FROM orders WHERE id=? AND customer_phone=?').get(id, phone);
  if (!row) return res.status(404).json({ error: 'Không tìm thấy đơn hàng phù hợp.' });
  res.json(row);
});

app.get('/api/orders', requireAuth, (req, res) => {
  const { status, q, limit = 500 } = req.query;
  let sql = 'SELECT * FROM orders WHERE 1=1';
  const params = [];
  if (status && status !== 'all') { sql += ' AND status = ?'; params.push(status); }
  if (q) {
    sql += ' AND (customer_name LIKE ? OR customer_phone LIKE ? OR id LIKE ?)';
    const p = `%${q}%`; params.push(p, p, p);
  }
  sql += ' ORDER BY created_at DESC LIMIT ?';
  params.push(Number(limit));
  const rows = db.prepare(sql).all(...params);
  res.json(rows.map(r => ({ ...r, items: JSON.parse(r.items || '[]') })));
});

app.get('/api/orders/:id', requireAuth, (req, res) => {
  const r = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'Không tìm thấy đơn hàng' });
  res.json({ ...r, items: JSON.parse(r.items || '[]') });
});

app.post('/api/orders', requireAuth, (req, res) => {
  const o = req.body;
  const id = (o.id || '').trim() || `BBV-${Date.now()}`;
  try {
    db.prepare(`INSERT INTO orders (id,customer_name,customer_phone,customer_address,customer_province,customer_district,customer_ward,carrier,tracking_code,status,items,notes,order_date,total_qty,total_amount,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'),datetime('now'))`)
      .run(id, o.customer_name||'', o.customer_phone||'', o.customer_address||'', o.customer_province||'', o.customer_district||'', o.customer_ward||'', o.carrier||'', o.tracking_code||'', o.status||'pending', JSON.stringify(o.items||[]), o.notes||'', o.order_date||'', Number(o.total_qty)||0, Number(o.total_amount)||0);
    res.json({ id });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/orders/:id', requireAuth, (req, res) => {
  const o = req.body;
  const info = db.prepare(`UPDATE orders SET customer_name=?,customer_phone=?,customer_address=?,customer_province=?,customer_district=?,customer_ward=?,carrier=?,tracking_code=?,status=?,items=?,notes=?,order_date=?,total_qty=?,total_amount=?,updated_at=datetime('now') WHERE id=?`)
    .run(o.customer_name||'', o.customer_phone||'', o.customer_address||'', o.customer_province||'', o.customer_district||'', o.customer_ward||'', o.carrier||'', o.tracking_code||'', o.status||'pending', JSON.stringify(o.items||[]), o.notes||'', o.order_date||'', Number(o.total_qty)||0, Number(o.total_amount)||0, req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'Không tìm thấy đơn hàng' });
  res.json({ ok: true });
});

app.delete('/api/orders/:id', requireAuth, (req, res) => {
  const info = db.prepare('DELETE FROM orders WHERE id = ?').run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'Không tìm thấy đơn hàng' });
  res.json({ ok: true });
});

// ─── Stats ───────────────────────────────────────────────────────────────────

function inventoryRow(r) {
  return {
    id: r.id,
    name: r.name || '',
    sku: r.sku || '',
    barcode: r.barcode || '',
    price: Number(r.price) || 0,
    costPrice: Number(r.cost_price) || 0,
    stock: Number(r.stock) || 0,
    lowStockAlert: Number(r.low_stock_alert) || 5,
    unit: r.unit || 'cai',
    createdAt: r.created_at || '',
    updatedAt: r.updated_at || '',
  };
}

app.get('/api/inventory', requireAuth, (req, res) => {
  const { q, limit = 1000 } = req.query;
  let sql = 'SELECT * FROM inventory_items WHERE 1=1';
  const params = [];
  if (q) {
    sql += ' AND (name LIKE ? OR sku LIKE ? OR barcode LIKE ?)';
    const p = `%${q}%`;
    params.push(p, p, p);
  }
  sql += ' ORDER BY name COLLATE NOCASE LIMIT ?';
  params.push(Number(limit));
  const rows = db.prepare(sql).all(...params);
  res.json(rows.map(inventoryRow));
});

app.post('/api/inventory', requireAuth, (req, res) => {
  const item = req.body || {};
  const name = String(item.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Thieu ten san pham' });
  const id = String(item.id || '').trim() || generateId();
  const sku = String(item.sku || '').trim();
  const barcode = String(item.barcode || '').trim();

  const existing = db.prepare(`
    SELECT * FROM inventory_items
    WHERE id = ? OR (sku <> '' AND sku = ?) OR lower(name) = lower(?)
    LIMIT 1
  `).get(id, sku, name);

  if (existing) {
    db.prepare(`UPDATE inventory_items SET
      name=?, sku=?, barcode=?, price=?, cost_price=?, stock=?,
      low_stock_alert=?, unit=?, updated_at=datetime('now')
      WHERE id=?`)
      .run(
        name,
        sku || existing.sku || '',
        barcode || existing.barcode || '',
        Number(item.price) || 0,
        Number(item.costPrice ?? item.cost_price) || 0,
        Number(item.stock) || 0,
        Number(item.lowStockAlert ?? item.low_stock_alert) || 5,
        item.unit || existing.unit || 'cai',
        existing.id
      );
    _catalogCache = null;
    return res.json(inventoryRow(db.prepare('SELECT * FROM inventory_items WHERE id=?').get(existing.id)));
  }

  db.prepare(`INSERT INTO inventory_items
    (id,name,sku,barcode,price,cost_price,stock,low_stock_alert,unit,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,datetime('now'),datetime('now'))`)
    .run(
      id, name, sku, barcode,
      Number(item.price) || 0,
      Number(item.costPrice ?? item.cost_price) || 0,
      Number(item.stock) || 0,
      Number(item.lowStockAlert ?? item.low_stock_alert) || 5,
      item.unit || 'cai'
    );
  _catalogCache = null;
  res.status(201).json(inventoryRow(db.prepare('SELECT * FROM inventory_items WHERE id=?').get(id)));
});

app.put('/api/inventory/:id', requireAuth, (req, res) => {
  const item = req.body || {};
  const existing = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Khong tim thay san pham kho' });
  const name = String(item.name ?? existing.name).trim();
  if (!name) return res.status(400).json({ error: 'Thieu ten san pham' });
  db.prepare(`UPDATE inventory_items SET
    name=?, sku=?, barcode=?, price=?, cost_price=?, stock=?,
    low_stock_alert=?, unit=?, updated_at=datetime('now')
    WHERE id=?`)
    .run(
      name,
      item.sku ?? existing.sku ?? '',
      item.barcode ?? existing.barcode ?? '',
      Number(item.price ?? existing.price) || 0,
      Number(item.costPrice ?? item.cost_price ?? existing.cost_price) || 0,
      Number(item.stock ?? existing.stock) || 0,
      Number(item.lowStockAlert ?? item.low_stock_alert ?? existing.low_stock_alert) || 5,
      item.unit ?? existing.unit ?? 'cai',
      existing.id
    );
  _catalogCache = null;
  res.json(inventoryRow(db.prepare('SELECT * FROM inventory_items WHERE id=?').get(existing.id)));
});

app.delete('/api/inventory/:id', requireAuth, (req, res) => {
  const info = db.prepare('DELETE FROM inventory_items WHERE id = ?').run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'Khong tim thay san pham kho' });
  _catalogCache = null;
  res.json({ ok: true });
});

app.get('/api/stats', (req, res) => {
  const byCatRows = db.prepare(`
    SELECT category_slug, COUNT(*) as c
    FROM products
    GROUP BY category_slug
    ORDER BY c DESC
  `).all();
  res.json({
    products: db.prepare('SELECT COUNT(*) as c FROM products').get().c,
    products_in_stock: db.prepare('SELECT COUNT(*) as c FROM products WHERE in_stock=1').get().c,
    categories: db.prepare('SELECT COUNT(*) as c FROM categories').get().c,
    combos: db.prepare('SELECT COUNT(*) as c FROM combos').get().c,
    articles: db.prepare('SELECT COUNT(*) as c FROM articles').get().c,
    featured: db.prepare('SELECT COUNT(*) as c FROM products WHERE featured=1').get().c,
    used: db.prepare("SELECT COUNT(*) as c FROM products WHERE condition='used'").get().c,
    by_cat: Object.fromEntries(byCatRows.map(row => [row.category_slug, row.c])),
  });
});

// ─── Price List (bang_gia_dai_ly.xlsx) ──────────────────────────────────────

// Bảng giá đại lý: bản đang dùng nằm trong DATA_DIR (Railway volume) để không mất khi deploy.
// Lần đầu chạy sẽ chép bản gốc trong repo sang.
const PRICE_LIST_SEED = path.join(__dirname, 'bang_gia_dai_ly.xlsx');
const PRICE_LIST_FILE = path.join(DATA_DIR, 'bang_gia_dai_ly.xlsx');
if (!fs.existsSync(PRICE_LIST_FILE) && fs.existsSync(PRICE_LIST_SEED) && PRICE_LIST_FILE !== PRICE_LIST_SEED) {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.copyFileSync(PRICE_LIST_SEED, PRICE_LIST_FILE); } catch (e) { console.error('[price-list]', e.message); }
}

function cellNum(cell) {
  const v = cell.value;
  if (typeof v === 'number') return v;
  if (v && typeof v === 'object' && typeof v.result === 'number') return v.result;
  return 0;
}

function copyExcelRowStyle(srcRow, destRow, maxCol = 6) {
  if (!srcRow || !destRow) return;
  destRow.height = srcRow.height;
  for (let i = 1; i <= maxCol; i++) {
    destRow.getCell(i).style = JSON.parse(JSON.stringify(srcRow.getCell(i).style || {}));
  }
}

app.get('/api/price-list', requireAuth, async (req, res) => {
  try {
    if (!fs.existsSync(PRICE_LIST_FILE)) {
      return res.status(404).json({ error: 'File bang_gia_dai_ly.xlsx không tìm thấy' });
    }
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(PRICE_LIST_FILE);
    const ws = wb.worksheets[0];
    const rows = [];
    let lastBrand = '';

    ws.eachRow((row, rowNum) => {
      if (rowNum < 27) return;
      const brandCell = String(row.getCell(2).value || '').trim();
      const name = String(row.getCell(3).value || '').trim();
      if (!name) return;
      if (brandCell) lastBrand = brandCell;
      const retail = cellNum(row.getCell(4));
      const dealer = cellNum(row.getCell(5));
      const promo = String(row.getCell(6).value || '').trim();
      const update = String(row.getCell(1).value || '').trim();
      const isHeader = retail === 0 && dealer === 0;
      rows.push({ rowNum, update, brand: lastBrand, name, retail, dealer, promo, isHeader });
    });

    res.json({ rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/price-list/:rowNum', requireAuth, async (req, res) => {
  try {
    if (!fs.existsSync(PRICE_LIST_FILE)) {
      return res.status(404).json({ error: 'File không tồn tại' });
    }
    const rowNum = parseInt(req.params.rowNum);
    if (isNaN(rowNum) || rowNum < 27) return res.status(400).json({ error: 'rowNum không hợp lệ' });
    const { retail, dealer } = req.body;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(PRICE_LIST_FILE);
    const ws = wb.worksheets[0];
    const row = ws.getRow(rowNum);
    if (retail !== undefined && retail !== null) row.getCell(4).value = Number(retail);
    if (dealer !== undefined && dealer !== null) row.getCell(5).value = Number(dealer);
    row.commit();
    await wb.xlsx.writeFile(PRICE_LIST_FILE);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

// ─── Product Catalog (merged SQLite + price-list for autocomplete) ───────────

let _catalogCache = null;
let _catalogCacheTime = 0;
const CATALOG_TTL = 30_000;

app.post('/api/price-list', requireAuth, async (req, res) => {
  try {
    if (!fs.existsSync(PRICE_LIST_FILE)) {
      return res.status(404).json({ error: 'File không tồn tại' });
    }

    const brand = String(req.body.brand || '').trim();
    const name = String(req.body.name || '').trim();
    const promo = String(req.body.promo || '').trim();
    const retail = Number(req.body.retail) || 0;
    const dealer = Number(req.body.dealer) || 0;

    if (!brand) return res.status(400).json({ error: 'Vui lòng nhập hãng' });
    if (!name) return res.status(400).json({ error: 'Vui lòng nhập tên sản phẩm' });
    if (retail <= 0) return res.status(400).json({ error: 'Giá bán lẻ không hợp lệ' });
    if (dealer <= 0) return res.status(400).json({ error: 'Giá đại lý không hợp lệ' });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(PRICE_LIST_FILE);
    const ws = wb.worksheets[0];
    let lastDataRowNum = 26;

    ws.eachRow((row, rowNum) => {
      if (rowNum < 27) return;
      const productName = String(row.getCell(3).value || '').trim();
      if (productName) lastDataRowNum = Math.max(lastDataRowNum, rowNum);
    });

    const rowNum = lastDataRowNum + 1;
    const srcRow = lastDataRowNum >= 27 ? ws.getRow(lastDataRowNum) : null;
    const row = ws.getRow(rowNum);
    copyExcelRowStyle(srcRow, row);
    row.getCell(1).value = '';
    row.getCell(2).value = brand;
    row.getCell(3).value = name;
    row.getCell(4).value = retail;
    row.getCell(5).value = dealer;
    row.getCell(6).value = promo;
    row.commit();

    await wb.xlsx.writeFile(PRICE_LIST_FILE);
    _catalogCache = null;
    _catalogCacheTime = 0;
    res.json({ ok: true, rowNum, brand, name, retail, dealer, promo });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/product-catalog', requireAuth, async (req, res) => {
  try {
    const now = Date.now();
    if (_catalogCache && now - _catalogCacheTime < CATALOG_TTL) {
      return res.json(_catalogCache);
    }

    // 1. Products from SQLite (retail price, normalize to number)
    const webProducts = db.prepare(
      'SELECT name, price, variants, brand_slug, slug FROM products ORDER BY sort_order, name'
    ).all().map(p => {
      let price = 0;
      if (p.variants) {
        const v = JSON.parse(p.variants || '[]');
        if (v.length > 0) {
          const pr = Number(String(v[0].price || '').replace(/\D/g, ''));
          if (pr) price = pr;
        }
      }
      if (!price) price = Number(String(p.price || '').replace(/\D/g, '')) || 0;
      return { name: p.name, price, brand: p.brand_slug || '', sku: p.slug || '', source: 'web' };
    });

    // 2. Products from inventory (admin order flow)
    const inventoryProducts = db.prepare(
      'SELECT name, sku, price FROM inventory_items ORDER BY name COLLATE NOCASE'
    ).all()
      .filter(p => p.name)
      .map(p => ({
        name: p.name,
        price: Number(p.price) || 0,
        brand: '',
        sku: p.sku || '',
        source: 'inv',
      }));

    // 3. Products from price-list Excel (retail column)
    const plProducts = [];
    if (fs.existsSync(PRICE_LIST_FILE)) {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(PRICE_LIST_FILE);
      const ws = wb.worksheets[0];
      let lastBrand = '';
      ws.eachRow((row, rowNum) => {
        if (rowNum < 27) return;
        const brandCell = String(row.getCell(2).value || '').trim();
        const name = String(row.getCell(3).value || '').trim();
        if (!name) return;
        if (brandCell) lastBrand = brandCell;
        const retail = cellNum(row.getCell(4));
        const dealer = cellNum(row.getCell(5));
        if (retail === 0 && dealer === 0) return; // skip header rows
        plProducts.push({ name, price: retail, brand: lastBrand, sku: '', source: 'price-list' });
      });
    }

    // 4. Deduplicate: inventory first, then SQLite products, then price list
    const invNames = new Set(inventoryProducts.map(p => p.name.toLowerCase().trim()));
    const webNames = new Set(webProducts.map(p => p.name.toLowerCase().trim()));
    const uniqueWeb = webProducts.filter(p => !invNames.has(p.name.toLowerCase().trim()));
    const takenNames = new Set([...invNames, ...uniqueWeb.map(p => p.name.toLowerCase().trim())]);
    const uniquePL = plProducts.filter(p => !takenNames.has(p.name.toLowerCase().trim()));

    _catalogCache = [...inventoryProducts, ...uniqueWeb, ...uniquePL];
    _catalogCacheTime = now;
    res.json(_catalogCache);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

// ─── Settings (Banner / Homepage images) ────────────────────────────────────

function isPublicSettingKey(key) {
  return /^(banner_|home_)/.test(String(key || ''));
}

app.get('/api/settings', (req, res) => {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = {};
  rows.forEach(r => {
    if (hasAdminAccess(req) || isPublicSettingKey(r.key)) out[r.key] = r.value;
  });
  res.json(out);
});

app.get('/api/settings/:key', (req, res) => {
  if (!hasAdminAccess(req) && !isPublicSettingKey(req.params.key)) {
    return res.status(401).json({ error: 'Chưa đăng nhập' });
  }
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(req.params.key);
  res.json({ key: req.params.key, value: row ? row.value : null });
});

app.put('/api/settings/:key', requireAuth, (req, res) => {
  const { value } = req.body;
  db.prepare(`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`)
    .run(req.params.key, value ?? '');
  res.json({ key: req.params.key, value });
});

const bannerUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(DATA_DIR, 'images', 'banners');
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const key = (req.params.key || 'banner').replace(/[^a-z0-9_-]/gi, '-');
      cb(null, key + ext);
    },
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (/^image\//i.test(file.mimetype)) cb(null, true);
    else cb(new Error('Chỉ chấp nhận file ảnh'));
  },
});

app.post('/api/settings/:key/upload', requireAuth, bannerUpload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Không có file' });
  const imgPath = '/images/banners/' + req.file.filename + '?v=' + Date.now().toString(36);
  db.prepare(`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`)
    .run(req.params.key, imgPath);
  res.json({ key: req.params.key, value: imgPath });
});

app.delete('/api/settings/:key', requireAuth, (req, res) => {
  db.prepare('DELETE FROM settings WHERE key = ?').run(req.params.key);
  res.json({ success: true });
});

// ─── Template Download ───────────────────────────────────────────────────────

app.get('/api/download-template', (req, res) => {
  const file = path.join(__dirname, 'template-import-san-pham.xlsx');
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'Template chưa được tạo' });
  res.download(file, 'template-import-san-pham.xlsx');
});

// ─── Xuất dữ liệu để sao lưu (admin) ─────────────────────────────────────────
// ?format=json: đầy đủ, dùng để khôi phục. ?format=xlsx: bảng tính để xem, lọc, in.
app.get('/api/admin/export', requireAuth, async (req, res) => {
  try {
    const J = (s, d) => { try { return JSON.parse(s || '') ?? d; } catch (e) { return d; } };
    const products = db.prepare('SELECT * FROM products ORDER BY category_slug, brand_slug, sort_order, name').all()
      .map(p => ({ ...p, specs: J(p.specs, {}), images: J(p.images, []), variants: J(p.variants, []) }));
    const combos = db.prepare('SELECT * FROM combos ORDER BY sort_order').all().map(c => ({ ...c, images: J(c.images, []) }));
    const articles = db.prepare('SELECT * FROM articles ORDER BY published_at DESC').all().map(a => ({ ...a, tags: J(a.tags, []) }));
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    if (req.query.format !== 'xlsx') {
      const settings = db.prepare("SELECT key, value FROM settings WHERE key LIKE 'banner_%' OR key LIKE 'home_%' OR key = 'price_links'").all();
      res.setHeader('Content-Disposition', `attachment; filename="bongbanviet-sao-luu-${stamp}.json"`);
      return res.json({
        exported_at: new Date().toISOString(), site: 'bongbanviet.com',
        categories: db.prepare('SELECT * FROM categories ORDER BY sort_order').all(),
        brands: db.prepare('SELECT * FROM brands ORDER BY sort_order').all(),
        products, combos, articles, settings,
      });
    }
    const cell = (v) => { const s = v == null ? '' : String(v); return s.length > 32000 ? s.slice(0, 32000) : s; };
    const lines = (o) => Object.entries(o || {}).map(([k, v]) => `${k}: ${v}`).join('\n');
    const wb = new ExcelJS.Workbook();
    const sheet = (name, cols, rows) => {
      const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
      ws.columns = cols.map(([header, key, width]) => ({ header, key, width: width || 16 }));
      ws.getRow(1).font = { bold: true };
      rows.forEach(r => ws.addRow(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? v : cell(v)]))));
    };
    const num = (p) => Number(String(p ?? '').replace(/[^\d]/g, '')) || '';
    sheet('Sản phẩm', [['ID', 'id', 22], ['Slug', 'slug', 26], ['Tên', 'name', 34], ['Danh mục', 'category_slug', 12], ['Hãng', 'brand_slug', 12], ['Nhóm đồ thi đấu', 'gear_subcategory', 14],
      ['Giá', 'price', 12], ['Còn hàng', 'in_stock', 9], ['Nổi bật', 'featured', 8], ['Tình trạng', 'condition', 10], ['Nhãn', 'badge', 12], ['Thứ tự', 'sort_order', 8],
      ['Thông số', 'specs', 40], ['Mô tả', 'description', 50], ['Ảnh', 'images', 40], ['Phiên bản (JSON)', 'variants', 40], ['Tạo lúc', 'created_at', 18], ['Cập nhật', 'updated_at', 18]],
      products.map(p => ({ ...p, price: num(p.price), specs: lines(p.specs), images: p.images.join('\n'), variants: p.variants.length ? JSON.stringify(p.variants) : '' })));
    sheet('Phiên bản', [['Slug sản phẩm', 'slug', 26], ['Sản phẩm', 'product', 30], ['Phiên bản', 'name', 28], ['Giá', 'price', 12], ['Màu', 'color', 12], ['Ảnh', 'image', 40], ['Thông số', 'specs', 40], ['Mô tả', 'desc', 50]],
      products.flatMap(p => p.variants.map(v => ({ slug: p.slug, product: p.name, name: v.name, price: num(v.price), color: v.color, image: v.image, specs: lines(v.specs), desc: v.desc }))));
    sheet('Combo', [['ID', 'id', 22], ['Slug', 'slug', 26], ['Tên', 'name', 34], ['Trình độ', 'level', 12], ['Cốt', 'blade', 24], ['Mặt thuận', 'rubber_fh', 24], ['Mặt trái', 'rubber_bh', 24],
      ['Giá', 'price', 12], ['Còn hàng', 'in_stock', 9], ['Nhãn', 'badge', 12], ['Mô tả', 'description', 50], ['Ảnh', 'images', 40]],
      combos.map(c => ({ ...c, price: num(c.price), images: c.images.join('\n') })));
    sheet('Bài viết', [['ID', 'id', 22], ['Slug', 'slug', 30], ['Tiêu đề', 'title', 40], ['Chuyên mục', 'category', 14], ['Tóm tắt', 'excerpt', 50], ['Nội dung', 'content', 60], ['Ảnh bìa', 'cover_image', 30], ['Ngày đăng', 'published_at', 18]], articles);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="bongbanviet-san-pham-${stamp}.xlsx"`);
    await wb.xlsx.write(res); res.end();
  } catch (e) { console.error('[export]', e); res.status(500).json({ error: e.message }); }
});

// ─── Import Excel ─────────────────────────────────────────────────────────────

const xlsxUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

const CAT_MAP = {
  'cốt vợt': 'cot-vot', 'mat vot': 'mat-vot', 'mặt vợt': 'mat-vot',
  'bóng': 'bong', 'bong': 'bong',
  'bàn': 'ban', 'ban': 'ban',
  'đồ thi đấu - giày': 'do-thi-dau',
  'đồ thi đấu - trang phục & pk': 'do-thi-dau',
  'combo vợt': 'combo-vot', 'combo vot': 'combo-vot',
  'đồ cũ': 'do-cu', 'do cu': 'do-cu',
};
const GEAR_SUB_MAP = {
  'đồ thi đấu - giày': 'giay',
  'đồ thi đấu - trang phục & pk': 'trang-phuc-phu-kien',
};
const BRAND_MAP = {
  'butterfly': 'butterfly', 'tibhar': 'tibhar',
  'unrex': 'unrex', 'yinhe': 'yinhe',
  'các hãng khác': 'khac', 'cac hang khac': 'khac',
};

function parseSpecs(text) {
  const specs = {};
  (text || '').split('\n').forEach(line => {
    const i = line.indexOf(':');
    if (i > 0) {
      const k = line.slice(0, i).trim();
      const v = line.slice(i + 1).trim();
      if (k) specs[k] = v;
    }
  });
  return specs;
}

function uniqueSlug(base, table, excludeId = null) {
  let slug = base, n = 0;
  while (true) {
    const existing = db.prepare(`SELECT id FROM ${table} WHERE slug = ?`).get(slug);
    if (!existing || existing.id === excludeId) break;
    slug = base + '-' + (++n);
  }
  return slug;
}

app.post('/api/import-excel', requireAuth, xlsxUpload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Không có file' });

  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(req.file.buffer);

    const sheet = workbook.getWorksheet('Sản Phẩm');
    if (!sheet) return res.status(400).json({ error: 'Không tìm thấy sheet "Sản Phẩm" trong file' });

    // ── Trích xuất ảnh embedded, map theo Excel row number ────────────────
    const imageByRow = {};
    for (const img of sheet.getImages()) {
      try {
        const wbImg = workbook.getImage(img.imageId);
        if (!wbImg || !wbImg.buffer) continue;
        const ext = (wbImg.extension || 'jpg').replace('jpeg', 'jpg');
        const fname = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '.' + ext;
        fs.writeFileSync(path.join(imgDir, fname), wbImg.buffer);
        const excelRow = img.range.tl.row + 1; // 0-indexed → 1-indexed
        imageByRow[excelRow] = '/images/products/' + fname;
      } catch (_) {}
    }

    // ── Đọc từng dòng dữ liệu ─────────────────────────────────────────────
    const results = [], errors = [];
    let imported = 0, skipped = 0;

    sheet.eachRow({ includeEmpty: false }, (row, rowNum) => {
      if (rowNum <= 2) return; // bỏ title + header

      const danhmucRaw = (row.getCell(1).text || '').trim();
      const hangRaw    = (row.getCell(2).text || '').trim();
      const ten        = (row.getCell(3).text || '').trim();
      const anhUrl     = (row.getCell(4).text || '').trim();
      const gia        = (row.getCell(5).text || '').trim();
      const thongso    = (row.getCell(6).text || '').trim();
      const mieuta     = (row.getCell(7).text || '').trim();

      // Bỏ dòng trống, dòng hướng dẫn, dòng marker
      if (!ten || !danhmucRaw) return;

      const danhmucKey = danhmucRaw.toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s\-&]/g, '').trim();

      // Lookup category (try with accents first, then normalized)
      let catSlug = CAT_MAP[danhmucRaw.toLowerCase()] || CAT_MAP[danhmucKey];
      if (!catSlug) { skipped++; return; } // không phải dòng dữ liệu hợp lệ

      const brandSlug = BRAND_MAP[hangRaw.toLowerCase()] || null;
      const gearSub   = GEAR_SUB_MAP[danhmucRaw.toLowerCase()] || null;
      const imgPath   = imageByRow[rowNum] || (anhUrl || null);
      const specs     = parseSpecs(thongso);
      const inStock   = gia ? 1 : 0;

      try {
        if (catSlug === 'combo-vot') {
          const blade    = specs['Cốt'] || specs['Cot'] || '';
          const rubberFh = specs['Mặt FH'] || specs['Mat FH'] || '';
          const rubberBh = specs['Mặt BH'] || specs['Mat BH'] || '';

          const existing = db.prepare('SELECT id FROM combos WHERE name = ?').get(ten);
          if (existing) {
            db.prepare(`UPDATE combos SET blade=?, rubber_fh=?, rubber_bh=?,
              description=?, images=?, price=?, in_stock=? WHERE id=?`)
              .run(blade, rubberFh, rubberBh, mieuta,
                JSON.stringify(imgPath ? [imgPath] : []), gia, inStock, existing.id);
            results.push({ name: ten, category: danhmucRaw, status: 'updated' });
          } else {
            const id   = generateId();
            const slug = uniqueSlug(ten.toLowerCase()
              .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
              .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), 'combos');
            db.prepare(`INSERT INTO combos (id, slug, name, level, blade, rubber_fh, rubber_bh, description, images, price, in_stock)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
              .run(id, slug, ten, 'beginner', blade, rubberFh, rubberBh, mieuta,
                JSON.stringify(imgPath ? [imgPath] : []), gia, inStock);
            results.push({ name: ten, category: danhmucRaw, status: 'created' });
          }
        } else {
          const existing = db.prepare(
            'SELECT id FROM products WHERE name = ? AND category_slug = ?'
          ).get(ten, catSlug);

          if (existing) {
            db.prepare(`UPDATE products SET brand_slug=?, gear_subcategory=?,
              description=?, specs=?, images=?, price=?, in_stock=?,
              updated_at=datetime('now') WHERE id=?`)
              .run(brandSlug, gearSub, mieuta, JSON.stringify(specs),
                JSON.stringify(imgPath ? [imgPath] : []), gia, inStock, existing.id);
            results.push({ name: ten, category: danhmucRaw, status: 'updated' });
          } else {
            const id   = generateId();
            const slug = uniqueSlug(ten.toLowerCase()
              .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
              .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), 'products');
            db.prepare(`INSERT INTO products
              (id, slug, name, category_slug, brand_slug, gear_subcategory,
               description, specs, images, price, in_stock)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
              .run(id, slug, ten, catSlug, brandSlug, gearSub, mieuta,
                JSON.stringify(specs), JSON.stringify(imgPath ? [imgPath] : []), gia, inStock);
            results.push({ name: ten, category: danhmucRaw, status: 'created' });
          }
        }
        imported++;
      } catch (e) {
        errors.push(`Dòng ${rowNum} "${ten}": ${e.message}`);
        skipped++;
      }
    });

    res.json({ imported, skipped, errors, results });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Không khớp địa chỉ nào ─────────────────────────────────────────────────
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api/') || !/^\/[^.]*$|\.html$/.test(req.path)) return next();
  notFoundPage(req, res);
});

// ─── Global Error Handler cho API ───────────────────────────────────────────
app.use((err, req, res, next) => {
  if (req.path.startsWith('/api/')) {
    console.error(`[API Error] ${req.path}:`, err.message);
    // Trả về JSON để frontend không bị lỗi parse HTML khi gặp exception (vd: lỗi kích thước ảnh, sai định dạng)
    res.status(400).json({ error: err.message || 'Có lỗi xảy ra trong quá trình xử lý' });
  } else {
    next(err);
  }
});

// ─── Fix NULL IDs from previous migrations ──────────────────────────────────
['products', 'combos', 'articles'].forEach(table => {
  try {
    const rows = db.prepare(`SELECT rowid, slug FROM ${table} WHERE id IS NULL`).all();
    if (rows.length > 0) {
      const stmt = db.prepare(`UPDATE ${table} SET id = ? WHERE rowid = ?`);
      const transaction = db.transaction((rows) => {
        for (const row of rows) stmt.run(generateId(), row.rowid);
      });
      transaction(rows);
      console.log(`[DB Fix] Generated IDs for ${rows.length} rows in ${table}`);
    }
  } catch(e) { console.error('Error fixing null IDs:', e); }
});

// ─── Seed default catalog banner images (INSERT OR IGNORE — never overwrites uploads) ────
const _defBanners = [
  ['banner_cot_vot',    '/images/banners/banner-cot-vot.jpg'],
  ['banner_mat_vot',    '/images/banners/banner-mat-vot.jpg'],
  ['banner_bong',       '/images/banners/banner-bong.jpg'],
  ['banner_ban',        '/images/banners/banner-ban.jpg'],
  ['banner_do_thi_dau', '/images/banners/banner-do-thi-dau.jpg'],
  ['banner_combo_vot',  '/images/banners/banner-combo-vot.jpg'],
];
const _bIns = db.prepare(`INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))`);
_defBanners.forEach(([k, v]) => _bIns.run(k, v));

// ─── Start ───────────────────────────────────────────────────────────────────

const { execSync } = require('child_process');

function killPortAndStart() {
  try {
    const out = execSync(`netstat -ano | findstr :${PORT}`, { encoding: 'utf8', stdio: ['pipe','pipe','pipe'] });
    const lines = out.split('\n').filter(l => l.includes(`0.0.0.0:${PORT}`) || l.includes(`[::]:${PORT}`));
    const pids = [...new Set(lines.map(l => l.trim().split(/\s+/).pop()).filter(Boolean))];
    pids.forEach(pid => {
      try { execSync(`taskkill /PID ${pid} /F`, { stdio: 'ignore' }); } catch {}
    });
    console.log(`♻️  Đã tắt server cũ trên port ${PORT}, đang khởi động lại...`);
  } catch {}
  setTimeout(startServer, 500);
}

/* Dữ liệu sản phẩm nằm trong DB trên volume nên không đi theo git: mỗi script đồng bộ hãng chạy
 * đúng 1 lần sau deploy, đánh dấu bằng key trong settings (đổi key để chạy lại). Chạy lần lượt từng script. */
const BRAND_SYNCS = [
  { key: 'butterfly_sync_2026_12', script: 'butterfly-sync.js', backupEnv: 'BUTTERFLY_BACKUP_DIR' },
  { key: 'tibhar_sync_2026_12', script: 'tibhar-sync.js', backupEnv: 'TIBHAR_BACKUP_DIR' },
  { key: 'yinhe_sync_2026_12', script: 'yinhe-sync.js', backupEnv: 'YINHE_BACKUP_DIR' },
  { key: 'unrex_sync_2026_12', script: 'unrex-sync.js', backupEnv: 'UNREX_BACKUP_DIR' },
  { key: 'specs_fix_2026_12', script: 'specs-fix.js', backupEnv: 'SPECS_BACKUP_DIR' },
  { key: 'price_sync_2026_12', script: 'price-sync.js', backupEnv: 'PRICE_BACKUP_DIR' },
  { key: 'price_link_sync_2026_12', script: 'price-link-sync.js', backupEnv: 'PRICE_BACKUP_DIR' },
  { key: 'articles_sync_2026_12', script: 'articles-sync.js', backupEnv: 'ARTICLES_BACKUP_DIR' },
  // Bài agent viết lại: khoá đổi theo rewrite.json nên mỗi lần danh sách đổi thì chạy lại một lần
  { key: 'articles_rewrite_' + require('crypto').createHash('sha256').update(fs.readFileSync(path.join(__dirname, 'scripts/articles/rewrite.json'), 'utf8').replace(/\r\n/g, '\n')).digest('hex').slice(0, 12), script: 'articles-rewrite.js', backupEnv: 'ARTICLES_BACKUP_DIR' },
];
function runBrandSyncsOnce(i = 0) {
  if (!IS_MANAGED_DEPLOY || i >= BRAND_SYNCS.length) return;
  const job = BRAND_SYNCS[i];
  if (db.prepare('SELECT 1 FROM settings WHERE key=?').get(job.key)) return runBrandSyncsOnce(i + 1);
  const child = require('child_process').spawn(process.execPath,
    [path.join(__dirname, 'scripts', job.script), '--apply', '--base', `http://127.0.0.1:${PORT}`],
    { env: { ...process.env, ADMIN_TOKEN: createAdminSession(1), [job.backupEnv]: DATA_DIR }, stdio: 'inherit' });
  child.on('exit', code => {
    if (code !== 0) console.error(`${job.script} lỗi, sẽ thử lại ở lần khởi động sau.`);
    else db.prepare("INSERT INTO settings (key, value, updated_at) VALUES (?, 'done', datetime('now')) ON CONFLICT(key) DO UPDATE SET value='done', updated_at=excluded.updated_at").run(job.key);
    runBrandSyncsOnce(i + 1);
  });
}

function startServer() {
  const server = app.listen(PORT, () => {
    console.log(`\n✅ BongBanViet server chạy tại http://localhost:${PORT}`);
    console.log(`   Admin panel:  http://localhost:${PORT}/admin.html`);
    console.log(`   Website:      http://localhost:${PORT}/index.html\n`);
    runBrandSyncsOnce();
    newsImport.pingIndexNow({ db, enabled: IS_MANAGED_DEPLOY, absolutePublicUrl, urls: sitemapEntries });
  });
  server.on('error', err => {
    if (err.code === 'EADDRINUSE') {
      console.log(`⚠️  Port ${PORT} đang bận — đang tắt server cũ...`);
      killPortAndStart();
    } else {
      throw err;
    }
  });
}

startServer();
