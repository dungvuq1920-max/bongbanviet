/* Khung chat tư vấn trên website. Chỉ hiện khi admin bật chatbot.
 * Bot trả lời từ dữ liệu cửa hàng (server lo phần tìm kiếm + AI). */
(function () {
  'use strict';
  if (window.__bbvChat) return; window.__bbvChat = true;
  var V = '2026c';
  var KEY = 'bbvChat';
  var esc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };

  fetch('/api/chat/config', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (cfg) {
    if (!cfg || !cfg.enabled) return;
    var link = document.createElement('link'); link.rel = 'stylesheet'; link.href = '/css/chat.css?v=' + V;
    link.onload = function () { mount(cfg); };
    document.head.appendChild(link);
  }).catch(function () {});

  function load() { try { return JSON.parse(sessionStorage.getItem(KEY)) || null; } catch (e) { return null; } }
  function save(st) { try { sessionStorage.setItem(KEY, JSON.stringify({ session: st.session, msgs: st.msgs.slice(-30) })); } catch (e) { /* bỏ qua */ } }

  function mount(cfg) {
    var st = load() || { session: Math.random().toString(36).slice(2) + Date.now().toString(36), msgs: [] };
    var zalo = 'https://zalo.me/' + String(cfg.zalo || cfg.phone || '').replace(/\D/g, '');
    document.documentElement.classList.add('has-chat');

    var btn = document.createElement('button');
    btn.className = 'chat-fab'; btn.type = 'button';
    btn.setAttribute('aria-label', 'Mở khung tư vấn'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'bbvChat');
    btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="9" cy="10.5" r="1.2" fill="currentColor"/><circle cx="12.5" cy="10.5" r="1.2" fill="currentColor"/><circle cx="16" cy="10.5" r="1.2" fill="currentColor"/></svg><span>Hỏi nhanh</span>';

    var box = document.createElement('section');
    box.className = 'chat'; box.id = 'bbvChat'; box.hidden = true;
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Trợ lý tư vấn Bóng Bàn Việt');
    box.innerHTML =
      '<header class="chat__head"><img src="/images/optimized/logo-bongbanviet-160.webp" alt="" width="36" height="36">' +
        '<div><b>Trợ lý Bóng Bàn Việt</b><small>Trả lời theo dữ liệu cửa hàng</small></div>' +
        '<button type="button" class="chat__x" aria-label="Đóng"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></header>' +
      '<div class="chat__log" aria-live="polite"></div>' +
      '<div class="chat__chips"></div>' +
      '<form class="chat__form"><label class="sr-only" for="bbvChatIn">Câu hỏi</label><input id="bbvChatIn" autocomplete="off" maxlength="500" placeholder="Hỏi về cốt vợt, mặt vợt, giá…">' +
        '<button type="submit" aria-label="Gửi"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12l16-8-6 16-2.5-6.5z" fill="currentColor"/></svg></button></form>' +
      '<p class="chat__foot">Cần người tư vấn? <a href="' + esc(zalo) + '" target="_blank" rel="noopener">Nhắn Zalo ' + esc(cfg.phone) + '</a></p>';
    document.body.appendChild(btn); document.body.appendChild(box);

    var log = box.querySelector('.chat__log'), form = box.querySelector('.chat__form'), input = box.querySelector('input'), chips = box.querySelector('.chat__chips');
    var SUGGEST = ['Cốt vợt cho người mới', 'Mặt vợt xoáy tốt dưới 1 triệu', 'Shop ở đâu, mấy giờ mở cửa?', 'Chính sách đổi trả'];
    var busy = false;

    function text(s) {
      // Giữ xuống dòng và gạch đầu dòng, không render HTML từ bot.
      return esc(s).replace(/\n/g, '<br>');
    }
    function bubble(m) {
      var el = document.createElement('div');
      el.className = 'chat__msg chat__msg--' + (m.role === 'user' ? 'me' : 'bot');
      var html = '<div class="chat__bubble">' + text(m.content) + '</div>';
      if (m.products && m.products.length) {
        html += '<div class="chat__cards">' + m.products.slice(0, 4).map(function (p) {
          return '<a class="chat__card" href="' + esc(p.url) + '">' + (p.image ? '<img src="' + esc(p.image) + '" alt="" loading="lazy">' : '<span class="chat__noimg"></span>') +
            '<span><b>' + esc(p.name) + '</b><em>' + esc(p.price || 'Liên hệ báo giá') + '</em></span></a>';
        }).join('') + '</div>';
      }
      if (m.sources && m.sources.length) {
        var links = m.sources.filter(function (s) { return s.url && s.type !== 'product' && s.type !== 'combo'; }).slice(0, 3);
        if (links.length) html += '<div class="chat__src">Xem thêm: ' + links.map(function (s) { return '<a href="' + esc(s.url) + '">' + esc(s.title) + '</a>'; }).join(' · ') + '</div>';
      }
      if (m.role !== 'user' && m.answered === false) html += '<a class="chat__zalo" href="' + esc(zalo) + '" target="_blank" rel="noopener">Hỏi trực tiếp qua Zalo</a>';
      el.innerHTML = html;
      log.appendChild(el);
      log.scrollTop = log.scrollHeight;
      return el;
    }
    function renderAll() {
      log.innerHTML = '';
      bubble({ role: 'bot', content: cfg.greeting || 'Chào bạn! Bạn cần tư vấn dụng cụ gì?' });
      st.msgs.forEach(bubble);
      chips.innerHTML = st.msgs.length ? '' : SUGGEST.map(function (s) { return '<button type="button">' + esc(s) + '</button>'; }).join('');
    }
    function send(q) {
      q = String(q || '').trim(); if (!q || busy) return;
      busy = true; chips.innerHTML = '';
      var me = { role: 'user', content: q }; st.msgs.push(me); bubble(me);
      var wait = document.createElement('div'); wait.className = 'chat__msg chat__msg--bot'; wait.innerHTML = '<div class="chat__bubble chat__typing"><i></i><i></i><i></i></div>';
      log.appendChild(wait); log.scrollTop = log.scrollHeight;
      var history = st.msgs.slice(-7, -1).map(function (m) { return { role: m.role, content: m.content }; });
      fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: q, history: history, session: st.session }) })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          wait.remove();
          var m = res.ok ? { role: 'assistant', content: res.j.reply, products: res.j.products, sources: res.j.sources, answered: res.j.answered }
            : { role: 'assistant', content: res.j.error || 'Có lỗi, bạn thử lại sau nhé.', answered: false };
          st.msgs.push(m); bubble(m); save(st);
        })
        .catch(function () { wait.remove(); var m = { role: 'assistant', content: 'Mất kết nối. Bạn thử lại hoặc nhắn Zalo ' + cfg.phone + ' nhé.', answered: false }; st.msgs.push(m); bubble(m); })
        .then(function () { busy = false; input.focus(); });
    }
    function open(v) {
      box.hidden = !v; btn.setAttribute('aria-expanded', String(v)); document.documentElement.classList.toggle('chat-open', v);
      if (v) {
        if (!log.childElementCount) renderAll();
        requestAnimationFrame(function () { box.classList.add('is-on'); });
        setTimeout(function () { input.focus(); }, 200);
        if (window.BBV && BBV.lenis) BBV.lenis.stop();
      } else {
        box.classList.remove('is-on');
        if (window.BBV && BBV.lenis) BBV.lenis.start();
        btn.focus();
      }
    }
    btn.addEventListener('click', function () { open(box.hidden); });
    box.querySelector('.chat__x').addEventListener('click', function () { open(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !box.hidden) open(false); });
    form.addEventListener('submit', function (e) { e.preventDefault(); var q = input.value; input.value = ''; send(q); });
    chips.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) send(b.textContent); });
    // Lenis chặn cuộn bánh xe: cho phép cuộn bên trong khung chat.
    log.setAttribute('data-lenis-prevent', '');
    // Trang sản phẩm có thể mở chat kèm câu hỏi: document.dispatchEvent(new CustomEvent('bbv:ask', {detail: '...'}))
    document.addEventListener('bbv:ask', function (e) { open(true); if (e.detail) send(e.detail); });
    if (st.msgs.length) btn.classList.add('has-history');
  }
})();
