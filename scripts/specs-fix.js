/* Bổ sung thông số còn thiếu + đưa mỗi hãng về một thang điểm (12/2026).
 *   node scripts/specs-fix.js            → xem trước
 *   node scripts/specs-fix.js --apply    → ghi vào http://localhost:24680
 * - Bàn Unrex: thêm thông số theo mô tả của nhà phân phối (hoachau.vn). Chỉ thêm khi sản phẩm chưa có thông số.
 * - Unrex Liberty Basic: điểm theo thang ~100 của Unrex (nguồn đại lý dungcubongban.vn).
 * - Unrex Coral: không nguồn nào công bố điểm → bỏ điểm thang 10 cũ để không lẫn thang.
 * - Mặt vợt Yinhe: bỏ hậu tố "/10" để mọi mặt Yinhe cùng hiện trên thang của hãng (tối đa 12).
 * Không đổi tên, giá, ảnh, mô tả. Chạy lại nhiều lần không sao. */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const APPLY = args.includes('--apply');
const BASE = arg('--base', 'http://localhost:24680').replace(/\/$/, '');
let TOKEN = arg('--token', process.env.ADMIN_TOKEN || '');

const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && String(v).trim()));
const table = t => clean({
  '🏓 Mặt bàn': t.top, '🎨 Bề mặt': t.finish, '🦵 Khung chân': t.frame, '📏 Bo viền': t.border, '🛞 Bánh xe': t.wheels, '📦 Kết cấu': t.fold, '🏷️ Thương hiệu': 'Unrex',
});
const UV = 'Sơn UV Multilayer chống xước, chống loá';
const W4 = '4 cặp bánh xe, có phanh';
const INF50 = { top: 'Gỗ MDF dày 25 mm', finish: UV, frame: 'Thép hộp 50 × 50 mm, mạ kẽm và sơn tĩnh điện', border: '50 mm', wheels: 'Bánh xe ổ bi TPR 100 mm' };
const TABLES = {
  'ban-unrex-a15': { top: 'Gỗ MDF dày 15 mm', border: '26 mm', wheels: W4 },
  'ban-unrex-a18': { top: 'Gỗ MDF dày 18 mm', frame: 'Thép hộp 30 × 30 mm', wheels: W4 },
  'ban-unrex-a25-xanh': { top: 'Gỗ MDF dày 25 mm', border: '50 mm', wheels: W4 },
  'ban-unrex-zen-4015': { top: 'Gỗ MDF dày 15 mm', finish: UV, wheels: 'Có bánh xe, có chốt khoá', fold: 'Gấp gọn thành 2 nửa riêng' },
  'ban-unrex-zen-4018': { top: 'Gỗ MDF dày 18 mm', border: '40 mm', wheels: W4 },
  'ban-unrex-zen-4025': { top: 'Gỗ MDF dày 25 mm', border: '40 mm', wheels: W4 },
  'ban-unrex-zen-5025': { top: 'Gỗ MDF dày 25 mm', border: '50 mm', wheels: W4 },
  'ban-unrex-infinity-h18': { top: 'Gỗ MDF dày 18 mm', finish: UV, frame: 'Thép hộp 40 × 40 mm', wheels: '8 bánh xe 75 mm, có khoá' },
  'ban-unrex-infinity-r25': { top: 'Gỗ MDF dày 25 mm', finish: UV, frame: 'Thép hộp 40 × 40 mm, sơn tĩnh điện', border: '40 × 20 mm, sơn tĩnh điện', wheels: '8 bánh xe, có khoá' },
  'ban-unrex-infinity-c25': INF50, 'ban-unrex-infinity-t25': INF50, 'ban-unrex-infinity-t25-black': INF50,
  'ban-unrex-ruhm-b00024': { top: 'Tấm Chipboard Đức', finish: 'Sơn Multilayer chống ẩm, chống rộp, chống loá' },
};
const RATE = /tốc độ|kiểm soát|xoáy/i;
// Đổi/xoá/thêm dòng theo nhãn, giữ thứ tự và các dòng khác.
function patch(specs, changes) {
  const out = {}; const used = new Set();
  for (const [k, v] of Object.entries(specs || {})) {
    const hit = changes.find(c => c.re.test(k));
    if (!hit) { out[k] = v; continue; }
    if (used.has(hit)) continue; used.add(hit);
    if (hit.value != null && hit.value !== '') out[hit.key] = hit.value;
  }
  for (const c of changes) if (!used.has(c) && c.value != null && c.value !== '') out[c.key] = c.value;
  return out;
}
const strip10 = (specs) => Object.fromEntries(Object.entries(specs || {}).map(([k, v]) => [k, RATE.test(k) ? String(v).replace(/^(\s*\d+(?:[.,]\d+)?)\s*\/\s*10\+*/, '$1').trim() : v]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function api(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(TOKEN ? { 'x-admin-token': TOKEN } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${url} → ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}

(async () => {
  if (APPLY && !TOKEN && process.env.ADMIN_PASSWORD) TOKEN = (await api('POST', '/api/admin/login', { password: process.env.ADMIN_PASSWORD })).token;
  const list = await api('GET', '/api/products?limit=5000'); const P = list.products || list;
  const bySlug = Object.fromEntries(P.map(p => [p.slug, p]));
  const backup = []; let n = 0;
  const save = async (cur, body, note) => {
    backup.push({ slug: cur.slug, specs: cur.specs, variants: cur.variants });
    console.log(`SỬA ${cur.slug} (${cur.name}) — ${note}`);
    if (APPLY) await api('PUT', '/api/products/' + cur.id, { name: cur.name, ...body });
    n++;
  };
  for (const [slug, t] of Object.entries(TABLES)) {
    const cur = bySlug[slug]; if (!cur) { console.log('  ! không có trên web:', slug); continue; }
    if (Object.keys(cur.specs || {}).length) continue;
    await save(cur, { specs: table(t) }, 'thêm thông số bàn');
  }
  let cur = bySlug['liberty-basic'];
  if (cur) {
    const specs = patch(cur.specs, [
      { re: /tốc độ/i, key: '⚡ Tốc độ', value: '106' }, { re: /kiểm soát/i, key: '🎯 Kiểm soát', value: '90' }, { re: /xoáy/i, key: '🌀 Trợ xoáy', value: '95' },
      { re: /cấu tạo|số lớp|cấu trúc/i, key: '🏗️ Cấu tạo', value: '5 lớp gỗ + 2 lớp Soft Carbon' },
    ]);
    if (!same(specs, cur.specs)) await save(cur, { specs }, 'điểm theo thang Unrex (nguồn đại lý)');
  }
  cur = bySlug['coral'];
  if (cur) {
    const specs = patch(cur.specs, [{ re: /tốc độ/i, key: 'x', value: null }, { re: /kiểm soát/i, key: 'x', value: null }, { re: /xoáy/i, key: 'x', value: null }]);
    if (!same(specs, cur.specs)) await save(cur, { specs }, 'bỏ điểm thang 10 (hãng không công bố)');
  }
  for (const p of P.filter(x => x.brand_slug === 'yinhe' && x.category_slug === 'mat-vot')) {
    const specs = strip10(p.specs); const variants = (p.variants || []).map(v => v.specs ? { ...v, specs: strip10(v.specs) } : v);
    if (same(specs, p.specs || {}) && same(variants, p.variants || [])) continue;
    await save(p, { specs, variants }, 'đưa điểm về thang của Yinhe');
  }
  console.log(`\n${APPLY ? 'Đã ghi' : 'Xem trước'}: ${n} sản phẩm → ${BASE}`);
  if (!APPLY || !n) return;
  const dir = process.env.SPECS_BACKUP_DIR || path.join(__dirname, 'pricing');
  const file = path.join(dir, `specs-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(backup, null, 1));
  console.log('Đã lưu dữ liệu cũ:', file);
})().catch(e => { console.error(e.message); process.exit(1); });
