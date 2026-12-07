/* Cập nhật thông số + mô tả cho hàng Yinhe ĐANG CÓ theo trang hãng yinhe1986.cn (dữ liệu thô: scripts/yinhe/site.json).
 *   node scripts/yinhe-sync.js            → xem trước
 *   node scripts/yinhe-sync.js --apply    → ghi vào http://localhost:24680
 * Không thêm sản phẩm mới, không đổi tên, giá, ảnh. Giữ thang điểm của Yinhe (cốt thang 10, mặt vợt tới 12).
 * Cốt vợt: thay các dòng thông số hãng có công bố + mô tả (scripts/yinhe/desc-blades.txt).
 * Mặt vợt: chỉ thay thông số; mô tả theo từng phiên bản được giữ nguyên. */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const APPLY = args.includes('--apply');
const BASE = arg('--base', 'http://localhost:24680').replace(/\/$/, '');
let TOKEN = arg('--token', process.env.ADMIN_TOKEN || '');
const DIR = path.join(__dirname, 'yinhe');

const desc = {};
for (const part of fs.readFileSync(path.join(DIR, 'desc-blades.txt'), 'utf8').replace(/\r/g, '').split(/^=== /m).slice(1)) {
  const nl = part.indexOf('\n');
  desc[part.slice(0, nl).trim()] = part.slice(nl + 1).trim();
}

const NEAR = 'gần – trung bàn', FAR = 'trung – xa bàn';
const ply = (w, f, note) => (f ? `${w} lớp gỗ + ${f} lớp sợi` : `${w} lớp gỗ`) + (note ? ` (${note})` : '');
// slug → thông số hãng công bố. null = xoá dòng đó (điểm số không phải của hãng).
const BLADES = {
  't-1s': { type: `Tấn công uy lực, ${NEAR}`, speed: '10', control: '7', plies: ply(3, 2), thick: '7.4 ±0.2 mm' },
  't-2s': { type: `Tấn công uy lực, ${NEAR}`, speed: '9+', control: '8', plies: ply(3, 2), thick: '6.4 ±0.2 mm' },
  't-3s': { type: `Tấn công nhanh, ${NEAR}`, speed: '10', control: '7', plies: ply(4, 3), thick: '6.8 ±0.2 mm' },
  't-4s': { type: `Tấn công uy lực, ${FAR}`, speed: '10+', control: '6', plies: ply(5, 4), thick: '6.0 ±0.2 mm' },
  't-5s': { type: `Tấn công nhanh – giật xoáy, ${FAR}`, speed: '10', control: '6', plies: ply(5, 2), thick: '6.0 ±0.2 mm' },
  't-6s': { type: `Tấn công nhanh – giật xoáy, ${NEAR}`, speed: '9+', control: '8', plies: ply(3, 2), thick: '6.0 ±0.2 mm' },
  't-7s': { type: 'Giật xoáy toàn diện', speed: '9', control: '8', plies: ply(3, 2), thick: '6.0 ±0.2 mm' },
  't-8s': { type: `Tấn công nhanh – giật xoáy, ${FAR}`, speed: '9', control: '8', plies: ply(5, 2), thick: '6.8 ±0.2 mm' },
  't-9': { type: 'Chuyên gai dài – hai mặt khác tính chất', speed: 'Thuận tay 9 / Trái tay 8', control: '8', plies: ply(5, 1), thick: '9.0 ±0.2 mm' },
  't-9-pro': { type: 'Chuyên gai dài – hai mặt khác tính chất', speed: 'Thuận tay 9 / Trái tay 8', control: '8', plies: ply(5, 1), thick: '9.0 ±0.2 mm' },
  't-10s': { type: `Tấn công uy lực, ${NEAR}`, speed: '10', control: '7', plies: ply(5, 2), thick: '10.0 ±0.2 mm' },
  't-11s': { type: `Tấn công nhanh – giật xoáy, ${NEAR}`, speed: '10', control: '10', plies: ply(5, 2), thick: '7.5 ±0.2 mm' },
  'n-10s': { type: 'Tấn công nhanh – giật xoáy', speed: '8', control: '8', plies: ply(5, 0), thick: '6.6 ±0.2 mm' },
  'm901': { type: `Tấn công nhanh – giật xoáy, ${NEAR}`, speed: '9', control: '9', plies: ply(5, 2, 'sợi PLC bất đối xứng'), thick: '5.7 mm', weight: '88 ±3 g', handle: 'CS (cán dọc), FL (loe)' },
  'pro-12s': { type: 'Kiểm soát – giật xoáy', speed: null, control: null, plies: 'Bất đối xứng: một mặt sợi KLC đặt trong + gỗ limba, một mặt sợi ALC đặt ngoài + gỗ koto', thick: null, handle: 'CS (cán dọc), FL (loe), ST (thẳng)' },
  'no-01': { type: 'Tấn công – giật xoáy', speed: null, control: null, plies: 'Sợi ALC xanh đặt ngoài', thick: '5.6 – 5.8 mm' },
};
// Đổi/xoá/thêm dòng theo nhãn (bỏ emoji khi so), giữ thứ tự và các dòng khác của shop (trọng lượng, kích thước, xuất xứ…).
function patch(specs, changes) {
  const out = {}; const used = new Set();
  for (const [k, v] of Object.entries(specs || {})) {
    const hit = changes.find(c => c.re.test(k));
    if (!hit) { out[k] = v; continue; }
    used.add(hit);
    if (hit.value != null && hit.value !== '') out[hit.key] = hit.value;
  }
  for (const c of changes) if (!used.has(c) && c.value != null && c.value !== '') out[c.key] = c.value;
  return out;
}
const bladeSpecs = (cur, b) => patch(cur, [
  { re: /phân loại/i, key: '📌 Phân loại', value: b.type },
  { re: /tốc độ/i, key: '⚡ Tốc độ', value: b.speed },
  { re: /kiểm soát/i, key: '🎯 Kiểm soát', value: b.control },
  { re: /độ xoáy/i, key: '🌀 Độ xoáy', value: null },
  { re: /trọng lượng/i, key: '⚖️ Trọng lượng', value: b.weight === undefined ? (Object.entries(cur || {}).find(([k]) => /trọng lượng/i.test(k)) || [])[1] : b.weight },
  { re: /cấu tạo/i, key: '🏗️ Cấu tạo', value: b.plies },
  { re: /độ dày/i, key: '📏 Độ dày', value: b.thick },
  { re: /kiểu cán/i, key: '✋ Kiểu cán', value: b.handle === undefined ? (Object.entries(cur || {}).find(([k]) => /kiểu cán/i.test(k)) || [])[1] : b.handle },
]);

