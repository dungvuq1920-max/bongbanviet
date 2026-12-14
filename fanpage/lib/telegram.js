// Bot Telegram báo tình hình fanpage cho chủ cửa hàng.
// - Báo ngay: đăng bài xong, đăng lỗi, bài bị giữ lại chờ duyệt, tin nóng được chèn, nghiên cứu xong.
// - Báo cáo cuối ngày (mặc định 21:00): bài đã đăng + tương tác, lịch ngày mai, việc cần làm.
// - Lệnh: /homnay /lich /cho /tamdung /chay /trogiup — chỉ trả lời đúng cuộc trò chuyện đã liên kết.
// Token bot lưu trong settings trên máy, không bao giờ ghi ra nhật ký hay trả về trình duyệt.
const { db, get, set, log } = require('./db');

const TZ = 'Asia/Ho_Chi_Minh';
const API = (m) => `https://api.telegram.org/bot${get('tg_token').trim()}/${m}`;
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const vnDate = d => new Date(d).toLocaleDateString('sv-SE', { timeZone: TZ }); // YYYY-MM-DD
const vnHM = d => new Date(d).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const vnDM = d => { const [, m, dd] = vnDate(d).split('-'); return `${Number(dd)}/${Number(m)}`; };
const FMT = { photo: 'ảnh', album: 'album', reel: 'reel', video: 'video', text: 'chữ', link: 'link nguồn' };
const PILLAR = { 'kien-thuc': 'Kiến thức', review: 'Review', 'tin-tuc': 'Tin tức', 'cong-dong': 'Cộng đồng', 'khuyen-mai': 'Khuyến mãi' };

const ready = () => !!get('tg_token').trim();
const linked = () => ready() && !!get('tg_chat_id');

async function call(method, params = {}) {
  const r = await fetch(API(method), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params), signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) {
    const err = new Error(j.description || ('HTTP ' + r.status));
    err.code = j.error_code;
    throw err;
  }
  return j.result;
}

async function send(text, chatId = get('tg_chat_id')) {
  if (!ready() || !chatId) return null;
  // Telegram giới hạn 4096 ký tự / tin
  const chunks = [];
  let rest = String(text);
  while (rest.length > 3900) { const cut = rest.lastIndexOf('\n', 3900) > 1000 ? rest.lastIndexOf('\n', 3900) : 3900; chunks.push(rest.slice(0, cut)); rest = rest.slice(cut); }
  chunks.push(rest);
  for (const c of chunks) await call('sendMessage', { chat_id: chatId, text: c, parse_mode: 'HTML', disable_web_page_preview: true });
  return true;
}

// Báo ngay (không chặn luồng chính, lỗi chỉ ghi nhật ký). Nội dung thô → tự escape HTML.
// need = cần người dùng quyết định / app không tự xử lý được → luôn báo ngay.
// Việc app đã tự xử lý chỉ báo ngay khi bật tg_alerts_all; còn lại gom vào báo cáo cuối ngày.
const recent = new Map();
function notify(text, need = false) {
  if (!linked() || get('tg_alerts') !== '1') return;
  if (!need && get('tg_alerts_all') !== '1') return;
  // chống báo lặp: cùng nội dung trong 60 phút chỉ gửi 1 lần
  const k = String(text).slice(0, 200), last = recent.get(k) || 0;
  if (Date.now() - last < 60 * 60e3) return;
  recent.set(k, Date.now());
  if (recent.size > 300) for (const [kk, t] of recent) if (Date.now() - t > 60 * 60e3) recent.delete(kk);
  send(esc(text)).catch(e => log('warn', 'Telegram: không gửi được thông báo (' + e.message + ')'));
}

