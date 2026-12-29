/* Trang riêng cho từng bài viết: /kien-thuc/{tieu-de}.html và /tin-tuc/{slug}.html (articles.category quyết định mục)
 * HTML có sẵn nội dung từ máy chủ để công cụ tìm kiếm đọc được, không cần chạy JavaScript.
 * Bài cũ có slug dạng "kien-025" dùng địa chỉ lấy từ tiêu đề kèm số bài ("…-025"); số bài là phần cố định,
 * nên sửa tiêu đề thì địa chỉ cũ vẫn tự chuyển sang địa chỉ mới. Không đổi dữ liệu trong DB. */
'use strict';
const fs = require('fs');
const path = require('path');
const { clip, withSite, ldTag, fold, plain } = require('./seo-pages');

const TEMPLATE = path.join(__dirname, 'templates', 'kien-thuc-bai.html');
const NEWS_LIST = path.join(__dirname, 'tin-tuc.html');
const NUMBERED = /^kien-(\d+)$/;
const NEWS = 'tin-tuc';
const PER_PAGE = 24;
const SECTIONS = {
  'kien-thuc': { label: 'Kiến thức', list: '/kien-thuc.html', type: 'Article', image: '/images/optimized/chia-se-kien-thuc-card.webp' },
  [NEWS]: { label: 'Tin tức', list: '/tin-tuc.html', type: 'NewsArticle', image: '/images/optimized/banner-homepage-1600.webp' },
};
const sectionOf = a => (a.category === NEWS ? NEWS : 'kien-thuc');

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slugify = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const parseTags = v => { if (Array.isArray(v)) return v; try { const t = JSON.parse(v || '[]'); return Array.isArray(t) ? t : []; } catch { return []; } };

function publicArticlePath(a) {
  const m = String(a.slug || '').match(NUMBERED);
  const name = m ? [slugify(a.title).slice(0, 90).replace(/-+$/, ''), m[1]].filter(Boolean).join('-') : encodeURIComponent(a.slug);
  return `/${sectionOf(a)}/${name}.html`;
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

// published_at có thể chỉ là ngày hoặc có cả giờ (tin tức). Trả ISO kèm múi giờ Việt Nam.
const isoDate = d => { const s = String(d || '').trim().replace(' ', 'T'); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s) ? s + (s.length === 16 ? ':00' : '') + '+07:00' : s; };
const viDate = d => { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };

