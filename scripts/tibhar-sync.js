/* Đồng bộ cốt + mặt vợt Tibhar. Chữ và thông số lấy từ catalogue Tibhar 2026/2027 (scripts/tibhar/catalog.json),
 * ảnh tải từ tibhar.info (images/products/tb-*.webp), mô tả tiếng Việt ở scripts/tibhar/desc-*.txt.
 *   node scripts/tibhar-sync.js            → xem trước
 *   node scripts/tibhar-sync.js --apply    → ghi vào http://localhost:24680
 * Giá đang có được giữ nguyên; sản phẩm mới để trống giá ("Liên hệ báo giá"). Giữ thang điểm của Tibhar. */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const APPLY = args.includes('--apply');
const BASE = arg('--base', 'http://localhost:24680').replace(/\/$/, '');
let TOKEN = arg('--token', process.env.ADMIN_TOKEN || '');
const DIR = path.join(__dirname, 'tibhar');

const cat = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(DIR, 'catalog.json'), 'utf8')).map(p => [p.key, p]));
const desc = {};
for (const f of fs.readdirSync(DIR).filter(f => /^desc-.*\.txt$/.test(f))) {
  for (const part of fs.readFileSync(path.join(DIR, f), 'utf8').replace(/\r/g, '').split(/^=== /m).slice(1)) {
    const nl = part.indexOf('\n');
    desc[part.slice(0, nl).trim()] = part.slice(nl + 1).trim();
  }
}
const need = k => { if (!desc[k]) throw new Error('Thiếu mô tả cho ' + k); return desc[k]; };
const item = k => { if (!cat[k]) throw new Error('Không có trong catalogue: ' + k); return cat[k]; };
const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && String(v).trim()));

/* ---- Cốt vợt ---- */
// key catalogue → slug đang có trên web (tên trên web được giữ nguyên)
const BLADE_EXISTING = {
  'alexis-lebrun-krypto-carbon': 'iv-s', 'alexis-lebrun-off': 'alexis-lebrun-off', 'felix-lebrun-off': 'felix-lebrun-off',
  'felix-lebrun-hyper-carbon-inner': 'felix-lebrun-hyper-carbon', 'dynamic-j7': 'dynamic-j7', 'mk-7': 'mk-7', 'mk-carbon': 'mk-carbon',
  'zodiac-libra-zac': 'libra-zac-zodiac-series', 'hybrid-ac-inside': 'hybrid-ac-inside', 'kratos': 'kratos', 'kinetic-speed': 'kinetic-speed',
  'nuytinck-hybrid-zc': 'nuytinck-hybrid-zc', 'force-pro-black-edition': 'samsonov-force-pro-black-edition', 'vs-unlimited': 'vs-unlimited',
  'drinkhall-power-spin-carbon': 'drinkhall-power-spin-carbon', 'black-carbon': 'black-carbon', 'triple-carbon': 'triple-carbon',
  'samsonov-stratus-carbon': 'samsonov-stratus-carbon', 'lebesson': 'e-lebesson', 'szocs-signature-1': 'szocs-signature-1',
};
const BLADE_NEW_SLUG = { 'iv-s': 'tibhar-iv-s', 'match': 'tibhar-match', 'smash': 'tibhar-smash', 'champ': 'tibhar-champ', 'ak23': 'ak-23' };
const BLADE_NEW_NAME = { 'felix-lebrun-all': 'FÉLIX LEBRUN ALL', 'ak23': 'AK 23' };

