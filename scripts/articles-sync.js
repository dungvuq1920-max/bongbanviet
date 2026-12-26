/* Cập nhật bài kiến thức (12/2026).
 *   node scripts/articles-sync.js            → xem trước
 *   node scripts/articles-sync.js --apply    → ghi vào http://localhost:24680
 * - Hai bài gần như trống: thay bằng bản đầy đủ trong scripts/articles/. Chỉ thay khi bài trên web vẫn dưới 50 từ.
 * - Bài kien-*: mục đánh số bị tách thành nhiều danh sách nên hiện "1. 1. 1." → thêm start="N" để đếm tiếp. Không đổi chữ nào.
 * Chạy lại nhiều lần không sao. */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const APPLY = args.includes('--apply');
const BASE = arg('--base', 'http://localhost:24680').replace(/\/$/, '');
const TOKEN = arg('--token', process.env.ADMIN_TOKEN || '');

const FULL = {
  'huong-dan-chon-cot-vot-cho-nguoi-moi': {
    excerpt: 'Cây vợt đầu tiên nên là cốt gỗ 5 lớp, nhóm ALL đến OFF-, nặng 80–90 g. Cách đọc thông số, chọn cán, chọn mặt vợt và lỗi nên tránh.',
    cover_image: '/images/optimized/banner-cot-vot-card.webp',
  },
  'tenergy-05-co-con-xung-dang-khong': {
    excerpt: 'Tenergy 05 còn đáng mua không? So thông số chính hãng với Tenergy 05 FX, Rozena, Dignics 05 và cách chọn theo lối đánh của bạn.',
    cover_image: '/images/optimized/banner-mat-vot-card.webp',
  },
};
const words = h => String(h || '').replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length;

// "<ol>…</ol> <p>…</p> <ol>…</ol>" → danh sách sau đếm tiếp danh sách trước
function continueNumbers(html) {
  let n = 0;
  return html.replace(/<ol(?: start="\d+")?>([\s\S]*?)<\/ol>/g, (_m, inner) => {
    const open = n ? `<ol start="${n + 1}">` : '<ol>';
    n += (inner.match(/<li>/g) || []).length;
    return `${open}${inner}</ol>`;
  });
}

async function api(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(TOKEN ? { 'x-admin-token': TOKEN } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${url} → ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}

(async () => {
  const backup = [], jobs = [];
  for (const a of await api('GET', '/api/articles?limit=1000')) {
    let body;
    if (FULL[a.slug]) {
      if (words(a.content) >= 50) continue;
      body = { ...FULL[a.slug], content: fs.readFileSync(path.join(__dirname, 'articles', `${a.slug}.html`), 'utf8').replace(/\r\n/g, '\n').trim(), published_at: '2026-12-27' };
    } else if (/^kien-\d+$/.test(a.slug)) {
      const content = continueNumbers(a.content || '');
      if (content !== a.content) body = { content };
    }
    if (body) { backup.push(a); jobs.push([a, body]); }
  }
  if (APPLY && jobs.length) {
    fs.writeFileSync(path.join(process.env.ARTICLES_BACKUP_DIR || __dirname, `articles-backup-${Date.now()}.json`), JSON.stringify(backup, null, 1));
  }
  for (const [a, body] of jobs) {
    console.log(`SỬA ${a.slug} — ${words(a.content)} → ${words(body.content)} từ`);
    if (APPLY) await api('PUT', '/api/articles/' + a.id, body);
  }
  console.log(`${APPLY ? 'Đã ghi' : 'Xem trước'}: ${jobs.length} bài`);
})().catch(e => { console.error(e.message); process.exit(1); });
