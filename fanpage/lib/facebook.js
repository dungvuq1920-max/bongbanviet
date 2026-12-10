// Đăng bài lên Facebook Page qua Graph API chính thức (không thao tác giao diện web)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const { db, get, set, log, MEDIA_DIR, CACHE_DIR } = require('./db');

const ver = () => get('graph_version') || 'v24.0';
const G = p => `https://graph.facebook.com/${ver()}/${p}`;
const GV = p => `https://graph-video.facebook.com/${ver()}/${p}`;

function creds() {
  const pageId = get('page_id').trim(), token = get('page_token').trim();
  if (!pageId || !token) throw new Error('Chưa nhập Page ID và Page access token trong Cài đặt');
  return { pageId, token };
}

async function call(url, { method = 'GET', form, params, headers, body } = {}) {
  const { token } = creds();
  const u = new URL(url);
  if (method === 'GET') {
    for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, v);
    u.searchParams.set('access_token', token);
  }
  let reqBody = body;
  if (method !== 'GET' && !body) {
    if (form) { form.append('access_token', token); reqBody = form; }
    else { const f = new URLSearchParams(params || {}); f.set('access_token', token); reqBody = f; }
  }
  const r = await fetch(u, { method, body: reqBody, headers, signal: AbortSignal.timeout(300000) });
  const txt = await r.text();
  let j; try { j = JSON.parse(txt); } catch { j = { raw: txt }; }
  if (!r.ok || j.error) {
    const e = j.error || {};
    const err = new Error(e.message ? `${e.message}${e.code ? ' (mã ' + e.code + (e.error_subcode ? '/' + e.error_subcode : '') + ')' : ''}` : `HTTP ${r.status}`);
    err.fb = e; err.status = r.status;
    throw err;
  }
  return j;
}

// Gọi Graph API với token bất kỳ (dùng khi kết nối page, trước khi có Page token)
async function raw(url, params = {}) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const r = await fetch(u, { signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const e = j.error || {};
    const msg = e.code === 190 ? 'Token không hợp lệ hoặc đã hết hạn — bấm Generate Access Token lại rồi dán token mới'
      : e.message ? `${e.message}${e.code ? ' (mã ' + e.code + ')' : ''}` : `HTTP ${r.status}`;
    const err = new Error(msg);
    err.fb = e; err.status = 400;
    throw err;
  }
  return j;
}

const NEED_SCOPES = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'];
// publish_video không còn trong use case "Manage everything on your Page": video/Reels đi theo pages_manage_posts
const NICE_SCOPES = ['read_insights', 'pages_read_user_content', 'pages_manage_metadata'];

// Từ token người dùng (Graph API Explorer) → đổi sang dài hạn nếu có App ID/Secret → danh sách page kèm Page token
async function listPages(userToken) {
  let token = String(userToken || '').trim();
  if (!token) throw Object.assign(new Error('Hãy dán token lấy từ Graph API Explorer'), { status: 400 });
  const appId = get('app_id').trim(), secret = get('app_secret').trim();
  let longLived = false, warning = '';
  if (appId && secret) {
    try {
      const j = await raw(G('oauth/access_token'), { grant_type: 'fb_exchange_token', client_id: appId, client_secret: secret, fb_exchange_token: token });
      token = j.access_token; longLived = true;
    } catch (e) { warning = 'Không đổi được sang token dài hạn (' + e.message + '). Kiểm tra lại App ID/App Secret — token hiện tại sẽ hết hạn sau khoảng 1 giờ.'; }
  } else {
    warning = 'Chưa nhập App ID/App Secret nên token sẽ hết hạn sau khoảng 1 giờ. Nhập ở bước 1 để có token không hết hạn.';
  }
  const me = await raw(G('me'), { fields: 'id,name', access_token: token });
  let pages;
  try {
    pages = await raw(G('me/accounts'), { fields: 'id,name,access_token,tasks,followers_count,fan_count,picture{url},category,link', limit: '100', access_token: token });
  } catch (e) {
    throw Object.assign(new Error('Token này không liệt kê được page (' + e.message + '). Hãy dùng token NGƯỜI DÙNG có quyền pages_show_list.'), { status: 400 });
  }
  return {
    user: me.name, longLived, warning,
    pages: (pages.data || []).map(p => ({ id: p.id, name: p.name, token: p.access_token, tasks: p.tasks || [], followers: p.followers_count ?? p.fan_count,
      picture: p.picture?.data?.url || '', category: p.category || '', link: p.link || '' })),
  };
}

