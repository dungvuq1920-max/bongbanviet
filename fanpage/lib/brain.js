// "Bộ não" tự lái: nghiên cứu xu hướng trên web, phân tích hiệu quả bài đã đăng, kiểm tra & tối ưu thông tin Page.
// Tất cả chạy bằng Claude (Claude Code trên máy hoặc API key) — kết quả lưu ở bảng reports/ideas.
const { db, get, set, log } = require('./db');
const writer = require('./writer');
const catalog = require('./catalog');
const topics = require('./topics');

const SHOP = `BÓNG BÀN VIỆT — cửa hàng dụng cụ bóng bàn chính hãng, 286 Nguyễn Xiển, Thanh Liệt, Hà Nội. Hotline/Zalo 096.1269.386. Web bongbanviet.com.
Slogan "Tư vấn chuẩn - Hàng chính hãng". Bán cốt vợt, mặt vợt (Butterfly, Tibhar, Yinhe, Unrex...), bóng, bàn, giày, trang phục, combo vợt, đồ cũ; có bài kiến thức trên web.
Khách chủ yếu: người chơi phong trào ở Hà Nội và cả nước, từ mới chơi tới trình khá.`;

function saveReport(kind, body) {
  return db.prepare('INSERT INTO reports (kind, body) VALUES (?, ?)').run(kind, JSON.stringify(body)).lastInsertRowid;
}
function lastReport(kind) {
  const r = db.prepare('SELECT * FROM reports WHERE kind = ? ORDER BY id DESC LIMIT 1').get(kind);
  return r ? { ...r, body: JSON.parse(r.body || '{}') } : null;
}

// Gọi Claude trả JSON theo schema; tools chỉ có với Claude Code
async function ask({ system, prompt, schema, tools = [], timeout = 300000 }) {
  const eng = writer.engine();
  if (eng === 'claude-code') {
    const r = await writer.runClaudeCode({ prompt: prompt + '\n\nChỉ trả về đúng một đối tượng JSON theo schema.', system, schema, model: get('claude_model'), tools, timeout });
    return { data: r.data || writer.parseJsonLoose(r.text), model: r.model };
  }
  if (eng === 'api') {
    const Anthropic = require('@anthropic-ai/sdk');
    const Client = Anthropic.default || Anthropic;
    const client = new Client({ apiKey: get('anthropic_key'), timeout: timeout, maxRetries: 1 });
    const params = { model: get('claude_model'), max_tokens: 16000, system, messages: [{ role: 'user', content: prompt }],
      output_config: { effort: get('claude_effort') || 'medium', format: { type: 'json_schema', schema } } };
    if (tools.includes('WebSearch')) params.tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: 8 }];
    const res = await client.messages.create(params);
    return { data: writer.parseJsonLoose(res.content.filter(b => b.type === 'text').map(b => b.text).join('')), model: res.model };
  }
  throw Object.assign(new Error('Cần kết nối Claude (Claude Code trên máy hoặc API key) để dùng tính năng này'), { status: 400 });
}

// ---------- 1. Nghiên cứu xu hướng ----------
const RESEARCH_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'Tóm tắt 3–5 câu: điều gì đang nổi trong bóng bàn tuần này' },
    ideas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          topic: { type: 'string', enum: Object.keys(topics.TOPICS) },
          title: { type: 'string', description: 'Chủ đề bài, tối đa 80 ký tự' },
          angle: { type: 'string', description: 'Góc viết hấp dẫn cho người chơi phong trào Việt Nam' },
          facts: { type: 'array', items: { type: 'string' }, description: '3–6 dữ kiện cụ thể đã kiểm chứng từ nguồn (tên, số liệu, ngày)' },
          sources: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, url: { type: 'string' } }, required: ['title', 'url'], additionalProperties: false } },
          source_url: { type: 'string', description: 'URL bài gốc tốt nhất của nguồn chính thống để đăng kèm (Facebook hiện ảnh của chính bài đó). Phải là một trong các URL ở "sources".' },
          image_query: { type: 'string', description: 'Tên tiếng Anh/Latin để tìm ảnh tư liệu trên Wikimedia Commons (vd. "Sora Matsushima", "Jun Mizutani") — chỉ cho mảng vận động viên, trận kinh điển, lịch sử; các mảng khác để rỗng.' },
          products: { type: 'array', items: { type: 'string' }, description: 'Mã sản phẩm liên quan trong DANH SÁCH HÀNG (dạng product:slug hoặc combo:slug), có thể rỗng' },
          expires_days: { type: 'integer', description: 'Sau bao nhiêu ngày thì nội dung hết thời sự (3–365)' },
        },
        required: ['topic', 'title', 'angle', 'facts', 'sources', 'source_url', 'image_query', 'products', 'expires_days'],
        additionalProperties: false,
      },
    },
  },
  required: ['summary', 'ideas'],
  additionalProperties: false,
};

