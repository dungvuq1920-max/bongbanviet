/* Trang riêng cho từng bài kiến thức: /kien-thuc/{tieu-de}.html
 * HTML có sẵn nội dung từ máy chủ để công cụ tìm kiếm đọc được, không cần chạy JavaScript.
 * Bài cũ có slug dạng "kien-025" dùng địa chỉ lấy từ tiêu đề kèm số bài ("…-025"); số bài là phần cố định,
 * nên sửa tiêu đề thì địa chỉ cũ vẫn tự chuyển sang địa chỉ mới. Không đổi dữ liệu trong DB. */
'use strict';
const fs = require('fs');
const path = require('path');

const TEMPLATE = path.join(__dirname, 'templates', 'kien-thuc-bai.html');
const NUMBERED = /^kien-(\d+)$/;

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slugify = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const parseTags = v => { if (Array.isArray(v)) return v; try { const t = JSON.parse(v || '[]'); return Array.isArray(t) ? t : []; } catch { return []; } };

function publicArticlePath(a) {
  const m = String(a.slug || '').match(NUMBERED);
  const name = m ? [slugify(a.title).slice(0, 90).replace(/-+$/, ''), m[1]].filter(Boolean).join('-') : encodeURIComponent(a.slug);
  return `/kien-thuc/${name}.html`;
}

// Tiêu đề viết HOA toàn bộ → viết hoa đầu câu, giữ đúng tên riêng và chữ viết tắt. Chỉ đổi cách hiển thị.
const PROPER = [['hlv', 'HLV'], ['kim kum yong', 'Kim Kum Yong'], ['lin yun-ju', 'Lin Yun-Ju'], ['mặt tàu', 'mặt Tàu'],
  ['đức/nhật', 'Đức/Nhật'], ['mặt đức', 'mặt Đức'], ['độ nhật', 'độ Nhật'], ['độ đức', 'độ Đức']];
function displayTitle(title) {
  let t = String(title || '').trim();
  if (t !== t.toUpperCase()) return t;
  t = t.toLowerCase();
  for (const [from, to] of PROPER) t = t.split(from).join(to);
  return t.replace(/(^|[.!?]\s+)(["“'(]*)(\p{L})/gu, (_m, p, q, c) => p + q + c.toUpperCase());
}

const viDate = d => { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };

module.exports = function articlePages(app, db, { sendPage, absolutePublicUrl }) {
  const all = () => db.prepare('SELECT * FROM articles ORDER BY published_at DESC').all();

  function find(name) {
    const bySlug = db.prepare('SELECT * FROM articles WHERE slug = ?');
    const exact = bySlug.get(name);
    if (exact) return exact;
    const n = name.match(/(?:^|-)(\d+)$/);
    return n ? bySlug.get(`kien-${n[1]}`) : undefined;
  }

  // Bài liên quan: trùng nhiều thẻ nhất, bằng nhau thì lấy bài kế tiếp trong danh sách.
  function related(a, count = 5) {
    const rows = all();
    const at = rows.findIndex(r => r.id === a.id);
    const tags = new Set(parseTags(a.tags).map(t => slugify(t)).filter(t => t && t !== 'bongbanviet'));
    return rows.map((r, i) => ({ r, near: (i - at + rows.length) % rows.length, same: parseTags(r.tags).filter(t => tags.has(slugify(t))).length }))
      .filter(x => x.r.id !== a.id).sort((x, y) => y.same - x.same || x.near - y.near).slice(0, count).map(x => x.r);
  }

  const tagHtml = tags => tags.length ? `<div class="kl-tags">${tags.map(t => `<span>#${esc(t)}</span>`).join('')}</div>` : '';

  // Danh sách link có sẵn trong HTML của /kien-thuc.html
  function listHtml() {
    return all().map(a => `<div class="kl-item" id="${esc(a.slug)}" data-tags="${esc(parseTags(a.tags).join(' '))}"><a class="kl-btn" href="${esc(publicArticlePath(a))}">` +
      `<span><b>${esc(displayTitle(a.title))}</b>${a.excerpt ? `<span class="ex">${esc(a.excerpt)}</span>` : ''}</span><span class="kl-go" aria-hidden="true">→</span></a></div>`).join('\n');
  }

  app.get(/^\/kien-thuc\/([^/]+?)(?:\.html)?\/?$/, (req, res, next) => {
    const a = find(req.params[0]);
    if (!a) return next();
    const url = publicArticlePath(a);
    if (req.path !== url) {
      const q = req.originalUrl.indexOf('?');
      return res.redirect(301, url + (q < 0 ? '' : req.originalUrl.slice(q)));
    }
    const title = displayTitle(a.title);
    const text = String(a.content || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    const description = (a.excerpt || text).slice(0, 158);
    const image = a.cover_image || '/images/optimized/chia-se-kien-thuc-card.webp';
    const org = { '@type': 'Organization', name: 'BÓNG BÀN VIỆT', url: absolutePublicUrl('/'), logo: { '@type': 'ImageObject', url: absolutePublicUrl('/logo_bongbanviet.png') } };
    const jsonLd = JSON.stringify([
      { '@context': 'https://schema.org', '@type': 'Article', headline: title, description, image: absolutePublicUrl(image),
        ...(a.published_at ? { datePublished: a.published_at } : {}), author: org, publisher: org, mainEntityOfPage: absolutePublicUrl(url), inLanguage: 'vi' },
      { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [['Trang chủ', '/'], ['Kiến thức', '/kien-thuc.html'], [title, url]]
        .map(([name, p], i) => ({ '@type': 'ListItem', position: i + 1, name, item: absolutePublicUrl(p) })) },
    ]).replace(/</g, '\\u003c');
    const date = viDate(a.published_at);
    const parts = {
      TITLE: esc(title), EXCERPT: esc(a.excerpt), JSONLD: `<script type="application/ld+json">${jsonLd}</script>`,
      DATE: date ? `<p class="art-date">Đăng ngày <time datetime="${esc(a.published_at)}">${date}</time></p>` : '',
      CONTENT: a.content || '', TAGS: tagHtml(parseTags(a.tags)),
      RELATED: related(a).map(r => `<li><a href="${esc(publicArticlePath(r))}">${esc(displayTitle(r.title))}</a></li>`).join('\n'),
    };
    // Thẻ SEO chèn trước, nội dung bài chèn sau cùng để nội dung không bị thay nhầm.
    sendPage(req, res, TEMPLATE, { title: `${title} | BÓNG BÀN VIỆT`, description, image, canonicalPath: url, type: 'article' },
      html => html.replace(/\{\{([A-Z]+)\}\}/g, (_m, k) => parts[k] ?? ''));
  });

  return { listHtml, sitemapPaths: () => all().map(publicArticlePath) };
};
module.exports.publicArticlePath = publicArticlePath;
module.exports.displayTitle = displayTitle;
