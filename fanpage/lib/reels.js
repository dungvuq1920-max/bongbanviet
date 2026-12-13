// Mỗi ngày 1 reel thông tin (không quảng cáo): Claude chọn đề tài theo thứ trong tuần, kiểm chứng trên web,
// viết kịch bản cảnh → tìm ảnh (ảnh sản phẩm thật từ web; ảnh VĐV có giấy phép tự do trên Wikimedia Commons,
// tin/hồ sơ chỉ dùng ảnh mới, tin lịch sử dùng ảnh đúng thời điểm) → dựng bằng HyperFrames (reels/kit) →
// ghép nhạc CC0 → tạo bài reel đã duyệt; bộ lập lịch hẹn giờ sẵn trên Facebook. Agent kiểm duyệt soát lại.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { db, get, set, log, MEDIA_DIR, DATA_DIR } = require('./db');
const writer = require('./writer');
const catalog = require('./catalog');
const tg = () => require('./telegram');

const KIT = path.join(__dirname, '..', 'reels', 'kit');
const WORK = path.join(DATA_DIR, 'reels');
const CLAUDE_DIR = path.join(os.tmpdir(), 'bbv-fanpage-writer', 'reels');
const HF = path.join(os.homedir(), '.claude', 'skills', 'hyperframes', 'scripts', 'plugin-cli.mjs');
const UA = 'BBV-Fanpage-Reels/1.0';
fs.mkdirSync(WORK, { recursive: true });

const MUSIC = { calm: 'lofi.mp3', energetic: 'electro.mp3', upbeat: 'upbeat.mp3' };
// Bản sao nhạc trong data/ (không theo nhánh git): đổi nhánh làm mất reels/kit/music thì vẫn dựng được
const MUSIC_CACHE = path.join(DATA_DIR, 'music-cache');
function musicFile(mood) {
  const name = MUSIC[mood] || MUSIC.calm, kit = path.join(KIT, 'music', name), bak = path.join(MUSIC_CACHE, name);
  if (fs.existsSync(kit)) {
    try { fs.mkdirSync(MUSIC_CACHE, { recursive: true }); if (!fs.existsSync(bak)) fs.copyFileSync(kit, bak); } catch {}
    return kit;
  }
  if (fs.existsSync(bak)) {
    try { fs.mkdirSync(path.dirname(kit), { recursive: true }); fs.copyFileSync(bak, kit); } catch {}
    log('info', `Reel: thiếu nhạc ${name} trong bộ dựng, dùng bản sao lưu`);
    return bak;
  }
  // thử lấy lại từ git (HEAD rồi nhánh demo-pro-2027)
  for (const ref of ['HEAD', 'demo-pro-2027']) {
    try { require('child_process').execFileSync('git', ['checkout', ref, '--', 'fanpage/reels/kit/music'], { cwd: path.join(__dirname, '..', '..'), stdio: 'ignore' }); } catch {}
    if (fs.existsSync(kit)) { log('info', `Reel: thiếu nhạc, đã lấy lại từ git (${ref})`); return musicFile(mood); }
  }
  throw new Error(`Thiếu file nhạc ${name} (reels/kit/music) và không có bản sao lưu`);
}
for (const m of Object.keys(MUSIC)) { try { musicFile(m); } catch {} }
// 0 = Chủ nhật
const THEMES = {
  1: { id: 'review-mat', pillar: 'review', brief: 'Review / so sánh MẶT VỢT (ưu tiên Butterfly, Tibhar; rồi DHS, Yinhe): chỉ số, cảm giác, hợp với ai' },
  2: { id: 'vdv', pillar: 'kien-thuc', brief: 'VĐV tên tuổi: hồ sơ, lối đánh, thành tích mới nhất; "vũ khí" chỉ nói khi có nguồn chính thức (hãng công bố) — không đoán' },
  3: { id: 'loi-danh', pillar: 'kien-thuc', brief: 'Lối đánh / kỹ thuật: một kỹ thuật hoặc chiến thuật, các bước, lỗi hay gặp (dựa trên bài kiến thức của web nếu có)' },
  4: { id: 'review-cot', pillar: 'review', brief: 'Review / so sánh CỐT VỢT (ưu tiên Butterfly, Tibhar): cấu tạo lớp, độ nảy, cảm giác, hợp với ai' },
  5: { id: 'ban-tin', pillar: 'tin-tuc', brief: 'Bản tin giải đấu trong tuần (WTT, ITTF, giải lớn, bảng xếp hạng): kết quả đã có, đã kiểm chứng' },
  6: { id: 'tre-vn', pillar: 'tin-tuc', brief: 'Tài năng trẻ hoặc bóng bàn Việt Nam: thành tích mới, VĐV trẻ đáng chú ý' },
  0: { id: 'hieu-lam', pillar: 'kien-thuc', brief: 'Hiểu lầm thường gặp / đố vui / so sánh dễ hiểu cho người chơi phong trào (dụng cụ, luật, bảo quản)' },
};

