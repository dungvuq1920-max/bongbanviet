// Nguồn ảnh THẬT cho bài đăng (không dùng ảnh AI, không tải lại ảnh báo chí):
//  1. Album ảnh sản phẩm trên bongbanviet.com (nhiều góc chụp của cùng sản phẩm)
//  2. Wikimedia Commons — chỉ ảnh có giấy phép cho phép dùng thương mại (CC BY, CC BY-SA, CC0, phạm vi công cộng), luôn ghi tác giả + giấy phép
//  3. Ảnh sản phẩm trên trang chính thức của hãng (og:image của trang sản phẩm) — ghi "Ảnh: <hãng>"
// Ảnh tải về được lưu vào Kho media (source = 'licensed' | 'brand') kèm dòng ghi công trong ghi chú.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const { db, log, MEDIA_DIR } = require('./db');
const catalog = require('./catalog');

const UA = 'BBV-Fanpage-Local/1.0 (shop fanpage tool; https://bongbanviet.com)';

// ---------- 1. Album ảnh sản phẩm ----------
function productGallery(ref, n = 4) {
  const [k, s] = String(ref || '').split(':');
  const it = k && s ? catalog.item(k, s) : null;
  if (!it) return [];
  const d = it.data || {};
  const imgs = [it.image, ...(Array.isArray(d.images) ? d.images : []), ...(Array.isArray(d.variants) ? d.variants.map(v => v && v.image) : [])].filter(Boolean);
  // Bỏ trùng theo tên file (bỏ query ?v=)
  const seen = new Set(), out = [];
  for (const u of imgs) { const key = String(u).split('?')[0]; if (!seen.has(key)) { seen.add(key); out.push({ type: 'web', url: catalog.absUrl(u) }); } }
  return out.slice(0, n);
}

