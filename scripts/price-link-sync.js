/* Nối tay sản phẩm với dòng bảng giá đại lý, theo scripts/pricing/price-links-2026-12.json.
 *   node scripts/price-link-sync.js            → xem trước
 *   node scripts/price-link-sync.js --apply    → ghi vào http://localhost:24680
 * Chỉ thêm liên kết còn thiếu trong setting `price_links`; liên kết admin đã đặt (kể cả "không nối") được giữ nguyên.
 * Không đổi giá, không đổi bảng giá. */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const APPLY = args.includes('--apply');
const BASE = arg('--base', 'http://localhost:24680').replace(/\/$/, '');
let TOKEN = arg('--token', process.env.ADMIN_TOKEN || '');
const LINKS = JSON.parse(fs.readFileSync(path.join(__dirname, 'pricing', 'price-links-2026-12.json'), 'utf8')).links;
const key = (t) => String(t).normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

async function api(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(TOKEN ? { 'x-admin-token': TOKEN } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) { const e = new Error(`${method} ${url} → ${r.status} ${t.slice(0, 200)}`); e.status = r.status; throw e; }
  return t ? JSON.parse(t) : null;
}

(async () => {
  if (!TOKEN && process.env.ADMIN_PASSWORD) TOKEN = (await api('POST', '/api/admin/login', { password: process.env.ADMIN_PASSWORD })).token;
  const list = await api('GET', '/api/products?limit=5000');
  const bySlug = Object.fromEntries((list.products || list).map(p => [p.slug, p]));
  const rows = ((await api('GET', '/api/price-list')).rows || []).filter(r => !r.isHeader);
  const byName = new Map(rows.map(r => [key(r.name), r]));
  let cur = {};
  try { cur = JSON.parse(((await api('GET', '/api/settings/price_links')) || {}).value || '{}') || {}; } catch (e) { if (e.status && e.status !== 404) throw e; }
  let n = 0;
  const put = (k, rowName, label) => {
    if (k in cur) return;
    const row = byName.get(key(rowName));
    if (!row) { console.log('  ! bảng giá không có dòng:', rowName, '←', label); return; }
    cur[k] = { r: row.rowNum, n: row.name }; n++;
    console.log(`NỐI ${label} → ${row.name}`);
  };
  for (const [slug, target] of Object.entries(LINKS)) {
    const p = bySlug[slug];
    if (!p) { console.log('  ! không có trên web, bỏ qua:', slug); continue; }
    if (typeof target === 'string') { put(String(p.id), target, p.name); continue; }
    for (const [vname, rowName] of Object.entries(target)) {
      if (!(p.variants || []).some(v => v.name === vname)) { console.log('  ! không có phiên bản:', slug, '/', vname); continue; }
      put(p.id + '::' + vname, rowName, p.name + ' / ' + vname);
    }
  }
  console.log(`\n${APPLY ? 'Đã ghi' : 'Xem trước'}: ${n} liên kết → ${BASE}`);
  if (APPLY && n) await api('PUT', '/api/settings/price_links', { value: JSON.stringify(cur) });
})().catch(e => { console.error(e.message); process.exit(1); });
