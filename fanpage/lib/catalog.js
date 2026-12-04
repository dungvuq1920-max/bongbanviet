// Lấy dữ liệu công khai từ bongbanviet.com (sản phẩm, combo, bài kiến thức) và lưu tạm vào DB local
const { db, get, log } = require('./db');

const CATALOG_ROUTE = { 'cot-vot': 1, 'mat-vot': 1, bong: 1, ban: 1, 'do-thi-dau': 1, 'do-cu': 1 };
const CAT_LABEL = { 'cot-vot': 'Cốt vợt', 'mat-vot': 'Mặt vợt', bong: 'Bóng', ban: 'Bàn', 'do-thi-dau': 'Đồ thi đấu', 'combo-vot': 'Combo vợt', 'do-cu': 'Đồ cũ' };
const BRAND_LABEL = { butterfly: 'Butterfly', tibhar: 'Tibhar', unrex: 'Unrex', yinhe: 'Yinhe', khac: '' };

function priceNum(v) { const n = parseInt(String(v || '').replace(/[^\d]/g, ''), 10); return Number.isFinite(n) ? n : 0; }
function fmtPrice(v) {
  if (v == null || v === '') return '';
  const s = String(v).trim();
  const n = priceNum(s);
  if (!n) return '';
  return (/^từ\s/i.test(s) ? 'Từ ' : '') + n.toLocaleString('vi-VN') + '₫';
}
function productPath(p) {
  const c = String(p.category_slug || ''), b = String(p.brand_slug || ''), s = String(p.slug || '');
  if (CATALOG_ROUTE[c] && b && b !== 'khac' && s) return '/' + c + '/' + encodeURIComponent(b) + '/' + encodeURIComponent(s);
  return '/san-pham.html?id=' + encodeURIComponent(s);
}
function plain(html) {
  return String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n').trim();
}
function firstImage(p) {
  const imgs = (Array.isArray(p.images) ? p.images : []).filter(Boolean);
  if (!imgs.length && Array.isArray(p.variants)) for (const v of p.variants) if (v && v.image) imgs.push(v.image);
  return imgs[0] || '';
}
function displayPrice(p) {
  return fmtPrice(p.price) || (Array.isArray(p.variants) && p.variants.length ? fmtPrice(p.variants[0].price) : '');
}

async function getJson(path) {
  const base = get('site_url').replace(/\/$/, '');
  const r = await fetch(base + path, { signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'BBV-Fanpage-Local/1.0' } });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
}

async function refresh() {
  const [products, used, combos, articles] = await Promise.all([
    getJson('/api/products?limit=1000'),
    getJson('/api/products?condition=used&limit=500').catch(() => []),
    getJson('/api/combos'),
    getJson('/api/articles'),
  ]);
  const now = new Date().toISOString();
  const up = db.prepare(`INSERT INTO catalog (kind, slug, name, category, brand, price, in_stock, url, image, data, updated_at)
    VALUES (@kind, @slug, @name, @category, @brand, @price, @in_stock, @url, @image, @data, @updated_at)
    ON CONFLICT(kind, slug) DO UPDATE SET name=excluded.name, category=excluded.category, brand=excluded.brand, price=excluded.price,
      in_stock=excluded.in_stock, url=excluded.url, image=excluded.image, data=excluded.data, updated_at=excluded.updated_at`);
  const seen = new Set();
  const tx = db.transaction(() => {
    const all = new Map();
    for (const p of [...products, ...used]) all.set(p.slug, p);
    for (const p of all.values()) {
      seen.add('product:' + p.slug);
      up.run({ kind: 'product', slug: p.slug, name: p.name, category: p.category_slug || '', brand: p.brand_slug || '',
        price: displayPrice(p), in_stock: p.in_stock === false ? 0 : 1, url: productPath(p), image: firstImage(p), data: JSON.stringify(p), updated_at: now });
    }
    for (const c of combos) {
      seen.add('combo:' + c.slug);
      up.run({ kind: 'combo', slug: c.slug, name: c.name, category: 'combo-vot', brand: '', price: fmtPrice(c.price),
        in_stock: c.in_stock === false ? 0 : 1, url: '/combo-vot.html', image: (c.images || [])[0] || '', data: JSON.stringify(c), updated_at: now });
    }
    for (const a of articles) {
      seen.add('article:' + a.slug);
      up.run({ kind: 'article', slug: a.slug, name: a.title, category: a.category || 'kien-thuc', brand: '', price: '',
        in_stock: 1, url: '/kien-thuc.html#' + encodeURIComponent(a.slug), image: a.cover_image || '', data: JSON.stringify(a), updated_at: now });
    }
    // Xoá mục đã bị gỡ khỏi web
    for (const r of db.prepare('SELECT kind, slug FROM catalog').all()) {
      if (!seen.has(r.kind + ':' + r.slug)) db.prepare('DELETE FROM catalog WHERE kind = ? AND slug = ?').run(r.kind, r.slug);
    }
  });
  tx();
  const counts = { product: products.length + used.length, combo: combos.length, article: articles.length };
  log('info', `Đã đồng bộ dữ liệu web: ${counts.product} sản phẩm, ${counts.combo} combo, ${counts.article} bài kiến thức`);
  return counts;
}

