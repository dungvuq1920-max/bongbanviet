// Agent kiểm duyệt: mỗi ngày soát lại bài sắp đăng (3 ngày tới) và bài đã đăng (7 ngày qua).
// Claude mở lại nguồn, xem chính ảnh sẽ hiện trên Facebook, đối chiếu giá/thông số với web, tìm lỗi viết và bài trùng.
//  - Bài chưa đăng: tự sửa chữ / thiết kế lại ảnh → kiểm tra lại → hẹn giờ lại (syncNative tự cập nhật lịch trên Facebook).
//    Không sửa được mà lỗi nặng → gỡ khỏi lịch (về "chờ duyệt"), báo Telegram.
//  - Bài đã đăng: không tự xoá — chỉ báo Telegram kèm lỗi và đề xuất.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { db, get, set, log } = require('./db');
const writer = require('./writer');
const catalog = require('./catalog');
const tg = () => require('./telegram');
const reels = () => require('./reels');
const sched = () => require('./scheduler');

for (const col of ['audit_at TEXT', 'audit_verdict TEXT', 'audit_note TEXT']) {
  try { db.exec('ALTER TABLE posts ADD COLUMN ' + col); } catch { /* đã có */ }
}
db.exec(`CREATE TABLE IF NOT EXISTS audits (
  id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER, run_at TEXT DEFAULT (datetime('now')),
  phase TEXT, verdict TEXT, action TEXT, issues TEXT, summary TEXT
)`);

const WORK = path.join(os.tmpdir(), 'bbv-fanpage-writer', 'audit'); // nằm trong thư mục làm việc của Claude Code → được phép đọc ảnh
const whenVN = d => new Date(new Date(d).getTime() + 7 * 3600e3).toISOString().slice(5, 16).replace('T', ' ').replace(/^(\d+)-(\d+)/, '$2/$1');

// Ảnh Facebook sẽ hiện cho bài: ảnh/video đính kèm, hoặc ảnh xem trước (og:image) của link
async function imagesOf(p) {
  fs.mkdirSync(WORK, { recursive: true });
  const sharp = require('sharp');
  const out = [], note = [];
  const save = async (buf, name) => { const f = path.join(WORK, `p${p.id}-${name}.jpg`); await sharp(buf).rotate().resize(1000, 1000, { fit: 'inside' }).jpeg({ quality: 82 }).toFile(f); out.push(f); };
  const media = JSON.parse(p.media || '[]').slice(0, 4);
  if (media.length) {
    const fb = require('./facebook');
    for (const [i, m] of media.entries()) {
      try {
        const lf = await fb.localFile(m);
        if (lf.kind === 'video') {
          const grab = async (t, tag) => {
            const frame = path.join(WORK, `p${p.id}-v${i}-${tag}.png`);
            await new Promise((res, rej) => { const c = spawn(get('ffmpeg_path').trim() || 'ffmpeg', ['-y', '-ss', String(t), '-i', lf.path, '-frames:v', '1', frame], { windowsHide: true }); c.on('close', k => k === 0 ? res() : rej(new Error('ffmpeg ' + k))); c.on('error', rej); });
            await save(fs.readFileSync(frame), `v${i}-${tag}`);
          };
          const scenes = i === 0 ? reels().sceneInfo(p) : null;
          if (scenes) for (const sc of scenes.slice(0, 8)) { await grab(sc.mid.toFixed(2), 's' + sc.i); note.push(`ảnh ${out.length}: khung hình cảnh ${sc.i} của reel (giây ${sc.mid.toFixed(1)})`); }
          else { await grab(1, 'a'); note.push(`ảnh ${out.length}: khung hình giây 1 của video/reel`); }
        } else { await save(fs.readFileSync(lf.path), 'm' + i); note.push(`ảnh ${out.length}: ảnh đính kèm #${i + 1}`); }
      } catch (e) { note.push(`(không lấy được media #${i + 1}: ${e.message})`); }
    }
  } else if (p.format === 'link' && p.link) {
    const m = await require('./linkcheck').preview(p.link);
    if (m.image) {
      try { const r = await fetch(new URL(m.image, p.link), { signal: AbortSignal.timeout(20000) }); await save(Buffer.from(await r.arrayBuffer()), 'og'); note.push(`ảnh ${out.length}: ảnh xem trước Facebook lấy từ link (tiêu đề trang: "${m.title}")`); }
      catch (e) { note.push('(không tải được ảnh xem trước của link: ' + e.message + ')'); }
    } else note.push(`(link không có ảnh xem trước; tiêu đề trang: "${m.title || m.error || ''}")`);
  }
  return { files: out, note };
}