try { db.exec(`ALTER TABLE posts ADD COLUMN reel_theme TEXT`); } catch { /* có rồi */ }

const vnNow = () => new Date(Date.now() + 7 * 3600e3);
const whenVN = iso => new Date(new Date(iso).getTime() + 7 * 3600e3).toISOString().slice(5, 16).replace('T', ' ');

// Khung reel sắp tới (giờ máy = giờ VN)
function reelSlots(days) {
  const out = [], now = new Date();
  for (let d = 0; d <= days; d++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
    const wk = day.getDay();
    const t = (wk === 0 || wk === 6 ? get('reel_time_weekend') : get('reel_time')) || '07:15';
    const [h, m] = t.split(':').map(Number);
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
    if (at.getTime() > Date.now() + 60 * 60e3) out.push(at);
  }
  return out;
}
function reelAt(at) {
  const s = new Date(at.getTime() - 3 * 3600e3).toISOString(), e = new Date(at.getTime() + 3 * 3600e3).toISOString();
  return db.prepare(`SELECT id FROM posts WHERE slot_kind='reel' AND status NOT IN ('rejected','failed') AND scheduled_at BETWEEN ? AND ?`).get(s, e);
}

// ---------- dữ liệu cho Claude ----------
function productPool(theme) {
  const cat = theme.id === 'review-mat' ? 'mat-vot' : theme.id === 'review-cot' ? 'cot-vot' : null;
  const rows = db.prepare(`SELECT slug, name, brand, category FROM catalog WHERE kind='product' AND in_stock=1 ${cat ? 'AND category=?' : `AND category IN ('cot-vot','mat-vot')`} ORDER BY CASE brand WHEN 'butterfly' THEN 0 WHEN 'tibhar' THEN 1 ELSE 2 END, name LIMIT 80`).all(...(cat ? [cat] : []));
  return rows.map(r => `- ${r.slug} | ${catalog.BRAND_LABEL[r.brand] || r.brand} ${r.name} (${catalog.CAT_LABEL[r.category] || r.category})`).join('\n');
}
function recentReels() {
  return db.prepare(`SELECT title, scheduled_at FROM posts WHERE format='reel' AND scheduled_at > datetime('now','-40 day') ORDER BY scheduled_at DESC LIMIT 40`).all()
    .map(r => `- ${whenVN(r.scheduled_at)} ${r.title}`).join('\n') || '(chưa có)';
}

const SCENE_DOC = `Các loại cảnh (dọc 1080×1920, chữ ngắn — mỗi dòng nội dung tối đa ~45 ký tự, tiêu đề tối đa ~28 ký tự/dòng, dùng "\\n" để xuống dòng):
- hook: {type, dur, kicker, title, imgs:[ref,ref]} — cảnh mở đầu, câu hỏi/khẳng định gây tò mò; imgs tối đa 2 ảnh sản phẩm (có thể bỏ)
- versus: {type, dur, kicker, left:{img:ref,name}, right:{img:ref,name}, line, sub}
- duo: {type, dur, kicker, rows:[{name,text}] (2–3 hàng), note?}
- meters: {type, dur, kicker, names:[A,B], rows:[[nhãn, sốA, sốB]] (2–4 hàng), max} — chỉ dùng số đúng từ thông số
- portrait: {type, dur, img?:"photo:<khoá>", kicker, title, sub} — ảnh VĐV toàn màn hình
- facts: {type, dur, kicker, img?:ref, contain?:true (ảnh sản phẩm), rows:[[nhãn, giá trị]] (3–4 hàng, giá trị ≤ 26 ký tự)}
- score: {type, dur, kicker, a, aFlag, b, bFlag, sa, sb, note} — aFlag/bFlag: tên quốc gia/vùng bằng tiếng Việt (vd "Nhật Bản"), không viết mã; tên đôi viết họ (vd "Calderano/Takahashi")
- big: {type, dur, kicker, num, line, sub}
- outro: {type:"outro", dur:3.4, question} — luôn là cảnh cuối, câu hỏi mời bình luận
ref ảnh: "product:<slug>" (ảnh 1) hoặc "product:<slug>#2" (ảnh thứ 2…), "photo:<khoá trong photos>".
dur mỗi cảnh 3–6.5 giây, tổng 18–32 giây, 5–7 cảnh.`;

const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['title', 'caption', 'sources', 'music', 'photos', 'scenes'],
  properties: {
    title: { type: 'string' },
    caption: { type: 'string' },
    sources: { type: 'array', items: { type: 'string' } },
    music: { type: 'string', enum: ['calm', 'energetic', 'upbeat'] },
    photos: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['key', 'query', 'need'],
      properties: { key: { type: 'string' }, query: { type: 'string' }, need: { type: 'string', enum: ['recent', 'historical'] }, year: { type: 'integer' }, describe: { type: 'string' } } } },
    scenes: { type: 'array', items: { type: 'object' } },
  },
};

