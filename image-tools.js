/* Chuẩn hoá ảnh sản phẩm: cắt viền thừa → đặt sản phẩm giữa khung vuông nền trắng
 * → logo chìm → WebP cùng một kích thước.
 * Ảnh gốc KHÔNG bị ghi đè: ảnh mới lưu ở /images/products/std/, lịch sử lưu ở bảng image_jobs để hoàn tác.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

module.exports = function setupImageTools(app, db, opts) {
  const { requireAuth, DATA_DIR, ROOT_DIR, PUBLIC_SITE_URL, IS_MANAGED_DEPLOY } = opts;
  const resolveImage = opts.resolveImage || ((s) => s);
  const OUT_DIR = path.join(DATA_DIR, 'images', 'products', 'std');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const LOGO_FILE = path.join(ROOT_DIR, 'logo_bongbanviet.png');

  db.exec(`CREATE TABLE IF NOT EXISTS image_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id TEXT NOT NULL,
    before_images TEXT NOT NULL,
    before_variants TEXT NOT NULL,
    after_images TEXT NOT NULL,
    options TEXT DEFAULT '{}',
    reverted INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  const DEFAULTS = { size: 1200, padding: 8, logo: 'corner', opacity: 14, logoSize: 16, background: '#ffffff', trim: true };
  function cleanOptions(o = {}) {
    const n = (v, min, max, d) => { const x = Number(v); return Number.isFinite(x) ? Math.max(min, Math.min(max, x)) : d; };
    return {
      size: [800, 1000, 1200, 1500].includes(Number(o.size)) ? Number(o.size) : DEFAULTS.size,
      padding: n(o.padding, 0, 25, DEFAULTS.padding),
      logo: ['corner', 'center', 'none'].includes(o.logo) ? o.logo : DEFAULTS.logo,
      opacity: n(o.opacity, 4, 60, DEFAULTS.opacity),
      logoSize: n(o.logoSize, 8, 45, DEFAULTS.logoSize),
      background: /^#[0-9a-f]{6}$/i.test(o.background || '') ? o.background : DEFAULTS.background,
      trim: o.trim !== false,
    };
  }

  async function loadSource(src) {
    const v = String(src || '').trim().replace(/\?.*$/, '');
    if (!v) throw new Error('Thiếu ảnh');
    if (v.startsWith('/images/')) {
      const rel = v.replace(/^\/+/, '');
      for (const base of [DATA_DIR, ROOT_DIR]) {
        const file = path.join(base, rel);
        if (file.startsWith(base) && fs.existsSync(file)) return fs.promises.readFile(file);
      }
      // Local dev: ảnh upload nằm trên volume production.
      if (!IS_MANAGED_DEPLOY && v.startsWith('/images/products/')) return fetchBuffer(PUBLIC_SITE_URL + v);
      throw new Error('Không tìm thấy file ảnh ' + v);
    }
    if (v.startsWith(PUBLIC_SITE_URL + '/images/')) return loadSource(v.slice(PUBLIC_SITE_URL.length));
    throw new Error('Chỉ xử lý ảnh nằm trên website (đường dẫn /images/…)');
  }
  async function fetchBuffer(url) {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`Tải ảnh lỗi HTTP ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 25 * 1024 * 1024) throw new Error('Ảnh quá lớn');
    return buf;
  }

  let logoCache = null;
  async function logoLayer(o, canvas) {
    if (o.logo === 'none' || !fs.existsSync(LOGO_FILE)) return null;
    const w = Math.round(canvas * o.logoSize / 100);
    const key = `${w}:${o.opacity}`;
    if (logoCache && logoCache.key === key) return logoCache.buf;
    const alpha = Math.round(255 * o.opacity / 100);
    // Logo tròn: cắt theo hình tròn rồi giảm độ đậm toàn bộ (kể cả nền trắng của logo).
    const mask = Buffer.from(`<svg width="${w}" height="${w}"><circle cx="${w / 2}" cy="${w / 2}" r="${w / 2}" fill="#fff" fill-opacity="${(alpha / 255).toFixed(3)}"/></svg>`);
    const buf = await sharp(LOGO_FILE).resize(w, w, { fit: 'cover' }).ensureAlpha()
      .composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
    logoCache = { key, buf };
    return buf;
  }

  async function render(src, options) {
    const o = cleanOptions(options);
    const input = await loadSource(src);
    let img = sharp(input, { failOn: 'none' }).rotate().flatten({ background: o.background });
    if (o.trim) {
      try {
        const trimmed = await img.clone().trim({ threshold: 18 }).toBuffer({ resolveWithObject: true });
        // Bỏ qua trim nếu cắt mất gần hết ảnh (ảnh nền phức tạp).
        if (trimmed.info.width > 40 && trimmed.info.height > 40) img = sharp(trimmed.data);
      } catch { /* ảnh không trim được thì dùng nguyên bản */ }
    }
    const box = Math.round(o.size * (1 - 2 * o.padding / 100));
    const product = await img.resize(box, box, { fit: 'inside', withoutEnlargement: false, background: o.background }).toBuffer();
    const meta = await sharp(product).metadata();
    const layers = [{ input: product, left: Math.round((o.size - meta.width) / 2), top: Math.round((o.size - meta.height) / 2) }];
    const logo = await logoLayer(o, o.size);
    if (logo) {
      const lw = Math.round(o.size * o.logoSize / 100);
      const margin = Math.round(o.size * 0.035);
      layers.push(o.logo === 'center'
        ? { input: logo, left: Math.round((o.size - lw) / 2), top: Math.round((o.size - lw) / 2) }
        : { input: logo, left: o.size - lw - margin, top: o.size - lw - margin });
    }
    return sharp({ create: { width: o.size, height: o.size, channels: 3, background: o.background } })
      .composite(layers).webp({ quality: 86 }).toBuffer();
  }

  function slugBase(src) {
    return path.basename(String(src).replace(/\?.*$/, '')).replace(/\.[a-z0-9]+$/i, '').replace(/[^a-z0-9_-]+/gi, '-').slice(0, 60) || 'img';
  }
  const parse = (v, fb) => { try { return JSON.parse(v); } catch { return fb; } };

  /* Xem trước 1 ảnh (không lưu) */
  app.post('/api/admin/images/preview', requireAuth, async (req, res) => {
    try {
      const buf = await render(req.body?.src, req.body?.options);
      res.setHeader('Cache-Control', 'no-store');
      res.type('image/webp').send(buf);
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  /* Áp dụng cho 1 sản phẩm: ảnh chính + ảnh biến thể */
  app.post('/api/admin/images/normalize/:id', requireAuth, async (req, res) => {
    const row = db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
    const o = cleanOptions(req.body?.options);
    const images = parse(row.images, []);
    const variants = parse(row.variants, []);
    const done = new Map(); const errors = [];
    async function convert(src) {
      if (!src) return src;
      if (String(src).includes('/images/products/std/')) return src; // đã chuẩn hoá
      if (done.has(src)) return done.get(src);
      try {
        const buf = await render(src, o);
        const name = `${row.slug || row.id}-${slugBase(src)}-${o.size}.webp`.replace(/[^a-z0-9._-]+/gi, '-');
        await fs.promises.writeFile(path.join(OUT_DIR, name), buf);
        const out = `/images/products/std/${name}?v=${Date.now().toString(36)}`;
        done.set(src, out); return out;
      } catch (e) { errors.push(`${src}: ${e.message}`); done.set(src, src); return src; }
    }
    const newImages = []; for (const s of images) newImages.push(await convert(s));
    const newVariants = []; for (const v of variants) newVariants.push(v && v.image ? { ...v, image: await convert(v.image) } : v);
    const changed = JSON.stringify(newImages) !== JSON.stringify(images) || JSON.stringify(newVariants) !== JSON.stringify(variants);
    if (changed) {
      db.transaction(() => {
        db.prepare('INSERT INTO image_jobs (product_id, before_images, before_variants, after_images, options) VALUES (?,?,?,?,?)')
          .run(row.id, row.images || '[]', row.variants || '[]', JSON.stringify(newImages), JSON.stringify(o));
        db.prepare("UPDATE products SET images=?, variants=?, updated_at=datetime('now') WHERE id=?")
          .run(JSON.stringify(newImages), JSON.stringify(newVariants), row.id);
      })();
    }
    res.json({ ok: errors.length === 0, changed, converted: [...done.values()].filter(v => v.includes('/std/')).length, errors });
  });

  /* Hoàn tác lần chuẩn hoá gần nhất của sản phẩm */
  app.post('/api/admin/images/revert/:id', requireAuth, (req, res) => {
    const job = db.prepare('SELECT * FROM image_jobs WHERE product_id=? AND reverted=0 ORDER BY id DESC LIMIT 1').get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Không có lần chuẩn hoá nào để hoàn tác' });
    db.transaction(() => {
      db.prepare("UPDATE products SET images=?, variants=?, updated_at=datetime('now') WHERE id=?").run(job.before_images, job.before_variants, job.product_id);
      db.prepare('UPDATE image_jobs SET reverted=1 WHERE id=?').run(job.id);
    })();
    res.json({ ok: true });
  });

  /* Tổng quan: sản phẩm nào đã/chưa chuẩn hoá */
  app.get('/api/admin/images/status', requireAuth, (_req, res) => {
    const rows = db.prepare('SELECT id, slug, name, category_slug, images FROM products ORDER BY category_slug, sort_order, name').all();
    const jobs = new Set(db.prepare('SELECT DISTINCT product_id FROM image_jobs WHERE reverted=0').all().map(r => r.product_id));
    res.json(rows.map(r => {
      const imgs = parse(r.images, []);
      return { id: r.id, slug: r.slug, name: r.name, category_slug: r.category_slug, images: imgs.length,
        first: imgs[0] ? resolveImage(imgs[0]) || imgs[0] : '', standardized: imgs.length > 0 && imgs.every(s => String(s).includes('/std/')), can_revert: jobs.has(r.id) };
    }));
  });

  return { render };
};
