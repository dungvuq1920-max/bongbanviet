// Thiết kế ảnh thương hiệu (1080×1350) và reel hoạt cảnh (1080×1920) từ ảnh sản phẩm thật + chữ Claude viết.
// Không dùng AI tạo ảnh: chỉ dựng bố cục từ ảnh sản phẩm có sẵn trên web/kho, nên không bịa hình sản phẩm.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const sharp = require('sharp');
const { db, get, log, MEDIA_DIR, CACHE_DIR } = require('./db');
const catalog = require('./catalog');

const C = { table: '#1D5FA8', deep: '#0E2A4F', ink: '#142033', paper: '#EEF2F7', rubber: '#D62B2B', white: '#FFFFFF', mute: '#9FB3CC' };
const FONT = "'Segoe UI', Arial, sans-serif";
const LOGO = path.join(__dirname, '..', '..', 'logo_bongbanviet.png');
const PILLAR_TAG = { 'kien-thuc': 'Kiến thức bóng bàn', review: 'Review dụng cụ', 'tin-tuc': 'Tin tức & xu hướng', 'cong-dong': 'Cộng đồng', 'khuyen-mai': 'Ưu đãi' };

const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Bỏ emoji/ký tự font không có
const clean = s => String(s || '').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '').replace(/\s+/g, ' ').trim();

// Ngắt dòng theo bề rộng ước lượng (Segoe UI đậm ≈ 0.56em mỗi ký tự)
function wrap(text, size, maxW, maxLines = 4, k = 0.56) {
  const words = clean(text).split(' ').filter(Boolean);
  const per = Math.max(6, Math.floor(maxW / (size * k)));
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length <= per) cur = (cur + ' ' + w).trim();
    else { if (cur) lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + '…'; }
  return lines;
}
// Chọn cỡ chữ lớn nhất mà vẫn vừa số dòng cho phép
function fit(text, sizes, maxW, maxLines) {
  for (const s of sizes) { const l = wrap(text, s, maxW, 99); if (l.length <= maxLines) return { size: s, lines: l }; }
  const s = sizes[sizes.length - 1];
  return { size: s, lines: wrap(text, s, maxW, maxLines) };
}
const tspans = (lines, x, size, lh = 1.12) => lines.map((l, i) => `<tspan x="${x}" dy="${i ? Math.round(size * lh) : 0}">${esc(l)}</tspan>`).join('');

async function logoCircle(d) {
  const mask = Buffer.from(`<svg width="${d}" height="${d}"><circle cx="${d / 2}" cy="${d / 2}" r="${d / 2}" fill="#fff"/></svg>`);
  return sharp(LOGO).resize(d, d).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
}

// Ảnh sản phẩm: cắt viền trắng, đặt vào khung
async function productBuffer(src, w, h) {
  let img = sharp(src).rotate().flatten({ background: '#ffffff' });
  try { img = sharp(await img.trim({ background: '#ffffff', threshold: 18 }).toBuffer()); } catch { img = sharp(src).rotate().flatten({ background: '#ffffff' }); }
  return img.resize(w, h, { fit: 'contain', background: '#ffffff' }).png().toBuffer();
}
const rounded = (w, h, r, fill) => Buffer.from(`<svg width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" fill="${fill}"/></svg>`);

// Lấy file ảnh nguồn của bài (ảnh thật trong kho hoặc ảnh web), trả đường dẫn local
async function sourceImages(c) {
  const fb = require('./facebook');
  const out = [];
  for (const m of c.media || []) {
    try {
      if (m.type === 'media') { const r = db.prepare('SELECT kind FROM media WHERE id = ?').get(m.id); if (!r || r.kind !== 'image') continue; }
      const f = await fb.localFile(m);
      if (f.kind === 'image') out.push(f.path);
    } catch (e) { log('warn', 'Thiết kế: bỏ qua ảnh nguồn (' + e.message + ')'); }
  }
  if (!out.length && c.product_slug) {
    const [k, s] = c.product_slug.split(':');
    const it = catalog.item(k, s);
    const imgs = it ? [it.image, ...((it.data.images) || [])].filter(Boolean) : [];
    for (const u of [...new Set(imgs)].slice(0, 3)) {
      try { out.push((await fb.localFile({ type: 'web', url: catalog.absUrl(u) })).path); } catch { /* ảnh lỗi */ }
    }
  }
  return out;
}

