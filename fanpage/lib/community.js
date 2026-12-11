// Cộng đồng: đọc bình luận trên page, Claude trả lời câu hỏi từ dữ liệu cửa hàng (bongbanviet.com),
// câu khó / khiếu nại / đơn hàng → báo Telegram để người thật xử lý. Không bịa giá, không hứa hẹn.
const { db, get, set, log } = require('./db');
const catalog = require('./catalog');
const writer = require('./writer');
const brain = require('./brain');
const tg = () => require('./telegram');

db.exec(`CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY, post_id TEXT, parent_id TEXT, message TEXT, author TEXT, created_at TEXT,
  status TEXT DEFAULT 'new',   -- new | replied | escalated | ignored | failed | answered (page đã tự trả lời)
  reply TEXT, reply_id TEXT, reason TEXT, handled_at TEXT, seen_at TEXT DEFAULT (datetime('now'))
)`);

const G = p => `https://graph.facebook.com/${get('graph_version')}/${p}`;
async function call(path, { method = 'GET', params = {} } = {}) {
  const u = new URL(G(path));
  const body = new URLSearchParams({ ...params, access_token: get('page_token') });
  let r;
  if (method === 'GET') { for (const [k, v] of body) u.searchParams.set(k, v); r = await fetch(u); }
  else r = await fetch(u, { method, body });
  const j = await r.json().catch(() => ({}));
  if (j.error) throw Object.assign(new Error(j.error.message), { fb: j.error });
  return j;
}

const SHOP = `- Tên: Bóng Bàn Việt (BÓNG BÀN VIỆT) — Tư Vấn Chuẩn - Hàng Chính Hãng
- Địa chỉ: 286 Nguyễn Xiển, Thanh Liệt, Hà Nội. Mở cửa 8:00–21:00 mỗi ngày.
- Hotline/Zalo: 096.1269.386 · Website: bongbanviet.com (xem giá, thông số)
- Thanh toán: chuyển khoản, COD toàn quốc (mở kiện kiểm tra trước mặt shipper; có thể có phụ phí COD theo đơn vị vận chuyển), hoặc tại cửa hàng.
- Bảo hành theo chính sách nhà sản xuất; đổi trả trong 7 ngày nếu lỗi từ nhà sản xuất.
- Đặt hàng: nhắn tin page hoặc Zalo, cửa hàng xác nhận đơn và báo tổng tiền. Website chưa đặt hàng online.`;

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
const STOP = new Set('co khong ko k shop ad oi a ah nhe nha cho minh em anh chi ban hoi gia bao nhieu the nao la con hang vay voi duoc dc the nay mua'.split(' '));
const HINT = [
  [/\b(giay|size|sz)\b/, r => r.category === 'do-thi-dau' && /giay/.test(norm(r.name + ' ' + r.data))],
  [/\b(ao|quan|trang phuc)\b/, r => r.category === 'do-thi-dau' && !/giay/.test(norm(r.name))],
  [/\b(ban)\b/, r => r.category === 'ban'],
  [/\b(bong|qua bong)\b/, r => r.category === 'bong'],
  [/\b(combo|tron bo|bo vot)\b/, r => r.kind === 'combo'],
  [/\b(cot)\b/, r => r.category === 'cot-vot'],
  [/\b(mat vot|mat)\b/, r => r.category === 'mat-vot'],
];

// Tìm hàng liên quan tới câu hỏi (khớp từ khoá + nhóm hàng), trả về bản tóm tắt dữ kiện thật
function relevant(text, postText) {
  const q = norm(text), ctx = norm(postText);
  const words = q.split(/[^a-z0-9]+/).filter(w => w.length > 1 && !STOP.has(w));
  const rows = db.prepare(`SELECT kind, slug, name, category, price, in_stock, url, data FROM catalog WHERE kind IN ('product','combo')`).all();
  const hints = HINT.filter(([re]) => re.test(q)).map(([, f]) => f);
  const scored = rows.map(r => {
    const n = norm(r.name);
    let s = words.reduce((a, w) => a + (n.includes(w) ? (w.length > 3 ? 3 : 1) : 0), 0);
    if (hints.some(f => f(r))) s += 2;
    if (ctx && n.length > 4 && ctx.includes(n)) s += 4; // sản phẩm được nhắc trong bài
    return { r, s };
  }).filter(x => x.s >= 2).sort((a, b) => b.s - a.s).slice(0, 6);
  return scored.map(({ r }) => {
    const f = catalog.factSheet(r.kind, r.slug);
    return `[${r.kind}:${r.slug}] link: ${catalog.trackedLink(r.url, 'comment')}\n${(f ? f.text : r.name).slice(0, 1400)}`;
  }).join('\n\n');
}

