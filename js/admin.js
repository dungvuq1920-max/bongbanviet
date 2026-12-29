/* Admin BÓNG BÀN VIỆT — lõi + các màn hình quản lý dữ liệu cửa hàng */
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const A = window.ADM = { views: {}, data: {}, $, $$ };

  /* ───────── Helpers ───────── */
  const esc = A.esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const priceNum = A.priceNum = (p) => Number(String(p ?? '').replace(/[^\d]/g, '')) || 0;
  const fmtPrice = A.fmtPrice = (p) => { const n = priceNum(p); return n ? n.toLocaleString('vi-VN') + '₫' : ''; };
  const priceText = A.priceText = (p) => { const n = priceNum(p); return n ? n.toLocaleString('vi-VN') : ''; };
  const slugify = A.slugify = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const norm = A.norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
  const fmtDate = A.fmtDate = (s) => { if (!s) return ''; const d = new Date(String(s).replace(' ', 'T') + (String(s).length <= 19 && !/Z|\+/.test(s) ? 'Z' : '')); return isNaN(d) ? s : d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }); };
  const ICON = {
    home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    box: '<path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8"/>',
    combo: '<circle cx="8" cy="9" r="5"/><path d="M11.5 12.5l5 5"/><circle cx="18" cy="6" r="2"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5M8 7h7"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
    truck: '<path d="M3 6h11v10H3zM14 9h4l3 3v4h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8zM7.5 8.5h.01"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 10h8M8 13h5"/>',
    wand: '<path d="M4 20L15 9M14 4v3M19 9h-3M17.5 5.5l-2 2M18 14l1 2 2 1-2 1-1 2-1-2-2-1 2-1z"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
    download: '<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
  };
  const icon = A.icon = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n] || ''}</svg>`;

  /* ───────── API & auth ───────── */
  const tokenKey = 'adminToken';
  A.token = () => sessionStorage.getItem(tokenKey) || '';
  A.api = async function (url, { method = 'GET', body, form } = {}) {
    const headers = {};
    const t = A.token(); if (t) headers['x-admin-token'] = t;
    let payload;
    if (form) payload = form;
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(url, { method, headers, body: payload, cache: 'no-store' });
    if (res.status === 401 && !url.startsWith('/api/admin/login')) { showLogin(); throw new Error('Phiên đăng nhập đã hết, vui lòng đăng nhập lại'); }
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.blob();
    if (!res.ok) throw new Error((data && data.error) || `Lỗi ${res.status}`);
    return data;
  };

  function showLogin() {
    sessionStorage.removeItem(tokenKey);
    $('#app').hidden = true; $('#login').hidden = false;
    setTimeout(() => $('#loginPass').focus(), 50);
  }
  async function boot() {
    try {
      await A.api('/api/admin/verify');
      $('#login').hidden = true; $('#app').hidden = false;
      await loadData();
      route();
    } catch { showLogin(); }
  }
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#loginErr'); err.textContent = '';
    try {
      const r = await A.api('/api/admin/login', { method: 'POST', body: { password: $('#loginPass').value } });
      sessionStorage.setItem(tokenKey, r.token);
      $('#loginPass').value = '';
      boot();
      if (r.firstLogin) setTimeout(() => toast('Bạn đang dùng mật khẩu mặc định. Vào Tài khoản để đổi ngay.', true), 600);
    } catch (ex) { err.textContent = ex.message; }
  });
  $('#logoutBtn').addEventListener('click', async () => {
    try { await A.api('/api/admin/logout', { method: 'POST' }); } catch { /* bỏ qua */ }
    showLogin();
  });
  window.addEventListener('message', (e) => { if (e.origin === location.origin && e.data && e.data.type === 'bbv-admin-401') showLogin(); });

  /* ───────── UI primitives ───────── */
  let toastT;
  const toast = A.toast = (msg, err = false) => {
    const t = $('#toast'); t.textContent = msg; t.classList.toggle('is-err', !!err); t.classList.add('is-on');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('is-on'), err ? 5000 : 2800);
  };
  A.confirm = (title, text, yes = 'Đồng ý', danger = false) => new Promise((resolve) => {
    const d = $('#dlg'); $('#dlgTitle').textContent = title; $('#dlgText').textContent = text;
    const y = $('#dlgYes'); y.textContent = yes; y.className = 'btn ' + (danger ? 'btn--danger' : 'btn--primary');
    const done = (v) => { d.close(); y.onclick = $('#dlgNo').onclick = null; resolve(v); };
    y.onclick = () => done(true); $('#dlgNo').onclick = () => done(false);
    d.oncancel = (e) => { e.preventDefault(); done(false); };
    d.showModal(); y.focus();
  });
  A.busy = (btn, on, label) => { if (!btn) return; if (on) { btn.dataset.label = btn.innerHTML; btn.disabled = true; btn.textContent = label || 'Đang lưu…'; } else { btn.disabled = false; if (btn.dataset.label) btn.innerHTML = btn.dataset.label; } };

  /* Upload ảnh sản phẩm: trả về mảng đường dẫn */
  A.pickImages = (multiple = true) => new Promise((resolve) => {
    const inp = $('#filePick'); inp.multiple = multiple; inp.value = '';
    inp.onchange = () => resolve([...inp.files]); inp.click();
  });
  A.upload = async (files) => {
    const out = [];
    for (const f of files) {
      if (!/^image\//.test(f.type)) { toast(`${f.name} không phải ảnh`, true); continue; }
      if (f.size > 10 * 1024 * 1024) { toast(`${f.name} lớn hơn 10MB`, true); continue; }
      const fd = new FormData(); fd.append('image', f);
      const r = await A.api('/api/upload', { method: 'POST', form: fd });
      out.push(r.path);
    }
    return out;
  };

  /* Drawer */
  let drawerDirty = false, drawerOnClose = null;
  A.drawer = {
    open({ title, html, foot, viewUrl, onClose }) {
      $('#drawerTitle').textContent = title;
      $('#drawerBody').innerHTML = html; $('#drawerFoot').innerHTML = foot || '';
      const v = $('#drawerView'); v.hidden = !viewUrl; if (viewUrl) v.href = viewUrl;
      const d = $('#drawer'), s = $('#scrim');
      d.hidden = false; s.hidden = false;
      requestAnimationFrame(() => { d.classList.add('is-on'); s.classList.add('is-on'); });
      drawerDirty = false; drawerOnClose = onClose || null;
      $('#drawerBody').scrollTop = 0;
      setTimeout(() => { const f = $('#drawerBody [autofocus]'); if (f) f.focus(); }, 320);
      return $('#drawerBody');
    },
    async close(force) {
      if (!force && drawerDirty && !(await A.confirm('Bỏ thay đổi?', 'Bạn có thay đổi chưa lưu. Đóng sẽ mất các thay đổi này.', 'Bỏ thay đổi', true))) return false;
      const d = $('#drawer'), s = $('#scrim');
      d.classList.remove('is-on'); s.classList.remove('is-on');
      setTimeout(() => { d.hidden = true; s.hidden = true; $('#drawerBody').innerHTML = ''; }, 330);
      drawerDirty = false; if (drawerOnClose) drawerOnClose();
      return true;
    },
    dirty() { drawerDirty = true; },
    clean() { drawerDirty = false; },
    get body() { return $('#drawerBody'); },
    get foot() { return $('#drawerFoot'); },
  };
  $('#drawerClose').addEventListener('click', () => A.drawer.close());
  $('#scrim').addEventListener('click', () => A.drawer.close());
  $('#drawerBody').addEventListener('input', () => A.drawer.dirty());
  $('#drawerBody').addEventListener('submit', (e) => e.preventDefault());
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#drawer').hidden && !$('#dlg').open) A.drawer.close();
    if ((e.ctrlKey || e.metaKey) && e.key === 's' && !$('#drawer').hidden) { e.preventDefault(); const b = $('#drawerFoot [data-save]'); if (b) b.click(); }
  });
  window.addEventListener('beforeunload', (e) => { if (drawerDirty) { e.preventDefault(); e.returnValue = ''; } });

  /* Image list manager (kéo thả sắp xếp, xoá, thêm) */
  A.imageManager = function (root, images, { onChange } = {}) {
    let list = [...images];
    function render() {
      root.innerHTML = `<div class="imgs">${list.map((src, i) => `<div class="imgs__item" draggable="true" data-i="${i}"><img src="${esc(src)}" alt="" loading="lazy"><button type="button" class="imgs__del" data-del="${i}" aria-label="Xoá ảnh">×</button></div>`).join('')}
        <button type="button" class="imgs__add" data-add>${icon('upload')}<span>Thêm ảnh<br><small>hoặc kéo thả vào đây</small></span></button></div>`;
    }
    function changed() { render(); A.drawer.dirty(); if (onChange) onChange(list); }
    root.addEventListener('click', async (e) => {
      const del = e.target.closest('[data-del]');
      if (del) { list.splice(+del.dataset.del, 1); changed(); return; }
      if (e.target.closest('[data-add]')) {
        const files = await A.pickImages(true); if (!files.length) return;
        toast('Đang tải ảnh lên…');
        try { list = list.concat(await A.upload(files)); changed(); toast('Đã thêm ' + files.length + ' ảnh'); } catch (ex) { toast(ex.message, true); }
      }
    });
    let dragI = null;
    root.addEventListener('dragstart', (e) => { const it = e.target.closest('.imgs__item'); if (!it) return; dragI = +it.dataset.i; it.classList.add('is-drag'); e.dataTransfer.effectAllowed = 'move'; });
    root.addEventListener('dragend', () => { dragI = null; $$('.is-drag,.is-over', root).forEach(x => x.classList.remove('is-drag', 'is-over')); });
    root.addEventListener('dragover', (e) => { e.preventDefault(); $$('.is-over', root).forEach(x => x.classList.remove('is-over')); const t = e.target.closest('.imgs__item,.imgs__add'); if (t) t.classList.add('is-over'); });
    root.addEventListener('drop', async (e) => {
      e.preventDefault();
      if (e.dataTransfer.files && e.dataTransfer.files.length) {
        toast('Đang tải ảnh lên…');
        try { list = list.concat(await A.upload([...e.dataTransfer.files])); changed(); } catch (ex) { toast(ex.message, true); }
        return;
      }
      const t = e.target.closest('.imgs__item'); if (dragI === null || !t) return;
      const to = +t.dataset.i; const [m] = list.splice(dragI, 1); list.splice(to, 0, m); changed();
    });
    render();
    return { get: () => list.slice(), set: (l) => { list = [...l]; render(); } };
  };

  /* ───────── Data ───────── */
  A.CATS = [
    ['cot-vot', 'Cốt vợt'], ['mat-vot', 'Mặt vợt'], ['bong', 'Bóng'], ['ban', 'Bàn'], ['do-thi-dau', 'Đồ thi đấu'], ['do-cu', 'Đồ cũ'],
  ];
  A.LEVELS = { beginner: 'Mới bắt đầu', intermediate: 'Trung cấp', advanced: 'Nâng cao', pro: 'Chuyên nghiệp' };
  A.catLabel = (s) => (A.CATS.find(c => c[0] === s) || [s, s || '—'])[1];
  /* ───────── Bảng giá đại lý ghép với sản phẩm ─────────
     Bảng giá vẫn nằm trong file Excel; mỗi sản phẩm / phiên bản được nối với một dòng:
     tự nối theo tên (cùng hãng), hoặc nối tay — lưu ở settings.price_links = { "<id>" | "<id>::<phiên bản>": { r: số dòng, n: tên dòng } | 0 }. */
  const plKey = (t) => norm(t).replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(cot vot|mat vot|ban|bong|gai ngan|gai dai|gai trung|unrex|tibhar|butterfly|yinhe|germany)\b/g, ' ').replace(/\s+/g, ' ').trim();
  function plAliases(name) {
    const parts = String(name).split('/').map(x => x.trim()).filter(Boolean);
    const out = [name, ...parts];
    const fw = (parts[0] || '').split(/\s+/), lw = (parts[parts.length - 1] || '').split(/\s+/);
    parts.forEach((part, i) => {
      if (i > 0) for (let n = 1; n <= fw.length; n++) out.push(fw.slice(0, n).join(' ') + ' ' + part);
      if (i < parts.length - 1) for (let n = 1; n < lw.length; n++) out.push(part + ' ' + lw.slice(-n).join(' '));
    });
    return out.map(plKey).filter(Boolean);
  }
  A.loadPrices = async (force) => {
    if (A.data.priceRows && !force) return;
    const [pl, ln] = await Promise.all([A.api('/api/price-list').catch(() => ({ rows: [] })), A.api('/api/settings/price_links').catch(() => ({}))]);
    A.data.priceAll = pl.rows || [];
    A.data.priceRows = A.data.priceAll.filter(r => !r.isHeader);
    try { A.data.priceLinks = JSON.parse((ln && ln.value) || '{}') || {}; } catch (e) { A.data.priceLinks = {}; }
    const idx = A.data.priceIndex = new Map();
    A.data.priceRows.forEach(r => plAliases(r.name).forEach((k, i) => { const key = norm(r.brand) + '|' + k; if (!idx.has(key) || i === 0) idx.set(key, r); }));
  };
  function priceRowFor(p, vname) {
    const link = (A.data.priceLinks || {})[p.id + (vname ? '::' + vname : '')];
    if (link === 0) return null;
    if (link) return A.data.priceRows.find(r => r.rowNum === link.r && r.name === link.n) || A.data.priceRows.find(r => r.name === link.n) || null;
    if (!p.brand_slug) return null;
    const b = norm(A.data.brandLabel[p.brand_slug] || p.brand_slug) + '|';
    for (const k of vname ? [plKey(p.name + ' ' + vname), plKey(vname)] : [plKey(p.name)]) { const r = k && A.data.priceIndex.get(b + k); if (r) return r; }
    return null;
  }
  // [{ name: tên phiên bản ('' = cả sản phẩm), price: giá web, row: dòng bảng giá | null }]
  A.dealerFor = (p) => {
    if (!A.data.priceRows) return [];
    const base = priceRowFor(p);
    const vs = (p.variants || []).filter(v => v.name);
    return vs.length ? vs.map(v => ({ name: v.name, price: priceNum(v.price) || priceNum(p.price), row: priceRowFor(p, v.name) || base })) : [{ name: '', price: priceNum(p.price), row: base }];
  };
  A.setPriceLink = async (p, vname, row) => {
    A.data.priceLinks[p.id + (vname ? '::' + vname : '')] = row ? { r: row.rowNum, n: row.name } : 0;
    await A.api('/api/settings/price_links', { method: 'PUT', body: { value: JSON.stringify(A.data.priceLinks) } });
  };
  A.download = async (url, fallback) => {
    const res = await fetch(url, { headers: { 'x-admin-token': A.token() }, cache: 'no-store' });
    if (!res.ok) throw new Error('Không xuất được dữ liệu (lỗi ' + res.status + ')');
    const m = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '');
    const a = document.createElement('a'); a.href = URL.createObjectURL(await res.blob()); a.download = m ? m[1] : fallback;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  const exportButtons = `<button class="btn" data-export="xlsx" title="File Excel để xem, lọc, in">${icon('download')}Xuất Excel</button><button class="btn" data-export="json" title="Toàn bộ sản phẩm, combo, bài viết — dùng để khôi phục">${icon('download')}Sao lưu JSON</button>`;
  function bindExport(root) {
    $$('[data-export]', root).forEach(b => b.onclick = async () => {
      A.busy(b, true);
      try { await A.download('/api/admin/export?format=' + b.dataset.export, 'bongbanviet-sao-luu.' + b.dataset.export); toast('Đã tải file sao lưu'); } catch (ex) { toast(ex.message, true); }
      A.busy(b, false);
    });
  }
  const shopTabs = (on) => `<div class="tabs" role="tablist"><a class="tab${on === 'products' ? ' is-on' : ''}" role="tab" href="#/products">Sản phẩm trên web</a><a class="tab${on === 'prices' ? ' is-on' : ''}" role="tab" href="#/prices">Bảng giá đại lý</a></div>`;

  async function loadData() {
    const [products, combos, articles, brands] = await Promise.all([
      A.api('/api/products?limit=500&sort=newest'), A.api('/api/combos'), A.api('/api/articles?limit=500'), A.api('/api/brands'),
    ]);
    Object.assign(A.data, { products, combos, articles, brands });
    A.data.brandLabel = Object.fromEntries(brands.map(b => [b.slug, b.label]));
    renderNav();
  }
  A.reload = async (what) => {
    if (!what || what === 'products') A.data.products = await A.api('/api/products?limit=500&sort=newest');
    if (!what || what === 'combos') A.data.combos = await A.api('/api/combos');
    if (!what || what === 'articles') A.data.articles = await A.api('/api/articles?limit=500');
    renderNav();
  };

  /* ───────── Router ───────── */
  const NAV = [
    [null, [['dashboard', 'Tổng quan', 'home']]],
    ['Cửa hàng', [['products', 'Sản phẩm & bảng giá', 'box', () => A.data.products?.length], ['combos', 'Combo vợt', 'combo', () => A.data.combos?.length], ['articles', 'Tin tức, kiến thức', 'book', () => A.data.articles?.length], ['banners', 'Banner & ảnh bìa', 'image']]],
    ['Bán hàng', [['orders', 'Đơn hàng & kho', 'truck']]],
    ['Trợ lý tư vấn', [['chatbot', 'Chatbot', 'chat', () => A.data.chatOpen ? { dot: A.data.chatOpen } : null]]],
    ['Công cụ', [['images', 'Chuẩn hoá ảnh', 'wand'], ['import', 'Nhập & xuất dữ liệu', 'upload'], ['account', 'Tài khoản', 'key']]],
  ];
  function renderNav() {
    let cur = (location.hash.replace(/^#\/?/, '').split('/')[0]) || 'dashboard';
    if (cur === 'prices') cur = 'products';
    $('#nav').innerHTML = NAV.map(([g, items]) => (g ? `<div class="sb__group">${g}</div>` : '') + items.map(([k, label, ic, count]) => {
      const c = count ? count() : null;
      const badge = c && typeof c === 'object' ? `<span class="sb__dot">${c.dot}</span>` : (c ? `<span class="sb__count">${c}</span>` : '');
      return `<a class="sb__link${k === cur ? ' is-active' : ''}" href="#/${k}">${icon(ic)}${label}${badge}</a>`;
    }).join('')).join('');
  }
  let currentView = null;
  async function route() {
    if ($('#app').hidden) return;
    const [name, ...params] = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('/');
    const v = A.views[name] || A.views.dashboard;
    if (!$('#drawer').hidden) await A.drawer.close(true);
    if (currentView && currentView.destroy) currentView.destroy();
    currentView = v;
    $('#title').textContent = v.title; $('#subtitle').textContent = v.subtitle || ''; $('#actions').innerHTML = '';
    document.title = v.title + ' | Quản trị BÓNG BÀN VIỆT';
    const view = $('#view'); view.className = 'view' + (v.flush ? ' view--flush' : ''); view.innerHTML = '<div class="skel"></div>';
    renderNav();
    $('#sb').classList.remove('is-open');
    try { await v.render(view, params.map(decodeURIComponent)); } catch (e) { view.innerHTML = `<div class="empty"><b>Không tải được trang</b>${esc(e.message)}</div>`; }
  }
  A.route = route;
  window.addEventListener('hashchange', route);
  $('#menuBtn').addEventListener('click', () => $('#sb').classList.toggle('is-open'));
  A.setActions = (html) => { $('#actions').innerHTML = html; return $('#actions'); };

  /* ═════════ Tổng quan ═════════ */
  A.views.dashboard = {
    title: 'Tổng quan',
    async render(view) {
      const P = A.data.products, C = A.data.combos;
      const [orders, chat, img] = await Promise.all([
        A.api('/api/orders?limit=1000').catch(() => []),
        A.api('/api/admin/chatbot/stats').catch(() => null),
        A.api('/api/admin/images/status').catch(() => []),
      ]);
      const pending = orders.filter(o => o.status === 'pending' || o.status === 'printed').length;
      const month = new Date().toISOString().slice(0, 7);
      const monthOrders = orders.filter(o => String(o.order_date || o.created_at || '').startsWith(month));
      const revenue = monthOrders.filter(o => o.status !== 'returned').reduce((s, o) => s + (Number(o.total_amount) || 0), 0);
      const noImg = P.filter(p => !p.images.length).length;
      const noDesc = P.filter(p => !String(p.description || '').trim()).length;
      const noPrice = P.filter(p => !priceNum(p.price) && !(p.variants || []).some(v => priceNum(v.price))).length;
      const out = P.filter(p => !p.in_stock).length;
      const notStd = img.filter(r => r.images && !r.standardized).length;
      const open = chat ? (chat.logs.open || 0) : 0;
      A.data.chatOpen = open; renderNav();
      const byCat = A.CATS.map(([k, l]) => [l, P.filter(p => p.category_slug === k).length]).filter(r => r[1]);
      const max = Math.max(1, ...byCat.map(r => r[1]));
      const todo = [
        [noImg, 'Sản phẩm chưa có ảnh', '#/products/all/no-image'],
        [noPrice, 'Sản phẩm chưa có giá (hiện "Liên hệ báo giá")', '#/products/all/no-price'],
        [noDesc, 'Sản phẩm chưa có mô tả (chatbot sẽ trả lời kém)', '#/products/all/no-desc'],
        [notStd, 'Sản phẩm có ảnh chưa chuẩn hoá', '#/images'],
        [open, 'Câu hỏi khách mà chatbot chưa trả lời được', '#/chatbot/questions'],
      ];
      view.innerHTML = `
        <div class="score">
          <a class="score__cell" href="#/products"><div class="score__n">${P.length}</div><div class="score__l">Sản phẩm · ${out} tạm hết</div></a>
          <a class="score__cell" href="#/combos"><div class="score__n">${C.length}</div><div class="score__l">Combo vợt</div></a>
          <a class="score__cell" href="#/articles"><div class="score__n">${A.data.articles.length}</div><div class="score__l">Bài kiến thức</div></a>
          <a class="score__cell${pending ? ' is-alert' : ''}" href="#/orders"><div class="score__n">${pending}</div><div class="score__l">Đơn chờ xử lý</div></a>
          <a class="score__cell" href="#/orders"><div class="score__n">${(revenue / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}<small style="font-size:18px">tr</small></div><div class="score__l">Doanh thu tháng này · ${monthOrders.length} đơn</div></a>
        </div>
        <div class="cards">
          <section class="card"><h2>Việc cần làm</h2><p class="sub">Dữ liệu càng đủ, website và chatbot càng tư vấn tốt.</p>
            <div class="todo">${todo.map(([n, l, h]) => `<a href="${h}"><span class="n${n ? '' : ' zero'}">${n}</span><b>${l}</b></a>`).join('')}</div></section>
          <section class="card"><h2>Sản phẩm theo danh mục</h2><p class="sub">Bấm vào danh mục để xem danh sách.</p>
            <div class="bars">${byCat.map(([l, n]) => `<div class="bar"><span>${l}</span><i style="width:${Math.round(n / max * 100)}%"></i><span>${n}</span></div>`).join('')}</div></section>
          <section class="card"><h2>Trợ lý tư vấn</h2>
            ${chat ? `<p class="sub">${chat.logs.week || 0} câu hỏi trong 7 ngày · kho tri thức ${Object.values(chat.knowledge).reduce((a, b) => a + b, 0)} mục</p>` : ''}
            <div id="dashChat"></div><p style="margin:14px 0 0"><a class="btn btn--sm" href="#/chatbot">Mở cài đặt chatbot</a></p></section>
        </div>`;
      A.api('/api/admin/chatbot/config').then(c => {
        const ready = c.enabled === '1' && (c.provider === 'openai' ? c.has_key_openai && c.model_openai : c.has_key_anthropic);
        $('#dashChat', view).innerHTML = ready
          ? `<div class="status-line ok">Đang bật, trả lời bằng ${c.provider === 'openai' ? 'OpenAI ' + esc(c.model_openai) : esc(c.model_claude)}.</div>`
          : `<div class="status-line">${c.enabled !== '1' ? 'Chatbot đang tắt trên website.' : 'Chưa có API key: bot chỉ liệt kê kết quả tìm được trong dữ liệu.'}</div>`;
      }).catch(() => {});
    },
  };

  /* ═════════ Sản phẩm ═════════ */
  const FILTERS = { 'no-image': 'Chưa có ảnh', 'no-price': 'Chưa có giá', 'no-dealer': 'Chưa có giá đại lý', 'diff': 'Giá web khác bảng giá', 'no-desc': 'Chưa có mô tả', 'out': 'Tạm hết hàng', 'featured': 'Nổi bật' };
  A.views.products = {
    title: 'Sản phẩm & bảng giá',
    subtitle: 'Thông tin sản phẩm trên web kèm giá đại lý. Giá đại lý chỉ admin xem được.',
    async render(view, [cat = 'all', filter = '']) {
      const acts = A.setActions(`${exportButtons}<button class="btn btn--primary" id="addProduct">${icon('plus')}Thêm sản phẩm</button>`);
      acts.querySelector('#addProduct').onclick = () => editProduct(null, cat !== 'all' ? cat : 'cot-vot');
      bindExport(acts);
      await A.loadPrices();
      const P = A.data.products;
      const dealer = new Map(P.map(p => [p.id, A.dealerFor(p)]));
      const counts = Object.fromEntries(A.CATS.map(([k]) => [k, P.filter(p => p.category_slug === k).length]));
      view.innerHTML = `${shopTabs('products')}
        <div class="toolbar">
          <div class="chips" id="catChips">${[['all', 'Tất cả', P.length], ...A.CATS.map(([k, l]) => [k, l, counts[k]])].filter(c => c[0] === 'all' || c[2]).map(([k, l, n]) => `<button class="chip${k === cat ? ' is-on' : ''}" data-cat="${k}">${l}<b>${n}</b></button>`).join('')}</div>
        </div>
        <div class="toolbar">
          <label class="search">${icon('search')}<span class="sr-only">Tìm sản phẩm</span><input class="inp" id="pq" type="search" placeholder="Tìm theo tên, mã, hãng…" autocomplete="off"></label>
          <select class="inp" id="pbrand" style="width:auto"><option value="">Mọi hãng</option>${A.data.brands.map(b => `<option value="${esc(b.slug)}">${esc(b.label)}</option>`).join('')}</select>
          <select class="inp" id="pfilter" style="width:auto"><option value="">Mọi trạng thái</option>${Object.entries(FILTERS).map(([k, l]) => `<option value="${k}"${k === filter ? ' selected' : ''}>${l}</option>`).join('')}</select>
          <span class="spacer"></span><span class="muted small" id="pcount"></span>
        </div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th style="width:62px"></th><th>Sản phẩm</th><th class="hide-sm">Danh mục</th><th class="num">Giá bán</th><th class="num">Giá đại lý</th><th>Trạng thái</th><th class="hide-sm nowrap">Cập nhật</th></tr></thead><tbody id="ptbody"></tbody></table></div>`;
      $('#catChips', view).onclick = (e) => { const b = e.target.closest('[data-cat]'); if (b) location.hash = '#/products/' + b.dataset.cat + (filter ? '/' + filter : ''); };
      const draw = () => {
        const q = norm($('#pq', view).value.trim()), br = $('#pbrand', view).value, f = $('#pfilter', view).value;
        const rows = P.filter(p => (cat === 'all' || p.category_slug === cat) && (!br || p.brand_slug === br) &&
          (!q || norm([p.name, p.slug, p.brand_slug, p.badge].join(' ')).includes(q)) &&
          (!f || (f === 'no-image' && !p.images.length) || (f === 'no-price' && !priceNum(p.price) && !(p.variants || []).some(v => priceNum(v.price))) ||
            (f === 'no-dealer' && !dealer.get(p.id).some(d => d.row && d.row.dealer)) || (f === 'diff' && dealer.get(p.id).some(d => d.row && d.row.retail && d.price && d.row.retail !== d.price)) ||
            (f === 'no-desc' && !String(p.description || '').trim()) || (f === 'out' && !p.in_stock) || (f === 'featured' && p.featured)));
        $('#pcount', view).textContent = rows.length + ' sản phẩm';
        $('#ptbody', view).innerHTML = rows.length ? rows.map(p => {
          const price = fmtPrice(p.price) || ((p.variants || []).length ? 'Từ ' + fmtPrice(Math.min(...p.variants.map(v => priceNum(v.price)).filter(Boolean))) : '');
          const dl = dealer.get(p.id).filter(d => d.row && d.row.dealer), dmin = dl.length ? Math.min(...dl.map(d => d.row.dealer)) : 0;
          const dmax = dl.length ? Math.max(...dl.map(d => d.row.dealer)) : 0, dref = dl.find(d => d.row.dealer === dmin);
          const off = dref && dref.price ? Math.round((1 - dmin / dref.price) * 100) : null;
          const dealerCell = dmin ? `${dmin !== dmax ? 'Từ ' : ''}${fmtPrice(dmin)}${off !== null ? `<div class="cell-sub">${off >= 0 ? 'Chiết khấu ' + off + '%' : 'Cao hơn giá bán'}</div>` : ''}` : '<span class="muted">—</span>';
          return `<tr data-id="${esc(p.id)}">
            <td>${p.images[0] ? `<img class="thumb" src="${esc(p.images[0])}" alt="" loading="lazy">` : '<div class="thumb thumb--empty">Chưa có</div>'}</td>
            <td><div class="cell-title">${esc(p.name)}</div><div class="cell-sub">${esc(A.data.brandLabel[p.brand_slug] || '')}${(p.variants || []).length ? ` · ${p.variants.length} phiên bản` : ''}</div></td>
            <td class="hide-sm">${esc(A.catLabel(p.category_slug))}</td>
            <td class="num">${price && price !== 'Từ ' ? `<span class="price">${price}</span>` : '<span class="muted">Liên hệ</span>'}</td>
            <td class="num">${dealerCell}</td>
            <td><div class="row" style="gap:4px">${p.in_stock ? '' : '<span class="tag tag--off">Tạm hết</span>'}${p.featured ? '<span class="tag tag--blue">Nổi bật</span>' : ''}${p.condition === 'used' ? '<span class="tag tag--warn">Đồ cũ</span>' : ''}${p.badge ? `<span class="tag">${esc(p.badge)}</span>` : ''}${p.in_stock && !p.featured && !p.badge ? '<span class="tag tag--ok">Đang bán</span>' : ''}</div></td>
            <td class="hide-sm nowrap muted small">${fmtDate(p.updated_at)}</td></tr>`;
        }).join('') : `<tr><td colspan="7"><div class="empty"><b>Không có sản phẩm khớp</b>Thử bỏ bớt bộ lọc.</div></td></tr>`;
      };
      ['input', 'change'].forEach(ev => view.addEventListener(ev, (e) => { if (e.target.matches('#pq,#pbrand,#pfilter')) draw(); }));
      $('#ptbody', view).onclick = (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) editProduct(P.find(p => p.id === tr.dataset.id)); };
      draw();
      $('#pq', view).focus();
    },
  };

  const SPEC_HINTS = ['Tốc độ', 'Kiểm soát', 'Độ xoáy', 'Độ cứng', 'Trọng lượng', 'Số lớp', 'Độ dày', 'Cấu trúc', 'Xuất xứ'];
  function kvRow(k = '', v = '') {
    return `<div class="kv__row"><input class="inp" data-k placeholder="Tên thông số" value="${esc(k)}"><input class="inp" data-v placeholder="Giá trị, vd 9.5/10" value="${esc(v)}"><button type="button" class="icon-btn" data-rm aria-label="Xoá dòng">${icon('x')}</button></div>`;
  }
  function readKv(root) {
    const o = {};
    $$('.kv__row', root).forEach(r => { const k = $('[data-k]', r).value.trim(), v = $('[data-v]', r).value.trim(); if (k && v) o[k] = v; });
    return o;
  }
  function specsToText(sp) { return Object.entries(sp || {}).map(([k, v]) => `${k}: ${v}`).join('\n'); }
  function textToSpecs(t) { const o = {}; String(t || '').split('\n').forEach(l => { const i = l.indexOf(':'); if (i > 0) { const k = l.slice(0, i).trim(), v = l.slice(i + 1).trim(); if (k && v) o[k] = v; } }); return o; }
  function variantRow(v = {}, i = 0) {
    return `<div class="var" data-vi="${i}"><div class="var__row">
      <button type="button" class="var__img" data-vimg title="Ảnh phiên bản">${v.image ? `<img src="${esc(v.image)}" alt="">` : 'Ảnh'}</button>
      <input class="inp" data-vname placeholder="Tên phiên bản, vd Đỏ 2.0mm" value="${esc(v.name || '')}">
      <input class="inp" data-vprice placeholder="Giá" inputmode="numeric" value="${esc(priceText(v.price))}">
      <div class="color-in"><input type="color" data-vcolorcode value="${esc(/^#[0-9a-f]{6}$/i.test(v.color_code || '') ? v.color_code : '#d62b2b')}" ${v.color_code ? '' : 'data-unset'}><input class="inp" data-vcolor placeholder="Màu" value="${esc(v.color || '')}"></div>
      <button type="button" class="icon-btn" data-vrm aria-label="Xoá phiên bản">${icon('x')}</button></div>
      <details style="margin:4px 0 0 62px"><summary class="small muted" style="cursor:pointer">Mô tả & thông số riêng của phiên bản</summary>
        <div class="grid2" style="margin-top:8px"><label class="field"><span>Mô tả riêng</span><textarea class="inp" data-vdesc rows="4">${esc(v.desc || '')}</textarea></label>
        <label class="field"><span>Thông số riêng (mỗi dòng "Tên: giá trị")</span><textarea class="inp mono" data-vspecs rows="4">${esc(specsToText(v.specs))}</textarea></label></div></details></div>`;
  }

  async function editProduct(p, defaultCat) {
    const isNew = !p;
    p = p ? JSON.parse(JSON.stringify(p)) : { name: '', category_slug: defaultCat, brand_slug: '', images: [], variants: [], specs: {}, in_stock: true, featured: false, condition: 'new', price: '', badge: '', sort_order: 0, description: '' };
    let variants = (p.variants || []).map(v => ({ ...v }));
    const body = A.drawer.open({
      title: isNew ? 'Thêm sản phẩm' : p.name,
      viewUrl: isNew ? '' : (window.location.origin + productUrl(p)),
      html: `
        <div class="sect"><div class="pv"><img class="pv__img" id="pvImg" alt=""><div><div class="pv__brand" id="pvBrand"></div><div class="pv__name" id="pvName"></div><div class="pv__price" id="pvPrice"></div></div></div></div>
        <div class="sect"><h3>Thông tin chính</h3>
          <label class="field"><span>Tên sản phẩm *</span><input class="inp" name="name" required value="${esc(p.name)}" autofocus></label>
          <div class="grid2">
            <label class="field"><span>Danh mục *</span><select class="inp" name="category_slug">${A.CATS.map(([k, l]) => `<option value="${k}"${k === p.category_slug ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
            <label class="field"><span>Hãng</span><select class="inp" name="brand_slug"><option value="">— Không chọn —</option>${A.data.brands.map(b => `<option value="${esc(b.slug)}"${b.slug === p.brand_slug ? ' selected' : ''}>${esc(b.label)}</option>`).join('')}</select></label>
          </div>
          <div class="grid2" id="gearRow">
            <label class="field"><span>Nhóm đồ thi đấu</span><select class="inp" name="gear_subcategory"><option value="">—</option><option value="giay"${p.gear_subcategory === 'giay' ? ' selected' : ''}>Giày</option><option value="trang-phuc-phu-kien"${p.gear_subcategory === 'trang-phuc-phu-kien' ? ' selected' : ''}>Trang phục & phụ kiện</option></select></label>
            <span></span>
          </div>
          <div class="grid2">
            <label class="field"><span>Giá bán (đồng)</span><input class="inp" name="price" inputmode="numeric" placeholder="Để trống = Liên hệ báo giá" value="${esc(priceText(p.price))}"><small>Có phiên bản thì giá theo từng phiên bản.</small></label>
            <label class="field"><span>Nhãn trên thẻ</span><input class="inp" name="badge" list="badgeList" placeholder="vd Khuyên dùng, Gai dài" value="${esc(p.badge || '')}"></label>
          </div>
          <div class="grid3">
            <label class="field"><span>Tình trạng hàng</span><select class="inp" name="condition"><option value="new">Hàng mới</option><option value="used"${p.condition === 'used' ? ' selected' : ''}>Đã qua sử dụng</option></select></label>
            <label class="field"><span>Thứ tự hiển thị</span><input class="inp" name="sort_order" type="number" value="${Number(p.sort_order) || 0}"><small>Số nhỏ hiện trước.</small></label>
            <label class="field"><span>Đường dẫn (slug)</span><input class="inp" name="slug" value="${esc(p.slug || '')}" placeholder="tự tạo từ tên"></label>
          </div>
          <div class="row"><label class="switch"><input type="checkbox" name="in_stock"${p.in_stock ? ' checked' : ''}>Còn hàng</label><label class="switch"><input type="checkbox" name="featured"${p.featured ? ' checked' : ''}>Nổi bật ở trang chủ</label></div>
        </div>
        ${isNew ? '' : '<div class="sect" id="dealerSect"></div>'}
        <div class="sect"><h3>Ảnh sản phẩm <small>Kéo để đổi thứ tự. Ảnh đầu tiên là ảnh chính.</small></h3><div id="imgs"></div></div>
        <div class="sect"><h3>Phiên bản <small>Màu, độ dày, kích cỡ… mỗi phiên bản có giá và ảnh riêng</small></h3><div class="stack" id="vars" style="gap:8px"></div><div><button type="button" class="btn btn--sm" id="addVar">${icon('plus')}Thêm phiên bản</button></div></div>
        <div class="sect"><h3>Thông số kỹ thuật <small>"Tốc độ", "Kiểm soát", "Độ xoáy" dạng 9.5/10 sẽ hiện thành thanh đo trên web</small></h3>
          <div class="kv" id="specs">${Object.entries(p.specs || {}).map(([k, v]) => kvRow(k, v)).join('')}</div>
          <div class="row"><button type="button" class="btn btn--sm" id="addSpec">${icon('plus')}Thêm dòng</button><span class="meter-hint">${SPEC_HINTS.map(h => `<button type="button" class="chip" data-hint="${h}">${h}</button>`).join('')}</span></div></div>
        <div class="sect"><h3>Mô tả <small>Dòng bắt đầu bằng emoji hoặc VIẾT HOA sẽ thành tiêu đề, dòng "•" thành danh sách</small></h3>
          <textarea class="inp" name="description" rows="12">${esc(p.description || '')}</textarea></div>
        <datalist id="badgeList">${[...new Set(A.data.products.map(x => x.badge).filter(Boolean))].map(b => `<option value="${esc(b)}">`).join('')}</datalist>`,
      foot: `${isNew ? '' : `<button type="button" class="btn btn--danger" id="delP">${icon('trash')}Xoá</button><button type="button" class="btn btn--ghost" id="dupP">${icon('copy')}Nhân bản</button>`}
        <span class="spacer"></span><button type="button" class="btn" id="cancelP">Huỷ</button><button type="button" class="btn btn--primary" data-save id="saveP">${isNew ? 'Tạo sản phẩm' : 'Lưu thay đổi'}</button>`,
    });
    const f = (n) => body.querySelector(`[name="${n}"]`);
    const imgs = A.imageManager($('#imgs', body), p.images || [], { onChange: preview });
    function drawVars() { $('#vars', body).innerHTML = variants.map((v, i) => variantRow(v, i)).join('') || '<p class="muted small" style="margin:0">Chưa có phiên bản.</p>'; }
    function collectVars() {
      return $$('.var', body).map((row, i) => {
        const base = variants[i] || {};
        const out = { ...base, name: $('[data-vname]', row).value.trim(), price: priceText($('[data-vprice]', row).value) };
        const color = $('[data-vcolor]', row).value.trim(); const cc = $('[data-vcolorcode]', row);
        if (color) out.color = color; else delete out.color;
        if (!cc.hasAttribute('data-unset')) out.color_code = cc.value; else delete out.color_code;
        const desc = $('[data-vdesc]', row).value.trim(); if (desc) out.desc = desc; else delete out.desc;
        const sp = textToSpecs($('[data-vspecs]', row).value); if (Object.keys(sp).length) out.specs = sp; else delete out.specs;
        return out;
      }).filter(v => v.name);
    }
    function preview() {
      const im = imgs.get()[0] || (collectVars().find(v => v.image) || {}).image;
      const pv = $('#pvImg', body); if (im) { pv.src = im; pv.style.visibility = ''; } else pv.style.visibility = 'hidden';
      $('#pvName', body).textContent = f('name').value || 'Tên sản phẩm';
      $('#pvBrand', body).textContent = [A.catLabel(f('category_slug').value), A.data.brandLabel[f('brand_slug').value]].filter(Boolean).join(' · ');
      const vs = collectVars().map(v => priceNum(v.price)).filter(Boolean);
      $('#pvPrice', body).textContent = priceNum(f('price').value) ? fmtPrice(f('price').value) : vs.length ? 'Từ ' + fmtPrice(Math.min(...vs)) : 'Liên hệ báo giá';
      $('#gearRow', body).hidden = f('category_slug').value !== 'do-thi-dau';
    }
    drawVars(); preview();
    if (!isNew) A.loadPrices().then(drawDealer).catch(() => {});
    function drawDealer() {
      const sect = $('#dealerSect', body); if (!sect) return;
      const list = A.dealerFor(p), rows = A.data.priceRows;
      const brands = [...new Set(rows.map(r => r.brand))];
      const opts = (cur) => `<option value="">— Chưa nối với dòng nào —</option>${brands.map(b => `<optgroup label="${esc(b)}">${rows.filter(r => r.brand === b).map(r => `<option value="${r.rowNum}"${cur && cur.rowNum === r.rowNum ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</optgroup>`).join('')}`;
      sect.innerHTML = `<h3>Giá đại lý <small>Lấy từ bảng giá đại lý, không hiện trên website. Sửa xong bấm ra ngoài ô là lưu.</small></h3>
        <div class="stack" style="gap:8px">${list.map((d, i) => `<div class="row" data-di="${i}" style="gap:8px;flex-wrap:wrap;align-items:center">
          ${d.name ? `<b style="min-width:120px">${esc(d.name)}</b>` : ''}
          <select class="inp" data-dlink style="flex:1;min-width:200px" aria-label="Dòng bảng giá">${opts(d.row)}</select>
          ${d.row ? `<input class="inp" data-dprice inputmode="numeric" style="width:130px;text-align:right" aria-label="Giá đại lý" placeholder="Giá đại lý" value="${d.row.dealer ? d.row.dealer.toLocaleString('vi-VN') : ''}">
            <span class="muted small">Bán lẻ theo bảng: ${d.row.retail ? fmtPrice(d.row.retail) : '—'}${d.price && d.row.retail && d.price !== d.row.retail ? ' · <b style="color:var(--rubber)">khác giá web ' + fmtPrice(d.price) + '</b>' : ''}</span>`
            : `<button type="button" class="btn btn--sm" data-dnew>${icon('plus')}Thêm vào bảng giá</button>`}</div>`).join('')}</div>`;
      sect.onchange = async (e) => {
        const line = e.target.closest('[data-di]'); if (!line) return; const d = list[+line.dataset.di];
        e.stopPropagation();
        try {
          if (e.target.matches('[data-dlink]')) { await A.setPriceLink(p, d.name, rows.find(r => r.rowNum === +e.target.value) || null); toast('Đã nối với bảng giá'); drawDealer(); }
          else if (e.target.matches('[data-dprice]')) { const val = priceNum(e.target.value); await A.api('/api/price-list/' + d.row.rowNum, { method: 'PUT', body: { dealer: val } }); d.row.dealer = val; toast('Đã lưu giá đại lý'); drawDealer(); }
        } catch (ex) { toast(ex.message, true); }
      };
      sect.oninput = (e) => e.stopPropagation();
      sect.onclick = async (e) => {
        const btn = e.target.closest('[data-dnew]'); if (!btn) return; const d = list[+btn.closest('[data-di]').dataset.di];
        const dealerPrice = priceNum(window.prompt('Giá đại lý cho "' + p.name + (d.name ? ' ' + d.name : '') + '" (đồng):') || '');
        if (!dealerPrice) return;
        if (!d.price) { toast('Sản phẩm chưa có giá bán. Nhập giá bán và lưu trước.', true); return; }
        try {
          const r = await A.api('/api/price-list', { method: 'POST', body: { brand: A.data.brandLabel[p.brand_slug] || 'Khác', name: p.name + (d.name ? ' ' + d.name : ''), retail: d.price, dealer: dealerPrice, promo: '' } });
          await A.loadPrices(true); await A.setPriceLink(p, d.name, A.data.priceRows.find(x => x.rowNum === r.rowNum) || null); toast('Đã thêm vào bảng giá'); drawDealer();
        } catch (ex) { toast(ex.message, true); }
      };
    }
    body.addEventListener('input', preview);
    body.addEventListener('change', (e) => { if (e.target.matches('[data-vcolorcode]')) e.target.removeAttribute('data-unset'); preview(); });
    f('price').addEventListener('blur', () => { f('price').value = priceText(f('price').value); });
    body.addEventListener('focusout', (e) => { if (e.target.matches('[data-vprice]')) e.target.value = priceText(e.target.value); });
    $('#addVar', body).onclick = () => { variants = collectVars(); variants.push({ name: '' }); drawVars(); A.drawer.dirty(); $$('[data-vname]', body).pop().focus(); };
    $('#addSpec', body).onclick = () => { $('#specs', body).insertAdjacentHTML('beforeend', kvRow()); $$('#specs [data-k]', body).pop().focus(); };
    body.addEventListener('click', async (e) => {
      const hint = e.target.closest('[data-hint]');
      if (hint) { $('#specs', body).insertAdjacentHTML('beforeend', kvRow(hint.dataset.hint, '')); $$('#specs [data-v]', body).pop().focus(); A.drawer.dirty(); return; }
      if (e.target.closest('[data-rm]')) { e.target.closest('.kv__row').remove(); A.drawer.dirty(); return; }
      if (e.target.closest('[data-vrm]')) { const i = +e.target.closest('.var').dataset.vi; variants = collectVars(); variants.splice(i, 1); drawVars(); preview(); A.drawer.dirty(); return; }
      const vimg = e.target.closest('[data-vimg]');
      if (vimg) {
        const i = +vimg.closest('.var').dataset.vi;
        const files = await A.pickImages(false); if (!files.length) return;
        try { const [path] = await A.upload(files); variants = collectVars(); if (variants[i]) variants[i].image = path; else variants[i] = { name: '', image: path }; drawVars(); preview(); A.drawer.dirty(); } catch (ex) { toast(ex.message, true); }
      }
    });
    f('name').addEventListener('input', () => { if (isNew && !f('slug').dataset.manual) f('slug').value = slugify(f('name').value); });
    f('slug').addEventListener('input', () => { f('slug').dataset.manual = '1'; });

    $('#cancelP').onclick = () => A.drawer.close();
    $('#saveP').onclick = async (e) => {
      const name = f('name').value.trim();
      if (!name) { toast('Nhập tên sản phẩm', true); f('name').focus(); return; }
      const data = {
        name, slug: slugify(f('slug').value) || undefined, category_slug: f('category_slug').value, brand_slug: f('brand_slug').value || null,
        gear_subcategory: f('category_slug').value === 'do-thi-dau' ? (f('gear_subcategory').value || null) : null,
        price: priceText(f('price').value), badge: f('badge').value.trim() || null, condition: f('condition').value,
        sort_order: Number(f('sort_order').value) || 0, in_stock: f('in_stock').checked, featured: f('featured').checked,
        images: imgs.get(), variants: collectVars(), specs: readKv($('#specs', body)), description: f('description').value,
      };
      A.busy(e.currentTarget, true);
      try {
        const saved = await A.api(isNew ? '/api/products' : '/api/products/' + encodeURIComponent(p.id), { method: isNew ? 'POST' : 'PUT', body: data });
        await A.reload('products'); A.drawer.clean(); await A.drawer.close(true);
        toast(isNew ? 'Đã tạo sản phẩm' : 'Đã lưu'); route();
        if (isNew && saved && saved.id) setTimeout(() => editProduct(A.data.products.find(x => x.id === saved.id)), 400);
      } catch (ex) { toast(ex.message, true); A.busy(e.currentTarget, false); }
    };
    if (!isNew) {
      $('#delP').onclick = async () => {
        if (!(await A.confirm('Xoá sản phẩm?', `"${p.name}" sẽ bị xoá khỏi website. Không thể hoàn tác.`, 'Xoá sản phẩm', true))) return;
        try { await A.api('/api/products/' + encodeURIComponent(p.id), { method: 'DELETE' }); await A.reload('products'); await A.drawer.close(true); toast('Đã xoá'); route(); } catch (ex) { toast(ex.message, true); }
      };
      $('#dupP').onclick = async () => {
        if (!(await A.drawer.close())) return;
        const copy = { ...p, id: undefined, slug: '', name: p.name + ' (bản sao)', updated_at: '' };
        setTimeout(() => editProductFrom(copy), 360);
      };
    }
  }
  function editProductFrom(copy) {
    editProduct(null, copy.category_slug);
    const b = A.drawer.body; const set = (n, v) => { const el = b.querySelector(`[name="${n}"]`); if (el) { if (el.type === 'checkbox') el.checked = !!v; else el.value = v ?? ''; } };
    ['name', 'category_slug', 'brand_slug', 'gear_subcategory', 'badge', 'condition', 'sort_order', 'description'].forEach(k => set(k, copy[k]));
    set('price', priceText(copy.price)); set('in_stock', copy.in_stock); set('featured', copy.featured); set('slug', slugify(copy.name));
    b.querySelector('#specs').innerHTML = Object.entries(copy.specs || {}).map(([k, v]) => kvRow(k, v)).join('');
    toast('Đã sao chép thông tin. Thêm ảnh và lưu để tạo sản phẩm mới.');
    A.drawer.dirty();
  }
  function productUrl(p) {
    const routed = ['cot-vot', 'mat-vot', 'bong', 'ban', 'do-thi-dau', 'do-cu'];
    return routed.includes(p.category_slug) && p.brand_slug && p.brand_slug !== 'khac' ? `/${p.category_slug}/${p.brand_slug}/${p.slug}` : `/san-pham.html?id=${encodeURIComponent(p.slug)}`;
  }
  A.productUrl = productUrl;

  /* ═════════ Combo ═════════ */
  A.views.combos = {
    title: 'Combo vợt',
    subtitle: 'Bộ cốt + mặt vợt gợi ý theo trình độ',
    async render(view) {
      A.setActions(`<button class="btn btn--primary" id="addCombo">${icon('plus')}Thêm combo</button>`).querySelector('#addCombo').onclick = () => editCombo(null);
      const C = A.data.combos;
      view.innerHTML = `<div class="tbl-wrap"><table class="tbl"><thead><tr><th style="width:62px"></th><th>Combo</th><th>Trình độ</th><th class="hide-sm">Cấu hình</th><th class="num">Giá</th><th>Trạng thái</th></tr></thead><tbody>${C.length ? C.map(c => `
        <tr data-id="${esc(c.id)}"><td>${c.images[0] ? `<img class="thumb" src="${esc(c.images[0])}" alt="" loading="lazy">` : '<div class="thumb thumb--empty">Chưa có</div>'}</td>
        <td><div class="cell-title">${esc(c.name)}</div>${c.badge ? `<div class="cell-sub">${esc(c.badge)}</div>` : ''}</td>
        <td><span class="tag tag--blue">${esc(A.LEVELS[c.level] || c.level)}</span></td>
        <td class="hide-sm small">${[c.blade, c.rubber_fh, c.rubber_bh].filter(Boolean).map(esc).join(' · ') || '<span class="muted">Tư vấn theo tay</span>'}</td>
        <td class="num">${fmtPrice(c.price) ? `<span class="price">${fmtPrice(c.price)}</span>` : '<span class="muted">Liên hệ</span>'}</td>
        <td>${c.in_stock ? '<span class="tag tag--ok">Đang bán</span>' : '<span class="tag tag--off">Tạm hết</span>'}</td></tr>`).join('') : '<tr><td colspan="6"><div class="empty"><b>Chưa có combo</b></div></td></tr>'}</tbody></table></div>`;
      view.querySelector('tbody').onclick = (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) editCombo(C.find(c => c.id === tr.dataset.id)); };
    },
  };
  function editCombo(c) {
    const isNew = !c;
    c = c || { name: '', level: 'beginner', blade: '', rubber_fh: '', rubber_bh: '', price: '', badge: '', sort_order: 0, in_stock: true, images: [], description: '' };
    const blades = A.data.products.filter(p => p.category_slug === 'cot-vot').map(p => p.name);
    const rubbers = A.data.products.filter(p => p.category_slug === 'mat-vot').map(p => p.name);
    const body = A.drawer.open({
      title: isNew ? 'Thêm combo' : c.name, viewUrl: isNew ? '' : `${location.origin}/san-pham.html?id=${encodeURIComponent(c.slug)}`,
      html: `<div class="sect"><h3>Thông tin combo</h3>
        <label class="field"><span>Tên combo *</span><input class="inp" name="name" value="${esc(c.name)}" autofocus></label>
        <div class="grid2"><label class="field"><span>Trình độ *</span><select class="inp" name="level">${Object.entries(A.LEVELS).map(([k, l]) => `<option value="${k}"${k === c.level ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field"><span>Giá (đồng)</span><input class="inp" name="price" inputmode="numeric" placeholder="Để trống = Liên hệ" value="${esc(priceText(c.price))}"></label></div>
        <label class="field"><span>Cốt vợt</span><input class="inp" name="blade" list="bladeList" value="${esc(c.blade)}" placeholder="Gõ để chọn từ danh sách cốt"></label>
        <div class="grid2"><label class="field"><span>Mặt thuận tay</span><input class="inp" name="rubber_fh" list="rubList" value="${esc(c.rubber_fh)}"></label>
        <label class="field"><span>Mặt trái tay</span><input class="inp" name="rubber_bh" list="rubList" value="${esc(c.rubber_bh)}"></label></div>
        <div class="grid3"><label class="field"><span>Nhãn</span><input class="inp" name="badge" value="${esc(c.badge || '')}"></label>
        <label class="field"><span>Thứ tự</span><input class="inp" name="sort_order" type="number" value="${Number(c.sort_order) || 0}"></label>
        <label class="switch" style="align-self:end;padding-bottom:8px"><input type="checkbox" name="in_stock"${c.in_stock ? ' checked' : ''}>Còn hàng</label></div></div>
        <div class="sect"><h3>Ảnh</h3><div id="imgs"></div></div>
        <div class="sect"><h3>Mô tả</h3><textarea class="inp" name="description" rows="8">${esc(c.description || '')}</textarea></div>
        <datalist id="bladeList">${blades.map(n => `<option value="${esc(n)}">`).join('')}</datalist><datalist id="rubList">${rubbers.map(n => `<option value="${esc(n)}">`).join('')}</datalist>`,
      foot: `${isNew ? '' : `<button type="button" class="btn btn--danger" id="delC">${icon('trash')}Xoá</button>`}<span class="spacer"></span><button type="button" class="btn" id="cancelC">Huỷ</button><button type="button" class="btn btn--primary" data-save id="saveC">${isNew ? 'Tạo combo' : 'Lưu thay đổi'}</button>`,
    });
    const f = (n) => body.querySelector(`[name="${n}"]`);
    const imgs = A.imageManager($('#imgs', body), c.images || []);
    f('price').addEventListener('blur', () => { f('price').value = priceText(f('price').value); });
    $('#cancelC').onclick = () => A.drawer.close();
    $('#saveC').onclick = async (e) => {
      if (!f('name').value.trim()) { toast('Nhập tên combo', true); return; }
      const data = { name: f('name').value.trim(), level: f('level').value, blade: f('blade').value.trim(), rubber_fh: f('rubber_fh').value.trim(), rubber_bh: f('rubber_bh').value.trim(),
        price: priceText(f('price').value), badge: f('badge').value.trim() || null, sort_order: Number(f('sort_order').value) || 0, in_stock: f('in_stock').checked, images: imgs.get(), description: f('description').value };
      A.busy(e.currentTarget, true);
      try { await A.api(isNew ? '/api/combos' : '/api/combos/' + c.id, { method: isNew ? 'POST' : 'PUT', body: data }); await A.reload('combos'); A.drawer.clean(); await A.drawer.close(true); toast('Đã lưu combo'); route(); }
      catch (ex) { toast(ex.message, true); A.busy(e.currentTarget, false); }
    };
    if (!isNew) $('#delC').onclick = async () => {
      if (!(await A.confirm('Xoá combo?', `"${c.name}" sẽ bị xoá khỏi website.`, 'Xoá combo', true))) return;
      try { await A.api('/api/combos/' + c.id, { method: 'DELETE' }); await A.reload('combos'); await A.drawer.close(true); toast('Đã xoá'); route(); } catch (ex) { toast(ex.message, true); }
    };
  }

  /* ═════════ Kiến thức ═════════ */
  A.views.articles = {
    title: 'Tin tức, kiến thức',
    subtitle: 'Bài viết hiện ở trang Tin tức hoặc Kiến thức và là nguồn trả lời của chatbot',
    async render(view) {
      A.setActions(`<button class="btn btn--primary" id="addArt">${icon('plus')}Viết bài</button>`).querySelector('#addArt').onclick = () => editArticle(null);
      view.innerHTML = `<div class="toolbar"><label class="search">${icon('search')}<span class="sr-only">Tìm bài</span><input class="inp" id="aq" type="search" placeholder="Tìm theo tiêu đề, thẻ…"></label><span class="spacer"></span><span class="muted small" id="acount"></span></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Bài viết</th><th class="hide-sm">Thẻ</th><th class="nowrap">Ngày đăng</th></tr></thead><tbody id="atbody"></tbody></table></div>`;
      const draw = () => {
        const q = norm($('#aq', view).value.trim());
        const rows = A.data.articles.filter(a => !q || norm(a.title + ' ' + (a.tags || []).join(' ') + ' ' + a.excerpt).includes(q));
        $('#acount', view).textContent = rows.length + ' bài';
        $('#atbody', view).innerHTML = rows.map(a => `<tr data-id="${esc(a.id)}"><td><div class="cell-title">${a.category === 'tin-tuc' ? '<span class="tag">Tin tức</span> ' : ''}${esc(a.title)}</div>${a.excerpt ? `<div class="cell-sub">${esc(String(a.excerpt).slice(0, 120))}</div>` : ''}</td>
          <td class="hide-sm">${(a.tags || []).slice(0, 3).map(t => `<span class="tag">#${esc(t)}</span>`).join(' ')}</td><td class="nowrap muted small">${fmtDate(a.published_at)}</td></tr>`).join('') || '<tr><td colspan="3"><div class="empty"><b>Không có bài khớp</b></div></td></tr>';
      };
      $('#aq', view).addEventListener('input', draw);
      $('#atbody', view).onclick = (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) editArticle(A.data.articles.find(a => a.id === tr.dataset.id)); };
      draw();
    },
  };
  function editArticle(a) {
    const isNew = !a;
    a = a || { title: '', excerpt: '', content: '', cover_image: '', category: 'kien-thuc', tags: [], published_at: new Date().toISOString().slice(0, 10) };
    const body = A.drawer.open({
      title: isNew ? 'Viết bài mới' : a.title, viewUrl: isNew ? '' : location.origin + a.url,
      html: `<div class="sect"><label class="field"><span>Tiêu đề *</span><input class="inp" name="title" value="${esc(a.title)}" autofocus></label>
        <label class="field"><span>Mục</span><select class="inp" name="category"><option value="tin-tuc"${a.category === 'tin-tuc' ? ' selected' : ''}>Tin tức</option><option value="kien-thuc"${a.category === 'tin-tuc' ? '' : ' selected'}>Kiến thức</option></select></label>
        <label class="field"><span>Tóm tắt</span><textarea class="inp" name="excerpt" rows="2">${esc(a.excerpt || '')}</textarea></label>
        <div class="grid2"><label class="field"><span>Thẻ (cách nhau bởi dấu phẩy)</span><input class="inp" name="tags" value="${esc((a.tags || []).join(', '))}"></label>
        <label class="field"><span>Ngày đăng</span><input class="inp" type="date" name="published_at" value="${esc(String(a.published_at || '').slice(0, 10))}"></label></div>
        <div class="field"><span>Ảnh bìa</span><div class="row"><img id="cover" class="thumb" style="width:120px;height:68px;object-fit:cover" alt="" ${a.cover_image ? `src="${esc(a.cover_image)}"` : 'hidden'}><button type="button" class="btn btn--sm" id="pickCover">${icon('upload')}Chọn ảnh</button><button type="button" class="btn btn--sm btn--ghost" id="rmCover"${a.cover_image ? '' : ' hidden'}>Bỏ ảnh</button></div></div></div>
        <div class="sect"><h3>Nội dung <small>HTML hoặc văn bản thường</small><span class="spacer"></span><button type="button" class="btn btn--sm" id="togglePrev">Xem trước</button></h3>
          <textarea class="inp mono" name="content" rows="18">${esc(a.content || '')}</textarea><div id="prev" class="card" style="padding:0;line-height:1.75" hidden></div></div>`,
      foot: `${isNew ? '' : `<button type="button" class="btn btn--danger" id="delA">${icon('trash')}Xoá</button>`}<span class="spacer"></span><button type="button" class="btn" id="cancelA">Huỷ</button><button type="button" class="btn btn--primary" data-save id="saveA">${isNew ? 'Đăng bài' : 'Lưu thay đổi'}</button>`,
    });
    const f = (n) => body.querySelector(`[name="${n}"]`);
    let cover = a.cover_image || '';
    $('#pickCover', body).onclick = async () => { const files = await A.pickImages(false); if (!files.length) return; try { [cover] = await A.upload(files); const im = $('#cover', body); im.src = cover; im.hidden = false; $('#rmCover', body).hidden = false; A.drawer.dirty(); } catch (ex) { toast(ex.message, true); } };
    $('#rmCover', body).onclick = () => { cover = ''; $('#cover', body).hidden = true; $('#rmCover', body).hidden = true; A.drawer.dirty(); };
    $('#togglePrev', body).onclick = (e) => {
      const p = $('#prev', body), on = p.hidden;
      // Xem trước nội dung do chính admin nhập (đã qua sandbox iframe để không chạy script).
      p.innerHTML = on ? `<iframe sandbox="" style="width:100%;height:480px;border:0;border-radius:14px" srcdoc="${esc('<meta charset=utf-8><style>body{font:15px/1.75 system-ui;color:#2E3B52;padding:16px 20px;max-width:46rem}img{max-width:100%}</style>' + f('content').value)}"></iframe>` : '';
      p.hidden = !on; f('content').hidden = on; e.currentTarget.textContent = on ? 'Sửa nội dung' : 'Xem trước';
    };
    $('#cancelA').onclick = () => A.drawer.close();
    $('#saveA').onclick = async (e) => {
      if (!f('title').value.trim()) { toast('Nhập tiêu đề', true); return; }
      const data = { title: f('title').value.trim(), excerpt: f('excerpt').value.trim(), content: f('content').value, cover_image: cover, category: f('category').value,
        tags: f('tags').value.split(',').map(s => s.trim()).filter(Boolean), published_at: f('published_at').value || undefined };
      A.busy(e.currentTarget, true);
      try { await A.api(isNew ? '/api/articles' : '/api/articles/' + a.id, { method: isNew ? 'POST' : 'PUT', body: data }); await A.reload('articles'); A.drawer.clean(); await A.drawer.close(true); toast('Đã lưu bài viết'); route(); }
      catch (ex) { toast(ex.message, true); A.busy(e.currentTarget, false); }
    };
    if (!isNew) $('#delA').onclick = async () => {
      if (!(await A.confirm('Xoá bài viết?', `"${a.title}" sẽ bị xoá.`, 'Xoá bài', true))) return;
      try { await A.api('/api/articles/' + a.id, { method: 'DELETE' }); await A.reload('articles'); await A.drawer.close(true); toast('Đã xoá'); route(); } catch (ex) { toast(ex.message, true); }
    };
  }

  /* ═════════ Banner ═════════ */
  const BANNERS = [
    ['home_hero_image', 'Ảnh lớn trang chủ'], ['banner_cot_vot', 'Danh mục Cốt vợt'], ['banner_mat_vot', 'Danh mục Mặt vợt'], ['banner_bong', 'Danh mục Bóng'],
    ['banner_ban', 'Danh mục Bàn'], ['banner_do_thi_dau', 'Danh mục Đồ thi đấu'], ['banner_combo_vot', 'Danh mục Combo vợt'], ['banner_do_cu', 'Danh mục Đồ cũ'],
  ];
  A.views.banners = {
    title: 'Banner & ảnh bìa',
    subtitle: 'Ảnh nền đầu trang của trang chủ và từng danh mục. Nên dùng ảnh ngang, rộng tối thiểu 1600px.',
    async render(view) {
      const s = await A.api('/api/settings');
      view.innerHTML = `<div class="banners">${BANNERS.map(([k, l]) => `<div class="banner"><div class="banner__img" style="${s[k] ? `background-image:url('${esc(s[k])}')` : ''}"></div>
        <div class="banner__body"><b>${l}</b><button class="btn btn--sm" data-up="${k}">${icon('upload')}Đổi ảnh</button>${s[k] ? `<button class="icon-btn" data-rm="${k}" aria-label="Bỏ ảnh">${icon('trash')}</button>` : ''}</div></div>`).join('')}</div>`;
      view.onclick = async (e) => {
        const up = e.target.closest('[data-up]'), rm = e.target.closest('[data-rm]');
        if (up) {
          const files = await A.pickImages(false); if (!files.length) return;
          const fd = new FormData(); fd.append('image', files[0]);
          A.busy(up, true, 'Đang tải…');
          try { await A.api(`/api/settings/${up.dataset.up}/upload`, { method: 'POST', form: fd }); toast('Đã đổi banner'); A.views.banners.render(view); } catch (ex) { toast(ex.message, true); A.busy(up, false); }
        }
        if (rm && await A.confirm('Bỏ ảnh banner?', 'Trang sẽ dùng nền mặc định.', 'Bỏ ảnh', true)) {
          try { await A.api('/api/settings/' + rm.dataset.rm, { method: 'DELETE' }); toast('Đã bỏ ảnh'); A.views.banners.render(view); } catch (ex) { toast(ex.message, true); }
        }
      };
    },
  };

  /* ═════════ Đơn hàng & kho (module cũ, nhúng) ═════════ */
  A.views.orders = {
    title: 'Đơn hàng & kho', subtitle: 'Tạo đơn, in tem vận đơn, quản lý kho', flush: true,
    render(view) {
      A.setActions('<a class="btn btn--sm" href="/admin-don-hang.html" target="_blank" rel="noopener">Mở toàn màn hình</a>');
      view.innerHTML = '<iframe src="/admin-don-hang.html" title="Đơn hàng và kho"></iframe>';
    },
  };

  /* ═════════ Bảng giá đại lý ═════════ */
  A.views.prices = {
    title: 'Sản phẩm & bảng giá',
    subtitle: 'Bảng giá đại lý đầy đủ, kể cả hàng chưa đăng web. Chỉ admin xem được.',
    async render(view) {
      A.setActions(`<button class="btn btn--primary" id="addPrice">${icon('plus')}Thêm dòng</button>`).querySelector('#addPrice').onclick = addPriceRow;
      await A.loadPrices(true);
      const rows = A.data.priceAll;
      const onWeb = new Map();
      A.data.products.forEach(p => A.dealerFor(p).forEach(d => { if (d.row) { const l = onWeb.get(d.row.rowNum) || []; if (!l.includes(p)) l.push(p); onWeb.set(d.row.rowNum, l); } }));
      view.innerHTML = `${shopTabs('prices')}<div class="toolbar"><label class="search">${icon('search')}<span class="sr-only">Tìm</span><input class="inp" id="plq" type="search" placeholder="Tìm sản phẩm, hãng…"></label><span class="spacer"></span><span class="muted small">Sửa giá rồi bấm ra ngoài ô để lưu</span></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Hãng</th><th>Sản phẩm</th><th class="num">Giá bán lẻ</th><th class="num">Giá đại lý</th><th class="num hide-sm">Chiết khấu</th><th class="hide-sm">Trên web</th><th class="hide-sm">Ghi chú</th></tr></thead><tbody id="pltb"></tbody></table></div>`;
      const draw = () => {
        const q = norm($('#plq', view).value.trim());
        $('#pltb', view).innerHTML = rows.filter(r => !q || r.isHeader || norm(r.brand + ' ' + r.name + ' ' + r.promo).includes(q)).filter((r, i, arr) => !q || !r.isHeader || (arr[i + 1] && !arr[i + 1].isHeader)).map(r => r.isHeader
          ? `<tr style="cursor:default;background:#F2F5F9"><td colspan="7"><b>${esc(r.name)}</b> <span class="muted small">${esc(r.promo || '')}</span></td></tr>`
          : `<tr style="cursor:default" data-row="${r.rowNum}"><td class="small muted">${esc(r.brand)}</td><td>${esc(r.name)}${r.update ? ` <span class="tag">${esc(r.update)}</span>` : ''}</td>
            <td class="num"><input class="inp" style="width:120px;text-align:right" data-f="retail" inputmode="numeric" value="${r.retail ? r.retail.toLocaleString('vi-VN') : ''}"></td>
            <td class="num"><input class="inp" style="width:120px;text-align:right" data-f="dealer" inputmode="numeric" value="${r.dealer ? r.dealer.toLocaleString('vi-VN') : ''}"></td>
            <td class="num hide-sm muted">${r.retail && r.dealer ? Math.round((1 - r.dealer / r.retail) * 100) + '%' : ''}</td><td class="hide-sm small">${(onWeb.get(r.rowNum) || []).map(p => `<a href="#/products" data-open="${esc(p.id)}">${esc(p.name)}</a>`).join(', ') || '<span class="muted">Chưa đăng</span>'}</td><td class="hide-sm small">${esc(r.promo)}</td></tr>`).join('');
      };
      $('#plq', view).addEventListener('input', draw);
      $('#pltb', view).addEventListener('click', (e) => { const a = e.target.closest('[data-open]'); if (!a) return; e.preventDefault(); const p = A.data.products.find(x => x.id === a.dataset.open); if (p) editProduct(p); });
      $('#pltb', view).addEventListener('change', async (e) => {
        const inp = e.target.closest('[data-f]'); if (!inp) return;
        const rowNum = +inp.closest('tr').dataset.row, r = rows.find(x => x.rowNum === rowNum);
        const val = priceNum(inp.value); inp.value = val ? val.toLocaleString('vi-VN') : '';
        try { await A.api('/api/price-list/' + rowNum, { method: 'PUT', body: { [inp.dataset.f]: val } }); r[inp.dataset.f] = val; toast('Đã lưu giá ' + r.name); draw(); } catch (ex) { toast(ex.message, true); }
      });
      draw();
    },
  };
  function addPriceRow() {
    const body = A.drawer.open({
      title: 'Thêm dòng bảng giá',
      html: `<div class="sect"><div class="grid2"><label class="field"><span>Hãng *</span><input class="inp" name="brand" autofocus></label><label class="field"><span>Tên sản phẩm *</span><input class="inp" name="name"></label></div>
        <div class="grid2"><label class="field"><span>Giá bán lẻ *</span><input class="inp" name="retail" inputmode="numeric"></label><label class="field"><span>Giá đại lý *</span><input class="inp" name="dealer" inputmode="numeric"></label></div>
        <label class="field"><span>Ghi chú / khuyến mãi</span><input class="inp" name="promo"></label></div>`,
      foot: `<span class="spacer"></span><button type="button" class="btn" id="c">Huỷ</button><button type="button" class="btn btn--primary" data-save id="s">Thêm vào bảng giá</button>`,
    });
    const f = (n) => body.querySelector(`[name="${n}"]`);
    $('#c', A.drawer.foot).onclick = () => A.drawer.close();
    $('#s', A.drawer.foot).onclick = async (e) => {
      A.busy(e.currentTarget, true);
      try { await A.api('/api/price-list', { method: 'POST', body: { brand: f('brand').value, name: f('name').value, retail: priceNum(f('retail').value), dealer: priceNum(f('dealer').value), promo: f('promo').value } });
        A.drawer.clean(); await A.drawer.close(true); toast('Đã thêm vào bảng giá'); route(); }
      catch (ex) { toast(ex.message, true); A.busy(e.currentTarget, false); }
    };
  }

  /* ═════════ Nhập Excel ═════════ */
  A.views.import = {
    title: 'Nhập & xuất dữ liệu',
    render(view) {
      view.innerHTML = `<div class="cards"><section class="card"><h2>1. Tải file mẫu</h2><p class="sub">Điền mỗi sản phẩm một dòng theo đúng cột trong file mẫu.</p><a class="btn" href="/api/download-template" download>${icon('upload')}Tải file mẫu .xlsx</a></section>
        <section class="card"><h2>2. Tải file đã điền lên</h2><p class="sub">Sản phẩm trùng tên trong cùng danh mục sẽ được bỏ qua.</p>
          <div class="row"><input type="file" id="xlsx" accept=".xlsx" class="inp" style="max-width:320px"><button class="btn btn--primary" id="doImport">Nhập dữ liệu</button></div></section></div>
        <div class="cards" style="margin-top:16px"><section class="card" id="exportCard"><h2>Sao lưu dữ liệu</h2><p class="sub">Excel để xem và in. JSON chứa toàn bộ sản phẩm, combo, bài viết để khôi phục khi cần.</p><div class="row">${exportButtons}</div></section></div>
        <div id="importResult" style="margin-top:16px"></div>`;
      bindExport(view);
      $('#doImport', view).onclick = async (e) => {
        const file = $('#xlsx', view).files[0]; if (!file) { toast('Chọn file .xlsx trước', true); return; }
        const fd = new FormData(); fd.append('file', file);
        A.busy(e.currentTarget, true, 'Đang nhập…');
        try {
          const r = await A.api('/api/import-excel', { method: 'POST', form: fd });
          await A.reload('products');
          $('#importResult', view).innerHTML = `<div class="card"><h2>Đã nhập ${r.imported || 0} sản phẩm, bỏ qua ${r.skipped || 0}</h2>${(r.errors || []).length ? `<p class="sub">Lỗi:</p><ul>${r.errors.map(x => `<li>${esc(typeof x === 'string' ? x : JSON.stringify(x))}</li>`).join('')}</ul>` : ''}</div>`;
        } catch (ex) { toast(ex.message, true); }
        A.busy(e.currentTarget, false);
      };
    },
  };

  /* ═════════ Tài khoản ═════════ */
  A.views.account = {
    title: 'Tài khoản',
    render(view) {
      view.innerHTML = `<div class="cards"><form class="card stack" id="pw"><div><h2>Đổi mật khẩu</h2><p class="sub" style="margin:0">Tối thiểu 10 ký tự. Các phiên đăng nhập khác sẽ bị đăng xuất.</p></div>
        <label class="field"><span>Mật khẩu mới</span><input class="inp" type="password" name="p1" autocomplete="new-password" minlength="10" required></label>
        <label class="field"><span>Nhập lại</span><input class="inp" type="password" name="p2" autocomplete="new-password" required></label>
        <div><button class="btn btn--primary">Đổi mật khẩu</button></div></form></div>`;
      $('#pw', view).onsubmit = async (e) => {
        e.preventDefault(); const p1 = e.target.p1.value, p2 = e.target.p2.value;
        if (p1.length < 10) return toast('Mật khẩu cần ít nhất 10 ký tự', true);
        if (p1 !== p2) return toast('Hai lần nhập không khớp', true);
        try { await A.api('/api/admin/change-password', { method: 'POST', body: { newPassword: p1 } }); e.target.reset(); toast('Đã đổi mật khẩu'); } catch (ex) { toast(ex.message, true); }
      };
    },
  };

  // admin-tools.js (defer) đăng ký thêm view; boot sau khi mọi script đã chạy.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 0));
  else setTimeout(boot, 0);
})();