// ---------- Kiểm tra token + liên kết cuộc trò chuyện ----------
async function botInfo() {
  const me = await call('getMe');
  return { username: me.username, name: me.first_name };
}
// Người dùng nhắn /start cho bot trước, rồi bấm "Liên kết" trong app → lấy cuộc trò chuyện gần nhất
async function link() {
  const me = await botInfo();
  const ups = await call('getUpdates', { timeout: 0, allowed_updates: ['message'] });
  const msg = ups.map(u => u.message).filter(m => m && m.chat && m.chat.type === 'private').pop();
  if (!msg) throw Object.assign(new Error(`Chưa thấy tin nhắn nào. Mở Telegram, tìm @${me.username}, bấm Start (hoặc gửi /start) rồi bấm lại "Liên kết".`), { status: 400 });
  const name = [msg.chat.first_name, msg.chat.last_name].filter(Boolean).join(' ') || msg.chat.username || 'Telegram';
  set('tg_chat_id', String(msg.chat.id));
  set('tg_chat_name', name);
  set('tg_offset', String(ups[ups.length - 1].update_id + 1));
  await call('setMyCommands', { commands: [
    { command: 'homnay', description: 'Tình hình hôm nay' },
    { command: 'lich', description: 'Lịch đăng 3 ngày tới' },
    { command: 'cho', description: 'Bài đang chờ duyệt / lỗi' },
    { command: 'tamdung', description: 'Tạm dừng tự đăng' },
    { command: 'chay', description: 'Bật lại tự đăng' },
    { command: 'trogiup', description: 'Danh sách lệnh' },
  ] }).catch(() => {});
  await send(`✅ Đã liên kết với fanpage <b>${esc(get('page_name') || 'Bóng Bàn Việt')}</b>.\nBáo cáo cuối ngày lúc ${esc(get('tg_daily_time') || '—')}. Gõ /trogiup để xem lệnh.`);
  log('info', `Đã liên kết bot Telegram @${me.username} với ${name}`);
  return { bot: me.username, chat: name };
}
function unlink() { for (const k of ['tg_chat_id', 'tg_chat_name', 'tg_offset']) set(k, ''); }

// ---------- Nội dung báo cáo ----------
const dayRange = (offset = 0) => {
  const today = vnDate(Date.now());
  const start = new Date(today + 'T00:00:00+07:00').getTime() + offset * 864e5;
  return [new Date(start).toISOString(), new Date(start + 864e5).toISOString()];
};
const metricsLine = m => {
  if (!m) return 'chưa có số liệu';
  const parts = [];
  if (m.reach != null) parts.push(`${m.reach} tiếp cận`);
  if (m.views != null) parts.push(`${m.views} lượt xem`);
  parts.push(`${m.reactions || 0} cảm xúc`, `${m.comments || 0} bình luận`);
  if (m.shares) parts.push(`${m.shares} chia sẻ`);
  return parts.join(' · ');
};
const postLine = p => `${vnHM(p.scheduled_at || p.published_at)} · ${PILLAR[p.pillar] || p.pillar} · ${FMT[p.format] || p.format} — ${esc(p.title)}`;

function statusLine() {
  const conn = !!(get('page_id') && get('page_token'));
  if (!conn) return '⚠️ Chưa kết nối Facebook page';
  return get('paused') === '1' ? '⏸ Tự đăng đang TẠM DỪNG' : get('autopilot') === '1' ? '🟢 Đang tự lái' : '🟢 Đang tự đăng (bài đã duyệt)';
}

