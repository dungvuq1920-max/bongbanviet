// BÓNG BÀN VIỆT — App fanpage tự động (chạy trên máy, chỉ mở ở 127.0.0.1)
// Chạy: npm run fanpage  → http://localhost:24700
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const sharp = require('sharp');

const store = require('./lib/db');
const { db, get, set, all, log, MEDIA_DIR } = store;
const catalog = require('./lib/catalog');
const writer = require('./lib/writer');
const fb = require('./lib/facebook');
const scheduler = require('./lib/scheduler');

const PORT = Number(process.env.FANPAGE_PORT) || 24700;
const APP_TOKEN = crypto.randomBytes(18).toString('hex'); // chống trang web lạ gọi API localhost
const SECRET = new Set(['page_token', 'anthropic_key', 'app_secret']);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

app.get(['/', '/index.html'], (req, res) => {
  const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8').replace('__APP_TOKEN__', APP_TOKEN);
  res.set('Cache-Control', 'no-store').type('html').send(html);
});
app.use('/assets', express.static(path.join(__dirname, 'public'), { maxAge: 0 }));
app.use('/media', express.static(MEDIA_DIR, { maxAge: '1d' }));
app.use('/site-images', express.static(path.join(__dirname, '..', 'images'), { maxAge: '1d' }));

app.use('/api', (req, res, next) => {
  if (req.get('x-app-token') !== APP_TOKEN) return res.status(403).json({ error: 'Phiên đã cũ — tải lại trang' });
  next();
});
const wrap = fn => (req, res) => Promise.resolve(fn(req, res)).catch(e => {
  console.error(e);
  res.status(e.status && e.status < 600 && e.status >= 400 ? (e.status === 401 ? 400 : e.status) : 500).json({ error: e.message || String(e) });
});