const SCHEMA = { type: 'object', additionalProperties: false, required: ['verdict', 'image_ok', 'issues', 'fixed_message', 'summary'],
  properties: {
    verdict: { type: 'string', enum: ['ok', 'minor', 'major'], description: 'ok = không lỗi; minor = lỗi nhỏ (câu chữ, chi tiết phụ); major = sai dữ kiện, ảnh không khớp chủ đề, giá sai, nội dung gây hiểu lầm' },
    image_ok: { type: 'boolean', description: 'Ảnh có đúng chủ đề bài không (true nếu bài không có ảnh để xem)' },
    issues: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['type', 'detail'],
      properties: { type: { type: 'string', enum: ['fact', 'image', 'video', 'price', 'writing', 'duplicate', 'outdated', 'other'] }, detail: { type: 'string' } } } },
    fixed_message: { type: 'string', description: 'Khi có lỗi chữ sửa được: TOÀN BỘ bài đã sửa (giữ giọng văn, độ dài, dòng Nguồn, hashtag). Không có lỗi chữ: chuỗi rỗng' },
    summary: { type: 'string', description: 'Tóm tắt 1–2 câu tiếng Việt' },
  } };

const SYSTEM = `Bạn là biên tập viên kiểm duyệt fanpage Facebook "Bóng Bàn Việt" (cửa hàng dụng cụ bóng bàn ở Hà Nội).
Nhiệm vụ: soát một bài đăng, chỉ ra lỗi THẬT, có bằng chứng. Không bắt bẻ văn phong khi câu đã rõ nghĩa.
- Dữ kiện (tên VĐV, tỷ số, ngày, giải, thứ hạng): mở nguồn trong bài / dữ kiện lúc viết bằng WebFetch, cần thì WebSearch nguồn chính thống (WTT, ITTF, báo chính thống). Sai hoặc đã lỗi thời → issue "fact"/"outdated".
- Ảnh: dùng công cụ Read mở từng file ảnh được liệt kê, xem ảnh có đúng chủ đề bài không (vd bài WTT Finals mà ảnh là đại hội thể thao trong nước, bài về cốt A mà ảnh cốt B). Ảnh thiết kế có chữ: chữ trên ảnh phải khớp bài.
- Giá, thông số, còn hàng: chỉ đúng nếu khớp DỮ LIỆU WEB được đưa.
- Lời hứa tuyệt đối ("tốt nhất", "100%", "rẻ nhất"), câu lủng củng nặng, lỗi chính tả rõ → "writing".
- Trùng ý gần như hoàn toàn với bài khác trong danh sách → "duplicate".
- Reel: các ảnh là khung hình từng cảnh, kèm chữ của từng cảnh. Chữ/tỉ số/tên/cờ trong video sai, chữ bị che, tràn, lỗi hiển thị → issue "video" (ghi rõ cảnh số mấy, sai gì, đúng phải là gì). Ảnh VĐV không đúng người → "image". fixed_message chỉ sửa phần chú thích (caption), không sửa được video.
Tiếng Việt có dấu. Không bịa: chưa kiểm chứng được thì không coi là lỗi.`;