const SYSTEM = `Bạn là biên tập viên video ngắn của page Facebook "Bóng Bàn Việt" (cửa hàng dụng cụ bóng bàn ở Hà Nội).
Mục tiêu page: tạo uy tín bằng thông tin hữu ích, KHÔNG quảng cáo bán hàng (không giá, không "mua ngay", không kêu gọi inbox).
Giọng: chuyên nghiệp, gần gũi, xưng "chúng tôi", tiếng Việt có dấu chuẩn, câu viết hoa chữ đầu.
Mọi dữ kiện (thông số, tỉ số, thứ hạng, năm, thành tích) phải đúng: thông số sản phẩm lấy từ dữ liệu web được cung cấp; dữ kiện VĐV/giải phải tìm và đối chiếu bằng WebSearch/WebFetch với nguồn chính thức (worldtabletennis.com, ittf.com, trang hãng, báo lớn). Không chắc thì bỏ, không đoán.
Không nhắc tới cây vợt/mặt vợt VĐV đang dùng nếu không có nguồn chính thức gần đây.
Không lời hứa tuyệt đối ("tốt nhất", "số 1" khi không phải thứ hạng thật, "rẻ nhất").`;

async function writeScript(theme, at, feedback) {
  fs.mkdirSync(CLAUDE_DIR, { recursive: true });
  const prompt = `Viết kịch bản 1 reel đăng lúc ${whenVN(at.toISOString())} (giờ VN).
Chủ đề hôm nay: ${theme.brief}.
Nếu đang có giải lớn diễn ra/vừa kết thúc trong 48 giờ thì được đổi sang bản tin giải đó.

Reel đã làm 40 ngày qua (KHÔNG lặp đề tài/sản phẩm/VĐV):
${recentReels()}

Sản phẩm còn hàng có thể dùng (slug | tên). Muốn dùng thông số sản phẩm nào thì đọc file thông số tương ứng trong thư mục hiện tại (products/<slug>.txt) — CHỈ dùng số trong file:
${productPool(theme)}

${SCENE_DOC}

Ảnh VĐV: khai báo trong photos [{key, query: tên VĐV bằng chữ Latin (vd "Tomokazu Harimoto"), need: "recent" cho tin/hồ sơ hiện tại hoặc "historical" cho sự kiện lịch sử (kèm year), describe: cần ảnh gì}]. Hệ thống tự tìm ảnh có giấy phép tự do; không có ảnh phù hợp thì cảnh vẫn chạy không ảnh — vì vậy chữ trong cảnh portrait phải tự đủ nghĩa.
caption: 3–6 dòng tóm nội dung + 1 câu hỏi mời bình luận + dòng "Nguồn: ..." (nếu có dữ kiện ngoài web) + 4–6 hashtag (#bongbanviet #bongban ...). Không ghi giá.
title: tiêu đề nội bộ ngắn.
music: calm (review/kiến thức), energetic (VĐV), upbeat (bản tin).
${feedback ? '\nLần trước bị trả lại vì:\n' + feedback + '\nHãy sửa cho đạt.' : ''}`;
  // thông số sản phẩm cho Claude đọc khi cần
  const pdir = path.join(CLAUDE_DIR, 'products'); fs.mkdirSync(pdir, { recursive: true });
  for (const r of db.prepare(`SELECT slug FROM catalog WHERE kind='product' AND in_stock=1 AND category IN ('cot-vot','mat-vot')`).all()) {
    const f = path.join(pdir, r.slug + '.txt');
    if (!fs.existsSync(f)) try { fs.writeFileSync(f, catalog.factSheet('product', r.slug) || ''); } catch { /* bỏ qua */ }
  }
  const r = await writer.runClaudeCode({ prompt: prompt + '\n\nChỉ trả về đúng một đối tượng JSON theo schema.', system: SYSTEM, schema: SCHEMA,
    model: get('claude_model'), tools: ['Read', 'WebSearch', 'WebFetch'], timeout: 1500000, cwd: CLAUDE_DIR });
  const s = r.data || writer.parseJsonLoose(r.text);
  if (!s || !Array.isArray(s.scenes)) throw new Error('Claude không trả kịch bản hợp lệ');
  return s;
}

// Cờ emoji / mã nước → tên tiếng Việt (font video không có emoji)
const COUNTRY = { JP: 'Nhật Bản', CN: 'Trung Quốc', KR: 'Hàn Quốc', TW: 'Đài Bắc Trung Hoa', TPE: 'Đài Bắc Trung Hoa', HK: 'Hồng Kông', BR: 'Brazil', DE: 'Đức', FR: 'Pháp',
  SE: 'Thụy Điển', SG: 'Singapore', IN: 'Ấn Độ', VN: 'Việt Nam', US: 'Mỹ', GB: 'Anh', SI: 'Slovenia', PT: 'Bồ Đào Nha', EG: 'Ai Cập', NG: 'Nigeria', RO: 'Romania', AT: 'Áo', DK: 'Đan Mạch',
  JPN: 'Nhật Bản', CHN: 'Trung Quốc', KOR: 'Hàn Quốc', BRA: 'Brazil', GER: 'Đức', FRA: 'Pháp', SWE: 'Thụy Điển', VIE: 'Việt Nam', IND: 'Ấn Độ', SGP: 'Singapore', HKG: 'Hồng Kông' };