async function tokenInfo(token) {
  const appId = get('app_id').trim(), secret = get('app_secret').trim();
  if (!appId || !secret) return null;
  try {
    const d = (await raw(G('debug_token'), { input_token: token, access_token: appId + '|' + secret })).data || {};
    const scopes = d.scopes || [];
    return { valid: !!d.is_valid, expires_at: d.expires_at || 0, data_access_expires_at: d.data_access_expires_at || 0, type: d.type || '',
      scopes, missing: NEED_SCOPES.filter(s => !scopes.includes(s)), missing_nice: NICE_SCOPES.filter(s => !scopes.includes(s)) };
  } catch { return null; }
}

async function check() {
  const { pageId, token } = creds();
  const page = await call(G(pageId), { params: { fields: 'id,name,link,followers_count,fan_count,picture{url}' } });
  let perms = null;
  try {
    const dbg = await call(G('me'), { params: { fields: 'id,name' } });
    if (dbg.id !== page.id) perms = 'Token này không phải Page token của trang (đang là token của ' + dbg.name + '). Hãy dùng Page access token.';
  } catch { /* bỏ qua */ }
  const picture = page.picture?.data?.url || '';
  set('page_name', page.name || ''); set('page_picture', picture); set('page_link', page.link || '');
  return { id: page.id, name: page.name, link: page.link, followers: page.followers_count ?? page.fan_count, picture, warning: perms, token: await tokenInfo(token) };
}