async function review(p) {
  const c = sched().contextOf(p);
  const idea = p.idea_id ? db.prepare('SELECT title, facts, sources FROM ideas WHERE id = ?').get(p.idea_id) : null;
  const prod = p.product_slug ? catalog.factSheet(...p.product_slug.split(':')) : null;
  const art = p.article_slug ? catalog.factSheet('article', p.article_slug) : null;
  const others = db.prepare(`SELECT id, title, scheduled_at FROM posts WHERE id != ? AND status IN ('approved','published') AND scheduled_at BETWEEN datetime(?, '-14 day') AND datetime(?, '+14 day') ORDER BY scheduled_at`)
    .all(p.id, p.scheduled_at, p.scheduled_at).map(o => `#${o.id} ${whenVN(o.scheduled_at)}: ${o.title}`).join('\n');
  const img = await imagesOf(p);
  const scenes = reels().isReel(p) ? reels().sceneInfo(p) : null;
  const now = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  const prompt = `Bây giờ là ${now} (giờ VN). Bài #${p.id} ${p.status === 'published' ? 'ĐÃ ĐĂNG lúc' : 'sẽ đăng lúc'} ${whenVN(p.scheduled_at || p.published_at)}. Mảng: ${p.pillar}. Dạng: ${p.format}.
TIÊU ĐỀ NỘI BỘ: ${p.title}
LINK KÈM BÀI: ${p.link || '(không có)'}

NỘI DUNG BÀI:
<<<
${p.message}
>>>

ẢNH SẼ HIỆN TRÊN FACEBOOK (mở bằng Read):
${img.files.length ? img.files.map((f, i) => `- ${f}  (${img.note[i] || ''})`).join('\n') : '(không có ảnh)'}${img.note.filter(n => n.startsWith('(')).map(n => '\n' + n).join('')}
${scenes ? `\nCHỮ TRONG TỪNG CẢNH CỦA REEL:\n${scenes.map(x => x.text).join('\n')}\n` : ''}${idea ? `\nDỮ KIỆN LÚC VIẾT: ${idea.facts}\nNGUỒN LÚC VIẾT: ${idea.sources}` : ''}
${prod ? `\nDỮ LIỆU WEB VỀ SẢN PHẨM:\n${prod.text.slice(0, 2500)}` : ''}${art ? `\nBÀI KIẾN THỨC GỐC TRÊN WEB:\n${art.text.slice(0, 2500)}` : ''}

CÁC BÀI KHÁC QUANH ĐÓ (kiểm tra trùng):
${others || '(không có)'}`;
  const eng = writer.engine();
  if (eng === 'claude-code') {
    const r = await writer.runClaudeCode({ prompt: prompt + '\n\nChỉ trả về đúng một đối tượng JSON theo schema.', system: SYSTEM, schema: SCHEMA, model: get('claude_model'), tools: ['Read', 'WebFetch', 'WebSearch'], timeout: 900000 });
    return { data: r.data || writer.parseJsonLoose(r.text), c, img };
  }
  // API: không xem được file ảnh qua công cụ → soát chữ + ảnh xem trước gửi kèm dạng base64
  const { data } = await require('./brain').ask({ system: SYSTEM + '\n(Không mở được ảnh trong lượt này: đặt image_ok=true trừ khi tiêu đề trang link cho thấy lệch chủ đề.)', prompt, schema: SCHEMA, tools: ['WebSearch'], timeout: 600000 });
  return { data, c, img };
}

const G = p => `https://graph.facebook.com/${get('graph_version')}/${p}`;
async function graph(pth, { method = 'GET', params = {} } = {}) {
  const u = new URL(G(pth)); const body = new URLSearchParams({ ...params, access_token: get('page_token') });
  let r; if (method === 'GET') { for (const [k, v] of body) u.searchParams.set(k, v); r = await fetch(u); } else r = await fetch(u, { method, body });
  const j = await r.json().catch(() => ({})); if (j.error) throw Object.assign(new Error(j.error.message), { fb: j.error }); return j;
}
async function engagement(p) {
  const j = await graph(p.fb_post_id || p.fb_id, { params: { fields: 'reactions.summary(true).limit(0),comments.summary(true).limit(0),shares' } }).catch(() => ({}));
  return (j.reactions?.summary?.total_count || 0) + (j.comments?.summary?.total_count || 0) * 3 + (j.shares?.count || 0) * 3;
}
// Sửa chữ bài đã đăng ngay trên Facebook (giữ nguyên tương tác)
async function editPublished(p, message) {
  await graph(p.fb_post_id || p.fb_id, { method: 'POST', params: { message } });
  db.prepare(`UPDATE posts SET message=?, updated_at=datetime('now') WHERE id=?`).run(message, p.id);
}
// Thay bài đã đăng: xoá bản trên Facebook, sửa (chữ/ảnh) rồi đăng lại ngay
async function replacePublished(p, message, needImage) {
  await graph(p.fb_post_id || p.fb_id, { method: 'DELETE' });
  log('info', `Kiểm duyệt: đã xoá bài #${p.id} trên Facebook để đăng lại bản đúng (${p.fb_url || ''})`);
  db.prepare(`UPDATE posts SET status='approved', fb_id=NULL, fb_post_id=NULL, fb_url=NULL, published_at=NULL, sched_hash=NULL, sched_at=NULL, sched_kind=NULL,
    message=?, scheduled_at=?, updated_at=datetime('now') WHERE id=?`).run(message || p.message, new Date().toISOString(), p.id);
  if (needImage) { await sched().redesign(p.id, 'image'); db.prepare(`UPDATE posts SET link_check='designed: kiểm duyệt thay ảnh' WHERE id=?`).run(p.id); }
  await sched().publishPost(p.id);
  return db.prepare('SELECT fb_url FROM posts WHERE id=?').get(p.id).fb_url;
}
async function fixedText(c, p, d, issues) {
  const textIssue = issues.some(x => !['image', 'duplicate'].includes(x.type));
  if (!textIssue || String(d.fixed_message || '').trim().length <= 80 || d.fixed_message.trim() === p.message.trim()) return null;
  let w = { title: p.title, message: d.fixed_message.trim(), link: p.link, writer: p.writer };
  let qa = writer.qa(c, w);
  if (qa.length) { const f = await sched().claudeFix(c, w, qa); w = f.w; qa = f.issues; }
  return qa.length ? null : w.message;
}