// ---------- Trạng thái & cài đặt ----------
const tail = v => (v ? '••••' + String(v).slice(-4) : '');
function publicSettings() {
  const s = all();
  for (const k of SECRET) { s['has_' + k] = !!s[k]; s[k + '_tail'] = tail(s[k]); delete s[k]; }
  s.env_anthropic = !!process.env.ANTHROPIC_API_KEY;
  s.engine = writer.engine();
  s.cli_path = writer.claudeBin();
  return s;
}
app.get('/api/state', wrap(async (req, res) => {
  const counts = {};
  for (const r of db.prepare('SELECT status, COUNT(*) n FROM posts GROUP BY status').all()) counts[r.status] = r.n;
  const cat = {};
  for (const r of db.prepare('SELECT kind, COUNT(*) n FROM catalog GROUP BY kind').all()) cat[r.kind] = r.n;
  const media = db.prepare(`SELECT COUNT(*) n, SUM(kind='video') v, SUM(source='real') r FROM media`).get();
  const upcoming = scheduler.slotsAhead(7).map(at => {
    const a = new Date(at.getTime() - 30 * 60e3).toISOString(), b = new Date(at.getTime() + 30 * 60e3).toISOString();
    const p = db.prepare(`SELECT id, status, pillar, format, title FROM posts WHERE status NOT IN ('rejected','failed') AND scheduled_at BETWEEN ? AND ? LIMIT 1`).get(a, b);
    return { at: at.toISOString(), post: p || null };
  });
  res.json({ settings: publicSettings(), counts, catalog: cat, media, mix: writer.mixStatus(), upcoming, pillars: writer.PILLARS,
    log: db.prepare('SELECT * FROM log ORDER BY id DESC LIMIT 40').all() });
}));
app.put('/api/settings', wrap(async (req, res) => {
  const body = req.body || {};
  for (const [k, v] of Object.entries(body)) {
    if (!(k in store.DEFAULTS)) continue;
    if (SECRET.has(k) && (v == null || v === '')) continue; // để trống = giữ nguyên
    set(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v).trim());
  }
  if (body.clear_page_token) { for (const k of ['page_token', 'page_name', 'page_picture', 'page_link']) set(k, ''); set('paused', '1'); }
  if (body.clear_anthropic_key) set('anthropic_key', '');
  if (body.clear_app_secret) set('app_secret', '');
  log('info', 'Đã lưu cài đặt' + (body.paused === '0' || body.paused === false ? ' — BẬT tự đăng' : body.paused === '1' || body.paused === true ? ' — tạm dừng tự đăng' : ''));
  res.json({ ok: true, settings: publicSettings() });
}));
app.post('/api/fb/check', wrap(async (req, res) => res.json(await fb.check())));
// Kết nối page: token người dùng → danh sách page. Page token giữ trong bộ nhớ máy chủ, không gửi về trình duyệt.
const pendingPages = new Map();
app.post('/api/fb/pages', wrap(async (req, res) => {
  const r = await fb.listPages((req.body || {}).user_token);
  pendingPages.clear();
  for (const p of r.pages) pendingPages.set(p.id, p);
  res.json({ ...r, pages: r.pages.map(({ token, ...p }) => ({ ...p, can_post: p.tasks.includes('CREATE_CONTENT') || p.tasks.includes('MANAGE') })) });
}));
app.post('/api/fb/connect', wrap(async (req, res) => {
  const p = pendingPages.get(String((req.body || {}).page_id || ''));
  if (!p) throw Object.assign(new Error('Danh sách page đã cũ — bấm "Tìm page" lại'), { status: 400 });
  set('page_id', p.id); set('page_token', p.token);
  set('page_name', p.name); set('page_picture', p.picture); set('page_link', p.link);
  pendingPages.clear();
  log('info', `Đã kết nối page "${p.name}"`);
  res.json(await fb.check());
}));
app.get('/api/log', wrap(async (req, res) => {
  const n = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
  res.json(db.prepare('SELECT * FROM log ORDER BY id DESC LIMIT ?').all(n));
}));
app.post('/api/claude/test', wrap(async (req, res) => {
  const eng = writer.engine();
  if (eng === 'claude-code') {
    const r = await writer.runClaudeCode({ prompt: 'Trả lời đúng một chữ: OK', model: get('claude_model'), timeout: 120000 });
    return res.json({ ok: true, model: (r.model || get('claude_model')) + ' qua Claude Code' });
  }
  if (eng !== 'api') throw Object.assign(new Error('Chưa có Claude Code trên máy hoặc API key'), { status: 400 });
  const Anthropic = require('@anthropic-ai/sdk');
  const Client = Anthropic.default || Anthropic;
  const client = new Client({ apiKey: get('anthropic_key'), timeout: 30000, maxRetries: 0 });
  const r = await client.messages.create({ model: get('claude_model'), max_tokens: 30, messages: [{ role: 'user', content: 'Trả lời đúng một chữ: OK' }] });
  res.json({ ok: true, model: r.model });
}));

// ---------- Dữ liệu web ----------
app.post('/api/catalog/refresh', wrap(async (req, res) => res.json(await catalog.refresh())));
app.get('/api/catalog', wrap(async (req, res) => {
  const q = `%${String(req.query.q || '').trim()}%`;
  const kinds = String(req.query.kind || 'product,combo,article').split(',');
  const rows = db.prepare(`SELECT kind, slug, name, category, brand, price, in_stock, url, image FROM catalog
    WHERE kind IN (${kinds.map(() => '?').join(',')}) AND name LIKE ? ORDER BY kind, name LIMIT 60`).all(...kinds, q);
  res.json(rows.map(r => ({ ...r, ref: r.kind + ':' + r.slug, image: catalog.absUrl(r.image) })));
}));

