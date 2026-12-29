/* ==========================================================================
   BÓNG BÀN VIỆT — core shell + motion (vanilla, GSAP + Lenis)
   Loaded on every storefront page after /vendor/*.js
   ========================================================================== */
(function () {
  'use strict';

  /* ---- Feature flags -------------------------------------------------
     Thanh toán online đang TẮT. Code giỏ hàng/checkout vẫn giữ nguyên
     (js/storefront.js + /api/storefront/checkout). Bật lại: đặt
     window.BBV_CHECKOUT_ENABLED = true trước khi load file này và
     CHECKOUT_ENABLED=1 trên server. */
  var CHECKOUT = window.BBV_CHECKOUT_ENABLED === true;
  var root = document.documentElement;
  root.classList.add('js');
  if (!CHECKOUT) root.classList.add('no-checkout');

  var PHONE = '0961269386';
  var PHONE_LABEL = '096.1269.386';
  var ZALO = 'https://zalo.me/' + PHONE;
  var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var HAS_GSAP = typeof window.gsap !== 'undefined';

  var CATS = [
    { slug: 'cot-vot', label: 'Cốt vợt' },
    { slug: 'mat-vot', label: 'Mặt vợt' },
    { slug: 'bong', label: 'Bóng' },
    { slug: 'ban', label: 'Bàn' },
    { slug: 'do-thi-dau', label: 'Đồ thi đấu' },
    { slug: 'combo-vot', label: 'Combo' },
  ];
  var CATALOG_ROUTE = { 'cot-vot': 1, 'mat-vot': 1, bong: 1, ban: 1, 'do-thi-dau': 1, 'do-cu': 1 };
  var BRAND_LABEL = { butterfly: 'Butterfly', tibhar: 'Tibhar', unrex: 'Unrex', yinhe: 'Yinhe', dhs: 'DHS', dawei: 'Dawei', palio: 'Palio', avx: 'AVX', khac: '' };

  /* ---- Utils -------------------------------------------------------- */
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function priceNum(v) { var n = String(v || '').replace(/[^0-9]/g, ''); return n ? Number(n) : 0; }
  function fmtPrice(v) {
    if (v == null || v === '') return '';
    var s = String(v).trim();
    var prefix = /^từ\s/i.test(s) ? 'Từ ' : '';
    var n = priceNum(s);
    if (!n) return '';
    return prefix + n.toLocaleString('vi-VN') + '₫';
  }
  function productUrl(p) {
    var c = String(p.category_slug || ''), b = String(p.brand_slug || ''), s = String(p.slug || '');
    if (CATALOG_ROUTE[c] && b && b !== 'khac' && s) return '/' + c + '/' + encodeURIComponent(b) + '/' + encodeURIComponent(s);
    return '/san-pham.html?id=' + encodeURIComponent(s);
  }
  function catUrl(slug, brand) { return '/' + slug + (brand ? '/' + encodeURIComponent(brand) : '') + '.html'; }
  function zaloLink(text) { return ZALO + (text ? '?text=' + encodeURIComponent(text) : ''); }
  function brandLabel(slug) { return BRAND_LABEL[slug] != null ? BRAND_LABEL[slug] : String(slug || '').toUpperCase(); }
  function firstImage(p) {
    var imgs = Array.isArray(p.images) ? p.images.filter(Boolean) : [];
    if (!imgs.length && Array.isArray(p.variants)) p.variants.forEach(function (v) { if (v && v.image) imgs.push(v.image); });
    return imgs;
  }
  function plainText(html, max) {
    var t = String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return max && t.length > max ? t.slice(0, max).replace(/\s\S*$/, '') + '…' : t;
  }
  function api(path) {
    return fetch(path, { headers: { Accept: 'application/json' } }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  /* Rating meters from specs. Thang 10 (shop, cốt Tibhar kiểu "8+"), 15 (cốt Butterfly: độ nảy/độ rung),
     100 (mặt Butterfly), 130 (mặt Tibhar) 12 (mặt Yinhe) hoặc 110 (cốt Unrex). Giá trị ghi "x/10" luôn tính thang 10. */
  function meters(specs, brand, cat) {
    if (!specs || typeof specs !== 'object') return [];
    var want = [
      ['Tốc độ', /tốc\s*độ|speed/i], ['Kiểm soát', /kiểm\s*soát|control/i], ['Độ xoáy', /độ\s*xoáy|spin/i],
      ['Vòng cung', /vòng\s*cung|arc/i], ['Độ nảy', /độ\s*nảy|reaction/i, 15], ['Độ rung', /độ\s*rung|vibration/i, 15],
      ['Ổn định', /ổn\s*định|stability/i, 10], ['Biến hoá', /biến\s*ho[áa]|variation/i, 10]
    ];
    var out = [];
    want.forEach(function (w) {
      var key = Object.keys(specs).find(function (k) { return w[1].test(k); });
      if (!key) return;
      var m = String(specs[key]).match(/(\d+(?:[.,]\d+)?)([+-])?/);
      if (!m) return;
      var v = parseFloat(m[1].replace(',', '.'));
      if (!(v > 0)) return;
      var scale = /\/\s*10(?!\d)/.test(String(specs[key])) ? 10 : v > 15 ? (brand === 'tibhar' ? 130 : brand === 'unrex' ? 110 : 100)
        : brand === 'yinhe' && cat === 'mat-vot' ? 12 : (w[2] || (v > 10 ? 15 : 10));
      var sfx = v <= 10 && m[2] ? m[2] : '';
      var bar = v + (sfx === '+' ? .25 : sfx === '-' ? -.25 : 0);
      out.push({ label: w[0], value: v, suffix: sfx, pct: Math.min(100, (bar / scale) * 100) });
    });
    return out.slice(0, 3);
  }
  function hasKeys(o) { return !!o && typeof o === 'object' && Object.keys(o).length > 0; }

  /* ---- Product card -------------------------------------------------- */
  function card(p, opts) {
    opts = opts || {};
    var imgs = firstImage(p);
    var price = fmtPrice(p.price) || (Array.isArray(p.variants) && p.variants.length ? fmtPrice(p.variants[0].price) : '');
    var b = brandLabel(p.brand_slug);
    var ms = opts.meters === false ? [] : meters(hasKeys(p.specs) ? p.specs : (p.variants && p.variants[0] && p.variants[0].specs), p.brand_slug, p.category_slug);
    var badge = p.badge || (p.condition === 'used' ? 'Đã qua sử dụng' : '');
    var media = imgs.length
      ? (imgs[1] ? '<img class="alt" src="' + esc(imgs[1]) + '" alt="" loading="lazy" decoding="async">' : '') +
        '<img class="main" src="' + esc(imgs[0]) + '" alt="' + esc(p.name) + '" loading="lazy" decoding="async" data-vt="prod-img">'
      : '<div style="position:absolute;inset:0;display:grid;place-items:center;color:#8C9AAE;font-size:.85rem">Ảnh đang cập nhật</div>';
    return '<a class="pcard" href="' + esc(productUrl(p)) + '" data-slug="' + esc(p.slug) + '" data-cat="' + esc(p.category_slug || '') + '">' +
      '<div class="pcard__media' + (imgs[1] ? ' has-alt' : '') + '">' + media +
      (badge ? '<span class="pcard__badge">' + esc(badge) + '</span>' : '') +
      (b ? '<span class="pcard__brand">' + esc(b) + '</span>' : '') +
      '</div><div class="pcard__body"><span class="pcard__name">' + esc(p.name) + '</span>' +
      (ms.length ? '<div class="pcard__meters">' + ms.map(function (m) {
        return '<div class="meter"><span>' + m.label + '</span><i style="--v:' + m.pct.toFixed(0) + '%"></i><b>' + m.value + (m.suffix || '') + '</b></div>';
      }).join('') + '</div>' : '') +
      '<span class="pcard__price' + (price ? '' : ' is-contact') + '">' + (price || 'Liên hệ báo giá') + '</span>' +
      '</div></a>';
  }
  function cardSkeletons(n) { var s = ''; for (var i = 0; i < n; i++) s += '<div class="skeleton"></div>'; return s; }

  /* ---- Icons ---------------------------------------------------------- */
  var I = {
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 8h16M4 16h16"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-12.2 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5z"/></svg>',
  };
  window.BBV_ICONS = I;

  /* ---- Shell: header, mobile nav, search, footer ---------------------- */
  function currentSection() {
    var p = location.pathname.replace(/\.html$/, '');
    if (p === '/' || p === '/index') return 'home';
    var seg = p.split('/').filter(Boolean)[0] || '';
    if (seg === 'san-pham') return '';
    return seg;
  }

  function renderHeader() {
    var mount = document.getElementById('bbv-header');
    if (!mount) return;
    var sec = currentSection();
    var overlay = mount.hasAttribute('data-overlay');
    var links = CATS.map(function (c) {
      return '<a href="' + catUrl(c.slug) + '"' + (sec === c.slug ? ' aria-current="page"' : '') + '>' + c.label + '</a>';
    }).join('') + '<a href="/tin-tuc.html"' + (sec === 'tin-tuc' ? ' aria-current="page"' : '') + '>Tin tức</a><a href="/kien-thuc.html"' + (sec === 'kien-thuc' ? ' aria-current="page"' : '') + '>Kiến thức</a>';

    var header = document.createElement('header');
    header.className = 'bbv-header' + (overlay ? ' is-overlay' : '');
    header.innerHTML =
      '<div class="wrap bbv-header__in">' +
        '<a class="brand" href="/" aria-label="Bóng Bàn Việt — trang chủ"><img src="/images/optimized/logo-bongbanviet-160.webp" alt="" width="42" height="42"><span><b>BÓNG BÀN VIỆT</b><small>Tư vấn chuẩn, hàng chính hãng</small></span></a>' +
        '<nav class="nav" aria-label="Danh mục">' + links + '</nav>' +
        '<div class="header-actions">' +
          '<button class="icon-btn" type="button" data-open-search aria-label="Tìm sản phẩm">' + I.search + '</button>' +
          '<a class="btn btn--red header-zalo" href="' + ZALO + '" target="_blank" rel="noopener">' + I.chat + 'Tư vấn Zalo</a>' +
          '<button class="icon-btn menu-btn" type="button" data-open-menu aria-label="Mở menu" aria-expanded="false">' + I.menu + '</button>' +
        '</div>' +
      '</div>';
    mount.replaceWith(header);

    var mnav = document.createElement('div');
    mnav.className = 'mnav';
    mnav.id = 'mnav';
    mnav.setAttribute('aria-hidden', 'true');
    mnav.innerHTML = '<button class="icon-btn mnav__close" type="button" data-close-menu aria-label="Đóng menu">' + I.close + '</button>' +
      '<a class="mnav__link" href="/">Trang chủ</a>' +
      CATS.map(function (c) { return '<a class="mnav__link" href="' + catUrl(c.slug) + '">' + c.label + '</a>'; }).join('') +
      '<a class="mnav__link" href="/tin-tuc.html">Tin tức</a><a class="mnav__link" href="/kien-thuc.html">Kiến thức</a><a class="mnav__link" href="/lien-he.html">Liên hệ</a>' +
      '<div class="mnav__foot"><a class="btn btn--red" href="' + ZALO + '" target="_blank" rel="noopener">' + I.chat + 'Zalo ' + PHONE_LABEL + '</a><a class="btn btn--ghost" href="tel:' + PHONE + '">' + I.phone + 'Gọi ngay</a></div>';
    document.body.appendChild(mnav);
    mnav.querySelectorAll('.mnav__link').forEach(function (a, i) { a.style.transitionDelay = (0.18 + i * 0.045) + 's'; });

    var menuBtn = header.querySelector('[data-open-menu]');
    function setMenu(open) {
      mnav.classList.toggle('is-open', open);
      mnav.setAttribute('aria-hidden', open ? 'false' : 'true');
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      document.body.style.overflow = open ? 'hidden' : '';
      if (BBV.lenis) open ? BBV.lenis.stop() : BBV.lenis.start();
      if (open) mnav.querySelector('[data-close-menu]').focus(); else menuBtn.focus();
    }
    menuBtn.addEventListener('click', function () { setMenu(true); });
    mnav.querySelector('[data-close-menu]').addEventListener('click', function () { setMenu(false); });

    /* Hide on scroll down, reveal on scroll up */
    var lastY = window.scrollY, ticking = false;
    function onScroll() {
      var y = window.scrollY;
      header.classList.toggle('is-scrolled', y > 24);
      if (y > 400 && y > lastY + 4) header.classList.add('is-hidden');
      else if (y < lastY - 4 || y < 400) header.classList.remove('is-hidden');
      lastY = y; ticking = false;
    }
    window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
    onScroll();

    initSearch(header);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && mnav.classList.contains('is-open')) setMenu(false);
    });
  }

  function initSearch(header) {
    var box = document.createElement('div');
    box.className = 'search';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Tìm sản phẩm');
    box.innerHTML = '<div class="search__panel"><div class="search__row"><label class="sr-only" for="bbv-q">Tìm sản phẩm</label><input id="bbv-q" type="search" placeholder="Tìm cốt vợt, mặt vợt, bóng…" autocomplete="off"><button class="icon-btn" type="button" data-close-search aria-label="Đóng tìm kiếm">' + I.close + '</button></div><div class="search__results" aria-live="polite"></div></div>';
    document.body.appendChild(box);
    var input = box.querySelector('input'), results = box.querySelector('.search__results'), timer, opener;
    function open() {
      opener = document.activeElement;
      box.classList.add('is-open');
      if (BBV.lenis) BBV.lenis.stop();
      if (HAS_GSAP && !REDUCED) gsap.fromTo(box.querySelector('.search__panel'), { yPercent: -100 }, { yPercent: 0, duration: .6, ease: 'expo.out' });
      setTimeout(function () { input.focus(); }, 30);
    }
    function close() {
      box.classList.remove('is-open');
      if (BBV.lenis) BBV.lenis.start();
      if (opener && opener.focus) opener.focus();
    }
    document.addEventListener('click', function (e) { if (e.target.closest('[data-open-search]')) { e.preventDefault(); open(); } });
    box.querySelector('[data-close-search]').addEventListener('click', close);
    box.addEventListener('click', function (e) { if (e.target === box) close(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && box.classList.contains('is-open')) close();
      if (e.key === '/' && !/input|textarea/i.test(document.activeElement.tagName)) { e.preventDefault(); open(); }
    });
    input.addEventListener('input', function () {
      clearTimeout(timer);
      var q = input.value.trim();
      if (q.length < 2) { results.innerHTML = ''; return; }
      timer = setTimeout(function () {
        api('/api/products?limit=12&q=' + encodeURIComponent(q)).then(function (rows) {
          if (!rows.length) { results.innerHTML = '<p class="search__empty">Không có sản phẩm khớp “' + esc(q) + '”. Thử tên hãng (Butterfly, Tibhar…) hoặc nhắn Zalo để được tìm giúp.</p>'; return; }
          results.innerHTML = rows.map(function (p) {
            var im = firstImage(p)[0];
            return '<a class="search__hit" href="' + esc(productUrl(p)) + '">' + (im ? '<img src="' + esc(im) + '" alt="" loading="lazy">' : '<span style="width:56px"></span>') + '<span><b>' + esc(p.name) + '</b><span>' + esc(fmtPrice(p.price) || 'Liên hệ') + '</span></span></a>';
          }).join('');
          if (HAS_GSAP && !REDUCED) gsap.from(results.children, { y: 14, opacity: 0, duration: .45, stagger: .03, ease: 'power3.out' });
        }).catch(function () { results.innerHTML = '<p class="search__empty">Không tải được kết quả. Kiểm tra kết nối rồi thử lại.</p>'; });
      }, 220);
    });
  }

  function renderFooter() {
    var mount = document.getElementById('bbv-footer');
    if (!mount) return;
    var f = document.createElement('footer');
    f.className = 'bbv-footer on-dark';
    f.innerHTML =
      '<div class="wrap">' +
        '<div class="foot-cta"><h2 data-split>Chưa biết chọn gì? Nhắn cho chúng tôi.</h2>' +
        '<div class="foot-cta__act"><a class="btn btn--red" data-magnetic href="' + ZALO + '" target="_blank" rel="noopener">' + I.chat + 'Nhắn Zalo ' + PHONE_LABEL + '</a><a class="btn btn--ghost" data-magnetic href="tel:' + PHONE + '">' + I.phone + 'Gọi điện</a></div></div>' +
        '<div class="foot-grid">' +
          '<div><a class="brand" href="/" style="color:#fff;margin-bottom:1rem"><img src="/images/optimized/logo-bongbanviet-160.webp" alt="" width="42" height="42"><span><b>BÓNG BÀN VIỆT</b><small>Tư vấn chuẩn, hàng chính hãng</small></span></a><p>286 Nguyễn Xiển, Thanh Liệt, Hà Nội<br>Mở cửa 8:00 – 20:00, thứ 2 – chủ nhật</p>' +
          '<a class="bct" href="https://online.gov.vn/nen-tang/aa1ca302-39da-4df3-81b6-beb960a26930" target="_blank" rel="noopener nofollow" title="Đã thông báo với Bộ Công Thương"><img src="/images/brand/da-thong-bao-bct.webp" alt="Đã thông báo Bộ Công Thương" width="216" height="70" loading="lazy"></a></div>' +
          '<div><h3>Sản phẩm</h3>' + CATS.map(function (c) { return '<a href="' + catUrl(c.slug) + '">' + c.label + '</a>'; }).join('') + '<a href="/do-cu.html">Đồ đã qua sử dụng</a></div>' +
          '<div><h3>Hỗ trợ</h3><a href="/huong-dan-mua-hang.html">Hướng dẫn mua hàng</a><a href="/chinh-sach-doi-tra.html">Chính sách đổi trả</a><a href="/tin-tuc.html">Tin tức bóng bàn</a><a href="/kien-thuc.html">Kiến thức bóng bàn</a><a href="/lien-he.html">Liên hệ</a></div>' +
          '<div><h3>Theo dõi</h3><a href="https://facebook.com/profile.php?id=61597914847806" target="_blank" rel="noopener">Facebook</a><a href="https://instagram.com/bongbanviet" target="_blank" rel="noopener">Instagram</a><a href="https://tiktok.com/@bongbanviet" target="_blank" rel="noopener">TikTok</a><a href="' + ZALO + '" target="_blank" rel="noopener">Zalo</a></div>' +
        '</div>' +
        '<div class="foot-word" aria-hidden="true">BÓNG BÀN VIỆT</div>' +
        '<div class="foot-bottom"><span>© ' + new Date().getFullYear() + ' Bóng Bàn Việt · bongbanviet.com</span><span>Hotline ' + PHONE_LABEL + '</span></div>' +
      '</div>';
    mount.replaceWith(f);

    if (!document.querySelector('.fab-zalo')) {
      var fab = document.createElement('a');
      fab.className = 'fab-zalo';
      fab.href = ZALO; fab.target = '_blank'; fab.rel = 'noopener';
      fab.setAttribute('aria-label', 'Nhắn Zalo cho Bóng Bàn Việt');
      fab.textContent = 'Zalo';
      document.body.appendChild(fab);
    }
  }

  /* ---- Motion -------------------------------------------------------- */
  function initLenis() {
    if (REDUCED || typeof window.Lenis === 'undefined') return;
    var lenis = new Lenis({ duration: 1.15, easing: function (t) { return Math.min(1, 1.001 - Math.pow(2, -10 * t)); }, smoothWheel: true });
    BBV.lenis = lenis;
    if (HAS_GSAP && window.ScrollTrigger) {
      lenis.on('scroll', ScrollTrigger.update);
      gsap.ticker.add(function (time) { lenis.raf(time * 1000); });
      gsap.ticker.lagSmoothing(0);
    } else {
      (function raf(t) { lenis.raf(t); requestAnimationFrame(raf); })(0);
    }
    document.addEventListener('click', function (e) {
      var a = e.target.closest('a[href^="#"]');
      if (!a) return;
      var id = a.getAttribute('href');
      if (id.length < 2) return;
      var t = document.querySelector(id);
      if (t) { e.preventDefault(); lenis.scrollTo(t, { offset: -80 }); }
    });
  }

  function initProgress() {
    var bar = document.createElement('div');
    bar.className = 'progress';
    bar.setAttribute('aria-hidden', 'true');
    document.body.appendChild(bar);
    function upd() {
      var h = document.documentElement.scrollHeight - innerHeight;
      bar.style.transform = 'scaleX(' + (h > 0 ? Math.min(1, scrollY / h) : 0) + ')';
    }
    window.addEventListener('scroll', upd, { passive: true });
    upd();
  }

  /* Reveal: [data-reveal], meters inside cards, [data-stagger] children */
  var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (!en.isIntersecting) return;
      en.target.classList.add('is-in');
      io.unobserve(en.target);
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 }) : null;

  function observe(scope) {
    (scope || document).querySelectorAll('[data-reveal]:not(.is-in), .pcard:not(.is-in)').forEach(function (el) {
      if (io && !REDUCED) io.observe(el); else el.classList.add('is-in');
    });
    (scope || document).querySelectorAll('[data-stagger]').forEach(function (group) {
      Array.prototype.forEach.call(group.children, function (c, i) { c.style.setProperty('--d', (i % 12) * 0.06 + 's'); });
    });
  }

  /* Cards entering: batch stagger with GSAP */
  function animateCards(container) {
    if (!container) return;
    observe(container);
    if (!HAS_GSAP || REDUCED || !window.ScrollTrigger) return;
    var cards = container.querySelectorAll('.pcard:not([data-anim])');
    if (!cards.length) return;
    cards.forEach(function (c) { c.setAttribute('data-anim', '1'); });
    gsap.set(cards, { opacity: 0, y: 40 });
    ScrollTrigger.batch(cards, {
      start: 'top 92%',
      once: true,
      onEnter: function (batch) { gsap.to(batch, { opacity: 1, y: 0, duration: .9, ease: 'expo.out', stagger: .07, overwrite: true, clearProps: 'transform' }); },
    });
    ScrollTrigger.refresh();
  }

  /* SplitText headings: [data-split] lines slide up from a mask */
  function initSplits(scope) {
    if (!HAS_GSAP || REDUCED || !window.SplitText) return;
    (scope || document).querySelectorAll('[data-split]:not([data-split-done])').forEach(function (el) {
      /* Chưa hiển thị (section đang hidden) → để lần gọi sau tách, tránh đo sai dòng */
      if (!el.getClientRects().length) return;
      el.setAttribute('data-split-done', '1');
      var run = function () {
        var split = SplitText.create(el, { type: 'words', mask: 'words' });
        gsap.from(split.words, {
          yPercent: 115, duration: 1.05, ease: 'expo.out', stagger: .035,
          scrollTrigger: { trigger: el, start: 'top 86%', once: true },
        });
      };
      if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(run); else run();
    });
  }

  /* Parallax: [data-parallax="0.2"] */
  function initParallax() {
    if (!HAS_GSAP || REDUCED || !window.ScrollTrigger) return;
    document.querySelectorAll('[data-parallax]').forEach(function (el) {
      var amt = parseFloat(el.getAttribute('data-parallax')) || 0.15;
      gsap.fromTo(el, { yPercent: -amt * 50 }, {
        yPercent: amt * 50, ease: 'none',
        scrollTrigger: { trigger: el.closest('section') || el, start: 'top bottom', end: 'bottom top', scrub: true },
      });
    });
  }

  /* Count-up: [data-count="191"] */
  function initCounters() {
    document.querySelectorAll('[data-count]').forEach(function (el) {
      var target = parseFloat(el.getAttribute('data-count')) || 0;
      if (!HAS_GSAP || REDUCED) { el.textContent = target.toLocaleString('vi-VN'); return; }
      var o = { v: 0 };
      gsap.to(o, {
        v: target, duration: 1.8, ease: 'power3.out',
        scrollTrigger: { trigger: el, start: 'top 90%', once: true },
        onUpdate: function () { el.textContent = Math.round(o.v).toLocaleString('vi-VN'); },
      });
    });
  }

  /* Magnetic buttons (pointer: fine only) */
  function initMagnetic() {
    if (REDUCED || !HAS_GSAP || !matchMedia('(pointer: fine)').matches) return;
    document.addEventListener('pointermove', function (e) {
      var el = e.target.closest && e.target.closest('[data-magnetic]');
      if (!el) return;
      var r = el.getBoundingClientRect();
      gsap.to(el, { x: (e.clientX - r.left - r.width / 2) * .25, y: (e.clientY - r.top - r.height / 2) * .35, duration: .5, ease: 'power3.out' });
    });
    document.addEventListener('pointerout', function (e) {
      var el = e.target.closest && e.target.closest('[data-magnetic]');
      if (el && !el.contains(e.relatedTarget)) gsap.to(el, { x: 0, y: 0, duration: .8, ease: 'elastic.out(1, .4)' });
    });
  }

  /* Shared-element view transition: product image → product page */
  function initViewTransitions() {
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a.pcard, a[data-vt-link]');
      if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      document.querySelectorAll('[style*="view-transition-name"]').forEach(function (n) { n.style.viewTransitionName = ''; });
      var img = a.querySelector('[data-vt]');
      if (img) img.style.viewTransitionName = 'prod-img';
    }, true);
    /* Coming back (bfcache): clear names so the next click is clean */
    window.addEventListener('pageshow', function () {
      document.querySelectorAll('[data-vt]').forEach(function (n) { n.style.viewTransitionName = ''; });
    });
  }

  /* Velocity-reactive marquee: [data-marquee] > .marquee__track */
  function initMarquees() {
    document.querySelectorAll('[data-marquee]').forEach(function (m) {
      var track = m.querySelector('.marquee__track');
      if (!track) return;
      track.innerHTML += track.innerHTML; /* duplicate for seamless loop */
      if (!HAS_GSAP || REDUCED) return;
      var dir = m.getAttribute('data-marquee') === 'right' ? 1 : -1;
      var tween = gsap.to(track, { xPercent: dir * 50, ease: 'none', duration: parseFloat(m.getAttribute('data-speed')) || 30, repeat: -1 });
      if (dir > 0) gsap.set(track, { xPercent: -50 });
      if (window.ScrollTrigger) {
        ScrollTrigger.create({
          trigger: m, start: 'top bottom', end: 'bottom top',
          onUpdate: function (self) {
            var v = Math.min(4, 1 + Math.abs(self.getVelocity()) / 600);
            gsap.to(tween, { timeScale: v, duration: .2, overwrite: true });
            gsap.to(tween, { timeScale: 1, duration: 1.2, delay: .2, ease: 'power2.out' });
          },
        });
      }
    });
  }

  /* Court line draw: [data-line] (scaleX with scrub) */
  function initLines() {
    if (!HAS_GSAP || REDUCED || !window.ScrollTrigger) return;
    document.querySelectorAll('[data-line]').forEach(function (el) {
      gsap.fromTo(el, { scaleX: 0 }, { scaleX: 1, ease: 'none', transformOrigin: el.getAttribute('data-line') || 'left center', scrollTrigger: { trigger: el, start: 'top 95%', end: 'top 55%', scrub: .6 } });
    });
  }

  /* ---- Public API ---------------------------------------------------- */
  var BBV = window.BBV = {
    esc: esc, fmtPrice: fmtPrice, priceNum: priceNum, productUrl: productUrl, catUrl: catUrl,
    zaloLink: zaloLink, brandLabel: brandLabel, firstImage: firstImage, plainText: plainText,
    meters: meters, card: card, cardSkeletons: cardSkeletons, api: api, CATS: CATS,
    PHONE: PHONE, PHONE_LABEL: PHONE_LABEL, ZALO: ZALO, REDUCED: REDUCED, CHECKOUT: CHECKOUT,
    observe: observe, animateCards: animateCards, initSplits: initSplits, lenis: null,
    refresh: function () { if (window.ScrollTrigger) ScrollTrigger.refresh(); },
  };

  function boot() {
    if (HAS_GSAP) {
      var plugins = [window.ScrollTrigger, window.SplitText, window.Flip].filter(Boolean);
      gsap.registerPlugin.apply(gsap, plugins);
    }
    renderHeader();
    renderFooter();
    initLenis();
    initProgress();
    initViewTransitions();
    observe();
    initSplits();
    initParallax();
    initCounters();
    initMagnetic();
    initMarquees();
    initLines();
    window.addEventListener('load', function () { BBV.refresh(); });
    initChat();
    document.dispatchEvent(new CustomEvent('bbv:ready'));
  }

  /* Khung chat tư vấn: tải sau, chỉ hiện khi admin bật chatbot */
  function initChat() {
    var run = function () { var s = document.createElement('script'); s.src = '/js/chat.js?v=2026c'; s.async = true; document.body.appendChild(s); };
    if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 3000 }); else setTimeout(run, 1200);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