const SCHEMA = { type: 'object', additionalProperties: false, required: ['action', 'reply', 'reason'],
  properties: {
    action: { type: 'string', enum: ['reply', 'escalate', 'ignore'] },
    reply: { type: 'string', description: 'Câu trả lời đăng dưới bình luận (khi action=reply), 1–4 câu' },
    reason: { type: 'string', description: 'Lý do ngắn' },
  } };

const SYSTEM = `Bạn trả lời bình luận trên fanpage Facebook của cửa hàng bóng bàn Bóng Bàn Việt.
Giọng: thân thiện, chuyên nghiệp, xưng "chúng tôi", gọi khách là "bạn". Tiếng Việt có dấu, ngắn gọn (1–4 câu), tối đa 1 emoji.
Quy tắc bắt buộc:
- Chỉ dùng dữ kiện trong THÔNG TIN CỬA HÀNG và HÀNG LIÊN QUAN. Không bịa giá, size, màu, tồn kho, thời gian giao, khuyến mãi.
- Giá: chỉ nêu đúng giá có trong dữ liệu. Không có dữ kiện → mời nhắn tin page/Zalo 096.1269.386 để được báo.
- Có link sản phẩm phù hợp thì kèm đúng 1 link (copy nguyên link trong dữ liệu).
- Không hứa tuyệt đối ("tốt nhất", "rẻ nhất", "100%"), không chê đối thủ, không xin số điện thoại khách công khai.
- Hỏi tư vấn chọn vợt chung chung → gợi ý khách cho biết trình độ, lối chơi, ngân sách qua tin nhắn/Zalo.
- action "escalate" khi: khiếu nại, đơn hàng/giao hàng của riêng khách, đổi trả, mặc cả, câu hỏi cần dữ kiện không có, hoặc bạn không chắc.
- action "ignore" khi: chỉ tag bạn bè, emoji, khen chung chung không cần đáp ("hay quá"), spam, quảng cáo, nội dung xấu.
- Bình luận đã lâu (vài tuần) vẫn trả lời bình thường, mở đầu bằng lời xin lỗi vì phản hồi muộn.`;

async function decide(c, postText) {
  const rel = relevant(c.message, postText);
  const age = Math.round((Date.now() - new Date(c.created_at).getTime()) / 86400e3);
  const prompt = `THÔNG TIN CỬA HÀNG:\n${SHOP}\n\nBÀI VIẾT ĐƯỢC BÌNH LUẬN (rút gọn):\n${String(postText || '(bài ảnh/không có chữ)').slice(0, 800)}\n\nHÀNG LIÊN QUAN (dữ liệu web):\n${rel || '(không tìm thấy sản phẩm khớp)'}\n\nBÌNH LUẬN CỦA KHÁCH (${age} ngày trước):\n"${c.message}"`;
  const { data } = await brain.ask({ system: SYSTEM, prompt, schema: SCHEMA, timeout: 240000 });
  return data;
}

// Kiểm tra câu trả lời trước khi đăng: chặn giá/số lạ, lời hứa tuyệt đối, link ngoài
function safe(reply, rel) {
  const issues = [];
  if (/(tốt nhất|rẻ nhất|100%|cam kết tuyệt đối|số 1)/i.test(reply)) issues.push('lời hứa tuyệt đối');
  const known = String(rel).replace(/[.,\s]/g, '');
  for (const p of reply.replace(/0?96\.?1269\.?386/g, '').match(/\d{1,3}(?:[.,]\d{3})+/g) || []) {
    const digits = p.replace(/[^\d]/g, '');
    if (digits !== '0961269386' && !known.includes(digits)) issues.push('số/giá không có trong dữ liệu: ' + p);
  }
  for (const u of reply.match(/https?:\/\/\S+/g) || []) if (!/bongbanviet\.com/.test(u)) issues.push('link ngoài: ' + u);
  if (reply.length > 600) issues.push('quá dài');
  return issues;
}

let running = false;
async function scan() {
  const pageId = get('page_id');
  const feed = await call(`${pageId}/feed`, { params: { fields: 'id,message,comments.limit(50).order(reverse_chronological){id,message,from,created_time,comments.limit(20){from}}', limit: '60' } });
  const ins = db.prepare(`INSERT OR IGNORE INTO comments (id, post_id, message, author, created_at, status) VALUES (?,?,?,?,?,?)`);
  const posts = {};
  for (const p of feed.data || []) {
    posts[p.id] = p.message || '';
    for (const c of p.comments?.data || []) {
      if (c.from && c.from.id === pageId) continue;
      if (!String(c.message || '').trim()) continue;
      const answered = (c.comments?.data || []).some(x => x.from && x.from.id === pageId);
      ins.run(c.id, p.id, c.message, c.from?.name || '', c.created_time, answered ? 'answered' : 'new');
    }
  }
  return posts;
}

