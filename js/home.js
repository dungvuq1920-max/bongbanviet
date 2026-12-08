/* Trang chủ — dữ liệu thật + chuyển động (index.html, css/front.css) */
(function () {
  'use strict';
  var B = window.BBV, esc = B.esc;
  var G = typeof window.gsap !== 'undefined';
  var R = B.REDUCED || !G;
  var FINE = matchMedia('(hover: hover) and (pointer: fine)').matches;
  var root = document.documentElement;
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };

  var data = {
    stats: B.api('/api/stats').catch(function () { return {}; }),
    products: B.api('/api/products?limit=1000').catch(function () { return []; }),
    combos: B.api('/api/combos').catch(function () { return []; }),
    articles: B.api('/api/articles').catch(function () { return []; }),
    brands: B.api('/api/brands').catch(function () { return []; }),
  };

  /* ======================================================================
     1. Sân bóng phối cảnh + pha bóng (canvas)
     ====================================================================== */
  var court = (function () {
    var cv = $('#hxCourt');
    if (!cv) return { draw: function () {}, start: function () {} };
    var ctx = cv.getContext('2d');
    var W = 0, H = 0, dpr = 1, geo = null;
    var st = { lines: R ? 1 : 0, ball: R ? 1 : 0 };
    var running = false, visible = true, t0 = 0;
    var trail = [], ripples = [];

    function layout() {
      var r = cv.getBoundingClientRect();
      W = r.width; H = r.height;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var mobile = W < 700;
      var nearHalf = mobile ? W * 0.72 : Math.min(W * 0.47, 820);
      var farHalf = mobile ? W * 0.3 : Math.min(W * 0.19, 330);
      var nearY = H * 1.0, farY = H * (mobile ? 0.7 : 0.66);
      var sFar = farHalf / nearHalf;
      geo = { cx: W / 2, nearHalf: nearHalf, nearY: nearY, k: 1 / sFar - 1, hz: (farY - nearY * sFar) / (1 - sFar), unit: nearHalf / 760 };
      if (!running) draw(performance.now());
    }
    /* u: -1..1 ngang bàn, v: 0 (mép gần) .. 1 (mép xa), h: độ cao (đơn vị px ở mép gần) */
    function P(u, v, h) {
      var s = 1 / (1 + geo.k * v);
      return { x: geo.cx + u * geo.nearHalf * s, y: geo.hz + (geo.nearY - geo.hz) * s - (h || 0) * s * geo.unit, s: s };
    }
    function poly(pts, p) {
      /* vẽ đường gấp khúc tới tỉ lệ p của tổng chiều dài */
      var segs = [], total = 0;
      for (var i = 1; i < pts.length; i++) { var d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); segs.push(d); total += d; }
      var left = total * p;
      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
      for (var j = 1; j < pts.length && left > 0; j++) {
        var f = Math.min(1, left / segs[j - 1]);
        ctx.lineTo(pts[j - 1].x + (pts[j].x - pts[j - 1].x) * f, pts[j - 1].y + (pts[j].y - pts[j - 1].y) * f);
        left -= segs[j - 1];
      }
      ctx.stroke();
    }

    /* Pha bóng: đánh gần → nảy nửa xa → đánh xa → nảy nửa gần → lặp */
    var rally = [];
    function newRally() {
      var a = (Math.random() - .5) * .5, b = (Math.random() - .5) * .6;
      rally = [
        { from: [.5 + a * .3, -.18, 120], to: [-.35 + b, .78, 0], dur: 1.0, peak: 150, bounce: true },
        { from: [-.35 + b, .78, 0], to: [-.42 + b * .5, 1.28, 95], dur: .55, peak: 60 },
        { from: [-.42 + b * .5, 1.28, 95], to: [.32 + a, .24, 0], dur: 1.0, peak: 140, bounce: true },
        { from: [.32 + a, .24, 0], to: [.5 + a * .3, -.18, 120], dur: .5, peak: 70 },
      ];
    }
    newRally();
    var rallyLen = function () { return rally.reduce(function (s, r) { return s + r.dur; }, 0); };

    function ballAt(t) {
      var T = rallyLen(), tt = t % T, i = 0;
      while (tt > rally[i].dur) { tt -= rally[i].dur; i++; }
      var r = rally[i], f = tt / r.dur;
      return { u: r.from[0] + (r.to[0] - r.from[0]) * f, v: r.from[1] + (r.to[1] - r.from[1]) * f, h: r.from[2] + (r.to[2] - r.from[2]) * f + 4 * r.peak * f * (1 - f), seg: i };
    }

    var lastSeg = -1, cycle = 0;
    function draw(now) {
      if (!geo) return;
      ctx.clearRect(0, 0, W, H);
      var L = st.lines;
      var nl = P(-1, 0), nr = P(1, 0), fr = P(1, 1), fl = P(-1, 1);

      /* mặt bàn */
      var g = ctx.createLinearGradient(0, fl.y, 0, nl.y);
      g.addColorStop(0, 'rgba(36,108,188,' + (.95 * L) + ')');
      g.addColorStop(1, 'rgba(23,79,143,' + (.95 * L) + ')');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(nl.x, nl.y); ctx.lineTo(nr.x, nr.y); ctx.lineTo(fr.x, fr.y); ctx.lineTo(fl.x, fl.y); ctx.closePath(); ctx.fill();
      /* ánh đèn sân trên mặt bàn */
      var lg = ctx.createRadialGradient(geo.cx, P(0, .55).y, 0, geo.cx, P(0, .55).y, geo.nearHalf * .8);
      lg.addColorStop(0, 'rgba(255,255,255,' + (.12 * L) + ')'); lg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = lg; ctx.fill();

      /* vạch trắng */
      ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(2, 5 * geo.unit);
      poly([P(0, 0), nl, fl, P(0, 1)], L);
      poly([P(0, 0), nr, fr, P(0, 1)], L);
      ctx.lineWidth = Math.max(1, 2.2 * geo.unit); ctx.strokeStyle = 'rgba(255,255,255,.7)';
      poly([P(0, 0), P(0, 1)], L);

      /* gợn sóng khi bóng chạm bàn */
      ripples = ripples.filter(function (rp) {
        var a = (now - rp.t) / 600; if (a > 1) return false;
        var c = P(rp.u, rp.v);
        ctx.strokeStyle = 'rgba(255,255,255,' + (.7 * (1 - a)) + ')'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.ellipse(c.x, c.y, (8 + 60 * a) * c.s * geo.unit * 1.6, (3 + 18 * a) * c.s * geo.unit * 1.6, 0, 0, Math.PI * 2); ctx.stroke();
        return true;
      });

      /* bóng: tính trước để biết vẽ trước hay sau lưới */
      var b = null;
      if (st.ball > 0) {
        var t = R ? 0.45 : (now - t0) / 1000;
        b = ballAt(t);
        if (!R) {
          var T = rallyLen();
          var c = Math.floor(t / T);
          if (c !== cycle) { cycle = c; newRally(); b = ballAt(t); }
          if (b.seg !== lastSeg) {
            var prev = rally[(b.seg + 3) % 4];
            if (prev.bounce && lastSeg !== -1) ripples.push({ u: prev.to[0], v: prev.to[1], t: now });
            lastSeg = b.seg;
          }
        }
      }
      var ballFar = b && b.v > .5;
      if (b && ballFar) drawBall(b);
      drawNet(L);
      if (b && !ballFar) drawBall(b);
    }

    function drawNet(L) {
      if (L <= .55) return;
      var a = Math.min(1, (L - .55) / .45);
      var l0 = P(-1.1, .5), r0 = P(1.1, .5), l1 = P(-1.1, .5, 64), r1 = P(1.1, .5, 64);
      ctx.fillStyle = 'rgba(10,26,48,' + (.55 * a) + ')';
      ctx.beginPath(); ctx.moveTo(l0.x, l0.y); ctx.lineTo(r0.x, r0.y); ctx.lineTo(r1.x, r1.y); ctx.lineTo(l1.x, l1.y); ctx.closePath(); ctx.fill();
      /* mắt lưới */
      ctx.strokeStyle = 'rgba(255,255,255,' + (.12 * a) + ')'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (var i = 0; i <= 44; i++) { var u = -1.1 + 2.2 * i / 44, p0 = P(u, .5), p1 = P(u, .5, 64); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); }
      for (var j = 1; j < 6; j++) { var a0 = P(-1.1, .5, 64 * j / 6), a1 = P(1.1, .5, 64 * j / 6); ctx.moveTo(a0.x, a0.y); ctx.lineTo(a1.x, a1.y); }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,' + (.95 * a) + ')'; ctx.lineWidth = Math.max(2, 4 * geo.unit);
      ctx.beginPath(); ctx.moveTo(l1.x, l1.y); ctx.lineTo(r1.x, r1.y); ctx.stroke();
      ctx.lineWidth = Math.max(2, 5 * geo.unit);
      ctx.beginPath(); ctx.moveTo(l0.x, l0.y); ctx.lineTo(l1.x, l1.y - 4); ctx.moveTo(r0.x, r0.y); ctx.lineTo(r1.x, r1.y - 4); ctx.stroke();
    }

    function drawBall(b) {
      var p = P(b.u, b.v, b.h), gnd = P(b.u, b.v), A = st.ball;
      var onTable = Math.abs(b.u) <= 1 && b.v >= 0 && b.v <= 1;
      /* bóng đổ */
      var hf = Math.max(0, 1 - b.h / 260);
      ctx.fillStyle = 'rgba(0,10,25,' + ((onTable ? .42 : .18) * hf * A) + ')';
      ctx.beginPath(); ctx.ellipse(gnd.x, gnd.y, 16 * gnd.s * geo.unit * (0.6 + hf * .6), 5 * gnd.s * geo.unit * (0.6 + hf * .6), 0, 0, Math.PI * 2); ctx.fill();
      /* vệt */
      trail.push({ x: p.x, y: p.y, r: 13 * p.s * geo.unit });
      if (trail.length > 9) trail.shift();
      for (var i = 0; i < trail.length - 1; i++) {
        var q = trail[i];
        ctx.fillStyle = 'rgba(255,255,255,' + (i / trail.length * .22 * A) + ')';
        ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(1.5, q.r * (.4 + i / trail.length * .5)), 0, Math.PI * 2); ctx.fill();
      }
      var r = Math.max(3, 13 * p.s * geo.unit);
      var bg = ctx.createRadialGradient(p.x - r * .35, p.y - r * .4, r * .1, p.x, p.y, r);
      bg.addColorStop(0, 'rgba(255,255,255,' + A + ')'); bg.addColorStop(1, 'rgba(214,222,232,' + A + ')');
      ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
    }

    function loop(now) {
      if (!running) return;
      if (visible) draw(now);
      requestAnimationFrame(loop);
    }

    layout();
    window.addEventListener('resize', layout);
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }).observe(cv);

    return {
      st: st,
      draw: function () { draw(performance.now()); },
      start: function () { if (R) { draw(performance.now()); return; } t0 = performance.now(); running = true; requestAnimationFrame(loop); },
    };
  })();

  /* ======================================================================
     Loader → hero
     ====================================================================== */
  function countUp(el, n, delay) {
    if (!el || !(n > 0)) return;
    if (R) { el.textContent = n.toLocaleString('vi-VN'); return; }
    var o = { v: 0 };
    gsap.to(o, { v: n, duration: 1.8, delay: delay || 0, ease: 'power3.out', onUpdate: function () { el.textContent = Math.round(o.v).toLocaleString('vi-VN'); } });
  }
  function fillStats(delay) {
    Promise.all([data.stats, data.brands]).then(function (r) {
      var s = r[0] || {}, brands = (r[1] || []).filter(function (b) { return b.slug !== 'khac'; }).length;
      var v = { products: s.products, brands: brands || 8, combos: s.combos, articles: s.articles };
      $$('[data-stat]').forEach(function (el) { countUp(el, v[el.getAttribute('data-stat')], delay); });
    });
  }

  function heroIntro() {
    root.classList.remove('dm-intro');
    if (R) { court.start(); fillStats(0); return; }
    var lines = $$('.hx__in'), ins = $$('.hx [data-hx]');
    gsap.set(lines, { yPercent: 115 });
    gsap.set(ins, { opacity: 0, y: 22 });
    var tl = gsap.timeline();
    tl.to(court.st, { lines: 1, duration: 1.5, ease: 'power2.inOut', onUpdate: court.draw })
      .to(lines, { yPercent: 0, duration: 1.2, ease: 'expo.out', stagger: .12 }, .15)
      .to(ins, { opacity: 1, y: 0, duration: .9, ease: 'expo.out', stagger: .09, clearProps: 'transform' }, .45)
      .add(function () { court.start(); }, 1.0)
      .to(court.st, { ball: 1, duration: .5 }, 1.0);
    fillStats(1);

    /* Cuộn ra: camera lùi lên, chữ trôi đi */
    gsap.to('.hx__copy', { yPercent: -30, opacity: 0, ease: 'none', scrollTrigger: { trigger: '.hx', start: 'top top', end: 'bottom 20%', scrub: true } });
    gsap.to('.hx__court', { scale: 1.22, yPercent: -8, ease: 'none', scrollTrigger: { trigger: '.hx', start: 'top top', end: 'bottom top', scrub: true } });
  }

  function runLoader() {
    var ld = $('.dm-loader');
    if (root.classList.contains('dm-loaded') || R || !ld) { root.classList.add('dm-loaded'); heroIntro(); return; }
    var num = $('.dm-loader__num', ld), ball = $('.dm-loader__ball', ld), o = { v: 0 };
    var show = function () { num.textContent = String(Math.round(o.v)).padStart(2, '0'); };
    var bounce = gsap.to(ball, { y: -46, duration: .32, ease: 'power2.out', yoyo: true, repeat: -1 });
    gsap.to('.dm-loader__net', { scaleX: 1, duration: 1, ease: 'expo.inOut' });
    gsap.to(o, { v: 82, duration: 1.2, ease: 'power2.out', onUpdate: show });
    var timeout = new Promise(function (res) { setTimeout(res, 2600); });
    Promise.race([Promise.all([document.fonts ? document.fonts.ready : 0, data.stats]), timeout]).then(function () {
      gsap.timeline({ delay: .2, onComplete: function () { bounce.kill(); root.classList.add('dm-loaded'); try { sessionStorage.setItem('bbv_home_loaded', '1'); } catch (e) {} } })
        .to(o, { v: 100, duration: .35, ease: 'power1.out', onUpdate: show })
        .to('.dm-loader__in', { opacity: 0, y: -18, duration: .35, ease: 'power2.in' })
        .to('.dm-loader__net', { scaleX: 0, duration: .5, ease: 'power3.inOut' }, '<.1')
        .to('.dm-loader__half--t', { yPercent: -100, duration: 1, ease: 'expo.inOut' }, '<.1')
        .to('.dm-loader__half--b', { yPercent: 100, duration: 1, ease: 'expo.inOut' }, '<')
        .add(heroIntro, '-=.65');
    });
  }

  /* ======================================================================
     3. Tuyên ngôn: từng chữ sáng lên theo cuộn
     ====================================================================== */
  function manifesto() {
    var el = $('.dm-manifesto__text');
    if (!el) return;
    var KEY = /^(hỏi|lối|chơi|hợp|tay\.?)$/i;
    el.innerHTML = el.textContent.trim().split(/\s+/).map(function (w) {
      return '<span class="w' + (KEY.test(w) ? ' is-key' : '') + '">' + esc(w) + '</span>';
    }).join(' ');
    var words = $$('.w', el);
    if (R) { words.forEach(function (w) { w.classList.add('is-on'); }); return; }
    ScrollTrigger.create({
      trigger: el, start: 'top 78%', end: 'bottom 42%', scrub: true,
      onUpdate: function (self) {
        var n = Math.round(self.progress * words.length);
        words.forEach(function (w, i) { w.classList.toggle('is-on', i < n); });
      },
    });
  }

  /* ======================================================================
     4. Bento danh mục
     ====================================================================== */
  function bento() {
    var grid = $('#bento');
    if (!grid) return;
    data.stats.then(function (s) {
      var by = (s && s.by_cat) || {};
      $$('.bento__tile', grid).forEach(function (t) {
        var c = t.getAttribute('data-cat'), n = c === 'combo-vot' ? s.combos : by[c];
        if (n) $('.bento__count', t).textContent = n + (c === 'combo-vot' ? ' combo' : ' sản phẩm');
      });
    });
    if (R) return;
    var tiles = $$('.bento__tile', grid);
    gsap.set(tiles, { clipPath: 'inset(14% 10% 14% 10% round 22px)', opacity: 0 });
    tiles.forEach(function (t) { gsap.set($('img', t), { scale: 1.35 }); });
    ScrollTrigger.batch(tiles, {
      start: 'top 88%', once: true,
      onEnter: function (batch) {
        gsap.to(batch, { clipPath: 'inset(0% 0% 0% 0% round 22px)', opacity: 1, duration: 1.3, ease: 'expo.out', stagger: .1, clearProps: 'clipPath' });
        batch.forEach(function (t, i) { gsap.to($('img', t), { scale: 1, duration: 1.8, ease: 'expo.out', delay: i * .1, clearProps: 'transform' }); });
      },
    });

    var cur = $('.bento__cursor');
    if (!FINE || !cur) return;
    var xTo = gsap.quickTo(cur, 'x', { duration: .45, ease: 'power3.out' });
    var yTo = gsap.quickTo(cur, 'y', { duration: .45, ease: 'power3.out' });
    grid.addEventListener('pointermove', function (e) { xTo(e.clientX); yTo(e.clientY); });
    grid.addEventListener('pointerover', function (e) {
      var t = e.target.closest('.bento__tile'); if (!t) return;
      cur.textContent = 'Xem ' + $('h3', t).textContent.toLowerCase();
      gsap.to(cur, { scale: 1, duration: .4, ease: 'back.out(2)' });
    });
    grid.addEventListener('pointerleave', function () { gsap.to(cur, { scale: 0, duration: .3, ease: 'power2.in' }); });
  }

  /* ======================================================================
     5. Tìm vợt theo lối chơi
     ====================================================================== */
  function finder() {
    var map = $('#finderMap'), dotsEl = $('#finderDots'), target = $('#finderTarget'), tip = $('#finderTip');
    var picksEl = $('#finderPicks'), note = $('#finderNote');
    if (!map) return;
    var STYLE = {
      attack: { c: .22, s: .92, label: 'tấn công', hint: 'tốc độ cao, bóng đi mạnh' },
      all: { c: .6, s: .62, label: 'toàn diện', hint: 'cân bằng tốc độ và kiểm soát' },
      defense: { c: .92, s: .22, label: 'phòng thủ', hint: 'kiểm soát cao, dễ giữ bóng' },
    };
    var state = { style: 'attack', type: 'cot-vot', budget: '0-99000000' };
    var pool = [], items = [], firstPicks = true;

    function priceOf(p) { return B.priceNum(p.price) || (p.variants && p.variants[0] ? B.priceNum(p.variants[0].price) : 0); }
    function meter(m, l) { var x = m.find(function (z) { return z.label === l; }); return x ? x.pct : 0; }

    data.products.then(function (rows) {
      pool = rows.filter(function (p) { return (p.category_slug === 'cot-vot' || p.category_slug === 'mat-vot') && B.firstImage(p).length; }).map(function (p) {
        var m = B.meters(p.specs && Object.keys(p.specs).length ? p.specs : (p.variants && p.variants[0] && p.variants[0].specs), p.brand_slug, p.category_slug);
        return { p: p, sp: meter(m, 'Tốc độ'), ct: meter(m, 'Kiểm soát'), price: priceOf(p) };
      }).filter(function (x) { return x.sp && x.ct; });
      build(true);
    });

    function size() { var r = map.getBoundingClientRect(); return { w: r.width, h: r.height, pad: Math.min(56, r.width * .08) }; }
    function pos(nc, ns) { var z = size(); return { x: z.pad + nc * (z.w - 2 * z.pad), y: z.pad + (1 - ns) * (z.h - 2 * z.pad) }; }

    function build(first) {
      var list = pool.filter(function (x) { return x.p.category_slug === state.type; });
      var sMin = Math.min.apply(null, list.map(function (x) { return x.sp; })), sMax = Math.max.apply(null, list.map(function (x) { return x.sp; }));
      var cMin = Math.min.apply(null, list.map(function (x) { return x.ct; })), cMax = Math.max.apply(null, list.map(function (x) { return x.ct; }));
      /* tách nhẹ các chấm trùng chỉ số */
      var seen = {};
      items = list.map(function (x) {
        var key = x.sp + '|' + x.ct, k = seen[key] = (seen[key] || 0) + 1;
        var ang = k * 2.4, jit = k > 1 ? .018 * Math.sqrt(k) : 0;
        return Object.assign({}, x, {
          nc: Math.min(1, Math.max(0, (x.ct - cMin) / ((cMax - cMin) || 1) + Math.cos(ang) * jit)),
          ns: Math.min(1, Math.max(0, (x.sp - sMin) / ((sMax - sMin) || 1) + Math.sin(ang) * jit)),
        });
      });
      dotsEl.innerHTML = items.map(function (x, i) {
        return '<a class="fdot" href="' + esc(B.productUrl(x.p)) + '" data-i="' + i + '" aria-label="' + esc(x.p.name + ', ' + (B.fmtPrice(x.price) || 'liên hệ báo giá')) + '"></a>';
      }).join('');
      var dots = $$('.fdot', dotsEl);
      items.forEach(function (x, i) { x.el = dots[i]; });
      place(!first && !R);
      update(true);
    }

    function place(animate) {
      items.forEach(function (x, i) {
        var q = pos(x.nc, x.ns);
        x.bx = q.x; x.by = q.y;
        if (R || !G) { x.el.style.transform = 'translate(' + q.x + 'px,' + q.y + 'px)'; return; }
        var c = pos(.5, .5);
        if (animate === 'resize') gsap.set(x.el, { x: q.x, y: q.y });
        else gsap.fromTo(x.el, { x: c.x, y: c.y, scale: 0 }, { x: q.x, y: q.y, scale: 1, duration: 1.1, ease: 'expo.out', delay: .1 + (i % 40) * .012 });
      });
    }

    function update(rebuilt) {
      var st = STYLE[state.style], b = state.budget.split('-').map(Number);
      var inBudget = function (x) { return x.price && x.price >= b[0] && x.price < b[1]; };
      var anyBudget = state.budget === '0-99000000';
      var dist = function (x) { return Math.hypot(x.nc - st.c, x.ns - st.s); };
      var match = items.filter(function (x) { return anyBudget || inBudget(x); });
      var src = match.length ? match : items;
      var picks = src.slice().sort(function (a, c) { return dist(a) - dist(c); }).slice(0, 4);

      /* gợi ý nằm sát nhau thì đẩy ra để số không đè lên nhau */
      var placed = [];
      items.forEach(function (x) {
        var px = x.bx, py = x.by;
        if (picks.indexOf(x) > -1) {
          for (var n = 0; n < 12 && placed.some(function (q) { return Math.hypot(q[0] - px, q[1] - py) < 30; }); n++) {
            px = x.bx + Math.cos(n * 1.3) * (16 + n * 3); py = x.by + Math.sin(n * 1.3) * (16 + n * 3);
          }
          placed.push([px, py]);
        }
        var moved = px !== x.bx || py !== x.by;
        if (px === undefined || (!moved && !x.nudged)) return;
        x.nudged = moved;
        if (G && !R) gsap.to(x.el, { x: px, y: py, duration: .6, ease: 'power3.out', delay: rebuilt ? 1.7 : 0 });
        else x.el.style.transform = 'translate(' + px + 'px,' + py + 'px)';
      });

      items.forEach(function (x) {
        var k = picks.indexOf(x);
        x.el.classList.toggle('is-match', match.indexOf(x) > -1);
        x.el.classList.toggle('is-pick', k > -1);
        x.el.textContent = k > -1 ? String(k + 1) : '';
        if (G && !R && k > -1) gsap.fromTo(x.el, { scale: .4 }, { scale: 1, duration: .7, ease: 'back.out(2.4)', delay: .25 + k * .07, overwrite: 'auto' });
      });

      var tq = pos(st.c, st.s);
      if (G && !R) gsap.to(target, { x: tq.x, y: tq.y, duration: rebuilt ? 0 : 1, ease: 'expo.inOut' });
      else target.style.transform = 'translate(' + tq.x + 'px,' + tq.y + 'px)';

      var typeLabel = state.type === 'cot-vot' ? 'cốt vợt' : 'mặt vợt';
      note.innerHTML = match.length
        ? 'Lối <b>' + st.label + '</b> cần ' + st.hint + '. <b>' + match.length + '</b> ' + typeLabel + ' hợp ngân sách, đây là 4 lựa chọn gần nhất.'
        : 'Chưa có ' + typeLabel + ' trong ngân sách này. Dưới đây là 4 lựa chọn gần lối <b>' + st.label + '</b> nhất ở mọi mức giá.';
      renderPicks(picks);
    }

    function renderPicks(picks) {
      var html = picks.map(function (x, k) {
        return B.card(x.p).replace('<div class="pcard__media', '<span class="pick-n" aria-hidden="true">' + (k + 1) + '</span><div class="pcard__media');
      }).join('');
      var swap = function () {
        picksEl.innerHTML = html;
        B.observe(picksEl);
        tilt(picksEl);
        if (R || !G) return;
        var cards = $$('.pcard', picksEl);
        if (firstPicks) {
          firstPicks = false;
          gsap.set(cards, { opacity: 0, y: 40 });
          ScrollTrigger.create({ trigger: picksEl, start: 'top 90%', once: true, onEnter: function () { gsap.to(cards, { opacity: 1, y: 0, duration: .9, ease: 'expo.out', stagger: .08, clearProps: 'transform,opacity' }); } });
        } else {
          gsap.fromTo(cards, { opacity: 0, y: 30, rotateX: -12 }, { opacity: 1, y: 0, rotateX: 0, duration: .8, ease: 'expo.out', stagger: .07, clearProps: 'transform,opacity' });
        }
      };
      var old = $$('.pcard', picksEl);
      if (!old.length || R || !G) swap();
      else gsap.to(old, { opacity: 0, y: -16, duration: .25, ease: 'power2.in', stagger: .03, onComplete: swap });
    }

    $$('.seg', $('.finder__ctrl')).forEach(function (seg) {
      seg.addEventListener('click', function (e) {
        var btn = e.target.closest('button'); if (!btn || btn.getAttribute('aria-pressed') === 'true') return;
        $$('button', seg).forEach(function (x) { x.setAttribute('aria-pressed', x === btn ? 'true' : 'false'); });
        var key = seg.getAttribute('data-key');
        state[key] = btn.getAttribute('data-v');
        if (key === 'type') build(false); else update(false);
      });
    });

    /* tooltip */
    function showTip(el) {
      var x = items[+el.getAttribute('data-i')]; if (!x) return;
      tip.innerHTML = esc(x.p.name) + '<small>' + esc(B.fmtPrice(x.price) || 'Liên hệ báo giá') + '</small>';
      var r = el.getBoundingClientRect(), m = map.getBoundingClientRect();
      tip.style.left = (r.left - m.left + r.width / 2) + 'px'; tip.style.top = (r.top - m.top) + 'px';
      tip.classList.add('is-on');
    }
    dotsEl.addEventListener('pointerover', function (e) { var d = e.target.closest('.fdot'); if (d) showTip(d); });
    dotsEl.addEventListener('focusin', function (e) { var d = e.target.closest('.fdot'); if (d) showTip(d); });
    dotsEl.addEventListener('pointerout', function () { tip.classList.remove('is-on'); });
    dotsEl.addEventListener('focusout', function () { tip.classList.remove('is-on'); });

    var rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { if (items.length) { place('resize'); update(true); } }, 150); });
  }

  /* ======================================================================
     Thẻ nghiêng theo chuột
     ====================================================================== */
  function tilt(scope) {
    if (R || !FINE) return;
    $$('.pcard:not([data-tilt])', scope).forEach(function (c) {
      c.setAttribute('data-tilt', '1');
      var rx = gsap.quickTo(c, 'rotateX', { duration: .5, ease: 'power3.out' });
      var ry = gsap.quickTo(c, 'rotateY', { duration: .5, ease: 'power3.out' });
      gsap.set(c, { transformPerspective: 900 });
      c.addEventListener('pointermove', function (e) {
        var r = c.getBoundingClientRect();
        ry(((e.clientX - r.left) / r.width - .5) * 12);
        rx(-((e.clientY - r.top) / r.height - .5) * 10);
      });
      c.addEventListener('pointerleave', function () { rx(0); ry(0); });
    });
  }

  /* ======================================================================
     6. Băng sản phẩm nổi bật: kéo, quán tính, nút, thanh tiến độ
     ====================================================================== */
  function rail() {
    var el = $('#rail'), bar = $('#railBar');
    if (!el) return;
    data.products.then(function (rows) {
      var feat = rows.filter(function (p) { return p.featured && B.firstImage(p).length; });
      if (feat.length < 6) feat = feat.concat(rows.filter(function (p) { return !p.featured && B.firstImage(p).length; }).slice(0, 12 - feat.length));
      /* xen kẽ các nhóm để băng không bị một loại chiếm hết */
      var order = ['cot-vot', 'mat-vot', 'do-thi-dau', 'ban', 'bong'], bk = {}, mixed = [];
      feat.forEach(function (p) { (bk[p.category_slug] = bk[p.category_slug] || []).push(p); });
      var keys = order.filter(function (c) { return bk[c]; }).concat(Object.keys(bk).filter(function (c) { return order.indexOf(c) < 0; }));
      for (var i = 0; mixed.length < feat.length; i++) keys.forEach(function (c) { if (bk[c][i]) mixed.push(bk[c][i]); });
      el.innerHTML = mixed.slice(0, 16).map(function (p) { return B.card(p); }).join('');
      B.observe(el);
      tilt(el);
      prog();
      if (R || !G) return;
      var cards = $$('.pcard', el);
      gsap.set(cards, { opacity: 0, x: 120 });
      ScrollTrigger.create({ trigger: el, start: 'top 85%', once: true, onEnter: function () { gsap.to(cards, { opacity: 1, x: 0, duration: 1.1, ease: 'expo.out', stagger: .06, clearProps: 'opacity' }); } });
    });

    function prog() { var m = el.scrollWidth - el.clientWidth; if (bar) bar.style.transform = 'scaleX(' + (m > 0 ? el.scrollLeft / m : 1) + ')'; }
    el.addEventListener('scroll', prog, { passive: true });

    function scrollToX(x) {
      if (R || !G) { el.scrollTo({ left: x, behavior: R ? 'auto' : 'smooth' }); return; }
      el.style.scrollSnapType = 'none';
      var o = { v: el.scrollLeft };
      gsap.to(o, { v: x, duration: .9, ease: 'expo.out', overwrite: true, onUpdate: function () { el.scrollLeft = o.v; }, onComplete: function () { el.style.scrollSnapType = ''; } });
    }
    $$('.rail__btn').forEach(function (b) {
      b.addEventListener('click', function () {
        var c = $('.pcard', el); if (!c) return;
        var step = (c.getBoundingClientRect().width + 16) * (innerWidth < 700 ? 1 : 2);
        scrollToX(Math.max(0, Math.min(el.scrollWidth - el.clientWidth, el.scrollLeft + step * +b.getAttribute('data-dir'))));
      });
    });

    if (!FINE) return;
    var down = false, moved = 0, sx = 0, sl = 0, lx = 0, lt = 0, vel = 0;
    el.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      down = true; moved = 0; sx = lx = e.clientX; sl = el.scrollLeft; lt = performance.now(); vel = 0;
      if (G) gsap.killTweensOf(el);
    });
    window.addEventListener('pointermove', function (e) {
      if (!down) return;
      var dx = e.clientX - sx; moved = Math.max(moved, Math.abs(dx));
      if (moved > 5) el.classList.add('is-drag');
      el.scrollLeft = sl - dx;
      var now = performance.now(); vel = (e.clientX - lx) / Math.max(1, now - lt); lx = e.clientX; lt = now;
    });
    window.addEventListener('pointerup', function () {
      if (!down) return; down = false;
      if (moved > 5 && !R) scrollToX(Math.max(0, Math.min(el.scrollWidth - el.clientWidth, el.scrollLeft - vel * 380)));
      setTimeout(function () { el.classList.remove('is-drag'); }, 0);
    });
    el.addEventListener('click', function (e) { if (moved > 5) { e.preventDefault(); e.stopPropagation(); } }, true);
    el.addEventListener('dragstart', function (e) { e.preventDefault(); });
  }

  /* ======================================================================
     7. Combo xếp chồng
     ====================================================================== */
  var LEVEL = { beginner: ['Người mới', 1], intermediate: ['Trung cấp', 2], advanced: ['Nâng cao', 3], pro: ['Câu lạc bộ, HLV', 4] };
  var COMBO_IMG = ['banner-combo-vot-card', 'banner-cot-vot-card', 'banner-mat-vot-card', 'banner-homepage-900'];
  function combos() {
    var stack = $('#comboStack');
    if (!stack) return;
    data.combos.then(function (rows) {
      var seen = {};
      stack.innerHTML = rows.slice(0, 4).map(function (c, k) {
        var img = (c.images || [])[0];
        if (!img || seen[img]) img = '/images/optimized/' + COMBO_IMG[k % COMBO_IMG.length] + '.webp';
        seen[img] = 1;
        var lv = LEVEL[c.level] || [c.level || '', k + 1];
        return '<article class="scard" style="--i:' + k + '">' +
          '<div class="scard__media"><img src="' + esc(img) + '" alt="" loading="lazy"><span class="scard__step">0' + (k + 1) + '</span></div>' +
          '<div class="scard__body">' +
            '<div class="scard__level"><span class="scard__ladder" aria-hidden="true">' + [1, 2, 3, 4].map(function (n) { return '<i' + (n <= lv[1] ? ' class="on"' : '') + '></i>'; }).join('') + '</span>' + esc(lv[0]) + (c.badge ? ' · ' + esc(c.badge) : '') + '</div>' +
            '<h3>' + esc(c.name) + '</h3>' +
            '<p class="scard__desc">' + esc(B.plainText(c.description, 200)) + '</p>' +
            '<ul class="scard__parts">' +
              (c.blade ? '<li><span>Cốt vợt</span>' + esc(c.blade) + '</li>' : '') +
              (c.rubber_fh ? '<li><span>Mặt thuận tay</span>' + esc(c.rubber_fh) + '</li>' : '') +
              (c.rubber_bh ? '<li><span>Mặt trái tay</span>' + esc(c.rubber_bh) + '</li>' : '') +
            '</ul>' +
            '<div class="scard__foot"><span class="scard__price">' + esc(B.fmtPrice(c.price) || 'Liên hệ báo giá') + '</span>' +
            '<a class="btn btn--red" data-magnetic href="' + esc(B.zaloLink('Tôi muốn hỏi về ' + c.name)) + '" target="_blank" rel="noopener">Hỏi combo này qua Zalo</a></div>' +
          '</div></article>';
      }).join('');
      if (R || !G) return;
      var cards = $$('.scard', stack);
      gsap.matchMedia().add('(min-width: 821px)', function () {
        cards.forEach(function (card, k) {
          if (k === cards.length - 1) return;
          gsap.to(card, { scale: .9 + k * .025, filter: 'brightness(.7)', ease: 'none', scrollTrigger: { trigger: cards[k + 1], start: 'top bottom', end: 'top ' + (72 + 24 + (k + 1) * 18) + 'px', scrub: true } });
        });
      });
      cards.forEach(function (card) {
        gsap.from($('.scard__media img', card), { scale: 1.3, ease: 'none', scrollTrigger: { trigger: card, start: 'top bottom', end: 'top 30%', scrub: true } });
        gsap.from($('.scard__step', card), { yPercent: 60, opacity: 0, duration: 1, ease: 'expo.out', scrollTrigger: { trigger: card, start: 'top 75%', once: true } });
      });
      B.refresh();
    });
  }

  /* ======================================================================
     8. Kiến thức
     ====================================================================== */
  function knowledge() {
    var list = $('#ktList');
    if (!list) return;
    data.articles.then(function (rows) {
      list.innerHTML = rows.slice(0, 5).map(function (a, k) {
        var t = String(a.title || '').toLowerCase().replace(/(^|[.!?]\s+)(\p{L})/gu, function (m, p, c) { return p + c.toUpperCase(); });
        return '<li><a href="/kien-thuc.html#' + esc(a.slug) + '"><span class="ktl__n">0' + (k + 1) + '</span><span class="ktl__t">' + esc(t) + '</span>' +
          '<span class="ktl__go" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none"><path d="M4 10h11m-4-4 4 4-4 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span></a></li>';
      }).join('');
      if (R || !G) return;
      var li = $$('li', list);
      gsap.set(li, { opacity: 0, y: 30 });
      ScrollTrigger.create({ trigger: list, start: 'top 85%', once: true, onEnter: function () { gsap.to(li, { opacity: 1, y: 0, duration: .9, ease: 'expo.out', stagger: .07, clearProps: 'transform,opacity' }); } });
      B.refresh();
    });
  }

  /* ======================================================================
     9. Ghé cửa hàng: chữ lớn trôi ngang theo cuộn
     ====================================================================== */
  function visitWord() {
    if (R || !G) return;
    var w = $('.dm-visit__word span');
    if (!w) return;
    w.textContent += w.textContent;
    gsap.fromTo(w, { xPercent: 0 }, { xPercent: -25, ease: 'none', scrollTrigger: { trigger: '.dm-visit', start: 'top bottom', end: 'bottom top', scrub: true } });
  }

  /* ---------- boot ---------- */
  manifesto();
  bento();
  finder();
  rail();
  combos();
  knowledge();
  visitWord();
  runLoader();
  Promise.all([data.products, data.combos, data.articles]).then(function () { setTimeout(B.refresh, 300); });
})();
