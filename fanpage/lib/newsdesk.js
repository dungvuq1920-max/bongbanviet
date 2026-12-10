// Bàn tin tức: bài tin tức chỉ được hẹn giờ/đăng sau khi Claude kiểm tra lại trên web gần giờ đăng,
// và khung tin trưa (mặc định 12:00) được viết ngay trong ngày từ tin mới quét.
const { db, get, set, log } = require('./db');
const writer = require('./writer');
const brain = require('./brain');
const tg = () => require('./telegram');
const sched = () => require('./scheduler');

for (const col of ['news_checked_at TEXT', 'news_check TEXT', `slot_kind TEXT DEFAULT ''`]) {
  try { db.exec('ALTER TABLE posts ADD COLUMN ' + col); } catch { /* đã có */ }
}

let job = null; // việc đang chạy nền: { kind, id }
const isNews = p => p.pillar === 'tin-tuc';
const hours = () => Math.min(12, Math.max(1, Number(get('news_check_hours')) || 3));
const whenVN = d => { const x = new Date(new Date(d).getTime() + 7 * 3600e3); return `${String(x.getUTCHours()).padStart(2, '0')}:${String(x.getUTCMinutes()).padStart(2, '0')} ${x.getUTCDate()}/${x.getUTCMonth() + 1}`; };

function newsSlots(days = 7) {
  const times = get('news_times').split(',').map(s => s.trim()).filter(s => /^\d{1,2}:\d{2}$/.test(s));
  const out = [], now = new Date();
  for (let d = 0; d <= days; d++) for (const t of times) {
    const [h, m] = t.split(':').map(Number);
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, h, m);
    if (at.getTime() > now.getTime() - 30 * 60e3) out.push(at);
  }
  return out.sort((a, b) => a - b);
}
function postNear(at) {
  const a = new Date(at.getTime() - 30 * 60e3).toISOString(), b = new Date(at.getTime() + 30 * 60e3).toISOString();
  return db.prepare(`SELECT id FROM posts WHERE status NOT IN ('rejected','failed') AND scheduled_at BETWEEN ? AND ? LIMIT 1`).get(a, b);
}
// Còn khung tin trưa trống trong `h` giờ tới → để bàn tin dùng, không chèn tin nóng vào khung thường
function newsSlotOpenWithin(h) {
  return newsSlots(1).some(at => at.getTime() - Date.now() > 30 * 60e3 && at.getTime() - Date.now() < h * 3600e3 && !postNear(at));
}

const CHECK_SCHEMA = { type: 'object', additionalProperties: false, required: ['verdict', 'reason', 'message'],
  properties: { verdict: { type: 'string', enum: ['ok', 'update', 'outdated'] }, reason: { type: 'string' }, message: { type: 'string' } } };

// Kiểm tra lại một bài tin trên web: còn đúng/còn mới không, có diễn biến mới cần sửa không
async function recheck(p) {
  const idea = p.idea_id ? db.prepare('SELECT facts, sources FROM ideas WHERE id = ?').get(p.idea_id) : null;
  const now = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  const prompt = `Bây giờ là ${now} (giờ Việt Nam). Bài tin dưới đây sẽ đăng lên fanpage lúc ${whenVN(p.scheduled_at)}. Hãy dùng công cụ tìm kiếm web, mở nguồn chính thống (WTT, ITTF, ATTU, Liên đoàn Bóng bàn Việt Nam, báo chính thống) để kiểm tra:
1. Dữ kiện trong bài (tên, tỷ số, thứ hạng, ngày, lịch thi đấu) còn đúng không.
2. Tin còn mới không, hay đã có diễn biến mới hơn (ví dụ giải đã có kết quả vòng sau, bài nói "sắp diễn ra" nhưng giải đã xong).

Trả về:
- verdict "ok": bài còn đúng và còn thời sự → "message" để trống.
- verdict "update": cần sửa → "message" là TOÀN BỘ bài đã sửa, giữ nguyên giọng văn, độ dài, dòng "Nguồn:" và hashtag ở cuối; chỉ thay phần sai/cũ bằng dữ kiện bạn đã đọc được.
- verdict "outdated": tin đã cũ hẳn, không nên đăng nữa → "message" để trống.
"reason": giải thích ngắn bằng tiếng Việt (nêu nguồn đã kiểm tra).

BÀI:
<<<
${p.message}
>>>
${idea ? `\nDỮ KIỆN LÚC VIẾT: ${idea.facts}\nNGUỒN LÚC VIẾT: ${idea.sources}` : ''}`;
  const { data } = await brain.ask({ system: 'Bạn là biên tập viên kiểm tra tin thể thao cho fanpage một cửa hàng bóng bàn ở Việt Nam. Chỉ dựa vào thông tin đã thật sự đọc được từ nguồn. Tiếng Việt có dấu.',
    prompt, schema: CHECK_SCHEMA, tools: ['WebSearch', 'WebFetch'], timeout: 600000 });
  return data;
}

