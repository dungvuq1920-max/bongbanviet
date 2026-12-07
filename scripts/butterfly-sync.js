/* Đồng bộ cốt Shakehand + mặt vợt Butterfly (dữ liệu lấy từ butterfly-global.com, lưu ở scripts/butterfly/).
 *   node scripts/butterfly-sync.js                      → xem trước
 *   node scripts/butterfly-sync.js --apply              → ghi vào http://localhost:24680
 *   $env:ADMIN_PASSWORD='...'; node scripts/butterfly-sync.js --apply --base https://bongbanviet.com
 * Giá đang có được giữ nguyên; sản phẩm mới để trống giá ("Liên hệ báo giá"). */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const APPLY = args.includes('--apply');
const BASE = arg('--base', 'http://localhost:24680').replace(/\/$/, '');
let TOKEN = arg('--token', process.env.ADMIN_TOKEN || '');
const DIR = path.join(__dirname, 'butterfly');

const data = JSON.parse(fs.readFileSync(path.join(DIR, 'data.json'), 'utf8'));
const byId = Object.fromEntries(data.map(p => [p.id, p]));
const desc = {};
for (const f of fs.readdirSync(DIR).filter(f => /^desc-.*\.txt$/.test(f))) {
  for (const part of fs.readFileSync(path.join(DIR, f), 'utf8').split(/^=== /m).slice(1)) {
    const nl = part.indexOf('\n');
    desc[part.slice(0, nl).trim()] = part.slice(nl + 1).trim();
  }
}

const slugify = s => s.toLowerCase().replace(/α/g, '-alpha').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const SLUG_OVERRIDE = { '30091': 'saridus' };

const RUBBER_FAMILIES = [
  { slug: 'dignics-05', name: 'Dignics', ids: ['06040', '06070', '06060', '06050'],
    intro: 'Dignics là dòng mặt vợt cao cấp của Butterfly dùng lót Spring Sponge X cùng lớp mặt chống mài mòn, gồm bốn phiên bản: 05 (thiên xoáy), 80 (cân bằng), 64 (thiên tốc độ) và 09C (bám dính). Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'tenergy-05', name: 'Tenergy', ids: ['05800', '06030', '06090', '05810', '05820', '05930'],
    intro: 'Tenergy là dòng mặt vợt kết hợp công nghệ High Tension với lót Spring Sponge đã làm nên tên tuổi Butterfly, gồm các phiên bản 05, 05 Hard, 19, 25, 64 và 80. Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'tenergy-25-fx', name: 'Tenergy FX', ids: ['05900', '05910', '05920', '05940'],
    intro: 'Tenergy FX là các phiên bản Tenergy dùng lót Spring Sponge mềm hơn (32 độ), tăng kiểm soát mà không mất hiệu năng. Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'glayzer', name: 'Glayzer', ids: ['06100', '06110'],
    intro: 'Glayzer là dòng mặt vợt dùng lót Spring Sponge X màu xám, mang hiệu năng cao đến với người chơi ở nhiều trình độ, gồm Glayzer và Glayzer 09C (bám dính). Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'sriver', name: 'Sriver', ids: ['05050', '05380'],
    intro: 'Sriver là dòng mặt gai ngược kinh điển của Butterfly, ra mắt từ năm 1967, gồm Sriver và Sriver EL. Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'impartial', name: 'Impartial', ids: ['00420', '00410'],
    intro: 'Impartial là dòng mặt gai ngắn High Tension của Butterfly, gồm XS (thiên giật xoáy) và XB (cân bằng công – thủ). Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'ilius', name: 'Ilius', ids: ['00430', '00450'],
    intro: 'Ilius là dòng mặt gai dài của Butterfly dùng lót Absorber Sponge, gồm Ilius B (biến hoá, dễ tấn công) và Ilius S (ổn định, dễ chặn). Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'feint', name: 'Feint', ids: ['00320', '00190', '00070', '00060'],
    intro: 'Feint là dòng mặt gai dài của Butterfly, gồm Feint Long III, Feint Long II, Feint Soft và Feint OX (không lót). Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
];

const ORIGIN = { Japan: ['🇯🇵 Xuất xứ', 'Nhật Bản'], China: ['🇨🇳 Xuất xứ', 'Trung Quốc'] };
function origin(s, out) { const o = ORIGIN[s['Country of origin']]; if (o) out[o[0]] = o[1]; else if (s['Country of origin']) out['🌍 Xuất xứ'] = s['Country of origin']; }
const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && String(v).trim()));

