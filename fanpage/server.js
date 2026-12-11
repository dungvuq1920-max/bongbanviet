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
const brain = require('./lib/brain');
const topicsLib = require('./lib/topics');
const creative = require('./lib/creative');
const telegram = require('./lib/telegram');
const instagram = require('./lib/instagram');
const os = require('os');
let HAS_FFMPEG = false;
creative.hasFfmpeg().then(v => { HAS_FFMPEG = v; });

const PORT = Number(process.env.FANPAGE_PORT) || 24700;
const APP_TOKEN = crypto.randomBytes(18).toString('hex'); // chống trang web lạ gọi API localhost
const SECRET = new Set(['page_token', 'anthropic_key', 'app_secret', 'tg_token']);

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
const STARTUP_FILE = path.join(process.env.APPDATA || os.homedir(), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'BBV-Fanpage.vbs');
const tail = v => (v ? '••••' + String(v).slice(-4) : '');
function publicSettings() {
  const s = all();
  for (const k of SECRET) { s['has_' + k] = !!s[k]; s[k + '_tail'] = tail(s[k]); delete s[k]; }
  s.env_anthropic = !!process.env.ANTHROPIC_API_KEY;
  s.engine = writer.engine();
  s.cli_path = writer.claudeBin();
  s.has_ffmpeg = HAS_FFMPEG;
  s.autostart = fs.existsSync(STARTUP_FILE) && taskOn();
  return s;
}
app.get('/api/state', wrap(async (req, res) => {
  const counts = {};
  for (const r of db.prepare('SELECT status, COUNT(*) n FROM posts GROUP BY status').all()) counts[r.status] = r.n;
  const cat = {};
  for (const r of db.prepare('SELECT kind, COUNT(*) n FROM catalog GROUP BY kind').all()) cat[r.kind] = r.n;
  const media = db.prepare(`SELECT COUNT(*) n, SUM(kind='video') v, SUM(source='real') r FROM media`).get();
  const newsAt = new Set(require('./lib/newsdesk').newsSlots(7).filter(d => d > new Date()).map(d => d.getTime()));
  const upcoming = [...scheduler.slotsAhead(7), ...[...newsAt].map(t => new Date(t))].sort((a, b) => a - b).map(at => {
    const a = new Date(at.getTime() - 30 * 60e3).toISOString(), b = new Date(at.getTime() + 30 * 60e3).toISOString();
    const p = db.prepare(`SELECT id, status, pillar, format, title FROM posts WHERE status NOT IN ('rejected','failed') AND scheduled_at BETWEEN ? AND ? LIMIT 1`).get(a, b);
    return { at: at.toISOString(), post: p || null, news: newsAt.has(at.getTime()) };
  });
  res.json({ settings: publicSettings(), counts, catalog: cat, media, mix: writer.mixStatus(), upcoming, pillars: writer.PILLARS,
    log: db.prepare('SELECT * FROM log ORDER BY id DESC LIMIT 40').all() });
}));
app.put('/api/settings', wrap(async (req, res) => {
  const body = req.body || {};
  // Đổi token bot → bỏ liên kết cũ
  if (body.tg_token && String(body.tg_token).trim() !== get('tg_token')) telegram.unlink();
  for (const [k, v] of Object.entries(body)) {
    if (!(k in store.DEFAULTS) || ['tg_offset', 'tg_last_daily', 'tg_chat_id', 'tg_chat_name'].includes(k)) continue;
    if (SECRET.has(k) && (v == null || v === '')) continue; // để trống = giữ nguyên
    set(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v).trim());
  }
  if (body.clear_page_token) { for (const k of ['page_token', 'page_name', 'page_picture', 'page_link']) set(k, ''); set('paused', '1'); }
  if (body.clear_anthropic_key) set('anthropic_key', '');
  if (body.clear_app_secret) set('app_secret', '');
  if (body.clear_tg_token) { set('tg_token', ''); telegram.unlink(); }
  // Bật tự lái = bật cả chuỗi: tự viết, tự thiết kế, tự nghiên cứu, tự tối ưu, tự duyệt (qua kiểm tra) và tự đăng (nếu đã kết nối page)
  const ap = body.autopilot === '1' || body.autopilot === true ? 1 : body.autopilot === '0' || body.autopilot === false ? 0 : -1;
  if (ap === 1) {
    for (const k of ['auto_generate', 'auto_creative', 'auto_research', 'auto_optimize']) set(k, '1');
    if (get('page_id') && get('page_token')) set('paused', '0');
  }
  log('info', (ap === 1 ? 'BẬT chế độ tự lái hoàn toàn. ' : ap === 0 ? 'Tắt chế độ tự lái. ' : '') + 'Đã lưu cài đặt' + (body.paused === '0' || body.paused === false ? ' — BẬT tự đăng' : body.paused === '1' || body.paused === true ? ' — tạm dừng tự đăng' : ''));
  res.json({ ok: true, settings: publicSettings() });
}));
// ---------- Telegram ----------
app.post('/api/telegram/check', wrap(async (req, res) => res.json(await telegram.botInfo())));
app.post('/api/telegram/link', wrap(async (req, res) => res.json(await telegram.link())));
app.post('/api/telegram/unlink', wrap(async (req, res) => { telegram.unlink(); log('info', 'Đã huỷ liên kết Telegram'); res.json({ ok: true }); }));
app.post('/api/telegram/test', wrap(async (req, res) => {
  if (!telegram.linked()) throw Object.assign(new Error('Chưa liên kết Telegram'), { status: 400 });
  await telegram.send(telegram.todayReport());
  res.json({ ok: true });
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
  if (get('autopilot') === '1') set('paused', '0'); // đang tự lái thì bắt đầu đăng ngay khi có page
  log('info', `Đã kết nối page "${p.name}"`);
  res.json(await fb.check());
}));
// ---------- Instagram ----------
app.post('/api/ig/check', wrap(async (req, res) => {
  const r = await instagram.check();
  if (r.linked) log('info', `Instagram @${r.username} đã liên kết`);
  res.json(r);
}));
function igHydrate(p) {
  const media = JSON.parse(p.media || '[]').map(m => {
    if (m.type !== 'media') return { ...m, kind: 'image' };
    const r = db.prepare('SELECT id, file, kind FROM media WHERE id = ?').get(m.id);
    return r ? { ...m, kind: r.kind, url: '/media/' + encodeURIComponent(r.file) } : { ...m, missing: true };
  });
  const src = p.post_id ? db.prepare('SELECT id, title, pillar, status FROM posts WHERE id = ?').get(p.post_id) : null;
  return { ...p, media, source: src || null, metrics: p.metrics ? JSON.parse(p.metrics) : null };
}
app.get('/api/audit', wrap(async (req, res) => { const a = require('./lib/auditor'); res.json({ ...a.status(), queue: a.queue(), history: a.history() }); }));
app.post('/api/audit/run', wrap(async (req, res) => { const a = require('./lib/auditor'); if (a.status().running) return res.json({ ok: true, running: true }); a.run({ manual: true }).catch(() => {}); res.json({ ok: true, queued: a.queue().length }); }));
app.post('/api/posts/:id/audit', wrap(async (req, res) => { res.json(await require('./lib/auditor').auditOne(Number(req.params.id))); }));
app.get('/api/reels', wrap(async (req, res) => { res.json(require('./lib/reels').status()); }));
app.post('/api/reels/run', wrap(async (req, res) => { res.json({ ok: true, started: await require('./lib/reels').tick({ force: true }) }); }));
app.get('/api/comments', wrap(async (req, res) => { res.json({ comments: require('./lib/community').list(100) }); }));
app.get('/api/ig/posts', wrap(async (req, res) => {
  const rows = db.prepare(`SELECT * FROM ig_posts WHERE status != 'rejected' OR updated_at >= datetime('now','-3 days') ORDER BY scheduled_at DESC LIMIT 200`).all();
  const upcoming = instagram.slotsAhead(7).map(at => {
    const a = new Date(at.getTime() - 30 * 60e3).toISOString(), b = new Date(at.getTime() + 30 * 60e3).toISOString();
    return { at: at.toISOString(), post: db.prepare(`SELECT id, status, kind FROM ig_posts WHERE status NOT IN ('rejected','failed') AND scheduled_at BETWEEN ? AND ? LIMIT 1`).get(a, b) || null };
  });
  res.json({ posts: rows.map(igHydrate), upcoming, ready: instagram.ready() });
}));
app.post('/api/posts/:id/to-ig', wrap(async (req, res) => {
  const id = await instagram.createForPost(Number(req.params.id));
  res.json(igHydrate(db.prepare('SELECT * FROM ig_posts WHERE id = ?').get(id)));
}));
app.put('/api/ig/posts/:id', wrap(async (req, res) => {
  const p = db.prepare('SELECT * FROM ig_posts WHERE id = ?').get(req.params.id);
  if (!p) throw Object.assign(new Error('Không tìm thấy bài'), { status: 404 });
  if (['published', 'publishing'].includes(p.status)) throw Object.assign(new Error('Bài đã đăng'), { status: 409 });
  const b = req.body || {};
  db.prepare(`UPDATE ig_posts SET caption=?, scheduled_at=?, updated_at=datetime('now') WHERE id=?`)
    .run(b.caption != null ? String(b.caption).slice(0, 2200) : p.caption, b.scheduled_at ? new Date(b.scheduled_at).toISOString() : p.scheduled_at, p.id);
  res.json(igHydrate(db.prepare('SELECT * FROM ig_posts WHERE id = ?').get(p.id)));
}));
app.post('/api/ig/posts/:id/:action(approve|unapprove|reject|restore)', wrap(async (req, res) => {
  const map = { approve: 'approved', unapprove: 'draft', reject: 'rejected', restore: 'draft' };
  const p = db.prepare('SELECT status FROM ig_posts WHERE id = ?').get(req.params.id);
  if (!p) throw Object.assign(new Error('Không tìm thấy bài'), { status: 404 });
  if (['published', 'publishing'].includes(p.status)) throw Object.assign(new Error('Bài đã đăng'), { status: 409 });
  db.prepare(`UPDATE ig_posts SET status=?, error=NULL, updated_at=datetime('now') WHERE id=?`).run(map[req.params.action], req.params.id);
  res.json({ ok: true });
}));
app.post('/api/ig/posts/:id/rewrite', wrap(async (req, res) => { await instagram.rewrite(Number(req.params.id)); res.json({ ok: true }); }));
app.post('/api/ig/posts/:id/autofix', wrap(async (req, res) => res.json(await instagram.fixOne(Number(req.params.id), { manual: true }))));
app.post('/api/ig/posts/:id/publish', wrap(async (req, res) => {
  await instagram.publishOne(Number(req.params.id));
  res.json(igHydrate(db.prepare('SELECT * FROM ig_posts WHERE id = ?').get(req.params.id)));
}));
app.delete('/api/ig/posts/:id', wrap(async (req, res) => {
  const p = db.prepare('SELECT status FROM ig_posts WHERE id = ?').get(req.params.id);
  if (p && ['published', 'publishing'].includes(p.status)) throw Object.assign(new Error('Bài đã đăng — xoá trên Instagram nếu cần'), { status: 409 });
  db.prepare('DELETE FROM ig_posts WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));
app.post('/api/ig/metrics', wrap(async (req, res) => res.json({ updated: await instagram.refreshMetrics(60) })));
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

// ---------- Tự lái: nghiên cứu, phân tích, ý tưởng ----------
app.get('/api/autopilot', wrap(async (req, res) => {
  const now = new Date().toISOString();
  const ideas = db.prepare(`SELECT i.*, (SELECT id FROM posts WHERE idea_id = i.id ORDER BY id DESC LIMIT 1) post_id FROM ideas i
    WHERE i.status != 'dismissed' OR i.created_at >= datetime('now','-14 days') ORDER BY i.id DESC LIMIT 60`).all()
    .map(i => ({ ...i, facts: JSON.parse(i.facts || '[]'), sources: JSON.parse(i.sources || '[]'),
      products: JSON.parse(i.products || '[]').map(ref => { const it = catalog.item(...String(ref).split(':')); return it ? { ref, name: it.name, price: it.price } : null; }).filter(Boolean),
      expired: !!(i.expires_at && i.expires_at < now) }));
  const week = new Date(Date.now() - 7 * 864e5).toISOString();
  const n = sql => db.prepare(sql).get(week).n;
  res.json({
    busy: brain.busy(),
    research: brain.lastReport('research'), analysis: brain.lastReport('analysis'),
    ideas,
    topics: Object.entries(topicsLib.TOPICS).map(([id, t]) => ({ id, label: t.label, pillar: t.pillar, image: t.image, sources: t.sources, find: t.find,
      weight: topicsLib.weightOf(id), def: t.weight,
      open: db.prepare(`SELECT COUNT(*) n FROM ideas WHERE topic = ? AND status = 'new' AND (expires_at IS NULL OR expires_at > ?)`).get(id, now).n,
      posted: db.prepare(`SELECT COUNT(*) n FROM posts p JOIN ideas i ON i.id = p.idea_id WHERE i.topic = ? AND p.status = 'published'`).get(id).n })),
    week: {
      written: n(`SELECT COUNT(*) n FROM posts WHERE created_at >= ?`),
      designed: n(`SELECT COUNT(*) n FROM posts WHERE created_at >= ? AND creative LIKE '%"kind":"image"%'`),
      reels: n(`SELECT COUNT(*) n FROM posts WHERE created_at >= ? AND creative LIKE '%"kind":"reel"%'`),
      published: n(`SELECT COUNT(*) n FROM posts WHERE status='published' AND published_at >= ?`),
      held: db.prepare(`SELECT COUNT(*) n FROM posts WHERE status='draft' AND error LIKE 'Chưa tự duyệt%'`).get().n,
    },
  });
}));
app.post('/api/brain/:kind(research|analyze)', wrap(async (req, res) => {
  if (brain.busy()) throw Object.assign(new Error('Đang chạy một việc khác, đợi xong đã'), { status: 409 });
  const kind = req.params.kind === 'research' ? 'research' : 'analysis';
  brain.runNow(kind).catch(e => log('error', (kind === 'research' ? 'Nghiên cứu' : 'Phân tích') + ' lỗi: ' + e.message));
  res.json({ started: kind });
}));
app.post('/api/ideas/:id/:action(dismiss|restore|write)', wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (req.params.action === 'write') {
    const pid = await scheduler.createPost({ force: { idea_id: id } });
    return res.json(hydrate(db.prepare('SELECT * FROM posts WHERE id = ?').get(pid)));
  }
  db.prepare('UPDATE ideas SET status=? WHERE id=?').run(req.params.action === 'dismiss' ? 'dismissed' : 'new', id);
  res.json({ ok: true });
}));

// ---------- Tối ưu page ----------
app.get('/api/page/audit', wrap(async (req, res) => res.json(brain.lastReport('audit'))));
app.post('/api/page/audit', wrap(async (req, res) => {
  const info = await fb.pageInfo();
  await brain.audit(info);
  res.json({ ...brain.lastReport('audit'), info });
}));
app.post('/api/page/update', wrap(async (req, res) => {
  const { field, value } = req.body || {};
  if (!brain.EDITABLE[field]) throw Object.assign(new Error('Trường này không sửa được qua API'), { status: 400 });
  await fb.updatePage(field, String(value || '').slice(0, 5000));
  log('info', `Đã cập nhật "${brain.EDITABLE[field]}" của page`);
  res.json({ ok: true });
}));
app.get('/api/page/cover.jpg', wrap(async (req, res) => {
  res.set('Content-Disposition', 'attachment; filename="anh-bia-bong-ban-viet.jpg"').type('jpg').send(await creative.coverImage());
}));

// ---------- Luôn chạy (Windows) ----------
// 1) Tác vụ Task Scheduler "BBV-Fanpage": chạy khi đăng nhập + kiểm tra mỗi 5 phút, app tắt/lỗi thì tự mở lại
// 2) File .vbs trong thư mục Startup làm dự phòng. Cả hai chạy ẩn; nếu app đang chạy thì bản mới tự thoát (cổng đã dùng)
const TASK = 'BBV-Fanpage';
const KEEPALIVE = path.join(store.DATA_DIR, 'keepalive.vbs');
const { execFileSync } = require('child_process');
function ps(cmd) { return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8', windowsHide: true, timeout: 30000 }).trim(); }
let taskCache = null;
function taskOn() {
  if (process.platform !== 'win32') return false;
  if (taskCache && Date.now() - taskCache.at < 60e3) return taskCache.on;
  let on = false;
  try { on = ps(`(Get-ScheduledTask -TaskName '${TASK}' -ErrorAction SilentlyContinue) -ne $null`) === 'True'; } catch { return null; } // không kiểm tra được → không đụng tới
  taskCache = { at: Date.now(), on };
  return on;
}
function enableKeepAlive() {
  const q = s => '""' + s + '""';
  const vbs = [
    "' BONG BAN VIET - giu app fanpage luon chay (an). App dang chay thi ban moi tu thoat.",
    'Set sh = CreateObject("WScript.Shell")',
    `sh.CurrentDirectory = "${path.join(__dirname, '..')}"`,
    // Ghi đầu ra vào data/server.log để tra lỗi khi app tự tắt
    `sh.Run "cmd /c ""${q(process.execPath)} ${q(path.join(__dirname, 'server.js'))} >> ${q(path.join(store.DATA_DIR, 'server.log'))} 2>&1""", 0, False`,
  ].join('\r\n') + '\r\n';
  fs.writeFileSync(KEEPALIVE, vbs, 'utf8');
  fs.mkdirSync(path.dirname(STARTUP_FILE), { recursive: true });
  fs.writeFileSync(STARTUP_FILE, vbs, 'utf8');
  const esc = s => s.replace(/'/g, "''");
  ps(`$a = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument '"${esc(KEEPALIVE)}"';
$t1 = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME;
$t2 = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5);
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 2);
Register-ScheduledTask -TaskName '${TASK}' -Description 'BONG BAN VIET - giu app fanpage luon chay' -Action $a -Trigger $t1,$t2 -Settings $s -Force | Out-Null`);
  taskCache = null;
}
app.post('/api/system/autostart', wrap(async (req, res) => {
  if (process.platform !== 'win32') throw Object.assign(new Error('Chỉ hỗ trợ Windows'), { status: 400 });
  if ((req.body || {}).enable) {
    enableKeepAlive();
    log('info', 'Bật luôn chạy: tự mở khi đăng nhập Windows + kiểm tra mỗi 5 phút');
  } else {
    fs.rmSync(STARTUP_FILE, { force: true });
    try { ps(`Unregister-ScheduledTask -TaskName '${TASK}' -Confirm:$false -ErrorAction SilentlyContinue`); } catch { /* bỏ qua */ }
    taskCache = null;
    log('info', 'Tắt tự chạy app khi mở máy');
  }
  res.json({ ok: true, settings: publicSettings() });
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
  let idea = null;
  if (p.idea_id) { const i = db.prepare('SELECT id, title, sources FROM ideas WHERE id = ?').get(p.idea_id); if (i) idea = { id: i.id, title: i.title, sources: JSON.parse(i.sources || '[]') }; }
  return { ...p, media, subject, idea, creative: p.creative ? JSON.parse(p.creative) : null, metrics: p.metrics ? JSON.parse(p.metrics) : null };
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
app.post('/api/posts/:id/autofix', wrap(async (req, res) => res.json(await scheduler.fixPost(Number(req.params.id), { manual: true }))));
app.post('/api/posts/:id/rewrite', wrap(async (req, res) => {
  await scheduler.rewrite(Number(req.params.id));
  res.json(hydrate(db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id)));
}));
app.post('/api/posts/:id/publish', wrap(async (req, res) => {
  await scheduler.publishPost(Number(req.params.id));
  res.json(hydrate(db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id)));
}));
app.delete('/api/posts/:id', wrap(async (req, res) => {
  const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (p && (p.status === 'published' || p.status === 'publishing')) throw Object.assign(new Error('Bài đã đăng — xoá trên Facebook nếu cần'), { status: 409 });
  if (p && p.sched_hash) await scheduler.cancelSched(p, 'xoá bài');
  db.prepare('DELETE FROM posts WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));
app.post('/api/posts/:id/redesign', wrap(async (req, res) => {
  const p = db.prepare('SELECT status FROM posts WHERE id = ?').get(req.params.id);
  if (!p) throw Object.assign(new Error('Không tìm thấy bài'), { status: 404 });
  if (p.status === 'published' || p.status === 'publishing') throw Object.assign(new Error('Bài đã đăng'), { status: 409 });
  await scheduler.redesign(Number(req.params.id), (req.body || {}).kind === 'reel' ? 'reel' : 'image');
  res.json(hydrate(db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id)));
}));
app.post('/api/metrics/refresh', wrap(async (req, res) => res.json({ updated: await scheduler.refreshMetrics(60) })));
app.post('/api/tick', wrap(async (req, res) => { await scheduler.tick(); res.json({ ok: true }); }));

// Lỗi không lường trước: ghi nhật ký nhưng không để cả app chết
process.on('uncaughtException', e => { try { log('error', 'Lỗi không xử lý: ' + (e && e.stack || e)); } catch { console.error(e); } });
process.on('unhandledRejection', e => { try { log('error', 'Lỗi không xử lý (promise): ' + (e && e.message || e)); } catch { console.error(e); } });

try { const lf = path.join(store.DATA_DIR, 'server.log'); if (fs.statSync(lf).size > 5 * 1024 * 1024) fs.writeFileSync(lf, ''); } catch { /* chưa có file */ }
const server = app.listen(PORT, '127.0.0.1', () => {
  console.log(`Fanpage app: http://localhost:${PORT}`);
  // Nhịp sống mỗi phút → lần khởi động sau biết app đã tắt bao lâu
  const last = Number(get('last_alive')) || 0;
  const gap = last ? Date.now() - last : 0;
  const t = d => new Date(d).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
  if (gap > 10 * 60e3) {
    const msg = `App đã không chạy từ ${t(last)} đến ${t(Date.now())} (${Math.round(gap / 60e3)} phút) — bài lỡ giờ sẽ được đăng bù hoặc dời khung`;
    log('warn', msg);
    setTimeout(() => telegram.notify('⚠️ ' + msg), 5000);
  }
  log('info', 'Khởi động app fanpage (PID ' + process.pid + ')');
  set('last_alive', String(Date.now()));
  setInterval(() => set('last_alive', String(Date.now())), 60e3);
  scheduler.start();
  // Đang bật tự chạy kiểu cũ (chỉ thư mục Startup) → nâng cấp lên tác vụ luôn chạy
  if (process.platform === 'win32' && fs.existsSync(STARTUP_FILE) && taskOn() === false) {
    try { enableKeepAlive(); log('info', 'Đã nâng cấp tự chạy: thêm tác vụ kiểm tra mỗi 5 phút'); } catch (e) { log('warn', 'Không tạo được tác vụ luôn chạy: ' + e.message); }
  }
});
server.on('error', e => {
  if (e.code === 'EADDRINUSE') { console.log(`App fanpage đã chạy sẵn — mở http://localhost:${PORT}`); process.exit(0); }
  throw e;
});
