/* App fanpage tự động — giao diện quản lý */
(function () {
  'use strict';
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const view = $('#view');
  let STATE = null;

  const PILLAR = { 'kien-thuc': 'Kiến thức', review: 'Review', 'cong-dong': 'Cộng đồng', 'khuyen-mai': 'Khuyến mãi' };
  const FORMAT = { photo: '1 ảnh', album: 'Nhiều ảnh', reel: 'Reel', video: 'Video', text: 'Chữ + link' };
  const STATUS = { draft: 'Chờ duyệt', approved: 'Đã duyệt', publishing: 'Đang đăng', published: 'Đã đăng', failed: 'Lỗi', rejected: 'Đã bỏ' };
  const TOPIC = { review: 'Sản phẩm', 'kien-thuc': 'Kiến thức', 'cong-dong': 'Cộng đồng/khách', 'cua-hang': 'Cửa hàng', 'khuyen-mai': 'Khuyến mãi', '': 'Chưa phân loại' };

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
  let toastT;
  function toast(msg, err) {
    const t = $('#toast'); t.textContent = msg; t.classList.toggle('is-err', !!err); t.classList.add('is-on');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('is-on'), err ? 6000 : 2800);
  }
  async function busy(btn, fn) {
    if (btn) { btn.classList.add('is-busy'); btn.disabled = true; }
    try { return await fn(); } catch (e) { toast(e.message, true); throw e; }
    finally { if (btn) { btn.classList.remove('is-busy'); btn.disabled = false; } }
  }
  const fmtTime = iso => iso ? new Date(iso).toLocaleString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  const toLocalInput = iso => { if (!iso) return ''; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  function confirmDlg(title, text, yes = 'Đồng ý', danger) {
    return new Promise(res => {
      const d = $('#dlg'), f = $('#dlgForm');
      f.innerHTML = `<h2>${esc(title)}</h2><p class="muted">${text}</p><div class="dlg__act"><button class="btn" value="no">Huỷ</button><button class="btn ${danger ? 'btn--red' : 'btn--primary'}" value="yes">${esc(yes)}</button></div>`;
      d.onclose = () => res(d.returnValue === 'yes');
      d.showModal();
    });
  }
  function setHead(title, sub, actions) {
    $('#title').textContent = title; $('#subtitle').innerHTML = sub || ''; $('#actions').innerHTML = actions || '';
  }
  async function loadState() {
    STATE = await api('/state');
    const s = STATE.settings;
    const q = (STATE.counts.draft || 0);
    $('#badgeQueue').textContent = q ? q : '';
    const ready = s.has_page_token && s.page_id;
    $('#runState').innerHTML = s.paused === '1'
      ? `<b><span class="dot off"></span>Đang tạm dừng</b><span>Bài đã duyệt chưa được đăng. Bật ở Cài đặt khi sẵn sàng.</span>`
      : ready ? `<b><span class="dot on"></span>Đang tự đăng</b><span>Giờ đăng: ${esc(s.post_times)}. Giữ máy bật và app chạy.</span>`
        : `<b><span class="dot"></span>Chưa kết nối Facebook</b><span>Nhập Page token ở Cài đặt.</span>`;
    return STATE;
  }

  // ---------- Router ----------
  const VIEWS = { home: viewHome, queue: viewQueue, published: viewPublished, media: viewMedia, settings: viewSettings };
  async function route() {
    const v = (location.hash.replace(/^#\/?/, '').split('/')[0]) || 'home';
    $$('#nav a').forEach(a => a.toggleAttribute('aria-current', a.dataset.v === v));
    view.innerHTML = '<p class="muted">Đang tải…</p>';
    try { await loadState(); await (VIEWS[v] || viewHome)(); }
    catch (e) { view.innerHTML = `<div class="empty-state">${esc(e.message)}</div>`; }
  }
  window.addEventListener('hashchange', route);

  // ---------- Tổng quan ----------
  async function viewHome() {
    const s = STATE.settings, c = STATE.counts;
    setHead('Tổng quan', 'App viết bài từ dữ liệu bongbanviet.com + ảnh thật của bạn, rồi đăng lên page theo lịch.',
      `<button class="btn" id="btnTick">Chạy kiểm tra ngay</button><button class="btn btn--primary" id="btnNew">+ Viết bài mới</button>`);
    const checks = [
      [s.page_id && s.has_page_token, 'Kết nối Facebook Page', s.page_id && s.has_page_token ? 'Đã nhập Page ID và token. Bấm "Kiểm tra kết nối" ở Cài đặt để chắc chắn token còn hạn.' : 'Chưa có. Vào <a href="#/settings">Cài đặt</a> và làm theo 4 bước lấy Page token.'],
      [s.has_anthropic_key, 'API key Claude (viết bài)', s.has_anthropic_key ? `Đang dùng ${esc(s.claude_model)}.` : 'Chưa có — app đang viết theo mẫu có sẵn (kém tự nhiên). Thêm key ở <a href="#/settings">Cài đặt</a>.'],
      [(STATE.media.r || 0) >= 10, 'Kho ảnh/video thật', `${STATE.media.n || 0} file (${STATE.media.v || 0} video). ${(STATE.media.r || 0) < 10 ? 'Nên có ít nhất 20–30 ảnh/video thật để bài không bị nhãn AI và có Reel.' : ''} <a href="#/media">Mở kho</a>`],
      [(STATE.catalog.product || 0) > 0, 'Dữ liệu web', `${STATE.catalog.product || 0} sản phẩm, ${STATE.catalog.combo || 0} combo, ${STATE.catalog.article || 0} bài kiến thức (tự cập nhật 6 giờ/lần).`],
      [s.paused !== '1', 'Tự đăng', s.paused === '1' ? 'Đang tạm dừng — an toàn để bạn xem thử bài trước. Bật ở Cài đặt.' : (s.auto_approve === '1' ? 'Bật, bài tự duyệt (không cần bạn bấm).' : 'Bật, chỉ đăng bài bạn đã bấm Duyệt.')],
    ];
    const mix = STATE.mix.pillars;
    view.innerHTML = `
      <div class="grid cols-3" style="margin-bottom:16px">
        <div class="card stat"><div><b>${c.draft || 0}</b><div class="muted small">bài chờ duyệt</div></div></div>
        <div class="card stat"><div><b>${c.approved || 0}</b><div class="muted small">bài đã duyệt, chờ tới giờ</div></div></div>
        <div class="card stat"><div><b>${c.published || 0}</b><div class="muted small">bài đã đăng</div></div></div>
        <div class="card stat"><div><b style="color:${c.failed ? 'var(--rubber)' : 'inherit'}">${c.failed || 0}</b><div class="muted small">bài lỗi cần xem</div></div></div>
      </div>
      <div class="grid cols-2">
        <div class="card"><h2>Sẵn sàng chạy tự động?</h2>${checks.map(([ok, t, d]) => `<div class="check"><span class="dot ${ok ? 'on' : 'off'}"></span><div><b>${t}</b><p class="muted small">${d}</p></div></div>`).join('')}</div>
        <div class="card"><h2>Lịch 7 ngày tới</h2><div class="slots">${STATE.upcoming.length ? STATE.upcoming.map(u => u.post
          ? `<div class="slot"><time>${fmtTime(u.at)}</time><span>${esc(u.post.title || PILLAR[u.post.pillar])}<br><span class="chip">${PILLAR[u.post.pillar]}</span> <span class="chip">${FORMAT[u.post.format]}</span></span><span class="chip chip--${u.post.status}">${STATUS[u.post.status]}</span></div>`
          : `<div class="slot empty"><time>${fmtTime(u.at)}</time><span>Chưa có bài — app sẽ tự viết trước ${esc(s.lead_days)} ngày</span><span></span></div>`).join('') : '<p class="muted">Chưa đặt giờ đăng.</p>'}</div></div>
        <div class="card"><h2>Tỷ lệ nội dung</h2><p class="muted small">Vạch đỏ = mục tiêu, thanh xanh = thực tế trong ${STATE.mix.sample} bài gần nhất.</p><div class="mix">${Object.entries(mix).map(([k, m]) =>
          `<div class="mix__row"><span>${esc(m.label)}</span><div class="mix__bar"><i style="width:${m.actual}%"></i><s style="left:${m.target}%"></s></div><span class="small">${m.actual}% / ${m.target}%</span></div>`).join('')}</div></div>
        <div class="card"><h2>Nhật ký</h2><div class="log">${STATE.log.map(l => `<div class="${l.level}"><span class="muted">${new Date(l.at.replace(' ', 'T') + 'Z').toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span><span>${esc(l.msg)}</span></div>`).join('') || '<p class="muted">Trống</p>'}</div></div>
      </div>`;
    $('#btnNew').onclick = openNewPost;
    $('#btnTick').onclick = e => busy(e.currentTarget, async () => { await api('/tick', { method: 'POST' }); toast('Đã chạy một lượt kiểm tra'); route(); });
  }

  // ---------- Viết bài mới ----------
  async function openNewPost() {
    const d = $('#dlg'), f = $('#dlgForm');
    const slots = STATE.upcoming.filter(u => !u.post);
    f.innerHTML = `<h2>Viết bài mới</h2>
      <p class="muted small" style="margin:0">Để trống tất cả → app tự chọn chủ đề theo tỷ lệ và chọn sản phẩm/bài viết/ảnh phù hợp.</p>
      <div class="row">
        <label class="field"><span>Loại bài</span><select class="inp" name="pillar"><option value="">Tự chọn theo tỷ lệ</option>${Object.entries(PILLAR).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <label class="field"><span>Giờ đăng</span><input class="inp" type="datetime-local" name="scheduled_at" value="${slots[0] ? toLocalInput(slots[0].at) : ''}"><small>Mặc định: khung trống gần nhất</small></label>
      </div>
      <label class="field"><span>Về sản phẩm / combo / bài kiến thức (tuỳ chọn)</span><input class="inp" name="q" placeholder="Gõ tên để tìm, ví dụ: viscaria, 9000E, giật xoáy…" autocomplete="off"><small id="pickHint">Chưa chọn</small></label>
      <div id="qres" class="slots" style="max-height:220px;overflow:auto"></div>
      <div class="field"><span>Ảnh/video từ kho (tuỳ chọn)</span><div class="thumbs" id="newMedia"><button type="button" class="thumb thumb--add" id="addMedia">+ Chọn<br>từ kho</button></div></div>
      <div class="dlg__act"><button class="btn" value="cancel">Huỷ</button><button class="btn btn--primary" type="button" id="doGen">Viết bài</button></div>`;
    let subject = null, media = [];
    const q = f.elements.q;
    let qt;
    q.oninput = () => {
      clearTimeout(qt);
      qt = setTimeout(async () => {
        if (!q.value.trim()) { $('#qres').innerHTML = ''; return; }
        const rows = await api('/catalog?q=' + encodeURIComponent(q.value.trim()));
        $('#qres').innerHTML = rows.map(r => `<button type="button" class="slot" style="grid-template-columns:44px 1fr auto;border:0;cursor:pointer;text-align:left" data-ref="${esc(r.ref)}" data-kind="${r.kind}" data-name="${esc(r.name)}">
          ${r.image ? `<img src="${esc(r.image)}" style="width:44px;height:44px;object-fit:contain;border-radius:8px;background:#fff">` : '<span></span>'}<span>${esc(r.name)}<br><small class="muted">${r.kind === 'article' ? 'Bài kiến thức' : r.kind === 'combo' ? 'Combo' : esc(r.price || 'Liên hệ')}</small></span><span class="chip">${r.kind === 'article' ? 'Kiến thức' : 'Sản phẩm'}</span></button>`).join('') || '<p class="muted small">Không thấy. Bấm "Đồng bộ dữ liệu web" ở Cài đặt nếu vừa thêm sản phẩm.</p>';
        $$('#qres button').forEach(b => b.onclick = () => { subject = { ref: b.dataset.ref, kind: b.dataset.kind }; $('#pickHint').textContent = 'Đã chọn: ' + b.dataset.name; $('#qres').innerHTML = ''; });
      }, 250);
    };
    const drawMedia = () => {
      $('#newMedia').innerHTML = media.map(m => `<div class="thumb">${m.kind === 'video' ? `<video src="${esc(m.url)}" muted></video>` : `<img src="${esc(m.url)}">`}<button type="button" data-id="${m.id}">×</button></div>`).join('') + '<button type="button" class="thumb thumb--add" id="addMedia">+ Chọn<br>từ kho</button>';
      $$('#newMedia .thumb button').forEach(b => b.onclick = () => { media = media.filter(m => String(m.id) !== b.dataset.id); drawMedia(); });
      $('#addMedia').onclick = async () => { const picked = await pickMedia(media.map(m => m.id), d); if (picked) { media = picked; drawMedia(); } };
    };
    drawMedia();
    $('#doGen').onclick = e => busy(e.currentTarget, async () => {
      const body = { pillar: f.elements.pillar.value || undefined, media_ids: media.map(m => m.id) };
      if (f.elements.scheduled_at.value) body.scheduled_at = new Date(f.elements.scheduled_at.value).toISOString();
      if (subject) { if (subject.kind === 'article') body.article_slug = subject.ref.split(':')[1]; else body.product_slug = subject.ref; }
      await api('/posts/generate', { method: 'POST', body });
      d.close(); toast('Đã viết xong — xem ở Hàng chờ'); location.hash = '#/queue'; route();
    });
    d.showModal();
  }

  // Chọn media từ kho (trả về mảng media đã chọn)
  async function pickMedia(selectedIds, parentDlg) {
    const list = await api('/media');
    return new Promise(res => {
      const wrap = document.createElement('dialog');
      wrap.className = 'dlg';
      const sel = new Set(selectedIds.map(Number));
      wrap.innerHTML = `<form method="dialog"><h2>Chọn ảnh/video</h2>${list.length ? '' : '<p class="muted">Kho đang trống. Thêm ảnh ở mục Kho ảnh/video.</p>'}
        <div class="mgrid picker">${list.map(m => `<div class="mitem ${sel.has(m.id) ? 'is-on' : ''}" data-id="${m.id}"><div class="mitem__img">${m.kind === 'video' ? `<video src="${esc(m.url)}" muted preload="metadata"></video>` : `<img src="${esc(m.url)}" loading="lazy">`}<span class="chip chip--${m.source}">${m.source === 'real' ? 'Thật' : 'AI'}</span>${m.used_count ? `<span class="chip used">đã dùng ${m.used_count}</span>` : ''}</div><div class="mitem__body"><span>${esc(TOPIC[m.topic] || m.topic)}${m.note ? ' · ' + esc(m.note) : ''}</span></div></div>`).join('')}</div>
        <div class="dlg__act"><button class="btn" value="cancel">Huỷ</button><button class="btn btn--primary" value="ok">Dùng ${'<span id="pc">' + sel.size + '</span>'} file</button></div></form>`;
      document.body.appendChild(wrap);
      $$('.mitem', wrap).forEach(el => el.onclick = () => { const id = Number(el.dataset.id); sel.has(id) ? sel.delete(id) : sel.add(id); el.classList.toggle('is-on'); $('#pc', wrap).textContent = sel.size; });
      wrap.onclose = () => { const ok = wrap.returnValue === 'ok'; wrap.remove(); res(ok ? list.filter(m => sel.has(m.id)) : null); };
      wrap.showModal();
    });
  }

  // ---------- Thẻ bài ----------
  function fbPreview(p) {
    const media = p.media.filter(m => !m.missing);
    const mediaHtml = media.length ? `<div class="fb__media n${Math.min(media.length, 4)}">${media.slice(0, 4).map(m => m.kind === 'video'
      ? `<video src="${esc(m.url)}" controls muted preload="metadata"></video>` : `<img src="${esc(m.url)}" loading="lazy" alt="">`).join('')}</div>` : '';
    const linkNote = p.link && STATE.settings.link_in_comment === '1' ? `<div class="fb__link">💬 Bình luận đầu: ${p.product_slug ? 'Xem chi tiết và giá mới nhất' : 'Đọc thêm trên website'}: ${esc(p.link)}</div>` : '';
    return `<div class="fb"><div class="fb__head"><img src="/site-images/optimized/logo-bongbanviet-160.webp" alt=""><div><b>Bóng Bàn Việt</b><small>${p.published_at ? fmtTime(p.published_at) : fmtTime(p.scheduled_at)} · 🌐</small></div></div>
      <div class="fb__text is-clamped">${esc(p.message)}</div><button class="fb__more" type="button">Xem thêm</button>${mediaHtml}${linkNote}</div>`;
  }
  function postCard(p) {
    const m = p.metrics;
    const acts = {
      draft: `<button class="btn btn--sm btn--primary" data-a="approve">Duyệt</button><button class="btn btn--sm" data-a="edit">Sửa</button><button class="btn btn--sm" data-a="rewrite">Viết lại</button><span class="sp"></span><button class="btn btn--sm btn--ghost" data-a="reject">Bỏ</button>`,
      approved: `<button class="btn btn--sm" data-a="edit">Sửa</button><button class="btn btn--sm" data-a="unapprove">Huỷ duyệt</button><span class="sp"></span><button class="btn btn--sm btn--red" data-a="publish">Đăng ngay</button>`,
      failed: `<button class="btn btn--sm btn--red" data-a="publish">Thử đăng lại</button><button class="btn btn--sm" data-a="edit">Sửa</button><span class="sp"></span><button class="btn btn--sm btn--ghost" data-a="reject">Bỏ</button>`,
      rejected: `<button class="btn btn--sm" data-a="restore">Khôi phục</button><span class="sp"></span><button class="btn btn--sm btn--ghost" data-a="delete">Xoá hẳn</button>`,
      published: p.fb_url ? `<a class="btn btn--sm" href="${esc(p.fb_url)}" target="_blank" rel="noopener">Mở trên Facebook</a>` : '',
      publishing: '<span class="muted small">Đang tải lên Facebook…</span>',
    }[p.status] || '';
    return `<article class="post" data-id="${p.id}">
      <div class="post__meta"><span class="chip chip--${p.status}">${STATUS[p.status]}</span><span class="chip">${PILLAR[p.pillar]}</span><span class="chip">${FORMAT[p.format]}</span>${p.writer === 'mau' ? '<span class="chip chip--draft" title="Chưa có API key Claude">viết theo mẫu</span>' : ''}<time>${fmtTime(p.published_at || p.scheduled_at)}</time></div>
      ${p.subject ? `<div class="post__subject" style="margin-top:6px">Về: <a href="${esc(p.subject.url)}" target="_blank" rel="noopener">${esc(p.subject.name)}</a>${p.subject.price ? ' · ' + esc(p.subject.price) : ''}</div>` : ''}
      ${p.error ? `<div class="post__err">${esc(p.error)}</div>` : ''}
      <div class="post__body">${fbPreview(p)}</div>
      ${m ? `<div class="post__metrics">${m.reach != null ? `<span><b>${m.reach}</b> tiếp cận</span>` : ''}${m.views != null ? `<span><b>${m.views}</b> lượt xem</span>` : ''}<span><b>${m.reactions ?? 0}</b> cảm xúc</span><span><b>${m.comments ?? 0}</b> bình luận</span><span><b>${m.shares ?? 0}</b> chia sẻ</span></div>` : ''}
      <div class="post__act">${acts}</div></article>`;
  }
  function bindPosts(container, reload) {
    $$('.fb__more', container).forEach(b => {
      const t = b.previousElementSibling;
      if (t.scrollHeight <= t.clientHeight + 2) b.remove();
      b.onclick = () => { t.classList.toggle('is-clamped'); b.textContent = t.classList.contains('is-clamped') ? 'Xem thêm' : 'Thu gọn'; };
    });
    $$('.post [data-a]', container).forEach(btn => btn.onclick = async () => {
      const card = btn.closest('.post'), id = card.dataset.id, a = btn.dataset.a;
      if (a === 'edit') return editPost(card, id, reload);
      if (a === 'publish' && !(await confirmDlg('Đăng bài này lên Facebook ngay?', 'Bài sẽ hiện công khai trên page Bóng Bàn Việt ngay lập tức.', 'Đăng ngay', true))) return;
      if (a === 'delete' && !(await confirmDlg('Xoá hẳn bài này?', 'Bài nháp sẽ bị xoá khỏi app, không khôi phục được.', 'Xoá', true))) return;
      await busy(btn, async () => {
        if (a === 'delete') await api('/posts/' + id, { method: 'DELETE' });
        else await api('/posts/' + id + '/' + a, { method: 'POST' });
        toast({ approve: 'Đã duyệt — sẽ đăng đúng giờ', publish: 'Đã đăng lên Facebook', rewrite: 'Đã viết lại', reject: 'Đã bỏ bài', restore: 'Đã khôi phục', unapprove: 'Đã huỷ duyệt', delete: 'Đã xoá' }[a]);
        reload();
      }).catch(() => reload());
    });
  }
  function editPost(card, id, reload) {
    api('/posts?status=draft,approved,failed').then(list => {
      const p = list.find(x => String(x.id) === String(id));
      if (!p) return;
      let media = p.media.slice();
      const body = $('.post__body', card), act = $('.post__act', card);
      body.innerHTML = `<div class="edit">
        <label class="field"><span>Nội dung</span><textarea class="inp" name="message">${esc(p.message)}</textarea><small>Link web được thêm tự động${STATE.settings.link_in_comment === '1' ? ' ở bình luận đầu' : ''}: ${esc(p.link || 'không có')}</small></label>
        <label class="field"><span>Giờ đăng</span><input class="inp" type="datetime-local" name="at" value="${toLocalInput(p.scheduled_at)}"></label>
        <div class="field"><span>Ảnh/video</span><div class="thumbs"></div></div></div>`;
      const draw = () => {
        $('.thumbs', body).innerHTML = media.map((m, i) => `<div class="thumb">${m.kind === 'video' ? `<video src="${esc(m.url)}" muted></video>` : `<img src="${esc(m.url)}">`}<button type="button" data-i="${i}">×</button></div>`).join('') + '<button type="button" class="thumb thumb--add">+ Từ kho</button>';
        $$('.thumb button[data-i]', body).forEach(b => b.onclick = () => { media.splice(Number(b.dataset.i), 1); draw(); });
        $('.thumb--add', body).onclick = async () => {
          const picked = await pickMedia(media.filter(m => m.type === 'media').map(m => m.id));
          if (picked) { media = media.filter(m => m.type === 'web').concat(picked.map(x => ({ type: 'media', id: x.id, kind: x.kind, url: x.url }))); draw(); }
        };
      };
      draw();
      act.innerHTML = `<button class="btn btn--sm btn--primary" data-s="save">Lưu</button><button class="btn btn--sm" data-s="cancel">Huỷ</button>`;
      $('[data-s=cancel]', act).onclick = reload;
      $('[data-s=save]', act).onclick = e => busy(e.currentTarget, async () => {
        await api('/posts/' + id, { method: 'PUT', body: { message: $('[name=message]', body).value, scheduled_at: new Date($('[name=at]', body).value).toISOString(), media: media.map(m => m.type === 'web' ? { type: 'web', url: m.url } : { type: 'media', id: m.id }) } });
        toast('Đã lưu'); reload();
      });
    });
  }

  // ---------- Hàng chờ ----------
  async function viewQueue() {
    const f = sessionStorage.getItem('qf') || 'draft,approved,failed';
    setHead('Hàng chờ', 'Xem trước đúng như trên Facebook. Bài "Đã duyệt" sẽ tự đăng khi tới giờ (nếu không tạm dừng).',
      `<button class="btn btn--primary" id="btnNew">+ Viết bài mới</button>`);
    const tabs = [['draft,approved,failed', 'Chưa đăng'], ['draft', 'Chờ duyệt'], ['approved', 'Đã duyệt'], ['failed', 'Lỗi'], ['rejected', 'Đã bỏ']];
    const list = await api('/posts?status=' + f);
    view.innerHTML = `<div class="tabs">${tabs.map(([k, l]) => `<button data-f="${k}" aria-pressed="${k === f}">${l}</button>`).join('')}</div>
      ${list.length ? `<div class="posts">${list.map(postCard).join('')}</div>` : `<div class="empty-state">Không có bài nào ở đây.<br><br><button class="btn btn--primary" id="btnNew2">Viết bài đầu tiên</button></div>`}`;
    $$('.tabs button').forEach(b => b.onclick = () => { sessionStorage.setItem('qf', b.dataset.f); route(); });
    $('#btnNew').onclick = openNewPost;
    if ($('#btnNew2')) $('#btnNew2').onclick = openNewPost;
    bindPosts(view, route);
  }

  // ---------- Đã đăng ----------
  async function viewPublished() {
    setHead('Đã đăng & số liệu', 'Số liệu tự cập nhật 3 giờ/lần. Lượt tiếp cận cần quyền read_insights.',
      `<button class="btn" id="btnMetrics">Cập nhật số liệu</button>`);
    const list = await api('/posts?status=published');
    const agg = {};
    for (const p of list) {
      const k = PILLAR[p.pillar] + ' · ' + FORMAT[p.format];
      const a = agg[k] || (agg[k] = { n: 0, reach: 0, eng: 0 });
      a.n++; const m = p.metrics || {};
      a.reach += Number(m.reach || m.views || 0); a.eng += Number(m.reactions || 0) + Number(m.comments || 0) * 2 + Number(m.shares || 0) * 3;
    }
    const rows = Object.entries(agg).sort((a, b) => b[1].eng / b[1].n - a[1].eng / a[1].n);
    view.innerHTML = list.length ? `
      <div class="card" style="margin-bottom:16px"><h2>Loại bài nào hiệu quả?</h2><p class="muted small">Điểm tương tác = cảm xúc + bình luận×2 + chia sẻ×3, tính trung bình mỗi bài.</p>
        <table class="tbl"><thead><tr><th>Loại bài</th><th class="num">Số bài</th><th class="num">Tiếp cận TB</th><th class="num">Điểm tương tác TB</th></tr></thead><tbody>
        ${rows.map(([k, a]) => `<tr><td>${esc(k)}</td><td class="num">${a.n}</td><td class="num">${Math.round(a.reach / a.n)}</td><td class="num">${(a.eng / a.n).toFixed(1)}</td></tr>`).join('')}</tbody></table></div>
      <div class="posts">${list.map(postCard).join('')}</div>` : '<div class="empty-state">Chưa có bài nào được đăng.</div>';
    $('#btnMetrics').onclick = e => busy(e.currentTarget, async () => { const r = await api('/metrics/refresh', { method: 'POST' }); toast('Đã cập nhật ' + r.updated + ' bài'); route(); });
    bindPosts(view, route);
  }

  // ---------- Kho media ----------
  async function viewMedia() {
    setHead('Kho ảnh/video', 'Ảnh/video thật của cửa hàng giúp bài không bị Facebook gắn nhãn AI. Gắn sản phẩm và ghi chú để Claude viết đúng.',
      `<button class="btn btn--primary" id="btnUp">+ Thêm ảnh/video</button>`);
    const list = await api('/media');
    const products = await api('/catalog?kind=product,combo&q=');
    view.innerHTML = `
      <div class="drop" id="drop"><b>Kéo thả ảnh/video vào đây</b><br><span class="small">Hoặc bấm "Thêm ảnh/video". Video dọc 9:16, 5–60 giây sẽ được đăng thành Reel.</span>
        <div class="row" style="max-width:760px;margin:14px auto 0;text-align:left">
          <label class="field"><span>Nguồn</span><select class="inp" id="upSource"><option value="real">Ảnh/video thật</option><option value="ai">Infographic/ảnh AI</option></select></label>
          <label class="field"><span>Chủ đề</span><select class="inp" id="upTopic">${Object.entries(TOPIC).filter(([k]) => k).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
          <label class="field"><span>Ghi chú chung (tuỳ chọn)</span><input class="inp" id="upNote" placeholder="VD: Khách CLB Thanh Xuân nhận cốt mới"></label>
        </div></div>
      <datalist id="prodList">${products.map(p => `<option value="${esc(p.ref)}">${esc(p.name)}</option>`).join('')}</datalist>
      ${list.length ? `<div class="mgrid">${list.map(m => `<div class="mitem" data-id="${m.id}">
        <div class="mitem__img">${m.kind === 'video' ? `<video src="${esc(m.url)}" controls muted preload="metadata"></video>` : `<img src="${esc(m.url)}" loading="lazy" alt="">`}<span class="chip chip--${m.source}">${m.source === 'real' ? 'Thật' : 'AI'}</span>${m.used_count ? `<span class="chip used">đã đăng ${m.used_count}</span>` : ''}</div>
        <div class="mitem__body">
          <select class="inp" data-f="topic">${Object.entries(TOPIC).map(([k, v]) => `<option value="${k}" ${m.topic === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
          <select class="inp" data-f="source"><option value="real" ${m.source === 'real' ? 'selected' : ''}>Ảnh/video thật</option><option value="ai" ${m.source === 'ai' ? 'selected' : ''}>Infographic/AI</option></select>
          <input class="inp" data-f="product_slug" list="prodList" placeholder="Sản phẩm (gõ để tìm)" value="${esc(m.product_slug)}">
          <input class="inp" data-f="note" placeholder="Ghi chú cho Claude" value="${esc(m.note)}">
          <button class="btn btn--sm btn--ghost" data-del>Xoá</button>
        </div></div>`).join('')}</div>` : ''}`;
    const pick = $('#filePick');
    const doUpload = files => {
      if (!files.length) return;
      const fd = new FormData();
      for (const f of files) fd.append('files', f);
      fd.append('source', $('#upSource').value); fd.append('topic', $('#upTopic').value); fd.append('note', $('#upNote').value);
      toast('Đang tải lên ' + files.length + ' file…');
      api('/media', { method: 'POST', body: fd }).then(r => { toast('Đã thêm ' + r.ids.length + ' file'); route(); }).catch(e => toast(e.message, true));
    };
    $('#btnUp').onclick = () => pick.click();
    pick.onchange = () => { doUpload(Array.from(pick.files)); pick.value = ''; };
    const drop = $('#drop');
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('is-over'); };
    drop.ondragleave = () => drop.classList.remove('is-over');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('is-over'); doUpload(Array.from(e.dataTransfer.files)); };
    $$('.mitem').forEach(el => {
      const id = el.dataset.id;
      $$('[data-f]', el).forEach(inp => inp.onchange = () => api('/media/' + id, { method: 'PUT', body: { [inp.dataset.f]: inp.value } }).then(() => toast('Đã lưu')).catch(e => toast(e.message, true)));
      $('[data-del]', el).onclick = async () => {
        if (!(await confirmDlg('Xoá file này khỏi kho?', 'File sẽ bị xoá khỏi máy (bài đã đăng trên Facebook không bị ảnh hưởng).', 'Xoá', true))) return;
        api('/media/' + id, { method: 'DELETE' }).then(() => { toast('Đã xoá'); route(); }).catch(e => toast(e.message, true));
      };
    });
  }

  // ---------- Cài đặt ----------
  async function viewSettings() {
    const s = STATE.settings;
    setHead('Cài đặt', 'Token và API key chỉ lưu trên máy này (thư mục fanpage/data), không đưa lên GitHub.',
      `<button class="btn btn--primary" id="btnSave">Lưu cài đặt</button>`);
    const sw = (name, title, desc) => `<label class="switch"><input type="checkbox" name="${name}" ${s[name] === '1' ? 'checked' : ''}><span><b>${title}</b><small>${desc}</small></span></label>`;
    view.innerHTML = `<form id="setForm" class="grid cols-2" onsubmit="return false">
      <div class="card">
        <h2>Chạy tự động</h2>
        <label class="switch"><input type="checkbox" name="run" ${s.paused !== '1' ? 'checked' : ''}><span><b>Bật tự đăng lên Facebook</b><small>Tắt = tạm dừng: app vẫn viết bài nhưng không đăng.</small></span></label>
        ${sw('auto_generate', 'Tự viết bài cho các khung giờ sắp tới', 'Mỗi lần 1 bài, chuẩn bị trước số ngày bên dưới.')}
        ${sw('auto_approve', 'Tự duyệt bài (không cần bạn bấm Duyệt)', 'Chỉ bật khi đã xem vài tuần và hài lòng với chất lượng bài.')}
        ${sw('link_in_comment', 'Đặt link website ở bình luận đầu', 'Thường ít bị giảm tiếp cận hơn so với link ngay trong bài.')}
        <h3>Lịch đăng</h3>
        <div class="row">
          <label class="field"><span>Giờ đăng mỗi ngày</span><input class="inp" name="post_times" value="${esc(s.post_times)}"><small>VD: 11:30, 19:30</small></label>
          <label class="field"><span>Chuẩn bị trước (ngày)</span><input class="inp" type="number" min="1" max="14" name="lead_days" value="${esc(s.lead_days)}"></label>
          <label class="field"><span>Tối đa bài/ngày</span><input class="inp" type="number" min="1" max="5" name="max_per_day" value="${esc(s.max_per_day)}"></label>
          <label class="field"><span>Reel mỗi tuần</span><input class="inp" type="number" min="0" max="14" name="reels_per_week" value="${esc(s.reels_per_week)}"><small>Cần video thật trong kho</small></label>
        </div>
        <div class="field" style="margin-top:10px"><span>Ngày đăng</span><div class="thumbs">${[1, 2, 3, 4, 5, 6, 0].map(d => `<label class="chip" style="cursor:pointer"><input type="checkbox" name="day" value="${d}" ${s.post_days.split(',').includes(String(d)) ? 'checked' : ''}> ${d === 0 ? 'CN' : 'T' + (d + 1)}</label>`).join('')}</div></div>
        <h3>Tỷ lệ nội dung (%)</h3>
        <div class="row">
          <label class="field"><span>Kiến thức</span><input class="inp" type="number" min="0" name="mix_kien_thuc" value="${esc(s.mix_kien_thuc)}"></label>
          <label class="field"><span>Review</span><input class="inp" type="number" min="0" name="mix_review" value="${esc(s.mix_review)}"></label>
          <label class="field"><span>Cộng đồng</span><input class="inp" type="number" min="0" name="mix_cong_dong" value="${esc(s.mix_cong_dong)}"></label>
          <label class="field"><span>Khuyến mãi</span><input class="inp" type="number" min="0" name="mix_khuyen_mai" value="${esc(s.mix_khuyen_mai)}"></label>
        </div>
        <p class="muted small">Bài "Cộng đồng" chỉ viết khi kho có ảnh thật chủ đề Cộng đồng/Cửa hàng. Bài "Khuyến mãi" chỉ viết khi ô Khuyến mãi bên dưới có nội dung — app không tự bịa khuyến mãi.</p>
        <h3>Nội dung</h3>
        <label class="field"><span>Khuyến mãi đang chạy</span><textarea class="inp" name="promo_text" rows="3" placeholder="VD: Giảm 10% mặt vợt Tibhar đến hết 31/12, miễn phí dán mặt.">${esc(s.promo_text)}</textarea><small>Để trống khi không có khuyến mãi.</small></label>
        <label class="field" style="margin-top:10px"><span>Hashtag luôn có</span><input class="inp" name="base_hashtags" value="${esc(s.base_hashtags)}"></label>
        <label class="field" style="margin-top:10px"><span>Yêu cầu thêm cho người viết</span><textarea class="inp" name="extra_rules" rows="3" placeholder="VD: Nhắc dịch vụ dán mặt vợt miễn phí khi mua cốt + mặt.">${esc(s.extra_rules)}</textarea></label>
      </div>
      <div class="grid" style="align-content:start">
        <div class="card">
          <h2>Facebook Page</h2>
          <div class="row">
            <label class="field"><span>Page ID</span><input class="inp" name="page_id" value="${esc(s.page_id)}" placeholder="VD: 1029384756…"></label>
            <label class="field"><span>Graph API version</span><input class="inp" name="graph_version" value="${esc(s.graph_version)}"></label>
          </div>
          <label class="field" style="margin-top:10px"><span>Page access token ${s.has_page_token ? `<span class="chip chip--approved">đã lưu ${esc(s.page_token_tail)}</span>` : ''}</span><input class="inp" type="password" name="page_token" autocomplete="off" placeholder="${s.has_page_token ? 'Để trống = giữ token cũ' : 'Dán Page access token'}"></label>
          <div class="thumbs" style="margin-top:10px"><button class="btn btn--sm" type="button" id="btnFb">Kiểm tra kết nối</button>${s.has_page_token ? '<button class="btn btn--sm btn--ghost" type="button" id="btnClearFb">Xoá token</button>' : ''}</div>
          <div id="fbResult" class="small" style="margin-top:8px"></div>
          <h3>Lấy Page token (làm 1 lần, ~15 phút)</h3>
          <ol class="steps">
            <li>Mở <a href="https://developers.facebook.com/apps" target="_blank" rel="noopener">developers.facebook.com/apps</a> bằng tài khoản quản trị page → <b>Tạo ứng dụng</b> → chọn loại <b>Business</b> (Doanh nghiệp), gắn với Business của Bóng Bàn Việt.</li>
            <li>Mở <a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noopener">Graph API Explorer</a> → chọn ứng dụng vừa tạo → thêm quyền: <code>pages_show_list</code> <code>pages_read_engagement</code> <code>pages_manage_posts</code> <code>pages_read_user_content</code> <code>read_insights</code> <code>publish_video</code> → <b>Generate Access Token</b> và cho phép trang Bóng Bàn Việt.</li>
            <li>Đổi sang token dài hạn: mở <a href="https://developers.facebook.com/tools/debug/accesstoken/" target="_blank" rel="noopener">Access Token Debugger</a>, dán token → <b>Extend Access Token</b>. Quay lại Explorer, dán token dài hạn rồi gọi <code>me/accounts</code>.</li>
            <li>Trong kết quả, tìm Bóng Bàn Việt: copy <code>id</code> vào ô Page ID và <code>access_token</code> vào ô Page token → Lưu → Kiểm tra kết nối. Token page lấy từ token dài hạn sẽ không hết hạn trừ khi đổi mật khẩu/gỡ quyền.</li>
          </ol>
          <p class="note" style="margin-top:12px">Đăng thử 1 bài rồi mở page bằng tài khoản khác hoặc cửa sổ ẩn danh. Nếu người khác không thấy bài, chuyển ứng dụng sang chế độ <b>Live</b> (cần điền URL chính sách quyền riêng tư).</p>
        </div>
        <div class="card">
          <h2>Claude (viết bài)</h2>
          <label class="field"><span>API key Anthropic ${s.has_anthropic_key ? `<span class="chip chip--approved">đã lưu ${esc(s.anthropic_key_tail)}</span>` : ''}</span><input class="inp" type="password" name="anthropic_key" autocomplete="off" placeholder="${s.has_anthropic_key ? 'Để trống = giữ key cũ' : 'sk-ant-…'}"><small>Lấy ở console.anthropic.com → API keys. Không có key: app viết theo mẫu.</small></label>
          <label class="field" style="margin-top:10px"><span>Model</span><select class="inp" name="claude_model">${['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'].map(m => `<option ${s.claude_model === m ? 'selected' : ''}>${m}</option>`).join('')}</select><small>Opus viết hay nhất; Sonnet/Haiku rẻ hơn. 1 bài/ngày tốn rất ít.</small></label>
          <div class="thumbs" style="margin-top:10px"><button class="btn btn--sm" type="button" id="btnClaude">Thử kết nối Claude</button>${s.has_anthropic_key ? '<button class="btn btn--sm btn--ghost" type="button" id="btnClearKey">Xoá key</button>' : ''}</div>
        </div>
        <div class="card">
          <h2>Dữ liệu website</h2>
          <label class="field"><span>Địa chỉ web</span><input class="inp" name="site_url" value="${esc(s.site_url)}"></label>
          <p class="muted small">${STATE.catalog.product || 0} sản phẩm · ${STATE.catalog.combo || 0} combo · ${STATE.catalog.article || 0} bài kiến thức</p>
          <button class="btn btn--sm" type="button" id="btnSync">Đồng bộ dữ liệu web ngay</button>
        </div>
      </div></form>`;
    const form = $('#setForm');
    const collect = () => {
      const fd = new FormData(form), body = {};
      for (const k of ['post_times', 'lead_days', 'max_per_day', 'reels_per_week', 'mix_kien_thuc', 'mix_review', 'mix_cong_dong', 'mix_khuyen_mai', 'promo_text', 'base_hashtags', 'extra_rules', 'page_id', 'graph_version', 'page_token', 'anthropic_key', 'claude_model', 'site_url']) body[k] = fd.get(k) ?? '';
      for (const k of ['auto_generate', 'auto_approve', 'link_in_comment']) body[k] = form.elements[k].checked ? '1' : '0';
      body.paused = form.elements.run.checked ? '0' : '1';
      body.post_days = fd.getAll('day').join(',');
      return body;
    };
    const save = async () => { await api('/settings', { method: 'PUT', body: collect() }); await loadState(); };
    form.elements.run.onchange = async e => {
      if (e.target.checked && !(await confirmDlg('Bật tự đăng?', `Từ giờ, bài <b>đã duyệt</b>${form.elements.auto_approve.checked ? ' (và bài tự duyệt)' : ''} sẽ tự đăng công khai lên page khi tới giờ, miễn là máy bật và app đang chạy.`, 'Bật tự đăng'))) e.target.checked = false;
    };
    form.elements.auto_approve.onchange = async e => {
      if (e.target.checked && !(await confirmDlg('Bật tự duyệt?', 'Bài Claude viết sẽ được đăng mà không cần bạn xem trước. Nên chỉ bật sau khi đã kiểm tra chất lượng vài tuần.', 'Bật tự duyệt'))) e.target.checked = false;
    };
    $('#btnSave').onclick = e => busy(e.currentTarget, async () => { await save(); toast('Đã lưu cài đặt'); route(); });
    $('#btnFb').onclick = e => busy(e.currentTarget, async () => {
      await save();
      try {
        const r = await api('/fb/check', { method: 'POST' });
        $('#fbResult').innerHTML = `<span class="chip chip--approved">Kết nối được</span> <b>${esc(r.name)}</b> · ${r.followers ?? '?'} người theo dõi ${r.warning ? `<p class="post__err" style="margin:6px 0 0">${esc(r.warning)}</p>` : ''}`;
      } catch (err) { $('#fbResult').innerHTML = `<p class="post__err" style="margin:0">${esc(err.message)}</p>`; }
    });
    $('#btnClaude').onclick = e => busy(e.currentTarget, async () => { await save(); const r = await api('/claude/test', { method: 'POST' }); toast('Claude hoạt động: ' + r.model); });
    $('#btnSync').onclick = e => busy(e.currentTarget, async () => { await save(); const r = await api('/catalog/refresh', { method: 'POST' }); toast(`Đã đồng bộ ${r.product} sản phẩm, ${r.combo} combo, ${r.article} bài`); route(); });
    if ($('#btnClearFb')) $('#btnClearFb').onclick = async () => { if (await confirmDlg('Xoá Page token?', 'App sẽ không đăng được nữa cho tới khi nhập token mới.', 'Xoá', true)) { await api('/settings', { method: 'PUT', body: { clear_page_token: true, paused: '1' } }); route(); } };
    if ($('#btnClearKey')) $('#btnClearKey').onclick = async () => { if (await confirmDlg('Xoá API key Claude?', 'App sẽ quay về viết theo mẫu.', 'Xoá', true)) { await api('/settings', { method: 'PUT', body: { clear_anthropic_key: true } }); route(); } };
  }

  route();
  setInterval(() => { if (!document.hidden && !$('#dlg').open && !document.querySelector('.edit')) loadState().catch(() => {}); }, 30000);
})();