function todayReport() {
  const [s, e] = dayRange(0), [s1, e1] = dayRange(1);
  const pub = db.prepare(`SELECT * FROM posts WHERE status='published' AND published_at >= ? AND published_at < ? ORDER BY published_at`).all(s, e);
  const left = db.prepare(`SELECT * FROM posts WHERE status='approved' AND scheduled_at >= ? AND scheduled_at < ? ORDER BY scheduled_at`).all(new Date().toISOString(), e);
  const tmr = db.prepare(`SELECT * FROM posts WHERE status NOT IN ('rejected','failed','published') AND scheduled_at >= ? AND scheduled_at < ? ORDER BY scheduled_at`).all(s1, e1);
  const failed = db.prepare(`SELECT * FROM posts WHERE status='failed' AND updated_at >= datetime('now','-1 day')`).all();
  const held = db.prepare(`SELECT * FROM posts WHERE status='draft' AND scheduled_at >= ?`).all(new Date().toISOString());
  const ideas = db.prepare(`SELECT COUNT(*) n FROM ideas WHERE status='new' AND (expires_at IS NULL OR expires_at > ?)`).get(new Date().toISOString()).n;
  const week = db.prepare(`SELECT COUNT(*) n FROM posts WHERE status IN ('approved','draft') AND scheduled_at >= ?`).get(new Date().toISOString()).n;
  const L = [`<b>📊 Fanpage hôm nay ${vnDM(Date.now())}</b>`, statusLine(), ''];
  L.push(`<b>Đã đăng (${pub.length})</b>`);
  if (pub.length) for (const p of pub) {
    const m = p.metrics ? JSON.parse(p.metrics) : null;
    L.push(`• ${postLine({ ...p, scheduled_at: p.published_at })}\n   ${metricsLine(m)}${p.fb_url ? ` · <a href="${esc(p.fb_url)}">xem</a>` : ''}`);
  } else L.push('• Chưa có bài nào');
  if (left.length) { L.push('', `<b>Còn lại hôm nay</b>`); for (const p of left) L.push('• ' + postLine(p)); }
  L.push('', `<b>Ngày mai</b>`);
  if (tmr.length) for (const p of tmr) L.push(`• ${postLine(p)}${p.status === 'draft' ? ' <i>(chờ duyệt)</i>' : ''}`);
  else L.push('• Chưa có bài — app sẽ tự viết');
  if (failed.length || held.length) {
    L.push('', `<b>Cần bạn xem</b>`);
    for (const p of failed) L.push(`• ❌ #${p.id} đăng lỗi: ${esc(String(p.error || '').slice(0, 160))}`);
    for (const p of held) L.push(`• ✋ #${p.id} ${vnDM(p.scheduled_at)} ${vnHM(p.scheduled_at)} chờ duyệt${p.error ? ': ' + esc(String(p.error).replace(/^Chưa tự duyệt: /, '').slice(0, 140)) : ''}`);
  }
  // Việc app đã tự xử lý trong 24 giờ (không báo ngay để đỡ làm phiền)
  const auto = db.prepare(`SELECT msg FROM log WHERE at > datetime('now','-1 day') AND (msg LIKE 'Điều phối: %' OR msg LIKE 'Kiểm duyệt bài #%(%' OR msg LIKE 'Reel #%' OR msg LIKE 'Đã dựng reel%' OR msg LIKE 'Claude đã tự sửa%') ORDER BY at`).all()
    .map(r => r.msg).filter(m => !/: ok\b|noted/.test(m));
  if (auto.length) { L.push('', `<b>App đã tự xử lý (${auto.length})</b>`); for (const m of auto.slice(-8)) L.push('• ' + esc(m.slice(0, 170))); }
  L.push('', `Đã chuẩn bị ${week} bài sắp đăng · ${ideas} ý tưởng chưa dùng`);
  return L.join('\n');
}

function scheduleReport(days = 3) {
  const rows = db.prepare(`SELECT * FROM posts WHERE status IN ('approved','draft') AND scheduled_at >= ? AND scheduled_at < ? ORDER BY scheduled_at`)
    .all(new Date().toISOString(), new Date(Date.now() + days * 864e5).toISOString());
  if (!rows.length) return 'Chưa có bài nào trong ' + days + ' ngày tới.';
  const L = [`<b>🗓 Lịch đăng ${days} ngày tới</b>`];
  let day = '';
  for (const p of rows) {
    const d = vnDM(p.scheduled_at);
    if (d !== day) { L.push('', `<b>${d}</b>`); day = d; }
    L.push(`• ${postLine(p)}${p.status === 'draft' ? ' <i>(chờ duyệt)</i>' : ''}`);
  }
  return L.join('\n');
}