// Mặt vợt: slug → { variants: tên phiên bản áp dụng (bỏ trống = thông số cấp sản phẩm), … }
const RUBBERS = {
  'yinhe-9000e': { variants: ['9000E'], type: 'Mặt phẳng – kiểm soát kết hợp tấn công', speed: '8', spin: '7', hard: 'Mềm / Trung bình', thick: '2.2 mm' },
  'yinhe-955': { variants: ['955 (Có Lót)', '955 (Không Lót)'], type: 'Gai dài – công thủ biến hoá', speed: '6.5', spin: '3.5' },
  'yinhe-neptune': { variants: ['Neptune (Có Lót)', 'Neptune (Không Lót)'], type: 'Gai dài – phòng thủ phản công', speed: '6.5', spin: '4' },
  'yinhe-pluto': { variants: ['Pluto (Có Lót)', 'Pluto (Không Lót)'], speed: '9.5', spin: '6.5' },
  'yinhe-mars-ii': { variants: [], type: 'Mặt phẳng không dính – giật xoáy, tấn công nhanh', speed: '12', spin: '8', hard: 'Mềm / Trung bình', thick: '2.2 mm' },
};
const rubberSpecs = (cur, r) => patch(cur, [
  ...(r.type ? [{ re: /phân loại/i, key: '📌 Phân loại', value: r.type }] : []),
  { re: /tốc độ/i, key: '⚡ Tốc độ', value: r.speed },
  { re: /độ xoáy/i, key: '🌀 Độ xoáy', value: r.spin },
  { re: /kiểm soát/i, key: '🛡️ Kiểm soát', value: null },
  ...(r.hard ? [{ re: /độ cứng/i, key: '🧽 Độ cứng', value: r.hard }] : []),
  ...(r.thick ? [{ re: /độ dày/i, key: '📏 Độ dày lót', value: r.thick }] : []),
]);

async function api(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(TOKEN ? { 'x-admin-token': TOKEN } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${url} → ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}

(async () => {
  if (APPLY && !TOKEN && process.env.ADMIN_PASSWORD) TOKEN = (await api('POST', '/api/admin/login', { password: process.env.ADMIN_PASSWORD })).token;
  const list = await api('GET', '/api/products?brand=yinhe&limit=1000');
  const existing = Object.fromEntries((list.products || list).map(p => [p.slug, p]));
  const same = (a, b) => String(a).toLowerCase().trim() === String(b).toLowerCase().trim();
  const backup = []; let n = 0;
  const save = async (cur, body) => {
    backup.push({ slug: cur.slug, description: cur.description, specs: cur.specs, variants: cur.variants });
    console.log(`CẬP NHẬT ${cur.slug} (${cur.name}) — giá: ${cur.price || (cur.variants || []).map(v => v.price).join('/') || '—'}`);
    if (APPLY) await api('PUT', '/api/products/' + cur.id, { name: cur.name, ...body });
    n++;
  };
  for (const [slug, b] of Object.entries(BLADES)) {
    const cur = existing[slug];
    if (!cur) { console.log('  ! không có trên web, bỏ qua:', slug); continue; }
    if (!desc[slug]) throw new Error('Thiếu mô tả cho ' + slug);
    await save(cur, { description: desc[slug], specs: bladeSpecs(cur.specs, b) });
  }
  for (const [slug, r] of Object.entries(RUBBERS)) {
    const cur = existing[slug];
    if (!cur) { console.log('  ! không có trên web, bỏ qua:', slug); continue; }
    if (!r.variants.length) { await save(cur, { specs: rubberSpecs(cur.specs, r) }); continue; }
    const miss = r.variants.filter(v => !(cur.variants || []).some(x => same(x.name, v)));
    if (miss.length) console.log('  ! không thấy phiên bản:', slug, miss.join(', '));
    await save(cur, { variants: (cur.variants || []).map(v => r.variants.some(x => same(x, v.name)) ? { ...v, specs: rubberSpecs(v.specs, r) } : v) });
  }
  const touched = new Set([...Object.keys(BLADES), ...Object.keys(RUBBERS)]);
  console.log('Không đụng tới:', Object.values(existing).filter(p => !touched.has(p.slug)).map(p => p.name).join(', '));
  console.log(`\n${APPLY ? 'Đã ghi' : 'Xem trước'}: ${n} cập nhật → ${BASE}`);
  if (!APPLY) return;
  const file = path.join(process.env.YINHE_BACKUP_DIR || DIR, `yinhe-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(backup, null, 1));
  console.log('Đã lưu dữ liệu cũ:', file);
})().catch(e => { console.error(e.message); process.exit(1); });