function item(kind, slug) {
  const r = db.prepare('SELECT * FROM catalog WHERE kind = ? AND slug = ?').get(kind, slug);
  if (!r) return null;
  r.data = JSON.parse(r.data || '{}');
  return r;
}

// Bản tóm tắt dữ liệu thật để đưa cho người viết bài — chỉ dữ kiện có trong web
function factSheet(kind, slug) {
  const it = item(kind, slug);
  if (!it) return null;
  const d = it.data;
  const lines = [];
  if (kind === 'product') {
    lines.push(`Tên: ${d.name}`);
    if (CAT_LABEL[d.category_slug]) lines.push(`Loại: ${CAT_LABEL[d.category_slug]}`);
    if (BRAND_LABEL[d.brand_slug] !== undefined ? BRAND_LABEL[d.brand_slug] : d.brand_slug) lines.push(`Hãng: ${BRAND_LABEL[d.brand_slug] ?? d.brand_slug}`);
    if (d.condition === 'used') lines.push('Tình trạng: đồ đã qua sử dụng');
    lines.push(`Giá: ${it.price || 'liên hệ báo giá'}`);
    lines.push(`Còn hàng: ${it.in_stock ? 'có' : 'tạm hết'}`);
    const specs = d.specs && typeof d.specs === 'object' ? Object.entries(d.specs).filter(([, v]) => v !== '' && v != null) : [];
    if (specs.length) lines.push('Thông số: ' + specs.map(([k, v]) => `${k}: ${v}`).join('; '));
    if (Array.isArray(d.variants) && d.variants.length) {
      lines.push('Phiên bản: ' + d.variants.slice(0, 8).map(v => [v.name, fmtPrice(v.price)].filter(Boolean).join(' – ')).join('; '));
    }
    const desc = plain(d.description) || plain((d.variants || []).map(v => v.desc || '').join('\n'));
    if (desc) lines.push('Mô tả trên web:\n' + desc.slice(0, 2500));
  } else if (kind === 'combo') {
    lines.push(`Tên combo: ${d.name}`, `Trình độ: ${d.level || ''}`, `Cốt: ${d.blade || ''}`, `Mặt thuận tay: ${d.rubber_fh || ''}`, `Mặt trái tay: ${d.rubber_bh || ''}`,
      `Giá: ${it.price || 'liên hệ báo giá'}`);
    if (d.description) lines.push('Mô tả: ' + plain(d.description).slice(0, 1500));
  } else {
    lines.push(`Tiêu đề bài: ${d.title}`);
    if (d.excerpt) lines.push(`Tóm tắt: ${plain(d.excerpt)}`);
    lines.push('Nội dung bài trên web:\n' + plain(d.content).slice(0, 4000));
  }
  return { item: it, text: lines.join('\n') };
}

function absUrl(p) {
  if (!p) return '';
  if (/^https?:\/\//i.test(p)) return p;
  return get('site_url').replace(/\/$/, '') + (p.startsWith('/') ? '' : '/') + p;
}
function trackedLink(path, campaign) {
  if (!path) return '';
  const u = new URL(absUrl(path));
  u.searchParams.set('utm_source', 'facebook');
  u.searchParams.set('utm_medium', 'social');
  u.searchParams.set('utm_campaign', campaign || 'fanpage');
  return u.toString();
}

module.exports = { refresh, item, factSheet, absUrl, trackedLink, fmtPrice, plain, CAT_LABEL, BRAND_LABEL };