// ---------- Kho media ----------
const upload = multer({
  storage: multer.diskStorage({
    destination: MEDIA_DIR,
    filename: (req, file, cb) => cb(null, Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex') + path.extname(file.originalname || '').toLowerCase()),
  }),
  limits: { fileSize: 1024 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^(image|video)\//.test(file.mimetype)),
});
app.get('/api/media', wrap(async (req, res) => {
  const nameOf = db.prepare('SELECT name FROM catalog WHERE kind = ? AND slug = ?');
  res.json(db.prepare('SELECT * FROM media ORDER BY id DESC').all().map(m => {
    const [k, s] = String(m.product_slug || '').split(':');
    return { ...m, url: '/media/' + encodeURIComponent(m.file), product_name: s ? (nameOf.get(k, s) || {}).name || '' : '' };
  }));
}));
app.post('/api/media', upload.array('files', 50), wrap(async (req, res) => {
  const { source = 'real', topic = '', product_slug = '', note = '' } = req.body || {};
  const ids = [];
  for (const f of req.files || []) {
    const kind = f.mimetype.startsWith('video/') ? 'video' : 'image';
    let width = null, height = null;
    if (kind === 'image') { try { const m = await sharp(f.path).metadata(); width = m.width; height = m.height; } catch { /* ảnh lỗi */ } }
    const r = db.prepare(`INSERT INTO media (file, original_name, kind, mime, size, width, height, source, topic, product_slug, note) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(f.filename, f.originalname, kind, f.mimetype, f.size, width, height, source, topic, product_slug, note);
    ids.push(r.lastInsertRowid);
  }
  log('info', `Đã thêm ${ids.length} ảnh/video vào kho`);
  res.json({ ids });
}));
app.put('/api/media/:id', wrap(async (req, res) => {
  const b = req.body || {};
  db.prepare(`UPDATE media SET source=COALESCE(?,source), topic=COALESCE(?,topic), product_slug=COALESCE(?,product_slug), note=COALESCE(?,note) WHERE id=?`)
    .run(b.source ?? null, b.topic ?? null, b.product_slug ?? null, b.note ?? null, req.params.id);
  res.json({ ok: true });
}));
app.delete('/api/media/:id', wrap(async (req, res) => {
  const m = db.prepare('SELECT * FROM media WHERE id = ?').get(req.params.id);
  if (!m) return res.json({ ok: true });
  const inUse = db.prepare(`SELECT id FROM posts, json_each(posts.media) j WHERE posts.status IN ('draft','approved') AND j.value ->> '$.type'='media' AND CAST(j.value ->> '$.id' AS INTEGER)=?`).get(m.id);
  if (inUse) throw Object.assign(new Error(`Ảnh đang dùng trong bài #${inUse.id} chưa đăng — gỡ khỏi bài trước`), { status: 409 });
  db.prepare('DELETE FROM media WHERE id = ?').run(m.id);
  fs.rm(path.join(MEDIA_DIR, m.file), { force: true }, () => {});
  res.json({ ok: true });
}));

// ---------- Bài đăng ----------
function hydrate(p) {
  const media = JSON.parse(p.media || '[]').map(m => {
    if (m.type === 'media') {
      const r = db.prepare('SELECT id, file, kind, source, note FROM media WHERE id = ?').get(m.id);
      return r ? { ...m, kind: r.kind, source: r.source, note: r.note, url: '/media/' + encodeURIComponent(r.file) } : { ...m, missing: true };
    }
    return { ...m, kind: 'image', source: 'web' };
  });
  let subject = null;
  if (p.product_slug) { const [k, s] = p.product_slug.split(':'); const it = catalog.item(k, s); if (it) subject = { kind: k, name: it.name, price: it.price, url: catalog.absUrl(it.url) }; }
  if (p.article_slug) { const it = catalog.item('article', p.article_slug); if (it) subject = { kind: 'article', name: it.name, url: catalog.absUrl(it.url) }; }
  return { ...p, media, subject, metrics: p.metrics ? JSON.parse(p.metrics) : null };
}
app.get('/api/posts', wrap(async (req, res) => {
  const st = String(req.query.status || '');
  if (req.query.from && req.query.to) {
    const rows = db.prepare(`SELECT * FROM posts WHERE status != 'rejected' AND COALESCE(published_at, scheduled_at) >= ? AND COALESCE(published_at, scheduled_at) < ?
      ORDER BY COALESCE(published_at, scheduled_at)`).all(new Date(req.query.from).toISOString(), new Date(req.query.to).toISOString());
    return res.json(rows.map(hydrate));
  }
  const rows = st
    ? db.prepare(`SELECT * FROM posts WHERE status IN (${st.split(',').map(() => '?').join(',')}) ORDER BY scheduled_at ${st.includes('published') ? 'DESC' : 'ASC'} LIMIT 200`).all(...st.split(','))
    : db.prepare(`SELECT * FROM posts ORDER BY scheduled_at DESC LIMIT 200`).all();
  res.json(rows.map(hydrate));
}));
app.get('/api/posts/:id(\\d+)', wrap(async (req, res) => {
  const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!p) throw Object.assign(new Error('Không tìm thấy bài'), { status: 404 });
  res.json(hydrate(p));
}));
app.post('/api/posts/generate', wrap(async (req, res) => {
  const b = req.body || {};
  const force = {};
  if (b.pillar) force.pillar = b.pillar;
  if (b.product_slug) force.product_slug = b.product_slug;
  if (b.article_slug) force.article_slug = b.article_slug;
  if (Array.isArray(b.media_ids) && b.media_ids.length) force.media = b.media_ids.map(id => ({ type: 'media', id: Number(id) }));
  const slot = b.scheduled_at ? new Date(b.scheduled_at) : null;
  const id = await scheduler.createPost({ slot, force: Object.keys(force).length ? force : null });
  res.json(hydrate(db.prepare('SELECT * FROM posts WHERE id = ?').get(id)));
}));
app.put('/api/posts/:id', wrap(async (req, res) => {
  const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!p) throw Object.assign(new Error('Không tìm thấy bài'), { status: 404 });
  if (p.status === 'published' || p.status === 'publishing') throw Object.assign(new Error('Bài đã đăng, không sửa được ở đây'), { status: 409 });
  const b = req.body || {};
  const media = Array.isArray(b.media) ? JSON.stringify(b.media.map(m => m.type === 'web' ? { type: 'web', url: String(m.url) } : { type: 'media', id: Number(m.id) })) : p.media;
  let format = b.format || p.format;
  if (Array.isArray(b.media) && !b.format) {
    const kinds = b.media.map(m => m.type === 'media' ? (db.prepare('SELECT kind FROM media WHERE id=?').get(Number(m.id)) || {}).kind : 'image');
    format = kinds.includes('video') ? (p.format === 'video' ? 'video' : 'reel') : kinds.length > 1 ? 'album' : kinds.length ? 'photo' : 'text';
  }
  db.prepare(`UPDATE posts SET message=?, scheduled_at=?, media=?, format=?, title=?, updated_at=datetime('now') WHERE id=?`)
    .run(b.message ?? p.message, b.scheduled_at ? new Date(b.scheduled_at).toISOString() : p.scheduled_at, media, format, b.title ?? p.title, p.id);
  res.json(hydrate(db.prepare('SELECT * FROM posts WHERE id = ?').get(p.id)));
}));
app.post('/api/posts/:id/:action(approve|unapprove|reject|restore)', wrap(async (req, res) => {
  const map = { approve: 'approved', unapprove: 'draft', reject: 'rejected', restore: 'draft' };
  const p = db.prepare('SELECT status FROM posts WHERE id = ?').get(req.params.id);
  if (!p) throw Object.assign(new Error('Không tìm thấy bài'), { status: 404 });
  if (p.status === 'published' || p.status === 'publishing') throw Object.assign(new Error('Bài đã đăng'), { status: 409 });
  db.prepare(`UPDATE posts SET status=?, error=NULL, updated_at=datetime('now') WHERE id=?`).run(map[req.params.action], req.params.id);
  res.json({ ok: true });
}));
app.post('/api/posts/:id/rewrite', wrap(async (req, res) => {
  await scheduler.rewrite(Number(req.params.id));
  res.json(hydrate(db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id)));
}));
app.post('/api/posts/:id/publish', wrap(async (req, res) => {
  await scheduler.publishPost(Number(req.params.id));
  res.json(hydrate(db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id)));
}));
app.delete('/api/posts/:id', wrap(async (req, res) => {
  const p = db.prepare('SELECT status FROM posts WHERE id = ?').get(req.params.id);
  if (p && (p.status === 'published' || p.status === 'publishing')) throw Object.assign(new Error('Bài đã đăng — xoá trên Facebook nếu cần'), { status: 409 });
  db.prepare('DELETE FROM posts WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));
app.post('/api/metrics/refresh', wrap(async (req, res) => res.json({ updated: await scheduler.refreshMetrics(60) })));
app.post('/api/tick', wrap(async (req, res) => { await scheduler.tick(); res.json({ ok: true }); }));

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Fanpage app: http://localhost:${PORT}`);
  log('info', 'Khởi động app fanpage');
  scheduler.start();
});