// ---------- Lưu ảnh tải về vào kho ----------
async function saveRemote(url, { source, note, topic = '', product_slug = '', minW = 700 }) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  const meta = await sharp(buf).metadata();
  if (!meta.width || meta.width < minW) throw new Error('ảnh quá nhỏ');
  const file = Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex') + '-' + source + '.jpg';
  const out = await sharp(buf).rotate().flatten({ background: '#ffffff' }).resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  fs.writeFileSync(path.join(MEDIA_DIR, file), out);
  const m = await sharp(out).metadata();
  return db.prepare(`INSERT INTO media (file, original_name, kind, mime, size, width, height, source, topic, product_slug, note) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(file, url.split('/').pop().slice(0, 120), 'image', 'image/jpeg', out.length, m.width, m.height, source, topic, product_slug, note).lastInsertRowid;
}

// ---------- 2. Wikimedia Commons ----------
const strip = s => String(s || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/\s+/g, ' ').trim();
// Giấy phép cho phép dùng thương mại; loại NC (phi thương mại), ND (không phái sinh)
function okLicense(short) {
  const s = String(short || '');
  if (/\bNC\b|NoDeriv|\bND\b|non-?commercial|fair use/i.test(s)) return false;
  return /^(CC BY(-SA)? [\d.]+|CC BY(-SA)?$|CC0|Public domain|PD\b|Attribution)/i.test(s.trim());
}

async function commonsSearch(query, n = 1) {
  const u = new URL('https://commons.wikimedia.org/w/api.php');
  const p = { action: 'query', format: 'json', generator: 'search', gsrsearch: `${query} filetype:bitmap`, gsrnamespace: '6', gsrlimit: '20',
    prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '1600', origin: '*' };
  for (const [k, v] of Object.entries(p)) u.searchParams.set(k, v);
  const j = await fetch(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) }).then(r => r.json());
  const pages = Object.values((j.query && j.query.pages) || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
  const words = query.toLowerCase().split(/\s+/).filter(w => w.length > 2);
  const out = [];
  for (const pg of pages) {
    const ii = (pg.imageinfo || [])[0];
    if (!ii || !/image\/(jpeg|png)/.test(ii.mime) || (ii.width || 0) < 900) continue;
    const md = ii.extmetadata || {};
    const lic = strip(md.LicenseShortName && md.LicenseShortName.value);
    if (!okLicense(lic)) continue;
    // Bỏ ảnh có hạn chế quyền nhân thân/nhãn hiệu
    if (strip(md.Restrictions && md.Restrictions.value)) continue;
    // Tên file phải chứa từ khoá chính (tránh ảnh không liên quan)
    const title = pg.title.toLowerCase();
    if (words.length && !words.every(w => title.includes(w))) continue;
    out.push({
      title: pg.title.replace(/^File:/, ''), url: ii.thumburl || ii.url, page: ii.descriptionurl,
      artist: strip(md.Artist && md.Artist.value).slice(0, 80) || 'Không rõ tác giả', license: lic,
      date: strip(md.DateTimeOriginal && md.DateTimeOriginal.value).slice(0, 10),
    });
    if (out.length >= n) break;
  }
  return out;
}

// Ảnh tư liệu cho một ý tưởng (tay vợt, trận đấu, lịch sử) → id media trong kho
async function commonsFor(query, topic) {
  const hit = (await commonsSearch(query, 1))[0];
  if (!hit) return null;
  const dup = db.prepare(`SELECT id FROM media WHERE source = 'licensed' AND original_name = ?`).get(hit.url.split('/').pop().slice(0, 120));
  if (dup) return dup.id;
  const credit = `Ảnh tư liệu: ${hit.artist} / Wikimedia Commons (${hit.license})`;
  const id = await saveRemote(hit.url, { source: 'licensed', topic, note: `${credit} — ${hit.title}${hit.date ? ', chụp ' + hit.date : ''} — ${hit.page}`, minW: 900 });
  log('info', `Lấy ảnh Wikimedia Commons "${hit.title}" (${hit.license})`);
  return id;
}

// ---------- 3. Ảnh từ trang chính thức của hãng ----------
const BRAND_HOSTS = { 'butterfly.tt': 'Butterfly', 'butterfly-global.com': 'Butterfly', 'butterflyonline.com': 'Butterfly', 'butterfly-online.com': 'Butterfly',
  'tibhar.info': 'Tibhar', 'tibhar.com': 'Tibhar', 'tibhar.de': 'Tibhar', 'yinhe.com.cn': 'Yinhe', 'milkywaytt.com': 'Yinhe', 'hoachau.vn': 'Unrex',
  'stiga.com': 'Stiga', 'stigasports.com': 'Stiga', 'nittaku.com': 'Nittaku', 'xiom.co.kr': 'Xiom', 'donic.com': 'Donic', 'dhs-sports.com': 'DHS' };
function brandOf(url) {
  try { const h = new URL(url).hostname.replace(/^www\./, ''); for (const [d, b] of Object.entries(BRAND_HOSTS)) if (h === d || h.endsWith('.' + d)) return b; } catch { /* url lỗi */ }
  return '';
}
async function brandImageFor(pageUrl, topic) {
  const brand = brandOf(pageUrl);
  if (!brand) return null;
  const html = await fetch(pageUrl, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) }).then(r => r.ok ? r.text() : '');
  const m = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  if (!m) return null;
  const img = new URL(m[1].replace(/&amp;/g, '&'), pageUrl).toString();
  // Bỏ ảnh chia sẻ mặc định của trang (logo/banner chung), chỉ lấy ảnh riêng của sản phẩm
  if (/default|logo|placeholder|no[-_]?image|common\/ogp|\/ogp\.(png|jpe?g)$/i.test(img)) return null;
  const dup = db.prepare(`SELECT id FROM media WHERE source = 'brand' AND note LIKE ?`).get('%' + img + '%');
  if (dup) return dup.id;
  const id = await saveRemote(img, { source: 'brand', topic, note: `Ảnh: ${brand} (trang chính thức) — ${img}`, minW: 600 });
  log('info', `Lấy ảnh sản phẩm từ trang ${brand}`);
  return id;
}

// ---------- Bổ sung ảnh thật cho bài trước khi viết ----------
const COMMONS_TOPICS = new Set(['van-dong-vien', 'tran-kinh-dien', 'lich-su']);
const BRAND_TOPICS = new Set(['san-pham-moi', 'danh-gia', 'dung-cu']);
async function enrich(c) {
  if (!c.idea_id) return c;
  const idea = db.prepare('SELECT * FROM ideas WHERE id = ?').get(c.idea_id);
  if (!idea) return c;
  const hasMedia = (c.media || []).length > 0;
  try {
    // Sản phẩm: album nhiều ảnh của tất cả sản phẩm liên quan (mỗi sản phẩm 1–2 ảnh)
    const prods = JSON.parse(idea.products || '[]');
    if (BRAND_TOPICS.has(idea.topic) && prods.length > 1) {
      const media = prods.flatMap(ref => productGallery(ref, prods.length > 2 ? 1 : 2)).slice(0, 4);
      if (media.length > 1) return { ...c, media, format: 'album' };
    }
    if (BRAND_TOPICS.has(idea.topic) && !hasMedia && idea.source_url) {
      const id = await brandImageFor(idea.source_url, 'review');
      if (id) return { ...c, media: [{ type: 'media', id }], format: 'photo' };
    }
    if (COMMONS_TOPICS.has(idea.topic) && idea.image_query && (!hasMedia || c.format === 'link')) {
      const id = await commonsFor(idea.image_query, 'tin-tuc');
      if (id) return { ...c, media: [{ type: 'media', id }, ...(c.media || [])].slice(0, 4), format: c.media && c.media.length ? 'album' : 'photo' };
    }
  } catch (e) { log('warn', 'Tìm ảnh minh hoạ lỗi: ' + e.message); }
  return c;
}

// Dòng ghi công ảnh (Commons/hãng) để chèn vào cuối bài
function creditLine(media) {
  const out = [];
  for (const m of media || []) {
    if (m.type !== 'media') continue;
    const r = db.prepare('SELECT source, note FROM media WHERE id = ?').get(m.id);
    if (r && (r.source === 'licensed' || r.source === 'brand')) out.push(String(r.note).split(' — ')[0]);
  }
  return [...new Set(out)].join('\n');
}

module.exports = { productGallery, commonsSearch, commonsFor, brandImageFor, brandOf, enrich, creditLine, okLicense };