function normalizeFlags(S) {
  const name = v => {
    let t = String(v || '').trim();
    const ri = [...t].filter(c => c.codePointAt(0) >= 0x1F1E6 && c.codePointAt(0) <= 0x1F1FF);
    if (ri.length === 2) t = ri.map(c => String.fromCharCode(c.codePointAt(0) - 0x1F1E6 + 65)).join('');
    return COUNTRY[t.toUpperCase()] || t;
  };
  for (const sc of S.scenes) for (const k of ['aFlag', 'bFlag']) if (sc[k]) sc[k] = name(sc[k]);
  return S;
}

function validate(s) {
  normalizeFlags(s);
  const errs = [];
  const total = s.scenes.reduce((a, x) => a + (Number(x.dur) || 0), 0);
  if (s.scenes.length < 4 || s.scenes.length > 8) errs.push(`số cảnh ${s.scenes.length} (cần 5–7)`);
  if (total < 15 || total > 36) errs.push(`tổng thời lượng ${total.toFixed(1)}s (cần 18–32s)`);
  if (s.scenes[s.scenes.length - 1].type !== 'outro') errs.push('cảnh cuối phải là outro');
  const ok = ['hook', 'versus', 'duo', 'meters', 'portrait', 'facts', 'score', 'big', 'outro'];
  s.scenes.forEach((x, i) => { if (!ok.includes(x.type)) errs.push(`cảnh ${i + 1}: loại "${x.type}" không có`); if (!(x.dur >= 2.5 && x.dur <= 7)) errs.push(`cảnh ${i + 1}: dur ${x.dur}`); });
  if (/\d{3}\.\d{3}\s*₫|\bgiá\b.*₫/i.test(JSON.stringify(s.scenes) + s.caption)) errs.push('có giá tiền (reel không quảng cáo)');
  return errs;
}

// ---------- ảnh ----------
async function fetchTo(url, file) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}
const sharp = () => require('sharp');

async function productImage(ref, dir) {
  const [slug, n] = ref.slice(8).split('#');
  const it = catalog.item('product', slug);
  if (!it) throw new Error('Không có sản phẩm ' + slug);
  const imgs = (it.data.images || []).filter(Boolean);
  const src = imgs[(Number(n) || 1) - 1] || imgs[0] || it.image;
  if (!src) throw new Error('Sản phẩm không có ảnh ' + slug);
  const name = `p-${slug}-${Number(n) || 1}.png`;
  const tmp = path.join(dir, name + '.src');
  await fetchTo(catalog.absUrl(src), tmp);
  await sharp()(fs.readFileSync(tmp)).png().toFile(path.join(dir, name));
  fs.unlinkSync(tmp);
  return name;
}

const FREE = /^(cc0|public domain|pd|cc by(-sa)? [1-4]\.0|cc by(-sa)?)/i;
async function commonsSearch(query) {
  const u = new URL('https://commons.wikimedia.org/w/api.php');
  Object.entries({ action: 'query', format: 'json', generator: 'search', gsrnamespace: '6', gsrsearch: query + ' table tennis', gsrlimit: '40',
    prop: 'imageinfo', iiprop: 'url|size|extmetadata', iiurlwidth: '1600' }).forEach(([k, v]) => u.searchParams.set(k, v));
  const j = await (await fetch(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) })).json();
  return Object.values(j.query?.pages || {}).map(p => {
    const i = p.imageinfo?.[0] || {}, m = i.extmetadata || {};
    const txt = v => String(v?.value || '').replace(/<[^>]+>/g, '').trim();
    const date = txt(m.DateTimeOriginal).match(/\d{4}(-\d{2}-\d{2})?/)?.[0] || '';
    return { title: p.title, url: i.thumburl || i.url, w: i.width, h: i.height, license: txt(m.LicenseShortName), artist: txt(m.Artist).slice(0, 60),
      desc: txt(m.ImageDescription).slice(0, 300), year: Number(date.slice(0, 4)) || 0, date };
  }).filter(x => x.url && FREE.test(x.license) && /\.(jpe?g|png)$/i.test(x.title) && x.w >= 900);
}

