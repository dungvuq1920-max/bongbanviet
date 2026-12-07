/* Cập nhật thông số + mô tả cho cốt vợt Unrex ĐANG CÓ.
 * Nguồn chính: hoachau.vn (nhà phân phối Unrex). Chỗ Hỏa Châu không ghi thì lấy số từ đại lý khác
 * (tienlinhsport.com, dungcubongban.vn) và đánh dấu `src: 'đại lý'`.
 *   node scripts/unrex-sync.js            → xem trước
 *   node scripts/unrex-sync.js --apply    → ghi vào http://localhost:24680
 * Không thêm sản phẩm mới, không đổi tên, giá, ảnh. Giữ thang điểm của Unrex (thang ~100, mẫu cao nhất 108). */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const APPLY = args.includes('--apply');
const BASE = arg('--base', 'http://localhost:24680').replace(/\/$/, '');
let TOKEN = arg('--token', process.env.ADMIN_TOKEN || '');
const DIR = path.join(__dirname, 'unrex');

const desc = {};
for (const part of fs.readFileSync(path.join(DIR, 'desc-blades.txt'), 'utf8').replace(/\r/g, '').split(/^=== /m).slice(1)) {
  const nl = part.indexOf('\n');
  desc[part.slice(0, nl).trim()] = part.slice(nl + 1).trim();
}
const SIZE = '157 x 150 mm';
// slug trên web → thông số
const BLADES = {
  'unrex-amber': { speed: 97, control: 94, plies: '3 lớp gỗ + 2 lớp carbon', thick: '7.1 mm', weight: '85 g', size: SIZE, tech: 'MCT, AVD, SPT, WBS' },
  'diamond-pro': { type: 'OFF+', speed: 98, control: 73, feel: 'Cứng', plies: '3 lớp gỗ + 2 lớp carbon, lớp ngoài Kiso Hinoki', thick: '7.2 mm', weight: '90 g' },
  'garnet-alc': { plies: 'Koto + Arylate Carbon đặt ngoài', thick: '5.7 mm' },
  'garnet-kc': { speed: 95, control: 97, spin: 102, plies: 'Koto + Kevlar Carbon đặt ngoài', thick: '5.9 mm', src: 'đại lý' },
  'garnet-zc': { speed: 108, control: 102, spin: 102, plies: 'Koto + Zylon Carbon đặt ngoài', thick: '5.7 mm' },
  'liberty-alc': { type: 'OFF+', speed: 96, control: 95, plies: '5 lớp gỗ + 2 lớp Arylate Carbon đặt trong', weight: '88 ±5 g' },
  'liberty': { speed: 95, control: 95, plies: '7 lớp gỗ, lớp ngoài Limba', thick: '6.8 mm', weight: '~90 g' },
  'liberty-power': { speed: 93, control: 92, plies: '5 lớp gỗ + 2 lớp Power Fiber Carbon, lớp ngoài Limba', thick: '5.7 mm', weight: '89 g' },
  'liberty-speed': { type: 'OFF+', speed: 99, control: 96, spin: 95, feel: 'Cứng', plies: '7 lớp gỗ, lớp ngoài Limba', thick: '6.8 mm', weight: '90 g' },
  'nova-carbon': { speed: 99, control: 72, plies: '5 lớp gỗ + 2 lớp carbon, lớp ngoài Limba', thick: '7.0 mm', weight: '84 g' },
  'opal': { speed: 96, control: 95, plies: '5 lớp gỗ + 2 lớp carbon', thick: '7.2 mm', weight: '89 g', size: SIZE, tech: 'MCT, AVD, SPT, OFT' },
  'ruby': { speed: 98, control: 94, plies: '5 lớp gỗ + 2 lớp carbon', thick: '7.3 mm', weight: '89 g', size: SIZE, tech: 'MCT, AVD, SPT, OFT' },
  'sapphire': { type: 'OFF+', speed: 98, control: 74, spin: 93, feel: 'Cứng', plies: '3 lớp gỗ + 2 lớp carbon', thick: '7.2 mm', weight: '90 g' },
  'topaz': { speed: 91, control: 85, feel: 'Trung bình, đàn hồi cao', plies: '7 lớp gỗ, lớp ngoài Brazilian Rosewood', weight: '90 g' },
  'topaz-carbon': { speed: 108, control: 105, spin: 102, plies: '3 lớp gỗ + 2 lớp Nano Carbon, lớp ngoài Kiso Hinoki', src: 'đại lý' },
  'topaz-zlc': { speed: 108, control: 102, spin: 98, plies: 'Kiso Hinoki + Zylon Carbon', thick: '7.1 mm' },
  'fullmen': { speed: 99, control: 72, plies: '5 lớp gỗ + 2 lớp carbon lưới, lớp ngoài Limba', thick: '7.0 mm', src: 'đại lý' },
};
const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && String(v).trim()));
const specs = b => clean({
  '📌 Phân loại': b.type,
  '⚡ Tốc độ': b.speed, '🎯 Kiểm soát': b.control, '🌀 Trợ xoáy': b.spin,
  '🤲 Cảm giác': b.feel,
  '⚖️ Trọng lượng': b.weight, '🏗️ Cấu tạo': b.plies, '📏 Độ dày': b.thick, '📐 Kích thước mặt vợt': b.size,
  '🔧 Công nghệ': b.tech,
  '🏷️ Thương hiệu': 'Unrex',
});
Object.keys(BLADES).forEach(k => { BLADES[k].speed = BLADES[k].speed && String(BLADES[k].speed); BLADES[k].control = BLADES[k].control && String(BLADES[k].control); BLADES[k].spin = BLADES[k].spin && String(BLADES[k].spin); });

async function api(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(TOKEN ? { 'x-admin-token': TOKEN } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${url} → ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}

(async () => {
  if (APPLY && !TOKEN && process.env.ADMIN_PASSWORD) TOKEN = (await api('POST', '/api/admin/login', { password: process.env.ADMIN_PASSWORD })).token;
  const list = await api('GET', '/api/products?brand=unrex&limit=1000');
  const existing = Object.fromEntries((list.products || list).map(p => [p.slug, p]));
  const backup = []; let n = 0;
  for (const [slug, b] of Object.entries(BLADES)) {
    const cur = existing[slug];
    if (!cur) { console.log('  ! không có trên web, bỏ qua:', slug); continue; }
    if (!desc[slug]) throw new Error('Thiếu mô tả cho ' + slug);
    backup.push({ slug, description: cur.description, specs: cur.specs });
    console.log(`CẬP NHẬT ${slug} (${cur.name}) — giá: ${cur.price || '—'}${b.src ? ' [điểm số từ ' + b.src + ']' : ''}`);
    if (APPLY) await api('PUT', '/api/products/' + cur.id, { name: cur.name, description: desc[slug], specs: specs(b) });
    n++;
  }
  console.log('Không đụng tới:', Object.values(existing).filter(p => !BLADES[p.slug]).map(p => p.name).join(', '));
  console.log(`\n${APPLY ? 'Đã ghi' : 'Xem trước'}: ${n} cập nhật → ${BASE}`);
  if (!APPLY) return;
  const file = path.join(process.env.UNREX_BACKUP_DIR || DIR, `unrex-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(backup, null, 1));
  console.log('Đã lưu dữ liệu cũ:', file);
})().catch(e => { console.error(e.message); process.exit(1); });