const BLOCKED_SOURCE = /(facebook\.com|fb\.watch|tiktok\.com|instagram\.com|x\.com|twitter\.com|reddit\.com|quora\.com|wikipedia\.org|shopee\.|lazada\.|tiki\.vn|amazon\.|aliexpress\.|blogspot\.|wordpress\.com|mytabletennis\.net|tabletennisdaily\.com\/forum|ooakforum)/i;

async function research({ only } = {}) {
  const items = db.prepare(`SELECT kind, slug, name, brand, price FROM catalog WHERE kind IN ('product','combo') AND in_stock = 1 ORDER BY kind, brand, name`).all();
  const list = items.map(i => `${i.kind}:${i.slug} | ${i.name}${i.price ? ' | ' + i.price : ''}`).join('\n');
  const recent = db.prepare(`SELECT title FROM ideas WHERE created_at >= datetime('now','-90 days')`).all().map(r => '- ' + r.title).join('\n');
  const focus = get('research_focus').trim();
  const today = new Date().toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  const picked = only && only.length ? only.filter(id => topics.TOPICS[id]) : topics.pickForResearch(6);
  const brief = picked.map((id, i) => { const t = topics.TOPICS[id];
    return `${i + 1}. [${id}] ${t.label} — tìm: ${t.find}.\n   Nguồn được dùng: ${t.sources}.`; }).join('\n');
  const prompt = `Hôm nay là ${today}. Hãy dùng công cụ tìm kiếm web để chuẩn bị tư liệu cho fanpage của cửa hàng dưới đây.

CỬA HÀNG:
${SHOP}

ĐỢT NÀY CẦN 1–2 Ý TƯỞNG CHO MỖI MẢNG SAU (ghi đúng mã mảng vào "topic"):
${brief}
${focus ? '\nCửa hàng muốn ưu tiên thêm: ' + focus : ''}

QUY TẮC NGUỒN (bắt buộc):
- Chỉ dùng nguồn chính thống ở trên: liên đoàn (ITTF, WTT, ATTU, Liên đoàn Bóng bàn Việt Nam), cơ quan nhà nước, báo chí chính thống, trang chính thức của hãng. Không dùng diễn đàn, blog cá nhân, trang bán lẻ, mạng xã hội, Wikipedia (chỉ dùng để tìm đường tới nguồn gốc).
- Mở và đọc trang nguồn trước khi ghi dữ kiện. Dữ kiện phải cụ thể (tên, tỷ số, thứ hạng, ngày, thông số) và ghi đúng như nguồn. Không suy đoán, không tin đồn, không chuyển nhượng/hợp đồng chưa công bố.
- Tin giải đấu phải nằm trong 3 tuần gần đây hoặc sắp diễn ra; ghi rõ ngày. Thứ hạng ghi rõ "tính đến" tuần nào.
- "source_url" là URL bài gốc tốt nhất (trang có ảnh thật của sự kiện/sản phẩm) — bài sẽ đăng kèm link này để Facebook hiện ảnh của chính nguồn.
- Thông số sản phẩm chỉ lấy từ trang hãng. Với mảng danh-gia, chỉ chọn mặt hàng có trong DANH SÁCH HÀNG.
- Khi nội dung liên quan tới mặt hàng cửa hàng có bán, ghi mã trong DANH SÁCH HÀNG vào "products" (chỉ dùng mã có trong danh sách).
${recent ? '\nĐã có các chủ đề này, đừng lặp lại:\n' + recent : ''}

DANH SÁCH HÀNG (mã | tên | giá):
${list}`;
  const t = Date.now();
  log('info', only ? 'Quét tin nóng (giải đấu trong nước & quốc tế)…' : 'Bắt đầu nghiên cứu xu hướng bóng bàn trên web…');
  const { data, model } = await ask({ system: 'Bạn là trợ lý nghiên cứu nội dung cho một cửa hàng bóng bàn ở Việt Nam. Trả lời bằng tiếng Việt có dấu. Chỉ dùng thông tin bạn đã thật sự đọc được từ nguồn.', prompt, schema: RESEARCH_SCHEMA, tools: ['WebSearch', 'WebFetch'], timeout: 900000 });
  const ins = db.prepare(`INSERT INTO ideas (pillar, topic, title, angle, facts, sources, source_url, products, expires_at, image_query) VALUES (?,?,?,?,?,?,?,?,?,?)`);
  let n = 0, dropped = 0;
  for (const i of (data.ideas || [])) {
    const t = topics.TOPICS[i.topic];
    // Bỏ nguồn không chính thống (mạng xã hội, diễn đàn, wiki, sàn bán lẻ)
    const sources = (i.sources || []).filter(s => /^https?:\/\//.test(s.url || '') && !BLOCKED_SOURCE.test(s.url));
    if (!t || !sources.length || !(i.facts || []).length) { dropped++; continue; }
    const products = (i.products || []).filter(ref => { const [k, s] = String(ref).split(':'); return (k === 'product' || k === 'combo') && catalog.item(k, s); });
    if (i.topic === 'danh-gia' && !products.length) { dropped++; continue; }
    const src = sources.find(s => s.url === i.source_url) ? i.source_url : sources[0].url;
    const days = Math.min(t.days, Math.max(3, Number(i.expires_days) || t.days));
    ins.run(t.pillar, i.topic, String(i.title).slice(0, 120), String(i.angle || ''), JSON.stringify(i.facts.slice(0, 8)),
      JSON.stringify(sources.slice(0, 5)), src, JSON.stringify(products.slice(0, 3)), new Date(Date.now() + days * 864e5).toISOString(),
      String(i.image_query || '').replace(/[^\p{L}\p{N} .'-]/gu, '').trim().slice(0, 60));
    n++;
  }
  if (dropped) log('info', `Nghiên cứu: bỏ ${dropped} ý tưởng thiếu nguồn chính thống/dữ kiện`);
  set(only ? 'last_news_at' : 'last_research_at', new Date().toISOString());
  if (!only) set('last_news_at', new Date().toISOString());
  const id = saveReport('research', { summary: data.summary || '', ideas: n, model, seconds: Math.round((Date.now() - t) / 1000), news_only: !!only });
  log('info', `${only ? 'Quét tin' : 'Nghiên cứu'} xong: ${n} ý tưởng bài mới (${Math.round((Date.now() - t) / 1000)} giây)`);
  if (n) require('./telegram').notify(`🔎 ${only ? 'Quét tin' : 'Nghiên cứu'} xong: ${n} ý tưởng mới.
${String(data.summary || '').slice(0, 600)}`);
  return { id, ideas: n, summary: data.summary || '' };
}

// ---------- 2. Phân tích hiệu quả & tự điều chỉnh ----------
const MIX_KEYS = { 'kien-thuc': 'mix_kien_thuc', review: 'mix_review', 'tin-tuc': 'mix_tin_tuc', 'cong-dong': 'mix_cong_dong', 'khuyen-mai': 'mix_khuyen_mai' };
const ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: '2–4 câu nhận định chính' },
    insights: { type: 'array', items: { type: 'string' }, description: 'Các phát hiện cụ thể có số liệu' },
    actions: { type: 'array', items: { type: 'string' }, description: 'Việc nên làm tuần tới, cụ thể' },
    writing_notes: { type: 'string', description: 'Bài học ngắn (≤ 400 ký tự) để người viết áp dụng cho bài sau: kiểu mở bài, độ dài, chủ đề nào được quan tâm' },
    mix: { type: 'object', properties: { 'kien-thuc': { type: 'integer' }, review: { type: 'integer' }, 'tin-tuc': { type: 'integer' }, 'cong-dong': { type: 'integer' }, 'khuyen-mai': { type: 'integer' } },
      required: ['kien-thuc', 'review', 'tin-tuc', 'cong-dong', 'khuyen-mai'], additionalProperties: false, description: 'Tỷ lệ % đề xuất, tổng 100' },
    post_times: { type: 'array', items: { type: 'string' }, description: 'Giờ đăng đề xuất dạng HH:MM, 1–3 giờ' },
    motion_reels_per_week: { type: 'integer' },
  },
  required: ['summary', 'insights', 'actions', 'writing_notes', 'mix', 'post_times', 'motion_reels_per_week'],
  additionalProperties: false,
};

function statsTable() {
  const posts = db.prepare(`SELECT * FROM posts WHERE status = 'published' AND published_at >= ? ORDER BY published_at`).all(new Date(Date.now() - 90 * 864e5).toISOString());
  const rows = posts.map(p => {
    const m = p.metrics ? JSON.parse(p.metrics) : {};
    const d = new Date(p.published_at);
    const eng = (m.reactions || 0) + 2 * (m.comments || 0) + 3 * (m.shares || 0);
    return { id: p.id, pillar: p.pillar, format: p.format, design: !!p.creative, weekday: d.getDay(), hour: d.getHours(), reach: m.reach ?? m.views ?? null,
      reactions: m.reactions ?? null, comments: m.comments ?? null, shares: m.shares ?? null, eng, len: (p.message || '').length, opening: (p.message || '').split('\n')[0].slice(0, 90) };
  });
  return rows;
}

async function analyze() {
  const rows = statsTable();
  const withM = rows.filter(r => r.reactions != null);
  const cur = {};
  for (const [k, key] of Object.entries(MIX_KEYS)) cur[k] = Number(get(key)) || 0;
  const prompt = `Phân tích hiệu quả fanpage của cửa hàng dưới đây và đề xuất điều chỉnh cho tuần tới.

CỬA HÀNG:
${SHOP}

CÀI ĐẶT HIỆN TẠI: tỷ lệ chủ đề ${JSON.stringify(cur)}; giờ đăng ${get('post_times')}; ngày đăng ${get('post_days')} (0 = CN); tối đa ${get('max_per_day')} bài/ngày; reel hoạt cảnh ${get('motion_reels_per_week')}/tuần.
Chủ đề: kien-thuc = kiến thức, review = review sản phẩm, tin-tuc = tin tức & xu hướng, cong-dong = cộng đồng, khuyen-mai = khuyến mãi.
Điểm tương tác eng = cảm xúc + 2×bình luận + 3×chia sẻ. design = ảnh/reel tự thiết kế.

SỐ LIỆU ${rows.length} BÀI ĐÃ ĐĂNG TRONG 90 NGÀY (${withM.length} bài có số liệu):
${rows.length ? JSON.stringify(rows) : '(chưa có bài nào — hãy đề xuất kế hoạch khởi đầu dựa trên kinh nghiệm fanpage bán lẻ thể thao ở Việt Nam, nói rõ là chưa có dữ liệu)'}

Yêu cầu: nhận định dựa trên số liệu (nêu con số), không suy diễn quá mức khi ít dữ liệu. Tỷ lệ chủ đề tổng 100, mỗi chủ đề 0–60, khuyến mãi tối đa 15.`;
  log('info', 'Đang phân tích hiệu quả bài đăng…');
  const { data, model } = await ask({ system: 'Bạn là chuyên gia phân tích nội dung mạng xã hội cho cửa hàng bán lẻ ở Việt Nam. Trả lời bằng tiếng Việt có dấu, ngắn gọn, cụ thể.', prompt, schema: ANALYSIS_SCHEMA, timeout: 300000 });

  // Tự điều chỉnh (có giới hạn) khi đủ dữ liệu
  const applied = [];
  if (get('auto_optimize') === '1' && withM.length >= 6) {
    const sug = data.mix || {};
    const next = {};
    let sum = 0;
    for (const k of Object.keys(MIX_KEYS)) { next[k] = Math.max(0, Math.min(k === 'khuyen-mai' ? 15 : 60, Math.round(((cur[k] + (Number(sug[k]) || 0)) / 2) / 5) * 5)); sum += next[k]; }
    if (sum > 0) {
      for (const [k, key] of Object.entries(MIX_KEYS)) if (next[k] !== cur[k]) { set(key, String(next[k])); applied.push(`Tỷ lệ ${writer.PILLARS[k].label}: ${cur[k]} → ${next[k]}`); }
    }
    const times = (data.post_times || []).filter(t => /^([01]?\d|2[0-3]):[0-5]\d$/.test(t)).slice(0, Math.max(1, Number(get('max_per_day')) || 2));
    if (withM.length >= 10 && times.length && times.join(',') !== get('post_times')) { applied.push(`Giờ đăng: ${get('post_times')} → ${times.join(', ')}`); set('post_times', times.join(',')); }
    const mr = Math.max(0, Math.min(5, Number(data.motion_reels_per_week) || 0));
    if (String(mr) !== get('motion_reels_per_week')) { applied.push(`Reel hoạt cảnh/tuần: ${get('motion_reels_per_week')} → ${mr}`); set('motion_reels_per_week', String(mr)); }
  }
  if (data.writing_notes && withM.length >= 4) set('insight_notes', String(data.writing_notes).slice(0, 600));
  set('last_analysis_at', new Date().toISOString());
  const id = saveReport('analysis', { ...data, model, sample: rows.length, with_metrics: withM.length, applied });
  log('info', `Phân tích xong (${withM.length}/${rows.length} bài có số liệu)` + (applied.length ? ' — đã chỉnh: ' + applied.join('; ') : ''));
  return { id, applied };
}

// ---------- 3. Kiểm tra & tối ưu thông tin Page ----------
const EDITABLE = { about: 'Giới thiệu ngắn', description: 'Mô tả', website: 'Website', phone: 'Số điện thoại' };
const AUDIT_SCHEMA = {
  type: 'object',
  properties: {
    score: { type: 'integer', description: '0–100' },
    summary: { type: 'string' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          status: { type: 'string', enum: ['ok', 'warn', 'bad'] },
          current: { type: 'string' },
          suggestion: { type: 'string', description: 'Việc cần làm, cụ thể' },
          field: { type: 'string', enum: ['', ...Object.keys(EDITABLE)], description: 'Trường app có thể tự cập nhật qua API; rỗng nếu phải làm tay' },
          value: { type: 'string', description: 'Giá trị đề xuất để điền vào field (nếu có field)' },
        },
        required: ['label', 'status', 'current', 'suggestion', 'field', 'value'],
        additionalProperties: false,
      },
    },
  },
  required: ['score', 'summary', 'items'],
  additionalProperties: false,
};

