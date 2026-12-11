// Kiểm tra link nguồn của bài dạng link trước khi đăng: Facebook lấy ảnh/tiêu đề xem trước từ og:title/og:image
// của trang đó, nên trang nguồn phải đúng chủ đề bài (không phải bản tin tổng hợp chủ đề khác).
// Sai → thử các nguồn khác của ý tưởng; không có nguồn đúng → thiết kế ảnh riêng, link chuyển xuống bình luận.
const { db, log } = require('./db');

try { db.exec('ALTER TABLE posts ADD COLUMN link_check TEXT'); } catch { /* đã có */ }

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
const TT = /(bong ban|table tennis|ping ?pong|\bwtt\b|\bittf\b|\battu\b|tay vot|vot bong|\bvdv\b.*bong)/;
const STOP = new Set('cua va cho voi tai trong nhung cac mot hai la duoc tren sau truoc khi da se dang nam 2025 2026 2027 tin tuc moi nhat the thao hom nay toi sang ngay'.split(' '));
const decode = s => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

async function preview(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, { signal: ctl.signal, redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (compatible; facebookexternalhit/1.1)', accept: 'text/html' } });
    const html = (await r.text()).slice(0, 400000);
    const meta = k => (html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*content=["']([^"']*)`, 'i')) || html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${k}["']`, 'i')) || [])[1];
    return { ok: r.ok, status: r.status, title: decode(meta('og:title') || (html.match(/<title[^>]*>([^<]*)/i) || [])[1] || '').trim(), image: meta('og:image') || '', desc: decode(meta('og:description') || '').trim() };
  } catch (e) { return { ok: false, error: e.message }; } finally { clearTimeout(t); }
}

// Tiêu đề trang nguồn có nói về bóng bàn / trùng chủ đề bài không
const TT_HOST = /(ittf\.com|worldtabletennis\.com|butterfly|tibhar|ttcdn|tabletennis|pingpong|bongban|attu|ettu\.org|stiga|nittaku|yasaka|donic|andro|xiom|joola|dhs)/i;
function matches(postTitle, meta, url = '') {
  try { if (TT_HOST.test(new URL(url).hostname)) return true; } catch { /* bỏ qua */ }
  const t = norm(meta.title);
  if (!t) return false;
  const words = norm(postTitle).split(/[^a-z0-9]+/).filter(w => w.length > 2 && !STOP.has(w));
  const overlap = words.filter(w => t.includes(w)).length;
  if (TT.test(t)) return true;                      // tiêu đề nói về bóng bàn
  return overlap >= 3;                               // hoặc trùng nhiều từ khoá với bài (tên VĐV, giải…)
}

async function judge(url, post) {
  const m = await preview(url);
  if (!m.ok) return { ok: null, meta: m };          // không đọc được trang → không kết luận
  return { ok: matches(post.title || post.message.slice(0, 120), m, url), meta: m };
}

// Đảm bảo bài dạng link có ảnh xem trước đúng chủ đề. Trả về bài (đọc lại) sau khi đã sửa nếu cần.
async function ensure(p) {
  if (p.format !== 'link' || !p.link || p.link_check) return p;
  const first = await judge(p.link, p);
  if (first.ok !== false) {
    db.prepare('UPDATE posts SET link_check=? WHERE id=?').run(first.ok ? 'ok: ' + first.meta.title.slice(0, 150) : 'unknown: ' + (first.meta.error || first.meta.status), p.id);
    return db.prepare('SELECT * FROM posts WHERE id=?').get(p.id);
  }
  // Thử nguồn khác của cùng ý tưởng
  const idea = p.idea_id ? db.prepare('SELECT sources FROM ideas WHERE id=?').get(p.idea_id) : null;
  for (const s of JSON.parse(idea?.sources || '[]')) {
    if (!s.url || s.url === p.link) continue;
    const j = await judge(s.url, p);
    if (j.ok) {
      const msg = p.message.split(p.link).join(s.url);
      db.prepare(`UPDATE posts SET link=?, message=?, link_check=?, updated_at=datetime('now') WHERE id=?`).run(s.url, msg, 'swapped: ' + j.meta.title.slice(0, 150), p.id);
      log('info', `Bài #${p.id}: link nguồn "${first.meta.title.slice(0, 70)}" không đúng chủ đề → đổi sang "${j.meta.title.slice(0, 70)}"`);
      return db.prepare('SELECT * FROM posts WHERE id=?').get(p.id);
    }
  }
  // Không có nguồn đúng → ảnh thiết kế riêng, link nguồn để ở bình luận đầu
  try {
    await require('./scheduler').redesign(p.id, 'image');
    db.prepare(`UPDATE posts SET link_check=? WHERE id=?`).run('designed: nguồn "' + first.meta.title.slice(0, 120) + '" lệch chủ đề', p.id);
    log('info', `Bài #${p.id}: link nguồn lệch chủ đề ("${first.meta.title.slice(0, 70)}") → dùng ảnh thiết kế, link để ở bình luận`);
  } catch (e) {
    db.prepare('UPDATE posts SET link_check=? WHERE id=?').run('bad: ' + first.meta.title.slice(0, 120) + ' (' + e.message + ')', p.id);
    log('warn', `Bài #${p.id}: link nguồn lệch chủ đề và không thiết kế được ảnh (${e.message})`);
  }
  return db.prepare('SELECT * FROM posts WHERE id=?').get(p.id);
}

module.exports = { preview, matches, judge, ensure };
