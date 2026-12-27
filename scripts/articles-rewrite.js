/* Bài kiến thức do agent của MONEY_HUB viết lại (server/bbvbai.ts bên đó), mỗi ngày tối đa một bài.
 *   node scripts/articles-rewrite.js            → xem trước
 *   node scripts/articles-rewrite.js --apply    → ghi vào http://localhost:24680
 * Danh sách: scripts/articles/rewrite.json { slug: { excerpt, from } }, nội dung: scripts/articles/<slug>.html
 * "from" là sha256 của nội dung cũ. Nội dung trên web khác "from" (đã sửa tay trong Admin, hoặc đã thay rồi) thì bỏ qua.
 * Không đổi tiêu đề (tiêu đề quyết định địa chỉ bài) và không đổi ngày đăng. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const APPLY = args.includes('--apply');
const BASE = arg('--base', 'http://localhost:24680').replace(/\/$/, '');
const TOKEN = arg('--token', process.env.ADMIN_TOKEN || '');
const DIR = path.join(__dirname, 'articles');
const sha = s => crypto.createHash('sha256').update(String(s || '')).digest('hex');

async function api(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(TOKEN ? { 'x-admin-token': TOKEN } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${url} → ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}

(async () => {
  const list = JSON.parse(fs.readFileSync(path.join(DIR, 'rewrite.json'), 'utf8'));
  const jobs = [];
  for (const a of await api('GET', '/api/articles?limit=1000')) {
    const item = Object.prototype.hasOwnProperty.call(list, a.slug) ? list[a.slug] : null;
    if (!item) continue;
    const content = fs.readFileSync(path.join(DIR, `${a.slug}.html`), 'utf8').replace(/\r\n/g, '\n').trim();
    if (content === a.content) continue;
    if (sha(a.content) !== item.from) { console.log(`BỎ QUA ${a.slug} — nội dung trên web đã khác`); continue; }
    jobs.push([a, { content, excerpt: item.excerpt }]);
  }
  if (APPLY && jobs.length) {
    fs.writeFileSync(path.join(process.env.ARTICLES_BACKUP_DIR || __dirname, `articles-backup-${Date.now()}.json`), JSON.stringify(jobs.map(j => j[0]), null, 1));
  }
  for (const [a, body] of jobs) {
    console.log(`SỬA ${a.slug}`);
    if (APPLY) await api('PUT', '/api/articles/' + a.id, body);
  }
  console.log(`${APPLY ? 'Đã ghi' : 'Xem trước'}: ${jobs.length} bài`);
})().catch(e => { console.error(e.message); process.exit(1); });