// Chuẩn bị file: ảnh → JPEG ≤ 2048px (Facebook không nhận tốt WebP); ảnh web được tải về cache
async function localFile(m) {
  if (m.type === 'media') {
    const r = db.prepare('SELECT * FROM media WHERE id = ?').get(m.id);
    if (!r) throw new Error('Không tìm thấy media #' + m.id);
    const p = path.join(MEDIA_DIR, r.file);
    if (r.kind === 'video') return { path: p, kind: 'video', mime: r.mime || 'video/mp4', size: fs.statSync(p).size };
    return { path: await toJpeg(p), kind: 'image', mime: 'image/jpeg' };
  }
  if (m.type === 'web') {
    const key = crypto.createHash('sha1').update(m.url).digest('hex');
    const raw = path.join(CACHE_DIR, key + '.src');
    if (!fs.existsSync(raw)) {
      const r = await fetch(m.url, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error('Không tải được ảnh ' + m.url + ' (HTTP ' + r.status + ')');
      fs.writeFileSync(raw, Buffer.from(await r.arrayBuffer()));
    }
    return { path: await toJpeg(raw), kind: 'image', mime: 'image/jpeg' };
  }
  throw new Error('Loại media không hợp lệ');
}
async function toJpeg(src) {
  const out = path.join(CACHE_DIR, crypto.createHash('sha1').update(src + fs.statSync(src).mtimeMs).digest('hex') + '.jpg');
  if (!fs.existsSync(out)) {
    await sharp(src).rotate().flatten({ background: '#ffffff' })
      .resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toFile(out);
  }
  return out;
}
function blobOf(file) { return new Blob([fs.readFileSync(file.path)], { type: file.mime }); }

// sched: thời điểm đăng (unix giây) → Facebook tự đăng, không cần app chạy lúc đó
async function publishPhoto(pageId, message, file, sched) {
  const f = new FormData();
  f.append('source', blobOf(file), 'photo.jpg');
  f.append('message', message);
  if (sched) { f.append('published', 'false'); f.append('scheduled_publish_time', String(sched)); }
  else f.append('published', 'true');
  const j = await call(G(`${pageId}/photos`), { method: 'POST', form: f });
  return { fb_id: j.id, fb_post_id: j.post_id || j.id };
}
async function publishAlbum(pageId, message, files, sched) {
  const ids = [];
  for (const file of files) {
    const f = new FormData();
    f.append('source', blobOf(file), 'photo.jpg');
    f.append('published', 'false');
    if (sched) f.append('temporary', 'true');
    const j = await call(G(`${pageId}/photos`), { method: 'POST', form: f });
    ids.push(j.id);
  }
  const params = { message, ...(sched ? { published: 'false', scheduled_publish_time: String(sched) } : {}) };
  ids.forEach((id, i) => { params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id }); });
  const j = await call(G(`${pageId}/feed`), { method: 'POST', params });
  return { fb_id: j.id, fb_post_id: j.id };
}
async function publishText(pageId, message, link, sched) {
  const params = { message, ...(sched ? { published: 'false', scheduled_publish_time: String(sched) } : {}) };
  if (link) params.link = link;
  const j = await call(G(`${pageId}/feed`), { method: 'POST', params });
  return { fb_id: j.id, fb_post_id: j.id };
}
async function publishVideo(pageId, message, file, sched) {
  const f = new FormData();
  f.append('source', blobOf(file), path.basename(file.path));
  f.append('description', message);
  if (sched) { f.append('published', 'false'); f.append('scheduled_publish_time', String(sched)); }
  const j = await call(GV(`${pageId}/videos`), { method: 'POST', form: f });
  return { fb_id: j.id, fb_post_id: '' };
}
async function publishReel(pageId, message, file, sched) {
  const { token } = creds();
  const start = await call(G(`${pageId}/video_reels`), { method: 'POST', params: { upload_phase: 'start' } });
  const videoId = start.video_id;
  const up = await fetch(start.upload_url || `https://rupload.facebook.com/video-upload/${ver()}/${videoId}`, {
    method: 'POST',
    headers: { Authorization: 'OAuth ' + token, offset: '0', file_size: String(file.size) },
    body: fs.readFileSync(file.path),
    signal: AbortSignal.timeout(600000),
  });
  const uj = await up.json().catch(() => ({}));
  if (!up.ok || uj.success === false) throw new Error('Tải video Reel thất bại: ' + (uj.debug_info?.message || uj.error?.message || up.status));
  await call(G(`${pageId}/video_reels`), { method: 'POST', params: { upload_phase: 'finish', video_id: videoId, description: message,
    ...(sched ? { video_state: 'SCHEDULED', scheduled_publish_time: String(sched) } : { video_state: 'PUBLISHED' }) } });
  return { fb_id: videoId, fb_post_id: '' };
}

async function publish(post, { sched } = {}) {
  const { pageId } = creds();
  const media = JSON.parse(post.media || '[]');
  const files = [];
  for (const m of media) files.push(await localFile(m));
  // Bài dạng "link nguồn": link nằm trong bài để Facebook hiện ảnh + tiêu đề của bài gốc
  const linkInComment = get('link_in_comment') === '1' && post.link && post.format !== 'link';
  let res;
  const videos = files.filter(f => f.kind === 'video'), images = files.filter(f => f.kind === 'image');
  if (videos.length) {
    if (post.format === 'reel') {
      try { res = await publishReel(pageId, post.message, videos[0], sched); res.kind = 'reel'; }
      catch (e) { log('warn', `Bài #${post.id}: ${sched ? 'hẹn giờ' : 'đăng'} Reel lỗi (${e.message}) — thử dạng video thường`); res = await publishVideo(pageId, post.message, videos[0], sched); res.kind = 'video'; }
    } else { res = await publishVideo(pageId, post.message, videos[0], sched); res.kind = 'video'; }
  } else if (images.length > 1) { res = await publishAlbum(pageId, post.message, images.slice(0, 10), sched); res.kind = 'post'; }
  else if (images.length === 1) { res = await publishPhoto(pageId, post.message, images[0], sched); res.kind = 'photo'; }
  else { res = await publishText(pageId, post.message, linkInComment ? '' : post.link, sched); res.kind = 'post'; }
  // Hẹn giờ: bình luận link + permalink để lúc bài thật sự lên (app thêm khi đang chạy)
  if (sched) return res;
  await afterPublish(post, res);
  return res;
}