function bladeSpecs(s) {
  const structure = String(s.Structure || '')
    .replace(/(\d)-ply( wood)?/, '$1 lớp gỗ')
    .replace(/\+ 2 (.+?)(\s*\[Innerfiber\])?$/, (_m, f, inner) => `+ 2 lớp ${f}${inner ? ' (Innerfiber – sợi nằm sát lõi)' : ''}`);
  const out = {
    '📌 Phân loại': { 'Offensive shakehand': 'Tấn công – Shakehand', 'Defensive shakehand': 'Phòng thủ – Shakehand' }[s.Type] || s.Type,
    '⚡ Độ nảy (Reaction)': s['Reaction property'],
    '〰️ Độ rung (Vibration)': s['Vibration property'],
    '🏗️ Cấu tạo': structure,
    '📏 Độ dày': s.Thickness,
    '📐 Kích thước mặt vợt': String(s['Head size'] || '').replace('×', ' × '),
    '✋ Kiểu cán': [...String(s.Code || '').matchAll(/\b(FL|ST|AN)\b/g)].map(m => m[1]).join(', '),
    '🤚 Kích thước cán (dài × dày × rộng đuôi)': s['Handle size 1)'],
    '🔖 Mã sản phẩm': s.Code,
  };
  origin(s, out);
  return clean(out);
}

const RUBBER_TYPE = {
  'High Tension pimples-in': 'Gai ngược High Tension',
  'High friction High Tension pimples-in': 'Gai ngược bám dính High Tension',
  'Pimples-in': 'Gai ngược',
  'High friction pimples-in': 'Gai ngược bám dính',
  'High Tension pimples-out': 'Gai ngắn High Tension',
  'Pimples-out': 'Gai ngắn',
  'Long pimpled': 'Gai dài',
  'Anti-spin': 'Anti (phản xoáy)',
};
const perf = v => v == null ? v : String(v).replace(/^\(Pimples-out\)\s*(\S+)$/, '$1 (thang gai ngắn)').replace(/^\[Total\]\s*/, '');
function rubberSpecs(s) {
  const th = String(s['Sponge thickness'] || '').split(',').map(x => x.trim()).filter(Boolean);
  const nums = th.filter(x => !isNaN(parseFloat(x))).sort((a, b) => parseFloat(a) - parseFloat(b));
  const thickness = nums.length ? nums.join(' / ') + ' mm' + (th.includes('OX') ? ' / OX (không lót)' : '') : '';
  const hard = s['Sponge hardness'];
  const out = {
    '📌 Phân loại': RUBBER_TYPE[s.Type] || s.Type,
    '🏗️ Công nghệ': s.Technology,
    '⚡ Tốc độ': perf(s.Speed),
    '🌀 Độ xoáy': perf(s.Spin),
    '🌈 Độ vòng cung (Arc)': perf(s.Arc),
    '⚖️ Độ ổn định (Stability)': perf(s.Stability),
    '🎲 Độ biến hoá (Variation)': perf(s.Variation),
    '🧽 Độ cứng lót': hard === 'Without sponge' ? 'Không lót' : hard,
    '📏 Độ dày lót': thickness,
    '🎨 Màu sắc': String(s['Sheet color'] || '').toLowerCase().replace('red', 'Đỏ').replace('black', 'Đen'),
    '🔖 Mã sản phẩm': s.Code,
  };
  origin(s, out);
  return clean(out);
}

function need(id) { if (!desc[id]) throw new Error('Thiếu mô tả cho ' + id); return desc[id]; }