function subject(c) {
  if (!c.product_slug) return null;
  const [k, s] = c.product_slug.split(':');
  const it = catalog.item(k, s);
  return it ? { name: it.name, price: it.price, brand: catalog.BRAND_LABEL[it.brand] || '' } : null;
}

const footerSvg = (W, y) => `<text x="${W / 2}" y="${y}" text-anchor="middle" font-family="${FONT}" font-size="30" font-weight="600" fill="${C.mute}">bongbanviet.com  ·  Zalo 096.1269.386</text>`;

// Vạch mặt bàn: dải xanh có viền trắng + vạch giữa (motif thương hiệu)
const tableBand = (W, y, h) => `<rect x="0" y="${y}" width="${W}" height="${h}" fill="${C.table}"/><rect x="28" y="${y + 18}" width="${W - 56}" height="${h - 36}" fill="none" stroke="#fff" stroke-width="5"/><line x1="${W / 2}" y1="${y + 18}" x2="${W / 2}" y2="${y + h - 18}" stroke="#fff" stroke-width="3"/>`;

// ---------- Ảnh bài đăng 1080×1350 ----------
async function feedImage(c, ov) {
  const W = 1080, H = 1350;
  const sub = subject(c);
  const imgs = await sourceImages(c);
  const tag = PILLAR_TAG[c.pillar] || 'Bóng Bàn Việt';
  const layers = [];
  let svg;
  if (imgs.length && (c.pillar === 'review' || sub)) {
    // Bố cục sản phẩm: nửa trên mặt bàn + ảnh sản phẩm trên thẻ trắng, nửa dưới tiêu đề + giá
    const head = fit(ov.headline || (sub && sub.name) || '', [66, 60, 54, 48], 960, 2);
    const hasPts = (ov.points || []).length > 0;
    const subL = hasPts ? [] : wrap(ov.sub || (sub && sub.name) || '', 34, 960, 2, 0.5);
    const price = sub && sub.price ? sub.price : '';
    const hy = 905;
    svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <rect width="${W}" height="${H}" fill="${C.deep}"/>
      ${tableBand(W, 0, 860)}
      <rect x="60" y="130" width="300" height="56" rx="28" fill="${C.deep}"/>
      <text x="210" y="168" text-anchor="middle" font-family="${FONT}" font-size="27" font-weight="700" fill="#fff">${esc(tag)}</text>
      <text x="60" y="${hy + head.size * 0.8}" font-family="${FONT}" font-size="${head.size}" font-weight="900" fill="#fff">${tspans(head.lines, 60, head.size)}</text>
      <text x="60" y="${hy + head.size * 0.8 + head.lines.length * head.size * 1.12 + 22}" font-family="${FONT}" font-size="34" font-weight="400" fill="#C9D6E8">${tspans(subL, 60, 34, 1.25)}</text>
      ${price ? `<rect x="${W - 60 - (price.length * 22 + 70)}" y="760" width="${price.length * 22 + 70}" height="76" rx="38" fill="${C.rubber}"/>
      <text x="${W - 60 - (price.length * 22 + 70) / 2}" y="811" text-anchor="middle" font-family="${FONT}" font-size="38" font-weight="800" fill="#fff">${esc(price)}</text>` : ''}
      ${(() => { let yy = hy + head.size * 0.8 + head.lines.length * head.size * 1.12 + 22 + subL.length * 42 + 20; return (ov.points || []).slice(0, head.lines.length > 1 ? 2 : 3).map(pt => { const l = wrap(pt, 34, 900, 1, 0.52)[0] || ''; const r = `<circle cx="76" cy="${yy - 12}" r="14" fill="${C.rubber}"/><text x="106" y="${yy}" font-family="${FONT}" font-size="34" font-weight="600" fill="#fff">${esc(l)}</text>`; yy += 56; return r; }).join(''); })()}
      ${footerSvg(W, H - 48)}
    </svg>`;
    const card = await sharp(rounded(760, 560, 36, '#fff')).png().toBuffer();
    layers.push({ input: card, left: 160, top: 210 });
    layers.push({ input: await productBuffer(imgs[0], 720, 520), left: 180, top: 230 });
  } else {
    // Bố cục chữ: kiến thức / tin tức / ưu đãi
    const head = fit(ov.headline || '', [92, 84, 76, 68, 60, 54], 960, 4);
    const pts = (ov.points || []).slice(0, 3);
    const subL = wrap(ov.sub || '', 38, 960, 2, 0.5);
    const ptL = pts.map(p => wrap(p, 40, 840, 2, 0.53));
    // Căn khối nội dung vào giữa vùng từ dưới nhãn tới trên dải mặt bàn
    const hHead = head.lines.length * head.size * 1.12, hSub = subL.length ? subL.length * 48 + 40 : 0;
    const hPts = ptL.reduce((a, l) => a + Math.max(110, l.length * 50 + 60), 0);
    const top = 250 + Math.max(20, (H - 190 - 250 - (hHead + hSub + hPts)) / 2);
    const headY = top + head.size * 0.85;
    let y = top + hHead + 60;
    const subSvg = subL.length ? `<text x="60" y="${y + 10}" font-family="${FONT}" font-size="38" fill="#C9D6E8">${tspans(subL, 60, 38, 1.25)}</text>` : '';
    y += hSub + 40;
    const ptSvg = ptL.map((l, i) => {
      const blk = `<circle cx="98" cy="${y + 4}" r="36" fill="${C.rubber}"/><text x="98" y="${y + 19}" text-anchor="middle" font-family="${FONT}" font-size="40" font-weight="900" fill="#fff">${i + 1}</text>
        <text x="160" y="${y + 17}" font-family="${FONT}" font-size="40" font-weight="600" fill="#fff">${tspans(l, 160, 40, 1.22)}</text>`;
      y += Math.max(110, l.length * 50 + 60);
      return blk;
    }).join('');
    svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <rect width="${W}" height="${H}" fill="${C.deep}"/>
      <rect x="60" y="150" width="${tag.length * 16 + 64}" height="56" rx="28" fill="${C.table}"/>
      <text x="${60 + (tag.length * 16 + 64) / 2}" y="188" text-anchor="middle" font-family="${FONT}" font-size="27" font-weight="700" fill="#fff">${esc(tag)}</text>
      <text x="60" y="${headY}" font-family="${FONT}" font-size="${head.size}" font-weight="900" fill="#fff">${tspans(head.lines, 60, head.size)}</text>
      ${subSvg}${ptSvg}
      ${tableBand(W, H - 170, 170)}
      <rect x="${W / 2 - 330}" y="${H - 112}" width="660" height="56" rx="28" fill="${C.deep}"/>
      <text x="${W / 2}" y="${H - 73}" text-anchor="middle" font-family="${FONT}" font-size="28" font-weight="600" fill="#fff">bongbanviet.com  ·  Zalo 096.1269.386</text>
    </svg>`;
  }
  layers.push({ input: await logoCircle(96), left: W - 156, top: c.pillar === 'review' || sub ? 110 : 130 });
  return sharp(Buffer.from(svg)).composite(layers).jpeg({ quality: 90 }).toBuffer();
}

