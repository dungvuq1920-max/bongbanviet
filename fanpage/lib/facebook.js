// Đăng bài lên Facebook Page qua Graph API chính thức (không thao tác giao diện web)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const { db, get, log, MEDIA_DIR, CACHE_DIR } = require('./db');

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

async function check() {
  const { pageId } = creds();
  const page = await call(G(pageId), { params: { fields: 'id,name,link,followers_count,fan_count,picture{url}' } });
  let perms = null;
  try {
    const dbg = await call(G('me'), { params: { fields: 'id,name' } });
    if (dbg.id !== page.id) perms = 'Token này không phải Page token của trang (đang là token của ' + dbg.name + '). Hãy dùng Page access token.';
  } catch { /* bỏ qua */ }
  return { id: page.id, name: page.name, link: page.link, followers: page.followers_count ?? page.fan_count, picture: page.picture?.data?.url, warning: perms };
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

async function publishPhoto(pageId, message, file) {
  const f = new FormData();
  f.append('source', blobOf(file), 'photo.jpg');
  f.append('message', message);
  f.append('published', 'true');
  const j = await call(G(`${pageId}/photos`), { method: 'POST', form: f });
  return { fb_id: j.id, fb_post_id: j.post_id || j.id };
}
async function publishAlbum(pageId, message, files) {
  const ids = [];
  for (const file of files) {
    const f = new FormData();
    f.append('source', blobOf(file), 'photo.jpg');
    f.append('published', 'false');
    const j = await call(G(`${pageId}/photos`), { method: 'POST', form: f });
    ids.push(j.id);
  }
  const params = { message };
  ids.forEach((id, i) => { params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id }); });
  const j = await call(G(`${pageId}/feed`), { method: 'POST', params });
  return { fb_id: j.id, fb_post_id: j.id };
}
async function publishText(pageId, message, link) {
  const params = { message };
  if (link) params.link = link;
  const j = await call(G(`${pageId}/feed`), { method: 'POST', params });
  return { fb_id: j.id, fb_post_id: j.id };
}
async function publishVideo(pageId, message, file) {
  const f = new FormData();
  f.append('source', blobOf(file), path.basename(file.path));
  f.append('description', message);
  const j = await call(GV(`${pageId}/videos`), { method: 'POST', form: f });
  return { fb_id: j.id, fb_post_id: '' };
}
async function publishReel(pageId, message, file) {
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
  await call(G(`${pageId}/video_reels`), { method: 'POST', params: { upload_phase: 'finish', video_id: videoId, video_state: 'PUBLISHED', description: message } });
  return { fb_id: videoId, fb_post_id: '' };
}

async function publish(post) {
  const { pageId } = creds();
  const media = JSON.parse(post.media || '[]');
  const files = [];
  for (const m of media) files.push(await localFile(m));
  const linkInComment = get('link_in_comment') === '1' && post.link;
  let res;
  const videos = files.filter(f => f.kind === 'video'), images = files.filter(f => f.kind === 'image');
  if (videos.length) {
    if (post.format === 'reel') {
      try { res = await publishReel(pageId, post.message, videos[0]); }
      catch (e) { log('warn', `Bài #${post.id}: đăng Reel lỗi (${e.message}) — thử đăng dạng video thường`); res = await publishVideo(pageId, post.message, videos[0]); }
    } else res = await publishVideo(pageId, post.message, videos[0]);
  } else if (images.length > 1) res = await publishAlbum(pageId, post.message, images.slice(0, 10));
  else if (images.length === 1) res = await publishPhoto(pageId, post.message, images[0]);
  else res = await publishText(pageId, post.message, linkInComment ? '' : post.link);

  // Link web ở bình luận đầu (đỡ bị giảm tiếp cận hơn so với link trong bài)
  const target = res.fb_post_id || res.fb_id;
  if (linkInComment && target) {
    try {
      await call(G(`${target}/comments`), { method: 'POST', params: { message: `${post.product_slug ? 'Xem chi tiết và giá mới nhất' : 'Đọc thêm trên website'}: ${post.link}` } });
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

module.exports = { check, publish, metrics };
