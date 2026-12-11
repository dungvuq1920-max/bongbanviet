// Instagram tự động: lấy bài đã duyệt của page → Claude viết lại caption kiểu IG → chuyển ảnh sang 4:5 / reel 9:16
// → tự kiểm tra → đăng qua Instagram Graph API (tài khoản IG chuyên nghiệp đã liên kết với Page, dùng chung Page token)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const { db, get, set, log, CACHE_DIR } = require('./db');
const fb = require('./facebook');
const writer = require('./writer');
const tg = () => require('./telegram');
const sched = () => require('./scheduler');
const creative = () => require('./creative');

db.exec(`
CREATE TABLE IF NOT EXISTS ig_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER,               -- bài page gốc
  kind TEXT NOT NULL,            -- image | carousel | reel
  status TEXT NOT NULL DEFAULT 'draft', -- draft | approved | publishing | published | failed | rejected
  caption TEXT DEFAULT '',
  media TEXT DEFAULT '[]',       -- JSON [{type:'media',id}|{type:'web',url}]
  scheduled_at TEXT, published_at TEXT,
  ig_id TEXT, ig_url TEXT, story_id TEXT,
  error TEXT, writer TEXT, fix_tries INTEGER DEFAULT 0,
  metrics TEXT, metrics_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ig_posts_status ON ig_posts(status, scheduled_at);
`);

const ver = () => get('graph_version') || 'v24.0';
const G = p => `https://graph.facebook.com/${ver()}/${p}`;
const NEED = ['instagram_basic', 'instagram_content_publish'];
const NICE = ['instagram_manage_insights', 'instagram_manage_comments'];
const KIND = { image: 'ảnh', carousel: 'carousel', reel: 'reel' };

function token() { const t = get('page_token').trim(); if (!t) throw new Error('Chưa kết nối Facebook Page'); return t; }
function igId() { const id = get('ig_user_id').trim(); if (!id) throw new Error('Chưa liên kết Instagram — Cài đặt → Kết nối → Instagram'); return id; }