function pendingReport() {
  const rows = db.prepare(`SELECT * FROM posts WHERE status IN ('draft','failed') ORDER BY scheduled_at LIMIT 15`).all();
  if (!rows.length) return '👍 Không có bài nào chờ duyệt hay bị lỗi.';
  return ['<b>Bài cần xem</b>', ...rows.map(p => `• #${p.id} ${p.status === 'failed' ? '❌ lỗi' : '✋ chờ duyệt'} · ${vnDM(p.scheduled_at)} ${vnHM(p.scheduled_at)} — ${esc(p.title)}${p.error ? '\n   ' + esc(String(p.error).slice(0, 160)) : ''}`),
    '', 'Duyệt/sửa trong app: Hàng chờ.'].join('\n');
}

const HELP = `<b>Lệnh</b>
/homnay — tình hình hôm nay
/lich — lịch đăng 3 ngày tới
/cho — bài chờ duyệt hoặc lỗi
/tamdung — tạm dừng tự đăng
/chay — bật lại tự đăng`;

async function handle(msg) {
  const chat = String(msg.chat.id);
  if (chat !== get('tg_chat_id')) {
    // Bot riêng: không trả lời người lạ, không lộ dữ liệu
    return send('Bot này chỉ phục vụ chủ fanpage.', chat).catch(() => {});
  }
  const cmd = String(msg.text || '').trim().split(/[\s@]/)[0].toLowerCase();
  if (cmd === '/homnay' || cmd === '/start') return send(todayReport());
  if (cmd === '/lich') return send(scheduleReport(3));
  if (cmd === '/cho') return send(pendingReport());
  if (cmd === '/tamdung') { set('paused', '1'); log('info', 'Tạm dừng tự đăng (lệnh Telegram)'); return send('⏸ Đã tạm dừng tự đăng. Gõ /chay để bật lại.'); }
  if (cmd === '/chay') {
    if (!(get('page_id') && get('page_token'))) return send('⚠️ Chưa kết nối Facebook page — mở app để kết nối.');
    set('paused', '0'); log('info', 'Bật lại tự đăng (lệnh Telegram)'); return send('▶️ Đã bật lại tự đăng.');
  }
  return send(HELP);
}

// Mỗi phút: đọc lệnh mới + gửi báo cáo cuối ngày
let failCount = 0;
async function tick() {
  if (!linked()) return;
  try {
    const ups = await call('getUpdates', { offset: Number(get('tg_offset')) || 0, timeout: 0, allowed_updates: ['message'] });
    for (const u of ups) {
      set('tg_offset', String(u.update_id + 1));
      if (u.message && u.message.text) await handle(u.message).catch(e => log('warn', 'Telegram: ' + e.message));
    }
    failCount = 0;
  } catch (e) {
    if (++failCount === 5) log('warn', 'Telegram không phản hồi: ' + e.message);
    if (e.code === 401) { log('warn', 'Token bot Telegram không hợp lệ — kiểm tra Cài đặt → Kết nối'); unlink(); }
    return;
  }
  const at = (get('tg_daily_time') || '').trim();
  if (/^\d{1,2}:\d{2}$/.test(at)) {
    const today = vnDate(Date.now());
    const [h, m] = at.split(':').map(Number);
    const due = new Date(`${today}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+07:00`).getTime();
    if (Date.now() >= due && get('tg_last_daily') !== today && Date.now() - due < 3 * 3600e3) {
      set('tg_last_daily', today);
      await require('./scheduler').refreshMetrics(2).catch(() => {});
      await send(todayReport()).catch(e => log('warn', 'Telegram: không gửi được báo cáo (' + e.message + ')'));
    }
  }
}

module.exports = { notify, send, link, unlink, botInfo, tick, todayReport, scheduleReport, pendingReport, linked, ready };
