/* Trang chủ — dữ liệu + chuyển động */
(function () {
  'use strict';
  var B = window.BBV, esc = B.esc;
  var R = B.REDUCED || typeof gsap === 'undefined';
  var root = document.documentElement;

  /* ---------- Preloader → hero rally ---------- */
  function heroIntro() {
    var title = document.querySelector('.hero__title');
    var ins = document.querySelectorAll('[data-hero-in]');
    if (R) { root.classList.add('loaded'); return; }

    var path = document.getElementById('rallyPath');
    var ball = document.getElementById('rallyBall');
    var shadow = document.getElementById('rallyShadow');
    var len = path.getTotalLength();
    var probe = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    probe.setAttribute('d', 'M -60 330 Q 420 -40 860 610');
    var bounceAt = probe.getTotalLength() / len;
    path.style.strokeDasharray = '2 12';
    gsap.set(path, { opacity: 0 });

    var split = window.SplitText ? SplitText.create(title.querySelectorAll('.l1, .l2'), { type: 'words,chars', mask: 'words' }) : null;
    if (split) gsap.set(split.chars, { yPercent: 110 });
    gsap.set(ins, { opacity: 0, y: 24 });

    var o = { p: 0 };
    function place() {
      var pt = path.getPointAtLength(o.p * len);
      ball.setAttribute('cx', pt.x); ball.setAttribute('cy', pt.y);
      var near = 1 - Math.min(1, Math.abs(o.p - bounceAt) / 0.25);
      shadow.setAttribute('rx', (4 + near * 18).toFixed(1));
      shadow.setAttribute('ry', (1 + near * 4).toFixed(1));
      shadow.setAttribute('opacity', near.toFixed(2));
    }
    var tl = gsap.timeline({ delay: 0.1 });
    tl.to(path, { opacity: 1, duration: .4 })
      .to(o, { p: bounceAt, duration: .85, ease: 'power1.in', onUpdate: place }, '<')
      .to(ball, { attr: { r: 10 }, duration: .06, yoyo: true, repeat: 1 })
      .add('land')
      .to(o, { p: 1, duration: .9, ease: 'power1.out', onUpdate: place }, 'land')
      .to(path, { opacity: .35, duration: 1.2 }, 'land+=.4');
    if (split) tl.to(split.chars, { yPercent: 0, duration: 1.1, ease: 'expo.out', stagger: .022 }, 'land-=.15');
    tl.to(ins, { opacity: 1, y: 0, duration: .9, ease: 'expo.out', stagger: .08, clearProps: 'transform' }, 'land+=.25');

    /* Hero scroll-out */
    gsap.to('.hero__content', { yPercent: -22, opacity: .15, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
    gsap.to('.hero__img img', { scale: 1.18, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
    gsap.to('.hero__rally', { yPercent: 18, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
  }

  function runLoader() {
    var loader = document.querySelector('.loader');
    if (root.classList.contains('loaded') || R || !loader) { root.classList.add('loaded'); heroIntro(); return; }
    var count = loader.querySelector('.loader__count');
    var o = { v: 0 };
    var ready = Promise.all([
      document.fonts ? document.fonts.ready : Promise.resolve(),
      new Promise(function (res) { var img = document.querySelector('.hero__img img'); if (img.complete) res(); else { img.onload = img.onerror = res; } setTimeout(res, 2500); }),
    ]);
    gsap.to(o, { v: 86, duration: 1.1, ease: 'power2.out', onUpdate: function () { count.textContent = Math.round(o.v); } });
    ready.then(function () {
      gsap.timeline({ delay: .6, onComplete: function () { root.classList.add('loaded'); try { sessionStorage.setItem('bbv_loaded', '1'); } catch (e) {} } })
        .to(o, { v: 100, duration: .35, ease: 'power1.out', onUpdate: function () { count.textContent = Math.round(o.v); } })
        .to(loader.querySelector('.loader__inner'), { opacity: 0, y: -16, duration: .35 })
        .to(loader.querySelector('.loader__line'), { scaleX: 0, duration: .5, ease: 'power3.inOut' }, '<.1')
        .to(loader.querySelector('.loader__half--t'), { yPercent: -100, duration: .9, ease: 'expo.inOut' }, '<.15')
        .to(loader.querySelector('.loader__half--b'), { yPercent: 100, duration: .9, ease: 'expo.inOut' }, '<')
        .add(heroIntro, '-=.55');
    });
  }

  /* ---------- Scoreboard numbers ---------- */
  function countTo(el, n) {
    if (R) { el.textContent = n.toLocaleString('vi-VN'); return; }
    var o = { v: 0 };
    gsap.to(o, { v: n, duration: 2, delay: root.classList.contains('loaded') ? 1.4 : 3, ease: 'power3.out', onUpdate: function () { el.textContent = Math.round(o.v).toLocaleString('vi-VN'); } });
  }

  /* ---------- Categories (horizontal pinned) ---------- */
  var CAT_IMG = { 'cot-vot': 'banner-cot-vot-card', 'mat-vot': 'banner-mat-vot-card', bong: 'banner-bong-card', ban: 'banner-ban-card', 'do-thi-dau': 'banner-do-thi-dau-card', 'combo-vot': 'banner-combo-vot-card' };
  var CAT_DESC = {
    'cot-vot': 'Gỗ thuần, carbon, ALC, ZLC. Cầm thử cảm giác trước khi chọn.',
    'mat-vot': 'Mặt bám xoáy, mặt nhanh, mặt gai. Tư vấn độ cứng hợp tay.',
    bong: 'Bóng 3 sao thi đấu và bóng tập theo chuẩn ITTF.',
    ban: 'Bàn trong nhà, ngoài trời, bàn gấp cho gia đình và câu lạc bộ.',
    'do-thi-dau': 'Giày, áo, quần, bao vợt và phụ kiện thi đấu.',
    'combo-vot': 'Cốt và mặt vợt phối sẵn theo trình độ, khỏi lo chọn sai.',
  };
  function buildCats(stats, cats) {
    var track = document.getElementById('catsTrack');
    var by = (stats && stats.by_cat) || {};
    var order = ['cot-vot', 'mat-vot', 'combo-vot', 'bong', 'ban', 'do-thi-dau'];
    var labels = {}; (cats || []).forEach(function (c) { labels[c.slug] = c.label; });
    var html = order.map(function (slug) {
      var n = slug === 'combo-vot' ? (stats && stats.combos) : by[slug];
      var label = labels[slug] || (B.CATS.find(function (c) { return c.slug === slug; }) || {}).label || slug;
      return '<a class="cat-panel" href="' + B.catUrl(slug) + '">' +
        '<div class="cat-panel__img"><img src="/images/optimized/' + CAT_IMG[slug] + '.webp" alt="" loading="lazy"></div>' +
        (n ? '<span class="cat-panel__count">' + n + (slug === 'combo-vot' ? ' combo' : ' sản phẩm') + '</span>' : '') +
        '<h3>' + esc(label) + '</h3><p>' + esc(CAT_DESC[slug] || '') + '</p>' +
        '<span class="cat-panel__go"><i aria-hidden="true">↗</i>Xem ' + esc(label.toLowerCase()) + '</span></a>';
    }).join('') +
      '<a class="cat-panel" href="/kien-thuc.html"><div class="cat-panel__img"><img src="/images/optimized/chia-se-kien-thuc-card.webp" alt="" loading="lazy"></div>' +
      (stats && stats.articles ? '<span class="cat-panel__count">' + stats.articles + ' bài viết</span>' : '') +
      '<h3>Kiến thức</h3><p>Chọn vợt, kỹ thuật và kinh nghiệm thi đấu, viết bằng tiếng Việt dễ hiểu.</p><span class="cat-panel__go"><i aria-hidden="true">↗</i>Đọc bài viết</span></a>';
    track.innerHTML = html;
    if (R) return;

    var mm = gsap.matchMedia();
    mm.add('(min-width: 900px)', function () {
      var section = document.querySelector('.cats');
      var dist = function () { return Math.max(0, track.scrollWidth - window.innerWidth); };
      var tween = gsap.to(track, {
        x: function () { return -dist(); }, ease: 'none',
        scrollTrigger: {
          trigger: section, pin: section.querySelector('.cats__pin'), start: 'top top',
          end: function () { return '+=' + dist(); }, scrub: .8, invalidateOnRefresh: true,
          onUpdate: function (self) { gsap.set('#catsBar', { scaleX: self.progress }); },
        },
      });
      track.querySelectorAll('.cat-panel').forEach(function (panel) {
        gsap.fromTo(panel.querySelector('img'), { xPercent: -8 }, { xPercent: 0, ease: 'none', scrollTrigger: { trigger: panel, containerAnimation: tween, start: 'left right', end: 'right left', scrub: true } });
        gsap.from(panel, { clipPath: 'inset(12% 0 12% 0 round 18px)', ease: 'none', scrollTrigger: { trigger: panel, containerAnimation: tween, start: 'left 105%', end: 'left 60%', scrub: true } });
      });
    });
    B.refresh();
  }

  /* ---------- Featured + Flip filter ---------- */
  function buildFeatured(rows) {
    var grid = document.getElementById('featGrid'), tabsEl = document.getElementById('featTabs'), more = document.getElementById('featMore');
    var catOrder = ['cot-vot', 'mat-vot', 'bong', 'ban', 'do-thi-dau'];
    rows = rows.filter(function (p) { return B.firstImage(p).length; });
    rows.sort(function (a, b) { return catOrder.indexOf(a.category_slug) - catOrder.indexOf(b.category_slug); });
    /* "Tất cả": xen kẽ các nhóm cho đa dạng */
    var buckets = {}; rows.forEach(function (p) { (buckets[p.category_slug] = buckets[p.category_slug] || []).push(p); });
    var mixed = [], i = 0, added = true;
    while (added) { added = false; catOrder.forEach(function (c) { if (buckets[c] && buckets[c][i]) { mixed.push(buckets[c][i]); added = true; } }); i++; }
    grid.innerHTML = mixed.map(function (p) { return B.card(p); }).join('');
    var cards = Array.prototype.slice.call(grid.children);
    var LIMIT = 10;

    var present = catOrder.filter(function (c) { return buckets[c]; });
    var tabs = [{ slug: 'all', label: 'Tất cả' }].concat(present.map(function (c) { return { slug: c, label: (B.CATS.find(function (x) { return x.slug === c; }) || {}).label, n: buckets[c].length }; }));
    tabsEl.innerHTML = '<span class="tab-ind" aria-hidden="true"></span>' + tabs.map(function (t, k) {
      return '<button class="tab" role="tab" type="button" data-f="' + t.slug + '" aria-selected="' + (k === 0) + '">' + esc(t.label) + (t.n ? '<span>' + t.n + '</span>' : '') + '</button>';
    }).join('');
    var ind = tabsEl.querySelector('.tab-ind');

    function moveInd(btn, instant) {
      var r = btn.getBoundingClientRect(), pr = tabsEl.getBoundingClientRect();
      var props = { x: r.left - pr.left, y: r.top - pr.top, width: r.width, height: r.height };
      if (R || instant || typeof gsap === 'undefined') { ind.style.cssText = 'left:0;top:0;width:' + r.width + 'px;height:' + r.height + 'px;transform:translate(' + props.x + 'px,' + props.y + 'px)'; return; }
      gsap.set(ind, { left: 0, top: 0 });
      gsap.to(ind, Object.assign(props, { duration: .55, ease: 'expo.out' }));
    }
    function apply(f) {
      var shown = 0;
      cards.forEach(function (c) {
        var ok = f === 'all' ? shown < LIMIT : c.getAttribute('data-cat') === f;
        if (ok) shown++;
        c.hidden = !ok;
      });
      var cat = f === 'all' ? 'cot-vot' : f;
      var label = (B.CATS.find(function (x) { return x.slug === cat; }) || {}).label || '';
      more.href = B.catUrl(cat);
      more.textContent = 'Xem tất cả ' + label.toLowerCase();
    }
    apply('all');
    requestAnimationFrame(function () { moveInd(tabsEl.querySelector('[aria-selected="true"]'), true); });
    window.addEventListener('resize', function () { moveInd(tabsEl.querySelector('[aria-selected="true"]'), true); });

    tabsEl.addEventListener('click', function (e) {
      var btn = e.target.closest('.tab');
      if (!btn || btn.getAttribute('aria-selected') === 'true') return;
      tabsEl.querySelectorAll('.tab').forEach(function (t) { t.setAttribute('aria-selected', t === btn ? 'true' : 'false'); });
      moveInd(btn);
      if (R || !window.Flip) { apply(btn.dataset.f); cards.forEach(function (c) { c.classList.add('is-in'); }); return; }
      var state = Flip.getState(cards);
      apply(btn.dataset.f);
      cards.forEach(function (c) { if (!c.hidden) c.classList.add('is-in'); });
      Flip.from(state, {
        duration: .75, ease: 'power3.inOut', absolute: true, stagger: .012, scale: true,
        onEnter: function (els) { return gsap.fromTo(els, { opacity: 0, scale: .85, y: 30 }, { opacity: 1, scale: 1, y: 0, duration: .6, delay: .15, stagger: .03, ease: 'expo.out' }); },
        onLeave: function (els) { return gsap.to(els, { opacity: 0, scale: .85, duration: .35, ease: 'power2.in' }); },
        onComplete: B.refresh,
      });
    });

    /* First reveal */
    var visible = cards.filter(function (c) { return !c.hidden; });
    if (R || !window.ScrollTrigger) { visible.forEach(function (c) { c.classList.add('is-in'); }); return; }
    gsap.set(visible, { opacity: 0, y: 50 });
    ScrollTrigger.create({
      trigger: grid, start: 'top 85%', once: true,
      onEnter: function () {
        gsap.to(visible, { opacity: 1, y: 0, duration: 1, ease: 'expo.out', stagger: .06, clearProps: 'opacity,transform' });
        visible.forEach(function (c, k) { setTimeout(function () { c.classList.add('is-in'); }, 200 + k * 60); });
      },
    });
    B.refresh();
  }

  /* ---------- Combos (sticky stack) ---------- */
  var LEVEL = { beginner: 'Người mới', intermediate: 'Trung cấp', advanced: 'Nâng cao', pro: 'Câu lạc bộ, HLV' };
  var COMBO_FALLBACK = ['banner-combo-vot-card', 'banner-cot-vot-card', 'banner-mat-vot-card', 'banner-homepage-900'];
  function buildCombos(rows) {
    var stack = document.getElementById('comboStack');
    var seen = {};
    stack.innerHTML = rows.slice(0, 4).map(function (c, k) {
      var img = (c.images || [])[0];
      if (!img || seen[img]) img = '/images/optimized/' + COMBO_FALLBACK[k % COMBO_FALLBACK.length] + '.webp';
      seen[img] = 1;
      var price = B.fmtPrice(c.price) || 'Liên hệ báo giá';
      return '<article class="combo">' +
        '<div class="combo__media"><img src="' + esc(img) + '" alt="" loading="lazy"></div>' +
        '<div class="combo__body">' +
          '<div class="combo__level"><span class="combo__step">' + (k + 1) + '</span>' + esc(LEVEL[c.level] || c.level || '') + (c.badge ? ' · ' + esc(c.badge) : '') + '</div>' +
          '<h3>' + esc(c.name) + '</h3>' +
          '<p class="combo__desc">' + esc(B.plainText(c.description, 220)) + '</p>' +
          '<ul class="combo__parts">' +
            (c.blade ? '<li><span>Cốt vợt</span>' + esc(c.blade) + '</li>' : '') +
            (c.rubber_fh ? '<li><span>Mặt thuận tay</span>' + esc(c.rubber_fh) + '</li>' : '') +
            (c.rubber_bh ? '<li><span>Mặt trái tay</span>' + esc(c.rubber_bh) + '</li>' : '') +
          '</ul>' +
          '<div class="combo__foot"><span class="combo__price">' + esc(price) + '</span>' +
          '<a class="btn ' + (k < 2 ? 'btn--red' : 'btn--white') + '" href="' + esc(B.zaloLink('Tôi muốn hỏi về ' + c.name)) + '" target="_blank" rel="noopener">Hỏi combo này qua Zalo</a></div>' +
        '</div></article>';
    }).join('');
    if (R) return;
    var mm = gsap.matchMedia();
    mm.add('(min-width: 821px)', function () {
      var items = stack.querySelectorAll('.combo');
      items.forEach(function (card, k) {
        if (k === items.length - 1) return;
        gsap.to(card, {
          scale: .9 + k * 0.02, filter: 'brightness(.82)', ease: 'none',
          scrollTrigger: { trigger: items[k + 1], start: 'top bottom', end: 'top ' + (72 + 16) + 'px', scrub: true },
        });
      });
    });
    stack.querySelectorAll('.combo').forEach(function (card) {
      gsap.from(card.querySelector('.combo__media img'), { scale: 1.25, ease: 'none', scrollTrigger: { trigger: card, start: 'top bottom', end: 'top top', scrub: true } });
    });
    B.initSplits(stack);
    B.refresh();
  }

  /* ---------- Promise table: lines draw like court markings ---------- */
  function promiseLines() {
    var t = document.getElementById('promiseTable');
    if (!t || R) return;
    var tl = gsap.timeline({ scrollTrigger: { trigger: t, start: 'top 80%', end: 'center 55%', scrub: .8 } });
    tl.from(t.querySelectorAll('.pl--t, .pl--b'), { scaleX: 0, transformOrigin: 'left center', ease: 'none' })
      .from(t.querySelectorAll('.pl--l, .pl--r'), { scaleY: 0, transformOrigin: 'center top', ease: 'none' }, '<.15')
      .from(t.querySelector('.pl--mid'), { scaleX: 0, transformOrigin: 'center', ease: 'none' }, '<.2')
      .from(t.querySelector('.pl--net'), { scaleY: 0, transformOrigin: 'center', ease: 'none' }, '<.1')
      .from(t.querySelectorAll('.promise__q'), { opacity: 0, y: 20, stagger: .12, ease: 'none' }, '<.1');
  }

  /* ---------- Knowledge accordion ---------- */
  function buildKt(rows) {
    var list = document.getElementById('ktList');
    list.innerHTML = rows.slice(0, 6).map(function (a, k) {
      var id = 'qa-' + k;
      var title = String(a.title || '').toLowerCase().replace(/(^|[.!?]\s+)(\p{L})/gu, function (m, p, c) { return p + c.toUpperCase(); });
      return '<div class="qa__item" data-reveal style="--d:' + (k * .06) + 's"><button class="qa__btn" type="button" aria-expanded="false" aria-controls="' + id + '"><span class="qa__title">' + esc(title) + '</span><span class="qa__ico" aria-hidden="true"></span></button>' +
        '<div class="qa__panel" id="' + id + '" role="region"><div class="qa__content">' + (a.excerpt ? '<p><strong>' + esc(a.excerpt) + '</strong></p>' : '') + '<p>' + esc(B.plainText(a.content, 420)) + '</p><a class="qa__more" href="/kien-thuc.html#' + esc(a.slug) + '">Đọc trọn bài</a></div></div></div>';
    }).join('');
    B.observe(list);
    list.addEventListener('click', function (e) {
      var btn = e.target.closest('.qa__btn');
      if (!btn) return;
      var item = btn.parentNode, open = !item.classList.contains('is-open');
      list.querySelectorAll('.qa__item.is-open').forEach(function (o) { if (o !== item) toggle(o, false); });
      toggle(item, open);
    });
    function toggle(item, open) {
      var panel = item.querySelector('.qa__panel');
      item.classList.toggle('is-open', open);
      item.querySelector('.qa__btn').setAttribute('aria-expanded', open);
      if (R) { panel.style.height = open ? 'auto' : '0'; return; }
      gsap.to(panel, { height: open ? 'auto' : 0, duration: open ? .7 : .45, ease: open ? 'expo.out' : 'power3.inOut', onComplete: B.refresh });
      if (open) gsap.from(panel.querySelector('.qa__content').children, { y: 14, opacity: 0, duration: .6, stagger: .06, ease: 'power3.out' });
    }
  }

  /* ---------- Boot ---------- */
  runLoader();
  promiseLines();
  Promise.all([
    B.api('/api/stats').catch(function () { return null; }),
    B.api('/api/categories').catch(function () { return []; }),
    B.api('/api/brands').catch(function () { return []; }),
  ]).then(function (r) {
    var stats = r[0] || {}, brands = r[2] || [];
    var nums = { products: stats.products_in_stock || stats.products, brands: brands.filter(function (b) { return b.slug !== 'khac'; }).length, combos: stats.combos, articles: stats.articles };
    document.querySelectorAll('[data-num]').forEach(function (el) { var n = nums[el.dataset.num]; if (n) countTo(el, n); else el.textContent = '—'; });
    buildCats(stats, r[1]);
  });
  B.api('/api/products?featured=1&limit=60').then(buildFeatured).catch(function () {
    document.getElementById('featGrid').innerHTML = '<p>Không tải được sản phẩm. Tải lại trang hoặc nhắn Zalo để được báo giá.</p>';
  });
  B.api('/api/combos').then(buildCombos).catch(function () {});
  B.api('/api/articles?limit=6').then(buildKt).catch(function () {});
})();