module.exports = function articlePages(app, db, { sendPage, absolutePublicUrl, productsFor }) {
  if (!db.prepare('PRAGMA table_info(articles)').all().some(c => c.name === 'updated_at')) db.exec('ALTER TABLE articles ADD COLUMN updated_at TEXT');
  const every = () => db.prepare('SELECT * FROM articles ORDER BY published_at DESC, created_at DESC').all();
  const all = (section = 'kien-thuc') => every().filter(a => sectionOf(a) === section);
  // updated_at ghi bằng datetime('now') = giờ UTC
  const modified = a => { const u = a.updated_at ? a.updated_at.replace(' ', 'T') + 'Z' : ''; const p = isoDate(a.published_at); return u && u.slice(0, 10) >= p.slice(0, 10) ? u : p; };

  function find(name) {
    const bySlug = db.prepare('SELECT * FROM articles WHERE slug = ?');
    const exact = bySlug.get(name);
    if (exact) return exact;
    const n = name.match(/(?:^|-)(\d+)$/);
    return n ? bySlug.get(`kien-${n[1]}`) : undefined;
  }

  // Bài liên quan: trùng nhiều thẻ nhất, bằng nhau thì lấy bài kế tiếp trong danh sách.
  function related(a, count = 5) {
    const rows = all(sectionOf(a));
    const at = rows.findIndex(r => r.id === a.id);
    const tags = new Set(parseTags(a.tags).map(t => slugify(t)).filter(t => t && t !== 'bongbanviet'));
    return rows.map((r, i) => ({ r, near: (i - at + rows.length) % rows.length, same: parseTags(r.tags).filter(t => tags.has(slugify(t))).length }))
      .filter(x => x.r.id !== a.id).sort((x, y) => y.same - x.same || x.near - y.near).slice(0, count).map(x => x.r);
  }

  // Sản phẩm shop đang bán có tên nhắc trong bài
  const productsIn = a => { const cards = productsFor(`${a.title} ${plain(a.content)}`); return cards.length ? `<section class="art-prod" aria-labelledby="artProd"><h2 id="artProd">Sản phẩm nhắc tới trong bài</h2><div class="pgrid">${cards.join('')}</div></section>` : ''; };

  const tagHtml = tags => tags.length ? `<div class="kl-tags">${tags.map(t => `<span>#${esc(t)}</span>`).join('')}</div>` : '';

  // Bài viết nhắc tới các từ này: tiêu đề nặng nhất, rồi thẻ, rồi nội dung. Dùng làm link nội bộ ở trang sản phẩm, danh mục.
  let index = { at: 0, rows: [] };
  function articlesFor(terms, count, skip) {
    if (Date.now() - index.at > 60000) index = { at: Date.now(), rows: every().map(a => ({ a, t: ` ${fold(displayTitle(a.title)).replace(/[^a-z0-9]+/g, ' ')} `, g: ` ${fold(parseTags(a.tags).join(' ')).replace(/[^a-z0-9]+/g, ' ')} `, c: ` ${fold(plain(a.content)).replace(/[^a-z0-9]+/g, ' ')} ` })) };
    const keys = terms.map(t => fold(t).replace(/[^a-z0-9]+/g, ' ').trim()).filter(t => t.length >= 3).map(t => ` ${t} `);
    // Một tên sản phẩm (terms có 1 phần tử) được tính cả khi chỉ nhắc trong nội dung, nhưng tên quá ngắn thì không
    const deep = terms.length === 1 && keys[0]?.length >= 7;
    return index.rows.map(r => ({ r, s: keys.reduce((n, k, i) => n + (i ? 1 : 2) * ((r.t.includes(k) ? 3 : 0) + (r.g.includes(k) ? 2 : 0)) + (deep && r.c.includes(k) ? 1 : 0), 0) }))
      .filter(x => x.s && x.r.a.id !== skip).sort((x, y) => y.s - x.s).slice(0, count).map(x => ({ url: publicArticlePath(x.r.a), title: displayTitle(x.r.a.title) }));
  }

  const coverOf = a => a.cover_image || SECTIONS[sectionOf(a)].image;
  function newsCard(a) {
    const d = viDate(a.published_at);
    return `<article class="ncard"><a href="${esc(publicArticlePath(a))}"><div class="ncard__img"><img src="${esc(coverOf(a))}" alt="" loading="lazy" decoding="async" width="1200" height="630"></div>` +
      `<div class="ncard__body">${d ? `<time datetime="${esc(isoDate(a.published_at))}">${d}</time>` : ''}<h2>${esc(displayTitle(a.title))}</h2>${a.excerpt ? `<p>${esc(clip(a.excerpt, 150))}</p>` : ''}</div></a></article>`;
  }
  const latestNews = (n = 3) => all(NEWS).slice(0, n);

  // /tin-tuc.html?trang=2
  app.get(['/tin-tuc', '/tin-tuc/', '/tin-tuc.html'], (req, res) => {
    const rows = all(NEWS), pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
    const page = req.query.trang === undefined ? 1 : Number(req.query.trang);
    if (!Number.isInteger(page) || page < 1 || page > pages) return res.redirect(302, '/tin-tuc.html');
    const link = p => `/tin-tuc.html${p > 1 ? `?trang=${p}` : ''}`;
    const pager = pages < 2 ? '' : `<nav class="pager" aria-label="Trang tin">${Array.from({ length: pages }, (_, i) => i + 1).map(p => `<a href="${link(p)}"${p === page ? ' aria-current="page"' : ''}>${p}</a>`).join('')}</nav>`;
    const list = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE).map(newsCard).join('\n') || '<p class="news-empty">Chưa có tin nào. Mời bạn đọc <a class="link-line" href="/kien-thuc.html">bài kiến thức</a>.</p>';
    sendPage(req, res, NEWS_LIST, { canonicalPath: link(page), ...(page > 1 ? { title: `Tin tức bóng bàn, trang ${page} | BÓNG BÀN VIỆT` } : {}) },
      html => html.replace('<!--NEWS-LIST-->', () => list).replace('<!--PAGER-->', () => pager));
  });

  const xml = body => `<?xml version="1.0" encoding="UTF-8"?>\n${body}\n`;
  app.get(['/rss.xml', '/feed', '/feed.xml'], (_req, res) => {
    const items = every().slice(0, 30).map(a => { const u = esc(absolutePublicUrl(publicArticlePath(a))), d = new Date(isoDate(a.published_at));
      return `<item><title>${esc(displayTitle(a.title))}</title><link>${u}</link><guid isPermaLink="true">${u}</guid>${isNaN(d) ? '' : `<pubDate>${d.toUTCString()}</pubDate>`}<category>${SECTIONS[sectionOf(a)].label}</category><description>${esc(a.excerpt || clip(a.content, 200))}</description></item>`; });
    res.type('application/rss+xml').send(xml(`<rss version="2.0"><channel><title>BÓNG BÀN VIỆT</title><link>${esc(absolutePublicUrl('/'))}</link><description>Tin tức và kiến thức bóng bàn</description><language>vi</language>\n${items.join('\n')}\n</channel></rss>`));
  });
  // Sitemap tin: Google chỉ nhận bài trong 2 ngày gần nhất
  app.get('/sitemap-tin-tuc.xml', (_req, res) => {
    const since = Date.now() - 2 * 864e5;
    const urls = all(NEWS).filter(a => new Date(isoDate(a.published_at)) >= since).slice(0, 1000).map(a => `<url><loc>${esc(absolutePublicUrl(publicArticlePath(a)))}</loc><news:news><news:publication><news:name>BÓNG BÀN VIỆT</news:name><news:language>vi</news:language></news:publication><news:publication_date>${esc(isoDate(a.published_at))}</news:publication_date><news:title>${esc(displayTitle(a.title))}</news:title></news:news></url>`);
    res.type('application/xml').send(xml(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">\n${urls.join('\n')}\n</urlset>`));
  });

  // Danh sách link có sẵn trong HTML của /kien-thuc.html
  function listHtml(limit) {
    return all().slice(0, limit).map(a => `<div class="kl-item" id="${esc(a.slug)}" data-tags="${esc(parseTags(a.tags).join(' '))}"><a class="kl-btn" href="${esc(publicArticlePath(a))}">` +
      `<span><b>${esc(displayTitle(a.title))}</b>${a.excerpt ? `<span class="ex">${esc(a.excerpt)}</span>` : ''}</span><span class="kl-go" aria-hidden="true">→</span></a></div>`).join('\n');
  }

  app.get(/^\/(?:kien-thuc|tin-tuc)\/([^/]+?)(?:\.html)?\/?$/, (req, res, next) => {
    const a = find(req.params[0]);
    if (!a) return next();
    const url = publicArticlePath(a);
    if (req.path !== url) {
      const q = req.originalUrl.indexOf('?');
      return res.redirect(301, url + (q < 0 ? '' : req.originalUrl.slice(q)));
    }
    const title = displayTitle(a.title);
    const news = sectionOf(a) === NEWS, section = SECTIONS[sectionOf(a)];
    // Tóm tắt quá ngắn thì nối thêm phần đầu bài cho đủ thông tin trên trang kết quả tìm kiếm
    const lead = plain(a.excerpt);
    const description = clip(lead.length >= 80 ? lead : [lead, plain(a.content)].filter(Boolean).join(lead && !/[.!?…]$/.test(lead) ? '. ' : ' '), 158);
    const image = coverOf(a);
    const org = { '@type': 'Organization', name: 'BÓNG BÀN VIỆT', url: absolutePublicUrl('/'), logo: { '@type': 'ImageObject', url: absolutePublicUrl('/logo_bongbanviet.png') } };
    const jsonLd = JSON.stringify([
      { '@context': 'https://schema.org', '@type': section.type, headline: title.slice(0, 110), description, image: absolutePublicUrl(image),
        ...(a.published_at ? { datePublished: isoDate(a.published_at), dateModified: modified(a) } : {}), author: org, publisher: org, mainEntityOfPage: absolutePublicUrl(url), inLanguage: 'vi' },
      { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [['Trang chủ', '/'], [section.label, section.list], [title, url]]
        .map(([name, p], i) => ({ '@type': 'ListItem', position: i + 1, name, item: absolutePublicUrl(p) })) },
    ]).replace(/</g, '\\u003c');
    const date = viDate(a.published_at);
    const parts = {
      SECTION: section.label, SECTIONURL: section.list, HERO: esc(section.image),
      COVER: a.cover_image && news ? `<img class="art-cover" src="${esc(a.cover_image)}" alt="${esc(title)}" width="1200" height="630" fetchpriority="high">` : '',
      PRODUCTS: productsIn(a),
      TITLE: esc(title), EXCERPT: esc(a.excerpt), JSONLD: `<script type="application/ld+json">${jsonLd}</script>`,
      DATE: date ? `<p class="art-date">Đăng ngày <time datetime="${esc(a.published_at)}">${date}</time></p>` : '',
      CONTENT: a.content || '', TAGS: tagHtml(parseTags(a.tags)),
      RELATED: related(a).map(r => `<li><a href="${esc(publicArticlePath(r))}">${esc(displayTitle(r.title))}</a></li>`).join('\n'),
    };
    // Thẻ SEO chèn trước, nội dung bài chèn sau cùng để nội dung không bị thay nhầm.
    sendPage(req, res, TEMPLATE, { title: withSite(title), description, image, canonicalPath: url, type: 'article' },
      html => html.replace(/\{\{([A-Z]+)\}\}/g, (_m, k) => parts[k] ?? ''));
  });

  const homeList = n => all().slice(0, n).map((a, i) => `<li><a href="${esc(publicArticlePath(a))}"><span class="ktl__n">0${i + 1}</span><span class="ktl__t">${esc(displayTitle(a.title))}</span></a></li>`).join('');

  return { listHtml, homeList, articlesFor, latestNews, newsCard,
    sitemapPages: () => every().map(a => [publicArticlePath(a), modified(a), sectionOf(a) === NEWS]) };
};
module.exports.publicArticlePath = publicArticlePath;
module.exports.displayTitle = displayTitle;
module.exports.slugify = slugify;