// Sau khi bài lên: bình luận link (nếu bật) + lấy permalink
async function afterPublish(post, res) {
  const linkInComment = get('link_in_comment') === '1' && post.link && post.format !== 'link';

  // Link web ở bình luận đầu (đỡ bị giảm tiếp cận hơn so với link trong bài)
  const target = res.fb_post_id || res.fb_id;
  if (linkInComment && target) {
    try {
      await call(G(`${target}/comments`), { method: 'POST', params: { message: `${post.product_slug ? 'Xem chi tiết và giá mới nhất' : /bongbanviet\.com/i.test(post.link) ? 'Đọc thêm trên website' : 'Bài gốc'}: ${post.link}` } });
    } catch (e) { log('warn', `Bài #${post.id}: không thêm được bình luận link (${e.message})`); }
  }
  try {
    const info = await call(G(target), { params: { fields: 'permalink_url' } });
    res.fb_url = info.permalink_url || '';
  } catch { res.fb_url = ''; }
  if (!res.fb_url && res.fb_post_id) res.fb_url = 'https://www.facebook.com/' + res.fb_post_id;
  if (!res.fb_url && res.fb_id) res.fb_url = 'https://www.facebook.com/' + res.fb_id;
  return res;
}

// Huỷ bài đã hẹn giờ trên Facebook (bài chưa lên). Đã bị xoá sẵn thì coi như xong.
async function unschedule(post) {
  const { token } = creds();
  for (const id of [post.fb_post_id, post.fb_id].filter(Boolean)) {
    const u = new URL(G(id)); u.searchParams.set('access_token', token);
    const r = await fetch(u, { method: 'DELETE', signal: AbortSignal.timeout(30000) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && !j.error) return true;
    if (j.error && [100, 10].includes(j.error.code) && /does not exist|Unsupported/i.test(j.error.message || '')) continue; // không còn tồn tại
    throw new Error('Không huỷ được bài hẹn giờ trên Facebook: ' + (j.error ? j.error.message : 'HTTP ' + r.status));
  }
  return true;
}

// Trạng thái bài hẹn giờ: 'published' | 'scheduled' | 'missing'
const isMissing = e => e && e.fb && [100, 10].includes(e.fb.code) && (e.fb.error_subcode === 33 || /does not exist|Unsupported get request/i.test(e.message));
const normUrl = u => !u ? '' : u.startsWith('http') ? u : 'https://www.facebook.com' + u;
async function scheduledIds() {
  const { pageId } = creds();
  const j = await call(G(`${pageId}/scheduled_posts`), { params: { fields: 'id,scheduled_publish_time', limit: '100' } });
  return j.data || [];
}
async function scheduledState(post) {
  // Bài viết có is_published, video/reel có published, ảnh chỉ có link → thử lần lượt
  const SETS = ['is_published,permalink_url', 'published,permalink_url', 'link', 'id'];
  for (const id of [post.fb_post_id, post.fb_id].filter(Boolean)) {
    let j = null, gone = false;
    for (const fields of SETS) {
      try { j = await call(G(id), { params: { fields } }); break; }
      catch (e) { if (isMissing(e)) { gone = true; break; } if (!(e.fb && e.fb.code === 100)) throw e; }
    }
    if (gone || !j) continue;
    const url = normUrl(j.permalink_url || j.link);
    const flag = j.is_published ?? j.published;
    if (typeof flag === 'boolean') return { state: flag ? 'published' : 'scheduled', url };
    if ((await scheduledIds()).some(x => x.id === id || x.id.endsWith('_' + id))) return { state: 'scheduled' };
    return { state: 'published', url };
  }
  return { state: 'missing' };
}

// Số liệu bài: tương tác luôn lấy được; lượt xem tuỳ quyền read_insights và loại bài
async function metrics(post) {
  const id = post.fb_post_id || post.fb_id;
  if (!id) return null;
  const out = {};
  try {
    const j = await call(G(id), { params: { fields: 'shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)' } });
    out.reactions = j.reactions?.summary?.total_count ?? 0;
    out.comments = j.comments?.summary?.total_count ?? 0;
    out.shares = j.shares?.count ?? 0;
  } catch (e) {
    // Video/Reel: dùng id video
    try {
      const j = await call(G(post.fb_id), { params: { fields: 'likes.summary(total_count).limit(0),comments.summary(total_count).limit(0),views' } });
      out.reactions = j.likes?.summary?.total_count ?? 0;
      out.comments = j.comments?.summary?.total_count ?? 0;
      if (j.views != null) out.views = j.views;
    } catch (e2) { out.error = e2.message; }
  }
  for (const metric of ['post_impressions_unique', 'post_media_view', 'post_impressions']) {
    try {
      const j = await call(G(`${id}/insights`), { params: { metric } });
      const v = j.data?.[0]?.values?.[0]?.value;
      if (v != null) { out.reach = v; out.reach_metric = metric; break; }
    } catch { /* metric không khả dụng — thử metric khác */ }
  }
  if (out.views == null && post.format !== 'photo' && post.format !== 'album' && post.format !== 'text' && post.fb_id) {
    try {
      const j = await call(G(`${post.fb_id}/video_insights`), { params: { metric: 'total_video_views,blue_reels_play_count' } });
      for (const d of j.data || []) { const v = d.values?.[0]?.value; if (v != null) { out.views = v; break; } }
    } catch { /* bỏ qua */ }
  }
  return out;
}

// Thông tin page để kiểm tra/tối ưu (trường nào không có quyền thì bỏ qua)
async function pageInfo() {
  const { pageId } = creds();
  const base = 'id,name,username,link,category,fan_count,followers_count,picture{url},cover{source}';
  const extra = ['about', 'description', 'website', 'phone', 'emails', 'single_line_address', 'hours', 'overall_star_rating', 'rating_count', 'is_verified', 'instagram_business_account'];
  let info;
  try { info = await call(G(pageId), { params: { fields: base + ',' + extra.join(',') } }); }
  catch { info = await call(G(pageId), { params: { fields: base } }); for (const f of extra) { try { Object.assign(info, await call(G(pageId), { params: { fields: f } })); } catch { /* không có quyền */ } } }
  try {
    const posts = await call(G(`${pageId}/posts`), { params: { fields: 'created_time', limit: '50', since: String(Math.floor(Date.now() / 1000) - 30 * 86400) } });
    info.posts_last_30_days = (posts.data || []).length;
  } catch { /* bỏ qua */ }
  info.picture = info.picture?.data?.url || ''; info.cover = info.cover?.source || '';
  return info;
}
async function updatePage(field, value) {
  const { pageId } = creds();
  try { return await call(G(pageId), { method: 'POST', params: { [field]: value } }); }
  catch (e) {
    if (e.fb && [200, 10, 3].includes(e.fb.code)) e.message = 'Token chưa có quyền sửa thông tin page (cần pages_manage_metadata). Lấy token mới có tích quyền này rồi kết nối lại. Chi tiết: ' + e.message;
    throw e;
  }
}

module.exports = { tokenInfo, check, publish, afterPublish, unschedule, scheduledState, scheduledIds, metrics, listPages, localFile, pageInfo, updatePage };
