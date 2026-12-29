/* Bài do agent của MONEY_HUB viết cho web (tin tức và bài dùng chung với Facebook).
 * Agent đẩy file vào content/tin-tuc: <slug>.json (tiêu đề, tóm tắt, mục, thẻ, ngày, ảnh) và <slug>.html (nội dung).
 * Mỗi lần khởi động, máy chủ đưa bài mới vào DB. Bài đã sửa hoặc xoá trong Admin thì không bị ghi đè, không hiện lại:
 * chỉ cập nhật khi nội dung trong DB vẫn đúng bản đã đưa vào lần trước. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const KEY = '175652544eca66fb24635a892df552dd'; // khoá IndexNow là khoá công khai theo thiết kế, không phải bí mật
const sha = v => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const FIELDS = ['title', 'excerpt', 'content', 'cover_image', 'category', 'tags', 'published_at'];

function run(db, root) {
  const dir = path.join(root, 'content', 'tin-tuc');
  db.exec('CREATE TABLE IF NOT EXISTS content_imports (slug TEXT PRIMARY KEY, sha TEXT NOT NULL, imported_at TEXT)');
  if (!fs.existsSync(dir)) return 0;
  let done = 0;
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    const slug = file.slice(0, -5);
    try {
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw new Error('tên file không hợp lệ');
      const m = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      const content = fs.readFileSync(path.join(dir, slug + '.html'), 'utf8').replace(/\r\n/g, '\n').trim();
      if (!m.title || !content) throw new Error('thiếu tiêu đề hoặc nội dung');
      if (!/^\d{4}-\d{2}-\d{2}/.test(m.published_at || '')) throw new Error('thiếu ngày đăng');
      const row = { title: m.title, excerpt: m.excerpt || '', content, cover_image: m.cover_image || '', category: m.category === 'kien-thuc' ? 'kien-thuc' : 'tin-tuc',
        tags: JSON.stringify(m.tags || []), published_at: m.published_at };
      const now = sha(FIELDS.map(f => row[f]));
      const last = db.prepare('SELECT sha FROM content_imports WHERE slug=?').get(slug);
      if (last?.sha === now) continue;
      const cur = db.prepare('SELECT * FROM articles WHERE slug=?').get(slug);
      if (last ? !cur || sha(FIELDS.map(f => cur[f])) !== last.sha : cur) continue; // đã sửa/xoá trong Admin, hoặc trùng bài có sẵn
      db.transaction(() => {
        if (cur) db.prepare(`UPDATE articles SET ${FIELDS.map(f => `${f}=@${f}`).join(', ')}, updated_at=datetime('now') WHERE id=@id`).run({ ...row, id: cur.id });
        else db.prepare(`INSERT INTO articles (id, slug, ${FIELDS.join(', ')}) VALUES (@id, @slug, ${FIELDS.map(f => '@' + f).join(', ')})`).run({ ...row, slug, id: 'tin-' + sha(slug).slice(0, 12) });
        db.prepare("INSERT INTO content_imports (slug, sha, imported_at) VALUES (?, ?, datetime('now')) ON CONFLICT(slug) DO UPDATE SET sha=excluded.sha, imported_at=excluded.imported_at").run(slug, now);
      })();
      done++;
    } catch (e) { console.error(`Bài ${slug}: ${e.message}`); }
  }
  if (done) console.log(`Đã đưa ${done} bài mới vào web.`);
  return done;
}

function keyRoute(app) { app.get(`/${KEY}.txt`, (_req, res) => res.type('text/plain').send(KEY)); }

/* Báo Bing và các máy tìm kiếm dùng IndexNow (Google không dùng) những địa chỉ mới hoặc vừa sửa. Chỉ chạy trên web thật. */
function pingIndexNow({ db, enabled, absolutePublicUrl, urls }) {
  if (!enabled) return;
  setTimeout(async () => {
    try {
      const last = db.prepare("SELECT value FROM settings WHERE key='indexnow_last'").get()?.value || '';
      const list = urls().filter(([, mod]) => !last || (mod && mod >= last)).map(([p]) => absolutePublicUrl(p));
      const start = new Date().toISOString().slice(0, 10);
      if (list.length) {
        const r = await fetch('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, signal: AbortSignal.timeout(20000),
          body: JSON.stringify({ host: new URL(absolutePublicUrl('/')).host, key: KEY, urlList: list.slice(0, 5000) }) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        console.log(`IndexNow: đã báo ${list.length} địa chỉ`);
      }
      db.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('indexnow_last', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at").run(start);
    } catch (e) { console.error('IndexNow: ' + e.message); }
  }, 60000).unref();
}

module.exports = { run, keyRoute, pingIndexNow };