// Tìm ảnh VĐV: lọc theo năm, cho Claude xem tối đa 4 ảnh để chọn + cắt khung; không có ảnh đạt → null
async function athletePhoto(ph, dir) {
  const maxAge = Number(get('reel_photo_max_age')) || 3;
  const yearNow = vnNow().getUTCFullYear();
  let list = await commonsSearch(ph.query);
  const last = ph.query.split(/\s+/).pop().toLowerCase();
  list = list.filter(x => (x.title + ' ' + x.desc).toLowerCase().includes(last));
  if (ph.need === 'recent') list = list.filter(x => x.year && yearNow - x.year <= maxAge).sort((a, b) => b.date.localeCompare(a.date));
  else list = list.filter(x => x.year).sort((a, b) => Math.abs(a.year - (ph.year || a.year)) - Math.abs(b.year - (ph.year || b.year)));
  list = list.slice(0, 4);
  if (!list.length) { log('info', `Reel: không có ảnh tự do ${ph.need === 'recent' ? `trong ${maxAge} năm gần đây ` : ''}cho "${ph.query}" → cảnh chạy không ảnh`); return null; }
  const cdir = path.join(CLAUDE_DIR, 'cand'); fs.rmSync(cdir, { recursive: true, force: true }); fs.mkdirSync(cdir, { recursive: true });
  for (let i = 0; i < list.length; i++) {
    await fetchTo(list[i].url, path.join(cdir, `c${i}.jpg`));
    const m = await sharp()(path.join(cdir, `c${i}.jpg`)).metadata(); list[i].pw = m.width; list[i].ph = m.height;
  }
  const r = await writer.runClaudeCode({
    system: 'Bạn chọn ảnh minh hoạ cho video. Chỉ trả JSON.',
    prompt: `Cần ảnh của VĐV bóng bàn "${ph.query}" (${ph.describe || ''}). Mở lần lượt các file cand/c0.jpg … cand/c${list.length - 1}.jpg bằng Read.
Mô tả từ Wikimedia: ${list.map((x, i) => `c${i}: ${x.date} — ${x.desc}`).join(' | ')}
Chọn ảnh mà VĐV này hiện rõ (nhận ra được, ưu tiên đang thi đấu, cận cảnh), rồi cho khung cắt dọc tỉ lệ gần 3:4 quanh người đó (toạ độ phần trăm 0–1 của ảnh: x, y, w, h). Nếu không ảnh nào thấy rõ đúng người → choice = -1.`,
    schema: { type: 'object', additionalProperties: false, required: ['choice', 'x', 'y', 'w', 'h', 'why'], properties: { choice: { type: 'integer' }, x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' }, why: { type: 'string' } } },
    model: get('claude_model'), tools: ['Read'], timeout: 600000, cwd: CLAUDE_DIR,
  });
  const d = r.data || writer.parseJsonLoose(r.text) || {};
  if (!(d.choice >= 0 && d.choice < list.length)) { log('info', `Reel: Claude không thấy ảnh đúng "${ph.query}" (${d.why || ''})`); return null; }
  const c = list[d.choice];
  const W = c.pw, H = c.ph;
  const box = { left: Math.max(0, Math.round(d.x * W)), top: Math.max(0, Math.round(d.y * H)) };
  box.width = Math.min(W - box.left, Math.max(400, Math.round(d.w * W)));
  box.height = Math.min(H - box.top, Math.max(400, Math.round(d.h * H)));
  const name = `ph-${ph.key.replace(/[^\w-]/g, '')}.jpg`;
  await sharp()(path.join(cdir, `c${d.choice}.jpg`)).extract(box).jpeg({ quality: 90 }).toFile(path.join(dir, name));
  return { file: name, credit: `${c.year} · ${c.artist || 'Wikimedia Commons'}, ${c.license}`, captionCredit: `${c.artist || 'tác giả'} (${c.license}), Wikimedia Commons, ${c.year}` };
}

async function resolveImages(S, dir) {
  const photos = {}, credits = [];
  for (const ph of S.photos || []) {
    try { photos[ph.key] = await athletePhoto(ph, dir); } catch (e) { log('warn', `Reel: lỗi tìm ảnh ${ph.query} (${e.message})`); photos[ph.key] = null; }
    if (photos[ph.key]) credits.push(photos[ph.key].captionCredit);
  }
  const prod = {};
  const res = async ref => {
    if (!ref) return null;
    if (ref.startsWith('product:')) { if (!(ref in prod)) prod[ref] = await productImage(ref, dir).catch(e => { log('warn', 'Reel: ' + e.message); return null; }); return prod[ref]; }
    if (ref.startsWith('photo:')) return photos[ref.slice(6)]?.file || null;
    return null;
  };
  for (const sc of S.scenes) {
    if (sc.img) {
      const ref = sc.img; sc.img = await res(ref);
      if (ref.startsWith('photo:') && photos[ref.slice(6)]) sc.credit = 'Ảnh: ' + photos[ref.slice(6)].credit;
      if (ref.startsWith('product:')) sc.contain = true;
    }
    if (Array.isArray(sc.imgs)) sc.imgs = (await Promise.all(sc.imgs.map(res))).filter(Boolean);
    for (const side of ['left', 'right']) if (sc[side]) sc[side].img = await res(sc[side].img);
    if (sc.type === 'versus' && (!sc.left?.img || !sc.right?.img)) { sc.type = 'duo'; sc.rows = [sc.left, sc.right].filter(Boolean).map(x => ({ name: x.name, text: sc.line || '' })).slice(0, 2); }
  }
  if (credits.length) S.caption = S.caption.trim() + '\n\nẢnh: ' + credits.join('; ') + '.';
  return S;
}

// ---------- dựng ----------
function run(args, cwd, timeout = 900000) {
  return new Promise((resolve, reject) => execFile(process.execPath, [HF, ...args], { cwd, timeout, maxBuffer: 64 << 20, windowsHide: true },
    (e, out, err) => e ? reject(new Error((err || out || e.message).toString().slice(-600))) : resolve(String(out))));
}
function ff(args) {
  return new Promise((resolve, reject) => execFile('ffmpeg', ['-v', 'error', '-y', ...args], { timeout: 300000, windowsHide: true }, (e, o, err) => e ? reject(new Error(String(err || e.message).slice(-400))) : resolve()));
}
async function layoutIssues(dir) {
  await run(['check', '--json', '--safe-zone', 'reels'], dir).catch(() => {});
  const cdir = path.join(dir, '.hyperframes', 'artifacts', 'checks');
  const f = fs.existsSync(cdir) && fs.readdirSync(cdir).filter(x => x.endsWith('.json')).map(x => path.join(cdir, x)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  if (!f) return [];
  const j = JSON.parse(fs.readFileSync(f, 'utf8')), out = [];
  for (const v of Object.values(j)) if (v && Array.isArray(v.findings)) for (const x of v.findings)
    if (x.severity === 'error' || ['outside_safe_zone', 'text_overflow', 'text_clipped', 'text_below_floor'].includes(x.code)) out.push(`${x.code}: ${String(x.message).slice(0, 160)}`);
  return out;
}

async function renderMix(S, dir, key) {
  const raw = path.join(dir, 'raw.mp4');
  // trình duyệt dựng đôi khi lỗi thoáng qua → thử lại 1 lần
  try { await run(['render', '--quality', 'delivery', '--quiet', '-o', raw], dir, 1200000); }
  catch (e) { log('info', 'Reel: dựng video lỗi, thử lại (' + String(e.message).slice(0, 120) + ')'); await new Promise(r => setTimeout(r, 5000)); await run(['render', '--quality', 'delivery', '--quiet', '-o', raw], dir, 1200000); }
  // nhạc CC0, chuẩn âm lượng -16 LUFS, vào/ra nhẹ
  const dur = S.scenes.reduce((a, x) => a + Number(x.dur), 0);
  const file = key + '.mp4';
  await ff(['-i', raw, '-i', musicFile(S.music), '-filter_complex',
    `[1:a]silenceremove=start_periods=1:start_threshold=-50dB,atrim=0:${dur},asetpts=N/SR/TB,loudnorm=I=-16:TP=-1.5:LRA=11,afade=t=in:d=0.3,afade=t=out:st=${Math.max(0, dur - 1.6).toFixed(2)}:d=1.6,aresample=48000[a]`,
    '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', path.join(MEDIA_DIR, file)]);
  return file;
}

// Dựng lại video của một bài reel từ kịch bản đã lưu (sau khi sửa bộ dựng) → media mới, lịch trên Facebook tự cập nhật
function scriptOf(p) {
  const m0 = JSON.parse(p.media || '[]')[0];
  const m = m0 && m0.type === 'media' ? db.prepare('SELECT * FROM media WHERE id=?').get(m0.id) : null;
  if (!m) return null;
  const key = m.file.replace(/(-v[a-z0-9]+)?\.mp4$/, '');
  const dir = path.join(WORK, key), f = path.join(dir, 'script.json');
  if (!fs.existsSync(f)) return null;
  return { key, dir, m, S: normalizeFlags(JSON.parse(fs.readFileSync(f, 'utf8'))) };
}
const isReel = p => !!p && (p.slot_kind === 'reel' || p.writer === 'claude-reel');

async function rerender(postId, S2) {
  const p = db.prepare('SELECT * FROM posts WHERE id=?').get(postId);
  const sc = scriptOf(p);
  if (!sc) throw new Error('Không có kịch bản gốc của reel này');
  const { key, dir, m } = sc;
  const S = S2 || sc.S;
  if (S2) fs.writeFileSync(path.join(dir, 'script.json'), JSON.stringify(S2, null, 2));
  delete require.cache[require.resolve(path.join(KIT, 'build.js'))];
  require(path.join(KIT, 'build.js')).build(S, dir, { imgDirs: [path.join(dir, 'src')] });
  const lay = await layoutIssues(dir);
  if (lay.length) throw new Error('Bố cục còn lỗi: ' + lay.slice(0, 3).join(' | '));
  const v = key + '-v' + Date.now().toString(36);
  const file = await renderMix(S, dir, v);
  const mid = db.prepare(`INSERT INTO media (file, original_name, kind, mime, size, width, height, source, topic, note, used_count, created_at)
    VALUES (?,?,'video','video/mp4',?,1080,1920,'design',?,?,1,datetime('now'))`).run(file, file, fs.statSync(path.join(MEDIA_DIR, file)).size, p.pillar, m.note).lastInsertRowid;
  db.prepare(`UPDATE posts SET media=?, updated_at=datetime('now') WHERE id=?`).run(JSON.stringify([{ type: 'media', id: Number(mid) }]), postId);
  log('info', `Reel #${postId}: đã dựng lại video`);
  return file;
}

// Chữ trong từng cảnh (để kiểm duyệt đối chiếu) + mốc giữa mỗi cảnh (để trích khung hình)
function sceneInfo(p) {
  const sc = scriptOf(p);
  if (!sc) return null;
  let t = 0;
  return sc.S.scenes.map((x, i) => {
    const mid = t + Number(x.dur) / 2; t += Number(x.dur);
    const { type, dur, img, imgs, ...rest } = x;
    return { i: i + 1, mid, text: `cảnh ${i + 1} (${type}, giây ${(mid - Number(dur) / 2).toFixed(1)}–${t.toFixed(1)}): ${JSON.stringify(rest)}` };
  });
}

// Kiểm duyệt thấy lỗi trong video → Claude sửa kịch bản (giữ bố cục), kiểm tra, dựng lại video
const FIX_SCHEMA = { type: 'object', additionalProperties: false, required: ['scenes', 'summary'],
  properties: { scenes: { type: 'array', items: { type: 'object' } }, summary: { type: 'string' } } };
async function fixScript(postId, issues) {
  const p = db.prepare('SELECT * FROM posts WHERE id=?').get(postId);
  const sc = scriptOf(p);
  if (!sc) throw new Error('Không có kịch bản gốc của reel này');
  let feedback = '';
  for (let round = 1; round <= 2; round++) {
    const prompt = `Reel #${postId} sắp/đã đăng có lỗi do biên tập viên kiểm duyệt chỉ ra:
${issues}
${feedback ? '\nBản sửa trước chưa đạt: ' + feedback : ''}

Các cảnh hiện tại (JSON):
${JSON.stringify(sc.S.scenes, null, 1)}

${SCENE_DOC}

Sửa ĐÚNG các lỗi trên, giữ nguyên số cảnh và thứ tự nếu được, giữ nguyên các trường img/imgs/credit/contain (đường dẫn ảnh đã xử lý).
Nếu lỗi là ảnh không đúng người/chủ đề: xoá trường img (và credit) của cảnh đó để cảnh chạy không ảnh.
Dữ kiện cần sửa phải đối chiếu lại bằng WebSearch/WebFetch với nguồn chính thức; không chắc thì bỏ chi tiết đó.
Trả về {scenes: toàn bộ mảng cảnh đã sửa, summary: đã sửa gì}.`;
    const r = await writer.runClaudeCode({ prompt: prompt + '\n\nChỉ trả về đúng một đối tượng JSON theo schema.', system: SYSTEM, schema: FIX_SCHEMA,
      model: get('claude_model'), tools: ['WebSearch', 'WebFetch'], timeout: 900000, cwd: CLAUDE_DIR });
    const d = r.data || writer.parseJsonLoose(r.text);
    if (!d || !Array.isArray(d.scenes)) { feedback = 'không trả mảng cảnh'; continue; }
    const S = { ...sc.S, scenes: d.scenes };
    const errs = validate(S);
    if (errs.length) { feedback = errs.join('; '); continue; }
    try { await rerender(postId, S); }
    catch (e) { feedback = e.message.slice(0, 300); continue; }
    log('info', `Reel #${postId}: đã sửa kịch bản và dựng lại (${String(d.summary).slice(0, 200)})`);
    return d.summary;
  }
  throw new Error('Không sửa được kịch bản reel: ' + feedback);
}

// Bỏ reel hỏng, để bộ dựng làm reel mới cho đúng khung giờ
function remake(postId, why) {
  const p = db.prepare('SELECT * FROM posts WHERE id=?').get(postId);
  db.prepare(`UPDATE posts SET status='rejected', error=?, updated_at=datetime('now') WHERE id=?`).run(String(why).slice(0, 400), postId);
  set('reel_fail_' + new Date(p.scheduled_at).toISOString().slice(0, 13), '0');
  set('reel_last_try', '0');
  const soon = new Date(p.scheduled_at).getTime() - Date.now() > 90 * 60e3;
  log('info', `Reel #${postId} bị bỏ (${String(why).slice(0, 150)})${soon ? ' → dựng reel mới cho khung giờ này' : ''}`);
  return soon;
}

async function produce(at, theme) {
  const key = 'reel-' + at.toISOString().slice(0, 10) + '-' + Date.now().toString(36);
  const dir = path.join(WORK, key), imgDir = path.join(dir, 'src');
  fs.mkdirSync(imgDir, { recursive: true });
  let S, feedback = '';
  for (let round = 1; round <= 2; round++) {
    S = await writeScript(theme, at, feedback);
    const errs = validate(S);
    if (errs.length) { feedback = errs.join('; '); log('info', `Reel: kịch bản chưa đạt (${feedback})`); continue; }
    await resolveImages(S, imgDir);
    delete require.cache[require.resolve(path.join(KIT, 'build.js'))];
    require(path.join(KIT, 'build.js')).build(S, dir, { imgDirs: [imgDir] });
    const lay = await layoutIssues(dir);
    if (!lay.length) { feedback = ''; break; }
    feedback = 'Chữ tràn/khuất trong video, hãy rút ngắn chữ: ' + lay.slice(0, 6).join(' | ');
    log('info', 'Reel: ' + feedback.slice(0, 300));
  }
  if (feedback) throw new Error('Kịch bản không đạt sau 2 lần: ' + feedback.slice(0, 300));
  const file = await renderMix(S, dir, key);
  fs.writeFileSync(path.join(dir, 'script.json'), JSON.stringify(S, null, 2));
  return { S, file, dir };
}

async function makeReel(at, theme) {
  const t0 = Date.now();
  const { S, file } = await produce(at, theme);
  const size = fs.statSync(path.join(MEDIA_DIR, file)).size;
  const mid = db.prepare(`INSERT INTO media (file, original_name, kind, mime, size, width, height, source, topic, note, used_count, created_at)
    VALUES (?,?,?,?,?,1080,1920,'design',?,?,1,datetime('now'))`).run(file, file, 'video', 'video/mp4', size, theme.pillar, 'Reel HyperFrames: ' + S.title).lastInsertRowid;
  const pid = db.prepare(`INSERT INTO posts (pillar, format, status, title, message, media, scheduled_at, writer, slot_kind, reel_theme, news_checked_at, created_at, updated_at)
    VALUES (?, 'reel', 'approved', ?, ?, ?, ?, 'claude-reel', 'reel', ?, datetime('now'), datetime('now'), datetime('now'))`)
    .run(theme.pillar, S.title, S.caption.trim(), JSON.stringify([{ type: 'media', id: Number(mid) }]), at.toISOString(), theme.id).lastInsertRowid;
  log('info', `Đã dựng reel #${pid} "${S.title}" cho ${whenVN(at.toISOString())} (${Math.round((Date.now() - t0) / 60000)} phút)`);
  // Kiểm duyệt ngay: đối chiếu nguồn + xem khung hình
  try { await require('./auditor').auditOne(Number(pid)); } catch (e) { log('warn', `Reel #${pid}: kiểm duyệt lỗi (${e.message})`); }
  return Number(pid);
}

let running = false;
function busy() { return running; }
async function tick({ force } = {}) {
  if (running || get('reel_enabled') !== '1' || !get('page_token')) return false;
  if (writer.engine() !== 'claude-code') return false;
  if (writer.quotaUntil()) return false; // hết credit: chờ, điều phối sẽ gọi lại khi có credit
  for (const at of reelSlots(Number(get('reel_days_ahead')) || 2)) {
    if (reelAt(at)) continue;
    const theme = THEMES[at.getDay()];
    // Bản tin / tin VN: chỉ làm khi còn ≤ 20 giờ, để tin không cũ
    if (theme.pillar === 'tin-tuc' && at.getTime() - Date.now() > 20 * 3600e3 && !force) continue;
    const fk = 'reel_fail_' + at.toISOString().slice(0, 13);
    const fails = Number(get(fk) || 0);
    if (fails >= 2) continue;
    const lastTry = Number(get('reel_last_try') || 0);
    if (!force && Date.now() - lastTry < 20 * 60e3) return false;
    set('reel_last_try', String(Date.now()));
    running = true;
    (async () => {
      try { await makeReel(at, theme); }
      catch (e) {
        if (writer.isQuota(e)) { log('info', `Reel ${whenVN(at.toISOString())}: hết credit Claude, chờ có credit rồi dựng`); set('reel_last_try', '0'); return; }
        set(fk, String(fails + 1));
        log('warn', `Reel ${whenVN(at.toISOString())}: lỗi (${e.message.slice(0, 300)})`);
        if (fails + 1 >= 2) tg().notify(`🎬 Không dựng được reel ${whenVN(at.toISOString())} sau 2 lần, khung giờ này sẽ trống: ${e.message.slice(0, 300)}\nBạn có thể bấm "Dựng reel" trong app để thử lại.`, true);
      } finally { running = false; }
    })();
    return true;
  }
  return false;
}

function status() {
  return { enabled: get('reel_enabled') === '1', running, slots: reelSlots(Number(get('reel_days_ahead')) || 2).map(at => ({ at: at.toISOString(), theme: THEMES[at.getDay()].id, post: reelAt(at)?.id || null })) };
}

module.exports = { isReel, scriptOf, sceneInfo, fixScript, remake, rerender, tick, busy, status, reelSlots, produce, makeReel, THEMES, resolveImages, athletePhoto, validate };
