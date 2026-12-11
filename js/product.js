/* Trang chi tiết sản phẩm */
(function () {
  'use strict';
  var B = window.BBV, esc = B.esc;
  var R = B.REDUCED || typeof gsap === 'undefined';
  var $ = function (id) { return document.getElementById(id); };
  var CAT_LABEL = { 'cot-vot': 'Cốt vợt', 'mat-vot': 'Mặt vợt', bong: 'Bóng', ban: 'Bàn', 'do-thi-dau': 'Đồ thi đấu', 'combo-vot': 'Combo vợt', 'do-cu': 'Đồ đã qua sử dụng' };

  var qs = new URLSearchParams(location.search);
  var parts = location.pathname.split('/').filter(Boolean);
  var slug = qs.get('id') || qs.get('slug') || (parts.length === 3 ? decodeURIComponent(parts[2]) : '');

  if (!slug) return notFound();
  B.api('/api/products/' + encodeURIComponent(slug)).then(render).catch(notFound);

  function notFound() {
    $('pd').hidden = true; $('crumbs').hidden = true; $('missing').hidden = false;
    document.title = 'Không tìm thấy sản phẩm | BÓNG BÀN VIỆT';
  }

  /* ---- Description: plain text with emoji headings + bullets → semantic HTML ---- */
  function formatDesc(text) {
    var t = String(text || '');
    if (/<\s*(p|ul|ol|h\d|br)\b/i.test(t)) t = t.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, '');
    var lines = t.split(/\r?\n/).map(function (l) { return l.trim(); });
    var out = [], list = null;
    function close() { if (list) { out.push('<ul>' + list.join('') + '</ul>'); list = null; } }
    lines.forEach(function (l) {
      if (!l) { close(); return; }
      var bullet = l.match(/^(?:[•*\-–]|\d+[.)])\s+(.*)$/);
      if (bullet) { (list = list || []).push('<li>' + esc(bullet[1]) + '</li>'); return; }
      close();
      var letters = l.replace(/[^\p{L}]/gu, '');
      var isHead = /:$/.test(l) && l.length < 90 || (letters.length > 6 && letters === letters.toUpperCase() && l.length < 90);
      if (isHead) {
        var h = l.replace(/:$/, '');
        if (letters === letters.toUpperCase()) h = h.toLowerCase().replace(/(^|\s)(\p{L})/u, function (m, s, c) { return s + c.toUpperCase(); });
        out.push('<h3>' + esc(h) + '</h3>');
      } else out.push('<p>' + esc(l) + '</p>');
    });
    close();
    return out.join('');
  }

  function render(p) {
    brandSlug = p.brand_slug || ''; catSlug = p.category_slug || '';
    var cat = p.category_slug || (p.level ? 'combo-vot' : '');
    var catLabel = CAT_LABEL[cat] || 'Sản phẩm';
    var brand = B.brandLabel(p.brand_slug);
    document.title = p.name + ' | BÓNG BÀN VIỆT';

    /* crumbs */
    var cr = '<a href="/">Trang chủ</a><span aria-hidden="true">/</span>';
    if (cat) cr += '<a href="' + B.catUrl(cat) + '">' + esc(catLabel) + '</a><span aria-hidden="true">/</span>';
    if (brand && cat && cat !== 'combo-vot') cr += '<a href="' + B.catUrl(cat, p.brand_slug) + '">' + esc(brand) + '</a><span aria-hidden="true">/</span>';
    cr += '<span aria-current="page">' + esc(p.name) + '</span>';
    $('crumbs').innerHTML = cr;

    $('brand').textContent = brand || catLabel;
    $('name').textContent = p.name;
    var badge = p.badge || (p.condition === 'used' ? 'Đã qua sử dụng' : '');
    if (badge) { $('badge').textContent = badge; $('badge').hidden = false; }
    var inStock = p.in_stock !== false && p.in_stock !== 0;
    $('stock').textContent = inStock ? 'Còn hàng tại shop' : 'Tạm hết, nhắn để đặt trước';
    $('stock').classList.toggle('is-out', !inStock);
    $('zalo').href = $('dockZalo').href = B.zaloLink('Tôi muốn hỏi về ' + p.name);
    initDock();
    setPrice(p.price || (p.variants && p.variants[0] && p.variants[0].price));

    /* gallery */
    var imgs = B.firstImage(p);
    (p.variants || []).forEach(function (v) { if (v && v.image && imgs.indexOf(v.image) < 0) imgs.push(v.image); });
    var main = $('mainImg');
    main.alt = p.name;
    if (imgs[0]) main.src = imgs[0]; else main.replaceWith(Object.assign(document.createElement('div'), { className: 'pd-noimg', textContent: 'Ảnh đang cập nhật' }));
    var thumbs = $('thumbs');
    if (imgs.length > 1) {
      thumbs.innerHTML = imgs.map(function (src, k) { return '<button type="button" role="listitem" aria-label="Ảnh ' + (k + 1) + '" aria-current="' + (k === 0) + '" data-src="' + esc(src) + '"><img src="' + esc(src) + '" alt="" loading="lazy"></button>'; }).join('');
      thumbs.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) showImage(b.dataset.src); });
    }
    initZoom();

    /* variants */
    var vs = (p.variants || []).filter(function (v) { return v && v.name; });
    if (vs.length) {
      $('variantsWrap').hidden = false;
      $('variants').innerHTML = vs.map(function (v, k) {
        return '<button type="button" role="radio" aria-checked="' + (k === 0) + '" data-k="' + k + '">' + (v.color_code ? '<i style="background:' + esc(v.color_code) + '"></i>' : '') + esc(v.name) + '</button>';
      }).join('');
      $('variants').addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        $('variants').querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-checked', x === b ? 'true' : 'false'); });
        var v = vs[+b.dataset.k];
        setPrice(v.price || p.price, true);
        if (v.image) showImage(v.image);
        renderSpecs(v.specs && Object.keys(v.specs).length ? v.specs : p.specs);
        renderDesc(v.desc || p.description);
        $('zalo').href = $('dockZalo').href = B.zaloLink('Tôi muốn hỏi về ' + p.name + ' (' + v.name + ')');
      });
      if (vs[0].image) showImage(vs[0].image, true);
    }

    var v0 = vs[0] || {};
    var ownSpecs = p.specs && Object.keys(p.specs).length;
    renderSpecs(ownSpecs ? p.specs : (v0.specs || p.specs));
    if (p.level) renderSpecs({ 'Trình độ': ({ beginner: 'Người mới', intermediate: 'Trung cấp', advanced: 'Nâng cao', pro: 'Câu lạc bộ, HLV' })[p.level] || p.level, 'Cốt vợt': p.blade, 'Mặt thuận tay': p.rubber_fh, 'Mặt trái tay': p.rubber_bh });

    /* description */
    renderDesc(v0.desc || p.description);

    /* hidden commerce hook */
    $('addCart').addEventListener('click', function () { window.dispatchEvent(new CustomEvent('bbv:add-to-cart', { detail: p })); });

    $('pd').setAttribute('aria-busy', 'false');
    jsonLd(p, imgs);
    intro();
    B.initSplits();
    loadRelated(p, cat);
  }

  /* Mobile: hiện thanh Zalo/Gọi khi nút tư vấn chính đã ra khỏi màn hình */
  function initDock() {
    var dock = $('pdock'), cta = $('zalo');
    if (!dock || !cta || !('IntersectionObserver' in window)) return;
    document.body.classList.add('has-pdock');
    new IntersectionObserver(function (en) {
      var on = !en[0].isIntersecting && en[0].boundingClientRect.top < 0;
      dock.classList.toggle('is-on', on);
      document.body.classList.toggle('pdock-on', on);
      dock.setAttribute('aria-hidden', String(!on));
      dock.querySelectorAll('a').forEach(function (a) { a.tabIndex = on ? 0 : -1; });
    }).observe(cta);
  }

  function setPrice(v, animate) {
    var el = $('price'), txt = B.fmtPrice(v);
    el.textContent = txt || 'Liên hệ để biết giá';
    el.classList.toggle('is-contact', !txt);
    if (animate && !R) gsap.fromTo(el, { y: 10, opacity: 0 }, { y: 0, opacity: 1, duration: .45, ease: 'expo.out' });
  }

  function showImage(src, instant) {
    var main = $('mainImg'); if (!main || main.getAttribute('src') === src) return;
    $('thumbs').querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-current', b.dataset.src === src ? 'true' : 'false'); });
    if (R || instant) { main.src = src; return; }
    gsap.to(main, { opacity: 0, scale: .94, duration: .22, ease: 'power2.in', onComplete: function () {
      main.src = src;
      gsap.fromTo(main, { opacity: 0, scale: 1.04 }, { opacity: 1, scale: 1, duration: .55, ease: 'expo.out' });
    } });
  }

  function initZoom() {
    var stage = $('stage'), img = $('mainImg');
    if (!img || !matchMedia('(pointer: fine)').matches) return;
    stage.addEventListener('pointerenter', function () { stage.classList.add('is-zoom'); });
    stage.addEventListener('pointerleave', function () { stage.classList.remove('is-zoom'); img.style.transformOrigin = ''; });
    stage.addEventListener('pointermove', function (e) {
      var r = stage.getBoundingClientRect();
      img.style.transformOrigin = ((e.clientX - r.left) / r.width * 100) + '% ' + ((e.clientY - r.top) / r.height * 100) + '%';
    });
  }

  function renderDesc(text) {
    var ok = !!text && B.plainText(text).length > 20;
    if (ok) $('desc').innerHTML = formatDesc(text);
    $('descWrap').hidden = !ok;
  }

  var brandSlug = '', catSlug = '';
  function renderSpecs(specs) {
    var ms = B.meters(specs, brandSlug, catSlug);
    var mEl = $('meters');
    if (ms.length) {
      mEl.hidden = false;
      mEl.innerHTML = ms.map(function (m) { return '<div class="pmeter"><span>' + m.label + '</span><b data-v="' + m.value + '" data-s="' + (m.suffix || '') + '">' + m.value + (m.suffix || '') + '</b><i style="--v:' + m.pct.toFixed(0) + '%"></i></div>'; }).join('');
      if (!R) {
        mEl.querySelectorAll('.pmeter i').forEach(function (bar, k) {
          gsap.fromTo(bar, { clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)', duration: 1.2, delay: .5 + k * .12, ease: 'expo.out' });
        });
        mEl.querySelectorAll('.pmeter b').forEach(function (b, k) {
          var target = parseFloat(b.dataset.v), o = { v: 0 }, dec = String(b.dataset.v).indexOf('.') > -1 ? 1 : 0;
          gsap.to(o, { v: target, duration: 1.3, delay: .5 + k * .12, ease: 'power3.out', onUpdate: function () { b.textContent = o.v.toFixed(dec) + (b.dataset.s || ''); } });
        });
      }
    } else mEl.hidden = true;

    var rows = specs && typeof specs === 'object' ? Object.keys(specs).filter(function (k) { return specs[k] != null && String(specs[k]).trim(); }) : [];
    $('specsWrap').hidden = !rows.length;
    $('specs').innerHTML = rows.map(function (k) {
      var label = k.replace(/^[^\p{L}\d]+/u, '').trim();
      return '<div class="row"><dt>' + esc(label) + '</dt><dd>' + esc(specs[k]) + '</dd></div>';
    }).join('');
  }

  function intro() {
    if (R) return;
    var tl = gsap.timeline({ defaults: { ease: 'expo.out' } });
    tl.from('.pd__brand, .pd__price-row, .pd__variants, .pd__meters, .pd__cta, .pd__note', { y: 26, opacity: 0, duration: .9, stagger: .07 }, .15);
    if (window.SplitText && document.fonts) document.fonts.ready.then(function () {
      var s = SplitText.create('#name', { type: 'words', mask: 'words' });
      gsap.from(s.words, { yPercent: 110, duration: 1, ease: 'expo.out', stagger: .04 });
    });
    gsap.from('.pd__thumbs button', { y: 16, opacity: 0, duration: .6, stagger: .05, delay: .3, ease: 'power3.out' });
    gsap.from('.pd__specs .row', { opacity: 0, x: -12, duration: .5, stagger: .04, ease: 'power2.out', scrollTrigger: { trigger: '#specsWrap', start: 'top 90%', once: true } });
  }

  function loadRelated(p, cat) {
    if (!cat || cat === 'combo-vot') return;
    $('relatedAll').href = B.catUrl(cat);
    $('relatedAll').textContent = 'Xem tất cả ' + (CAT_LABEL[cat] || '').toLowerCase();
    B.api('/api/products?category=' + cat + '&limit=60').then(function (rows) {
      rows = rows.filter(function (r) { return r.slug !== p.slug && B.firstImage(r).length; });
      var target = B.priceNum(p.price);
      rows.sort(function (a, b) {
        var sa = (a.brand_slug === p.brand_slug ? 0 : 1e9) + Math.abs(B.priceNum(a.price) - target);
        var sb = (b.brand_slug === p.brand_slug ? 0 : 1e9) + Math.abs(B.priceNum(b.price) - target);
        return sa - sb;
      });
      rows = rows.slice(0, 4);
      if (!rows.length) return;
      $('related').innerHTML = rows.map(function (r) { return B.card(r); }).join('');
      $('relatedWrap').hidden = false;
      B.animateCards($('related'));
      B.initSplits($('relatedWrap'));
    }).catch(function () {});
  }

  function jsonLd(p, imgs) {
    var n = B.priceNum(p.price);
    var data = {
      '@context': 'https://schema.org', '@type': 'Product', name: p.name,
      image: imgs.map(function (s) { return new URL(s, location.origin).href; }),
      description: B.plainText(p.description, 300),
      brand: p.brand_slug ? { '@type': 'Brand', name: B.brandLabel(p.brand_slug) } : undefined,
      offers: n ? { '@type': 'Offer', priceCurrency: 'VND', price: n, availability: p.in_stock === false ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock', url: location.href } : undefined,
    };
    var s = document.createElement('script');
    s.type = 'application/ld+json';
    s.textContent = JSON.stringify(data);
    document.head.appendChild(s);
  }
})();
