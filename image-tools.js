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

  const DEFAULTS = { size: 1200, padding: 8, logo: 'corner', opacity: 14, logoSize: 16, background: '#ffffff', trim: true, whiten: true };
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
      whiten: o.whiten !== false,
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

  /* Làm phẳng nền: loang từ mép ảnh qua các điểm gần trắng/xám nhạt (nền chụp, bóng đổ mờ)
   * và đưa chúng về đúng màu nền. Vùng trắng nằm BÊN TRONG sản phẩm (logo, chữ trên mặt vợt) không bị đụng tới
   * vì không nối liền với mép ảnh. */
  async function whitenBackground(buf, bgHex) {
    const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width: w, height: h } = info; const n = w * h;
    const bg = [1, 3, 5].map(i => parseInt(bgHex.slice(i, i + 2), 16));
    const nearWhite = (p) => { const r = data[p * 3], g = data[p * 3 + 1], b = data[p * 3 + 2]; const mn = Math.min(r, g, b); return mn >= 200 && Math.max(r, g, b) - mn <= 24; };
    const seen = new Uint8Array(n); const queue = new Int32Array(n); let head = 0, tail = 0;
    const push = (p) => { if (!seen[p] && nearWhite(p)) { seen[p] = 1; queue[tail++] = p; } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (head < tail) {
      const p = queue[head++]; const x = p % w;
      if (x > 0) push(p - 1); if (x < w - 1) push(p + 1);
      if (p >= w) push(p - w); if (p < n - w) push(p + w);
    }
    for (let p = 0; p < n; p++) {
      if (!seen[p]) continue;
      const i = p * 3; const mn = Math.min(data[i], data[i + 1], data[i + 2]);
      // Chuyển mềm: rất sáng → nền hẳn; hơi xám → hoà một phần, tránh viền răng cưa quanh sản phẩm.
      const t = mn >= 236 ? 1 : (mn - 200) / 36;
      for (let c = 0; c < 3; c++) data[i + c] = Math.round(data[i + c] + (bg[c] - data[i + c]) * t);
    }
    return sharp(data, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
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
    let product = await img.resize(box, box, { fit: 'inside', withoutEnlargement: false, background: o.background }).toBuffer();
    if (o.whiten) product = await whitenBackground(product, o.background);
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

  /* Chuẩn hoá 1 sản phẩm: ảnh chính + ảnh biến thể. Ảnh đã chuẩn hoá (/std/) được giữ nguyên. */
  async function normalizeProduct(id, options) {
    const row = db.prepare('SELECT * FROM products WHERE id=?').get(id);
    if (!row) { const e = new Error('Không tìm thấy sản phẩm'); e.status = 404; throw e; }
    const o = cleanOptions(options);
    const images = parse(row.images, []);
    const variants = parse(row.variants, []);
    const done = new Map(); const errors = [];
    async function convert(src) {
      if (!src) return src;
      if (String(src).includes('/images/products/std/')) return src;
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
    return { ok: errors.length === 0, changed, converted: [...done.values()].filter(v => v.includes('/std/')).length, errors };
  }

  /* Đưa ảnh của sản phẩm về ảnh gốc (trước mọi lần chuẩn hoá) nhưng giữ nguyên các thay đổi khác,
   * ví dụ giá biến thể sửa sau khi chuẩn hoá. Dùng khi chuẩn hoá lại bằng thuật toán mới. */
  function restoreOriginals(id) {
    const jobs = db.prepare('SELECT * FROM image_jobs WHERE product_id=? AND reverted=0 ORDER BY id ASC').all(id);
    if (!jobs.length) return false;
    const row = db.prepare('SELECT images, variants FROM products WHERE id=?').get(id);
    const origImages = parse(jobs[0].before_images, []);
    const origVariants = parse(jobs[0].before_variants, []);
    const cur = parse(row.images, []);
    const images = cur.every(x => String(x).includes('/std/')) && cur.length === origImages.length ? origImages : cur.map((x, i) => (String(x).includes('/std/') && origImages[i]) ? origImages[i] : x);
    const variants = parse(row.variants, []).map((v, i) => (v && v.image && String(v.image).includes('/std/') && origVariants[i] && origVariants[i].image) ? { ...v, image: origVariants[i].image } : v);
    db.transaction(() => {
      db.prepare('UPDATE products SET images=?, variants=? WHERE id=?').run(JSON.stringify(images), JSON.stringify(variants), id);
      db.prepare('UPDATE image_jobs SET reverted=1 WHERE product_id=? AND reverted=0').run(id);
    })();
    return true;
  }

  app.post('/api/admin/images/normalize/:id', requireAuth, async (req, res) => {
    try { res.json(await normalizeProduct(req.params.id, req.body?.options)); }
    catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });

  /* Chuẩn hoá đồng loạt một lần (chạy nền sau khi khởi động). Đánh dấu trong bảng settings để không chạy lại.
   * Đổi BATCH_KEY khi muốn chạy lại toàn bộ với thuật toán mới. */
  const BATCH_KEY = 'image_batch_2026_12_whiten';
  const batch = { running: false, done: 0, total: 0, errors: 0, finishedAt: null };
  async function runBatch() {
    if (batch.running) return;
    const flag = db.prepare('SELECT value FROM settings WHERE key=?').get(BATCH_KEY);
    if (flag && flag.value === 'done') return;
    const ids = db.prepare("SELECT id FROM products WHERE images IS NOT NULL AND TRIM(images) NOT IN ('', '[]') ORDER BY category_slug, sort_order").all().map(r => r.id);
    Object.assign(batch, { running: true, done: 0, total: ids.length, errors: 0 });
    console.log(`[ảnh] Bắt đầu chuẩn hoá ${ids.length} sản phẩm`);
    for (const id of ids) {
      try { restoreOriginals(id); const r = await normalizeProduct(id, DEFAULTS); if (!r.ok) batch.errors++; }
      catch (e) { batch.errors++; console.warn('[ảnh]', id, e.message); }
      batch.done++;
    }
    db.prepare("INSERT INTO settings (key, value, updated_at) VALUES (?, 'done', datetime('now')) ON CONFLICT(key) DO UPDATE SET value='done', updated_at=excluded.updated_at").run(BATCH_KEY);
    Object.assign(batch, { running: false, finishedAt: new Date().toISOString() });
    console.log(`[ảnh] Xong: ${batch.done} sản phẩm, ${batch.errors} có lỗi (giữ ảnh gốc)`);
    if (typeof opts.onBatchDone === 'function') { try { opts.onBatchDone(); } catch { /* bỏ qua */ } }
  }
  if (opts.autoBatch) setTimeout(() => runBatch().catch(e => { batch.running = false; console.error('[ảnh] batch lỗi', e.message); }), 15000);
  app.get('/api/admin/images/batch', requireAuth, (_req, res) => res.json(batch));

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

  return { render, normalizeProduct, runBatch };
};
