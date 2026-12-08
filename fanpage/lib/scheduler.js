// Bộ lập lịch: chuẩn bị bài trước N ngày, đăng bài đã duyệt khi tới giờ, cập nhật số liệu
const { db, get, log } = require('./db');
const writer = require('./writer');
const fb = require('./facebook');
const catalog = require('./catalog');
const creative = require('./creative');
const brain = require('./brain');
const images = require('./images');

const GRACE_MS = 6 * 3600e3;   // máy tắt quá 6 tiếng thì dời bài sang khung kế tiếp thay vì đăng muộn
let busy = false;
let lastCatalog = 0, lastMetrics = 0, genPauseUntil = 0;

function slotsAhead(days) {
  const times = get('post_times').split(',').map(s => s.trim()).filter(s => /^\d{1,2}:\d{2}$/.test(s));
  const okDays = new Set(get('post_days').split(',').map(s => s.trim()).filter(Boolean).map(Number));
  const out = [];
  const now = new Date();
  for (let d = 0; d <= days; d++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
    if (!okDays.has(day.getDay())) continue;
    for (const t of times) {
      const [h, m] = t.split(':').map(Number);
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m, 0, 0);
      if (at.getTime() > now.getTime() + 10 * 60e3) out.push(at);
    }
  }
  return out.sort((a, b) => a - b);
}

function postAtSlot(at) {
  // Coi như khung đã có bài nếu có bài (chưa bị bỏ) trong ±30 phút
  const a = new Date(at.getTime() - 30 * 60e3).toISOString(), b = new Date(at.getTime() + 30 * 60e3).toISOString();
  return db.prepare(`SELECT id FROM posts WHERE status NOT IN ('rejected','failed') AND scheduled_at BETWEEN ? AND ? LIMIT 1`).get(a, b);
}
function countOnDay(at) {
  const s = new Date(at.getFullYear(), at.getMonth(), at.getDate()).toISOString();
  const e = new Date(at.getFullYear(), at.getMonth(), at.getDate() + 1).toISOString();
  return db.prepare(`SELECT COUNT(*) n FROM posts WHERE status NOT IN ('rejected','failed') AND scheduled_at >= ? AND scheduled_at < ?`).get(s, e).n;
}
function nextFreeSlot() {
  for (const at of slotsAhead(30)) if (!postAtSlot(at) && countOnDay(at) < (Number(get('max_per_day')) || 2)) return at;
  return null;
}

async function createPost({ slot, force } = {}) {
  const at = slot || nextFreeSlot() || new Date(Date.now() + 864e5);
  let c = writer.plan(at, force || {});
  if (!c) throw new Error('Chưa đủ dữ liệu để viết bài mới: hãy thêm ảnh/video thật vào Kho media hoặc đồng bộ dữ liệu web');
  // Bổ sung ảnh thật: album sản phẩm, ảnh hãng, ảnh tư liệu Wikimedia Commons
  c = await images.enrich(c);
  const w = await writer.write(c);
  // Thiết kế ảnh / sơ đồ / dựng reel khi bài thiếu ảnh thật
  let cr = null;
  try { cr = await creative.forPost(c, w.overlay, w.diagram); } catch (e) { log('warn', 'Thiết kế ảnh lỗi: ' + e.message); }
  if (cr) { c.media = cr.media; c.format = cr.format; }
  else if (c.motion) { c.format = (c.media || []).length ? 'photo' : 'text'; }
  const issues = writer.qa(c, w);
  const auto = (get('auto_approve') === '1' || get('autopilot') === '1') && !force;
  const status = auto && !issues.length ? 'approved' : 'draft';
  const info = db.prepare(`INSERT INTO posts (pillar, format, status, title, message, link, product_slug, article_slug, media, scheduled_at, writer, creative, idea_id, error)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(c.pillar, c.format, status, w.title, w.message, w.link, c.product_slug || '', c.article_slug || '',
    JSON.stringify(c.media || []), at.toISOString(), w.writer, JSON.stringify(cr ? cr.creative : { kind: 'none', overlay: w.overlay }), c.idea_id || null,
    auto && issues.length ? 'Chưa tự duyệt: ' + issues.join('; ') : null);
  if (c.idea_id) db.prepare(`UPDATE ideas SET status='used' WHERE id=?`).run(c.idea_id);
  log(auto && issues.length ? 'warn' : 'info', `Đã viết bài #${info.lastInsertRowid} (${writer.PILLARS[c.pillar].label}, ${FMT[c.format] || c.format}${cr ? ', ' + ({ reel: 'reel hoạt cảnh', diagram: 'sơ đồ' }[cr.creative.kind] || 'ảnh thiết kế') : ''}) cho ${at.toLocaleString('vi-VN')} — `
    + (status === 'approved' ? 'tự duyệt' : auto ? 'giữ lại chờ duyệt: ' + issues.join('; ') : 'chờ duyệt'));
  return info.lastInsertRowid;
}