// ---------- Cảnh reel 1080×1920 ----------
async function reelScenes(c, ov) {
  const W = 1080, H = 1920;
  const sub = subject(c);
  const imgs = await sourceImages(c);
  if (!imgs.length) throw new Error('Không có ảnh sản phẩm để dựng reel');
  const logo = await logoCircle(120);
  const card = async (src, top) => [{ input: await sharp(rounded(900, 900, 44, '#fff')).png().toBuffer(), left: 90, top }, { input: await productBuffer(src, 820, 820), left: 130, top: top + 40 }];
  const scenes = [];
  // 1. Mở đầu: câu hook lớn + sản phẩm
  const head = fit(ov.headline || (sub && sub.name) || '', [96, 86, 76, 68], 940, 3);
  scenes.push(await sharp(Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H}" fill="${C.deep}"/>${tableBand(W, 1180, 740)}
    <text x="70" y="${260 + head.size * 0.8}" font-family="${FONT}" font-size="${head.size}" font-weight="900" fill="#fff">${tspans(head.lines, 70, head.size)}</text></svg>`))
    .composite([...(await card(imgs[0], 760)), { input: logo, left: W - 190, top: 90 }]).png().toBuffer());
  // 2–4. Mỗi ý một cảnh
  const pts = (ov.points || []).slice(0, 3);
  for (let i = 0; i < pts.length; i++) {
    const l = wrap(pts[i], 64, 900, 3, 0.55);
    scenes.push(await sharp(Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H}" fill="${C.table}"/>
      <rect x="28" y="28" width="${W - 56}" height="${H - 56}" fill="none" stroke="#fff" stroke-width="6"/><line x1="${W / 2}" y1="28" x2="${W / 2}" y2="${H - 28}" stroke="#fff" stroke-width="3" opacity=".5"/>
      <rect x="70" y="1240" width="${W - 140}" height="${l.length * 76 + 150}" rx="40" fill="${C.deep}"/>
      <circle cx="150" cy="1240" r="56" fill="${C.rubber}"/><text x="150" y="1262" text-anchor="middle" font-family="${FONT}" font-size="60" font-weight="900" fill="#fff">${i + 1}</text>
      <text x="120" y="1360" font-family="${FONT}" font-size="64" font-weight="800" fill="#fff">${tspans(l, 120, 64, 1.18)}</text></svg>`))
      .composite(await card(imgs[(i + 1) % imgs.length], 230)).png().toBuffer());
  }
  // 5. Kêu gọi
  const price = sub && sub.price ? sub.price : '';
  const nm = wrap((sub && sub.name) || ov.sub || '', 54, 940, 3, 0.55);
  scenes.push(await sharp(Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H}" fill="${C.deep}"/>${tableBand(W, 0, 360)}
    <text x="${W / 2}" y="760" text-anchor="middle" font-family="${FONT}" font-size="54" font-weight="800" fill="#fff">${nm.map((t, i) => `<tspan x="${W / 2}" dy="${i ? 66 : 0}">${esc(t)}</tspan>`).join('')}</text>
    ${price ? `<rect x="${W / 2 - (price.length * 30 + 90) / 2}" y="${790 + nm.length * 66}" width="${price.length * 30 + 90}" height="104" rx="52" fill="${C.rubber}"/><text x="${W / 2}" y="${860 + nm.length * 66}" text-anchor="middle" font-family="${FONT}" font-size="54" font-weight="900" fill="#fff">${esc(price)}</text>` : ''}
    <text x="${W / 2}" y="1330" text-anchor="middle" font-family="${FONT}" font-size="58" font-weight="900" fill="#fff">Nhắn Zalo để được tư vấn</text>
    <text x="${W / 2}" y="1430" text-anchor="middle" font-family="${FONT}" font-size="76" font-weight="900" fill="${C.rubber}">096.1269.386</text>
    <text x="${W / 2}" y="1560" text-anchor="middle" font-family="${FONT}" font-size="40" font-weight="600" fill="#C9D6E8">286 Nguyễn Xiển, Thanh Liệt, Hà Nội</text>
    <text x="${W / 2}" y="1630" text-anchor="middle" font-family="${FONT}" font-size="40" font-weight="600" fill="#C9D6E8">bongbanviet.com</text></svg>`))
    .composite([{ input: await logoCircle(260), left: W / 2 - 130, top: 230 }]).png().toBuffer());
  return scenes;
}

function ffmpegBin() { return get('ffmpeg_path').trim() || 'ffmpeg'; }
function hasFfmpeg() {
  return new Promise(res => {
    try { const p = spawn(ffmpegBin(), ['-version'], { windowsHide: true }); p.on('error', () => res(false)); p.on('close', code => res(code === 0)); }
    catch { res(false); }
  });
}
function run(bin, args, timeout = 300000) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { windowsHide: true });
    let err = '';
    const t = setTimeout(() => { p.kill(); reject(new Error('ffmpeg quá thời gian')); }, timeout);
    p.stderr.on('data', d => { err = (err + d).slice(-3000); });
    p.on('error', e => { clearTimeout(t); reject(new Error('Không chạy được ffmpeg: ' + e.message)); });
    p.on('close', code => { clearTimeout(t); code === 0 ? resolve() : reject(new Error('ffmpeg lỗi: ' + err.split('\n').slice(-3).join(' '))); });
  });
}

// Dựng reel: mỗi cảnh zoom chậm 3,2 giây, chuyển cảnh mượt, có rãnh âm thanh im lặng (Facebook yêu cầu)
async function buildReelFile(scenes, out) {
  const dir = fs.mkdtempSync(path.join(CACHE_DIR, 'reel-'));
  try {
    const D = 3.2, X = 0.5, FPS = 30, N = Math.round(D * FPS);
    const files = scenes.map((b, i) => { const f = path.join(dir, `s${i}.png`); fs.writeFileSync(f, b); return f; });
    const args = ['-y'];
    for (const f of files) args.push('-i', f);
    args.push('-f', 'lavfi', '-t', String(files.length * D), '-i', 'anullsrc=r=44100:cl=stereo');
    const fx = ['fade', 'slideleft', 'smoothup', 'circleopen', 'slideup'];
    let g = files.map((_, i) => `[${i}:v]scale=1620:2880,zoompan=z='1+0.07*on/${N}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${N}:s=1080x1920:fps=${FPS},format=yuv420p,setsar=1,settb=AVTB[s${i}]`).join(';');
    let last = 's0', len = D;
    for (let i = 1; i < files.length; i++) {
      const lbl = i === files.length - 1 ? 'v' : 'x' + i;
      g += `;[${last}][s${i}]xfade=transition=${fx[(i - 1) % fx.length]}:duration=${X}:offset=${(len - X).toFixed(2)}[${lbl}]`;
      last = lbl; len = len + D - X;
    }
    if (files.length === 1) g += ';[s0]null[v]';
    args.push('-filter_complex', g, '-map', '[v]', '-map', `${files.length}:a`, '-t', len.toFixed(2),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', out);
    await run(ffmpegBin(), args);
    return len;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

function saveMedia(file, kind, mime, c, note, extra = {}) {
  const size = fs.statSync(path.join(MEDIA_DIR, file)).size;
  const r = db.prepare(`INSERT INTO media (file, original_name, kind, mime, size, width, height, source, topic, product_slug, note) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(file, file, kind, mime, size, extra.width || null, extra.height || null, 'design', c.pillar || '', c.product_slug || '', note);
  return r.lastInsertRowid;
}
const newName = ext => Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex') + '-bbv.' + ext;

async function makeImage(c, ov) {
  const buf = await feedImage(c, ov);
  const file = newName('jpg');
  fs.writeFileSync(path.join(MEDIA_DIR, file), buf);
  return saveMedia(file, 'image', 'image/jpeg', c, 'Ảnh thiết kế: ' + clean(ov.headline).slice(0, 80), { width: 1080, height: 1350 });
}
async function makeReel(c, ov) {
  if (!(await hasFfmpeg())) throw new Error('Chưa có ffmpeg trên máy để dựng reel');
  const scenes = await reelScenes(c, ov);
  const file = newName('mp4');
  const secs = await buildReelFile(scenes, path.join(MEDIA_DIR, file));
  return saveMedia(file, 'video', 'video/mp4', c, `Reel hoạt cảnh ${Math.round(secs)}s: ` + clean(ov.headline).slice(0, 70), { width: 1080, height: 1920 });
}

// ---------- Sơ đồ chiến thuật 1080×1350: mặt bàn nhìn từ trên, đường bóng, di chuyển ----------
// Toạ độ: x 0..1 trái→phải; y 0 = cuối bàn phía "Bạn" (dưới), y 1 = cuối bàn đối thủ (trên), lưới ở y = 0.5
async function diagramImage(c, d) {
  const W = 1080, H = 1350;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, Number(v) || 0));
  const title = fit(d.title || '', [56, 50, 46, 42], 960, 2);
  const titleTop = 140, hTitle = title.lines.length * title.size * 1.12;
  // Bảng chiến thuật: mặt bàn bên trái (tỉ lệ thật 1.525 × 2.74), cột chú thích bên phải
  const ty = Math.round(titleTop + hTitle + 70), th = 1070 - ty, tw = Math.round(th * 0.556);
  const T = { x: 120, y: ty, w: tw, h: th };
  const P = ([x, y] = []) => [T.x + clamp(x, -0.2, 1.2) * T.w, T.y + T.h - clamp(y, -0.22, 1.08) * T.h];
  const tag = PILLAR_TAG[c.pillar] || 'Bóng Bàn Việt';
  const shots = (d.shots || []).slice(0, 6);
  const zones = (d.zones || []).slice(0, 3);
  const badges = [];
  const badge = (x, y, n, fill) => {
    // né huy hiệu đã đặt
    for (let k = 0; k < 6 && badges.some(b => Math.hypot(b[0] - x, b[1] - y) < 52); k++) y += 40;
    badges.push([x, y]);
    return `<circle cx="${x}" cy="${y}" r="25" fill="${fill}" stroke="#fff" stroke-width="4"/><text x="${x}" y="${y + 10}" text-anchor="middle" font-family="${FONT}" font-size="28" font-weight="900" fill="#fff">${n}</text>`;
  };
  const zoneSvg = zones.map(z => { const [x, y] = P([z.x, z.y]);
    return `<circle cx="${x}" cy="${y}" r="56" fill="#FFB000" opacity=".25" stroke="#FFB000" stroke-width="4" stroke-dasharray="10 8"/>`; }).join('');
  let marks = '';
  const shotSvg = shots.map((s, i) => {
    const [x1, y1] = P(s.from), [x2, y2] = P(s.to);
    const ball = s.kind !== 'move';
    // Đường bóng cong nhẹ, di chuyển là đường thẳng
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const bend = ball ? (i % 2 ? -1 : 1) * Math.min(60, len * 0.12) : 0;
    const cx = mx - (y2 - y1) / len * bend, cy = my + (x2 - x1) / len * bend;
    marks += badge(Math.round((mx + cx) / 2), Math.round((my + cy) / 2), i + 1, ball ? C.rubber : '#3B4D66');
    return `<path d="M${x1},${y1} Q${cx},${cy} ${x2},${y2}" fill="none" stroke="${ball ? C.rubber : '#fff'}" stroke-width="${ball ? 8 : 7}"
        ${ball ? 'stroke-dasharray="20 13"' : ''} stroke-linecap="round" marker-end="url(#${ball ? 'ar' : 'aw'})"/>
      ${ball ? `<circle cx="${x1}" cy="${y1}" r="14" fill="#FFB000" stroke="#fff" stroke-width="3"/>` : `<circle cx="${x1}" cy="${y1}" r="11" fill="#fff"/>`}`;
  }).join('');
  // Cột chú thích
  const CX = T.x + T.w + 64, CW = W - 50 - CX;
  let y = T.y + 10;
  let col = `<g font-family="${FONT}" font-size="24" fill="${C.mute}">
      <line x1="${CX}" y1="${y}" x2="${CX + 56}" y2="${y}" stroke="${C.rubber}" stroke-width="7" stroke-dasharray="14 9"/><text x="${CX + 70}" y="${y + 8}">đường bóng</text>
      <line x1="${CX}" y1="${y + 44}" x2="${CX + 56}" y2="${y + 44}" stroke="#fff" stroke-width="6"/><text x="${CX + 70}" y="${y + 52}">di chuyển</text></g>`;
  y += 120;
  const per = (txt, size) => wrap(txt, size, CW - 64, 3, 0.5);
  shots.forEach((s, i) => {
    const txt = String(s.label || '').replace(/^\s*\d+\s*[.):\-]\s*/, '') || (s.kind === 'move' ? 'Di chuyển' : 'Đường bóng');
    const l = per(txt, 30);
    col += `<circle cx="${CX + 22}" cy="${y - 10}" r="22" fill="${s.kind === 'move' ? '#3B4D66' : C.rubber}"/><text x="${CX + 22}" y="${y}" text-anchor="middle" font-family="${FONT}" font-size="26" font-weight="900" fill="#fff">${i + 1}</text>
      <text x="${CX + 62}" y="${y}" font-family="${FONT}" font-size="30" font-weight="700" fill="#fff">${tspans(l, CX + 62, 30, 1.2)}</text>`;
    y += l.length * 36 + 34;
  });
  zones.forEach(z => {
    const l = per(z.label || 'Vùng nhắm', 28);
    col += `<circle cx="${CX + 22}" cy="${y - 10}" r="20" fill="#FFB000" opacity=".5" stroke="#FFB000" stroke-width="3" stroke-dasharray="6 5"/>
      <text x="${CX + 62}" y="${y}" font-family="${FONT}" font-size="28" font-weight="600" fill="#F6D58E">${tspans(l, CX + 62, 28, 1.2)}</text>`;
    y += l.length * 34 + 30;
  });
  const note = wrap(d.note || '', 28, CW, 5, 0.5);
  if (note.length) col += `<line x1="${CX}" y1="${y}" x2="${CX + CW}" y2="${y}" stroke="#2B4468" stroke-width="2"/>
      <text x="${CX}" y="${y + 50}" font-family="${FONT}" font-size="28" font-style="italic" fill="#DCE6F2">${tspans(note, CX, 28, 1.3)}</text>`;
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <marker id="ar" markerUnits="userSpaceOnUse" markerWidth="32" markerHeight="32" refX="19" refY="16" orient="auto"><path d="M0,2 L32,16 L0,30 z" fill="${C.rubber}"/></marker>
      <marker id="aw" markerUnits="userSpaceOnUse" markerWidth="30" markerHeight="30" refX="18" refY="15" orient="auto"><path d="M0,2 L30,15 L0,28 z" fill="#fff"/></marker>
    </defs>
    <rect width="${W}" height="${H}" fill="${C.deep}"/>
    <rect x="60" y="54" width="${tag.length * 16 + 64}" height="52" rx="26" fill="${C.table}"/>
    <text x="${60 + (tag.length * 16 + 64) / 2}" y="89" text-anchor="middle" font-family="${FONT}" font-size="26" font-weight="700" fill="#fff">${esc(tag)}</text>
    <text x="60" y="${titleTop + title.size * 0.8}" font-family="${FONT}" font-size="${title.size}" font-weight="900" fill="#fff">${tspans(title.lines, 60, title.size)}</text>
    <rect x="${T.x - 14}" y="${T.y - 14}" width="${T.w + 28}" height="${T.h + 28}" rx="10" fill="#0A1F3B"/>
    <rect x="${T.x}" y="${T.y}" width="${T.w}" height="${T.h}" fill="${C.table}" stroke="#fff" stroke-width="6"/>
    <line x1="${T.x + T.w / 2}" y1="${T.y}" x2="${T.x + T.w / 2}" y2="${T.y + T.h}" stroke="#fff" stroke-width="3"/>
    <line x1="${T.x - 30}" y1="${T.y + T.h / 2}" x2="${T.x + T.w + 30}" y2="${T.y + T.h / 2}" stroke="#E8EEF6" stroke-width="10"/>
    <text transform="translate(78 ${T.y + T.h / 4}) rotate(-90)" text-anchor="middle" font-family="${FONT}" font-size="28" font-weight="800" fill="${C.mute}">ĐỐI THỦ</text>
    <text transform="translate(78 ${T.y + T.h * 3 / 4}) rotate(-90)" text-anchor="middle" font-family="${FONT}" font-size="28" font-weight="800" fill="#fff">BẠN</text>
    <text transform="translate(78 ${T.y + T.h / 2}) rotate(-90)" text-anchor="middle" font-family="${FONT}" font-size="22" fill="${C.mute}">lưới</text>
    ${zoneSvg}${shotSvg}${marks}${col}
    ${footerSvg(W, H - 30)}
  </svg>`;
  return sharp(Buffer.from(svg)).composite([{ input: await logoCircle(90), left: W - 150, top: 40 }]).jpeg({ quality: 90 }).toBuffer();
}
async function makeDiagram(c, d) {
  const buf = await diagramImage(c, d);
  const file = newName('jpg');
  fs.writeFileSync(path.join(MEDIA_DIR, file), buf);
  return saveMedia(file, 'image', 'image/jpeg', c, 'Sơ đồ: ' + clean(d.title).slice(0, 80), { width: 1080, height: 1350 });
}

// Quyết định thiết kế cho bài: reel hoạt cảnh, sơ đồ, ảnh sản phẩm thiết kế, hoặc thẻ chữ.
// Ảnh THẬT (kho cửa hàng, Wikimedia Commons, ảnh hãng, album ảnh sản phẩm) giữ nguyên.
async function forPost(c, ov, diagram) {
  if (get('auto_creative') !== '1') return null;
  if (c.format === 'link') return null; // ảnh thật lấy từ bài gốc của nguồn chính thống
  const media = c.media || [];
  const src = m => m.type === 'media' ? (db.prepare('SELECT source FROM media WHERE id = ?').get(m.id) || {}).source : 'web';
  const keep = media.some(m => ['real', 'licensed', 'brand'].includes(src(m))) || media.length >= 2;
  if (c.motion && ov && ov.headline) {
    try {
      const id = await makeReel(c, ov);
      return { media: [{ type: 'media', id }], format: 'reel', creative: { kind: 'reel', overlay: ov } };
    } catch (e) { log('warn', 'Dựng reel lỗi, chuyển sang ảnh thiết kế: ' + e.message); }
  }
  if (keep) return null;
  if (diagram && (diagram.shots || []).length) {
    const id = await makeDiagram(c, diagram);
    return { media: [{ type: 'media', id }], format: 'photo', creative: { kind: 'diagram', overlay: ov, diagram } };
  }
  if (!ov || !ov.headline) return null;
  const id = await makeImage(c, ov);
  return { media: [{ type: 'media', id }], format: 'photo', creative: { kind: 'image', overlay: ov } };
}

// Ảnh bìa page 1640×924 (vùng an toàn ở giữa cho cả máy tính và điện thoại)
async function coverImage() {
  const W = 1640, H = 924;
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <rect width="${W}" height="${H}" fill="${C.deep}"/>
    <rect x="0" y="0" width="${W}" height="${H}" fill="${C.table}"/>
    <rect x="40" y="40" width="${W - 80}" height="${H - 80}" fill="none" stroke="#fff" stroke-width="8"/>
    <line x1="${W / 2}" y1="40" x2="${W / 2}" y2="${H - 40}" stroke="#fff" stroke-width="4" opacity=".35"/>
    <rect x="300" y="250" width="${W - 600}" height="430" rx="40" fill="${C.deep}" opacity=".94"/>
    <text x="${W / 2}" y="420" text-anchor="middle" font-family="${FONT}" font-size="104" font-weight="900" fill="#fff" letter-spacing="4">BÓNG BÀN VIỆT</text>
    <text x="${W / 2}" y="500" text-anchor="middle" font-family="${FONT}" font-size="44" font-weight="600" fill="#C9D6E8">Tư vấn chuẩn - Hàng chính hãng</text>
    <rect x="${W / 2 - 400}" y="550" width="800" height="84" rx="42" fill="${C.rubber}"/>
    <text x="${W / 2}" y="606" text-anchor="middle" font-family="${FONT}" font-size="38" font-weight="800" fill="#fff">Zalo 096.1269.386 · bongbanviet.com</text>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toBuffer();
}

module.exports = { forPost, makeImage, makeReel, makeDiagram, diagramImage, feedImage, coverImage, hasFfmpeg, PILLAR_TAG };
