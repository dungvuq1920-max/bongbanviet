/* SEO: dựng sẵn nội dung trang sản phẩm, danh mục, đầu/chân trang trong HTML gửi từ máy chủ.
 * Trước đây các trang này chỉ có khung rỗng, nội dung do JavaScript vẽ, nên công cụ tìm kiếm khó đọc và không thấy link.
 * JavaScript trên trình duyệt vẫn chạy như cũ và thay phần dựng sẵn bằng bản có tương tác.
 * Chỉ dùng dữ liệu có thật trong DB: không bịa giá, đánh giá hay thông số. */
'use strict';
const formatDesc = require('./js/desc');

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
const plain = s => String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const priceNum = v => Number(String(v || '').replace(/[^0-9]/g, '')) || 0;
const vnd = n => n.toLocaleString('vi-VN') + '₫';
const fmtPrice = v => { const n = priceNum(v); return n ? (/^từ\s/i.test(String(v).trim()) ? 'Từ ' : '') + vnd(n) : ''; };
const ldTag = data => `<script type="application/ld+json" data-ld>${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;

/* Cắt ở ranh giới từ, không cắt đôi chữ */
function clip(text, max) {
  const t = plain(text);
  return t.length <= max ? t : t.slice(0, max - 1).replace(/\s+\S*$/, '').replace(/[\s,;:.–-]+$/, '') + '…';
}
/* Tên web chỉ thêm khi tiêu đề còn chỗ (Google cắt quanh 60-65 ký tự) */
const SITE = 'BÓNG BÀN VIỆT';
const withSite = title => (title.length + SITE.length + 3 <= 68 ? `${title} | ${SITE}` : title);

const BRAND = { butterfly: 'Butterfly', tibhar: 'Tibhar', unrex: 'Unrex', yinhe: 'Yinhe', dhs: 'DHS', dawei: 'Dawei', palio: 'Palio', avx: 'AVX', khac: '' };
const brandLabel = s => BRAND[s] ?? String(s || '').toUpperCase();
const SUB = { giay: 'Giày bóng bàn', 'trang-phuc-phu-kien': 'Trang phục, phụ kiện bóng bàn' };
const LEVEL = { beginner: 'Người mới', intermediate: 'Trung cấp', advanced: 'Nâng cao', pro: 'Câu lạc bộ, HLV' };

/* name: chữ đứng trước tên sản phẩm; seo: tiêu đề khi có hãng; ask: tiêu chí tư vấn chung, không gắn với sản phẩm nào */
const CATS = {
  'cot-vot': { label: 'Cốt vợt', name: 'Cốt vợt', seo: 'Cốt vợt bóng bàn', kw: ['cốt vợt', 'cot vot', 'carbon', 'alc'],
    desc: 'Gỗ thuần, carbon, ALC, ZLC từ Butterfly, Tibhar, Unrex, Yinhe. Cốt quyết định cảm giác bóng, chọn đúng là đánh sướng tay.',
    ask: ['Chọn cốt vợt theo trình độ', 'Người mới nên bắt đầu bằng cốt gỗ thuần: bóng rời vợt chậm hơn, dễ học động tác và cảm nhận đường bóng. Khi đã giật ổn định cả hai bên, cốt có sợi carbon giúp quả bóng đi nhanh và mạnh hơn, đổi lại cần động tác chuẩn hơn.',
      'Khi so sánh hai cây cốt, xem ba điểm trước: số lớp gỗ và loại sợi, độ dày, trọng lượng. Người đánh gần bàn thường hợp cốt cho cảm giác giữ bóng, người đánh xa bàn cần cốt có lực đẩy tốt hơn.'] },
  'mat-vot': { label: 'Mặt vợt', name: 'Mặt vợt', seo: 'Mặt vợt bóng bàn', kw: ['mặt vợt', 'mat vot', 'mút', 'tenergy', 'gai'],
    desc: 'Mặt bám xoáy, mặt nhanh, mặt gai. Chúng tôi tư vấn độ cứng và độ dày mút theo lối đánh của bạn.',
    ask: ['Chọn mặt vợt theo lối đánh', 'Độ cứng mút quyết định cảm giác: mút mềm dễ ăn bóng và dễ kiểm soát, mút cứng cho quả giật nặng hơn nhưng cần lực tay. Độ dày mút càng lớn thì lực và xoáy càng cao, còn mút mỏng giúp đỡ và chặn bóng ổn định.',
      'Hai bên vợt không cần giống nhau. Nhiều người dùng mặt nặng xoáy bên thuận tay và mặt mềm hơn bên trái tay. Lưu ý thang độ cứng của mặt Trung Quốc và mặt Đức, Nhật khác nhau nên không so trực tiếp con số.'] },
  bong: { label: 'Bóng', name: 'Bóng bàn', seo: 'Bóng bóng bàn', kw: ['bóng 3 sao', 'quả bóng', 'bóng nhựa'],
    desc: 'Bóng 3 sao thi đấu và bóng tập đạt chuẩn ITTF, bán lẻ và theo hộp.',
    ask: ['Bóng tập và bóng thi đấu khác nhau thế nào', 'Bóng thi đấu thường là loại 3 sao, tròn đều và nảy ổn định hơn nên hợp đánh trận. Bóng tập có giá mềm hơn, mua số lượng nhiều để tập giao bóng hoặc tập đa bóng.',
      'Nên dùng một loại bóng cố định khi tập, vì mỗi loại có độ nảy và độ cứng hơi khác nhau, đổi liên tục sẽ khó giữ cảm giác tay.'] },
  ban: { label: 'Bàn bóng bàn', name: 'Bàn bóng bàn', seo: 'Bàn bóng bàn', kw: ['bàn bóng bàn', 'mặt bàn'],
    desc: 'Bàn trong nhà, ngoài trời và bàn gấp gọn cho gia đình, cơ quan, câu lạc bộ.',
    ask: ['Chọn bàn bóng bàn theo không gian', 'Bàn tiêu chuẩn dài 2,74 m, rộng 1,525 m, cao 0,76 m. Ngoài kích thước bàn, cần chừa thêm khoảng trống hai đầu và hai bên để di chuyển.',
      'Mặt bàn càng dày thì bóng nảy càng đều. Gia đình thường chọn bàn gấp gọn có bánh xe, câu lạc bộ nên chọn mặt dày và khung chắc. Bàn đặt ngoài trời cần loại chịu được mưa nắng.'] },
  'do-thi-dau': { label: 'Đồ thi đấu', name: '', seo: 'Đồ thi đấu bóng bàn', kw: ['giày', 'keo', 'phụ kiện', 'bảo quản'],
    desc: 'Giày bám sàn, áo quần thoáng khí, bao vợt và phụ kiện cho buổi tập lẫn giải đấu.',
    ask: ['Trang bị cần có khi chơi bóng bàn', 'Giày bóng bàn có đế bám và mỏng, giúp đổi hướng nhanh và đỡ trơn trên sàn nhà thi đấu. Bao vợt cứng giữ cốt và mặt khỏi va đập, tấm bảo vệ giúp mặt vợt lâu xuống cấp.',
      'Dán mặt vợt nên dùng keo sữa dành riêng cho bóng bàn để khi thay mặt không làm tróc gỗ của cốt.'] },
  'combo-vot': { label: 'Combo vợt', name: 'Combo vợt', seo: 'Combo vợt bóng bàn', kw: ['combo', 'người mới', 'cây vợt đầu tiên'],
    desc: 'Cốt và hai mặt vợt đã phối sẵn theo trình độ. Một lựa chọn, không lo lệch bộ.',
    ask: ['Khi nào nên mua combo', 'Combo hợp với người mới hoặc người không muốn tự phối cốt và mặt. Cốt và hai mặt đã được chọn cho cùng một trình độ nên không bị lệch, ví dụ cốt quá nhanh đi với mặt quá cứng.',
      'Nếu bạn đã quen một loại mặt vợt, có thể giữ mặt đang dùng và chỉ đổi cốt. Nhắn cho chúng tôi cây vợt hiện tại để được gợi ý.'] },
  'do-cu': { label: 'Đồ đã qua sử dụng', name: '', seo: 'Đồ bóng bàn đã qua sử dụng', kw: ['đồ cũ', 'đã qua sử dụng', 'bảo quản'],
    desc: 'Cốt và mặt vợt đã qua sử dụng, mô tả đúng tình trạng thật, giá mềm hơn hàng mới.',
    ask: ['Kiểm tra gì khi mua đồ đã qua sử dụng', 'Với cốt vợt, xem mặt gỗ có tróc hoặc nứt không, cán có lỏng không và cân lại trọng lượng. Với mặt vợt, xem độ bám, viền mút và vùng đánh bóng nhiều có bị bóng, chai không.', ''] },
};
const NAV = ['cot-vot', 'mat-vot', 'bong', 'ban', 'do-thi-dau', 'combo-vot'];
const NAV_LABEL = { ban: 'Bàn', 'combo-vot': 'Combo' };
const catUrl = (c, b) => `/${c}${b ? '/' + encodeURIComponent(b) : ''}.html`;

const SHOP = { name: SITE, phone: '+84961269386', street: '286 Nguyễn Xiển, Thanh Liệt', city: 'Hà Nội' };

function headerHtml(path, overlay) {
  const on = p => (path === p || path.startsWith(p.replace(/\.html$/, '/')) ? ' aria-current="page"' : '');
  return `<header class="bbv-header${overlay ? ' is-overlay' : ''}"><div class="wrap bbv-header__in"><a class="brand" href="/" aria-label="Bóng Bàn Việt — trang chủ"><img src="/images/optimized/logo-bongbanviet-160.webp" alt="" width="42" height="42"><span><b>BÓNG BÀN VIỆT</b><small>Tư vấn chuẩn, hàng chính hãng</small></span></a><nav class="nav" aria-label="Danh mục">` +
    NAV.map(c => `<a href="${catUrl(c)}"${on(catUrl(c))}>${NAV_LABEL[c] || CATS[c].label}</a>`).join('') +
    `<a href="/tin-tuc.html"${on('/tin-tuc.html')}>Tin tức</a><a href="/kien-thuc.html"${on('/kien-thuc.html')}>Kiến thức</a></nav></div></header>`;
}
function footerHtml() {
  return `<footer class="bbv-footer on-dark"><div class="wrap"><div class="foot-grid"><div><p><b>BÓNG BÀN VIỆT</b><br>286 Nguyễn Xiển, Thanh Liệt, Hà Nội<br>Mở cửa 8:00 – 20:00, thứ 2 – chủ nhật<br><a href="tel:0961269386">Hotline, Zalo 096.1269.386</a></p></div>` +
    `<div><h3>Sản phẩm</h3>${NAV.map(c => `<a href="${catUrl(c)}">${NAV_LABEL[c] || CATS[c].label}</a>`).join('')}<a href="/do-cu.html">Đồ đã qua sử dụng</a></div>` +
    `<div><h3>Hỗ trợ</h3><a href="/huong-dan-mua-hang.html">Hướng dẫn mua hàng</a><a href="/chinh-sach-doi-tra.html">Chính sách đổi trả</a><a href="/tin-tuc.html">Tin tức bóng bàn</a><a href="/kien-thuc.html">Kiến thức bóng bàn</a><a href="/lien-he.html">Liên hệ</a></div></div></div></footer>`;
}
/* Đặt menu và chân trang vào hai khung có sẵn; js/bbv.js thay bằng bản đầy đủ khi chạy */
function shell(html, path) {
  return html
    .replace(/<div id="bbv-header"( data-overlay)?><\/div>/, (_m, o) => `<div id="bbv-header"${o || ''}>${headerHtml(path, !!o)}</div>`)
    .replace('<div id="bbv-footer"></div>', () => `<div id="bbv-footer">${footerHtml()}</div>`);
}

module.exports = function seoPages(db, { productRow, publicProductPath, absolutePublicUrl, articlesFor }) {
  const abs = absolutePublicUrl;
  const crumbLd = list => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: list.map(([name, p], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(p) })) });
  const shop = () => ({ '@type': 'SportingGoodsStore', '@id': abs('/#shop'), name: SHOP.name, url: abs('/'), telephone: SHOP.phone,
    logo: abs('/logo_bongbanviet.png'), image: abs('/images/optimized/banner-homepage-1600.webp'),
    address: { '@type': 'PostalAddress', streetAddress: SHOP.street, addressLocality: SHOP.city, addressCountry: 'VN' },
    openingHoursSpecification: { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], opens: '08:00', closes: '20:00' },
    sameAs: ['https://facebook.com/profile.php?id=61597914847806', 'https://instagram.com/bongbanviet', 'https://tiktok.com/@bongbanviet'] });
  const homeLd = () => ldTag([{ '@context': 'https://schema.org', ...shop() },
    { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE, url: abs('/'), inLanguage: 'vi', publisher: { '@id': abs('/#shop') } }]);
  const contactLd = () => ldTag([{ '@context': 'https://schema.org', ...shop() }, crumbLd([['Trang chủ', '/'], ['Liên hệ', '/lien-he.html']])]);

  const variantsOf = p => (p.variants || []).filter(v => v && v.name);
  const imagesOf = p => [...new Set([...(p.images || []), ...(p.variants || []).map(v => v && v.image)].filter(Boolean))];
  const prices = p => [p.price, ...variantsOf(p).map(v => v.price)].map(priceNum).filter(Boolean);
  const showPrice = p => fmtPrice(p.price) || fmtPrice(variantsOf(p)[0]?.price);
  const specsOf = p => { const s = p.specs && Object.keys(p.specs).length ? p.specs : variantsOf(p)[0]?.specs; return Object.entries(s || {}).filter(([, v]) => v != null && String(v).trim()).map(([k, v]) => [k.replace(/^[^\p{L}\d]+/u, '').trim(), String(v).trim()]); };

  /* "Viscaria" → "Cốt vợt Butterfly Viscaria"; không lặp chữ đã có trong tên */
  function fullName(p) {
    const name = String(p.name || '').trim(), key = fold(name);
    const cat = p.condition === 'used' ? '' : CATS[p.category_slug]?.name || '';
    const brand = brandLabel(p.brand_slug);
    const hasCat = !cat || key.includes(fold(cat)) || (p.category_slug === 'ban' && key.startsWith('ban')) || (p.category_slug === 'bong' && key.startsWith('bong')) || (p.category_slug === 'mat-vot' && key.startsWith('mat ')) || (p.category_slug === 'cot-vot' && key.startsWith('cot ')) || key.startsWith('combo');
    return [hasCat ? '' : cat, !brand || key.includes(fold(brand)) ? '' : brand, name].filter(Boolean).join(' ');
  }

  function productMeta(p) {
    const name = fullName(p), price = showPrice(p);
    const used = p.condition === 'used';
    const tail = used ? 'đã qua sử dụng' : 'chính hãng';
    const long = `${name} ${tail}`;
    const specs = specsOf(p).filter(([k, v]) => k.length < 25 && v.length < 45).slice(0, 3).map(([k, v]) => `${k}: ${v}`).join(', ');
    const own = plain(variantsOf(p)[0]?.desc || p.description).replace(/[#*]+\s*/g, '');
    const description = clip([`${long}${price ? `, giá ${price}` : ''}.`, specs ? specs + '.' : own, 'Tư vấn theo lối chơi, giao toàn quốc.'].filter(Boolean).join(' '), 158);
    return { title: withSite(fold(long).length <= 65 ? long : name), description, image: imagesOf(p)[0] || '/logo_bongbanviet.png' };
  }

  function card(p) {
    const img = imagesOf(p)[0], brand = brandLabel(p.brand_slug), price = showPrice(p);
    return `<a class="pcard is-in" href="${esc(publicProductPath(p))}"><div class="pcard__media">${img ? `<img class="main" src="${esc(img)}" alt="${esc(fullName(p))}" loading="lazy" decoding="async">` : ''}${brand ? `<span class="pcard__brand">${esc(brand)}</span>` : ''}</div>` +
      `<div class="pcard__body"><span class="pcard__name">${esc(p.name)}</span><span class="pcard__price${price ? '' : ' is-contact'}">${esc(price || 'Liên hệ báo giá')}</span></div></a>`;
  }
  const rowsOf = (where, ...args) => db.prepare(`SELECT * FROM products WHERE ${where} ORDER BY
    CASE WHEN images IS NOT NULL AND TRIM(images) NOT IN ('', '[]') THEN 0 ELSE 1 END, featured DESC, sort_order, created_at DESC`).all(...args).map(productRow);

  const readMore = list => (list.length ? `<ul class="seo-links">${list.map(a => `<li><a href="${esc(a.url)}">${esc(a.title)}</a></li>`).join('')}</ul>` : '');

  function fillProduct(html, p) {
    const cat = p.category_slug || '', c = CATS[cat], brand = brandLabel(p.brand_slug), url = publicProductPath(p), name = fullName(p);
    const trail = [['Trang chủ', '/']];
    if (c) trail.push([c.label, catUrl(cat)]);
    if (c && brand && cat !== 'combo-vot') trail.push([brand, catUrl(cat, p.brand_slug)]);
    trail.push([p.name, url]);
    const imgs = imagesOf(p), specs = specsOf(p), price = showPrice(p), desc = variantsOf(p)[0]?.desc || p.description;
    const target = priceNum(p.price);
    const near = c && cat !== 'combo-vot' ? rowsOf('category_slug = ? AND slug <> ?', cat, p.slug).filter(r => imagesOf(r).length)
      .map(r => [r, (r.brand_slug === p.brand_slug ? 0 : 1e9) + Math.abs(priceNum(r.price) - target)]).sort((a, b) => a[1] - b[1]).slice(0, 4).map(x => x[0]) : [];
    const reads = articlesFor([p.name], 3);

    const nums = prices(p), offer = { priceCurrency: 'VND', availability: `https://schema.org/${p.in_stock ? 'InStock' : 'OutOfStock'}`, url: abs(url) };
    const low = Math.min(...nums), high = Math.max(...nums);
    const ld = [crumbLd(trail)];
    // Không có giá thì không khai Product: Google báo lỗi khi thiếu cả giá lẫn đánh giá
    if (nums.length) ld.push({ '@context': 'https://schema.org', '@type': 'Product', name, sku: p.slug, image: imgs.map(abs), description: clip(desc, 300) || name,
      ...(brand ? { brand: { '@type': 'Brand', name: brand } } : {}), itemCondition: `https://schema.org/${p.condition === 'used' ? 'UsedCondition' : 'NewCondition'}`,
      offers: low === high ? { '@type': 'Offer', price: low, ...offer } : { '@type': 'AggregateOffer', lowPrice: low, highPrice: high, offerCount: nums.length, ...offer } });

    const put = (from, to) => { html = html.replace(from, () => to); };
    put('</head>', `  ${ldTag(ld)}\n</head>`);
    put('id="pd" aria-busy="true"', 'id="pd" data-ssr');
    put('id="crumbs"><a href="/">Trang chủ</a></nav>', `id="crumbs">${trail.map(([n, u], i) => (i < trail.length - 1 ? `<a href="${esc(u)}">${esc(n)}</a><span aria-hidden="true">/</span>` : `<span aria-current="page">${esc(n)}</span>`)).join('')}</nav>`);
    put('<img id="mainImg" alt=""', imgs[0] ? `<img id="mainImg" src="${esc(imgs[0])}" alt="${esc(name)}" fetchpriority="high"` : `<img id="mainImg" alt="${esc(name)}"`);
    put('id="brand"></span>', `id="brand">${esc(brand || c?.label || '')}</span>`);
    put('<span class="skel-line"></span></h1>', `${esc(p.name)}</h1>`);
    put('class="pd__price" id="price"></span>', `class="pd__price${price ? '' : ' is-contact'}" id="price">${esc(price || 'Liên hệ để biết giá')}</span>`);
    put('id="stock"></span>', `id="stock">${p.in_stock ? 'Còn hàng tại shop' : 'Tạm hết, nhắn để đặt trước'}</span>`);
    if (specs.length) {
      put('id="specsWrap" hidden>', 'id="specsWrap">');
      put('<dl id="specs"></dl>', `<dl id="specs">${specs.map(([k, v]) => `<div class="row"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`);
    }
    if (plain(desc).length > 20) {
      put('id="descWrap" hidden>', 'id="descWrap">');
      put('id="desc"></div>', `id="desc">${formatDesc(desc)}</div>`);
    }
    if (near.length) {
      put('id="relatedWrap" hidden>', 'id="relatedWrap">');
      put('id="relatedAll" href="/">Xem cả danh mục</a>', `id="relatedAll" href="${catUrl(cat)}">Xem tất cả ${esc(c.label.toLowerCase())}</a>`);
      put('id="related"></div>', `id="related">${near.map(card).join('')}</div>`);
    }
    put('<!--BAI-VIET-->', !reads.length ? '' : `<section class="sec seo-reads"><div class="wrap"><h2>Bài viết nhắc tới ${esc(p.name)}</h2>${readMore(reads)}</div></section>`);
    return html;
  }

  /* Trả null khi hãng/nhóm không có thật, để máy chủ báo 404 */
  function category(cat, part) {
    const c = CATS[cat];
    if (!c) return null;
    const combo = cat === 'combo-vot';
    let rows = combo ? db.prepare('SELECT * FROM combos ORDER BY sort_order ASC').all().map(r => ({ ...r, category_slug: cat, images: (() => { try { return JSON.parse(r.images || '[]'); } catch { return []; } })() }))
      : cat === 'do-cu' ? rowsOf("condition = 'used'") : rowsOf('category_slug = ?', cat);
    const brands = [...new Set(rows.map(r => r.brand_slug).filter(b => b && b !== 'khac'))];
    if (part) {
      rows = rows.filter(r => (combo ? r.level : cat === 'do-thi-dau' && SUB[part] ? r.gear_subcategory : r.brand_slug || 'khac') === part);
      if (!rows.length) return null;
    }
    const brand = part && !combo && !SUB[part] ? brandLabel(part) || 'hãng khác' : '';
    const h1 = !part ? c.label : combo ? `${c.label} ${LEVEL[part]?.toLowerCase() || part}` : SUB[part] || `${c.label} ${brand}`;
    const all = rows.flatMap(prices).sort((a, b) => a - b);
    const names = rows.slice(0, 4).map(r => r.name).join(', ');
    const range = all.length > 1 && all[0] !== all.at(-1) ? `giá từ ${vnd(all[0])} đến ${vnd(all.at(-1))}` : all.length ? `giá ${vnd(all[0])}` : '';
    const seoName = !part ? c.seo : brand ? `${c.seo} ${brand}` : h1;
    const facts = `Cửa hàng đang có ${rows.length} ${combo ? 'combo' : 'mẫu'} ${h1.replace(/^./, m => m.toLowerCase())}${range ? `, ${range}` : ''}.${rows.length > 1 && !combo ? ` Đứng đầu danh sách: ${names}.` : ''}`;
    const meta = part ? { title: withSite(cat === 'do-cu' ? `${seoName}` : `${seoName} chính hãng: giá, thông số`),
      description: clip(`${seoName}: ${rows.length} mẫu${range ? `, ${range}` : ''}. ${rows.length > 1 ? `Gồm ${names}. ` : ''}Tư vấn chọn theo trình độ và lối chơi tại 286 Nguyễn Xiển, Hà Nội.`, 158) } : {};
    return { cat, part, c, rows, h1, facts, brands, meta, combo };
  }

  function fillCategory(html, v) {
    const { cat, part, c, rows, h1, facts, brands, combo } = v;
    const url = catUrl(cat, part), trail = [['Trang chủ', '/'], [c.label, catUrl(cat)]];
    if (part) trail.push([h1, url]);
    const itemUrl = r => (combo ? `/san-pham.html?id=${encodeURIComponent(r.slug)}` : publicProductPath(r));
    const ld = [crumbLd(trail), { '@context': 'https://schema.org', '@type': 'ItemList', name: h1, numberOfItems: rows.length,
      itemListElement: rows.slice(0, 100).map((r, i) => ({ '@type': 'ListItem', position: i + 1, name: r.name, url: abs(itemUrl(r)) })) }];
    const other = brands.filter(b => b !== part);
    const seo = `<section class="sec seo-text"><div class="wrap"><h2>${esc(c.ask[0])}</h2><p>${esc(facts)}</p>${c.ask.slice(1).filter(Boolean).map(t => `<p>${esc(t)}</p>`).join('')}` +
      (other.length > 1 && !combo ? `<h3>${esc(c.label)} theo hãng</h3><p class="seo-brands">${other.map(b => `<a href="${catUrl(cat, b)}">${esc(c.label)} ${esc(brandLabel(b))}</a>`).join('')}</p>` : '') +
      (() => { const l = articlesFor(part && brandLabel(part) ? [brandLabel(part), ...c.kw] : c.kw, 5); return l.length ? `<h3>Bài viết nên đọc trước khi chọn</h3>${readMore(l)}` : ''; })() + '</div></section>';
    const cards = combo ? rows.map(r => `<a class="pcard is-in" href="${esc(itemUrl(r))}"><div class="pcard__body"><span class="pcard__name">${esc(r.name)}</span><span>${esc(clip(r.description, 150))}</span><span class="pcard__price">${esc(fmtPrice(r.price) || 'Liên hệ')}</span></div></a>`) : rows.map(card);
    const put = (from, to) => { html = html.replace(from, () => to); };
    put('</head>', `  ${ldTag(ld)}\n</head>`);
    put('<span id="crumbCat">Danh mục</span>', part ? `<a id="crumbCat" href="${catUrl(cat)}">${esc(c.label)}</a>` : `<span id="crumbCat" aria-current="page">${esc(c.label)}</span>`);
    put('<h1 id="catTitle" data-split>Danh mục</h1>', `<h1 id="catTitle" data-split>${esc(h1)}</h1>`);
    put('id="catDesc"></p>', `id="catDesc">${esc(c.desc)}</p>`);
    put('aria-live="polite"></p>', `aria-live="polite">${rows.length} ${combo ? 'combo' : 'sản phẩm'} đang bán</p>`);
    put('id="grid" aria-live="polite"></div>', `id="grid" data-ssr aria-live="polite">${cards.join('')}</div>`);
    put('<!--SEO-TEXT-->', seo);
    return html;
  }

  return { shell, homeLd, contactLd, productMeta, fillProduct, category, fillCategory, fullName, card, crumbLd };
};
Object.assign(module.exports, { clip, withSite, shell, ldTag, fold, plain });
