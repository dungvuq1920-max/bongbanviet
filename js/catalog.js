/* Trang danh mục: một template cho mọi danh mục */
(function () {
  'use strict';
  var B = window.BBV, esc = B.esc;
  var R = B.REDUCED || typeof gsap === 'undefined';

  var META = {
    'cot-vot': { label: 'Cốt vợt', desc: 'Gỗ thuần, carbon, ALC, ZLC từ Butterfly, Tibhar, Unrex, Yinhe. Cốt quyết định cảm giác bóng, chọn đúng là đánh sướng tay.', group: 'brand' },
    'mat-vot': { label: 'Mặt vợt', desc: 'Mặt bám xoáy, mặt nhanh, mặt gai. Chúng tôi tư vấn độ cứng và độ dày mút theo lối đánh của bạn.', group: 'brand' },
    bong: { label: 'Bóng', desc: 'Bóng 3 sao thi đấu và bóng tập đạt chuẩn ITTF, bán lẻ và theo hộp.', group: 'brand' },
    ban: { label: 'Bàn bóng bàn', desc: 'Bàn trong nhà, ngoài trời và bàn gấp gọn cho gia đình, cơ quan, câu lạc bộ.', group: 'brand' },
    'do-thi-dau': { label: 'Đồ thi đấu', desc: 'Giày bám sàn, áo quần thoáng khí, bao vợt và phụ kiện cho buổi tập lẫn giải đấu.', group: 'sub' },
    'combo-vot': { label: 'Combo vợt', desc: 'Cốt và hai mặt vợt đã phối sẵn theo trình độ. Một lựa chọn, không lo lệch bộ.', group: 'level' },
    'do-cu': { label: 'Đồ đã qua sử dụng', desc: 'Cốt và mặt vợt đã qua sử dụng, mô tả đúng tình trạng thật, giá mềm hơn hàng mới.', group: 'brand' },
  };
  var SUB = { giay: 'Giày', 'trang-phuc-phu-kien': 'Trang phục, phụ kiện' };
  var LEVEL = { beginner: 'Người mới', intermediate: 'Trung cấp', advanced: 'Nâng cao', pro: 'Câu lạc bộ, HLV' };

  var parts = location.pathname.replace(/\.html$/, '').split('/').filter(Boolean);
  var cat = META[parts[0]] ? parts[0] : 'cot-vot';
  var initialChip = parts[1] ? decodeURIComponent(parts[1]) : 'all';
  var meta = META[cat];

  var grid = document.getElementById('grid'), chipsEl = document.getElementById('chips');
  var fq = document.getElementById('fq'), fprice = document.getElementById('fprice'), fsort = document.getElementById('fsort');
  var emptyEl = document.getElementById('empty'), countEl = document.getElementById('catCount');
  var fstock = document.getElementById('fstock');
  /* Bộ lọc nằm trên link để gửi cho khách: /cot-vot/butterfly.html (1 hãng) hoặc ?nhom=a,b&gia=…&con=1&q=…&sort=… */
  var qs = new URLSearchParams(location.search);
  var state = {
    chips: initialChip !== 'all' ? [initialChip] : (qs.get('nhom') || '').split(',').filter(Boolean),
    q: qs.get('q') || '', price: qs.get('gia') || 'all', sort: qs.get('sort') || 'default', stock: qs.get('con') === '1'
  };
  var RATED = cat === 'cot-vot' || cat === 'mat-vot';
  document.querySelectorAll('#fsort option[data-rated]').forEach(function (o) { o.hidden = !RATED; });
  if (!RATED && (state.sort === 'speed' || state.sort === 'control')) state.sort = 'default';
  fq.value = state.q; fstock.checked = state.stock; fsort.value = state.sort;
  if (!fprice.querySelector('option[value="' + state.price + '"]')) state.price = 'all';
  fprice.value = state.price;
  var items = []; /* { el, data, order } */

  /* ---- Hero ---- */
  document.getElementById('crumbCat').textContent = meta.label;
  document.getElementById('catDesc').textContent = meta.desc;
  var SSR_TITLE = document.title;
  var bannerKey = 'banner_' + cat.replace(/-/g, '_');
  var bg = document.getElementById('catBg');
  bg.style.backgroundImage = 'url(/images/banners/banner-' + cat + '.jpg)';
  B.api('/api/settings').then(function (s) { if (s && s[bannerKey]) bg.style.backgroundImage = 'url(' + JSON.stringify(s[bannerKey]) + ')'; }).catch(function () {});
  if (cat === 'do-cu') bg.style.backgroundImage = 'url(/images/optimized/banner-cot-vot-card.webp)';

  function setTitle(first) {
    var t = meta.label;
    if (state.chips.length === 1) {
      var one = state.chips[0];
      if (meta.group === 'brand') t += ' ' + (B.brandLabel(one) || 'hãng khác');
      else if (meta.group === 'sub') t = SUB[one] || t;
      else if (meta.group === 'level') t += ' ' + (LEVEL[one] || '').toLowerCase();
    } else if (state.chips.length > 1 && meta.group === 'brand') {
      t += ' ' + state.chips.map(function (b) { return B.brandLabel(b) || 'Khác'; }).join(', ');
    }
    var h1 = document.getElementById('catTitle');
    if (h1.getAttribute('data-split-done')) { h1.removeAttribute('data-split-done'); }
    h1.textContent = t;
    /* Lần đầu giữ tiêu đề máy chủ đã đặt; đổi bộ lọc thì đổi theo */
    document.title = first ? SSR_TITLE : t + ' | BÓNG BÀN VIỆT';
  }

  /* ---- Cards ---- */
  function comboCard(c, k) {
    var img = (c.images || [])[0] || '/images/optimized/banner-combo-vot-card.webp';
    return '<article class="ccard" data-chip="' + esc(c.level || '') + '">' +
      '<div class="ccard__img"><img src="' + esc(img) + '" alt="" loading="lazy"></div>' +
      '<div class="ccard__body"><span class="ccard__lvl">Bậc ' + (k + 1) + ': ' + esc(LEVEL[c.level] || c.level || '') + '</span><h3>' + esc(c.name) + '</h3>' +
      '<p style="color:var(--mute);font-size:.92rem;margin:0">' + esc(B.plainText(c.description, 150)) + '</p>' +
      '<ul>' + (c.blade ? '<li><span>Cốt: </span>' + esc(c.blade) + '</li>' : '') + (c.rubber_fh ? '<li><span>Thuận tay: </span>' + esc(c.rubber_fh) + '</li>' : '') + (c.rubber_bh ? '<li><span>Trái tay: </span>' + esc(c.rubber_bh) + '</li>' : '') + '</ul>' +
      '<div class="ccard__foot"><span class="ccard__price">' + esc(B.fmtPrice(c.price) || 'Liên hệ') + '</span><a class="btn btn--red" href="' + esc(B.zaloLink('Tôi muốn hỏi về ' + c.name)) + '" target="_blank" rel="noopener">Hỏi qua Zalo</a></div>' +
      '</div></article>';
  }

  function chipValue(p) {
    if (meta.group === 'sub') return p.gear_subcategory || '';
    if (meta.group === 'level') return p.level || '';
    return p.brand_slug || 'khac';
  }

  function buildChips(rows) {
    var counts = {}, order = [];
    rows.forEach(function (p) { var v = chipValue(p); if (!v) return; if (!counts[v]) { counts[v] = 0; order.push(v); } counts[v]++; });
    state.chips = state.chips.filter(function (v) { return counts[v]; });
    if (order.length < 2) { chipsEl.innerHTML = ''; return; }
    var brandRank = ['butterfly', 'tibhar', 'unrex', 'yinhe', 'dhs', 'dawei', 'palio', 'avx', 'khac'];
    if (meta.group === 'brand') order.sort(function (a, b) { return (brandRank.indexOf(a) + 99) % 108 - (brandRank.indexOf(b) + 99) % 108 || counts[b] - counts[a]; });
    function label(v) { return meta.group === 'sub' ? (SUB[v] || v) : meta.group === 'level' ? (LEVEL[v] || v) : (B.brandLabel(v) || 'Hãng khác'); }
    chipsEl.innerHTML = '<button class="chip" type="button" data-chip="all" aria-pressed="' + !state.chips.length + '">Tất cả<span>' + rows.length + '</span></button>' +
      order.map(function (v) { return '<button class="chip" type="button" data-chip="' + esc(v) + '" aria-pressed="' + (state.chips.indexOf(v) > -1) + '">' + esc(label(v)) + '<span>' + counts[v] + '</span></button>'; }).join('');
  }

  /* ---- Filter + sort with Flip ---- */
  function priceRange() { if (state.price === 'all') return null; var a = state.price.split('-'); return [Number(a[0]), Number(a[1])]; }
  /* Giá để lọc/sắp xếp: giá chính, hoặc giá thấp nhất trong các phiên bản */
  function priceOf(p) {
    var n = B.priceNum(p.price);
    if (n) return n;
    var vs = (p.variants || []).map(function (v) { return B.priceNum(v && v.price); }).filter(Boolean);
    return vs.length ? Math.min.apply(null, vs) : 0;
  }
  function score(p, label) {
    var specs = p.specs && Object.keys(p.specs).length ? p.specs : (p.variants && p.variants[0] && p.variants[0].specs);
    var m = B.meters(specs, p.brand_slug, p.category_slug).find(function (x) { return x.label === label; });
    return m ? m.pct : -1;
  }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd'); }

  function apply(animate) {
    var pr = priceRange(), q = norm(state.q), shown = 0;
    var flipState = animate && !R && window.Flip ? Flip.getState(items.map(function (i) { return i.el; })) : null;
    var sorted = items.slice();
    if (state.sort !== 'default') {
      sorted.sort(function (a, b) {
        if (state.sort === 'speed') return score(b.data, 'Tốc độ') - score(a.data, 'Tốc độ');
        if (state.sort === 'control') return score(b.data, 'Kiểm soát') - score(a.data, 'Kiểm soát');
        var pa = priceOf(a.data) || (state.sort === 'price-asc' ? 1e12 : 0), pb = priceOf(b.data) || (state.sort === 'price-asc' ? 1e12 : 0);
        if (state.sort === 'price-asc') return pa - pb;
        if (state.sort === 'price-desc') return pb - pa;
        if (state.sort === 'name-asc') return String(a.data.name).localeCompare(String(b.data.name), 'vi');
        if (state.sort === 'newest') return String(b.data.created_at || '').localeCompare(String(a.data.created_at || ''));
        return 0;
      });
    } else sorted.sort(function (a, b) { return a.order - b.order; });
    sorted.forEach(function (it) {
      var p = it.data, ok = true;
      if (state.chips.length && state.chips.indexOf(chipValue(p)) < 0) ok = false;
      if (ok && state.stock && cat !== 'combo-vot' && !p.in_stock) ok = false;
      if (ok && pr) { var n = priceOf(p); ok = n >= pr[0] && n < pr[1]; }
      if (ok && q) ok = norm(p.name + ' ' + (p.brand_slug || '') + ' ' + (p.blade || '')).indexOf(q) > -1;
      it.el.hidden = !ok;
      if (ok) { shown++; it.el.classList.add('is-in'); }
      grid.appendChild(it.el);
    });
    emptyEl.hidden = shown > 0;
    if (!shown) document.getElementById('emptyZalo').href = B.zaloLink('Tôi đang tìm ' + document.getElementById('catTitle').textContent.toLowerCase() + (state.q ? ': ' + state.q : ''));
    countEl.textContent = shown + (cat === 'combo-vot' ? ' combo' : ' sản phẩm') + (shown !== items.length ? ' khớp bộ lọc' : ' đang bán');
    if (flipState) {
      Flip.from(flipState, {
        duration: .7, ease: 'power3.inOut', absolute: true, stagger: .01, scale: true, nested: true,
        onEnter: function (els) { return gsap.fromTo(els, { opacity: 0, scale: .88, y: 24 }, { opacity: 1, scale: 1, y: 0, duration: .55, delay: .12, stagger: .02, ease: 'expo.out' }); },
        onLeave: function (els) { return gsap.to(els, { opacity: 0, scale: .88, duration: .3, ease: 'power2.in' }); },
        onComplete: B.refresh,
      });
    } else B.refresh();
  }

  function syncUrl() {
    var single = meta.group === 'brand' && state.chips.length === 1 && cat !== 'do-cu';
    var path = single ? '/' + cat + '/' + encodeURIComponent(state.chips[0]) + '.html' : '/' + cat + '.html';
    var u = new URLSearchParams();
    if (state.chips.length && !single) u.set('nhom', state.chips.join(','));
    if (state.price !== 'all') u.set('gia', state.price);
    if (state.stock) u.set('con', '1');
    if (state.q) u.set('q', state.q);
    if (state.sort !== 'default') u.set('sort', state.sort);
    var url = path + (u.toString() ? '?' + u : '');
    if (url !== location.pathname + location.search) history.replaceState(null, '', url);
  }

  chipsEl.addEventListener('click', function (e) {
    var b = e.target.closest('.chip');
    if (!b) return;
    var v = b.dataset.chip;
    /* Bấm nhiều hãng để xem cùng lúc; "Tất cả" bỏ chọn */
    if (v === 'all') state.chips = [];
    else if (state.chips.indexOf(v) > -1) state.chips = state.chips.filter(function (x) { return x !== v; });
    else state.chips = state.chips.concat(v);
    chipsEl.querySelectorAll('.chip').forEach(function (c) {
      c.setAttribute('aria-pressed', String(c.dataset.chip === 'all' ? !state.chips.length : state.chips.indexOf(c.dataset.chip) > -1));
    });
    setTitle(); syncUrl(); apply(true);
    if (!R) gsap.fromTo('#catTitle', { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: .6, ease: 'expo.out' });
  });
  var qTimer;
  fq.addEventListener('input', function () { clearTimeout(qTimer); qTimer = setTimeout(function () { state.q = fq.value.trim(); syncUrl(); apply(true); }, 200); });
  fprice.addEventListener('change', function () { state.price = fprice.value; syncUrl(); apply(true); });
  fsort.addEventListener('change', function () { state.sort = fsort.value; syncUrl(); apply(true); });
  fstock.addEventListener('change', function () { state.stock = fstock.checked; syncUrl(); apply(true); });
  document.getElementById('resetFilters').addEventListener('click', function () {
    state = { chips: [], q: '', price: 'all', sort: 'default', stock: false };
    fq.value = ''; fprice.value = 'all'; fsort.value = 'default'; fstock.checked = false;
    chipsEl.querySelectorAll('.chip').forEach(function (c) { c.setAttribute('aria-pressed', c.dataset.chip === 'all' ? 'true' : 'false'); });
    setTitle(); syncUrl(); apply(true);
  });
  if (cat === 'combo-vot') { fprice.parentNode.hidden = true; document.getElementById('fstockWrap').hidden = true; }

  /* ---- Load ---- */
  if (!grid.children.length) grid.innerHTML = B.cardSkeletons(8);
  var src = cat === 'combo-vot' ? '/api/combos' : cat === 'do-cu' ? '/api/products?condition=used&limit=500' : '/api/products?category=' + cat + '&limit=500';
  B.api(src).then(function (rows) {
    buildChips(rows);
    setTitle(true);
    syncUrl();
    grid.innerHTML = rows.map(function (p, k) { return cat === 'combo-vot' ? comboCard(p, k) : B.card(p); }).join('');
    items = Array.prototype.map.call(grid.children, function (el, k) { return { el: el, data: rows[k], order: k }; });
    apply(false);
    B.initSplits(document.querySelector('.cat-hero'));
    /* entrance */
    var vis = items.filter(function (i) { return !i.el.hidden; }).map(function (i) { return i.el; });
    if (!R && window.ScrollTrigger) {
      vis.forEach(function (el) { el.classList.remove('is-in'); });
      ScrollTrigger.batch(vis, {
        start: 'top 94%', once: true,
        onEnter: function (batch) {
          gsap.fromTo(batch, { opacity: 0, y: 50 }, { opacity: 1, y: 0, duration: .9, ease: 'expo.out', stagger: .06, clearProps: 'opacity,transform' });
          batch.forEach(function (el, k) { setTimeout(function () { el.classList.add('is-in'); }, 150 + k * 60); });
        },
      });
      B.refresh();
    }
  }).catch(function () {
    grid.innerHTML = '';
    emptyEl.hidden = false;
    emptyEl.querySelector('h2').textContent = 'Không tải được sản phẩm';
    emptyEl.querySelector('p').textContent = 'Kiểm tra kết nối mạng rồi tải lại trang. Nếu vẫn lỗi, nhắn Zalo để được báo giá trực tiếp.';
  });
})();
