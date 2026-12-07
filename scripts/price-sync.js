/* Đặt giá cho sản phẩm CHƯA có giá, theo scripts/pricing/prices-2026-12.json (giá trung bình thị trường, đã làm tròn).
 *   node scripts/price-sync.js            → xem trước
 *   node scripts/price-sync.js --apply    → ghi vào http://localhost:24680
 * Sản phẩm / phiên bản đã có giá thì giữ nguyên. Không đổi gì khác ngoài giá. */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const APPLY = args.includes('--apply');
const BASE = arg('--base', 'http://localhost:24680').replace(/\/$/, '');
let TOKEN = arg('--token', process.env.ADMIN_TOKEN || '');
const DIR = path.join(__dirname, 'pricing');
const PRICES = JSON.parse(fs.readFileSync(path.join(DIR, 'prices-2026-12.json'), 'utf8')).products;

const num = (p) => Number(String(p ?? '').replace(/[^\d]/g, '')) || 0;
const fmt = (n) => n.toLocaleString('vi-VN').replace(/,/g, '.');

async function api(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(TOKEN ? { 'x-admin-token': TOKEN } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${url} → ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}

(async () => {
  if (APPLY && !TOKEN && process.env.ADMIN_PASSWORD) TOKEN = (await api('POST', '/api/admin/login', { password: process.env.ADMIN_PASSWORD })).token;
  const list = await api('GET', '/api/products?limit=5000');
  const bySlug = Object.fromEntries((list.products || list).map(p => [p.slug, p]));
  const backup = []; let n = 0;
  for (const [slug, rec] of Object.entries(PRICES)) {
    const cur = bySlug[slug];
    if (!cur) { console.log('  ! không có trên web, bỏ qua:', slug); continue; }
    const body = { name: cur.name }; const notes = [];
    if (rec.variants) {
      const variants = (cur.variants || []).map(v => {
        const r = rec.variants[v.name];
        if (!r || !r.price || num(v.price)) return v;
        notes.push(`${v.name}: ${fmt(r.price)}`);
        return { ...v, price: fmt(r.price) };
      });
      if (notes.length) body.variants = variants;
    } else if (rec.price && !num(cur.price) && !(cur.variants || []).some(v => num(v.price))) {
      body.price = fmt(rec.price); notes.push(fmt(rec.price));
    }
    if (!notes.length) continue;
    backup.push({ slug, price: cur.price, variants: cur.variants });
    console.log(`GIÁ ${slug} (${cur.name}) → ${notes.join(' ; ')}`);
    if (APPLY) await api('PUT', '/api/products/' + cur.id, body);
    n++;
  }
  console.log(`\n${APPLY ? 'Đã ghi' : 'Xem trước'}: ${n} sản phẩm → ${BASE}`);
  if (!APPLY || !n) return;
  const file = path.join(process.env.PRICE_BACKUP_DIR || DIR, `price-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(backup, null, 1));
  console.log('Đã lưu giá cũ:', file);
})().catch(e => { console.error(e.message); process.exit(1); });