async function runCheck(id) {
  const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
  if (!p || p.status !== 'approved' || p.news_checked_at) return;
  let note = '', verdict = 'error';
  try {
    const r = await recheck(p);
    verdict = r.verdict; note = String(r.reason || '').slice(0, 500);
    const cur = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
    if (!cur || cur.status !== 'approved') return;
    if (verdict === 'outdated') {
      db.prepare(`UPDATE posts SET status='rejected', error=?, news_checked_at=?, news_check=?, updated_at=datetime('now') WHERE id=?`)
        .run('Tin đã cũ khi kiểm tra lại: ' + note, new Date().toISOString(), 'outdated: ' + note, id);
      log('warn', `Bài tin #${id} không đăng: tin đã cũ (${note})`);
      tg().notify(`🗞 Bỏ bài tin #${id} (${whenVN(cur.scheduled_at)}) vì tin đã cũ khi kiểm tra lại: ${note}`);
      return;
    }
    if (verdict === 'update' && String(r.message || '').trim().length > 100) {
      const c = sched().contextOf(cur);
      let w = { title: cur.title, message: String(r.message).trim(), link: cur.link, writer: cur.writer };
      let issues = writer.qa(c, w);
      if (issues.length) { const f = await sched().claudeFix(c, w, issues); w = f.w; issues = f.issues; }
      if (!issues.length) {
        db.prepare(`UPDATE posts SET message=?, updated_at=datetime('now') WHERE id=?`).run(w.message, id);
        log('info', `Bài tin #${id}: Claude đã cập nhật theo diễn biến mới (${note})`);
        tg().notify(`🗞 Bài tin #${id} (${whenVN(cur.scheduled_at)}) đã được cập nhật trước khi đăng: ${note}`);
      } else { verdict = 'update-failed'; log('warn', `Bài tin #${id}: bản cập nhật không qua kiểm tra (${issues.join('; ')}) — giữ bản cũ`); }
    } else if (verdict === 'ok') log('info', `Bài tin #${id}: kiểm tra lại — vẫn đúng và còn thời sự`);
  } catch (e) {
    note = e.message;
    log('warn', `Bài tin #${id}: không kiểm tra lại được (${e.message}) — vẫn đăng bản đã duyệt`);
  }
  db.prepare(`UPDATE posts SET news_checked_at=?, news_check=? WHERE id=?`).run(new Date().toISOString(), verdict + (note ? ': ' + note : ''), id);
}

function startJob(kind, id, fn) {
  job = { kind, id };
  fn().catch(e => log('warn', 'Bàn tin: ' + e.message)).finally(() => { job = null; });
}

// Gọi khi một bài tin tới giờ mà chưa kiểm tra: kiểm tra ngay (chạy nền)
function ensureCheck(p) {
  if (job || writer.engine() === 'template') return;
  startJob('check', p.id, () => runCheck(p.id));
}

// Mỗi phút. Trả về true khi đang/đã giao một việc nặng cho Claude (bộ lập lịch không giao thêm)
function tick() {
  if (writer.engine() === 'template') return false;
  if (job) return true;
  const now = Date.now();
  // 1. Kiểm tra lại bài tin sắp đăng (trong N giờ tới)
  const p = db.prepare(`SELECT id FROM posts WHERE status='approved' AND pillar='tin-tuc' AND news_checked_at IS NULL AND scheduled_at BETWEEN ? AND ? ORDER BY scheduled_at LIMIT 1`)
    .get(new Date(now - 20 * 60e3).toISOString(), new Date(now + hours() * 3600e3).toISOString());
  if (p) { startJob('check', p.id, () => runCheck(p.id)); return true; }
  // 2. Khung tin trưa: trong N giờ trước giờ đăng, quét tin mới rồi viết bài
  if (get('autopilot') !== '1' && get('auto_generate') !== '1') return false;
  for (const at of newsSlots(0)) {
    const left = at.getTime() - now;
    if (left < 30 * 60e3 || left > hours() * 3600e3 || postNear(at)) continue;
    const dayKey = 'news_skip_' + at.toISOString().slice(0, 13);
    if (get('last_news_skip') === dayKey) continue;
    if (brain.busy()) return true;
    const age = get('last_news_at') ? now - new Date(get('last_news_at')).getTime() : Infinity;
    if (age > 4 * 3600e3) {
      log('info', `Bàn tin: quét tin mới cho khung ${whenVN(at)}…`);
      startJob('scan', 0, () => brain.newsScan());
      return true;
    }
    const urg = writer.URGENT_TOPICS;
    const ideas = db.prepare(`SELECT * FROM ideas WHERE status='new' AND topic IN (${urg.map(() => '?').join(',')}) AND (expires_at IS NULL OR expires_at > ?) ORDER BY created_at DESC LIMIT 5`)
      .all(...urg, new Date().toISOString());
    const idea = ideas.find(i => { if (writer.dupIdea(i)) { db.prepare(`UPDATE ideas SET status='skipped' WHERE id=?`).run(i.id); return false; } return true; });
    if (!idea) {
      set('last_news_skip', dayKey);
      log('info', `Bàn tin: chưa có tin mới đủ nguồn cho khung ${whenVN(at)} — để trống khung này`);
      return false;
    }
    startJob('write', idea.id, async () => {
      const id = await sched().createPost({ slot: at, force: { idea_id: idea.id }, breaking: true });
      db.prepare(`UPDATE posts SET slot_kind='news', news_checked_at=?, news_check='ok: viết từ tin vừa quét' WHERE id=?`).run(new Date().toISOString(), id);
      tg().notify(`🗞 Bài tin trưa ${whenVN(at)}: ${idea.title}`);
    });
    return true;
  }
  return false;
}

module.exports = { tick, ensureCheck, newsSlots, newsSlotOpenWithin, isNews, busy: () => job };