async function audit(pageInfo) {
  const pub = db.prepare(`SELECT COUNT(*) n FROM posts WHERE status='published' AND published_at >= ?`).get(new Date(Date.now() - 30 * 864e5).toISOString()).n;
  const prompt = `Kiểm tra fanpage Facebook của cửa hàng và đề xuất tối ưu.

THÔNG TIN THẬT CỦA CỬA HÀNG (dùng để đối chiếu, điền đề xuất):
${SHOP}
Facebook: facebook.com/bongbanviet.official · Instagram: instagram.com/bongbanviet · TikTok: tiktok.com/@bongbanviet

DỮ LIỆU PAGE LẤY TỪ GRAPH API:
${JSON.stringify(pageInfo, null, 1)}

Bài đăng qua app trong 30 ngày: ${pub}.

Đánh giá các mục: tên & username, ảnh đại diện, ảnh bìa, giới thiệu ngắn (about, ≤ 100 ký tự, có slogan + lợi ích), mô tả dài, danh mục, website, điện thoại, địa chỉ, giờ mở cửa, nút hành động (CTA nhắn tin/Zalo), tần suất đăng, đánh giá/sao, liên kết Instagram/TikTok, bài ghim giới thiệu.
Chỉ đặt "field" khi app cập nhật được qua API: ${Object.entries(EDITABLE).map(([k, v]) => k + ' (' + v + ')').join(', ')}. Các mục khác để field rỗng và hướng dẫn làm tay ngắn gọn.
"value" viết sẵn nội dung tiếng Việt chuẩn để dán vào. Không bịa giờ mở cửa hay thông tin không có.`;
  const { data, model } = await ask({ system: 'Bạn là chuyên gia tối ưu fanpage Facebook cho cửa hàng bán lẻ ở Việt Nam. Trả lời tiếng Việt có dấu, ngắn gọn.', prompt, schema: AUDIT_SCHEMA, timeout: 300000 });
  data.items = (data.items || []).map(i => ({ ...i, field: EDITABLE[i.field] ? i.field : '' }));
  const id = saveReport('audit', { ...data, model, page: { name: pageInfo.name, followers: pageInfo.followers_count ?? pageInfo.fan_count } });
  log('info', `Đã kiểm tra page: ${data.score}/100`);
  return { id, ...data };
}

