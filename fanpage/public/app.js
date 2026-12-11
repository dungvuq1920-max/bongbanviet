/* Fanpage tự động — BÓNG BÀN VIỆT · giao diện quản lý */
(function () {
  'use strict';
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (n, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const view = $('#view');
  let STATE = null;
  let CUR = { v: 'home', arg: '' };
  let routeSeq = 0;
  const stale = seq => seq !== routeSeq;

  const PILLAR = { 'kien-thuc': 'Kiến thức', review: 'Review sản phẩm', 'tin-tuc': 'Tin tức & xu hướng', 'cong-dong': 'Cộng đồng', 'khuyen-mai': 'Khuyến mãi' };
  const CTOPIC = { 'ky-thuat': 'Kỹ thuật', 'chien-thuat': 'Chiến thuật', 'lich-su': 'Quá trình phát triển', 'tran-kinh-dien': 'Trận kinh điển', 'van-dong-vien': 'Vận động viên',
    'giai-trong-nuoc': 'Giải trong nước', 'giai-quoc-te': 'Giải quốc tế', 'dung-cu': 'Thiết bị thi đấu', 'san-pham-moi': 'Sản phẩm mới', 'danh-gia': 'Đánh giá chi tiết' };
  const PILLAR_DESC = { '': 'App chọn theo tỷ lệ và dữ liệu đang có', 'kien-thuc': 'Rút một ý hay từ bài viết trên web', review: 'Giới thiệu một sản phẩm đang bán', 'tin-tuc': 'Từ ý tưởng Claude nghiên cứu trên web', 'cong-dong': 'Dựa trên ảnh thật ở cửa hàng', 'khuyen-mai': 'Theo khuyến mãi bạn nhập ở Cài đặt' };
  const EFFORTS = [['low', 'Thấp — nhanh, tiết kiệm'], ['medium', 'Vừa — cân bằng (khuyên dùng)'], ['high', 'Cao — kỹ nhất, chậm hơn']];
  const SRC = { real: 'Thật', ai: 'AI', design: 'Thiết kế' };
  const FORMAT = { photo: '1 ảnh', album: 'Album', reel: 'Reel', video: 'Video', text: 'Chữ + link' };
  const STATUS = { draft: 'Chờ duyệt', approved: 'Đã duyệt', publishing: 'Đang đăng', published: 'Đã đăng', failed: 'Lỗi', rejected: 'Đã bỏ' };
  const TOPIC = { review: 'Sản phẩm', 'kien-thuc': 'Kiến thức', 'cong-dong': 'Cộng đồng/khách', 'cua-hang': 'Cửa hàng', 'khuyen-mai': 'Khuyến mãi', '': 'Chưa phân loại' };
  const MODELS = [['claude-opus-5-5', 'Claude Opus 5.5 — viết hay nhất'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5 — cân bằng'], ['claude-haiku-5-5', 'Claude Haiku 5.5 — nhanh, rẻ']];
  const PERMS = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'read_insights', 'pages_read_user_content', 'pages_manage_metadata', 'pages_manage_engagement', 'instagram_basic', 'instagram_content_publish', 'instagram_manage_insights'];
  const EDITABLE = ['draft', 'approved', 'failed'];

  // ---------- Tiện ích ----------
  async function api(path, opts = {}) {
    const o = { method: opts.method || 'GET', headers: { 'x-app-token': window.APP_TOKEN } };
    if (opts.body instanceof FormData) o.body = opts.body;
    else if (opts.body !== undefined) { o.body = JSON.stringify(opts.body); o.headers['Content-Type'] = 'application/json'; }
    const r = await fetch('/api' + path, o);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Lỗi ' + r.status);
    return j;
  }
  function toast(msg, err) {
    const t = document.createElement('div');
    t.className = 'toast' + (err ? ' is-err' : '');
    t.innerHTML = ic(err ? 'alert' : 'check') + `<span>${esc(msg)}</span>`;
    $('#toasts').appendChild(t);
    setTimeout(() => { t.classList.add('is-out'); setTimeout(() => t.remove(), 300); }, err ? 6500 : 3000);
  }
  async function busy(btn, fn) {
    if (btn) { btn.classList.add('is-busy'); btn.disabled = true; }
    try { return await fn(); } catch (e) { toast(e.message, true); throw e; }
    finally { if (btn && btn.isConnected) { btn.classList.remove('is-busy'); btn.disabled = false; } }
  }
  const pad = n => String(n).padStart(2, '0');
  const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const hm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
  const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fmtDT = iso => { if (!iso) return ''; const d = new Date(iso); return `${WD[d.getDay()]} ${pad(d.getDate())}/${pad(d.getMonth() + 1)} · ${hm(d)}`; };
  const toLocalInput = iso => { if (!iso) return ''; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  const n0 = v => Number(v || 0).toLocaleString('vi-VN');
  const logDate = at => new Date(String(at).replace(' ', 'T') + 'Z');
  function dayLabel(d) {
    const t = new Date(); t.setHours(0, 0, 0, 0);
    const x = new Date(d); x.setHours(0, 0, 0, 0);
    const diff = Math.round((x - t) / 864e5);
    if (diff === 0) return 'Hôm nay';
    if (diff === 1) return 'Ngày mai';
    if (diff === -1) return 'Hôm qua';
    return d.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric' });
  }
  function relTime(iso) {
    const ms = new Date(iso) - Date.now(), a = Math.abs(ms);
    const m = Math.round(a / 6e4), h = Math.round(a / 36e5), dd = Math.round(a / 864e5);
    const s = a < 6e4 ? 'vài giây' : m < 60 ? m + ' phút' : h < 36 ? h + ' giờ' : dd + ' ngày';
    return ms >= 0 ? 'còn ' + s : s + ' trước';
  }
  const isConnected = () => !!(STATE.settings.page_id && STATE.settings.has_page_token);
  const pageName = () => STATE.settings.page_name || 'Bóng Bàn Việt';
  const pageImg = () => STATE.settings.page_picture || '/site-images/optimized/logo-bongbanviet-160.webp';
  const postTimes = () => String(STATE.settings.post_times || '').split(',').map(s => s.trim()).filter(s => /^\d{1,2}:\d{2}$/.test(s));
  const postDays = () => new Set(String(STATE.settings.post_days || '').split(',').filter(Boolean).map(Number));
  const note = (kind, html) => `<div class="note ${kind === 'warn' ? '' : 'note--' + kind}">${ic(kind === 'ok' ? 'check' : kind === 'info' ? 'zap' : 'alert')}<p>${html}</p></div>`;
  const emptyState = (icon, title, text, act = '') => `<div class="empty">${ic(icon)}<b>${title}</b><p>${text}</p>${act}</div>`;
  const kindLabel = r => r.kind === 'article' ? 'Bài kiến thức' : r.kind === 'combo' ? 'Combo · ' + (r.price || 'Liên hệ') : (r.price || 'Liên hệ báo giá');

  function setHead(title, sub, actions) {
    $('#title').textContent = title;
    $('#subtitle').textContent = sub || '';
    $('#actions').innerHTML = actions || '';
    document.title = title + ' · Fanpage | BÓNG BÀN VIỆT';
  }

  // ---------- Hộp thoại ----------
  function modal({ title, sub, body = '', foot = '', size = '' }) {
    const d = document.createElement('dialog');
    d.className = 'dlg' + (size ? ' dlg--' + size : '');
    d.innerHTML = `<div class="dlg__in"><div class="dlg__head"><h2>${esc(title)}</h2>${sub ? `<p>${sub}</p>` : ''}</div>${body ? `<div class="dlg__body">${body}</div>` : ''}${foot ? `<div class="dlg__foot">${foot}</div>` : ''}</div>`;
    document.body.appendChild(d);
    d.addEventListener('close', () => d.remove());
    d.addEventListener('cancel', e => { if (d.dataset.lock) e.preventDefault(); });
    d.addEventListener('click', e => {
      if (e.target === d && !d.dataset.lock) d.close();
      if (e.target.closest('[data-x]')) d.close();
      if (e.target.closest('a[href^="#/"]')) d.close();
    });
    d.showModal();
    return d;
  }
  function confirmDlg(title, text, yes = 'Đồng ý', danger) {
    return new Promise(res => {
      let v = false;
      const d = modal({ title, sub: text, size: 'sm', foot: `<button class="btn" data-r="0">Huỷ</button><button class="btn ${danger ? 'btn--red' : 'btn--primary'}" data-r="1">${esc(yes)}</button>` });
      $$('[data-r]', d).forEach(b => b.onclick = () => { v = b.dataset.r === '1'; d.close(); });
      d.addEventListener('close', () => res(v));
      $('[data-r="1"]', d).focus();
    });
  }

  // ---------- Ngăn kéo ----------
  function drawer(html, { sm, beforeClose } = {}) {
    const el = document.createElement('div');
    el.className = 'drawer' + (sm ? ' drawer--sm' : '');
    el.innerHTML = `<div class="drawer__bg"></div><div class="drawer__panel" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(el);
    document.body.style.overflow = 'hidden';
    const ctl = {
      el,
      async close(force) {
        if (!force && beforeClose && !(await beforeClose())) return false;
        el.remove();
        document.removeEventListener('keydown', onKey);
        if (!$('.drawer')) document.body.style.overflow = '';
        return true;
      },
    };
    function onKey(e) {
      if ($('dialog[open]') || $$('.drawer').pop() !== el) return;
      if (e.key === 'Escape') { e.preventDefault(); ctl.close(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); const b = $('[data-save]', el); if (b) b.click(); }
    }
    document.addEventListener('keydown', onKey);
    $('.drawer__bg', el).onclick = () => ctl.close();
    el.addEventListener('click', e => {
      if (e.target.closest('[data-x]')) ctl.close();
      if (e.target.closest('a[href^="#/"]')) ctl.close(true);
    });
    return ctl;
  }

  // ---------- Trạng thái & khung ----------
  async function loadState() {
    STATE = await api('/state');
    paintShell();
    return STATE;
  }
  function paintShell() {
    const s = STATE.settings, c = STATE.counts;
    $('#badgeQueue').textContent = c.draft || '';
    $('#badgeFail').textContent = c.failed || '';
    $('#badgeAp').textContent = s.autopilot === '1' ? 'BẬT' : '';
    const conn = isConnected();
    $('#sbPage').innerHTML = conn
      ? `${s.page_picture ? `<img src="${esc(s.page_picture)}" alt="">` : `<span class="ph">${ic('fb', 'ic--sm')}</span>`}<span><b>${esc(pageName())}</b>${s.page_link ? `<a href="${esc(s.page_link)}" target="_blank" rel="noopener">Mở page ↗</a>` : 'Đã kết nối'}</span>`
      : `<span class="ph">${ic('fb', 'ic--sm')}</span><span><b>Chưa kết nối page</b><a href="#/settings/ket-noi">Kết nối ngay →</a></span>`;
    const on = s.paused !== '1';
    $('#runState').innerHTML = `<div class="tgl-row"><span><span class="dot ${on && conn ? 'dot--on' : on ? 'dot--warn' : 'dot--off'}"></span>&nbsp; Tự đăng</span>
      <label class="tgl"><input type="checkbox" id="runTgl" ${on ? 'checked' : ''} ${conn ? '' : 'disabled'} aria-label="Bật tự đăng"><i></i></label></div>
      <div>${s.autopilot === '1' ? `<b style="color:#fff">${ic('zap', 'ic--sm')} Đang tự lái.</b> ` : ''}${!conn ? 'Kết nối Facebook để bật.' : on ? `Đăng lúc ${esc(postTimes().join(', ') || '—')}. Giữ máy bật và app chạy.` : 'Đang tạm dừng — bài đã duyệt chưa được đăng.'}</div>`;
    $('#runTgl').onchange = e => setRun(e.target.checked, e.target);
  }
  async function setRun(on, el) {
    if (on && !(await confirmDlg('Bật tự đăng?', `Bài <b>đã duyệt</b>${STATE.settings.auto_approve === '1' ? ' (và bài tự duyệt)' : ''} sẽ tự đăng công khai lên page khi tới giờ, miễn là máy bật và app đang chạy.`, 'Bật tự đăng'))) {
      if (el) el.checked = false;
      return;
    }
    try {
      await api('/settings', { method: 'PUT', body: { paused: on ? '0' : '1' } });
      toast(on ? 'Đã bật tự đăng' : 'Đã tạm dừng tự đăng');
    } catch (e) { toast(e.message, true); }
    await route();
  }

  // ---------- Router ----------
  const VIEWS = { home: viewHome, autopilot: viewAutopilot, page: viewPage, calendar: viewCalendar, queue: viewQueue, published: viewPublished, media: viewMedia, settings: viewSettings, log: viewLog, ig: viewIg };
  const skeleton = () => `<div class="grid g4" style="margin-bottom:16px">${'<div class="sk" style="height:104px"></div>'.repeat(4)}</div><div class="sk" style="height:340px"></div>`;
  async function route() {
    const parts = location.hash.replace(/^#\/?/, '').split('/');
    const v = VIEWS[parts[0]] ? parts[0] : 'home';
    CUR = { v, arg: parts[1] || '' };
    $$('#nav a').forEach(a => a.toggleAttribute('aria-current', a.dataset.v === v));
    $('#sb').classList.remove('is-open');
    const seq = ++routeSeq;
    if (view.dataset.v !== v) { view.innerHTML = skeleton(); window.scrollTo(0, 0); }
    view.dataset.v = v;
    try {
      await loadState();
      if (stale(seq)) return;
      await VIEWS[v](CUR.arg, seq);
    } catch (e) {
      if (!stale(seq)) view.innerHTML = emptyState('alert', 'Không tải được dữ liệu', esc(e.message), '<button class="btn" onclick="location.reload()">Tải lại trang</button>');
    }
  }
  window.addEventListener('hashchange', route);
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-to-ig]');
    if (!b) return;
    busy(b, async () => { const r = await api(`/posts/${b.dataset.toIg}/to-ig`, { method: 'POST' }); toast(`Đã tạo bản Instagram #${r.id} (${fmtDT(r.scheduled_at)})`); }).catch(() => {});
  });

  // Gắn sự kiện chung cho phần tử trong một vùng
  function bindCommon(root) {
    $$('[data-open]', root).forEach(el => el.addEventListener('click', e => { if (e.target.closest('.fb__more, video, a')) return; openPost(el.dataset.open); }));
    $$('[data-slot]', root).forEach(el => el.onclick = () => openNewPost({ at: el.dataset.slot }));
    $$('[data-new]', root).forEach(el => el.onclick = () => openNewPost());
    $$('[data-copy]', root).forEach(el => el.onclick = () => navigator.clipboard.writeText(el.dataset.copy).then(() => toast('Đã copy: ' + el.dataset.copy.slice(0, 60))));
    $$('.fb__more', root).forEach(b => {
      const t = b.previousElementSibling;
      if (t.scrollHeight <= t.clientHeight + 2) { b.remove(); return; }
      b.onclick = e => { e.stopPropagation(); t.classList.toggle('is-clamped'); b.textContent = t.classList.contains('is-clamped') ? 'Xem thêm' : 'Thu gọn'; };
    });
    $$('.post [data-a]', root).forEach(btn => btn.onclick = e => { e.stopPropagation(); postAction(btn.closest('.post').dataset.id, btn.dataset.a, btn); });
  }

  // ---------- Xem trước Facebook ----------
  function fmtMsg(m) {
    return esc(m).replace(/(^|\s)(#[\p{L}\p{N}_]+)/gu, '$1<span class="ht">$2</span>');
  }
  function fbPreview(p, o = {}) {
    const s = STATE.settings;
    const media = (p.media || []).filter(m => !m.missing);
    const shown = media.slice(0, 4);
    const mediaHtml = shown.length ? `<div class="fb__media n${shown.length}">${shown.map((m, i) => {
      const more = i === 3 && media.length > 4 ? ` class="more" data-more="+${media.length - 4}"` : '';
      return m.kind === 'video' ? `<video src="${esc(m.url)}" ${o.lg ? 'controls' : ''} muted playsinline preload="metadata"></video>` : `<div${more}><img src="${esc(m.url)}" loading="lazy" alt=""></div>`;
    }).join('')}</div>` : '';
    const comment = p.link && s.link_in_comment === '1'
      ? `<div class="fb__comment"><img src="${esc(pageImg())}" alt=""><div><b>${esc(pageName())}</b>${p.product_slug ? 'Xem chi tiết và giá mới nhất' : 'Đọc thêm trên website'}: <a>${esc(p.link.replace(/\?.*$/, ''))}</a></div></div>` : '';
    const when = p.published_at ? fmtDT(p.published_at) : p.scheduled_at ? fmtDT(p.scheduled_at) : 'Chưa đặt giờ';
    return `<div class="fb ${o.lg ? 'fb--lg' : ''}"><div class="fb__head"><img src="${esc(pageImg())}" alt=""><div><b>${esc(pageName())}</b><small>${when} · ${ic('globe')}</small></div></div>
      <div class="fb__text ${o.full ? '' : 'is-clamped'}">${fmtMsg(p.message || '')}</div>${o.full ? '' : '<button class="fb__more" type="button">Xem thêm</button>'}${mediaHtml}
      ${o.lg ? `<div class="fb__bar"><span>${ic('heart')}Thích</span><span>${ic('comment')}Bình luận</span><span>${ic('share')}Chia sẻ</span></div>` : ''}${comment}</div>`;
  }
  function metricsHtml(m) {
    if (!m) return '<span class="muted small">Chưa có số liệu</span>';
    const reach = m.reach ?? m.views;
    return `<div class="metrics">${reach != null ? `<span title="Tiếp cận">${ic('eye')}<b>${n0(reach)}</b></span>` : ''}<span title="Cảm xúc">${ic('heart')}<b>${n0(m.reactions)}</b></span><span title="Bình luận">${ic('comment')}<b>${n0(m.comments)}</b></span><span title="Chia sẻ">${ic('share')}<b>${n0(m.shares)}</b></span></div>`;
  }
  function postCard(p, o = {}) {
    const acts = {
      draft: `<button class="btn btn--sm btn--ok" data-a="approve">${ic('check')}Duyệt</button><button class="btn btn--sm" data-a="edit">${ic('edit')}Sửa</button><button class="btn btn--sm btn--ghost" data-a="rewrite" title="Claude viết lại bài này">${ic('sparkle')}Viết lại</button><span class="sp"></span><button class="btn btn--sm btn--danger-ghost" data-a="reject">Bỏ</button>`,
      approved: `<button class="btn btn--sm" data-a="edit">${ic('edit')}Sửa</button><button class="btn btn--sm btn--ghost" data-a="unapprove">Huỷ duyệt</button><span class="sp"></span><button class="btn btn--sm btn--fb" data-a="publish">${ic('send')}Đăng ngay</button>`,
      failed: `<button class="btn btn--sm btn--fb" data-a="publish">${ic('refresh')}Thử đăng lại</button><button class="btn btn--sm" data-a="edit">${ic('edit')}Sửa</button><span class="sp"></span><button class="btn btn--sm btn--danger-ghost" data-a="reject">Bỏ</button>`,
      rejected: `<button class="btn btn--sm" data-a="restore">Khôi phục</button><span class="sp"></span><button class="btn btn--sm btn--danger-ghost" data-a="delete">${ic('trash')}Xoá hẳn</button>`,
      published: `${metricsHtml(p.metrics)}<span class="sp"></span>${p.fb_url ? `<a class="btn btn--sm" href="${esc(p.fb_url)}" target="_blank" rel="noopener">${ic('external')}Facebook</a>` : ''}`,
      publishing: '<span class="muted small">Đang tải lên Facebook…</span>',
    }[p.status] || '';
    return `<article class="post" data-id="${p.id}">
      <div class="post__meta">${o.select && EDITABLE.includes(p.status) ? `<label class="post__sel" title="Chọn"><input type="checkbox" data-sel="${p.id}"></label>` : ''}<span class="chip chip--${p.status}">${STATUS[p.status]}</span><span class="pl" data-p="${p.pillar}">${PILLAR[p.pillar]}</span><span class="chip">${FORMAT[p.format] || p.format}</span>${p.writer === 'mau' ? '<span class="chip chip--draft" title="Viết theo mẫu vì chưa kết nối Claude">mẫu</span>' : ''}${creativeChip(p)}${p.idea ? `<span class="chip chip--ai" title="${esc(p.idea.title)}">${ic('bulb', 'ic--sm')}nghiên cứu</span>` : ''}${p.sched_hash ? `<span class="chip chip--published" title="Đã đặt lịch trên Facebook — tới giờ Facebook tự đăng">${ic('fb', 'ic--sm')}đã hẹn trên FB</span>` : ''}${p.slot_kind === 'news' ? '<span class="chip">tin trong ngày</span>' : ''}${p.audit_verdict ? `<span class="chip ${p.audit_verdict === 'ok' ? 'chip--published' : 'chip--draft'}" title="${esc(p.audit_note || '')}">${p.audit_verdict === 'ok' ? 'đã kiểm duyệt' : p.audit_verdict === 'major' ? 'kiểm duyệt: lỗi nặng' : 'kiểm duyệt: lỗi nhỏ'}</span>` : ''}${p.pillar === 'tin-tuc' && p.status === 'approved' && !p.sched_hash ? `<span class="chip" title="${esc(p.news_check || 'Claude sẽ kiểm tra lại nguồn trước giờ đăng rồi mới hẹn giờ')}">${p.news_checked_at ? 'đã kiểm tra lại tin' : 'chờ kiểm tra tin'}</span>` : ''}<time>${ic('clock', 'ic--sm')}${fmtDT(p.published_at || p.scheduled_at)}</time></div>
      ${p.subject ? `<div class="post__about">Về: <b>${esc(p.subject.name)}</b>${p.subject.price ? ' · ' + esc(p.subject.price) : ''}</div>` : ''}
      ${p.error ? `<div class="post__err">${ic('alert')}<span>${esc(p.error)}</span>${p.status === 'draft' && /^Chưa tự duyệt/.test(p.error) ? `<button class="btn btn--sm" data-a="autofix" title="Claude sửa đúng các lỗi này, kiểm tra lại, đạt thì tự duyệt" style="margin-left:auto;flex:none">${ic('sparkle')}Claude tự sửa</button>` : ''}</div>` : ''}
      <div class="post__body" data-open="${p.id}" title="Bấm để mở">${fbPreview(p)}</div>
      <div class="post__act">${acts}</div></article>`;
  }
  function creativeChip(p) {
    const k = p.creative && p.creative.kind;
    return k === 'reel' ? `<span class="chip chip--design">${ic('film', 'ic--sm')}reel hoạt cảnh</span>` : k === 'image' ? `<span class="chip chip--design">${ic('image', 'ic--sm')}ảnh thiết kế</span>` : k === 'diagram' ? `<span class="chip chip--design">${ic('image', 'ic--sm')}sơ đồ</span>` : '';
  }
  const ACT_MSG = { approve: 'Đã duyệt — sẽ đăng đúng giờ', publish: 'Đã đăng lên Facebook', rewrite: 'Claude đã viết lại bài', reject: 'Đã bỏ bài', restore: 'Đã khôi phục về Chờ duyệt', unapprove: 'Đã huỷ duyệt', delete: 'Đã xoá bài' };
  async function postAction(id, a, btn) {
    if (a === 'edit') return openPost(id);
    if (a === 'publish' && !(await confirmDlg('Đăng bài này lên Facebook ngay?', 'Bài sẽ hiện công khai trên page ngay lập tức.', 'Đăng ngay', true))) return;
    if (a === 'delete' && !(await confirmDlg('Xoá hẳn bài này?', 'Bài sẽ bị xoá khỏi app và không khôi phục được.', 'Xoá', true))) return;
    try {
      await busy(btn, async () => {
        if (a === 'delete') await api('/posts/' + id, { method: 'DELETE' });
        else if (a === 'autofix') {
          const r = await api(`/posts/${id}/autofix`, { method: 'POST' });
          toast(r.ok ? (r.status === 'approved' ? 'Claude đã sửa xong — bài đã được duyệt' : 'Bài đã qua kiểm tra') : 'Claude chưa sửa được: ' + r.issues.join('; '), !r.ok);
          return;
        } else await api(`/posts/${id}/${a}`, { method: 'POST' });
        toast(ACT_MSG[a]);
      });
    } catch { /* đã báo lỗi */ }
    route();
  }

  // ---------- Trình sửa bài ----------
  async function openPost(id) {
    let p;
    try { p = await api('/posts/' + id); } catch (e) { toast(e.message, true); return; }
    const s = STATE.settings;
    const editable = EDITABLE.includes(p.status) || p.status === 'rejected';
    const media = p.media.filter(m => !m.missing).map(m => ({ ...m }));
    const free = STATE.upcoming.filter(u => !u.post).slice(0, 4);
    let dirty = false;
    const head = `<div class="drawer__head"><h2>Bài #${p.id}</h2><span class="chip chip--${p.status}">${STATUS[p.status]}</span><span class="pl" data-p="${p.pillar}">${PILLAR[p.pillar]}</span><span class="chip">${FORMAT[p.format] || p.format}</span><span class="sp"></span>${STATE.settings.ig_user_id && ['approved', 'published'].includes(p.status) ? `<button class="btn btn--sm" data-to-ig="${p.id}">${ic('ig')}Tạo bản Instagram</button>` : ''}${p.fb_url ? `<a class="btn btn--sm" href="${esc(p.fb_url)}" target="_blank" rel="noopener">${ic('external')}Xem trên Facebook</a>` : ''}<button class="iconbtn" data-x aria-label="Đóng">${ic('x')}</button></div>`;
    const info = `<div class="card"><dl class="kv">
        <dt>Về</dt><dd>${p.subject ? `<a href="${esc(p.subject.url)}" target="_blank" rel="noopener">${esc(p.subject.name)}</a>${p.subject.price ? ' · ' + esc(p.subject.price) : ''}` : '—'}</dd>
        <dt>Link web</dt><dd>${p.link ? `<a href="${esc(p.link)}" target="_blank" rel="noopener">${esc(p.link.replace(/\?.*$/, ''))}</a> <span class="faint">(${s.link_in_comment === '1' ? 'ở bình luận đầu' : 'cuối bài'}, có mã theo dõi)</span>` : '—'}</dd>
        <dt>Người viết</dt><dd>${p.writer === 'mau' ? 'Mẫu có sẵn (chưa kết nối Claude)' : esc(p.writer || '—')}</dd>
        ${p.idea ? `<dt>Nghiên cứu</dt><dd>${esc(p.idea.title)}<br>${p.idea.sources.map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title || x.url)}</a>`).join(' · ')}</dd>` : ''}
        ${p.creative && p.creative.overlay && p.creative.overlay.headline ? `<dt>Chữ trên ảnh</dt><dd><b>${esc(p.creative.overlay.headline)}</b>${(p.creative.overlay.points || []).map(x => '<br>· ' + esc(x)).join('')}</dd>` : ''}
        ${p.published_at ? `<dt>Đã đăng</dt><dd>${fmtDT(p.published_at)}</dd>` : ''}
      </dl></div>`;
    let left;
    if (editable) {
      left = `${p.error ? note('err', '<b>Lần đăng trước bị lỗi:</b> ' + esc(p.error)) : ''}
        <div class="card"><label class="field"><span>Nội dung bài</span><textarea class="inp editor" id="edMsg" spellcheck="false">${esc(p.message)}</textarea>
          <div class="counter"><span id="edCount"></span><span>Ctrl+S để lưu · Esc để đóng</span></div></label></div>
        <div class="card"><div class="fields">
          <label class="field"><span>${ic('clock', 'ic--sm')}Giờ đăng</span><input type="datetime-local" class="inp" id="edAt" value="${toLocalInput(p.scheduled_at)}" style="max-width:260px">
            ${free.length ? `<div class="quick">${free.map(u => `<button type="button" data-at="${u.at}">${fmtDT(u.at)}</button>`).join('')}</div><small>Các khung giờ còn trống</small>` : ''}</label>
          <div class="field"><span>${ic('image', 'ic--sm')}Ảnh/video</span><div class="thumbs" id="edMedia"></div><small>Nhiều ảnh → album (tối đa 10). Video dọc 9:16 → Reel.</small></div>
        </div></div>${info}`;
    } else {
      left = `<div class="card"><div class="card__head"><h2>Số liệu</h2><span class="muted">${p.metrics_at ? 'cập nhật ' + relTime(logDate(p.metrics_at)) : ''}</span></div>${metricsHtml(p.metrics)}</div>${info}`;
    }
    const foot = editable ? `<div class="drawer__foot">
        ${p.status === 'rejected' ? `<button class="btn btn--danger-ghost" data-do="delete">${ic('trash')}Xoá hẳn</button>` : `<button class="btn btn--danger-ghost" data-do="reject">Bỏ bài</button>`}
        <span class="sp"></span>
        <button class="btn btn--ghost" data-do="design" title="Tạo ảnh thiết kế 1080×1350 từ ảnh sản phẩm + chữ Claude viết">${ic('image')}Thiết kế ảnh</button>
        ${p.product_slug ? `<button class="btn btn--ghost" data-do="reel" title="Dựng reel 9:16 khoảng 14 giây từ ảnh sản phẩm">${ic('film')}Dựng reel</button>` : ''}
        <button class="btn btn--ghost" data-do="rewrite">${ic('sparkle')}Viết lại bằng Claude</button>
        <button class="btn" data-save data-do="save">Lưu</button>
        ${p.status === 'draft' ? `<button class="btn btn--ok" data-do="approve">${ic('check')}Lưu &amp; duyệt</button>` : ''}
        ${p.status === 'rejected' ? `<button class="btn btn--primary" data-do="restore">Khôi phục</button>` : ''}
        ${p.status === 'approved' || p.status === 'failed' ? `<button class="btn btn--fb" data-do="publish">${ic('send')}Đăng ngay</button>` : ''}
      </div>` : `<div class="drawer__foot"><span class="sp"></span><button class="btn" data-x>Đóng</button></div>`;
    const dr = drawer(`${head}<div class="drawer__body"><div class="stack">${left}</div><div class="drawer__preview"><div class="sec-title" style="margin:0">Xem trước trên Facebook</div><div id="edPrev"></div></div></div>${foot}`, {
      beforeClose: () => dirty ? confirmDlg('Đóng mà không lưu?', 'Những thay đổi bạn vừa sửa sẽ mất.', 'Đóng, không lưu', true) : true,
    });
    const el = dr.el;
    const cur = () => ({ ...p, message: editable ? $('#edMsg', el).value : p.message, media, scheduled_at: editable && $('#edAt', el).value ? new Date($('#edAt', el).value).toISOString() : p.scheduled_at });
    const paint = () => {
      $('#edPrev', el).innerHTML = fbPreview(cur(), { lg: true, full: true });
      if (editable) {
        const v = $('#edMsg', el).value;
        $('#edCount', el).textContent = `${v.length} ký tự · ${v.split('\n').length} dòng`;
      }
    };
    paint();
    if (editable) {
      const ta = $('#edMsg', el);
      const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.max(320, ta.scrollHeight + 4) + 'px'; };
      grow();
      ta.addEventListener('input', () => { dirty = true; grow(); paint(); });
      $('#edAt', el).addEventListener('input', () => { dirty = true; paint(); });
      $$('.quick [data-at]', el).forEach(b => b.onclick = () => { $('#edAt', el).value = toLocalInput(b.dataset.at); dirty = true; paint(); });
      mediaEditor($('#edMedia', el), media, () => { dirty = true; paint(); });
      setTimeout(() => ta.focus({ preventScroll: true }), 50);
    }
    const save = async () => {
      const body = { message: $('#edMsg', el).value, media: media.map(m => m.type === 'web' ? { type: 'web', url: m.url } : { type: 'media', id: m.id }) };
      const at = $('#edAt', el).value;
      if (at) body.scheduled_at = new Date(at).toISOString();
      await api('/posts/' + p.id, { method: 'PUT', body });
      dirty = false;
    };
    $$('[data-do]', el).forEach(b => b.onclick = async () => {
      const a = b.dataset.do;
      if (a === 'publish' && !(await confirmDlg('Đăng bài này lên Facebook ngay?', 'Bài sẽ hiện công khai trên page ngay lập tức.', 'Đăng ngay', true))) return;
      if (a === 'delete' && !(await confirmDlg('Xoá hẳn bài này?', 'Bài sẽ bị xoá khỏi app và không khôi phục được.', 'Xoá', true))) return;
      if (a === 'rewrite' && dirty && !(await confirmDlg('Viết lại bài?', 'Nội dung bạn đang sửa sẽ được thay bằng bài Claude viết mới.', 'Viết lại'))) return;
      try {
        await busy(b, async () => {
          if (a === 'save') { await save(); toast('Đã lưu bài #' + p.id); }
          else if (a === 'approve') { await save(); await api(`/posts/${p.id}/approve`, { method: 'POST' }); toast(`Đã duyệt — đăng lúc ${fmtDT(cur().scheduled_at)}`); }
          else if (a === 'publish') { if (dirty) await save(); await api(`/posts/${p.id}/publish`, { method: 'POST' }); toast('Đã đăng lên Facebook'); }
          else if (a === 'rewrite') { await api(`/posts/${p.id}/rewrite`, { method: 'POST' }); dirty = false; toast('Claude đã viết lại bài'); }
          else if (a === 'design' || a === 'reel') { if (dirty) await save(); await api(`/posts/${p.id}/redesign`, { method: 'POST', body: { kind: a === 'reel' ? 'reel' : 'image' } }); dirty = false; toast(a === 'reel' ? 'Đã dựng reel hoạt cảnh' : 'Đã thiết kế ảnh mới'); }
          else if (a === 'delete') await api('/posts/' + p.id, { method: 'DELETE' });
          else { await api(`/posts/${p.id}/${a}`, { method: 'POST' }); toast(ACT_MSG[a]); }
        });
      } catch { if (a !== 'publish') return; }
      await dr.close(true);
      route();
      if (['rewrite', 'restore', 'design', 'reel'].includes(a)) openPost(p.id);
    });
  }

  // Sửa danh sách ảnh/video của một bài
  function mediaEditor(box, list, onChange) {
    const draw = () => {
      box.innerHTML = list.map((m, i) => `<div class="thumb">${m.kind === 'video' ? `<video src="${esc(m.url)}" muted preload="metadata"></video><span class="chip chip--dark">Video</span>` : `<img src="${esc(m.url)}" alt="">${m.type === 'web' ? '<span class="chip">Ảnh web</span>' : ''}`}<button type="button" data-i="${i}" aria-label="Gỡ">${ic('x')}</button></div>`).join('')
        + `<button type="button" class="thumb thumb--add">${ic('plus')}Từ kho</button>`;
      $$('[data-i]', box).forEach(b => b.onclick = () => { list.splice(Number(b.dataset.i), 1); draw(); if (onChange) onChange(list); });
      $('.thumb--add', box).onclick = async () => {
        const picked = await pickMedia(list.filter(m => m.type === 'media').map(m => m.id));
        if (!picked) return;
        const web = list.filter(m => m.type === 'web');
        list.length = 0;
        list.push(...web, ...picked.map(x => ({ type: 'media', id: x.id, kind: x.kind, url: x.url })));
        draw();
        if (onChange) onChange(list);
      };
    };
    draw();
  }

  function tileHtml(m, o = {}) {
    return `<button type="button" class="tile ${o.on ? 'is-on' : ''}" data-id="${m.id}"><div class="tile__img">${m.kind === 'video'
      ? `<video src="${esc(m.url)}#t=0.5" muted preload="metadata"></video><div class="tile__play"><span>${ic('play')}</span></div>`
      : `<img src="${esc(m.url)}" loading="lazy" alt="">`}<div class="tile__badges"><span class="chip chip--${m.source}">${SRC[m.source] || m.source}</span>${m.used_count ? `<span class="chip chip--dark r">Đã đăng ${m.used_count}</span>` : ''}</div>${o.check ? `<span class="tile__check">${ic('check')}</span>` : ''}</div>
      <div class="tile__body"><b>${esc(m.product_name || TOPIC[m.topic] || 'Chưa phân loại')}</b><span>${esc(m.note || (m.product_name ? TOPIC[m.topic] : '') || 'Chưa có ghi chú')}</span></div></button>`;
  }

  async function pickMedia(selected) {
    const list = await api('/media');
    return new Promise(res => {
      const sel = new Set(selected.map(Number));
      let filter = 'all', result = null;
      const d = modal({
        title: 'Chọn ảnh/video từ kho', sub: 'Bấm để chọn hoặc bỏ chọn. Ảnh thật giúp bài không bị Facebook gắn nhãn AI.', size: 'lg',
        body: list.length ? `<div class="seg" id="pmSeg">${[['all', 'Tất cả'], ['image', 'Ảnh'], ['video', 'Video'], ['unused', 'Chưa đăng']].map(([k, l]) => `<button type="button" data-f="${k}" aria-pressed="${k === filter}">${l}</button>`).join('')}</div><div class="mgrid" id="pmGrid"></div>`
          : emptyState('image', 'Kho đang trống', 'Thêm ảnh/video thật của cửa hàng vào kho trước.', '<a class="btn btn--primary" href="#/media">Mở kho ảnh/video</a>'),
        foot: `<span class="muted small" id="pmN"></span><span class="sp"></span><button class="btn" data-x>Huỷ</button>${list.length ? '<button class="btn btn--primary" id="pmOk">Dùng file đã chọn</button>' : ''}`,
      });
      const draw = () => {
        const g = $('#pmGrid', d);
        if (!g) return;
        const rows = list.filter(m => filter === 'all' || (filter === 'unused' ? !m.used_count : m.kind === filter));
        g.innerHTML = rows.map(m => tileHtml(m, { check: true, on: sel.has(m.id) })).join('') || '<p class="muted">Không có file phù hợp.</p>';
        $$('.tile', g).forEach(t => t.onclick = () => { const id = Number(t.dataset.id); sel.has(id) ? sel.delete(id) : sel.add(id); t.classList.toggle('is-on'); $('#pmN', d).textContent = `Đã chọn ${sel.size} file`; });
        $('#pmN', d).textContent = `Đã chọn ${sel.size} file`;
      };
      $$('#pmSeg button', d).forEach(b => b.onclick = () => { filter = b.dataset.f; $$('#pmSeg button', d).forEach(x => x.setAttribute('aria-pressed', x === b)); draw(); });
      if ($('#pmOk', d)) $('#pmOk', d).onclick = () => { result = list.filter(m => sel.has(m.id)); d.close(); };
      draw();
      d.addEventListener('close', () => res(result));
    });
  }

  // Ô tìm sản phẩm / bài kiến thức
  function subjectPicker(box, onPick, kinds = 'product,combo,article', initial = null) {
    let cur = initial, t;
    const draw = () => {
      if (cur) {
        box.innerHTML = `<div class="picked">${cur.image ? `<img src="${esc(cur.image)}" alt="">` : ''}<span><b>${esc(cur.name)}</b><br><small class="muted">${esc(cur.sub || kindLabel(cur))}</small></span><button type="button" class="iconbtn" aria-label="Bỏ chọn">${ic('x')}</button></div>`;
        $('button', box).onclick = () => { cur = null; onPick(null); draw(); $('input', box).focus(); };
        return;
      }
      box.innerHTML = `<div class="search">${ic('search')}<input class="inp" placeholder="Gõ tên: viscaria, dignics, giật xoáy…" autocomplete="off"></div><div class="results"></div>`;
      const q = $('input', box), out = $('.results', box);
      q.oninput = () => {
        clearTimeout(t);
        t = setTimeout(async () => {
          const v = q.value.trim();
          if (!v) { out.innerHTML = ''; return; }
          const rows = await api(`/catalog?kind=${kinds}&q=${encodeURIComponent(v)}`).catch(() => []);
          out.innerHTML = rows.length ? rows.slice(0, 20).map((r, i) => `<button type="button" class="res" data-i="${i}">${r.image ? `<img src="${esc(r.image)}" alt="" loading="lazy">` : '<span class="ph"></span>'}<span><b>${esc(r.name)}</b><small>${esc(kindLabel(r))}</small></span>${r.in_stock === 0 ? '<span class="chip">Hết hàng</span>' : ''}</button>`).join('')
            : '<p class="muted small" style="margin:6px 2px">Không thấy. Thử từ khoá khác hoặc bấm "Đồng bộ ngay" ở Cài đặt → Kết nối.</p>';
          $$('.res', out).forEach(b => b.onclick = () => { cur = rows[Number(b.dataset.i)]; onPick(cur); draw(); });
        }, 220);
      };
    };
    draw();
  }

  // ---------- Viết bài mới ----------
  async function openNewPost(o = {}) {
    if (!STATE) return;
    const s = STATE.settings;
    const free = STATE.upcoming.filter(u => !u.post);
    const atIso = o.at || (free[0] && free[0].at) || '';
    const hasKey = s.engine !== 'template';
    const d = modal({
      title: 'Viết bài mới',
      sub: hasKey ? `Claude${s.engine === 'claude-code' ? ' (qua Claude Code, tài khoản của bạn)' : ''} viết dựa trên dữ liệu thật của bongbanviet.com và ảnh trong kho. Để trống mục nào thì app tự chọn mục đó.` : '<b>Chưa kết nối Claude</b> — bài sẽ được viết theo mẫu có sẵn. Bật Claude Code ở <a href="#/settings/ket-noi">Cài đặt → Kết nối</a> để bài tự nhiên hơn.',
      size: 'lg',
      body: `<div class="field"><span>Loại bài</span><div class="pillars">${[['', 'Tự chọn'], ...Object.entries(PILLAR)].map(([k, l]) => `<label class="pcard" ${k ? `data-p="${k}"` : ''}><input type="radio" name="pillar" value="${k}" ${k === (o.pillar || '') ? 'checked' : ''}><b>${l}</b><small>${PILLAR_DESC[k]}</small></label>`).join('')}</div></div>
        <div class="grid g2">
          <div class="field"><span>Về sản phẩm / bài kiến thức <small class="faint">(tuỳ chọn)</small></span><div id="ngSubj"></div></div>
          <label class="field"><span>Giờ đăng</span><input class="inp" type="datetime-local" id="ngAt" value="${toLocalInput(atIso)}">
            ${free.length ? `<div class="quick">${free.slice(0, 4).map(u => `<button type="button" data-at="${u.at}">${fmtDT(u.at)}</button>`).join('')}</div><small>Khung giờ còn trống trong 7 ngày tới</small>` : ''}</label>
        </div>
        <div class="field"><span>Ảnh/video <small class="faint">(tuỳ chọn — để trống, app dùng ảnh sản phẩm hoặc ảnh phù hợp trong kho)</small></span><div class="thumbs" id="ngMedia"></div></div>`,
      foot: `<span class="muted small">${hasKey ? 'Thường mất 10–40 giây' : ''}</span><span class="sp"></span><button class="btn" data-x>Huỷ</button><button class="btn btn--primary" id="doGen">${ic('sparkle')}Viết bài</button>`,
    });
    let subject = null;
    const media = [];
    subjectPicker($('#ngSubj', d), v => { subject = v; });
    mediaEditor($('#ngMedia', d), media);
    $$('.quick [data-at]', d).forEach(b => b.onclick = () => { $('#ngAt', d).value = toLocalInput(b.dataset.at); });
    $('#doGen', d).onclick = async () => {
      const body = { media_ids: media.filter(m => m.type === 'media').map(m => m.id) };
      const pillar = ($('input[name=pillar]:checked', d) || {}).value;
      if (pillar) body.pillar = pillar;
      const at = $('#ngAt', d).value;
      if (at) {
        const iso = new Date(at).toISOString();
        if (new Date(iso) < Date.now()) { toast('Giờ đăng đã qua — chọn thời điểm trong tương lai', true); return; }
        body.scheduled_at = iso;
      }
      if (subject) { if (subject.kind === 'article') body.article_slug = subject.slug; else body.product_slug = subject.ref; }
      const bodyEl = $('.dlg__body', d), footEl = $('.dlg__foot', d);
      bodyEl.classList.add('hidden'); footEl.classList.add('hidden');
      const w = document.createElement('div');
      w.className = 'writing';
      w.innerHTML = `${ic('sparkle')}<b>${hasKey ? 'Claude đang viết bài…' : 'Đang soạn bài theo mẫu…'}</b><span class="muted small">Đang đọc dữ liệu sản phẩm, chọn ảnh và viết nội dung. Đừng đóng cửa sổ này.</span>`;
      bodyEl.after(w);
      d.dataset.lock = '1';
      try {
        const p = await api('/posts/generate', { method: 'POST', body });
        delete d.dataset.lock;
        d.close();
        toast('Đã viết xong bài #' + p.id + ' — xem và duyệt');
        await route();
        openPost(p.id);
      } catch (e) {
        delete d.dataset.lock;
        w.remove(); bodyEl.classList.remove('hidden'); footEl.classList.remove('hidden');
        toast(e.message, true);
      }
    };
  }

  // ---------- Tổng quan ----------
  function setupSteps() {
    const s = STATE.settings, c = STATE.counts, m = STATE.media;
    return [
      { ok: isConnected(), t: 'Kết nối Facebook page', d: 'Dán token, chọn page — khoảng 5 phút', href: '#/settings/ket-noi' },
      { ok: s.engine !== 'template', t: 'Kết nối Claude viết bài', d: 'Dùng Claude Code trên máy — không cần API key', href: '#/settings/ket-noi' },
      { ok: (m.r || 0) >= 10, t: 'Thêm ảnh/video thật', d: `${m.r || 0}/10 file — tránh bị gắn nhãn AI`, href: '#/media' },
      { ok: (c.approved || 0) + (c.published || 0) > 0, t: 'Duyệt bài đầu tiên', d: 'Xem trước đúng như trên Facebook', href: '#/queue/draft' },
      { ok: s.autopilot === '1', t: 'Bật tự lái', d: 'Claude tự nghiên cứu, viết, thiết kế, đăng và tối ưu', href: '#/autopilot' },
    ];
  }
  function timeline() {
    const s = STATE.settings, up = STATE.upcoming;
    if (!up.length) return emptyState('calendar', 'Chưa đặt giờ đăng', 'Chọn giờ và ngày đăng để app tự lập lịch.', '<a class="btn btn--primary" href="#/settings/lich">Đặt lịch đăng</a>');
    let html = '', last = '';
    const autoWrite = s.auto_generate === '1' && s.engine !== 'template';
    for (const u of up) {
      const d = new Date(u.at), k = dayKey(d);
      if (k !== last) { html += `<div class="tl__day">${dayLabel(d)}</div>`; last = k; }
      html += u.post
        ? `<button class="tl__item" data-open="${u.post.id}"><time>${hm(d)}</time><span class="t">${esc(u.post.title || PILLAR[u.post.pillar])}</span><span class="inline"><span class="pl" data-p="${u.post.pillar}">${FORMAT[u.post.format] || ''}</span><span class="chip chip--${u.post.status}">${STATUS[u.post.status]}</span></span></button>`
        : u.news ? `<div class="tl__item is-empty"><time>${hm(d)}</time><span class="t">Tin trong ngày — Claude quét tin và viết trước ${esc(s.news_check_hours)} giờ (không có tin mới thì để trống)</span></div>`
        : `<button class="tl__item is-empty" data-slot="${u.at}"><time>${hm(d)}</time><span class="t">Trống — ${autoWrite ? `Claude sẽ tự viết trước ${esc(s.lead_days)} ngày` : 'bấm để viết bài'}</span>${ic('plus', 'ic--sm')}</button>`;
    }
    return `<div class="tl">${html}</div>`;
  }
  const mixHtml = () => `<div class="mix">${Object.entries(STATE.mix.pillars).map(([k, m]) => `<div class="mix__row" data-p="${k}"><span class="pl" data-p="${k}">${esc(PILLAR[k])}</span><div class="mix__bar"><i style="width:${m.actual}%"></i><s style="left:${m.target}%"></s></div><span class="num">${m.actual}% / ${m.target}%</span></div>`).join('')}</div>`;
  const logHtml = (rows, full) => rows.length ? `<div class="log ${full ? 'log--full' : ''}">${rows.map(l => `<div class="log__row ${esc(l.level)}">${ic(l.level === 'info' ? 'check' : 'alert')}<time>${fmtDT(logDate(l.at).toISOString())}</time><span>${esc(l.msg)}</span></div>`).join('')}</div>` : '<p class="muted small">Chưa có hoạt động.</p>';
  const engOf = p => { const m = p.metrics || {}; return (+m.reactions || 0) + (+m.comments || 0) + (+m.shares || 0); };
  const reachOf = p => { const m = p.metrics || {}; return Number(m.reach ?? m.views ?? 0); };
  const kpi = (icon, label, val, foot, href, cls = '') => `<a class="card kpi ${cls}" href="${href}"><span class="kpi__label">${ic(icon)}${label}</span><span class="kpi__val num">${val}</span><span class="kpi__foot">${foot}</span></a>`;

  async function viewHome(_, seq) {
    const s = STATE.settings, c = STATE.counts;
    const h = new Date().getHours();
    const hello = h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
    const todayN = STATE.upcoming.filter(u => u.post && dayKey(new Date(u.at)) === dayKey(new Date())).length;
    setHead('Tổng quan', `${hello}! ${todayN ? `Hôm nay còn ${todayN} bài sẽ đăng.` : 'Hôm nay không còn bài nào chờ đăng.'}`, `<button class="btn" id="btnTick">${ic('refresh')}Chạy kiểm tra</button>`);
    const [pub, appr] = await Promise.all([api('/posts?status=published'), api('/posts?status=approved')]);
    if (stale(seq)) return;
    const since = Date.now() - 30 * 864e5;
    const p30 = pub.filter(p => new Date(p.published_at) >= since);
    const next = appr.filter(p => new Date(p.scheduled_at) > Date.now() - 6 * 36e5).sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at))[0];
    const steps = setupSteps(), done = steps.filter(x => x.ok).length, nextStep = steps.findIndex(x => !x.ok);
    view.innerHTML = `
      ${done < steps.length ? `<div class="card setup" style="margin-bottom:16px"><h2>Thiết lập để chạy tự động</h2><p>Hoàn thành ${done}/${steps.length} bước. Làm lần lượt — mỗi bước chỉ vài phút.</p>
        <div class="setup__bar"><i style="width:${done / steps.length * 100}%"></i></div>
        <div class="setup__steps">${steps.map((x, i) => `<a class="step ${x.ok ? 'is-done' : ''} ${i === nextStep ? 'is-next' : ''}" href="${x.href}"><span class="step__n">${x.ok ? ic('check', 'ic--sm') : i + 1}</span><b>${x.t}</b><small>${x.d}</small></a>`).join('')}</div></div>` : ''}
      <div class="grid g4" style="margin-bottom:16px">
        ${kpi('inbox', 'Chờ duyệt', n0(c.draft), c.draft ? 'Bấm để xem và duyệt' : 'Không có bài cần duyệt', '#/queue/draft')}
        ${kpi('clock', 'Đã duyệt, chờ đăng', n0(c.approved), s.paused === '1' ? 'Tự đăng đang tạm dừng' : 'Tự đăng khi tới giờ', '#/calendar')}
        ${kpi('send', 'Đã đăng 30 ngày', n0(p30.length), `${n0(p30.reduce((a, p) => a + reachOf(p), 0))} lượt tiếp cận`, '#/published')}
        ${kpi('heart', 'Tương tác 30 ngày', n0(p30.reduce((a, p) => a + engOf(p), 0)), 'cảm xúc + bình luận + chia sẻ', '#/published')}
      </div>
      ${c.failed ? `<a href="#/queue/failed" style="display:block;margin-bottom:16px;text-decoration:none">${note('err', `<b>${c.failed} bài đăng lỗi</b> — bấm để xem lý do và thử lại.`)}</a>` : ''}
      <div class="grid g-main">
        <div class="stack">
          <div class="card"><div class="card__head"><h2>7 ngày tới</h2><a class="small" href="#/calendar">Mở lịch tháng →</a></div>${timeline()}</div>
          <div class="card"><div class="card__head"><h2>Tỷ lệ nội dung</h2><span class="muted">${STATE.mix.sample} bài gần nhất · vạch đen = mục tiêu</span></div>${mixHtml()}</div>
        </div>
        <div class="stack">
          <div class="card"><div class="card__head"><h2>Bài sắp đăng</h2>${next ? `<span class="chip chip--approved">${ic('clock')}${relTime(next.scheduled_at)}</span>` : ''}</div>
            ${next ? `<div class="post__body" data-open="${next.id}">${fbPreview(next, { lg: true })}</div>` : `<p class="muted small" style="margin:0">Chưa có bài nào đã duyệt. ${c.draft ? `<a href="#/queue/draft">Duyệt ${c.draft} bài đang chờ →</a>` : '<a href="#" data-new>Viết bài mới →</a>'}</p>`}</div>
          <div class="card"><div class="card__head"><h2>Hoạt động gần đây</h2><a class="small" href="#/log">Xem tất cả →</a></div>${logHtml(STATE.log.slice(0, 8))}</div>
        </div>
      </div>`;
    bindCommon(view);
    $$('[data-new]', view).forEach(a => a.addEventListener('click', e => e.preventDefault()));
    $('#btnTick').onclick = e => busy(e.currentTarget, async () => { await api('/tick', { method: 'POST' }); toast('Đã chạy một lượt: đồng bộ, đăng bài tới giờ, viết bài còn thiếu'); route(); }).catch(() => {});
  }

  // ---------- Lịch đăng ----------
  let calMonth = null;
  async function viewCalendar(_, seq) {
    if (!calMonth) { const n = new Date(); calMonth = new Date(n.getFullYear(), n.getMonth(), 1); }
    const y = calMonth.getFullYear(), m = calMonth.getMonth();
    const first = new Date(y, m, 1), last = new Date(y, m + 1, 0);
    const start = new Date(y, m, 1 - ((first.getDay() + 6) % 7));
    const end = new Date(y, m, last.getDate() + (6 - ((last.getDay() + 6) % 7)) + 1);
    setHead('Lịch đăng', 'Kéo thả bài sang ngày khác để đổi lịch. Bấm khung trống để viết bài cho đúng giờ đó.', `<a class="btn" href="#/settings/lich">${ic('settings')}Giờ đăng</a>`);
    const posts = await api(`/posts?from=${encodeURIComponent(start.toISOString())}&to=${encodeURIComponent(end.toISOString())}`);
    if (stale(seq)) return;
    const byId = new Map(posts.map(p => [String(p.id), p]));
    const byDay = {};
    for (const p of posts) (byDay[dayKey(new Date(p.published_at || p.scheduled_at))] ||= []).push(p);
    const times = postTimes(), days = postDays(), now = Date.now(), todayK = dayKey(new Date());
    let cells = '', freeN = 0, agenda = '';
    const calPost = p => {
      const d = new Date(p.published_at || p.scheduled_at);
      return `<button class="cal__post st-${p.status}" data-p="${p.pillar}" data-open="${p.id}" data-id="${p.id}" ${EDITABLE.includes(p.status) ? 'draggable="true"' : ''} title="${esc(STATUS[p.status] + ' · ' + PILLAR[p.pillar] + ' · ' + (p.title || ''))}"><span class="dot"></span><time>${hm(d)}</time><span>${esc(p.title || PILLAR[p.pillar])}</span></button>`;
    };
    for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
      const k = dayKey(d), list = (byDay[k] || []).sort((a, b) => new Date(a.published_at || a.scheduled_at) - new Date(b.published_at || b.scheduled_at));
      const out = d.getMonth() !== m, today = k === todayK;
      const past = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1) <= now;
      const off = !days.has(d.getDay());
      let slots = '';
      if (!off && !past) for (const t of times) {
        const [hh, mm] = t.split(':').map(Number);
        const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hh, mm);
        if (at.getTime() < now + 10 * 6e4) continue;
        if (list.some(p => Math.abs(new Date(p.published_at || p.scheduled_at) - at) <= 30 * 6e4)) continue;
        slots += `<button class="cal__slot" data-slot="${at.toISOString()}" title="Viết bài cho ${t}">${ic('plus')}${t}</button>`;
        if (!out) freeN++;
      }
      cells += `<div class="cal__day ${out ? 'is-out' : ''} ${today ? 'is-today' : ''} ${past && !today ? 'is-past' : ''} ${off && !out ? 'is-off' : ''}" data-day="${k}"><span class="cal__n">${d.getDate()}</span>${list.map(calPost).join('')}${slots}</div>`;
      if (!out && (list.length || slots)) {
        agenda += `<div class="tl__day">${dayLabel(d)}</div>` + list.map(p => `<button class="tl__item" data-open="${p.id}"><time>${hm(new Date(p.published_at || p.scheduled_at))}</time><span class="t">${esc(p.title || PILLAR[p.pillar])}</span><span class="chip chip--${p.status}">${STATUS[p.status]}</span></button>`).join('')
          + (slots ? `<div class="inline" style="padding:2px 0 6px">${slots}</div>` : '');
      }
    }
    const inMonth = posts.filter(p => new Date(p.published_at || p.scheduled_at).getMonth() === m);
    const cnt = st => inMonth.filter(p => p.status === st).length;
    view.innerHTML = `
      <div class="cal-head">
        <button class="iconbtn" id="calPrev" aria-label="Tháng trước">${ic('left')}</button><h2>Tháng ${m + 1}/${y}</h2><button class="iconbtn" id="calNext" aria-label="Tháng sau">${ic('right')}</button>
        <button class="btn btn--sm" id="calToday">Hôm nay</button>
        <span class="muted small">${cnt('published')} đã đăng · ${cnt('approved')} đã duyệt · ${cnt('draft')} chờ duyệt · ${freeN} khung trống</span>
        <div class="legend">${Object.entries(PILLAR).map(([k, l]) => `<span class="pl" data-p="${k}">${l}</span>`).join('')}</div>
      </div>
      <div class="cal">${['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(x => `<div class="cal__dow">${x}</div>`).join('')}${cells}</div>
      <div class="agenda">${agenda || emptyState('calendar', 'Tháng này chưa có lịch', 'Đặt giờ đăng ở Cài đặt để app tự lập lịch.')}</div>`;
    $('#calPrev').onclick = () => { calMonth = new Date(y, m - 1, 1); route(); };
    $('#calNext').onclick = () => { calMonth = new Date(y, m + 1, 1); route(); };
    $('#calToday').onclick = () => { calMonth = null; route(); };
    bindCommon(view);
    let dragId = null;
    $$('.cal__post[draggable="true"]', view).forEach(el => {
      el.ondragstart = e => { dragId = el.dataset.id; el.classList.add('is-dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); };
      el.ondragend = () => { el.classList.remove('is-dragging'); $$('.cal__day.is-over').forEach(x => x.classList.remove('is-over')); };
    });
    $$('.cal__day', view).forEach(cell => {
      cell.ondragover = e => { if (!dragId) return; e.preventDefault(); cell.classList.add('is-over'); };
      cell.ondragleave = e => { if (!cell.contains(e.relatedTarget)) cell.classList.remove('is-over'); };
      cell.ondrop = async e => {
        e.preventDefault(); cell.classList.remove('is-over');
        const id = dragId; dragId = null;
        const p = byId.get(String(id));
        if (!p) return;
        const old = new Date(p.scheduled_at);
        const [Y, M, D] = cell.dataset.day.split('-').map(Number);
        const nd = new Date(Y, M - 1, D, old.getHours(), old.getMinutes());
        if (dayKey(nd) === dayKey(old)) return;
        if (nd.getTime() < Date.now() + 5 * 6e4) { toast('Không thể dời bài về thời điểm đã qua', true); return; }
        try { await api('/posts/' + id, { method: 'PUT', body: { scheduled_at: nd.toISOString() } }); toast(`Đã dời bài #${id} sang ${fmtDT(nd.toISOString())}`); }
        catch (er) { toast(er.message, true); }
        route();
      };
    });
  }

  // ---------- Hàng chờ ----------
  async function viewQueue(arg, seq) {
    const F = { pending: 'draft,approved,failed', draft: 'draft', approved: 'approved', failed: 'failed', rejected: 'rejected' };
    const f = F[arg] ? arg : (sessionStorage.getItem('qf') || 'pending');
    sessionStorage.setItem('qf', f);
    const c = STATE.counts;
    const tabs = [['pending', 'Chưa đăng', (c.draft || 0) + (c.approved || 0) + (c.failed || 0)], ['draft', 'Chờ duyệt', c.draft || 0], ['approved', 'Đã duyệt', c.approved || 0], ['failed', 'Lỗi', c.failed || 0], ['rejected', 'Đã bỏ', c.rejected || 0]];
    setHead('Hàng chờ', 'Xem trước đúng như trên Facebook. Bài đã duyệt sẽ tự đăng khi tới giờ.', '');
    const list = await api('/posts?status=' + F[f]);
    if (stale(seq)) return;
    const byId = new Map(list.map(p => [String(p.id), p]));
    const drafts = list.filter(p => p.status === 'draft');
    view.innerHTML = `<div class="bar"><div class="seg">${tabs.map(([k, l, n]) => `<button data-f="${k}" aria-pressed="${k === f}">${l}${n ? `<i>${n}</i>` : ''}</button>`).join('')}</div><span class="sp"></span>
        ${drafts.length > 1 ? `<button class="btn btn--sm" id="selDrafts">${ic('check')}Chọn ${drafts.length} bài chờ duyệt</button>` : ''}</div>
      ${list.length ? `<div class="posts">${list.map(p => postCard(p, { select: true })).join('')}</div>`
        : emptyState('inbox', f === 'failed' ? 'Không có bài lỗi' : f === 'rejected' ? 'Không có bài đã bỏ' : 'Không có bài nào ở đây', 'Bấm "Viết bài mới" để Claude soạn một bài từ dữ liệu web và ảnh trong kho.', f === 'rejected' ? '' : `<button class="btn btn--primary" data-new>${ic('sparkle')}Viết bài mới</button>`)}
      <div id="bulk"></div>`;
    $$('.seg [data-f]', view).forEach(b => b.onclick = () => { location.hash = '#/queue/' + b.dataset.f; });
    bindCommon(view);
    const sel = new Set();
    const drawBulk = () => {
      const box = $('#bulk', view);
      if (!sel.size) { box.innerHTML = ''; return; }
      const nDraft = [...sel].filter(id => (byId.get(id) || {}).status === 'draft').length;
      box.innerHTML = `<div class="floatbar"><span>Đã chọn <b>${sel.size}</b> bài</span>${nDraft ? `<button class="btn btn--sm btn--ok" id="bkApprove">${ic('check')}Duyệt ${nDraft} bài</button>` : ''}<button class="btn btn--sm" id="bkReject">Bỏ</button><button class="btn btn--sm btn--ghost" id="bkClear">Bỏ chọn</button></div>`;
      if ($('#bkApprove')) $('#bkApprove').onclick = e => busy(e.currentTarget, async () => {
        let n = 0;
        for (const id of sel) if ((byId.get(id) || {}).status === 'draft') { await api(`/posts/${id}/approve`, { method: 'POST' }); n++; }
        toast(`Đã duyệt ${n} bài`); route();
      }).catch(() => route());
      $('#bkReject').onclick = async e => {
        if (!(await confirmDlg(`Bỏ ${sel.size} bài đã chọn?`, 'Bài sẽ chuyển sang mục "Đã bỏ" và không được đăng. Có thể khôi phục sau.', 'Bỏ bài', true))) return;
        busy(e.currentTarget, async () => { for (const id of sel) await api(`/posts/${id}/reject`, { method: 'POST' }); toast(`Đã bỏ ${sel.size} bài`); route(); }).catch(() => route());
      };
      $('#bkClear').onclick = () => { sel.clear(); $$('[data-sel]', view).forEach(x => { x.checked = false; x.closest('.post').classList.remove('is-selected'); }); drawBulk(); };
    };
    const toggle = (cb, on) => { cb.checked = on; cb.closest('.post').classList.toggle('is-selected', on); on ? sel.add(cb.dataset.sel) : sel.delete(cb.dataset.sel); };
    $$('[data-sel]', view).forEach(cb => { cb.onclick = e => e.stopPropagation(); cb.onchange = () => { toggle(cb, cb.checked); drawBulk(); }; });
    if ($('#selDrafts')) $('#selDrafts').onclick = () => { $$('[data-sel]', view).forEach(cb => toggle(cb, (byId.get(cb.dataset.sel) || {}).status === 'draft')); drawBulk(); };
  }

  // ---------- Đã đăng ----------
  let pubRange = 30, pubSort = 'new';
  async function viewPublished(_, seq) {
    setHead('Đã đăng & số liệu', 'Số liệu tự cập nhật 3 giờ/lần. Lượt tiếp cận cần quyền read_insights.', `<button class="btn" id="btnMetrics">${ic('refresh')}Cập nhật số liệu</button>`);
    const all = await api('/posts?status=published');
    if (stale(seq)) return;
    const list = pubRange ? all.filter(p => new Date(p.published_at) >= Date.now() - pubRange * 864e5) : all.slice();
    const score = p => { const m = p.metrics || {}; return (+m.reactions || 0) + (+m.comments || 0) * 2 + (+m.shares || 0) * 3; };
    const totReach = list.reduce((a, p) => a + reachOf(p), 0), totEng = list.reduce((a, p) => a + engOf(p), 0);
    const agg = {};
    for (const p of list) { const a = agg[p.pillar] ||= { n: 0, reach: 0, score: 0 }; a.n++; a.reach += reachOf(p); a.score += score(p); }
    const rows = Object.entries(agg).map(([k, a]) => ({ k, n: a.n, reach: a.reach / a.n, score: a.score / a.n })).sort((a, b) => b.score - a.score);
    const maxScore = Math.max(1, ...rows.map(r => r.score));
    const top = list.slice().sort((a, b) => score(b) - score(a)).slice(0, 3).filter(p => score(p) > 0);
    const sorted = list.slice().sort(pubSort === 'eng' ? (a, b) => engOf(b) - engOf(a) : pubSort === 'reach' ? (a, b) => reachOf(b) - reachOf(a) : (a, b) => new Date(b.published_at) - new Date(a.published_at));
    const thumb = p => { const m = (p.media || []).find(x => !x.missing && x.kind !== 'video'); return m ? `<img src="${esc(m.url)}" alt="" loading="lazy">` : `<span class="ph"></span>`; };
    const firstLine = p => esc((p.message || '').split('\n').find(l => l.trim()) || p.title || '');
    view.innerHTML = `
      <div class="bar"><div class="seg" id="rng">${[[7, '7 ngày'], [30, '30 ngày'], [90, '90 ngày'], [0, 'Tất cả']].map(([k, l]) => `<button data-r="${k}" aria-pressed="${k === pubRange}">${l}</button>`).join('')}</div><span class="sp"></span>
        <label class="inline small muted">Sắp xếp <select class="inp inp--sm" id="srt" style="width:auto">${[['new', 'Mới nhất'], ['eng', 'Tương tác cao'], ['reach', 'Tiếp cận cao']].map(([k, l]) => `<option value="${k}" ${k === pubSort ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <div class="grid g4" style="margin-bottom:16px">
        ${kpi('send', 'Bài đã đăng', n0(list.length), pubRange ? `trong ${pubRange} ngày` : 'từ trước tới nay', '#/calendar')}
        ${kpi('eye', 'Lượt tiếp cận', n0(totReach), list.length ? `TB ${n0(Math.round(totReach / list.length))}/bài` : '—', '#/published')}
        ${kpi('heart', 'Tương tác', n0(totEng), 'cảm xúc + bình luận + chia sẻ', '#/published')}
        ${kpi('zap', 'Tương tác TB/bài', list.length ? (totEng / list.length).toFixed(1) : '0', rows[0] ? `Tốt nhất: ${PILLAR[rows[0].k]}` : '—', '#/published')}
      </div>
      ${list.length ? `<div class="grid g2" style="margin-bottom:16px">
          <div class="card"><div class="card__head"><h2>Loại bài nào hiệu quả?</h2><span class="muted">điểm = cảm xúc + bình luận×2 + chia sẻ×3</span></div>
            <table class="tbl"><thead><tr><th>Loại bài</th><th class="num">Bài</th><th class="num">Tiếp cận TB</th><th>Điểm TB</th></tr></thead><tbody>
            ${rows.map(r => `<tr data-p="${r.k}"><td><span class="pl" data-p="${r.k}">${PILLAR[r.k]}</span></td><td class="num">${r.n}</td><td class="num">${n0(Math.round(r.reach))}</td><td><div class="inline" style="flex-wrap:nowrap"><div class="hbar" style="flex:1"><i style="width:${r.score / maxScore * 100}%"></i></div><span class="num small">${r.score.toFixed(1)}</span></div></td></tr>`).join('')}</tbody></table></div>
          <div class="card"><div class="card__head"><h2>Bài nổi bật</h2></div>${top.length ? `<div class="tl">${top.map((p, i) => `<button class="tl__item" data-open="${p.id}"><time>#${i + 1}</time><span class="t">${firstLine(p)}</span>${metricsHtml(p.metrics)}</button>`).join('')}</div>` : '<p class="muted small" style="margin:0">Chưa có tương tác nào được ghi nhận. Bấm "Cập nhật số liệu".</p>'}</div>
        </div>
        <div class="card card--flush"><table class="tbl"><thead><tr><th class="thumbcell"></th><th>Bài</th><th>Loại</th><th>Đăng lúc</th><th class="num">Tiếp cận</th><th class="num">Cảm xúc</th><th class="num">Bình luận</th><th class="num">Chia sẻ</th><th></th></tr></thead><tbody>
          ${sorted.map(p => { const m = p.metrics || {}; return `<tr class="click" data-open="${p.id}"><td class="thumbcell">${thumb(p)}</td><td><div class="ttl">${firstLine(p)}</div><span class="xs muted">${FORMAT[p.format] || ''}</span></td><td><span class="pl" data-p="${p.pillar}">${PILLAR[p.pillar]}</span></td><td class="small">${fmtDT(p.published_at)}</td><td class="num">${m.reach ?? m.views ?? '—'}</td><td class="num">${m.reactions ?? '—'}</td><td class="num">${m.comments ?? '—'}</td><td class="num">${m.shares ?? '—'}</td><td>${p.fb_url ? `<a class="iconbtn" href="${esc(p.fb_url)}" target="_blank" rel="noopener" title="Mở trên Facebook">${ic('external')}</a>` : ''}</td></tr>`; }).join('')}
        </tbody></table></div>`
      : emptyState('chart', 'Chưa có bài nào được đăng' + (pubRange ? ` trong ${pubRange} ngày` : ''), 'Duyệt bài ở Hàng chờ và bật tự đăng — số liệu sẽ hiện ở đây.', '<a class="btn btn--primary" href="#/queue/draft">Mở hàng chờ</a>')}`;
    $$('#rng button', view).forEach(b => b.onclick = () => { pubRange = Number(b.dataset.r); route(); });
    $('#srt', view).onchange = e => { pubSort = e.target.value; route(); };
    $('#btnMetrics').onclick = e => busy(e.currentTarget, async () => { const r = await api('/metrics/refresh', { method: 'POST' }); toast(`Đã cập nhật số liệu ${r.updated} bài`); route(); }).catch(() => {});
    bindCommon(view);
  }

  // ---------- Kho media ----------
  let mFilter = 'all', mTopic = '', mQ = '';
  async function viewMedia(_, seq) {
    setHead('Kho ảnh/video', 'Ảnh/video thật giúp bài không bị gắn nhãn AI. Gắn sản phẩm và ghi chú để Claude viết đúng.', `<button class="btn btn--primary" id="btnUp">${ic('upload')}Tải lên</button>`);
    const list = await api('/media');
    if (stale(seq)) return;
    const missing = m => !m.topic || (!m.note && !m.product_slug);
    const F = { all: () => true, image: m => m.kind === 'image', video: m => m.kind === 'video', unused: m => !m.used_count, missing };
    const cnt = k => list.filter(F[k]).length;
    view.innerHTML = `
      <div class="drop" id="drop"><div class="drop__ic">${ic('upload', 'ic--lg')}</div>
        <div><b>Kéo thả ảnh/video vào đây</b><span class="small muted">Video dọc 9:16 dài 5–60 giây sẽ được đăng thành Reel. Lựa chọn bên dưới áp dụng cho các file sắp tải.</span>
          <div class="row"><select class="inp inp--sm" id="upSource"><option value="real">Ảnh/video thật</option><option value="ai">Infographic/ảnh AI</option></select>
            <select class="inp inp--sm" id="upTopic">${Object.entries(TOPIC).filter(([k]) => k).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
            <input class="inp inp--sm" id="upNote" placeholder="Ghi chú chung (VD: Khách CLB Thanh Xuân nhận cốt mới)"></div></div>
        <button class="btn" id="btnUp2">${ic('upload')}Chọn file</button></div>
      <div class="bar"><div class="seg" id="mSeg">${[['all', 'Tất cả'], ['image', 'Ảnh'], ['video', 'Video'], ['unused', 'Chưa đăng'], ['missing', 'Thiếu thông tin']].map(([k, l]) => `<button data-f="${k}" aria-pressed="${k === mFilter}">${l}<i>${cnt(k)}</i></button>`).join('')}</div>
        <select class="inp inp--sm" id="mTopic" style="width:auto"><option value="">Mọi chủ đề</option>${Object.entries(TOPIC).filter(([k]) => k).map(([k, v]) => `<option value="${k}" ${k === mTopic ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <span class="sp"></span><div class="search">${ic('search')}<input class="inp inp--sm" id="mQ" placeholder="Tìm theo ghi chú, sản phẩm…" value="${esc(mQ)}"></div></div>
      <div id="mGrid"></div>`;
    const drawGrid = () => {
      const q = mQ.trim().toLowerCase();
      const rows = list.filter(F[mFilter]).filter(m => !mTopic || m.topic === mTopic).filter(m => !q || [m.note, m.product_name, m.original_name, TOPIC[m.topic]].join(' ').toLowerCase().includes(q));
      $('#mGrid', view).innerHTML = !list.length
        ? emptyState('image', 'Kho đang trống', 'Thêm 20–30 ảnh/video thật của cửa hàng, sản phẩm, khách chơi bóng. Kéo thả vào khung phía trên.', `<button class="btn btn--primary" data-up>${ic('upload')}Chọn file</button>`)
        : rows.length ? `<div class="mgrid">${rows.map(m => tileHtml(m)).join('')}</div>` : emptyState('search', 'Không có file phù hợp', 'Thử bỏ bộ lọc hoặc từ khoá tìm kiếm.');
      $$('#mGrid .tile', view).forEach(t => t.onclick = () => openMedia(list.find(m => String(m.id) === t.dataset.id)));
      $$('[data-up]', view).forEach(b => b.onclick = () => pick.click());
    };
    drawGrid();
    $$('#mSeg button', view).forEach(b => b.onclick = () => { mFilter = b.dataset.f; $$('#mSeg button', view).forEach(x => x.setAttribute('aria-pressed', x === b)); drawGrid(); });
    $('#mTopic', view).onchange = e => { mTopic = e.target.value; drawGrid(); };
    $('#mQ', view).oninput = e => { mQ = e.target.value; drawGrid(); };
    const pick = $('#filePick');
    const doUpload = async files => {
      files = files.filter(f => /^(image|video)\//.test(f.type));
      if (!files.length) { toast('Chỉ nhận file ảnh hoặc video', true); return; }
      const fd = new FormData();
      for (const f of files) fd.append('files', f);
      fd.append('source', $('#upSource').value); fd.append('topic', $('#upTopic').value); fd.append('note', $('#upNote').value);
      const mb = files.reduce((a, f) => a + f.size, 0) / 1048576;
      toast(`Đang tải lên ${files.length} file (${mb.toFixed(1)} MB)…`);
      try { const r = await api('/media', { method: 'POST', body: fd }); toast(`Đã thêm ${r.ids.length} file vào kho`); route(); }
      catch (e) { toast(e.message, true); }
    };
    $('#btnUp').onclick = () => pick.click();
    $('#btnUp2').onclick = () => pick.click();
    pick.onchange = () => { doUpload(Array.from(pick.files)); pick.value = ''; };
    const drop = $('#drop');
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('is-over'); };
    drop.ondragleave = e => { if (!drop.contains(e.relatedTarget)) drop.classList.remove('is-over'); };
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('is-over'); doUpload(Array.from(e.dataTransfer.files)); };
  }

  function openMedia(m) {
    if (!m) return;
    let source = m.source, product = m.product_slug;
    const mb = m.size ? (m.size / 1048576).toFixed(1) + ' MB' : '';
    const dr = drawer(`<div class="drawer__head"><h2>${m.kind === 'video' ? 'Video' : 'Ảnh'} #${m.id}</h2>${m.used_count ? `<span class="chip chip--published">Đã đăng ${m.used_count} lần</span>` : '<span class="chip">Chưa đăng</span>'}<span class="sp"></span><button class="iconbtn" data-x aria-label="Đóng">${ic('x')}</button></div>
      <div class="drawer__body"><div class="stack">
        <div class="card card--flush">${m.kind === 'video' ? `<video src="${esc(m.url)}" controls playsinline style="width:100%;max-height:440px;background:#000;display:block"></video>` : `<img src="${esc(m.url)}" alt="" style="width:100%;max-height:440px;object-fit:contain;background:var(--paper);display:block">`}</div>
        <div class="card"><div class="fields">
          <div class="field"><span>Nguồn</span><div class="seg" id="mdSrc"><button type="button" data-v="real" aria-pressed="${source === 'real'}">Ảnh/video thật</button><button type="button" data-v="ai" aria-pressed="${source === 'ai'}">Infographic/AI</button></div></div>
          <label class="field"><span>Chủ đề</span><select class="inp" id="mdTopic">${Object.entries(TOPIC).map(([k, v]) => `<option value="${k}" ${m.topic === k ? 'selected' : ''}>${v}</option>`).join('')}</select><small>Bài "Cộng đồng" chỉ dùng ảnh thật thuộc chủ đề Cộng đồng/khách hoặc Cửa hàng.</small></label>
          <div class="field"><span>Sản phẩm trong ảnh</span><div id="mdProd"></div><small>Claude dùng thông tin sản phẩm này khi viết bài kèm ảnh.</small></div>
          <label class="field"><span>Ghi chú cho Claude</span><textarea class="inp" id="mdNote" rows="3" placeholder="VD: Khách CLB Thanh Xuân nhận cốt Viscaria, dán mặt Dignics 09C">${esc(m.note)}</textarea><small>Chỉ ghi điều có thật — Claude không bịa thêm người hay sự kiện.</small></label>
        </div></div>
        <div class="card"><dl class="kv"><dt>Tên file</dt><dd>${esc(m.original_name || m.file)}</dd><dt>Kích thước</dt><dd>${m.width ? `${m.width}×${m.height} · ` : ''}${mb}</dd><dt>Thêm lúc</dt><dd>${fmtDT(logDate(m.created_at).toISOString())}</dd></dl></div>
      </div></div>
      <div class="drawer__foot"><button class="btn btn--danger-ghost" id="mdDel">${ic('trash')}Xoá khỏi kho</button><span class="sp"></span><button class="btn" data-x>Đóng</button><button class="btn btn--primary" data-save id="mdSave">Lưu</button></div>`, { sm: true });
    const el = dr.el;
    $$('#mdSrc button', el).forEach(b => b.onclick = () => { source = b.dataset.v; $$('#mdSrc button', el).forEach(x => x.setAttribute('aria-pressed', x === b)); });
    const [k, sl] = String(m.product_slug || '').split(':');
    subjectPicker($('#mdProd', el), v => { product = v ? v.ref : ''; }, 'product,combo', sl ? { name: m.product_name || sl, kind: k, ref: m.product_slug, sub: m.product_name ? (k === 'combo' ? 'Combo' : 'Sản phẩm') + ' đã gắn' : 'Sản phẩm không còn trên web' } : null);
    $('#mdSave', el).onclick = e => busy(e.currentTarget, async () => {
      await api('/media/' + m.id, { method: 'PUT', body: { source, topic: $('#mdTopic', el).value, product_slug: product || '', note: $('#mdNote', el).value.trim() } });
      toast('Đã lưu thông tin file');
      await dr.close(true);
      route();
    }).catch(() => {});
    $('#mdDel', el).onclick = async () => {
      if (!(await confirmDlg('Xoá file này khỏi kho?', 'File sẽ bị xoá khỏi máy. Bài đã đăng trên Facebook không bị ảnh hưởng.', 'Xoá', true))) return;
      try { await api('/media/' + m.id, { method: 'DELETE' }); toast('Đã xoá file'); await dr.close(true); route(); }
      catch (er) { toast(er.message, true); }
    };
  }

  // ---------- Cài đặt ----------
  function trackForm(form, collect, onSave) {
    const init = JSON.stringify(collect());
    let bar = null;
    const check = () => {
      const dirty = JSON.stringify(collect()) !== init;
      if (dirty && !bar) {
        bar = document.createElement('div');
        bar.className = 'floatbar';
        bar.innerHTML = `${ic('edit', 'ic--sm')}<span>Có thay đổi chưa lưu</span><button type="button" class="btn btn--sm btn--ghost" data-undo>Huỷ thay đổi</button><button type="button" class="btn btn--sm btn--primary" data-save>Lưu thay đổi</button>`;
        view.appendChild(bar);
        $('[data-undo]', bar).onclick = () => route();
        $('[data-save]', bar).onclick = e => busy(e.currentTarget, async () => { await onSave(collect()); toast('Đã lưu cài đặt'); await route(); }).catch(() => {});
      } else if (!dirty && bar) { bar.remove(); bar = null; }
    };
    form.addEventListener('input', check);
    form.addEventListener('change', check);
    return check;
  }
  const optRow = (name, title, desc, checked, disabled) => `<div class="opt"><div><b>${title}</b><small>${desc}</small></div><label class="tgl"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''} aria-label="${esc(title)}"><i></i></label></div>`;

  async function viewSettings(arg, seq) {
    const tab = ['ket-noi', 'lich', 'noi-dung'].includes(arg) ? arg : 'ket-noi';
    setHead('Cài đặt', 'Token và API key chỉ lưu trên máy này (thư mục fanpage/data), không đưa lên GitHub.', '');
    const sub = `<nav class="subnav">${[['ket-noi', 'link', 'Kết nối'], ['lich', 'calendar', 'Lịch & tự động'], ['noi-dung', 'edit', 'Nội dung']].map(([k, i, l]) => `<a href="#/settings/${k}" ${k === tab ? 'aria-current="page"' : ''}>${ic(i, 'ic--sm')}${l}</a>`).join('')}</nav>`;
    if (tab === 'ket-noi') return settingsConnect(sub);
    if (tab === 'lich') return settingsSchedule(sub);
    return settingsContent(sub);
  }

  // Kết nối: Facebook + Claude + website
  let FBCHECK = null;
  function settingsConnect(sub) {
    view.innerHTML = sub + `<div class="grid g2" style="align-items:start"><div class="card" id="fbCard"></div><div class="stack"><div class="card" id="aiCard"></div><div class="card" id="igCard"></div><div class="card" id="tgCard"></div><div class="card" id="webCard"></div></div></div>`;
    drawFb(); drawAi(); drawIg(); drawTg(); drawWeb();
  }
  function drawFb(wizard) {
    const s = STATE.settings, el = $('#fbCard');
    if (!el) return;
    if (isConnected() && !wizard) {
      el.innerHTML = `<div class="card__head"><h2>Facebook Page</h2><span class="chip chip--approved">${ic('check')}Đã kết nối</span></div>
        <div class="conn">${s.page_picture ? `<img src="${esc(s.page_picture)}" alt="">` : ''}<div class="sp"><b>${esc(pageName())}</b><span class="small muted" id="fbFollow">ID ${esc(s.page_id)}</span></div>${s.page_link ? `<a class="btn btn--sm" href="${esc(s.page_link)}" target="_blank" rel="noopener">${ic('external')}Mở page</a>` : ''}</div>
        <div id="fbStatus" style="margin-top:12px"></div>
        <div class="inline" style="margin-top:14px"><button class="btn btn--sm" id="fbRecheck">${ic('refresh')}Kiểm tra lại</button><button class="btn btn--sm" id="fbChange">${ic('key')}Đổi page / làm mới token</button><span class="sp" style="flex:1"></span><button class="btn btn--sm btn--danger-ghost" id="fbClear">Ngắt kết nối</button></div>`;
      $('#fbRecheck').onclick = e => busy(e.currentTarget, () => runCheck(true)).catch(() => {});
      $('#fbChange').onclick = () => drawFb(true);
      $('#fbClear').onclick = async () => {
        if (!(await confirmDlg('Ngắt kết nối page?', 'App sẽ xoá Page token và tạm dừng tự đăng cho tới khi bạn kết nối lại.', 'Ngắt kết nối', true))) return;
        await api('/settings', { method: 'PUT', body: { clear_page_token: true } });
        FBCHECK = null; toast('Đã ngắt kết nối page'); route();
      };
      runCheck(false);
      return;
    }
    const hasApp = !!(s.app_id && s.has_app_secret);
    el.innerHTML = `<div class="card__head"><h2>Kết nối Facebook Page</h2>${isConnected() ? '<button class="btn btn--sm btn--ghost" id="wzBack">Huỷ</button>' : `<span class="chip chip--draft">Chưa kết nối</span>`}</div>
      <p class="muted small" style="margin:-6px 0 8px">Làm một lần, khoảng 5–10 phút. Đăng nhập Facebook bằng tài khoản quản trị page Bóng Bàn Việt.</p>
      <div class="wiz">
        <div class="wiz__step ${hasApp ? 'is-done' : 'is-cur'}"><span class="wiz__n">${hasApp ? ic('check', 'ic--sm') : '1'}</span><div>
          <b>Ứng dụng Facebook — để token không hết hạn</b>
          <p>Mở <a href="https://developers.facebook.com/apps" target="_blank" rel="noopener">developers.facebook.com/apps</a> → <b>Tạo ứng dụng</b> → loại <b>Business</b>. Vào <b>Cài đặt ứng dụng → Thông tin cơ bản</b>, copy App ID và App Secret.</p>
          <div class="row"><label class="field"><span>App ID</span><input class="inp" id="wzAppId" value="${esc(s.app_id)}" placeholder="VD: 1234567890123456" inputmode="numeric" autocomplete="off"></label>
            <label class="field"><span>App Secret ${s.has_app_secret ? `<span class="chip chip--approved">đã lưu ${esc(s.app_secret_tail)}</span>` : ''}</span><input class="inp" type="password" id="wzSecret" autocomplete="off" placeholder="${s.has_app_secret ? 'Để trống = giữ nguyên' : 'Dán App Secret'}"></label></div>
          <button class="btn btn--sm" id="wzSaveApp" style="margin-top:10px">Lưu ứng dụng</button>
        </div></div>
        <div class="wiz__step ${hasApp ? 'is-cur' : ''}"><span class="wiz__n">2</span><div>
          <b>Lấy token người dùng</b>
          <p>Mở <a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noopener">Graph API Explorer</a> → chọn ứng dụng ở bước 1 → <b>Token người dùng</b> → thêm các quyền dưới đây → <b>Generate Access Token</b> → cho phép page Bóng Bàn Việt.</p>
          <div class="inline">${PERMS.map(p => `<button type="button" class="copyable" data-copy="${p}" title="Bấm để copy">${p}${ic('copy')}</button>`).join('')}<button type="button" class="btn btn--sm btn--ghost" data-copy="${PERMS.join(',')}">${ic('copy')}Copy tất cả</button></div>
        </div></div>
        <div class="wiz__step"><span class="wiz__n">3</span><div>
          <b>Dán token và chọn page</b>
          <p>Copy ô <b>Access Token</b> trong Graph API Explorer rồi dán vào đây. App tự đổi sang token dài hạn và liệt kê các page bạn quản lý.</p>
          <div class="inline" style="flex-wrap:nowrap"><input class="inp" type="password" id="wzToken" placeholder="EAAG…" autocomplete="off"><button class="btn btn--fb" id="wzFind">${ic('search')}Tìm page</button></div>
          <div id="wzPages"></div>
        </div></div>
      </div>
      <details class="adv"><summary>Nhập thủ công Page ID + Page token</summary><div class="fields">
        <div class="row"><label class="field"><span>Page ID</span><input class="inp" id="mnPage" value="${esc(s.page_id)}" autocomplete="off"></label><label class="field"><span>Graph API version</span><input class="inp" id="mnVer" value="${esc(s.graph_version)}"></label></div>
        <label class="field"><span>Page access token</span><input class="inp" type="password" id="mnToken" autocomplete="off" placeholder="${s.has_page_token ? 'Để trống = giữ nguyên' : 'Dán Page access token'}"></label>
        <div><button class="btn btn--sm" id="mnSave">Lưu và kiểm tra</button></div></div></details>
      <div style="margin-top:14px">${note('info', 'Sau khi đăng bài đầu tiên, mở page bằng cửa sổ ẩn danh. Nếu người khác không thấy bài, chuyển ứng dụng sang chế độ <b>Live</b> trong developers.facebook.com (cần điền URL chính sách quyền riêng tư).')}</div>`;
    bindCommon(el);
    if ($('#wzBack')) $('#wzBack').onclick = () => drawFb();
    const saveApp = async () => {
      const body = { app_id: $('#wzAppId').value.trim() };
      const sec = $('#wzSecret').value.trim();
      if (sec) body.app_secret = sec;
      await api('/settings', { method: 'PUT', body });
      await loadState();
    };
    $('#wzSaveApp').onclick = e => busy(e.currentTarget, async () => { await saveApp(); toast('Đã lưu ứng dụng Facebook'); drawFb(true); }).catch(() => {});
    $('#wzFind').onclick = e => busy(e.currentTarget, async () => {
      if ($('#wzAppId').value.trim() !== s.app_id || $('#wzSecret').value.trim()) await saveApp();
      const r = await api('/fb/pages', { method: 'POST', body: { user_token: $('#wzToken').value } });
      $('#wzToken').value = '';
      $('#wzPages').innerHTML = `<div style="margin-top:12px">${r.warning ? note('warn', esc(r.warning)) : note('ok', `Đã đổi sang token dài hạn của <b>${esc(r.user)}</b>. Chọn page để kết nối:`)}</div>
        <div class="pagelist">${r.pages.map(p => `<div class="pageopt">${p.picture ? `<img src="${esc(p.picture)}" alt="">` : ''}<div><b>${esc(p.name)}</b><span class="small muted">${esc(p.category)}${p.followers != null ? ' · ' + n0(p.followers) + ' theo dõi' : ''}${p.can_post ? '' : ' · <span style="color:var(--rubber)">không có quyền đăng bài</span>'}</span></div><button class="btn btn--sm btn--primary" data-pick="${esc(p.id)}" ${p.can_post ? '' : 'disabled'}>Kết nối</button></div>`).join('')
          || '<p class="muted small">Tài khoản này không quản lý page nào, hoặc chưa tick chọn page khi bấm Generate Access Token.</p>'}</div>`;
      $$('[data-pick]', el).forEach(b => b.onclick = ev => busy(ev.currentTarget, async () => {
        const data = await api('/fb/connect', { method: 'POST', body: { page_id: b.dataset.pick } });
        FBCHECK = { at: Date.now(), data };
        toast(`Đã kết nối page "${data.name}"`);
        await loadState();
        drawFb();
      }).catch(() => {}));
    }).catch(() => {});
    $('#mnSave').onclick = e => busy(e.currentTarget, async () => {
      const body = { page_id: $('#mnPage').value.trim(), graph_version: $('#mnVer').value.trim() || 'v24.0' };
      if ($('#mnToken').value.trim()) body.page_token = $('#mnToken').value.trim();
      await api('/settings', { method: 'PUT', body });
      await loadState();
      FBCHECK = null;
      drawFb();
    }).catch(() => {});
  }
  async function runCheck(force) {
    if (!$('#fbStatus')) return;
    if (!force && FBCHECK && Date.now() - FBCHECK.at < 5 * 6e4) { paintCheck(FBCHECK); return; }
    $('#fbStatus').innerHTML = '<p class="muted small" style="margin:0">Đang kiểm tra kết nối với Facebook…</p>';
    try { FBCHECK = { at: Date.now(), data: await api('/fb/check', { method: 'POST' }) }; }
    catch (e) { FBCHECK = { at: Date.now(), error: e.message }; }
    await loadState().catch(() => {});
    if ($('#fbStatus')) paintCheck(FBCHECK);
  }
  function paintCheck(r) {
    const box = $('#fbStatus');
    if (r.error) { box.innerHTML = note('err', `<b>Không kết nối được:</b> ${esc(r.error)}<br>Token có thể đã hết hạn hoặc bị thu hồi — bấm "Đổi page / làm mới token".`); return; }
    const d = r.data, t = d.token, parts = [];
    if ($('#fbFollow')) $('#fbFollow').textContent = `${d.followers != null ? n0(d.followers) + ' người theo dõi · ' : ''}ID ${d.id}`;
    if (d.warning) parts.push(note('err', esc(d.warning)));
    if (t) {
      if (!t.valid) parts.push(note('err', 'Token không còn hiệu lực — bấm "Đổi page / làm mới token".'));
      else if (t.expires_at) parts.push(note('warn', `Token hết hạn lúc <b>${fmtDT(new Date(t.expires_at * 1000).toISOString())}</b>. Làm mới trước thời điểm đó.`));
      else parts.push(note('ok', 'Kết nối hoạt động. Token <b>không hết hạn</b> — chỉ mất hiệu lực nếu đổi mật khẩu Facebook hoặc gỡ quyền ứng dụng.'));
      if (t.missing.length) parts.push(note('err', 'Thiếu quyền bắt buộc: ' + t.missing.map(x => `<code>${x}</code>`).join(' ')));
      if (t.missing_nice.length) parts.push(note('info', 'Nên thêm quyền ' + t.missing_nice.map(x => `<code>${x}</code>`).join(' ') + ' để có số liệu tiếp cận và đăng video/Reel.'));
    } else parts.push(note('ok', 'Kết nối hoạt động. Nhập App ID + App Secret (bấm "Đổi page / làm mới token") để app kiểm tra được hạn token.'));
    box.innerHTML = `<div class="stack" style="gap:8px">${parts.join('')}</div>`;
  }
  function drawAi() {
    const s = STATE.settings, el = $('#aiCard');
    const models = MODELS.some(([v]) => v === s.claude_model) ? MODELS : [[s.claude_model, s.claude_model], ...MODELS];
    const eng = s.writer_engine || 'auto';
    const chip = s.engine === 'claude-code' ? `<span class="chip chip--approved">${ic('check')}Claude Code</span>` : s.engine === 'api' ? `<span class="chip chip--approved">${ic('check')}API key</span>` : '<span class="chip chip--draft">Đang viết theo mẫu</span>';
    el.innerHTML = `<div class="card__head"><h2>Claude — người viết bài</h2>${chip}</div>
      <div class="fields">
        <div class="field"><span>Cách Claude viết bài</span><div class="seg" id="aiEng">${[['auto', 'Tự động'], ['claude-code', 'Claude Code trên máy'], ['api', 'API key']].map(([k, l]) => `<button type="button" data-v="${k}" aria-pressed="${k === eng}">${l}</button>`).join('')}</div>
          <small id="aiEngHint"></small></div>
        <div id="aiCli" class="field"><span>Claude Code ${s.cli_path ? `<span class="chip chip--approved">đã tìm thấy</span>` : '<span class="chip chip--failed">không tìm thấy</span>'}</span>
          ${s.cli_path ? note('ok', `Dùng tài khoản Claude bạn đang đăng nhập trong Claude Code — <b>không cần API key</b>, tính vào gói Claude của bạn.<br><code>${esc(s.cli_path)}</code>`) : note('err', 'Chưa thấy Claude Code trên máy. Cài Claude Code rồi đăng nhập, hoặc nhập đường dẫn tới <code>claude.exe</code> bên dưới.')}
          <input class="inp inp--sm" id="aiCliPath" value="${esc(s.claude_cli_path)}" placeholder="Đường dẫn claude.exe (để trống = tự tìm)"></div>
        <div id="aiKeyBox"><label class="field"><span>API key Anthropic ${s.has_anthropic_key && s.anthropic_key_tail ? `<span class="chip">${esc(s.anthropic_key_tail)}</span>` : ''}</span><input class="inp" type="password" id="aiKey" autocomplete="off" placeholder="${s.has_anthropic_key ? 'Để trống = giữ key cũ' : 'sk-ant-… (không bắt buộc)'}">
          <small>Chỉ cần khi chọn "API key". Lấy ở <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com</a>.${s.env_anthropic ? ' Đang có key trong biến môi trường ANTHROPIC_API_KEY.' : ''}</small></label></div>
        <div class="row">
          <label class="field"><span>Model</span><select class="inp" id="aiModel">${models.map(([v, l]) => `<option value="${esc(v)}" ${v === s.claude_model ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
          <label class="field"><span>Mức suy nghĩ (effort)</span><select class="inp" id="aiEffort">${EFFORTS.map(([v, l]) => `<option value="${v}" ${v === (s.claude_effort || 'medium') ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        </div>
        <small class="hint" style="margin-top:-6px">Dùng cho cả viết bài, nghiên cứu và phân tích. 1–2 bài/ngày + 1 lần nghiên cứu/tuần dùng ít hạn mức.</small>
        <div class="inline"><button class="btn btn--sm btn--primary" id="aiSave">Lưu</button><button class="btn btn--sm" id="aiTest">${ic('zap')}Thử viết</button>${s.has_anthropic_key && !s.env_anthropic ? '<button class="btn btn--sm btn--danger-ghost" id="aiClear">Xoá key</button>' : ''}</div>
      </div>`;
    let pick = eng;
    const hint = () => {
      $('#aiEngHint').textContent = { auto: 'Ưu tiên Claude Code trên máy; nếu không có thì dùng API key; không có cả hai thì viết theo mẫu.', 'claude-code': 'Luôn dùng Claude Code trên máy (tài khoản Claude của bạn).', api: 'Dùng API key Anthropic, tính phí theo lượng dùng.' }[pick];
      $('#aiKeyBox').classList.toggle('hidden', pick === 'claude-code');
      $('#aiCli').classList.toggle('hidden', pick === 'api');
    };
    hint();
    $$('#aiEng button', el).forEach(b => b.onclick = () => { pick = b.dataset.v; $$('#aiEng button', el).forEach(x => x.setAttribute('aria-pressed', x === b)); hint(); });
    const save = async () => {
      const body = { claude_model: $('#aiModel').value, claude_effort: $('#aiEffort').value, writer_engine: pick, claude_cli_path: $('#aiCliPath').value.trim() };
      if ($('#aiKey').value.trim()) body.anthropic_key = $('#aiKey').value.trim();
      await api('/settings', { method: 'PUT', body });
      await loadState();
    };
    $('#aiSave').onclick = e => busy(e.currentTarget, async () => { await save(); toast('Đã lưu cài đặt Claude'); drawAi(); }).catch(() => {});
    $('#aiTest').onclick = e => busy(e.currentTarget, async () => { await save(); const r = await api('/claude/test', { method: 'POST' }); toast('Claude hoạt động tốt: ' + r.model); drawAi(); }).catch(() => {});
    if ($('#aiClear')) $('#aiClear').onclick = async () => {
      if (!(await confirmDlg('Xoá API key Claude?', 'App sẽ quay về viết bài theo mẫu có sẵn.', 'Xoá key', true))) return;
      await api('/settings', { method: 'PUT', body: { clear_anthropic_key: true } }); await loadState(); toast('Đã xoá key'); drawAi();
    };
  }
  // Bot Telegram báo tình hình trong ngày
  async function drawTg(edit) {
    const s = STATE.settings, el = $('#tgCard');
    if (!el) return;
    const save = async body => { await api('/settings', { method: 'PUT', body }); await loadState(); };
    if (!s.has_tg_token || edit) {
      el.innerHTML = `<div class="card__head"><h2>Bot Telegram</h2>${s.has_tg_token ? '<button class="btn btn--sm btn--ghost" id="tgBack">Huỷ</button>' : '<span class="chip">Chưa bật</span>'}</div>
        <p class="muted small" style="margin:-6px 0 10px">Nhận báo cáo cuối ngày, thông báo khi đăng bài/lỗi và ra lệnh tạm dừng ngay trên điện thoại.</p>
        <ol class="small" style="margin:0 0 12px 18px;line-height:1.7">
          <li>Mở Telegram, tìm <b>@BotFather</b> (có dấu tích xanh), gửi <code>/newbot</code>.</li>
          <li>Đặt tên hiển thị (vd. <i>BBV Fanpage</i>) và username kết thúc bằng <code>bot</code> (vd. <i>bbv_fanpage_bot</i>).</li>
          <li>BotFather gửi lại một token dạng <code>123456:ABC…</code>. Dán vào ô dưới rồi bấm Lưu. Không gửi token này cho ai khác.</li>
        </ol>
        <label class="field"><span>Token bot</span><input class="inp" id="tgToken" type="password" autocomplete="off" placeholder="${s.has_tg_token ? esc(s.tg_token_tail) : 'Dán token từ BotFather'}"></label>
        <div class="inline" style="margin-top:10px"><button class="btn btn--sm btn--primary" id="tgSave">Lưu token</button></div>`;
      if ($('#tgBack')) $('#tgBack').onclick = () => drawTg();
      $('#tgSave').onclick = e => busy(e.currentTarget, async () => {
        const v = $('#tgToken').value.trim();
        if (!/^\d{5,}:[\w-]{30,}$/.test(v)) throw new Error('Token không đúng dạng — copy nguyên dòng token BotFather gửi');
        await save({ tg_token: v });
        try { const b = await api('/telegram/check', { method: 'POST' }); toast('Token hợp lệ: @' + b.username); }
        catch (err) { await save({ clear_tg_token: true }); throw new Error('Telegram từ chối token: ' + err.message); }
        drawTg();
      }).catch(() => {});
      return;
    }
    if (!s.tg_chat_id) {
      el.innerHTML = `<div class="card__head"><h2>Bot Telegram</h2><span class="chip chip--draft">Chưa liên kết</span></div><div id="tgBot" class="small muted">Đang kiểm tra bot…</div>`;
      let bot = null;
      try { bot = await api('/telegram/check', { method: 'POST' }); } catch (err) { $('#tgBot').innerHTML = note('warn', 'Không kiểm tra được bot: ' + esc(err.message)); }
      el.innerHTML = `<div class="card__head"><h2>Bot Telegram</h2><span class="chip chip--draft">Chưa liên kết</span></div>
        <ol class="small" style="margin:0 0 12px 18px;line-height:1.7">
          <li>Mở Telegram, tìm ${bot ? `<a href="https://t.me/${esc(bot.username)}" target="_blank" rel="noopener"><b>@${esc(bot.username)}</b></a>` : 'bot vừa tạo'} và bấm <b>Start</b>.</li>
          <li>Quay lại đây, bấm <b>Liên kết</b>.</li>
        </ol>
        <div class="inline"><button class="btn btn--sm btn--primary" id="tgLink">${ic('link')}Liên kết</button><button class="btn btn--sm" id="tgChange">Đổi bot</button></div>`;
      $('#tgLink').onclick = e => busy(e.currentTarget, async () => { const r = await api('/telegram/link', { method: 'POST' }); await loadState(); toast('Đã liên kết với ' + r.chat); drawTg(); }).catch(() => {});
      $('#tgChange').onclick = () => drawTg(true);
      return;
    }
    el.innerHTML = `<div class="card__head"><h2>Bot Telegram</h2><span class="chip chip--approved">${ic('check')}Đã liên kết</span></div>
      <p class="small" style="margin:-4px 0 12px">Gửi tới <b>${esc(s.tg_chat_name)}</b>. Lệnh trong Telegram: /homnay /lich /cho /tamdung /chay</p>
      <label class="check" style="display:flex;gap:8px;align-items:center;margin-bottom:10px"><input type="checkbox" id="tgAlerts" ${s.tg_alerts === '1' ? 'checked' : ''}> Báo ngay khi có việc cần bạn (lỗi app không tự sửa được, bình luận cần trả lời, bài cần duyệt tay)</label>
      <label class="check" style="display:flex;gap:8px;align-items:center;margin-bottom:10px"><input type="checkbox" id="tgAlertsAll" ${s.tg_alerts_all === '1' ? 'checked' : ''}> Báo ngay cả việc app đã tự xử lý (đăng bài, sửa bài, dựng reel) — mặc định chỉ có trong báo cáo cuối ngày</label>
      <label class="field"><span>Báo cáo cuối ngày lúc</span><input class="inp" id="tgDaily" type="time" value="${esc(s.tg_daily_time)}" style="max-width:160px"></label>
      <div class="inline" style="margin-top:12px"><button class="btn btn--sm btn--primary" id="tgSave2">Lưu</button><button class="btn btn--sm" id="tgTest">${ic('zap')}Gửi thử báo cáo</button><span class="sp" style="flex:1"></span><button class="btn btn--sm btn--danger-ghost" id="tgOff">Huỷ liên kết</button></div>`;
    $('#tgSave2').onclick = e => busy(e.currentTarget, async () => { await save({ tg_alerts: $('#tgAlerts').checked ? '1' : '0', tg_alerts_all: $('#tgAlertsAll').checked ? '1' : '0', tg_daily_time: $('#tgDaily').value }); toast('Đã lưu cài đặt Telegram'); }).catch(() => {});
    $('#tgTest').onclick = e => busy(e.currentTarget, async () => { await api('/telegram/test', { method: 'POST' }); toast('Đã gửi báo cáo vào Telegram'); }).catch(() => {});
    $('#tgOff').onclick = async () => {
      if (!(await confirmDlg('Huỷ liên kết Telegram?', 'Bot sẽ ngừng gửi báo cáo. Token vẫn được giữ, có thể liên kết lại.', 'Huỷ liên kết', true))) return;
      await api('/telegram/unlink', { method: 'POST' }); await loadState(); drawTg();
    };
  }


  // ---------- Instagram ----------
  const IGKIND = { image: '1 ảnh 4:5', carousel: 'Carousel', reel: 'Reel' };
  async function drawIg() {
    const s = STATE.settings, el = $('#igCard');
    if (!el) return;
    if (!isConnected()) { el.innerHTML = `<div class="card__head"><h2>Instagram</h2><span class="chip">Chưa bật</span></div><p class="small muted">Kết nối Facebook Page trước — Instagram dùng chung kết nối của page.</p>`; return; }
    const head = st => `<div class="card__head"><h2>${ic('ig')} Instagram</h2>${st}</div>`;
    if (!s.ig_user_id) {
      el.innerHTML = head('<span class="chip chip--draft">Chưa liên kết</span>') + `
        <ol class="small" style="margin:0 0 12px 18px;line-height:1.7">
          <li>Liên kết tài khoản Instagram chuyên nghiệp với page: Facebook → Cài đặt page → <b>Tài khoản đã liên kết</b> → Instagram.</li>
          <li>Ở thẻ Facebook bên trái bấm <b>Đổi page / làm mới token</b>, khi tạo token tích thêm <code>instagram_basic</code>, <code>instagram_content_publish</code>, <code>instagram_manage_insights</code>.</li>
          <li>Bấm <b>Kiểm tra liên kết</b>.</li>
        </ol><div id="igMsg"></div>
        <button class="btn btn--sm btn--primary" id="igCheck">${ic('refresh')}Kiểm tra liên kết</button>`;
      $('#igCheck').onclick = e => busy(e.currentTarget, async () => {
        const r = await api('/ig/check', { method: 'POST' });
        if (!r.linked) { $('#igMsg').innerHTML = note('warn', esc(r.hint)); return; }
        await api('/settings', { method: 'PUT', body: { ig_enabled: '1' } });
        await loadState(); toast('Đã liên kết Instagram @' + r.username); drawIg();
      }).catch(() => {});
      return;
    }
    el.innerHTML = head(s.ig_enabled === '1' ? `<span class="chip chip--approved">${ic('check')}Đang chạy</span>` : '<span class="chip chip--draft">Đang tắt</span>') + `
      <div class="conn">${s.ig_picture ? `<img src="${esc(s.ig_picture)}" alt="">` : ''}<div class="sp"><b>@${esc(s.ig_username)}</b><span class="small muted" id="igInfo">ID ${esc(s.ig_user_id)}</span></div><a class="btn btn--sm" href="https://www.instagram.com/${esc(s.ig_username)}/" target="_blank" rel="noopener">${ic('external')}Mở</a></div>
      <div id="igMsg" style="margin-top:10px"></div>
      <div class="stack" style="margin-top:12px">
        ${optRow('ig_enabled', 'Tự động Instagram', 'Lấy bài page đã duyệt → Claude viết caption kiểu IG → ảnh 4:5 / reel → tự đăng', s.ig_enabled === '1')}
        ${optRow('ig_autopilot', 'Tự duyệt bài qua kiểm tra', 'Bài không qua kiểm tra được Claude tự sửa, vẫn lỗi thì giữ lại chờ bạn', s.ig_autopilot === '1')}
        ${optRow('ig_story', 'Đăng kèm story', 'Mỗi bài ảnh/carousel đăng thêm 1 story ảnh đầu', s.ig_story === '1')}
      </div>
      <div class="grid g2" style="gap:10px;margin-top:12px">
        <label class="field"><span>Giờ đăng IG (cách nhau dấu phẩy)</span><input class="inp" id="igTimes" value="${esc(s.ig_post_times)}"></label>
        <label class="field"><span>Reel mỗi tuần</span><input class="inp" id="igReels" type="number" min="0" max="14" value="${esc(s.ig_reels_per_week)}"></label>
      </div>
      <label class="field" style="margin-top:10px"><span>Hashtag cố định (tối đa 5 tính cả hashtag Claude thêm)</span><input class="inp" id="igTags" value="${esc(s.ig_hashtags)}"></label>
      <label class="field" style="margin-top:10px"><span>Yêu cầu thêm cho caption IG</span><input class="inp" id="igRules" value="${esc(s.ig_rules)}" placeholder="vd. luôn nhắc lưu bài"></label>
      <div class="inline" style="margin-top:12px"><button class="btn btn--sm btn--primary" id="igSave">Lưu</button><button class="btn btn--sm" id="igRe">${ic('refresh')}Kiểm tra lại</button><a class="btn btn--sm btn--ghost" href="#/ig">Xem lịch IG</a></div>`;
    const on = n => $(`[name="${n}"]`, el).checked ? '1' : '0';
    $('#igSave').onclick = e => busy(e.currentTarget, async () => {
      const times = $('#igTimes').value.split(',').map(x => x.trim()).filter(Boolean);
      if (times.some(t => !/^\d{1,2}:\d{2}$/.test(t))) throw new Error('Giờ đăng dạng 12:00,20:30');
      await api('/settings', { method: 'PUT', body: { ig_enabled: on('ig_enabled'), ig_autopilot: on('ig_autopilot'), ig_story: on('ig_story'), ig_paused: '0',
        ig_post_times: times.join(','), ig_reels_per_week: $('#igReels').value, ig_hashtags: $('#igTags').value, ig_rules: $('#igRules').value } });
      await loadState(); toast('Đã lưu cài đặt Instagram'); drawIg();
    }).catch(() => {});
    const recheck = async () => {
      const r = await api('/ig/check', { method: 'POST' });
      if (!r.linked) { $('#igMsg').innerHTML = note('warn', esc(r.hint)); return; }
      $('#igInfo').textContent = `${n0(r.followers)} người theo dõi · ${n0(r.media_count)} bài`;
      const warn = [];
      if (r.missing && r.missing.length) warn.push('Token thiếu quyền đăng: ' + r.missing.join(', ') + ' — làm mới token ở thẻ Facebook.');
      if (r.missing_nice && r.missing_nice.includes('instagram_manage_insights')) warn.push('Thiếu instagram_manage_insights nên chưa lấy được lượt tiếp cận/lưu.');
      if (s.ig_paused === '1') warn.push('Đang tạm dừng đăng IG do lỗi quyền trước đó — bấm Lưu để chạy lại.');
      $('#igMsg').innerHTML = warn.map(w => note('warn', esc(w))).join('');
    };
    $('#igRe').onclick = e => busy(e.currentTarget, recheck).catch(() => {});
    recheck().catch(err => { $('#igMsg').innerHTML = note('warn', esc(err.message)); });
  }

  function igCard(p) {
    const m = (p.metrics || {});
    const thumb = (p.media || []).map(x => x.kind === 'video' ? `<video src="${esc(x.url)}" muted preload="metadata"></video>` : `<img src="${esc(x.url || x.url)}" loading="lazy" alt="">`)[0] || '';
    return `<article class="post igp" data-ig="${p.id}">
      <div class="post__meta"><span class="chip chip--${p.status}">${STATUS[p.status]}</span><span class="chip">${IGKIND[p.kind] || p.kind}${p.kind === 'carousel' ? ' · ' + p.media.length : ''}</span>${p.writer === 'mau' ? '<span class="chip chip--draft">mẫu</span>' : ''}<time>${ic('clock', 'ic--sm')}${fmtDT(p.published_at || p.scheduled_at)}</time></div>
      <div class="igp__body"><div class="igp__media">${thumb}</div><div class="igp__txt">
        <textarea class="inp igp__cap" data-cap rows="9" ${EDITABLE.includes(p.status) ? '' : 'readonly'}>${esc(p.caption)}</textarea>
        ${p.source ? `<div class="xs muted" style="margin-top:6px">Từ bài page #${p.source.id}: ${esc(p.source.title || '')}</div>` : ''}
        ${p.error ? `<div class="post__err">${ic('alert', 'ic--sm')}${esc(p.error)}</div>` : ''}
        ${p.status === 'published' ? `<div class="inline small muted" style="margin-top:6px">${ic('heart', 'ic--sm')}${n0(m.reactions)} ${ic('comment', 'ic--sm')}${n0(m.comments)}${m.reach != null ? ` · tiếp cận ${n0(m.reach)}` : ''}${m.saves != null ? ` · lưu ${n0(m.saves)}` : ''}${m.views != null ? ` · xem ${n0(m.views)}` : ''}</div>` : ''}
      </div></div>
      <div class="inline" style="margin-top:10px">
        ${p.status === 'draft' ? `<button class="btn btn--sm btn--ok" data-ia="approve">${ic('check')}Duyệt</button>` : ''}
        ${p.status === 'approved' ? `<button class="btn btn--sm" data-ia="unapprove">Bỏ duyệt</button>` : ''}
        ${EDITABLE.includes(p.status) ? `<button class="btn btn--sm" data-ia="save">Lưu caption</button><button class="btn btn--sm" data-ia="rewrite">${ic('sparkle')}Viết lại</button>${p.error && /^Chưa tự duyệt/.test(p.error) ? `<button class="btn btn--sm" data-ia="autofix">${ic('zap')}Claude tự sửa</button>` : ''}<button class="btn btn--sm btn--primary" data-ia="publish">${ic('send')}Đăng ngay</button><button class="btn btn--sm btn--danger-ghost" data-ia="reject">Bỏ</button>` : ''}
        ${p.ig_url ? `<a class="btn btn--sm" href="${esc(p.ig_url)}" target="_blank" rel="noopener">${ic('external')}Xem trên Instagram</a>` : ''}
      </div></article>`;
  }

  async function viewIg(_, seq) {
    const s = STATE.settings;
    setHead('Instagram', s.ig_user_id ? `@${s.ig_username} · tự lấy bài page đã duyệt, Claude viết lại caption kiểu Instagram, ảnh 4:5 / reel 9:16` : 'Chưa liên kết Instagram',
      `<a class="btn btn--sm" href="#/settings/ket-noi">${ic('settings')}Cài đặt IG</a>`);
    const d = await api('/ig/posts');
    if (stale(seq)) return;
    if (!s.ig_user_id) { view.innerHTML = emptyState('alert', 'Chưa liên kết Instagram', 'Vào Cài đặt → Kết nối → Instagram để liên kết tài khoản.', `<a class="btn btn--primary" href="#/settings/ket-noi">Mở cài đặt</a>`); return; }
    const up = d.upcoming.map(u => { const t = new Date(u.at); return `<div class="tl__item" style="cursor:default"><time>${WD[t.getDay()]} ${pad(t.getDate())}/${pad(t.getMonth() + 1)} ${hm(t)}</time><span class="t">${u.post ? IGKIND[u.post.kind] + ' #' + u.post.id : '<span class="muted">Trống — app sẽ tự chuẩn bị</span>'}</span>${u.post ? `<span class="chip chip--${u.post.status}">${STATUS[u.post.status]}</span>` : ''}</div>`; }).join('');
    const pending = d.posts.filter(p => ['draft', 'approved', 'failed', 'publishing'].includes(p.status)).sort((a, b) => a.scheduled_at < b.scheduled_at ? -1 : 1);
    const done = d.posts.filter(p => p.status === 'published');
    view.innerHTML = `${s.ig_enabled !== '1' ? note('warn', 'Tự động Instagram đang tắt — bật ở Cài đặt → Kết nối → Instagram.') : ''}
      <div class="grid g2" style="align-items:start">
        <div class="card"><div class="card__head"><h2>7 ngày tới</h2><span class="muted">${esc(s.ig_post_times)}</span></div><div class="tl">${up || '<p class="muted small">Chưa đặt giờ đăng</p>'}</div></div>
        <div class="card"><div class="card__head"><h2>Cách hoạt động</h2></div><ol class="small" style="margin:0 0 0 18px;line-height:1.7">
          <li>Mỗi khung giờ trống, app chọn 1 bài page đã duyệt gần ngày đó (ưu tiên reel/album khi thiếu).</li>
          <li>Claude viết lại caption cho IG: dòng đầu cuốn hút, không link, tối đa 5 hashtag.</li>
          <li>Ảnh chuyển sang 4:5, bài chữ được thiết kế ảnh, reel giữ 9:16. Đủ ${esc(s.ig_reels_per_week)} reel/tuần.</li>
          <li>Qua kiểm tra (giá, lời hứa, nguồn) thì tự duyệt và đăng đúng giờ; lỗi thì Claude tự sửa, báo qua Telegram.</li></ol></div>
      </div>
      <h3 style="margin:22px 0 10px">Sắp đăng (${pending.length})</h3>
      ${pending.length ? `<div class="posts">${pending.map(igCard).join('')}</div>` : emptyState('inbox', 'Chưa có bài IG nào', 'App tự chuẩn bị khi có bài page đã duyệt. Có thể mở một bài ở Hàng chờ và bấm "Tạo bản Instagram".', '')}
      <h3 style="margin:22px 0 10px">Đã đăng (${done.length})</h3>
      ${done.length ? `<div class="posts">${done.slice(0, 30).map(igCard).join('')}</div>` : '<p class="muted small">Chưa có bài nào.</p>'}`;
    $$('[data-ia]', view).forEach(b => b.onclick = e => {
      const card = b.closest('[data-ig]'), id = card.dataset.ig, a = b.dataset.ia;
      busy(e.currentTarget, async () => {
        if (a === 'save') { await api('/ig/posts/' + id, { method: 'PUT', body: { caption: $('[data-cap]', card).value } }); toast('Đã lưu caption'); return; }
        if (a === 'publish') {
          if (!(await confirmDlg('Đăng bài này lên Instagram ngay?', 'Bài sẽ hiện công khai trên @' + s.ig_username + '.', 'Đăng ngay'))) return;
          await api('/ig/posts/' + id, { method: 'PUT', body: { caption: $('[data-cap]', card).value } });
        }
        const r = await api(`/ig/posts/${id}/${a}`, { method: 'POST' });
        toast(a === 'publish' ? 'Đã đăng lên Instagram' : a === 'autofix' ? (r.ok ? 'Claude đã sửa xong' : 'Chưa sửa được: ' + r.issues.join('; ')) : a === 'rewrite' ? 'Claude đã viết lại caption' : 'Đã cập nhật');
        route();
      }).catch(() => route());
    });
  }

  function drawWeb() {
    const s = STATE.settings, c = STATE.catalog, el = $('#webCard');
    const mini = (l, v) => `<div style="padding:10px 12px;background:var(--paper);border-radius:12px"><div class="xs muted">${l}</div><div class="kpi__val" style="font-size:1.35rem">${n0(v)}</div></div>`;
    el.innerHTML = `<div class="card__head"><h2>Dữ liệu website</h2><span class="muted">tự đồng bộ 6 giờ/lần</span></div>
      <div class="grid g3" style="gap:8px;margin-bottom:14px">${mini('Sản phẩm', c.product)}${mini('Combo', c.combo)}${mini('Bài kiến thức', c.article)}</div>
      <label class="field"><span>Địa chỉ website</span><input class="inp" id="webUrl" value="${esc(s.site_url)}"></label>
      <div class="inline" style="margin-top:10px"><button class="btn btn--sm btn--primary" id="webSave">Lưu</button><button class="btn btn--sm" id="webSync">${ic('refresh')}Đồng bộ ngay</button></div>`;
    $('#webSave').onclick = e => busy(e.currentTarget, async () => { await api('/settings', { method: 'PUT', body: { site_url: $('#webUrl').value.trim() } }); await loadState(); toast('Đã lưu địa chỉ web'); }).catch(() => {});
    $('#webSync').onclick = e => busy(e.currentTarget, async () => {
      await api('/settings', { method: 'PUT', body: { site_url: $('#webUrl').value.trim() } });
      const r = await api('/catalog/refresh', { method: 'POST' });
      toast(`Đã đồng bộ ${r.product} sản phẩm, ${r.combo} combo, ${r.article} bài`);
      await loadState(); drawWeb();
    }).catch(() => {});
  }

  // Lịch & tự động
  function settingsSchedule(sub) {
    const s = STATE.settings, conn = isConnected();
    const times = postTimes(), days = postDays();
    view.innerHTML = sub + `<form id="sf" class="grid g2" style="align-items:start" onsubmit="return false">
      <div class="card"><div class="card__head"><h2>Chạy tự động</h2></div>
        ${optRow('run', 'Tự đăng lên Facebook', conn ? 'Tắt = tạm dừng: app vẫn viết bài nhưng không đăng.' : 'Cần kết nối Facebook page trước.', s.paused !== '1', !conn)}
        ${optRow('auto_generate', 'Claude tự viết bài cho các khung giờ sắp tới', s.engine !== 'template' ? 'Mỗi lượt một bài, chuẩn bị trước số ngày ở bên cạnh.' : 'Cần Claude Code trên máy hoặc API key — chưa có thì chỉ viết khi bạn bấm "Viết bài mới".', s.auto_generate === '1')}
        ${optRow('auto_fix', 'Claude tự sửa bài bị giữ lại', 'Bài không qua kiểm tra (lời hứa tuyệt đối, giá lệch web…) được Claude viết lại đúng chỗ lỗi rồi kiểm tra lại, tối đa 2 lần; đạt thì tự duyệt, không đạt thì báo bạn.', s.auto_fix === '1')}
        ${optRow('auto_creative', 'Tự thiết kế ảnh & dựng reel', 'Bài thiếu ảnh thật sẽ có ảnh thiết kế theo màu thương hiệu; mỗi tuần dựng vài reel hoạt cảnh từ ảnh sản phẩm.' + (s.has_ffmpeg ? '' : ' <b>Chưa thấy ffmpeg — chỉ làm được ảnh, chưa dựng được reel.</b>'), s.auto_creative === '1')}
        ${optRow('auto_research', 'Claude tự nghiên cứu xu hướng mỗi tuần', 'Tìm tin thi đấu, sản phẩm mới, kỹ thuật trên web (có nguồn) để viết bài Tin tức & xu hướng.', s.auto_research === '1')}
        ${optRow('auto_optimize', 'Tự điều chỉnh theo số liệu', 'Mỗi tuần phân tích bài đã đăng, chỉnh tỷ lệ chủ đề, giờ đăng (có giới hạn) và rút kinh nghiệm cho bài sau.', s.auto_optimize === '1')}
        ${optRow('auto_approve', 'Tự duyệt bài', 'Bài viết xong được đăng luôn, không cần bạn xem trước. Chỉ bật khi đã hài lòng với chất lượng vài tuần.', s.auto_approve === '1')}
        ${optRow('link_in_comment', 'Đặt link website ở bình luận đầu', 'Thường ít bị giảm tiếp cận hơn link nằm trong bài.', s.link_in_comment === '1')}
        ${optRow('fb_native_schedule', 'Hẹn giờ sẵn trên Facebook', 'Bài đã duyệt được đặt lịch luôn trên page: tới giờ Facebook tự đăng dù máy tắt hay mất mạng. Sửa/dời/bỏ bài trong app thì lịch trên Facebook tự cập nhật. (Bình luận link được thêm khi app chạy.)', s.fb_native_schedule === '1')}
        ${optRow('reel_enabled', 'Mỗi ngày 1 reel thông tin', 'Claude chọn đề tài theo thứ (review mặt/cốt, VĐV, lối đánh, bản tin, tài năng trẻ, hiểu lầm thường gặp), kiểm chứng nguồn, dựng video bằng HyperFrames, ghép nhạc CC0 và hẹn đăng. Ảnh VĐV: chỉ ảnh có giấy phép tự do, tin/hồ sơ dùng ảnh mới; không có ảnh phù hợp thì dùng đồ hoạ.', s.reel_enabled === '1')}
        ${optRow('audit_enabled', 'Agent kiểm duyệt mỗi ngày (06:00)', 'Claude soát lại bài sắp đăng 3 ngày tới và bài đã đăng 7 ngày qua: dữ kiện so với nguồn, ảnh có khớp bài, giá so với web, bài trùng. Bài chưa đăng sai thì tự sửa hoặc gỡ khỏi lịch; bài đã đăng chỉ báo Telegram.', s.audit_enabled === '1')}
        ${optRow('audit_fix_published', 'Kiểm duyệt được sửa cả bài đã đăng', 'Lỗi chữ: sửa thẳng trên Facebook, giữ nguyên tương tác. Ảnh/nội dung sai nặng, bài mới đăng dưới 48 giờ và gần như chưa có tương tác: xoá và đăng lại bản đúng. Các trường hợp khác chỉ báo Telegram.', s.audit_fix_published === '1')}
        ${optRow('supervisor_enabled', 'Điều phối tự xử lý lỗi', 'Mỗi 15 phút: bài lỗi/kẹt được thiết kế lại ảnh hoặc dời lịch (tối đa 3 lần), báo khi kho bài sắp cạn, Claude lỗi, token sắp hết quyền.', s.supervisor_enabled === '1')}
        ${optRow('community_auto', 'Claude tự trả lời bình luận', 'Trả lời câu hỏi về hàng, giá, địa chỉ… chỉ từ dữ liệu trên web, kèm link sản phẩm. Khiếu nại, đơn hàng, câu không chắc → báo Telegram để bạn tự trả lời.', s.community_auto === '1')}
      </div>
      <div class="card"><div class="card__head"><h2>Lịch đăng</h2><span class="chip" id="perWeek"></span></div>
        <div class="fields">
          <div class="field"><span>Giờ đăng mỗi ngày</span><div class="times" id="times"></div><small>Gợi ý: buổi trưa (11:30–12:30) và buổi tối (19:30–21:00) thường có nhiều người lướt Facebook.</small></div>
          <div class="field"><span>Ngày đăng</span><div class="days">${[1, 2, 3, 4, 5, 6, 0].map(d => `<label><input type="checkbox" name="day" value="${d}" ${days.has(d) ? 'checked' : ''}><span>${d === 0 ? 'CN' : 'T' + (d + 1)}</span></label>`).join('')}</div></div>
          <div class="row">
            <label class="field"><span>Chuẩn bị trước</span><select class="inp" name="lead_days">${Array.from({ length: 14 }, (_, i) => i + 1).map(n => `<option value="${n}" ${String(n) === String(s.lead_days) ? 'selected' : ''}>${n} ngày</option>`).join('')}</select></label>
            <label class="field"><span>Tối đa bài/ngày</span><input class="inp" type="number" min="1" max="5" name="max_per_day" value="${esc(s.max_per_day)}"></label>
            <label class="field"><span>Reel video thật/tuần</span><input class="inp" type="number" min="0" max="14" name="reels_per_week" value="${esc(s.reels_per_week)}"><small>Từ video trong kho</small></label>
            <label class="field"><span>Reel hoạt cảnh/tuần</span><input class="inp" type="number" min="0" max="7" name="motion_reels_per_week" value="${esc(s.motion_reels_per_week)}"><small>Dựng từ ảnh sản phẩm</small></label>
          </div>
          <div class="row">
            <label class="field"><span>Khung tin trong ngày</span><input class="inp" name="news_times" value="${esc(s.news_times)}" placeholder="12:00"><small>Viết ngay trong ngày từ tin vừa quét; không có tin mới thì để trống. Bỏ trống ô = tắt.</small></label>
            <label class="field"><span>Giờ đăng reel (ngày thường)</span><input class="inp" name="reel_time" value="${esc(s.reel_time || '07:15')}"><small>Giờ đi làm: người xem lướt Reels trên đường tới công sở</small></label>
            <label class="field"><span>Giờ đăng reel (T7, CN)</span><input class="inp" name="reel_time_weekend" value="${esc(s.reel_time_weekend || '09:30')}"></label>
            <label class="field"><span>Kiểm tra lại tin trước</span><select class="inp" name="news_check_hours">${[1, 2, 3, 4, 6].map(n => `<option value="${n}" ${String(n) === String(s.news_check_hours) ? 'selected' : ''}>${n} giờ</option>`).join('')}</select><small>Bài tin tức được Claude đối chiếu lại nguồn rồi mới hẹn giờ/đăng</small></label>
          </div>
        </div></div></form>`;
    const form = $('#sf');
    let tList = times.slice();
    const drawTimes = () => {
      $('#times').innerHTML = tList.map((t, i) => `<span class="time-chip">${t}<button type="button" data-i="${i}" aria-label="Xoá ${t}">${ic('x')}</button></span>`).join('')
        + `<input type="time" class="inp inp--sm" id="tAdd" value="11:30"><button type="button" class="btn btn--sm" id="tAddBtn">${ic('plus')}Thêm giờ</button>`;
      $$('#times [data-i]').forEach(b => b.onclick = () => { tList.splice(Number(b.dataset.i), 1); drawTimes(); check(); });
      $('#tAddBtn').onclick = () => {
        const v = $('#tAdd').value;
        if (!v) return;
        if (!tList.includes(v)) tList = [...tList, v].sort();
        drawTimes(); check();
      };
    };
    const collect = () => {
      const fd = new FormData(form);
      return {
        post_times: tList.join(', '), post_days: fd.getAll('day').join(','),
        reel_enabled: form.elements.reel_enabled.checked ? '1' : '0',
        reel_time: /^\d{1,2}:\d{2}$/.test(String(fd.get('reel_time') || '')) ? fd.get('reel_time') : '07:15',
        reel_time_weekend: /^\d{1,2}:\d{2}$/.test(String(fd.get('reel_time_weekend') || '')) ? fd.get('reel_time_weekend') : '09:30',
        news_times: String(fd.get('news_times') || '').split(',').map(x => x.trim()).filter(x => /^\d{1,2}:\d{2}$/.test(x)).join(','), news_check_hours: fd.get('news_check_hours'),
        fb_native_schedule: form.elements.fb_native_schedule.checked ? '1' : '0',
        community_auto: form.elements.community_auto.checked ? '1' : '0',
        audit_enabled: form.elements.audit_enabled.checked ? '1' : '0',
        audit_fix_published: form.elements.audit_fix_published.checked ? '1' : '0',
        supervisor_enabled: form.elements.supervisor_enabled.checked ? '1' : '0',
        lead_days: fd.get('lead_days'), max_per_day: fd.get('max_per_day'), reels_per_week: fd.get('reels_per_week'), motion_reels_per_week: fd.get('motion_reels_per_week'),
        auto_fix: form.elements.auto_fix.checked ? '1' : '0',
        auto_creative: form.elements.auto_creative.checked ? '1' : '0', auto_research: form.elements.auto_research.checked ? '1' : '0', auto_optimize: form.elements.auto_optimize.checked ? '1' : '0',
        auto_generate: form.elements.auto_generate.checked ? '1' : '0', auto_approve: form.elements.auto_approve.checked ? '1' : '0',
        link_in_comment: form.elements.link_in_comment.checked ? '1' : '0', paused: form.elements.run.checked ? '0' : '1',
      };
    };
    const perWeek = () => {
      const c = collect(), nd = c.post_days ? c.post_days.split(',').length : 0;
      $('#perWeek').textContent = `≈ ${nd * Math.min(tList.length, Number(c.max_per_day) || 2)} bài/tuần`;
    };
    drawTimes();
    const track = trackForm(form, collect, body => api('/settings', { method: 'PUT', body }));
    const check = () => { track(); perWeek(); };
    form.addEventListener('change', perWeek);
    perWeek();
    form.elements.run.addEventListener('change', async e => {
      if (e.target.checked && !(await confirmDlg('Bật tự đăng?', 'Sau khi lưu, bài <b>đã duyệt</b> sẽ tự đăng công khai lên page khi tới giờ, miễn là máy bật và app đang chạy.', 'Bật tự đăng'))) { e.target.checked = false; check(); }
    });
    form.elements.auto_approve.addEventListener('change', async e => {
      if (e.target.checked && !(await confirmDlg('Bật tự duyệt?', 'Bài Claude viết sẽ được đăng mà không cần bạn xem trước. Nên chỉ bật sau khi đã kiểm tra chất lượng vài tuần.', 'Bật tự duyệt'))) { e.target.checked = false; check(); }
    });
  }

  // Nội dung
  function settingsContent(sub) {
    const s = STATE.settings;
    const key = k => 'mix_' + k.replace('-', '_');
    view.innerHTML = sub + `<form id="sf" class="grid g2" style="align-items:start" onsubmit="return false">
      <div class="card"><div class="card__head"><h2>Tỷ lệ nội dung</h2><span class="muted">app ưu tiên loại đang thiếu nhiều nhất</span></div>
        <div class="sliders">${Object.keys(PILLAR).map(k => `<div class="slider" data-p="${k}"><label for="r-${k}"><span class="pl" data-p="${k}">${PILLAR[k]}</span></label><input type="range" min="0" max="100" step="5" id="r-${k}" name="${key(k)}" value="${esc(s[key(k)])}"><output id="o-${k}"></output></div>`).join('')}</div>
        <div class="mixbar" id="mixbar" style="margin-top:18px"></div>
        <p class="hint" style="margin:12px 0 0">${s.auto_optimize === '1' ? '<b>Đang bật tự điều chỉnh:</b> mỗi tuần app có thể chỉnh các tỷ lệ này theo số liệu. ' : ''}Tỷ lệ được quy đổi theo tổng, không cần cộng đúng 100. Bài <b>Tin tức & xu hướng</b> chỉ viết khi có ý tưởng Claude đã nghiên cứu. Bài <b>Cộng đồng</b> chỉ viết khi kho có ảnh thật chủ đề Cộng đồng/Cửa hàng; bài <b>Khuyến mãi</b> chỉ viết khi ô Khuyến mãi có nội dung.</p>
      </div>
      <div class="card"><div class="fields">
        <label class="field"><span>Khuyến mãi đang chạy</span><textarea class="inp" name="promo_text" rows="3" placeholder="VD: Giảm 10% mặt vợt Tibhar đến hết 31/12, miễn phí dán mặt.">${esc(s.promo_text)}</textarea><small>Để trống khi không có khuyến mãi — app không tự bịa khuyến mãi.</small></label>
        <label class="field"><span>Hashtag luôn có</span><input class="inp" name="base_hashtags" value="${esc(s.base_hashtags)}"><small>Cách nhau bằng dấu cách. Mỗi bài tối đa 5 hashtag.</small></label>
        <label class="field"><span>Chủ đề muốn Claude nghiên cứu thêm</span><textarea class="inp" name="research_focus" rows="2" placeholder="VD: Kết quả đội tuyển Việt Nam, mặt vợt Trung Quốc mới, kỹ thuật giao bóng cho người mới.">${esc(s.research_focus)}</textarea><small>Để trống: Claude tự chọn tin thi đấu, sản phẩm mới và kỹ thuật đang được quan tâm.</small></label>
        <label class="field"><span>Yêu cầu thêm cho người viết</span><textarea class="inp" name="extra_rules" rows="4" placeholder="VD: Luôn nhắc dịch vụ dán mặt vợt miễn phí khi mua cốt + mặt. Không dùng từ &quot;siêu phẩm&quot;.">${esc(s.extra_rules)}</textarea><small>Claude đọc phần này mỗi lần viết bài.</small></label>
      </div></div></form>`;
    const form = $('#sf');
    const paintMix = () => {
      const vals = Object.keys(PILLAR).map(k => Number(form.elements[key(k)].value) || 0);
      const sum = vals.reduce((a, b) => a + b, 0) || 1;
      Object.keys(PILLAR).forEach((k, i) => {
        $('#o-' + k).textContent = Math.round(vals[i] / sum * 100) + '%';
        form.elements[key(k)].style.setProperty('--v', vals[i] + '%');
      });
      $('#mixbar').innerHTML = Object.keys(PILLAR).map((k, i) => `<i data-p="${k}" style="width:${vals[i] / sum * 100}%" title="${PILLAR[k]}"></i>`).join('');
    };
    paintMix();
    form.addEventListener('input', paintMix);
    const collect = () => {
      const fd = new FormData(form), o = {};
      for (const k of Object.keys(PILLAR)) o[key(k)] = fd.get(key(k));
      for (const k of ['promo_text', 'base_hashtags', 'extra_rules', 'research_focus']) o[k] = fd.get(k);
      return o;
    };
    trackForm(form, collect, body => api('/settings', { method: 'PUT', body }));
  }

  // ---------- Tự lái & nghiên cứu ----------
  let apPoll = null;
  async function viewAutopilot(_, seq) {
    clearTimeout(apPoll);
    const s = STATE.settings, conn = isConnected(), on = s.autopilot === '1', claude = s.engine !== 'template';
    const d = await api('/autopilot');
    if (stale(seq)) return;
    setHead('Tự lái & nghiên cứu', 'Claude tự tìm tin, viết bài, thiết kế ảnh/reel, đăng theo lịch rồi đọc số liệu để làm tốt hơn tuần sau.',
      `<button class="btn" id="apResearch" ${d.busy || !claude ? 'disabled' : ''}>${ic('search')}Nghiên cứu ngay</button><button class="btn" id="apAnalyze" ${d.busy || !claude ? 'disabled' : ''}>${ic('chart')}Phân tích ngay</button>`);
    const R = d.research, A = d.analysis, W = d.week;
    const newIdeas = d.ideas.filter(i => i.status === 'new' && !i.expired);
    const st = (ok, txt) => `<span class="pipe__st ${ok ? 'is-ok' : 'is-off'}">${ok ? ic('check', 'ic--sm') : ''}${txt}</span>`;
    const stages = [
      { i: 'search', t: 'Nghiên cứu web', d: R ? `Lần cuối ${relTime(logDate(R.created_at))} · ${newIdeas.length} ý tưởng chờ viết` : 'Chưa chạy lần nào', s: st(s.auto_research === '1', s.auto_research === '1' ? 'mỗi tuần' : 'tắt') },
      { i: 'sparkle', t: 'Viết bài', d: `${esc(s.claude_model)} · effort ${esc(s.claude_effort || 'medium')} · ${W.written} bài/7 ngày`, s: st(claude && (s.auto_generate === '1' || on), claude ? 'trước ' + esc(s.lead_days) + ' ngày' : 'chưa có Claude') },
      { i: 'image', t: 'Thiết kế ảnh & reel', d: `${W.designed} ảnh · ${W.reels} reel trong 7 ngày${s.has_ffmpeg ? '' : ' · chưa có ffmpeg'}`, s: st(s.auto_creative === '1', s.auto_creative === '1' ? esc(s.motion_reels_per_week) + ' reel/tuần' : 'tắt') },
      { i: 'check', t: 'Kiểm tra & duyệt', d: W.held ? `<a href="#/queue/draft">${W.held} bài bị giữ lại để bạn xem</a>` : 'Chặn giá sai, nhãn lạ, lời hứa tuyệt đối', s: st(on || s.auto_approve === '1', on || s.auto_approve === '1' ? 'tự duyệt' : 'bạn duyệt') },
      { i: 'send', t: 'Đăng theo lịch', d: conn ? `${esc(postTimes().join(', ') || '—')} · ${W.published} bài/7 ngày` : '<a href="#/settings/ket-noi">Chưa kết nối Facebook</a>', s: st(conn && s.paused !== '1', conn && s.paused !== '1' ? 'đang chạy' : 'tạm dừng') },
      { i: 'chart', t: 'Phân tích & tối ưu', d: A ? `Lần cuối ${relTime(logDate(A.created_at))}${A.body.applied && A.body.applied.length ? ' · đã chỉnh ' + A.body.applied.length + ' mục' : ''}` : 'Chưa chạy lần nào', s: st(s.auto_optimize === '1', s.auto_optimize === '1' ? 'mỗi tuần' : 'chỉ báo cáo') },
    ];
    const req = [
      [claude, 'Claude viết bài', claude ? (s.engine === 'claude-code' ? 'Claude Code trên máy' : 'API key') : 'Chưa kết nối', '#/settings/ket-noi'],
      [conn, 'Facebook page', conn ? esc(pageName()) : 'Chưa kết nối', '#/settings/ket-noi'],
      [s.has_ffmpeg, 'ffmpeg (dựng reel)', s.has_ffmpeg ? 'Có sẵn' : 'Chưa có — vẫn thiết kế ảnh được', ''],
    ];
    const ideaCard = i => `<article class="idea ${i.status !== 'new' || i.expired ? 'is-dim' : ''}" data-id="${i.id}">
        <div class="post__meta"><span class="pl" data-p="${i.pillar}">${esc(CTOPIC[i.topic] || PILLAR[i.pillar] || i.pillar)}</span>${i.status === 'used' ? `<span class="chip chip--approved">Đã viết${i.post_id ? ' #' + i.post_id : ''}</span>` : i.status === 'dismissed' ? '<span class="chip chip--rejected">Đã bỏ</span>' : i.expired ? '<span class="chip">Hết thời sự</span>' : ''}<time>${relTime(logDate(i.created_at))}</time></div>
        <h3>${esc(i.title)}</h3><p class="muted small">${esc(i.angle)}</p>
        <details><summary>${i.facts.length} dữ kiện · ${i.sources.length} nguồn</summary><ul>${i.facts.map(f => `<li>${esc(f)}</li>`).join('')}</ul>
          <div class="idea__src">${i.sources.map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${ic('external', 'ic--sm')}${esc(x.title || x.url)}</a>`).join('')}</div></details>
        ${i.products.length ? `<div class="small">Liên quan: ${i.products.map(p => `<b>${esc(p.name)}</b>${p.price ? ' · ' + esc(p.price) : ''}`).join(', ')}</div>` : ''}
        <div class="post__act">${i.status === 'used' && i.post_id ? `<button class="btn btn--sm" data-open="${i.post_id}">${ic('eye')}Xem bài</button>` : `<button class="btn btn--sm btn--primary" data-iw="${i.id}" ${claude ? '' : 'disabled'}>${ic('sparkle')}Viết bài ngay</button>`}<span class="sp"></span>${i.status === 'dismissed' ? `<button class="btn btn--sm btn--ghost" data-ia="restore">Khôi phục</button>` : i.status === 'new' ? `<button class="btn btn--sm btn--danger-ghost" data-ia="dismiss">Bỏ</button>` : ''}</div></article>`;
    const list = arr => arr.length ? `<ul class="blist">${arr.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
    const IMG = { link: 'Ảnh của bài gốc (link nguồn)', product: 'Ảnh sản phẩm thật', own: 'Ảnh/video cửa hàng tự quay' };
    const WL = ['Tắt', 'Ít', 'Vừa', 'Nhiều'];
    const planCard = `<div class="card" style="margin-bottom:16px"><div class="card__head"><h2>${ic('list')}Kế hoạch nội dung</h2><span class="muted">10 mảng · chỉ nguồn chính thống · chỉ ảnh thật</span></div>
        <p class="hint" style="margin:0 0 10px">Mỗi đợt nghiên cứu Claude chọn ~6 mảng (ưu tiên mảng đang thiếu ý tưởng và có mức "Nhiều"), mở trang nguồn, ghi dữ kiện + URL. Bài luôn có dòng "Nguồn:". Không dùng ảnh AI, không tải lại ảnh báo chí: bài tin/trận đấu/tay vợt đăng kèm link bài gốc để Facebook hiện ảnh thật của chính nguồn.</p>
        <div class="tplan">${(d.topics || []).map(t => `<div class="tplan__it ${t.weight ? '' : 'is-dim'}">
          <div class="tplan__h"><b>${esc(t.label)}</b><span class="pl" data-p="${t.pillar}">${PILLAR[t.pillar] || t.pillar}</span><span class="sp"></span>
            <select class="inp inp--sm" data-tw="${t.id}" aria-label="Mức ưu tiên ${esc(t.label)}">${WL.map((x, n) => `<option value="${n}" ${Number(t.weight) === n ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
          <div class="xs"><b>Ảnh:</b> ${IMG[t.image] || ''} · <b>${t.open}</b> ý tưởng chờ · ${t.posted} bài đã đăng</div>
          <details class="xs"><summary class="muted">Tìm gì, nguồn nào</summary><p style="margin:4px 0">${esc(t.find)}</p><p style="margin:0"><b>Nguồn:</b> ${esc(t.sources)}</p></details></div>`).join('')}</div></div>`;
    view.innerHTML = `
      <div class="card ap-hero ${on ? 'is-on' : ''}">
        <div class="ap-hero__main">
          <div class="ap-hero__ic">${ic('zap')}</div>
          <div><h2>Chế độ tự lái hoàn toàn</h2><p>${on ? 'Đang bật. Bạn không cần làm gì — chỉ thỉnh thoảng xem các bài bị giữ lại và báo cáo tuần.' : 'Bật để Claude quản lý page từ đầu đến cuối. Bạn vẫn sửa, bỏ hoặc đăng tay bất kỳ bài nào.'}</p></div>
          <label class="tgl tgl--lg"><input type="checkbox" id="apTgl" ${on ? 'checked' : ''} ${claude ? '' : 'disabled'} aria-label="Bật tự lái"><i></i></label>
        </div>
        <div class="ap-req">${req.map(([ok, t, v, href]) => `<${href && !ok ? `a href="${href}"` : 'span'} class="ap-req__it ${ok ? 'is-ok' : 'is-bad'}">${ic(ok ? 'check' : 'alert', 'ic--sm')}<b>${t}</b><span>${v}</span></${href && !ok ? 'a' : 'span'}>`).join('')}
          <label class="ap-req__it is-ok" title="App tự chạy ẩn khi đăng nhập Windows và được kiểm tra mỗi 5 phút — tắt/lỗi sẽ tự mở lại"><span class="tgl"><input type="checkbox" id="apBoot" ${s.autostart ? 'checked' : ''}><i></i></span><b>Luôn chạy (tự mở lại)</b><span>${s.autostart ? 'Đã bật' : 'Đang tắt'}</span></label></div>
      </div>
      ${d.busy ? `<div style="margin:16px 0">${note('info', `<b>Claude đang ${d.busy === 'research' ? 'nghiên cứu trên web' : 'phân tích số liệu'}…</b> Thường mất 2–8 phút. Trang tự cập nhật khi xong.`)}</div>` : ''}
      <div class="pipe">${stages.map((x, n) => `<div class="pipe__step"><span class="pipe__n">${ic(x.i)}</span><b>${n + 1}. ${x.t}</b><small>${x.d}</small>${x.s}</div>`).join('')}</div>
      ${planCard}
      <div class="grid g-main">
        <div class="card"><div class="card__head"><h2>${ic('bulb')}Ý tưởng từ nghiên cứu</h2><span class="muted">${newIdeas.length} chờ viết</span></div>
          ${R && R.body.summary ? `<p class="ap-sum">${esc(R.body.summary)}</p>` : ''}
          ${d.ideas.length ? `<div class="stack" style="gap:10px">${d.ideas.map(ideaCard).join('')}</div>` : emptyState('bulb', 'Chưa có ý tưởng', claude ? 'Bấm "Nghiên cứu ngay" để Claude tìm tin thi đấu, sản phẩm mới và xu hướng kỹ thuật trên web.' : 'Kết nối Claude trước để nghiên cứu.')}
        </div>
        <div class="stack">
          <div class="card"><div class="card__head"><h2>${ic('chart')}Báo cáo tuần</h2>${A ? `<span class="muted">${relTime(logDate(A.created_at))} · ${A.body.with_metrics}/${A.body.sample} bài có số liệu</span>` : ''}</div>
            ${A ? `<p class="ap-sum">${esc(A.body.summary)}</p>
              ${A.body.insights && A.body.insights.length ? `<div class="sec-title">Phát hiện</div>${list(A.body.insights)}` : ''}
              ${A.body.actions && A.body.actions.length ? `<div class="sec-title">Nên làm tuần này</div>${list(A.body.actions)}` : ''}
              ${A.body.applied && A.body.applied.length ? note('ok', '<b>Đã tự điều chỉnh:</b> ' + A.body.applied.map(esc).join('; ')) : A.body.with_metrics < 6 ? note('info', 'Chưa đủ 6 bài có số liệu nên app chưa tự chỉnh cài đặt — chỉ đưa gợi ý.') : ''}`
              : emptyState('chart', 'Chưa có báo cáo', 'Báo cáo tự chạy mỗi tuần khi bật tự lái. Có thể bấm "Phân tích ngay".')}
          </div>
          <div class="card"><div class="card__head"><h2>Cách tự lái làm việc</h2></div>
            <ol class="blist small">
              <li>Mỗi tuần Claude đọc tin bóng bàn trên web (WTT, ITTF, hãng, báo Việt Nam) và ghi lại ý tưởng kèm nguồn.</li>
              <li>Trước ${esc(s.lead_days)} ngày, Claude viết bài cho từng khung giờ theo tỷ lệ chủ đề, chỉ dùng dữ kiện từ web cửa hàng và nghiên cứu.</li>
              <li>Bài thiếu ảnh thật được thiết kế ảnh theo màu thương hiệu; mỗi tuần dựng ${esc(s.motion_reels_per_week)} reel từ ảnh sản phẩm.</li>
              <li>Bài qua kiểm tra (giá khớp web, không nhãn lạ, không viết theo mẫu) được tự duyệt; bài không qua bị giữ lại chờ bạn.</li>
              <li>Đăng đúng giờ, link web ở bình luận đầu. Mỗi 3 giờ lấy số liệu; mỗi tuần phân tích và tự chỉnh.</li>
            </ol>
            <p class="hint" style="margin:8px 0 0">Cần máy bật và app chạy. Bật "Tự chạy khi mở máy" để khỏi phải mở tay.</p>
          </div>
        </div>
      </div>`;
    bindCommon(view);
    $('#apTgl').onchange = async e => {
      const want = e.target.checked;
      if (want && !(await confirmDlg('Bật tự lái hoàn toàn?', `Claude sẽ tự nghiên cứu, viết, thiết kế và <b>tự đăng công khai</b> lên page theo lịch, đồng thời tự chỉnh tỷ lệ chủ đề và giờ đăng theo số liệu.${conn ? '' : '<br><br><b>Chưa kết nối Facebook:</b> app sẽ chuẩn bị bài trước, và bắt đầu đăng ngay sau khi bạn kết nối page.'}<br><br>Bài không qua kiểm tra sẽ bị giữ lại chờ bạn duyệt.`, 'Bật tự lái'))) { e.target.checked = false; return; }
      try { await api('/settings', { method: 'PUT', body: { autopilot: want ? '1' : '0' } }); toast(want ? 'Đã bật tự lái' : 'Đã tắt tự lái — bài mới sẽ chờ bạn duyệt'); } catch (er) { toast(er.message, true); }
      route();
    };
    $('#apBoot').onchange = e => busy(null, async () => { await api('/system/autostart', { method: 'POST', body: { enable: e.target.checked } }); toast(e.target.checked ? 'App sẽ tự chạy khi mở máy và tự mở lại trong 5 phút nếu bị tắt' : 'Đã tắt tự chạy khi mở máy'); route(); }).catch(() => route());
    const start = kind => e => busy(e.currentTarget, async () => { await api('/brain/' + kind, { method: 'POST' }); toast(kind === 'research' ? 'Claude bắt đầu nghiên cứu — vài phút sẽ xong' : 'Claude bắt đầu phân tích'); route(); }).catch(() => {});
    $('#apResearch').onclick = start('research');
    $('#apAnalyze').onclick = start('analyze');
    $$('[data-iw]', view).forEach(b => b.onclick = () => busy(b, async () => {
      const p = await api(`/ideas/${b.dataset.iw}/write`, { method: 'POST' });
      toast('Đã viết bài #' + p.id + ' từ ý tưởng');
      await route(); openPost(p.id);
    }).catch(() => {}));
    $$('[data-tw]', view).forEach(sel => sel.onchange = async () => {
      try { await api('/settings', { method: 'PUT', body: { ['topic_w_' + sel.dataset.tw]: sel.value } }); sel.closest('.tplan__it').classList.toggle('is-dim', sel.value === '0'); toast('Đã lưu mức ưu tiên'); }
      catch (er) { toast(er.message, true); }
    });
    $$('[data-ia]', view).forEach(b => b.onclick = () => busy(b, async () => { await api(`/ideas/${b.closest('.idea').dataset.id}/${b.dataset.ia}`, { method: 'POST' }); route(); }).catch(() => {}));
    if (d.busy) apPoll = setTimeout(() => { if (CUR.v === 'autopilot' && !$('.drawer') && !$('dialog[open]')) route(); }, 6000);
  }

  // ---------- Tối ưu page ----------
  async function viewPage(_, seq) {
    const conn = isConnected(), claude = STATE.settings.engine !== 'template';
    setHead('Tối ưu Page', 'Claude kiểm tra thông tin page so với cửa hàng thật và đề xuất sửa. Mục nào sửa được qua API thì bấm Áp dụng.',
      `<button class="btn btn--primary" id="pgRun" ${conn && claude ? '' : 'disabled'}>${ic('search')}Kiểm tra page</button>`);
    const rep = await api('/page/audit').catch(() => null);
    if (stale(seq)) return;
    const a = rep && rep.body;
    const icon = { ok: 'check', warn: 'alert', bad: 'x' };
    const score = a ? Number(a.score) || 0 : 0;
    view.innerHTML = `
      ${!conn ? `<div style="margin-bottom:16px">${note('warn', 'Kết nối Facebook page trước để Claude đọc được thông tin page. <a href="#/settings/ket-noi">Kết nối ngay →</a>')}</div>` : ''}
      <div class="grid g-main">
        <div class="card"><div class="card__head"><h2>Kết quả kiểm tra</h2>${rep ? `<span class="muted">${relTime(logDate(rep.created_at))}</span>` : ''}</div>
          ${a ? `<div class="audit__top"><div class="score" style="--s:${score}"><b class="num">${score}</b><small>/100</small></div><p class="ap-sum" style="margin:0">${esc(a.summary)}</p></div>
            <div class="audit">${(a.items || []).map((it, i) => `<div class="audit__it is-${it.status}"><span class="audit__ic">${ic(icon[it.status] || 'alert', 'ic--sm')}</span><div>
                <b>${esc(it.label)}</b>${it.current ? `<div class="xs muted">Hiện tại: ${esc(it.current)}</div>` : ''}<p>${esc(it.suggestion)}</p>
                ${it.field && it.status !== 'ok' ? `<textarea class="inp" rows="${it.field === 'description' ? 4 : 2}" data-f="${esc(it.field)}">${esc(it.value)}</textarea><div class="inline" style="margin-top:6px"><button class="btn btn--sm btn--fb" data-apply="${i}">${ic('send')}Áp dụng lên page</button><button class="btn btn--sm btn--ghost" data-copy="${esc(it.value)}">${ic('copy')}Copy</button></div>`
                  : it.value && it.status !== 'ok' ? `<div class="inline"><code class="xs">${esc(it.value)}</code><button class="btn btn--sm btn--ghost" data-copy="${esc(it.value)}">${ic('copy')}Copy</button></div>` : ''}
              </div></div>`).join('')}</div>`
            : emptyState('search', 'Chưa kiểm tra lần nào', conn ? (claude ? 'Bấm "Kiểm tra page" — mất khoảng 1 phút.' : 'Cần kết nối Claude trước.') : 'Kết nối Facebook page trước.')}
        </div>
        <div class="stack">
          <div class="card"><div class="card__head"><h2>${ic('image')}Ảnh bìa thương hiệu</h2></div>
            <div class="cover"><img id="pgCover" alt="Ảnh bìa Bóng Bàn Việt"></div>
            <p class="hint">1640×924, nội dung chính nằm giữa để không bị cắt trên điện thoại. Tải về rồi đổi ảnh bìa trên Facebook (API không cho đổi ảnh bìa page).</p>
            <a class="btn btn--sm" id="pgDl" download="anh-bia-bong-ban-viet.jpg">${ic('download')}Tải ảnh bìa</a></div>
          <div class="card"><div class="card__head"><h2>Việc nên làm tay một lần</h2></div>
            <ol class="blist small">
              <li>Thêm nút <b>Gửi tin nhắn</b> hoặc <b>Gọi</b> (096.1269.386) ở đầu page.</li>
              <li>Ghim một bài giới thiệu cửa hàng: địa chỉ 286 Nguyễn Xiển, Zalo, các hãng đang bán.</li>
              <li>Liên kết Instagram @bongbanviet và TikTok @bongbanviet trong phần Giới thiệu.</li>
              <li>Bật trả lời tự động tin nhắn đầu tiên trong Meta Business Suite.</li>
              <li>Mời khách quen để lại đánh giá — page có đánh giá được tin hơn.</li>
            </ol></div>
        </div>
      </div>`;
    bindCommon(view);
    fetch('/api/page/cover.jpg', { headers: { 'x-app-token': window.APP_TOKEN } }).then(r => r.blob()).then(b => {
      const u = URL.createObjectURL(b);
      if ($('#pgCover')) { $('#pgCover').src = u; $('#pgDl').href = u; }
    }).catch(() => {});
    $('#pgRun').onclick = e => busy(e.currentTarget, async () => { await api('/page/audit', { method: 'POST' }); toast('Đã kiểm tra xong page'); route(); }).catch(() => {});
    $$('[data-apply]', view).forEach(b => b.onclick = async () => {
      const it = a.items[Number(b.dataset.apply)];
      const val = $(`textarea[data-f="${it.field}"]`, b.closest('.audit__it')).value.trim();
      if (!(await confirmDlg(`Cập nhật "${it.label}" trên page?`, `Nội dung mới sẽ hiện công khai trên page:<br><br><i>${esc(val)}</i>`, 'Cập nhật'))) return;
      busy(b, async () => { await api('/page/update', { method: 'POST', body: { field: it.field, value: val } }); toast('Đã cập nhật ' + it.label); b.closest('.audit__it').className = 'audit__it is-ok'; }).catch(() => {});
    });
  }

  // ---------- Nhật ký ----------
  let logLevel = '';
  async function viewLog(_, seq) {
    setHead('Nhật ký', 'Mọi việc app đã làm: đồng bộ dữ liệu, viết bài, đăng bài và lỗi.', `<button class="btn" id="btnTick">${ic('refresh')}Chạy kiểm tra ngay</button>`);
    const rows = await api('/log?limit=400');
    if (stale(seq)) return;
    const shown = rows.filter(l => !logLevel || l.level === logLevel);
    let html = '', last = '';
    for (const l of shown) {
      const d = logDate(l.at), k = dayKey(d);
      if (k !== last) { html += `<div class="tl__day" style="margin:14px 4px 4px">${dayLabel(d)}</div>`; last = k; }
      html += `<div class="log__row ${esc(l.level)}">${ic(l.level === 'info' ? 'check' : 'alert')}<time>${hm(d)}</time><span>${esc(l.msg)}</span></div>`;
    }
    const cnt = lv => rows.filter(l => l.level === lv).length;
    view.innerHTML = `<div class="bar"><div class="seg" id="lv">${[['', 'Tất cả', rows.length], ['error', 'Lỗi', cnt('error')], ['warn', 'Cảnh báo', cnt('warn')], ['info', 'Thông tin', cnt('info')]].map(([k, l, n]) => `<button data-l="${k}" aria-pressed="${k === logLevel}">${l}<i>${n}</i></button>`).join('')}</div></div>
      <div class="card">${shown.length ? `<div class="log log--t">${html}</div>` : '<p class="muted" style="margin:0">Không có dòng nào.</p>'}</div>`;
    $$('#lv button', view).forEach(b => b.onclick = () => { logLevel = b.dataset.l; route(); });
    $('#btnTick').onclick = e => busy(e.currentTarget, async () => { await api('/tick', { method: 'POST' }); toast('Đã chạy một lượt kiểm tra'); route(); }).catch(() => {});
  }

  // ---------- Khởi động ----------
  $('#btnNewGlobal').onclick = () => openNewPost();
  $('#btnMenu').onclick = () => $('#sb').classList.toggle('is-open');
  window.addEventListener('scroll', () => $('.top').classList.toggle('is-scrolled', window.scrollY > 4), { passive: true });
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !$('.drawer') && !$('dialog[open]')) {
      const b = $('.floatbar [data-save]');
      if (b) { e.preventDefault(); b.click(); }
    }
  });
  route();
  setInterval(() => {
    if (document.hidden || $('.drawer') || $('dialog[open]') || !STATE) return;
    loadState().catch(() => {});
  }, 30000);
})();