const STRATEGY = s => {
  const u = String(s || '').toUpperCase().replace(/\s+/g, '');
  const kind = /DEF/.test(u) ? 'Phòng thủ' : /OFF/.test(u) && /ALL/.test(u) ? 'Toàn diện – tấn công' : /OFF/.test(u) ? 'Tấn công' : /ALL/.test(u) ? 'Toàn diện' : '';
  return kind ? `${kind} (${u.replace(/\//g, ' / ')})` : u;
};
const HANDLE = { concave: 'FL (loe)', anatomic: 'AN (bầu)', straight: 'ST (thẳng)', conic: 'Conic (côn)' };
function bladeSpecs(p) {
  const f = p.L;
  const plies = String(f.Plies || '');
  const m = plies.match(/^(\d)\+(\d)$/);
  const handles = String(f.Handles || f.Handle || '').replace(/-\s+/g, '').split(',').map(s => s.trim()).filter(h => HANDLE[h]).map(h => HANDLE[h]);
  return clean({
    '📌 Phân loại': STRATEGY(f.Strategy),
    '⚡ Tốc độ': String(f.Speed || '').replace(/\s*\/\s*/, ' / '),
    '🎯 Kiểm soát': String(f.Control || '').replace(/\s*\/\s*/, ' / '),
    '⚖️ Trọng lượng': f.Weight,
    '🏗️ Cấu tạo': m ? `${m[1]} lớp gỗ + ${m[2]} lớp sợi` : plies ? plies + ' lớp gỗ' : '',
    '✋ Kiểu cán': handles.join(', '),
  });
}