async function handle(c, postText) {
  const d = await decide(c, postText);
  const rel = relevant(c.message, postText);
  const link = `https://www.facebook.com/${c.id}`;
  if (d.action === 'reply') {
    const issues = safe(d.reply, rel + '\n' + SHOP);
    if (issues.length) {
      db.prepare(`UPDATE comments SET status='escalated', reply=?, reason=?, handled_at=datetime('now') WHERE id=?`).run(d.reply, 'Bản nháp không qua kiểm tra: ' + issues.join('; '), c.id);
      tg().notify(`💬 Bình luận cần bạn trả lời: "${c.message.slice(0, 200)}"\nBản nháp bị giữ (${issues.join('; ')}): ${d.reply}\n${link}`, true);
      return 'escalated';
    }
    const r = await call(`${c.id}/comments`, { method: 'POST', params: { message: d.reply } });
    call(`${c.id}/likes`, { method: 'POST' }).catch(() => {});
    db.prepare(`UPDATE comments SET status='replied', reply=?, reply_id=?, reason=?, handled_at=datetime('now') WHERE id=?`).run(d.reply, r.id, d.reason, c.id);
    log('info', `Đã trả lời bình luận "${c.message.slice(0, 60)}": ${d.reply.slice(0, 120)}`);
    tg().notify(`💬 Đã trả lời bình luận: "${c.message.slice(0, 150)}"\n→ ${d.reply}\n${link}`);
    return 'replied';
  }
  if (d.action === 'escalate') {
    db.prepare(`UPDATE comments SET status='escalated', reply=?, reason=?, handled_at=datetime('now') WHERE id=?`).run(d.reply || '', d.reason, c.id);
    log('info', `Bình luận cần người trả lời: "${c.message.slice(0, 60)}" (${d.reason})`);
    tg().notify(`💬 Bình luận cần bạn trả lời: "${c.message.slice(0, 200)}"\nLý do: ${d.reason}${d.reply ? '\nGợi ý: ' + d.reply : ''}\n${link}`, true);
    return 'escalated';
  }
  db.prepare(`UPDATE comments SET status='ignored', reason=?, handled_at=datetime('now') WHERE id=?`).run(d.reason, c.id);
  if (/khen|cảm ơn|hay/i.test(d.reason)) call(`${c.id}/likes`, { method: 'POST' }).catch(() => {});
  return 'ignored';
}

// Mỗi phút gọi; quét 5 phút/lần, mỗi lượt xử lý tối đa 3 bình luận, tối đa 20 trả lời/giờ
async function tick() {
  if (running || get('community_auto') !== '1' || !get('page_token') || get('paused') === '1') return;
  if (writer.engine() === 'template') return;
  const last = get('community_scan_at') ? new Date(get('community_scan_at')).getTime() : 0;
  if (Date.now() - last < 5 * 60e3) return;
  running = true;
  set('community_scan_at', new Date().toISOString());
  try {
    const posts = await scan();
    const hour = db.prepare(`SELECT COUNT(*) n FROM comments WHERE status='replied' AND handled_at > datetime('now','-1 hour')`).get().n;
    if (hour >= 20) return;
    const todo = db.prepare(`SELECT * FROM comments WHERE status='new' ORDER BY created_at DESC LIMIT 3`).all();
    for (const c of todo) {
      try { await handle(c, posts[c.post_id] ?? ''); }
      catch (e) {
        const perm = e.fb && [10, 200, 190].includes(e.fb.code);
        db.prepare(`UPDATE comments SET status=?, reason=?, handled_at=datetime('now') WHERE id=?`).run(perm ? 'failed' : 'new', e.message, c.id);
        log('warn', `Bình luận ${c.id}: ${e.message}`);
        if (perm) { set('community_auto', '0'); tg().notify('💬 Tạm tắt tự trả lời bình luận: token thiếu quyền pages_manage_engagement hoặc hết hạn.', true); break; }
      }
    }
  } catch (e) { log('warn', 'Quét bình luận lỗi: ' + e.message); }
  finally { running = false; }
}

function list(limit = 50) { return db.prepare(`SELECT * FROM comments ORDER BY created_at DESC LIMIT ?`).all(limit); }

module.exports = { tick, scan, handle, decide, list, relevant, safe };