function buildTargets() {
  const out = [];
  for (const p of data.filter(p => p.kind === 'blade')) {
    out.push({ slug: SLUG_OVERRIDE[p.id] || slugify(p.name), name: p.name, category_slug: 'cot-vot',
      description: need(p.id), specs: bladeSpecs(p.specs), images: p.images, variants: [] });
  }
  const inFamily = new Set(RUBBER_FAMILIES.flatMap(f => f.ids));
  for (const f of RUBBER_FAMILIES) {
    out.push({ slug: f.slug, name: f.name, category_slug: 'mat-vot', description: f.intro, specs: {},
      images: [byId[f.ids[0]].images[0]],
      variants: f.ids.map(id => ({ name: byId[id].name, price: '', image: byId[id].images[0], specs: rubberSpecs(byId[id].specs), desc: need(id) })) });
  }
  for (const p of data.filter(p => p.kind === 'rubber' && !inFamily.has(p.id))) {
    out.push({ slug: slugify(p.name), name: p.name, category_slug: 'mat-vot',
      description: need(p.id), specs: rubberSpecs(p.specs), images: p.images, variants: [] });
  }
  return out;
}

async function api(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(TOKEN ? { 'x-admin-token': TOKEN } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${url} → ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}

(async () => {
  const targets = buildTargets();
  // Đặt biến môi trường ADMIN_PASSWORD để script tự đăng nhập (mật khẩu không nằm trong lệnh hay lịch sử).
  if (APPLY && !TOKEN && process.env.ADMIN_PASSWORD) TOKEN = (await api('POST', '/api/admin/login', { password: process.env.ADMIN_PASSWORD })).token;
  const list = await api('GET', '/api/products?brand=butterfly&limit=1000');
  const existing = Object.fromEntries((list.products || list).map(p => [p.slug, p]));
  let created = 0, updated = 0;
  const backup = [];
  for (const t of targets) {
    const cur = existing[t.slug];
    if (cur) {
      const oldVariants = Array.isArray(cur.variants) ? cur.variants : [];
      const variants = t.variants.map(v => { const o = oldVariants.find(x => x.name === v.name); return { ...v, price: o ? (o.price || '') : '' }; });
      const lost = oldVariants.filter(o => !variants.some(v => v.name === o.name));
      if (lost.length) console.log('  ! giữ lại phiên bản không có trên web Butterfly:', lost.map(v => v.name).join(', '));
      backup.push({ slug: cur.slug, name: cur.name, description: cur.description, specs: cur.specs, images: cur.images, variants: cur.variants });
      console.log(`CẬP NHẬT ${t.slug} — giá: ${cur.price || variants.map(v => v.price || 'liên hệ').join('/') || '—'}`);
      if (APPLY) await api('PUT', '/api/products/' + cur.id, { name: t.name, description: t.description, specs: t.specs, images: t.images, variants: [...variants, ...lost] });
      updated++;
    } else {
      console.log(`THÊM MỚI ${t.slug} (${t.name}) — liên hệ báo giá`);
      if (APPLY) await api('POST', '/api/products', { ...t, brand_slug: 'butterfly', price: '', in_stock: false, featured: false, condition: 'new' });
      created++;
    }
  }
  const untouched = Object.keys(existing).filter(s => !targets.some(t => t.slug === s));
  if (untouched.length) console.log('Không đụng tới (không có trên web Butterfly):', untouched.join(', '));
  console.log(`\n${APPLY ? 'Đã ghi' : 'Xem trước'}: ${updated} cập nhật, ${created} thêm mới → ${BASE}`);
  if (!APPLY) return;
  const file = path.join(process.env.BUTTERFLY_BACKUP_DIR || DIR, `butterfly-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(backup, null, 1));
  console.log('Đã lưu dữ liệu cũ:', file);

  const after = await api('GET', '/api/products?brand=butterfly&limit=1000');
  let ok = 0;
  for (const p of (after.products || after).filter(p => targets.some(t => t.slug === p.slug))) {
    try { const r = await api('POST', '/api/admin/images/normalize/' + p.id, {}); if (r.errors && r.errors.length) console.log('  ảnh lỗi', p.slug, r.errors.join('; ')); else ok++; }
    catch (e) { console.log('  ảnh lỗi', p.slug, e.message); }
  }
  console.log(`Đã chuẩn hoá ảnh cho ${ok} sản phẩm.`);
})().catch(e => { console.error(e.message); process.exit(1); });