/* ---- Mặt vợt ---- */
const COLOUR = { red: 'Đỏ', black: 'Đen', green: 'Xanh lá', blue: 'Xanh dương', violet: 'Tím', pink: 'Hồng' };
const colours = (...lists) => [...new Set(lists.flatMap(s => String(s || '').split(',').map(x => x.trim()).filter(Boolean)))].map(c => COLOUR[c] || c).join(', ');
const rubberType = p => p.page <= 23 ? 'Gai ngược' : p.page <= 25 ? 'Gai ngắn' : p.page <= 27 ? 'Gai dài' : p.page === 28 ? 'Gai ngược phòng thủ' : /ELLEN/.test(p.name) ? 'Anti (phản xoáy)' : 'Gai ngược';
const EVO_STRATEGY = { MX: 'OFF+', EL: 'OFF', FX: 'OFF-' };
function rubberSpecs(p, o = {}) {
  const f = p.L;
  const pick = (v, i) => o.half == null ? v : String(v || '').split('/')[o.half].trim() + (i ? '' : '');
  let sponge = String(f.Sponge || ''), hard = f['Sp. hardness'] || '', whole = /INFINITY/.test(p.name);
  const rh = sponge.match(/^(.*?)\s*Rubber hardness:\s*(.*?)\s*\*?$/);
  if (rh) { sponge = rh[1]; hard = rh[2].replace(/\s*–\s*/, '–') + '°'; whole = true; }
  sponge = sponge.replace(/\s*mm\s*\|/g, ' |').replace(/\s*\|\s*/g, ' / ').replace(/^OX$/, 'OX (không lót)').replace(/^OX \/ /, 'OX (không lót) / ');
  let strategy = f.Strategy || '';
  if (!strategy) { const e = p.name.match(/EVOLUTION (MX|EL|FX)/); if (e) strategy = EVO_STRATEGY[e[1]]; }
  if (o.half != null) { hard = String(hard).split('/')[o.half]; strategy = o.half === 0 ? 'DEF' : 'DEF+'; }
  return clean({
    '📌 Phân loại': rubberType(p),
    '🧭 Lối chơi': STRATEGY(strategy),
    '⚡ Tốc độ': pick(f.Speed),
    '🎯 Kiểm soát': pick(f.Control),
    '🌀 Độ xoáy': pick(f.Spin),
    [whole ? '🧽 Độ cứng (đo cả mặt và lót)' : '🧽 Độ cứng lót']: String(hard).replace(/\s*–\s*/g, '–').replace(/(\d)\.(\d)/g, '$1,$2'),
    '📏 Độ dày lót': sponge.replace(/(\d)\.(\d)/g, '$1,$2'),
    '🎨 Màu sắc': colours(o.colours || f.Colours || 'red, black'),
  });
}
// variant: [tên trên web, key catalogue, tuỳ chọn]
const QX_ALL = 'red, black, green, blue, violet, pink';
const RUBBERS = [
  { slug: 'tibhar-infinity', name: 'Infinity', v: [['Infinity MX-P', 'infinity-mx-p'], ['Infinity MX-S', 'infinity-mx-s']],
    intro: 'Infinity là dòng mặt vợt cao cấp mới nhất của Tibhar, kế thừa hơn mười năm phát triển dòng Evolution: lớp mặt công nghệ Pro Traction cùng lót Red Energy / Red Matrix Sponge. Gồm MX-P (thiên tốc độ) và MX-S (thiên xoáy). Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'hybrid-k3', name: 'Hybrid K3', v: [['Hybrid K3', 'hybrid-k3'], ['Hybrid K3 PRO', 'hybrid-k3-pro'], ['Hybrid K3 FX', 'hybrid-k3-fx']],
    intro: 'Hybrid K3 là dòng mặt vợt bám dính của Tibhar: bề mặt dính kiểu Trung Quốc kết hợp lót căng kiểu châu Âu. Gồm K3 (53°), K3 Pro (55°, cứng nhất) và K3 FX (48°, mềm nhất). Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'hybrid-mk-pro', name: 'Hybrid MK', v: [['Hybrid MK', 'hybrid-mk'], ['Hybrid MK Pro', 'hybrid-mk-pro'], ['Hybrid MK FX', 'hybrid-mk-fx']],
    intro: 'Hybrid MK là dòng mặt vợt bám dính phát triển cùng Kenta Matsudaira: bóng lưu lâu, xoáy cao, phản hồi rõ. Gồm MK (48°), MK Pro (51°, nhanh nhất) và MK FX (44°, mềm nhất). Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'hybrid-k1-european-version', name: 'Hybrid K1 European Version', k: 'hybrid-k1-european-version' },
  { slug: 'evolution-el-d', name: 'Evolution', v: [['Evolution EL-D', 'evolution-el-d'], ['Evolution EL-P', 'evolution-el-p'], ['Evolution EL-S', 'evolution-el-s'], ['Evolution FX-D', 'evolution-fx-d'], ['Evolution FX-P', 'evolution-fx-p'], ['Evolution FX-S', 'evolution-fx-s'], ['Evolution MX-D', 'evolution-mx-d'], ['Evolution MX-P', 'evolution-mx-p'], ['Evolution MX-P 50', 'evolution-mx-p-50'], ['Evolution MX-S', 'evolution-mx-s']],
    intro: 'Evolution là dòng mặt vợt tấn công chủ lực của Tibhar, một trong những dòng được dùng nhiều nhất từ phong trào đến chuyên nghiệp. Ba độ cứng MX (cứng), EL (trung bình), FX (mềm), mỗi độ cứng có bản P (thiên tốc độ), S (thiên xoáy) và D (lót Red Energy Sponge mới); thêm MX-P 50 lót cứng hơn. Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'quantum-x-pro', name: 'QUANTUM X PRO', v: [['QUANTUM X PRO', 'quantum-x-pro', { colours: QX_ALL }], ['Quantum X PRO SOFT', 'quantum-x-pro-soft', { colours: 'red, black, blue, pink' }]],
    intro: 'Quantum X Pro là dòng mặt vợt tấn công dùng công nghệ POP (Performance On Point) của Tibhar, có nhiều màu ngoài đỏ và đen. Gồm Quantum X Pro (47,5°) và Quantum X Pro Soft (42,5°). Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'aurus', name: 'Aurus', v: [['Aurus', 'aurus'], ['Aurus Prime', 'aurus-prime'], ['Aurus Select', 'aurus-select'], ['Aurus Soft', 'aurus-soft'], ['Aurus Sound', 'aurus-sound']],
    intro: 'Aurus là dòng mặt vợt tấn công tầm trung của Tibhar với công nghệ SPI (Speedglue-Effect-Inside). Gồm Aurus (47,5°), Aurus Soft (42,5°), Aurus Sound (35°) và hai bản công nghệ SSP mặt mỏng lót dày: Aurus Prime, Aurus Select. Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'tibhar-genius', name: 'Genius', v: [['Genius', 'genius']],
    intro: 'Genius là dòng mặt vợt tấn công thiên xoáy của Tibhar. Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'nimbus', name: 'Nimbus', v: [['Nimbus', 'nimbus'], ['Nimbus Soft', 'nimbus-soft'], ['Nimbus Sound', 'nimbus-sound']],
    intro: 'Nimbus là dòng mặt vợt tấn công giá dễ chịu của Tibhar, cho cảm giác như vừa dán keo tăng lực. Gồm Nimbus (45°), Nimbus Soft (37,5°) và Nimbus Sound (32,5°). Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'tibhar-rapid', name: 'Rapid', v: [['Rapid', 'rapid'], ['Rapid Soft', 'rapid-soft']],
    intro: 'Rapid là dòng mặt vợt tấn công cổ điển nhất của Tibhar, gồm Rapid (42,5°) và Rapid Soft (35°). Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'vari-spin', name: 'Vari Spin', k: 'vari-spin' },
  { slug: 'varispin-dtecs', name: 'Varispin Dtecs', k: 'vari-spin-d-tecs' },
  { slug: 'speedy-spin', name: 'Speedy Spin', k: 'speedy-spin' },
  { slug: 'tibhar-game', name: 'Game', k: 'game' },
  { slug: 'tibhar-legend', name: 'Legend', k: 'legend' },
  { slug: 'volcano-plus', name: 'Volcano Plus', k: 'volcano-plus' },
  { slug: 'speedy-soft', name: 'Speedy Soft', v: [['Speedy Soft', 'speedy-soft'], ['Speedy Soft D.TecS', 'speedy-soft-d-tecs'], ['Speedy Soft MY', 'speedy-soft-my']],
    intro: 'Speedy Soft là dòng mặt gai ngắn của Tibhar cho lối đánh nhanh sát bàn. Gồm Speedy Soft, Speedy Soft D.TecS (lót căng, gây rối hơn) và Speedy Soft MY (bản đa năng của Yuto Muramatsu). Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'speedy-xd-dtecs', name: 'Speedy XD-D', k: 'speedy-soft-d-tecs-xd' },
  { slug: 'grass-dtecs', name: 'Grass', v: [['Grass Dtecs', 'grass-d-tecs', { colours: 'red, black, green' }], ['Grass Dtecs GS', 'grass-d-tecs-gs', { colours: 'red, black, green' }], ['Grass', 'grass']],
    intro: 'Grass là dòng mặt gai dài nổi tiếng của Tibhar. Gồm Grass (gai dài cổ điển), Grass D.TecS (lót căng, cắt xoáy nặng hơn) và Grass D.TecS GS (bản không lót kèm sẵn màng dán). Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'super-defense-40', name: 'Super Defense 40', v: [['Super Defense 40', 'super-defense-40'], ['Super Defense 40 Soft', 'super-defense-40-soft']],
    intro: 'Super Defense 40 là dòng mặt gai ngược cho lối phòng thủ hiện đại của Tibhar, gồm Super Defense 40 (45°) và Super Defense 40 Soft (35°). Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'anti-ellen', name: 'Anti Ellen', v: [['Ellen Off', 'ellen-def-off', { half: 1, desc: 'ellen-off' }], ['Ellen Def', 'ellen-def-off', { half: 0, desc: 'ellen-def' }]],
    intro: 'Ellen là mặt phản xoáy (anti) của Tibhar, gồm Ellen Def (lót mềm 28°, phòng thủ cổ điển) và Ellen Off (lót 38°, chủ động sát bàn). Chọn phiên bản bên trên để xem thông số và mô tả chi tiết.' },
  { slug: 'learn-spin', name: 'Learn Spin', k: 'learn-spin' },
  { slug: 'tibhar-norm', name: 'Norm', k: 'norm' },
];

function buildTargets() {
  const out = [];
  for (const p of Object.values(cat).filter(p => p.kind === 'blade')) {
    out.push({ slug: BLADE_EXISTING[p.key] || BLADE_NEW_SLUG[p.key] || p.key, name: BLADE_NEW_NAME[p.key] || p.name, category_slug: 'cot-vot',
      description: need(p.key), specs: bladeSpecs(p), images: p.images || [], variants: [] });
  }
  for (const r of RUBBERS) {
    if (r.k) { const p = item(r.k); out.push({ slug: r.slug, name: r.name, category_slug: 'mat-vot', description: need(r.k), specs: rubberSpecs(p), images: p.images, variants: [] }); continue; }
    const variants = r.v.map(([name, k, o = {}]) => { const p = item(k); return { name, price: '', image: p.images[0], specs: rubberSpecs(p, o), desc: need(o.desc || k) }; });
    out.push({ slug: r.slug, name: r.name, category_slug: 'mat-vot', description: r.intro, specs: {}, images: [variants[0].image], variants });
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
  const dup = targets.map(t => t.slug).filter((s, i, a) => a.indexOf(s) !== i);
  if (dup.length) throw new Error('Trùng slug: ' + dup.join(', '));
  if (APPLY && !TOKEN && process.env.ADMIN_PASSWORD) TOKEN = (await api('POST', '/api/admin/login', { password: process.env.ADMIN_PASSWORD })).token;
  const list = await api('GET', '/api/products?brand=tibhar&limit=1000');
  const existing = Object.fromEntries((list.products || list).map(p => [p.slug, p]));
  const same = (a, b) => String(a).toLowerCase().trim() === String(b).toLowerCase().trim();
  let created = 0, updated = 0;
  const backup = [];
  for (const t of targets) {
    const cur = existing[t.slug];
    if (cur) {
      const oldVariants = Array.isArray(cur.variants) ? cur.variants : [];
      const variants = t.variants.map(v => { const o = oldVariants.find(x => same(x.name, v.name)); return { ...v, price: o ? (o.price || '') : '' }; });
      const lost = oldVariants.filter(o => !variants.some(v => same(v.name, o.name)));
      if (lost.length) console.log('  ! giữ lại phiên bản không có trong catalogue:', lost.map(v => v.name).join(', '));
      backup.push({ slug: cur.slug, name: cur.name, description: cur.description, specs: cur.specs, images: cur.images, variants: cur.variants });
      console.log(`CẬP NHẬT ${t.slug} (${cur.name}) — giá: ${cur.price || variants.map(v => v.price || 'liên hệ').join('/') || '—'}`);
      if (APPLY) await api('PUT', '/api/products/' + cur.id, { name: cur.name, description: t.description, specs: t.specs, images: t.images.length ? t.images : cur.images, variants: [...variants, ...lost] });
      updated++;
    } else {
      console.log(`THÊM MỚI ${t.slug} (${t.name}) — liên hệ báo giá`);
      if (APPLY) await api('POST', '/api/products', { ...t, brand_slug: 'tibhar', price: '', in_stock: false, featured: false, condition: 'new' });
      created++;
    }
  }
  const untouched = Object.values(existing).filter(p => !targets.some(t => t.slug === p.slug));
  if (untouched.length) console.log('Không đụng tới (không có trong catalogue cốt/mặt 2026):', untouched.map(p => p.name).join(', '));
  console.log(`\n${APPLY ? 'Đã ghi' : 'Xem trước'}: ${updated} cập nhật, ${created} thêm mới → ${BASE}`);
  if (!APPLY) return;
  const file = path.join(process.env.TIBHAR_BACKUP_DIR || DIR, `tibhar-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(backup, null, 1));
  console.log('Đã lưu dữ liệu cũ:', file);

  const after = await api('GET', '/api/products?brand=tibhar&limit=1000');
  let ok = 0;
  for (const p of (after.products || after).filter(p => targets.some(t => t.slug === p.slug))) {
    try { const r = await api('POST', '/api/admin/images/normalize/' + p.id, {}); if (r.errors && r.errors.length) console.log('  ảnh lỗi', p.slug, r.errors.join('; ')); else ok++; }
    catch (e) { console.log('  ảnh lỗi', p.slug, e.message); }
  }
  console.log(`Đã chuẩn hoá ảnh cho ${ok} sản phẩm.`);
})().catch(e => { console.error(e.message); process.exit(1); });
