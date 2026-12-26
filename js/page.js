/* Trang nội dung: mục lục, các bước, form liên hệ, thư viện kiến thức */
(function () {
  'use strict';
  var B = window.BBV, esc = B.esc;
  var R = B.REDUCED || typeof gsap === 'undefined';

  /* ---- TOC scrollspy ---- */
  var toc = document.querySelector('.toc');
  if (toc && 'IntersectionObserver' in window) {
    var links = {}; toc.querySelectorAll('a').forEach(function (a) { links[a.getAttribute('href').slice(1)] = a; });
    var spy = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        toc.querySelectorAll('a').forEach(function (a) { a.classList.remove('is-active'); });
        if (links[e.target.id]) links[e.target.id].classList.add('is-active');
      });
    }, { rootMargin: '-30% 0px -60% 0px' });
    Object.keys(links).forEach(function (id) { var t = document.getElementById(id); if (t) spy.observe(t); });
  }

  /* ---- Steps: rail fills and a ball travels with scroll ---- */
  var steps = document.querySelector('.steps');
  if (steps && !R && window.ScrollTrigger) {
    var rail = steps.querySelector('.steps__rail'), ball = steps.querySelector('.steps__ball');
    gsap.to(rail.querySelector('i'), { scaleY: 1, ease: 'none', scrollTrigger: { trigger: steps, start: 'top 60%', end: 'bottom 60%', scrub: .5 } });
    gsap.fromTo(ball, { y: 0 }, { y: function () { return rail.offsetHeight; }, ease: 'none', scrollTrigger: { trigger: steps, start: 'top 60%', end: 'bottom 60%', scrub: .5, invalidateOnRefresh: true } });
    steps.querySelectorAll('.step').forEach(function (s) {
      gsap.from(s.children, { opacity: 0, x: 30, duration: .8, stagger: .08, ease: 'expo.out', scrollTrigger: { trigger: s, start: 'top 78%', once: true } });
    });
  }

  /* ---- FAQ accordion (.qa) ---- */
  document.querySelectorAll('.qa').forEach(function (qa) {
    qa.addEventListener('click', function (e) {
      var btn = e.target.closest('.qa__btn'); if (!btn) return;
      var item = btn.parentNode, open = !item.classList.contains('is-open');
      qa.querySelectorAll('.qa__item.is-open').forEach(function (o) { if (o !== item) set(o, false); });
      set(item, open);
    });
    function set(item, open) {
      var panel = item.querySelector('.qa__panel');
      item.classList.toggle('is-open', open);
      item.querySelector('.qa__btn').setAttribute('aria-expanded', open);
      if (R) { panel.style.height = open ? 'auto' : '0'; return; }
      gsap.to(panel, { height: open ? 'auto' : 0, duration: open ? .6 : .4, ease: open ? 'expo.out' : 'power3.inOut', onComplete: B.refresh });
    }
  });

  /* ---- Contact form → prefilled Zalo message (không lưu dữ liệu ở server) ---- */
  var form = document.getElementById('cform');
  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var d = new FormData(form);
      var name = String(d.get('name') || '').trim(), need = String(d.get('need') || ''), msg = String(d.get('msg') || '').trim();
      var level = String(d.get('level') || ''), budget = String(d.get('budget') || '');
      if (!name || !msg) { form.querySelector(!name ? '[name=name]' : '[name=msg]').focus(); return; }
      var text = 'Chào Bóng Bàn Việt, tôi là ' + name + '.\nCần: ' + need + (level ? '\nTrình độ: ' + level : '') + (budget ? '\nNgân sách: ' + budget : '') + '\n' + msg;
      window.open(B.zaloLink(text), '_blank', 'noopener');
      var btn = form.querySelector('button[type=submit]');
      btn.textContent = 'Đã mở Zalo, bấm Gửi trong Zalo để hoàn tất';
      setTimeout(function () { btn.textContent = 'Gửi qua Zalo'; }, 6000);
    });
  }

  /* ---- Knowledge library ---- */
  var list = document.getElementById('klList');
  if (list) {
    var q = document.getElementById('klQ'), count = document.getElementById('klCount'), more = document.getElementById('klMore');
    var PAGE = 20, limit = PAGE, items = Array.prototype.slice.call(list.querySelectorAll('.kl-item'));
    function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd'); }
    /* Link cũ /kien-thuc.html#slug → trang riêng của bài */
    function openOldLink() {
      var old = location.hash && document.getElementById(location.hash.slice(1));
      if (old && old.classList.contains('kl-item')) location.replace(old.querySelector('a').href);
    }
    openOldLink();
    window.addEventListener('hashchange', openOldLink);
    /* Danh sách đã có sẵn trong HTML, ở đây chỉ lọc và ẩn bớt */
    var keys = items.map(function (el) { return norm(el.textContent + ' ' + el.dataset.tags); });
    function render() {
      var needle = norm(q.value.trim()), total = 0;
      items.forEach(function (el, k) {
        var ok = !needle || keys[k].indexOf(needle) > -1;
        if (ok) total++;
        el.hidden = !ok || (!needle && k >= limit);
      });
      count.textContent = needle ? total + ' bài khớp “' + q.value.trim() + '”' : items.length + ' bài viết';
      more.hidden = !!needle || limit >= items.length;
      B.refresh();
    }
    render();
    var t; q.addEventListener('input', function () { clearTimeout(t); t = setTimeout(render, 180); });
    more.addEventListener('click', function () { limit += PAGE; render(); });
  }
})();
