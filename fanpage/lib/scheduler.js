// Bộ lập lịch: chuẩn bị bài trước N ngày, đăng bài đã duyệt khi tới giờ, cập nhật số liệu
const { db, get, log } = require('./db');
const writer = require('./writer');
const fb = require('./facebook');
const catalog = require('./catalog');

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
  const c = writer.plan(at, force || {});
  if (!c) throw new Error('Chưa đủ dữ liệu để viết bài mới: hãy thêm ảnh/video thật vào Kho media hoặc đồng bộ dữ liệu web');
  const w = await writer.write(c);
  const status = get('auto_approve') === '1' && !force ? 'approved' : 'draft';
  const info = db.prepare(`INSERT INTO posts (pillar, format, status, title, message, link, product_slug, article_slug, media, scheduled_at, writer)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(c.pillar, c.format, status, w.title, w.message, w.link, c.product_slug || '', c.article_slug || '',
    JSON.stringify(c.media || []), at.toISOString(), w.writer);
  log('info', `Đã viết bài #${info.lastInsertRowid} (${writer.PILLARS[c.pillar].label}, ${c.format}) cho ${at.toLocaleString('vi-VN')} — ${status === 'approved' ? 'tự duyệt' : 'chờ duyệt'}`);
  return info.lastInsertRowid;
}

async function rewrite(id) {
  const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
  if (!p) throw new Error('Không tìm thấy bài');
  const c = { pillar: p.pillar, format: p.format, product_slug: p.product_slug, article_slug: p.article_slug, media: JSON.parse(p.media || '[]'),
    link: p.product_slug ? (catalog.item(...p.product_slug.split(':')) || {}).url : p.article_slug ? (catalog.item('article', p.article_slug) || {}).url : p.pillar === 'khuyen-mai' ? '/' : '' };
  const w = await writer.write(c);
  db.prepare(`UPDATE posts SET title=?, message=?, link=?, writer=?, status=CASE WHEN status='failed' THEN 'draft' ELSE status END, updated_at=datetime('now') WHERE id=?`)
    .run(w.title, w.message, w.link, w.writer, id);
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
    if (get('auto_generate') === '1' && writer.engine() !== 'template' && Date.now() > genPauseUntil) {
      const lead = Math.min(14, Math.max(1, Number(get('lead_days')) || 3));
      for (const at of slotsAhead(lead)) {
        if (postAtSlot(at) || countOnDay(at) >= (Number(get('max_per_day')) || 2)) continue;
        await createPost({ slot: at }).catch(e => { genPauseUntil = Date.now() + 30 * 60e3; log('warn', 'Tự viết bài: ' + e.message + ' (thử lại sau 30 phút)'); });
        break;
      }
    }
    // 4. Số liệu mỗi 3 giờ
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

module.exports = { start, tick, createPost, rewrite, publishPost, refreshMetrics, slotsAhead, nextFreeSlot };