async function call(url, { method = 'GET', params = {}, form } = {}) {
  const u = new URL(url);
  let body;
  if (method === 'GET') { for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v); u.searchParams.set('access_token', token()); }
  else if (form) { form.append('access_token', token()); body = form; }
  else { body = new URLSearchParams(params); body.set('access_token', token()); }
  const r = await fetch(u, { method, body, signal: AbortSignal.timeout(120000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const e = j.error || {};
    const err = new Error((e.error_user_msg || e.message || 'HTTP ' + r.status) + (e.code ? ` (mã ${e.code}${e.error_subcode ? '/' + e.error_subcode : ''})` : ''));
    err.fb = e; err.status = 400;
    throw err;
  }
  return j;
}

// ---------- Kết nối ----------
async function check() {
  const pageId = get('page_id').trim();
  if (!pageId) throw Object.assign(new Error('Kết nối Facebook Page trước'), { status: 400 });
  const page = await call(G(pageId), { params: { fields: 'instagram_business_account{id,username,name,profile_picture_url,followers_count,media_count}' } });
  const acc = page.instagram_business_account;
  let scopes = null;
  if (get('app_id') && get('app_secret')) {
    try {
      const u = new URL(G('debug_token'));
      u.searchParams.set('input_token', token()); u.searchParams.set('access_token', get('app_id') + '|' + get('app_secret'));
      const d = (await (await fetch(u)).json()).data || {};
      scopes = d.scopes || [];
    } catch { /* bỏ qua */ }
  }
  const missing = scopes ? NEED.filter(s => !scopes.includes(s)) : [];
  const missing_nice = scopes ? NICE.filter(s => !scopes.includes(s)) : [];
  if (!acc) {
    set('ig_user_id', ''); set('ig_username', '');
    return { linked: false, missing, missing_nice,
      hint: missing.length ? 'Token chưa có quyền Instagram: ' + missing.join(', ') + '. Lấy token mới có tích các quyền này rồi kết nối lại page.'
        : 'Page chưa liên kết tài khoản Instagram chuyên nghiệp (Facebook → Cài đặt page → Tài khoản đã liên kết → Instagram).' };
  }
  set('ig_user_id', acc.id); set('ig_username', acc.username || ''); set('ig_picture', acc.profile_picture_url || '');
  let limit = null;
  try { const l = await call(G(`${acc.id}/content_publishing_limit`), { params: { fields: 'config,quota_usage' } }); limit = l.data && l.data[0]; } catch { /* bỏ qua */ }
  return { linked: true, id: acc.id, username: acc.username, name: acc.name, picture: acc.profile_picture_url, followers: acc.followers_count, media_count: acc.media_count,
    missing, missing_nice, limit };
}

// ---------- Ảnh/video ----------
// Ảnh IG: JPEG, tỉ lệ 4:5 (1080×1350). Ảnh không đúng tỉ lệ → đặt giữa nền sáng, không cắt mất sản phẩm
async function toPortrait(src) {
  const out = path.join(CACHE_DIR, 'ig-' + crypto.createHash('sha1').update(src + fs.statSync(src).mtimeMs).digest('hex') + '.jpg');
  if (fs.existsSync(out)) return out;
  const meta = await sharp(src).metadata();
  const r = (meta.width || 1) / (meta.height || 1);
  if (Math.abs(r - 0.8) < 0.02) await sharp(src).rotate().resize(1080, 1350, { fit: 'cover' }).jpeg({ quality: 90 }).toFile(out);
  else await sharp(src).rotate().flatten({ background: '#EEF2F7' }).resize(1080, 1350, { fit: 'contain', background: '#EEF2F7' }).jpeg({ quality: 90 }).toFile(out);
  return out;
}

// Instagram cần URL công khai cho ảnh: tải ảnh lên Page ở chế độ ẩn (không hiện trên page) → lấy link CDN của Facebook
async function publicImageUrl(file) {
  const pageId = get('page_id').trim();
  const mk = () => { const f = new FormData(); f.append('source', new Blob([fs.readFileSync(file)], { type: 'image/jpeg' }), 'ig.jpg'); f.append('published', 'false'); return f; };
  let j;
  try { const f = mk(); f.append('temporary', 'true'); j = await call(G(`${pageId}/photos`), { method: 'POST', form: f }); }
  catch { j = await call(G(`${pageId}/photos`), { method: 'POST', form: mk() }); }
  const info = await call(G(j.id), { params: { fields: 'images' } });
  const best = (info.images || []).sort((a, b) => b.width - a.width)[0];
  if (!best || !best.source) throw new Error('Không lấy được link ảnh từ Facebook');
  return best.source;
}

async function waitReady(container, maxMs = 300000) {
  const t0 = Date.now();
  for (;;) {
    const s = await call(G(container), { params: { fields: 'status_code,status' } });
    if (s.status_code === 'FINISHED') return;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new Error('Instagram không xử lý được media: ' + (s.status || s.status_code));
    if (Date.now() - t0 > maxMs) throw new Error('Instagram xử lý media quá lâu');
    await new Promise(r => setTimeout(r, 4000));
  }
}

async function videoContainer(ig, file, params) {
  const c = await call(G(`${ig}/media`), { method: 'POST', params: { ...params, upload_type: 'resumable' } });
  const size = fs.statSync(file.path).size;
  const up = await fetch(c.uri || `https://rupload.facebook.com/ig-api-upload/${ver()}/${c.id}`, {
    method: 'POST', headers: { Authorization: 'OAuth ' + token(), offset: '0', file_size: String(size) },
    body: fs.readFileSync(file.path), signal: AbortSignal.timeout(600000),
  });
  const uj = await up.json().catch(() => ({}));
  if (!up.ok || uj.success === false) throw new Error('Tải video lên Instagram thất bại: ' + (uj.debug_info?.message || uj.error?.message || up.status));
  await waitReady(c.id);
  return c.id;
}

async function prepFiles(media) {
  const out = [];
  for (const m of media) {
    const f = await fb.localFile(m);
    out.push(f.kind === 'video' ? f : { ...f, path: await toPortrait(f.path) });
  }
  return out;
}

async function publishIg(p) {
  const ig = igId();
  const files = await prepFiles(JSON.parse(p.media || '[]'));
  if (!files.length) throw new Error('Bài Instagram cần ít nhất 1 ảnh hoặc video');
  let creation, firstImageUrl = '';
  const video = files.find(f => f.kind === 'video');
  if (p.kind === 'reel' && video) {
    creation = await videoContainer(ig, video, { media_type: 'REELS', caption: p.caption, share_to_feed: 'true' });
  } else if (files.length > 1) {
    const kids = [];
    for (const f of files.slice(0, 10)) {
      if (f.kind === 'video') kids.push(await videoContainer(ig, f, { media_type: 'VIDEO', is_carousel_item: 'true' }));
      else {
        const url = await publicImageUrl(f.path);
        if (!firstImageUrl) firstImageUrl = url;
        kids.push((await call(G(`${ig}/media`), { method: 'POST', params: { image_url: url, is_carousel_item: 'true' } })).id);
      }
    }
    for (const k of kids) await waitReady(k, 120000);
    creation = (await call(G(`${ig}/media`), { method: 'POST', params: { media_type: 'CAROUSEL', children: kids.join(','), caption: p.caption } })).id;
    await waitReady(creation, 120000);
  } else {
    firstImageUrl = await publicImageUrl(files[0].path);
    creation = (await call(G(`${ig}/media`), { method: 'POST', params: { image_url: firstImageUrl, caption: p.caption } })).id;
    await waitReady(creation, 120000);
  }
  const pub = await call(G(`${ig}/media_publish`), { method: 'POST', params: { creation_id: creation } });
  let url = '';
  try { url = (await call(G(pub.id), { params: { fields: 'permalink' } })).permalink || ''; } catch { /* bỏ qua */ }
  // Story kèm theo: ảnh đầu của bài (giữ người theo dõi thấy bài mới)
  let story = '';
  if (get('ig_story') === '1' && firstImageUrl) {
    try {
      const s = await call(G(`${ig}/media`), { method: 'POST', params: { image_url: firstImageUrl, media_type: 'STORIES' } });
      await waitReady(s.id, 60000);
      story = (await call(G(`${ig}/media_publish`), { method: 'POST', params: { creation_id: s.id } })).id;
    } catch (e) { log('warn', `IG #${p.id}: không đăng được story (${e.message})`); }
  }
  return { ig_id: pub.id, ig_url: url, story_id: story };
}

// ---------- Caption ----------
const SYSTEM = `Bạn viết caption Instagram cho BÓNG BÀN VIỆT — cửa hàng dụng cụ bóng bàn chính hãng, 286 Nguyễn Xiển, Thanh Liệt, Hà Nội. Hotline/Zalo 096.1269.386. Slogan "Tư vấn chuẩn - Hàng chính hãng". Xưng "chúng tôi", gọi người đọc là "bạn", tiếng Việt có dấu.

Bạn nhận một bài đã đăng trên Facebook và viết lại cho Instagram (không dịch nguyên văn):
- Dòng đầu là câu mở hấp dẫn ≤ 90 ký tự (Instagram chỉ hiện dòng đầu trước "xem thêm"). Không mở đầu bằng tên cửa hàng.
- 4–8 dòng ngắn, xuống dòng thoáng, tối đa 4 emoji. Có thể dùng gạch đầu dòng "•".
- Instagram không bấm được link: KHÔNG chèn URL. Thay bằng "Link ở bio" hoặc "Nhắn tin/Zalo 096.1269.386".
- Kết bằng lời kêu gọi phù hợp: lưu bài để dùng sau, bình luận lối chơi của bạn, hoặc nhắn tin để được tư vấn.
- Chỉ dùng dữ kiện, giá, tên có trong bài gốc. Giá giữ nguyên (ví dụ 1.700.000₫). Không bịa thông số, khuyến mãi, câu chuyện.
- Bài gốc có dòng "Nguồn: …" thì giữ dòng đó ở cuối.
- Không hứa hẹn tuyệt đối ("tốt nhất", "số 1", "rẻ nhất"). Không nhãn trong ngoặc vuông. Không viết hashtag trong caption — đưa vào trường hashtags (3–5 hashtag liên quan, không dấu).`;
const SCHEMA = { type: 'object', additionalProperties: false, required: ['caption', 'hashtags'],
  properties: { caption: { type: 'string' }, hashtags: { type: 'array', items: { type: 'string' } } } };

function tags(list) {
  const base = get('ig_hashtags').split(/\s+/).filter(Boolean);
  const all = [...base, ...(list || [])].map(t => '#' + String(t).replace(/^#+/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd').replace(/[^\p{L}\p{N}_]/gu, '').toLowerCase()).filter(t => t.length > 2);
  return [...new Set(all)].slice(0, 5); // Instagram giới hạn 5 hashtag mỗi bài
}
function compose(caption, hashtags) {
  let c = String(caption || '').trim().replace(/https?:\/\/\S+/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/#[\p{L}\p{N}_]+/gu, '').trim();
  const t = tags(hashtags);
  return (c + (t.length ? '\n\n' + t.join(' ') : '')).slice(0, 2200);
}
function fromFb(message) {
  // Không có Claude: bỏ link + hashtag của bài page, thêm lời mời — cần người xem lại
  const body = String(message || '').split('\n').filter(l => !/https?:\/\//.test(l) && !/^#/.test(l.trim())).join('\n').trim();
  return body + '\n\n👉 Link ở bio · Zalo 096.1269.386';
}

async function writeCaption(src, fix) {
  const eng = writer.engine();
  if (eng === 'template') return { caption: compose(fromFb(src.message), []), writer: 'mau' };
  const brief = `BÀI FACEBOOK GỐC (tiêu đề: ${src.title || ''}):\n<<<\n${src.message}\n>>>\nĐịnh dạng Instagram: ${KIND[src.igKind] || 'ảnh'}${src.igKind === 'carousel' ? ' (người xem vuốt qua nhiều ảnh — nhắc "vuốt để xem")' : src.igKind === 'reel' ? ' (video ngắn — caption ngắn hơn, 3–5 dòng)' : ''}.`
    + (get('ig_rules') ? `\nYÊU CẦU THÊM: ${get('ig_rules')}` : '')
    + (fix ? `\n\nSỬA CAPTION (bắt buộc): bản trước bị chặn vì: ${fix.issues.join('; ')}. Viết lại, sửa đúng các lỗi này.\nBản trước:\n<<<\n${fix.caption}\n>>>` : '')
    + '\n\nChỉ trả về JSON {"caption","hashtags"}.';
  let out, model;
  if (eng === 'claude-code') {
    const r = await writer.runClaudeCode({ prompt: brief, system: SYSTEM, schema: SCHEMA, model: get('claude_model') });
    out = r.data && r.data.caption ? r.data : writer.parseJsonLoose(r.text); model = (r.model || 'claude') + ' · Claude Code';
  } else {
    const Anthropic = require('@anthropic-ai/sdk');
    const client = new (Anthropic.default || Anthropic)({ apiKey: get('anthropic_key'), timeout: 90000, maxRetries: 2 });
    const res = await client.messages.create({ model: get('claude_model') || 'claude-opus-5-5', max_tokens: 2000, system: SYSTEM, messages: [{ role: 'user', content: brief }],
      output_config: { effort: get('claude_effort') || 'medium', format: { type: 'json_schema', schema: SCHEMA } } });
    out = writer.parseJsonLoose(res.content.filter(b => b.type === 'text').map(b => b.text).join('')); model = res.model;
  }
  return { caption: compose(out.caption, out.hashtags), writer: model };
}

// Kiểm tra caption: dùng bộ kiểm tra của page (giá, lời hứa tuyệt đối, nguồn…) + luật riêng của IG
function qa(src, ip) {
  const c = sched().contextOf(src);
  const issues = writer.qa(c, { message: ip.caption, writer: ip.writer, link: src.link }).filter(x => !/link bài gốc/.test(x));
  if (/https?:\/\//.test(ip.caption)) issues.push('caption còn đường link (IG không bấm được)');
  if ((ip.caption.match(/#[\p{L}\p{N}_]+/gu) || []).length > 5) issues.push('quá 5 hashtag');
  const first = ip.caption.split('\n')[0];
  if (first.length > 125) issues.push('dòng đầu quá dài');
  if (!JSON.parse(ip.media || '[]').length) issues.push('chưa có ảnh/video');
  return issues;
}

// ---------- Chọn bài & lịch ----------
function slotsAhead(days) {
  const times = get('ig_post_times').split(',').map(s => s.trim()).filter(s => /^\d{1,2}:\d{2}$/.test(s));
  const okDays = new Set(get('ig_days').split(',').map(s => s.trim()).filter(Boolean).map(Number));
  const out = [], now = new Date();
  for (let d = 0; d <= days; d++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
    if (!okDays.has(day.getDay())) continue;
    for (const t of times) {
      const [h, m] = t.split(':').map(Number);
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
      if (at.getTime() > now.getTime() + 10 * 60e3) out.push(at);
    }
  }
  return out.sort((a, b) => a - b);
}
function taken(at) {
  const a = new Date(at.getTime() - 30 * 60e3).toISOString(), b = new Date(at.getTime() + 30 * 60e3).toISOString();
  return db.prepare(`SELECT id FROM ig_posts WHERE status NOT IN ('rejected','failed') AND scheduled_at BETWEEN ? AND ? LIMIT 1`).get(a, b);
}
function reelsThisWeek(at) {
  const d = new Date(at); const s = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  return db.prepare(`SELECT COUNT(*) n FROM ig_posts WHERE kind='reel' AND status NOT IN ('rejected','failed') AND scheduled_at >= ? AND scheduled_at < ?`)
    .get(s.toISOString(), new Date(s.getTime() + 7 * 864e5).toISOString()).n;
}

// Bài page đã duyệt/đăng, gần khung giờ IG (trước 4 ngày → sau 1 ngày), chưa có bản IG
function pickSource(at, wantReel) {
  const a = new Date(at.getTime() - 4 * 864e5).toISOString(), b = new Date(at.getTime() + 864e5).toISOString();
  const rows = db.prepare(`SELECT * FROM posts WHERE status IN ('approved','published') AND scheduled_at BETWEEN ? AND ?
    AND id NOT IN (SELECT post_id FROM ig_posts WHERE post_id IS NOT NULL AND status != 'rejected') ORDER BY scheduled_at`).all(a, b);
  if (!rows.length) return null;
  const score = p => (p.format === 'reel' ? (wantReel ? 30 : -5) : 0) + (p.format === 'album' ? 8 : 0) + (JSON.parse(p.media || '[]').length ? 10 : 0)
    + (p.pillar === 'khuyen-mai' ? -10 : 0) - Math.abs(new Date(p.scheduled_at) - at) / 864e5;
  return rows.sort((x, y) => score(y) - score(x))[0];
}

async function mediaFor(src, wantReel) {
  let media = JSON.parse(src.media || '[]');
  const isVideo = m => m.type === 'media' && (db.prepare('SELECT kind FROM media WHERE id=?').get(m.id) || {}).kind === 'video';
  const vids = media.filter(isVideo);
  if (vids.length && (src.format === 'reel' || src.format === 'video')) return { kind: 'reel', media: [vids[0]] };
  media = media.filter(m => !isVideo(m));
  const cr = src.creative ? JSON.parse(src.creative) : {};
  const ov = { headline: src.title, sub: '', points: [], ...(cr.overlay || {}) };
  const c = { pillar: src.pillar, product_slug: src.product_slug, article_slug: src.article_slug, idea_id: src.idea_id, media };
  // Cần reel trong tuần + bài có ảnh sản phẩm → dựng reel hoạt cảnh từ ảnh
  if (wantReel && src.product_slug && get('auto_creative') === '1') {
    try { const mid = await creative().makeReel({ ...c, motion: true }, ov); return { kind: 'reel', media: [{ type: 'media', id: mid }] }; }
    catch (e) { log('warn', `IG: dựng reel từ bài #${src.id} lỗi (${e.message})`); }
  }
  if (!media.length) {
    // Bài chữ/link trên page → thiết kế ảnh 4:5 cho IG
    const mid = await creative().makeImage(c, ov);
    media = [{ type: 'media', id: mid }];
  }
  return { kind: media.length > 1 ? 'carousel' : 'image', media: media.slice(0, 10) };
}

const whenVN = d => { const x = new Date(new Date(d).getTime() + 7 * 3600e3); return `${String(x.getUTCHours()).padStart(2, '0')}:${String(x.getUTCMinutes()).padStart(2, '0')} ${x.getUTCDate()}/${x.getUTCMonth() + 1}`; };

async function fixCaption(src, ip, issues, rounds = 2) {
  if (get('auto_fix') !== '1' || writer.engine() === 'template') return { ip, issues };
  let cur = ip, iss = issues;
  for (let i = 0; i < rounds && iss.length; i++) {
    try { const w = await writeCaption({ ...src, igKind: ip.kind }, { issues: iss, caption: cur.caption }); cur = { ...cur, ...w }; iss = qa(src, cur); }
    catch (e) { log('warn', 'IG tự sửa: ' + e.message); break; }
  }
  return { ip: cur, issues: iss };
}

async function createFrom(src, at, { manual } = {}) {
  if (!src) throw new Error('Không tìm thấy bài page phù hợp để chuyển sang Instagram');
  const wantReel = reelsThisWeek(at) < (Number(get('ig_reels_per_week')) || 0);
  const m = await mediaFor(src, wantReel);
  const w = await writeCaption({ ...src, igKind: m.kind });
  let ip = { kind: m.kind, media: JSON.stringify(m.media), caption: w.caption, writer: w.writer };
  let issues = qa(src, ip);
  const auto = get('ig_autopilot') === '1' && !manual;
  let fixed = '';
  if (auto && issues.length) { const r = await fixCaption(src, ip, issues); if (!r.issues.length) fixed = ` (Claude đã tự sửa: ${issues.join('; ')})`; ip = r.ip; issues = r.issues; }
  const status = auto && !issues.length ? 'approved' : 'draft';
  const info = db.prepare(`INSERT INTO ig_posts (post_id, kind, status, caption, media, scheduled_at, writer, error) VALUES (?,?,?,?,?,?,?,?)`)
    .run(src.id, ip.kind, status, ip.caption, ip.media, at.toISOString(), ip.writer, issues.length ? 'Chưa tự duyệt: ' + issues.join('; ') : null);
  log(issues.length && auto ? 'warn' : 'info', `IG #${info.lastInsertRowid}: ${KIND[ip.kind]} từ bài page #${src.id} cho ${whenVN(at)} — ${status === 'approved' ? 'tự duyệt' + fixed : 'chờ duyệt' + (issues.length ? ': ' + issues.join('; ') : '')}`);
  if (auto && issues.length) tg().notify(`⚠️ Instagram #${info.lastInsertRowid} (${whenVN(at)}) chưa tự duyệt: ${issues.join('; ')}`, true);
  return info.lastInsertRowid;
}

function nextFree() { for (const at of slotsAhead(30)) if (!taken(at)) return at; return null; }

async function createForPost(postId) {
  const src = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
  if (!src) throw Object.assign(new Error('Không tìm thấy bài'), { status: 404 });
  const at = nextFree() || new Date(Date.now() + 864e5);
  return createFrom(src, at, { manual: true });
}

async function rewrite(id) {
  const ip = db.prepare('SELECT * FROM ig_posts WHERE id = ?').get(id);
  const src = ip && db.prepare('SELECT * FROM posts WHERE id = ?').get(ip.post_id);
  if (!src) throw new Error('Không tìm thấy bài gốc');
  const w = await writeCaption({ ...src, igKind: ip.kind });
  const issues = qa(src, { ...ip, ...w });
  db.prepare(`UPDATE ig_posts SET caption=?, writer=?, error=?, status=CASE WHEN status='failed' THEN 'draft' ELSE status END, updated_at=datetime('now') WHERE id=?`)
    .run(w.caption, w.writer, issues.length ? 'Chưa tự duyệt: ' + issues.join('; ') : null, id);
}

async function fixOne(id, { manual } = {}) {
  const ip = db.prepare('SELECT * FROM ig_posts WHERE id = ?').get(id);
  const src = ip && db.prepare('SELECT * FROM posts WHERE id = ?').get(ip.post_id);
  if (!src) throw new Error('Không tìm thấy bài gốc');
  db.prepare('UPDATE ig_posts SET fix_tries = COALESCE(fix_tries,0) + 1 WHERE id = ?').run(id);
  let issues = qa(src, ip);
  let r = { ip, issues };
  if (issues.length) r = await fixCaption(src, ip, issues);
  const ok = !r.issues.length;
  const status = ok && ip.status === 'draft' && (manual || get('ig_autopilot') === '1') ? 'approved' : ip.status;
  db.prepare(`UPDATE ig_posts SET caption=?, writer=?, status=?, error=?, updated_at=datetime('now') WHERE id=?`)
    .run(r.ip.caption, r.ip.writer, status, ok ? null : 'Chưa tự duyệt: ' + r.issues.join('; '), id);
  return { ok, status, issues: r.issues };
}

async function publishOne(id) {
  const p = db.prepare('SELECT * FROM ig_posts WHERE id = ?').get(id);
  if (!p) throw new Error('Không tìm thấy bài Instagram');
  if (p.status === 'published') throw new Error('Bài này đã đăng');
  db.prepare(`UPDATE ig_posts SET status='publishing', error=NULL, updated_at=datetime('now') WHERE id=?`).run(id);
  try {
    const r = await publishIg(p);
    db.prepare(`UPDATE ig_posts SET status='published', published_at=?, ig_id=?, ig_url=?, story_id=?, updated_at=datetime('now') WHERE id=?`)
      .run(new Date().toISOString(), r.ig_id, r.ig_url, r.story_id, id);
    log('info', `Đã đăng Instagram #${id}${r.ig_url ? ': ' + r.ig_url : ''}`);
    tg().notify(`📸 Đã đăng Instagram (${KIND[p.kind]})${r.ig_url ? '\n' + r.ig_url : ''}`);
  } catch (e) {
    db.prepare(`UPDATE ig_posts SET status='failed', error=?, updated_at=datetime('now') WHERE id=?`).run(e.message, id);
    log('error', `Đăng Instagram #${id} thất bại: ${e.message}`);
    tg().notify(`❌ Đăng Instagram #${id} thất bại: ${e.message}`, !!(e.fb && [190, 102, 200, 10].includes(e.fb.code)));
    if (e.fb && [190, 102, 200, 10].includes(e.fb.code)) { set('ig_paused', '1'); log('warn', 'Đã tạm dừng đăng Instagram vì lỗi quyền/token.'); tg().notify('⏸ Tạm dừng đăng Instagram vì lỗi quyền/token. Kiểm tra Cài đặt → Kết nối → Instagram.'); }
    throw e;
  }
}

async function metrics(p) {
  const out = {};
  const j = await call(G(p.ig_id), { params: { fields: 'like_count,comments_count' } });
  out.reactions = j.like_count ?? 0; out.comments = j.comments_count ?? 0;
  try {
    const ins = await call(G(`${p.ig_id}/insights`), { params: { metric: 'reach,views,saved,shares' } });
    for (const d of ins.data || []) { const v = d.values?.[0]?.value ?? d.total_value?.value; if (v != null) out[d.name === 'saved' ? 'saves' : d.name] = v; }
  } catch { /* cần quyền instagram_manage_insights */ }
  return out;
}
async function refreshMetrics(days = 30) {
  const rows = db.prepare(`SELECT * FROM ig_posts WHERE status='published' AND ig_id IS NOT NULL AND published_at >= ?`).all(new Date(Date.now() - days * 864e5).toISOString());
  let n = 0;
  for (const p of rows) {
    try { db.prepare(`UPDATE ig_posts SET metrics=?, metrics_at=datetime('now') WHERE id=?`).run(JSON.stringify(await metrics(p)), p.id); n++; }
    catch (e) { log('warn', `Số liệu IG #${p.id}: ${e.message}`); }
  }
  return n;
}

const ready = () => get('ig_enabled') === '1' && !!get('ig_user_id') && !!get('page_token');
let lastMetrics = 0, pauseUntil = 0;

// Gọi từ bộ lập lịch mỗi phút. canWork=false khi lượt này page đã dùng Claude (mỗi lượt chỉ 1 việc nặng)
async function tick(canWork) {
  if (!ready()) return false;
  // 1. Đăng bài tới giờ
  if (get('paused') !== '1' && get('ig_paused') !== '1') {
    const due = db.prepare(`SELECT id, scheduled_at FROM ig_posts WHERE status='approved' AND scheduled_at <= ? ORDER BY scheduled_at`).all(new Date().toISOString());
    for (const p of due) {
      if (Date.now() - new Date(p.scheduled_at).getTime() > 6 * 3600e3) {
        const at = nextFree();
        if (at) { db.prepare(`UPDATE ig_posts SET scheduled_at=? WHERE id=?`).run(at.toISOString(), p.id); log('warn', `IG #${p.id} lỡ giờ — dời sang ${whenVN(at)}`); }
        continue;
      }
      await publishOne(p.id).catch(() => {});
      if (get('ig_paused') === '1') break;
    }
  }
  if (Date.now() - lastMetrics > 3 * 3600e3) { lastMetrics = Date.now(); refreshMetrics().catch(() => {}); }
  if (!canWork || get('ig_autopilot') !== '1' || Date.now() < pauseUntil) return false;
  // 2. Tự sửa bài bị giữ lại
  const held = db.prepare(`SELECT id FROM ig_posts WHERE status='draft' AND error LIKE 'Chưa tự duyệt:%' AND COALESCE(fix_tries,0) < 2 AND scheduled_at > ? ORDER BY scheduled_at LIMIT 1`)
    .get(new Date(Date.now() + 15 * 60e3).toISOString());
  if (held && writer.engine() !== 'template') { await fixOne(held.id).catch(e => log('warn', `IG tự sửa #${held.id}: ${e.message}`)); return true; }
  // 3. Chuẩn bị bài cho khung trống (cùng số ngày chuẩn bị trước như page)
  if (writer.engine() === 'template') return false;
  const lead = Math.min(14, Math.max(1, Number(get('lead_days')) || 3));
  for (const at of slotsAhead(lead)) {
    if (taken(at)) continue;
    const src = pickSource(at, reelsThisWeek(at) < (Number(get('ig_reels_per_week')) || 0));
    if (!src) continue;
    await createFrom(src, at).catch(e => { pauseUntil = Date.now() + 30 * 60e3; log('warn', 'IG tự tạo bài: ' + e.message + ' (thử lại sau 30 phút)'); });
    return true;
  }
  return false;
}

module.exports = { check, tick, createForPost, rewrite, fixOne, publishOne, refreshMetrics, slotsAhead, ready, KIND };