// Soát một bài và xử lý theo kết quả. Trả về { verdict, action }
async function auditOne(id, opts = {}) {
  let p = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
  if (!p) throw new Error('Không tìm thấy bài');
  const phase = p.status === 'published' ? 'published' : 'scheduled';
  const { data: d, c } = await review(p);
  if (!d || !d.verdict) throw new Error('Claude không trả kết quả kiểm duyệt');
  const issues = (d.issues || []).filter(x => x && x.detail);
  let action = 'none';
  const txt = issues.map(x => `[${x.type}] ${x.detail}`).join('\n');
  p = db.prepare('SELECT * FROM posts WHERE id = ?').get(id); // có thể đã đổi trong lúc chờ Claude

  const reel = reels().isReel(p);
  const videoBad = issues.some(x => x.type === 'video') || d.image_ok === false;
  if (phase === 'scheduled' && p.status === 'approved' && d.verdict !== 'ok') {
    const fixes = [];
    const msg = await fixedText(c, p, d, issues);
    if (msg) { db.prepare(`UPDATE posts SET message=?, updated_at=datetime('now') WHERE id=?`).run(msg, id); fixes.push('sửa chữ'); }
    if (reel && videoBad && !opts.second) {
      try { await reels().fixScript(id, txt); fixes.push('sửa video'); }
      catch (e) { log('warn', `Kiểm duyệt #${id}: không sửa được video reel (${e.message})`); }
    } else if (!reel && d.image_ok === false && !(p.audit_note || '').includes('thiết kế lại ảnh')) {
      try { await sched().redesign(id, 'image'); db.prepare(`UPDATE posts SET link_check='designed: kiểm duyệt thấy ảnh lệch' WHERE id=?`).run(id); fixes.push('thiết kế lại ảnh'); }
      catch (e) { log('warn', `Kiểm duyệt #${id}: không thiết kế lại được ảnh (${e.message})`); }
    }
    const dup = issues.some(x => x.type === 'duplicate');
    const stillBad = reel && videoBad && !fixes.includes('sửa video');
    if ((d.verdict === 'major' && (!fixes.length || stillBad)) || (dup && d.verdict === 'major')) {
      if (reel) {
        // Reel không cứu được → bỏ, bộ dựng làm reel mới cho đúng khung giờ
        const again = reels().remake(id, 'Kiểm duyệt bỏ: ' + (d.summary || txt));
        action = again ? 'dựng reel mới' : 'bỏ reel';
        if (!again) tg().notify(`🔎 Reel #${id} (${whenVN(p.scheduled_at)}) có lỗi không sửa được và đã quá sát giờ để dựng lại → đã bỏ, khung giờ này sẽ trống.\n${txt.slice(0, 600)}`, true);
        else tg().notify(`🔎 Bỏ reel #${id} (${whenVN(p.scheduled_at)}) vì lỗi không sửa được, đang dựng reel mới:\n${txt.slice(0, 500)}`);
      } else {
        // Không cứu được → bỏ bài, viết bài thay thế cho đúng khung giờ
        db.prepare(`UPDATE posts SET status='rejected', error=?, updated_at=datetime('now') WHERE id=?`).run('Kiểm duyệt bỏ: ' + (d.summary || txt).slice(0, 400), id);
        action = 'thay bài';
        let nid = null;
        if (writer.engine() !== 'template' && new Date(p.scheduled_at).getTime() - Date.now() > 40 * 60e3) {
          try { nid = await sched().createPost({ slot: new Date(p.scheduled_at) }); } catch (e) { log('warn', `Kiểm duyệt: không viết được bài thay #${id} (${e.message})`); }
        }
        tg().notify(`🔎 Kiểm duyệt bỏ bài #${id} (${whenVN(p.scheduled_at)}) vì: ${txt.slice(0, 600)}\n${nid ? `→ Đã viết bài thay #${nid} cho cùng khung giờ.` : '→ Khung giờ này sẽ được bộ lập lịch viết bài mới.'}`);
      }
    } else if (fixes.length) {
      action = fixes.join(' + ');
      tg().notify(`🔎 Kiểm duyệt đã sửa ${reel ? 'reel' : 'bài'} #${id} (${whenVN(p.scheduled_at)}): ${action}\n${txt.slice(0, 700)}`);
    } else action = 'noted';
  } else if (phase === 'published' && d.verdict !== 'ok') {
    const auto = get('audit_fix_published') === '1';
    const imageBad = d.image_ok === false || (reel && videoBad);
    const msg = auto ? await fixedText(c, p, d, issues) : null;
    try {
      const eng = auto ? await engagement(p) : 99;
      const ageH = (Date.now() - new Date(p.published_at || p.scheduled_at).getTime()) / 3600e3;
      if (auto && d.verdict === 'major' && imageBad && ageH < 48 && eng <= 3) {
        if (reel) await reels().fixScript(id, txt); // sửa video trước khi gỡ bản cũ
        const url = await replacePublished(p, msg, !reel);
        action = 'xoá và đăng lại';
        tg().notify(`🔎 Kiểm duyệt đã thay bài #${id} (ảnh/nội dung sai, mới ${Math.round(ageH)} giờ, gần như chưa có tương tác): ${txt.slice(0, 600)}\nBài mới: ${url}`);
      } else if (auto && msg) {
        await editPublished(p, msg);
        action = 'sửa chữ trên Facebook';
        if (imageBad) tg().notify(`🔎 Đã sửa chữ ${reel ? 'reel' : 'bài'} đã đăng #${id}, nhưng ${reel ? 'video' : 'ảnh'} vẫn sai và bài đã có tương tác nên không tự gỡ. Cần bạn quyết định:\n${txt.slice(0, 600)}\n${p.fb_url || ''}`, true);
        else tg().notify(`🔎 Kiểm duyệt đã sửa chữ bài đã đăng #${id}: ${txt.slice(0, 600)}\n${p.fb_url || ''}`);
      } else {
        action = 'reported';
        if (d.verdict === 'major' || imageBad) tg().notify(`🔎 ${reel ? 'Reel' : 'Bài'} đã đăng #${id} có ${d.verdict === 'major' ? 'lỗi cần xem' : 'lỗi nhỏ'} (không tự sửa: ${imageBad ? (reel ? 'video' : 'ảnh') + ' sai nhưng bài đã có tương tác/đăng lâu' : 'không có bản sửa an toàn'}). Cần bạn quyết định giữ, sửa hay gỡ:\n${txt.slice(0, 800)}\n${p.fb_url || ''}`, true);
      }
    } catch (e) {
      action = 'reported';
      log('warn', `Kiểm duyệt #${id}: không sửa được bài đã đăng (${e.message})`);
      tg().notify(`🔎 ${reel ? 'Reel' : 'Bài'} đã đăng #${id} có lỗi, sửa tự động không thành (${e.message}):\n${txt.slice(0, 700)}\n${p.fb_url || ''}`, true);
    }
  }
  // Bài link mà agent đã xem ảnh xem trước và thấy đúng chủ đề → bỏ qua bước đoán theo tiêu đề trang (linkcheck)
  if (p.format === 'link' && d.image_ok !== false && !p.link_check) db.prepare(`UPDATE posts SET link_check='ok: kiểm duyệt đã xem ảnh xem trước' WHERE id=?`).run(id);
  const note = `${d.summary || ''}${action !== 'none' && action !== 'noted' ? ' → ' + action : ''}`.slice(0, 600);
  db.prepare(`UPDATE posts SET audit_at=datetime('now'), audit_verdict=?, audit_note=? WHERE id=?`).run(d.verdict, note, id);
  db.prepare(`INSERT INTO audits (post_id, phase, verdict, action, issues, summary) VALUES (?,?,?,?,?,?)`).run(id, phase, d.verdict, action, JSON.stringify(issues), d.summary || '');
  log(d.verdict === 'ok' ? 'info' : 'warn', `Kiểm duyệt bài #${id}: ${d.verdict}${action !== 'none' ? ' (' + action + ')' : ''} — ${String(d.summary || '').slice(0, 160)}`);
  if (action.includes('sửa video') && !opts.second) return auditOne(id, { second: true });
  return { verdict: d.verdict, action };
}

// Danh sách bài cần soát: sắp đăng 3 ngày tới (chưa soát kể từ lần sửa cuối) + đã đăng 7 ngày qua (chưa soát)
function queue(limit = 12) {
  const now = new Date(), in3 = new Date(now.getTime() + 72 * 3600e3).toISOString(), ago7 = new Date(now.getTime() - 7 * 864e5).toISOString();
  return db.prepare(`SELECT id FROM posts WHERE
      (status='approved' AND scheduled_at BETWEEN ? AND ? AND (audit_at IS NULL OR audit_at < updated_at))
   OR (status='published' AND COALESCE(published_at, scheduled_at) >= ? AND (audit_at IS NULL OR audit_at < COALESCE(published_at, updated_at)))
   ORDER BY (status='published'), scheduled_at LIMIT ?`).all(new Date(now.getTime() + 25 * 60e3).toISOString(), in3, ago7, limit).map(r => r.id);
}

let running = null;
async function run({ manual } = {}) {
  if (running) return running;
  const ids = queue();
  running = { total: ids.length, done: 0 };
  const tally = { ok: 0, minor: 0, major: 0, fixed: 0, held: 0, reported: 0, error: 0 };
  log('info', `Kiểm duyệt: bắt đầu soát ${ids.length} bài${manual ? ' (chạy tay)' : ''}`);
  try {
    for (const id of ids) {
      try {
        const r = await auditOne(id);
        tally[r.verdict]++;
        if (r.action === 'thay bài') tally.held++; else if (r.action === 'reported') tally.reported++; else if (!['none', 'noted'].includes(r.action)) tally.fixed++;
      } catch (e) {
        if (writer.isQuota(e)) { log('info', `Kiểm duyệt: hết credit Claude, dừng — sẽ soát tiếp khi có credit`); set('claude_quota_resume', '1'); break; }
        tally.error++; log('warn', `Kiểm duyệt bài #${id} lỗi: ${e.message}`);
      }
      running.done++;
    }
  } finally { running = null; }
  set('audit_last_report', JSON.stringify({ at: new Date().toISOString(), total: ids.length, ...tally }));
  if (ids.length) tg().notify(`🔎 Kiểm duyệt hằng ngày: soát ${ids.length} bài — ổn ${tally.ok}, lỗi nhỏ ${tally.minor}, lỗi nặng ${tally.major}. Đã tự sửa ${tally.fixed}, thay bài mới ${tally.held}, cần bạn xem ${tally.reported}${tally.error ? `, lỗi khi soát ${tally.error}` : ''}.`);
  return tally;
}

// Mỗi phút: tới giờ kiểm duyệt (mặc định 06:00) thì chạy một lần trong ngày
function tick() {
  if (get('audit_enabled') !== '1' || running || writer.engine() === 'template' || writer.quotaUntil()) return;
  const vn = new Date(Date.now() + 7 * 3600e3), day = vn.toISOString().slice(0, 10);
  const [h, m] = (get('audit_time') || '06:00').split(':').map(Number);
  if (get('audit_last_day') === day || vn.getUTCHours() * 60 + vn.getUTCMinutes() < h * 60 + m) return;
  set('audit_last_day', day);
  run().catch(e => log('warn', 'Kiểm duyệt: ' + e.message));
}

const status = () => ({ running, last: (() => { try { return JSON.parse(get('audit_last_report') || 'null'); } catch { return null; } })() });
const history = (limit = 60) => db.prepare(`SELECT a.*, p.title FROM audits a LEFT JOIN posts p ON p.id = a.post_id ORDER BY a.id DESC LIMIT ?`).all(limit);

module.exports = { tick, run, auditOne, review, queue, status, history, imagesOf };