const FMT = { photo: 'ảnh', album: 'album', reel: 'reel', video: 'video', text: 'chữ', link: 'link nguồn' };

// Tạo lại / tạo mới ảnh thiết kế hoặc reel cho bài có sẵn
async function redesign(id, kind) {
  const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
  if (!p) throw new Error('Không tìm thấy bài');
  const cr0 = p.creative ? JSON.parse(p.creative) : {};
  const ov = { headline: p.title, sub: '', points: [], ...(cr0.overlay || {}) };
  if (!ov.points || !ov.points.length) {
    // Bài cũ chưa có chữ cho ảnh: rút các câu ngắn trong nội dung làm ý chính
    ov.points = String(p.message || '').split(/\n|(?<=[.!])\s+/).map(x => x.replace(/^[•\-\s]+/, '').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').trim())
      .filter(x => x.length >= 14 && x.length <= 60 && !x.startsWith('#') && !/\?$/.test(x)).slice(0, 3);
  }
  const old = JSON.parse(p.media || '[]');
  const c = { pillar: p.pillar, product_slug: p.product_slug, article_slug: p.article_slug, idea_id: p.idea_id,
    media: old.filter(m => !(m.type === 'media' && (db.prepare('SELECT source FROM media WHERE id=?').get(m.id) || {}).source === 'design')) };
  const mid = kind === 'reel' ? await creative.makeReel({ ...c, motion: true }, ov) : await creative.makeImage(c, ov);
  const media = [{ type: 'media', id: mid }];
  const format = kind === 'reel' ? 'reel' : 'photo';
  db.prepare(`UPDATE posts SET media=?, format=?, creative=?, updated_at=datetime('now') WHERE id=?`).run(JSON.stringify(media), format, JSON.stringify({ kind, overlay: ov }), id);
  log('info', `Bài #${id}: đã ${kind === 'reel' ? 'dựng reel hoạt cảnh' : 'thiết kế ảnh'} mới`);
}

async function rewrite(id) {
  const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
  if (!p) throw new Error('Không tìm thấy bài');
  const c = { pillar: p.pillar, format: p.format, product_slug: p.product_slug, article_slug: p.article_slug, media: JSON.parse(p.media || '[]'),
    link: p.product_slug ? (catalog.item(...p.product_slug.split(':')) || {}).url : p.article_slug ? (catalog.item('article', p.article_slug) || {}).url : p.pillar === 'khuyen-mai' ? '/' : '' };
  c.idea_id = p.idea_id;
  if (p.idea_id) {
    const idea = db.prepare('SELECT topic FROM ideas WHERE id = ?').get(p.idea_id);
    c.topic = idea ? idea.topic : '';
    // Bài dẫn link nguồn ngoài: giữ nguyên link bài gốc
    if (p.link && !p.link.startsWith(get('site_url').replace(/\/$/, ''))) { c.link = p.link; c.external = true; }
  }
  const w = await writer.write(c);
  const cr0 = p.creative ? JSON.parse(p.creative) : {};
  db.prepare(`UPDATE posts SET title=?, message=?, link=?, writer=?, creative=?, status=CASE WHEN status='failed' THEN 'draft' ELSE status END, updated_at=datetime('now') WHERE id=?`)
    .run(w.title, w.message, w.link, w.writer, JSON.stringify({ ...cr0, overlay: w.overlay, ...(w.diagram ? { diagram: w.diagram } : {}) }), id);
  if (cr0.kind === 'diagram' && w.diagram) {
    const mid = await creative.makeDiagram(c, w.diagram);
    db.prepare(`UPDATE posts SET media=?, format='photo', updated_at=datetime('now') WHERE id=?`).run(JSON.stringify([{ type: 'media', id: mid }]), id);
  } else if (cr0.kind === 'image' || cr0.kind === 'reel') await redesign(id, cr0.kind).catch(e => log('warn', `Bài #${id}: thiết kế lại lỗi (${e.message})`));
}

async function publishPost(id) {
  const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
  if (!p) throw new Error('Không tìm thấy bài');
  if (p.status === 'published') throw new Error('Bài này đã đăng');
  db.prepare(`UPDATE posts SET status='publishing', error=NULL, updated_at=datetime('now') WHERE id=?`).run(id);
  try {
    const r = await fb.publish(p);
    db.prepare(`UPDATE posts SET status='published', published_at=?, fb_id=?, fb_post_id=?, fb_url=?, updated_at=datetime('now') WHERE id=?`)
      .run(new Date().toISOString(), r.fb_id || '', r.fb_post_id || '', r.fb_url || '', id);
    for (const m of JSON.parse(p.media || '[]')) {
      if (m.type === 'media') db.prepare(`UPDATE media SET used_count = used_count + 1, last_used_at = datetime('now') WHERE id = ?`).run(m.id);
    }
    log('info', `Đã đăng bài #${id} lên Facebook${r.fb_url ? ': ' + r.fb_url : ''}`);
  } catch (e) {
    db.prepare(`UPDATE posts SET status='failed', error=?, updated_at=datetime('now') WHERE id=?`).run(e.message, id);
    log('error', `Đăng bài #${id} thất bại: ${e.message}`);
    // Token hết hạn/thu hồi → tạm dừng để không lỗi liên tục
    if (e.fb && [190, 102, 200, 10].includes(e.fb.code)) { require('./db').set('paused', '1'); log('warn', 'Đã tạm dừng tự đăng vì lỗi quyền/token. Kiểm tra lại Cài đặt Facebook.'); }
    throw e;
  }
}

async function refreshMetrics(limitDays = 30) {
  const posts = db.prepare(`SELECT * FROM posts WHERE status='published' AND published_at >= ?`).all(new Date(Date.now() - limitDays * 864e5).toISOString());
  let n = 0;
  for (const p of posts) {
    try {
      const m = await fb.metrics(p);
      if (m) { db.prepare(`UPDATE posts SET metrics=?, metrics_at=datetime('now') WHERE id=?`).run(JSON.stringify(m), p.id); n++; }
    } catch (e) { log('warn', `Số liệu bài #${p.id}: ${e.message}`); }
  }
  return n;
}

async function tick() {
  if (busy) return;
  busy = true;
  try {
    // 1. Đồng bộ dữ liệu web mỗi 6 giờ
    if (Date.now() - lastCatalog > 6 * 3600e3) {
      lastCatalog = Date.now();
      await catalog.refresh().catch(e => log('warn', 'Đồng bộ web lỗi: ' + e.message));
    }
    // 2. Đăng bài đã duyệt tới giờ
    if (get('paused') !== '1') {
      const due = db.prepare(`SELECT * FROM posts WHERE status='approved' AND scheduled_at <= ? ORDER BY scheduled_at`).all(new Date().toISOString());
      for (const p of due) {
        if (Date.now() - new Date(p.scheduled_at).getTime() > GRACE_MS) {
          const at = nextFreeSlot();
          if (at) {
            db.prepare(`UPDATE posts SET scheduled_at=?, updated_at=datetime('now') WHERE id=?`).run(at.toISOString(), p.id);
            log('warn', `Bài #${p.id} lỡ giờ (máy tắt?) — dời sang ${at.toLocaleString('vi-VN')}`);
          }
          continue;
        }
        await publishPost(p.id).catch(() => {});
        if (get('paused') === '1') break;
      }
    }
    // 3. Chuẩn bị bài cho các khung sắp tới (mỗi lượt tối đa 1 bài để tiết kiệm)
    // Chỉ tự viết khi có Claude (Claude Code trên máy hoặc API key) — bài theo mẫu chỉ dùng khi bạn bấm tay "Viết bài mới"
    if ((get('auto_generate') === '1' || get('autopilot') === '1') && writer.engine() !== 'template' && Date.now() > genPauseUntil) {
      const lead = Math.min(14, Math.max(1, Number(get('lead_days')) || 3));
      for (const at of slotsAhead(lead)) {
        if (postAtSlot(at) || countOnDay(at) >= (Number(get('max_per_day')) || 2)) continue;
        await createPost({ slot: at }).catch(e => { genPauseUntil = Date.now() + 30 * 60e3; log('warn', 'Tự viết bài: ' + e.message + ' (thử lại sau 30 phút)'); });
        break;
      }
    }
    // 4. Nghiên cứu (mỗi tuần) và phân tích (mỗi tuần khi tự lái) — chạy nền, không chặn đăng bài
    brain.autoTick().catch(() => {});
    // 5. Số liệu mỗi 3 giờ
    if (get('page_token') && Date.now() - lastMetrics > 3 * 3600e3) {
      lastMetrics = Date.now();
      await refreshMetrics().catch(() => {});
    }
  } finally { busy = false; }
}

function start() {
  setTimeout(tick, 3000);
  setInterval(tick, 60e3);
}

module.exports = { start, tick, createPost, rewrite, redesign, publishPost, refreshMetrics, slotsAhead, nextFreeSlot };