// ---------- Lịch tự lái ----------
let running = null;
const vnHour = () => Number(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hour12: false }));
async function autoTick() {
  if (running || writer.engine() === 'template') return;
  const age = k => { const v = get(k); return v ? Date.now() - new Date(v).getTime() : Infinity; };
  try {
    // Đăng nhiều bài/ngày thì ý tưởng hết nhanh hơn: 1 bài/ngày → 7 ngày/lần, 2 bài/ngày → 3,5 ngày/lần (tối thiểu 3 ngày)
    const perDay = Math.max(1, get('post_times').split(',').filter(s => /^\d{1,2}:\d{2}$/.test(s.trim())).length);
    const stock = db.prepare(`SELECT COUNT(*) n FROM ideas WHERE status = 'new' AND (expires_at IS NULL OR expires_at > ?)`).get(new Date().toISOString()).n;
    const every = Math.max(3, 7 / perDay) * 864e5;
    if (get('auto_research') === '1' && (age('last_research_at') > every || (stock < 3 && age('last_research_at') > 2 * 864e5))) {
      running = 'research'; await research();
    } else if (get('auto_research') === '1' && age('last_news_at') > 20 * 3600e3 && vnHour() >= 5 && vnHour() < 22) {
      // Mỗi ngày quét tin giải đấu một lần (sáng sớm, trước khung 8:30) để tin mới lên page sớm nhất
      running = 'news'; await research({ only: writer.URGENT_TOPICS });
    } else if (get('autopilot') === '1' && age('last_analysis_at') > 7 * 864e5) {
      running = 'analysis'; await analyze();
    }
  } catch (e) {
    // Lỗi thì đợi 6 giờ rồi thử lại
    const k = running === 'research' ? 'last_research_at' : running === 'news' ? 'last_news_at' : 'last_analysis_at';
    // (mốc lùi sao cho đúng 6 giờ nữa vượt ngưỡng: nghiên cứu ≥ 3 ngày, quét tin 20 giờ, phân tích 7 ngày)
    set(k, new Date(Date.now() - (running === 'news' ? 20 * 3600e3 : running === 'research' ? 3 * 864e5 : 7 * 864e5) + 6 * 3600e3).toISOString());
    log('warn', (running === 'research' ? 'Nghiên cứu' : running === 'news' ? 'Quét tin' : 'Phân tích') + ' lỗi: ' + e.message + ' (thử lại sau 6 giờ)');
  } finally { running = null; }
}
const busy = () => running;
// Quét tin giải đấu ngay (bàn tin gọi trước khung tin trưa). Lỗi thì 1 giờ sau mới thử lại.
async function newsScan() {
  if (running || writer.quotaUntil()) return;
  running = 'news';
  try { await research({ only: writer.URGENT_TOPICS }); }
  catch (e) { set('last_news_at', new Date(Date.now() - 3 * 3600e3).toISOString()); log('warn', 'Quét tin lỗi: ' + e.message + ' (thử lại sau 1 giờ)'); }
  finally { running = null; }
}
async function runNow(kind) {
  if (running) throw Object.assign(new Error('Đang chạy ' + (running === 'research' ? 'nghiên cứu' : 'phân tích') + ', đợi xong đã'), { status: 409 });
  running = kind;
  try { return kind === 'research' ? await research() : await analyze(); } finally { running = null; }
}

module.exports = { research, newsScan, ask, analyze, audit, autoTick, runNow, busy, lastReport, EDITABLE };
