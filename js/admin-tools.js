/* Admin: Chatbot + Chuẩn hoá ảnh */
(function () {
  'use strict';
  const A = window.ADM; if (!A) return;
  const { $, $$, esc, icon, toast } = A;
  const TYPE_LABEL = { store: 'Cửa hàng', product: 'Sản phẩm', combo: 'Combo', article: 'Bài viết', page: 'Trang web', faq: 'Hỏi đáp', url: 'Nguồn ngoài', note: 'Ghi chú' };
  const EDITABLE = ['faq', 'url', 'note'];

  /* ═════════ Chatbot ═════════ */
  A.views.chatbot = {
    title: 'Chatbot tư vấn',
    subtitle: 'Bot chỉ trả lời từ dữ liệu cửa hàng: sản phẩm, combo, bài viết, chính sách và mục hỏi đáp bạn thêm.',
    async render(view, [tab = 'settings']) {
      const TABS = [['settings', 'Cài đặt'], ['test', 'Thử trò chuyện'], ['knowledge', 'Kho tri thức'], ['questions', 'Câu hỏi của khách']];
      view.innerHTML = `<div class="tabs" role="tablist">${TABS.map(([k, l]) => `<a class="tab${k === tab ? ' is-on' : ''}" role="tab" href="#/chatbot/${k}">${l}</a>`).join('')}</div><div id="cbBody"><div class="skel"></div></div>`;
      const body = $('#cbBody', view);
      await ({ settings, test, knowledge, questions }[tab] || settings)(body);
    },
  };

  /* ── Cài đặt ── */
  async function settings(root) {
    const [c, s] = await Promise.all([A.api('/api/admin/chatbot/config'), A.api('/api/admin/chatbot/stats')]);
    A.data.chatOpen = s.logs.open || 0;
    const keyField = (k, label, hint) => `<label class="field"><span>${label}</span>
      <div class="row" style="flex-wrap:nowrap"><input class="inp mono" type="password" name="${k}" autocomplete="off" placeholder="${c['has_' + k] ? 'Đã lưu ' + esc(c[k + '_tail']) + ' — dán key mới để thay' : 'Dán API key'}">
      ${c['has_' + k] ? `<button type="button" class="btn btn--sm btn--ghost" data-clear="${k}">Xoá key</button>` : ''}</div><small>${hint}</small></label>`;
    const ready = c.provider === 'openai' ? (c.has_key_openai && c.model_openai) : c.has_key_anthropic;
    root.innerHTML = `<div class="cards" style="grid-template-columns:minmax(0,1.4fr) minmax(280px,1fr)">
      <form class="card stack" id="cfg">
        <div class="row" style="justify-content:space-between"><div><h2>Trợ lý trên website</h2><p class="sub" style="margin:0">Khung chat hiện ở góc phải mọi trang khi bật.</p></div>
          <label class="switch"><input type="checkbox" name="enabled"${c.enabled === '1' ? ' checked' : ''}>Bật chatbot</label></div>
        <div class="status-line${ready ? ' ok' : ''}">${ready ? 'AI sẵn sàng: bot soạn câu trả lời tự nhiên từ dữ liệu cửa hàng.' : 'Chưa có API key: bot vẫn chạy ở chế độ tìm kiếm, liệt kê sản phẩm và bài viết liên quan.'}</div>
        <div class="grid2"><label class="field"><span>Nhà cung cấp AI</span><select class="inp" name="provider">
          <option value="claude"${c.provider !== 'openai' ? ' selected' : ''}>Claude (Anthropic)</option>
          <option value="openai"${c.provider === 'openai' ? ' selected' : ''}>OpenAI</option></select></label><span></span></div>
        <div class="grid2" data-p="claude">${keyField('key_anthropic', 'API key Claude', 'Lấy ở console.anthropic.com → API keys. Key chỉ lưu trên máy chủ, không hiện lại.')}
          <label class="field"><span>Model</span><select class="inp" name="model_claude">${c.claude_models.map(m => `<option value="${esc(m)}"${m === c.model_claude ? ' selected' : ''}>${esc(m)}${m.includes('opus') ? ' · tốt nhất' : m.includes('haiku') ? ' · rẻ, nhanh' : ' · cân bằng'}</option>`).join('')}</select></label></div>
        <div class="grid2" data-p="openai">${keyField('key_openai', 'API key OpenAI', 'Lấy ở platform.openai.com → API keys.')}
          <label class="field"><span>Model</span><input class="inp mono" name="model_openai" value="${esc(c.model_openai)}" placeholder="Tên model, vd gpt-…"><small>Nhập đúng tên model trong tài khoản OpenAI của bạn.</small></label></div>
        <label class="field"><span>Lời chào</span><textarea class="inp" name="greeting" rows="2">${esc(c.greeting)}</textarea></label>
        <label class="field"><span>Hướng dẫn thêm cho bot <small class="muted">(tuỳ chọn)</small></span><textarea class="inp" name="instructions" rows="4" placeholder="vd: Ưu tiên gợi ý combo cho người mới. Luôn hỏi khách đánh tay thuận hay tay trái.">${esc(c.instructions)}</textarea><small>Bot vẫn chỉ được dùng dữ liệu cửa hàng, không bịa giá hay tồn kho.</small></label>
        <div class="grid2"><label class="field"><span>Giới hạn lượt gọi AI mỗi ngày</span><input class="inp" type="number" min="0" name="daily_limit" value="${esc(c.daily_limit)}"><small>Hết lượt, bot chuyển sang chế độ tìm kiếm. Hôm nay: ${s.llm_today} lượt.</small></label><span></span></div>
        <div><button class="btn btn--primary" id="saveCfg">Lưu cài đặt</button></div>
      </form>
      <div class="stack">
        <section class="card"><h2>Kho tri thức</h2><p class="sub">Tự đồng bộ khi bạn sửa sản phẩm, combo, bài viết.${s.last_sync ? ' Lần cuối: ' + esc(A.fmtDate(s.last_sync)) : ''}</p>
          <div class="bars">${Object.entries(s.knowledge).map(([k, n]) => `<div class="bar"><span>${TYPE_LABEL[k] || k}</span><i style="width:${Math.min(100, Math.round(n / Math.max(...Object.values(s.knowledge)) * 100))}%"></i><span>${n}</span></div>`).join('')}</div>
          <p style="margin:14px 0 0"><button class="btn btn--sm" id="syncNow">Đồng bộ lại ngay</button></p></section>
        <section class="card"><h2>Dữ liệu còn thiếu</h2><p class="sub">Bot chỉ trả lời tốt khi sản phẩm có mô tả và thông số.</p>
          <div class="todo"><a href="#/products/all/no-desc"><span class="n${s.gaps.no_description ? '' : ' zero'}">${s.gaps.no_description}</span><b>Sản phẩm chưa có mô tả</b></a>
          <a href="#/products"><span class="n${s.gaps.no_specs ? '' : ' zero'}">${s.gaps.no_specs}</span><b>Sản phẩm chưa có thông số</b></a>
          <a href="#/chatbot/questions"><span class="n${s.logs.open ? '' : ' zero'}">${s.logs.open || 0}</span><b>Câu hỏi bot chưa trả lời được</b></a></div></section>
      </div></div>`;
    const form = $('#cfg', root);
    const showProvider = () => { const p = form.provider.value; $$('[data-p]', form).forEach(el => { el.hidden = el.dataset.p !== p; }); };
    form.addEventListener('change', (e) => { if (e.target.name === 'provider') showProvider(); });
    showProvider();
    root.addEventListener('click', async (e) => {
      const clr = e.target.closest('[data-clear]');
      if (clr) {
        if (!(await A.confirm('Xoá API key?', 'Bot sẽ chuyển sang chế độ tìm kiếm nếu đây là nhà cung cấp đang dùng.', 'Xoá key', true))) return;
        try { await A.api('/api/admin/chatbot/config', { method: 'PUT', body: { ['clear_' + clr.dataset.clear]: true } }); toast('Đã xoá key'); settings(root); } catch (ex) { toast(ex.message, true); }
      }
      if (e.target.closest('#syncNow')) {
        const b = e.target.closest('#syncNow'); A.busy(b, true, 'Đang đồng bộ…');
        try { const r = await A.api('/api/admin/chatbot/sync', { method: 'POST' }); toast(`Đã đồng bộ ${r.count} mục`); settings(root); } catch (ex) { toast(ex.message, true); A.busy(b, false); }
      }
    });
    form.onsubmit = async (e) => {
      e.preventDefault();
      const b = { enabled: form.enabled.checked, provider: form.provider.value, model_claude: form.model_claude.value, model_openai: form.model_openai.value,
        greeting: form.greeting.value, instructions: form.instructions.value, daily_limit: form.daily_limit.value };
      if (form.key_anthropic.value.trim()) b.key_anthropic = form.key_anthropic.value.trim();
      if (form.key_openai.value.trim()) b.key_openai = form.key_openai.value.trim();
      if (b.provider === 'openai' && b.key_openai && !b.model_openai.trim()) { toast('Nhập tên model OpenAI', true); return; }
      const btn = $('#saveCfg', form); A.busy(btn, true);
      try { await A.api('/api/admin/chatbot/config', { method: 'PUT', body: b }); toast('Đã lưu cài đặt chatbot'); settings(root); } catch (ex) { toast(ex.message, true); A.busy(btn, false); }
    };
  }

  /* ── Thử trò chuyện ── */
  async function test(root) {
    const hist = [];
    root.innerHTML = `<div class="chat-test">
      <section class="card stack"><div><h2>Hỏi thử như khách</h2><p class="sub" style="margin:0">Không ghi vào lịch sử câu hỏi. Có tính vào giới hạn AI mỗi ngày.</p></div>
        <div class="chat-log" id="log"><div class="bubble bubble--bot">Gõ một câu hỏi, ví dụ: “Cốt Butterfly dưới 3 triệu cho người mới?”</div></div>
        <form class="row" id="ask" style="flex-wrap:nowrap"><input class="inp" name="q" placeholder="Nhập câu hỏi…" autocomplete="off" maxlength="500" autofocus><button class="btn btn--primary">Gửi</button><button type="button" class="btn btn--ghost" id="reset">Làm mới</button></form>
        <div class="row" style="gap:6px">${['Viscaria giá bao nhiêu?', 'Mặt vợt nào xoáy tốt dưới 1 triệu?', 'Shop mở cửa mấy giờ?', 'Đổi trả thế nào?', 'Combo cho người mới chơi'].map(q => `<button type="button" class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div></section>
      <section class="card"><h2>Bot đã đọc những tài liệu nào</h2><p class="sub">Tài liệu tìm được cho câu hỏi gần nhất, xếp theo độ liên quan.</p><div class="stack" id="docs" style="gap:8px"><p class="muted small">Chưa có câu hỏi.</p></div></section></div>`;
    const log = $('#log', root), form = $('#ask', root);
    const add = (cls, html) => { log.insertAdjacentHTML('beforeend', `<div class="bubble ${cls}">${html}</div>`); log.scrollTop = log.scrollHeight; return log.lastElementChild; };
    async function send(q) {
      if (!q) return;
      add('bubble--me', esc(q)); const wait = add('bubble--bot', '<span class="muted">Đang tìm…</span>');
      try {
        const r = await A.api('/api/admin/chatbot/test', { method: 'POST', body: { message: q, history: hist.slice(-6) } });
        const modeLabel = { llm: (r.provider === 'openai' ? 'OpenAI ' : '') + (r.model || 'AI'), search: 'chế độ tìm kiếm', fallback: 'không tìm thấy dữ liệu', smalltalk: 'chào hỏi' }[r.mode] || r.mode;
        wait.innerHTML = esc(r.reply) + `<div class="small muted" style="margin-top:6px">${r.answered ? '' : '⚠ Chưa trả lời được · '}${esc(modeLabel)}</div>` +
          ((r.products || []).length ? `<div class="row" style="gap:6px;margin-top:8px">${r.products.map(p => `<a class="tag tag--blue" href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.name)}</a>`).join('')}</div>` : '');
        hist.push({ role: 'user', content: q }, { role: 'assistant', content: r.reply });
        $('#docs', root).innerHTML = (r.docs || []).length ? r.docs.map(d => `<div class="doc"><b>${esc(d.title)}</b><span class="tag kn-type">${TYPE_LABEL[d.type] || d.type}</span> <span class="muted">điểm ${esc(d.score)}</span><div class="muted" style="margin-top:4px">${esc(d.content.slice(0, 220))}…</div></div>`).join('')
          : `<p class="muted small">Không tìm thấy tài liệu nào. ${r.terms ? 'Từ khoá: ' + esc((r.terms || []).join(', ')) : ''}</p><p><button class="btn btn--sm" data-faq="${esc(q)}">${icon('plus')}Thêm câu trả lời cho câu này</button></p>`;
      } catch (ex) { wait.innerHTML = `<span style="color:var(--rubber)">${esc(ex.message)}</span>`; }
    }
    form.onsubmit = (e) => { e.preventDefault(); const q = form.q.value.trim(); form.q.value = ''; send(q); };
    root.addEventListener('click', (e) => {
      const c = e.target.closest('[data-q]'); if (c) send(c.dataset.q);
      const f = e.target.closest('[data-faq]'); if (f) editFaq(null, { question: f.dataset.faq });
      if (e.target.closest('#reset')) { hist.length = 0; log.innerHTML = ''; $('#docs', root).innerHTML = '<p class="muted small">Chưa có câu hỏi.</p>'; }
    });
  }

  /* ── Kho tri thức ── */
  async function knowledge(root) {
    root.innerHTML = `<div class="toolbar">
        <label class="search">${icon('search')}<span class="sr-only">Tìm trong kho</span><input class="inp" id="kq" type="search" placeholder="Tìm như bot tìm, vd: viscaria giá"></label>
        <select class="inp" id="kt" style="width:auto"><option value="">Mọi nguồn</option>${Object.entries(TYPE_LABEL).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
        <span class="spacer"></span>
        <button class="btn" id="addUrl">${icon('upload')}Nhập từ trang web</button><button class="btn btn--primary" id="addFaq">${icon('plus')}Thêm hỏi đáp</button></div>
      <p class="muted small" style="margin:-4px 0 12px">Sản phẩm, combo, bài viết và trang chính sách được lấy tự động từ website, chỉ bật/tắt được. Mục “Hỏi đáp”, “Nguồn ngoài”, “Ghi chú” sửa được trực tiếp.</p>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Nội dung</th><th>Nguồn</th><th style="width:110px">Bot dùng</th></tr></thead><tbody id="ktb"><tr><td colspan="3"><div class="skel"></div></td></tr></tbody></table></div>`;
    let rows = [], timer;
    async function load() {
      const q = $('#kq', root).value.trim(), t = $('#kt', root).value;
      const qs = new URLSearchParams(); if (q) qs.set('q', q); if (t) qs.set('type', t);
      try { rows = await A.api('/api/admin/chatbot/knowledge?' + qs); } catch (ex) { toast(ex.message, true); rows = []; }
      $('#ktb', root).innerHTML = rows.length ? rows.map(r => `<tr data-id="${r.id}"${EDITABLE.includes(r.source_type) ? '' : ' style="cursor:default"'}>
        <td><div class="cell-title">${esc(r.title)}</div><div class="cell-sub">${esc(String(r.content).slice(0, 160))}</div></td>
        <td><span class="tag${r.source_type === 'faq' ? ' tag--blue' : r.source_type === 'url' ? ' tag--warn' : ''}">${TYPE_LABEL[r.source_type] || r.source_type}</span></td>
        <td><label class="switch" onclick="event.stopPropagation()"><input type="checkbox" data-toggle="${r.id}"${r.enabled ? ' checked' : ''}><span class="sr-only">Bật</span></label></td></tr>`).join('')
        : `<tr><td colspan="3"><div class="empty"><b>Không có mục nào</b>${q ? 'Bot cũng sẽ không tìm thấy gì cho từ khoá này. Hãy thêm một mục hỏi đáp.' : ''}</div></td></tr>`;
    }
    $('#kq', root).addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 300); });
    $('#kt', root).addEventListener('change', load);
    $('#addFaq', root).onclick = () => editFaq(null, {}, load);
    $('#addUrl', root).onclick = () => importUrl(load);
    $('#ktb', root).addEventListener('change', async (e) => {
      const t = e.target.closest('[data-toggle]'); if (!t) return;
      try { await A.api('/api/admin/chatbot/knowledge/' + t.dataset.toggle, { method: 'PUT', body: { enabled: t.checked } }); toast(t.checked ? 'Bot sẽ dùng mục này' : 'Đã tắt mục này'); } catch (ex) { toast(ex.message, true); t.checked = !t.checked; }
    });
    $('#ktb', root).addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-id]'); if (!tr) return;
      const r = rows.find(x => String(x.id) === tr.dataset.id);
      if (r && EDITABLE.includes(r.source_type)) editFaq(r, {}, load);
    });
    load();
  }

  function editFaq(item, { question = '', logId = null } = {}, after) {
    const isNew = !item;
    const body = A.drawer.open({
      title: isNew ? 'Thêm hỏi đáp' : 'Sửa mục tri thức',
      html: `<div class="sect">
        <label class="field"><span>Câu hỏi / tiêu đề *</span><input class="inp" name="title" value="${esc(item ? item.title : question)}" autofocus placeholder="vd: Shop có giao hàng ngoài Hà Nội không?"></label>
        <label class="field"><span>Câu trả lời *</span><textarea class="inp" name="content" rows="10" placeholder="Viết ngắn gọn, đúng sự thật. Bot sẽ dùng đúng nội dung này để trả lời.">${esc(item ? item.content : '')}</textarea></label>
        <label class="field"><span>Đường dẫn tham khảo <small class="muted">(tuỳ chọn)</small></span><input class="inp" name="url" value="${esc(item ? item.url || '' : '')}" placeholder="/chinh-sach-doi-tra.html"></label>
        ${item && item.source_type === 'url' ? '<p class="small muted">Nội dung nhập từ trang ngoài: đọc kỹ, xoá phần không đúng với cửa hàng trước khi bật.</p>' : ''}</div>`,
      foot: `${isNew ? '' : `<button type="button" class="btn btn--danger" id="delK">${icon('trash')}Xoá</button>`}<span class="spacer"></span><button type="button" class="btn" id="cK">Huỷ</button><button type="button" class="btn btn--primary" data-save id="sK">${isNew ? 'Thêm vào kho' : 'Lưu'}</button>`,
    });
    const f = (n) => body.querySelector(`[name="${n}"]`);
    $('#cK', A.drawer.foot).onclick = () => A.drawer.close();
    $('#sK', A.drawer.foot).onclick = async (e) => {
      const data = { title: f('title').value.trim(), content: f('content').value.trim(), url: f('url').value.trim() };
      if (!data.title || !data.content) { toast('Nhập đủ câu hỏi và câu trả lời', true); return; }
      A.busy(e.currentTarget, true);
      try {
        if (isNew) await A.api('/api/admin/chatbot/knowledge', { method: 'POST', body: { ...data, source_type: 'faq', log_id: logId } });
        else await A.api('/api/admin/chatbot/knowledge/' + item.id, { method: 'PUT', body: data });
        A.drawer.clean(); await A.drawer.close(true); toast(isNew ? 'Đã thêm vào kho tri thức' : 'Đã lưu'); if (after) after();
      } catch (ex) { toast(ex.message, true); A.busy(e.currentTarget, false); }
    };
    if (!isNew) $('#delK', A.drawer.foot).onclick = async () => {
      if (!(await A.confirm('Xoá mục này?', 'Bot sẽ không dùng nội dung này nữa.', 'Xoá', true))) return;
      try { await A.api('/api/admin/chatbot/knowledge/' + item.id, { method: 'DELETE' }); await A.drawer.close(true); toast('Đã xoá'); if (after) after(); } catch (ex) { toast(ex.message, true); }
    };
  }

  function importUrl(after) {
    const body = A.drawer.open({
      title: 'Nhập nguồn từ trang web',
      html: `<div class="sect"><p class="muted" style="margin-top:0">Dán link bài viết (vd. đánh giá cốt vợt, thông số từ trang hãng). Nội dung được tách thành các đoạn và nhập ở trạng thái <b>tắt</b>. Bạn đọc lại, sửa nếu cần rồi mới bật cho bot dùng.</p>
        <label class="field"><span>Địa chỉ trang</span><input class="inp" name="url" type="url" placeholder="https://…" autofocus></label>
        <p class="small muted">Chỉ nhập nguồn bạn được phép dùng. Không nhập giá của cửa hàng khác: bot sẽ hiểu nhầm là giá của chúng tôi.</p></div>`,
      foot: `<span class="spacer"></span><button type="button" class="btn" id="cU">Huỷ</button><button type="button" class="btn btn--primary" data-save id="sU">Nhập nội dung</button>`,
    });
    $('#cU', A.drawer.foot).onclick = () => A.drawer.close();
    $('#sU', A.drawer.foot).onclick = async (e) => {
      const url = body.querySelector('[name=url]').value.trim(); if (!url) return;
      A.busy(e.currentTarget, true, 'Đang tải trang…');
      try { const r = await A.api('/api/admin/chatbot/import-url', { method: 'POST', body: { url } }); A.drawer.clean(); await A.drawer.close(true); toast(`Đã nhập ${r.count} đoạn từ "${r.title}". Lọc theo “Nguồn ngoài” để duyệt và bật.`); if (after) after(); }
      catch (ex) { toast(ex.message, true); A.busy(e.currentTarget, false); }
    };
  }

  /* ── Câu hỏi của khách ── */
  async function questions(root) {
    root.innerHTML = `<div class="toolbar"><div class="chips" id="qf"><button class="chip is-on" data-f="open">Chưa trả lời được</button><button class="chip" data-f="">Tất cả</button></div><span class="spacer"></span><span class="muted small">Lưu tối đa 5.000 câu gần nhất. Không lưu thông tin cá nhân của khách.</span></div><div id="ql"><div class="skel"></div></div>`;
    let filter = 'open';
    async function load() {
      const rows = await A.api('/api/admin/chatbot/logs?filter=' + filter);
      if (filter === 'open') { A.data.chatOpen = rows.length; }
      $('#ql', root).innerHTML = rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Khách hỏi</th><th class="hide-sm">Bot trả lời</th><th class="nowrap">Lúc</th><th style="width:220px"></th></tr></thead><tbody>${rows.map(r => `
        <tr style="cursor:default" data-id="${r.id}"><td><div class="cell-title">${esc(r.question)}</div>${r.answered ? '' : `<span class="tag tag--${r.resolved ? 'ok' : 'warn'}">${r.resolved ? 'Đã xử lý' : 'Chưa trả lời được'}</span>`}</td>
        <td class="hide-sm small muted" style="max-width:380px">${esc(String(r.answer || '').slice(0, 180))}</td>
        <td class="nowrap small muted">${esc(String(r.created_at || '').slice(5, 16).replace('T', ' '))}</td>
        <td><div class="row" style="gap:6px;justify-content:flex-end">${r.answered ? '' : `<button class="btn btn--sm btn--primary" data-answer="${r.id}">Thêm câu trả lời</button>${r.resolved ? '' : `<button class="btn btn--sm btn--ghost" data-skip="${r.id}">Bỏ qua</button>`}`}</div></td></tr>`).join('')}</tbody></table></div>`
        : `<div class="empty"><b>${filter === 'open' ? 'Không còn câu hỏi nào bị bỏ ngỏ' : 'Chưa có câu hỏi nào'}</b>${filter === 'open' ? 'Bot đã trả lời được mọi câu khách hỏi gần đây.' : 'Khi khách chat trên website, câu hỏi sẽ hiện ở đây.'}</div>`;
      root._rows = rows;
    }
    $('#qf', root).onclick = (e) => { const c = e.target.closest('[data-f]'); if (!c) return; filter = c.dataset.f; $$('#qf .chip', root).forEach(x => x.classList.toggle('is-on', x === c)); load(); };
    $('#ql', root).addEventListener('click', async (e) => {
      const a = e.target.closest('[data-answer]'), s = e.target.closest('[data-skip]');
      if (a) { const r = root._rows.find(x => String(x.id) === a.dataset.answer); editFaq(null, { question: r.question, logId: r.id }, load); }
      if (s) { try { await A.api('/api/admin/chatbot/logs/' + s.dataset.skip, { method: 'PUT', body: { resolved: true } }); toast('Đã đánh dấu đã xử lý'); load(); } catch (ex) { toast(ex.message, true); } }
    });
    load();
  }

  /* ═════════ Chuẩn hoá ảnh ═════════ */
  const IMG_OPTS_KEY = 'bbvImgOpts';
  const defaultOpts = { size: 1200, padding: 8, logo: 'corner', opacity: 14, logoSize: 16, background: '#ffffff', trim: true };
  const loadOpts = () => { try { return { ...defaultOpts, ...JSON.parse(localStorage.getItem(IMG_OPTS_KEY) || '{}') }; } catch { return { ...defaultOpts }; } };
  A.views.images = {
    title: 'Chuẩn hoá ảnh sản phẩm',
    subtitle: 'Cắt viền thừa, đặt sản phẩm giữa khung vuông cùng kích thước, thêm logo chìm. Ảnh gốc được giữ nguyên, hoàn tác được.',
    async render(view) {
      let rows = await A.api('/api/admin/images/status');
      let opts = loadOpts(), cat = 'all', sel = null, running = false, previewUrl = '';
      view.innerHTML = `<div class="cards" style="grid-template-columns:minmax(0,1.5fr) minmax(320px,1fr);align-items:start">
        <section>
          <div class="toolbar"><div class="chips" id="icats"></div></div>
          <div class="toolbar"><label class="search">${icon('search')}<span class="sr-only">Tìm</span><input class="inp" id="iq" type="search" placeholder="Tìm sản phẩm…"></label>
            <select class="inp" id="ist" style="width:auto"><option value="todo">Chưa chuẩn hoá</option><option value="done">Đã chuẩn hoá</option><option value="">Tất cả</option></select><span class="spacer"></span>
            <button class="btn btn--primary" id="batch">Chuẩn hoá cả danh sách</button></div>
          <div id="iprog" hidden class="card" style="margin-bottom:12px"><div class="row" style="justify-content:space-between;margin-bottom:8px"><b id="iprogT"></b><button class="btn btn--sm btn--ghost" id="istop">Dừng</button></div><div class="progress"><i id="iprogBar"></i></div></div>
          <div class="tbl-wrap"><table class="tbl"><thead><tr><th style="width:62px"></th><th>Sản phẩm</th><th>Ảnh</th><th>Trạng thái</th></tr></thead><tbody id="itb"></tbody></table></div>
        </section>
        <aside class="card stack" style="position:sticky;top:84px">
          <div><h2>Thiết lập</h2><p class="sub" style="margin:0">Áp dụng cho mọi lần chuẩn hoá. Bấm một sản phẩm để xem trước.</p></div>
          <div class="grid2"><label class="field"><span>Kích thước (px)</span><select class="inp" name="size">${[800, 1000, 1200, 1500].map(s => `<option${s === opts.size ? ' selected' : ''}>${s}</option>`).join('')}</select></label>
            <label class="field"><span>Lề quanh sản phẩm: <b data-out="padding">${opts.padding}</b>%</span><input type="range" name="padding" min="0" max="25" value="${opts.padding}"></label></div>
          <div class="grid2"><label class="field"><span>Logo chìm</span><select class="inp" name="logo"><option value="corner"${opts.logo === 'corner' ? ' selected' : ''}>Góc phải dưới</option><option value="center"${opts.logo === 'center' ? ' selected' : ''}>Giữa ảnh</option><option value="none"${opts.logo === 'none' ? ' selected' : ''}>Không logo</option></select></label>
            <label class="field"><span>Nền</span><input type="color" name="background" value="${opts.background}" style="height:40px;width:100%"></label></div>
          <div class="grid2"><label class="field"><span>Độ đậm logo: <b data-out="opacity">${opts.opacity}</b>%</span><input type="range" name="opacity" min="4" max="60" value="${opts.opacity}"></label>
            <label class="field"><span>Cỡ logo: <b data-out="logoSize">${opts.logoSize}</b>%</span><input type="range" name="logoSize" min="8" max="45" value="${opts.logoSize}"></label></div>
          <label class="switch"><input type="checkbox" name="trim"${opts.trim ? ' checked' : ''}>Tự cắt viền trắng thừa để sản phẩm là chủ thể chính</label>
          <div id="ipv"><p class="muted small">Chọn một sản phẩm bên trái để xem trước trước/sau.</p></div>
        </aside></div>`;
      const aside = view.querySelector('aside');
      const readOpts = () => ({ size: +aside.querySelector('[name=size]').value, padding: +aside.querySelector('[name=padding]').value, logo: aside.querySelector('[name=logo]').value,
        opacity: +aside.querySelector('[name=opacity]').value, logoSize: +aside.querySelector('[name=logoSize]').value, background: aside.querySelector('[name=background]').value, trim: aside.querySelector('[name=trim]').checked });
      let pvTimer;
      aside.addEventListener('input', (e) => {
        const out = aside.querySelector(`[data-out="${e.target.name}"]`); if (out) out.textContent = e.target.value;
        opts = readOpts(); localStorage.setItem(IMG_OPTS_KEY, JSON.stringify(opts));
        clearTimeout(pvTimer); pvTimer = setTimeout(() => sel && preview(sel), 450);
      });
      aside.addEventListener('change', () => { opts = readOpts(); localStorage.setItem(IMG_OPTS_KEY, JSON.stringify(opts)); });

      function list() {
        const q = A.norm($('#iq', view).value.trim()), st = $('#ist', view).value;
        return rows.filter(r => r.images && (cat === 'all' || r.category_slug === cat) && (!q || A.norm(r.name).includes(q)) && (!st || (st === 'done' ? r.standardized : !r.standardized)));
      }
      function draw() {
        const withImg = rows.filter(r => r.images);
        $('#icats', view).innerHTML = [['all', 'Tất cả'], ...A.CATS].map(([k, l]) => {
          const set = withImg.filter(r => k === 'all' || r.category_slug === k); if (!set.length) return '';
          return `<button class="chip${k === cat ? ' is-on' : ''}" data-cat="${k}">${l}<b>${set.filter(r => r.standardized).length}/${set.length}</b></button>`;
        }).join('');
        const L = list();
        $('#batch', view).textContent = L.filter(r => !r.standardized).length ? `Chuẩn hoá ${L.filter(r => !r.standardized).length} sản phẩm` : 'Không còn ảnh cần chuẩn hoá';
        $('#batch', view).disabled = running || !L.some(r => !r.standardized);
        $('#itb', view).innerHTML = L.length ? L.map(r => `<tr data-id="${esc(r.id)}"${sel && sel.id === r.id ? ' class="is-sel" style="background:#F2F6FB"' : ''}>
          <td><img class="thumb" src="${esc(r.first)}" alt="" loading="lazy"></td><td><div class="cell-title">${esc(r.name)}</div><div class="cell-sub">${esc(A.catLabel(r.category_slug))}</div></td>
          <td class="small">${r.images}</td><td>${r.standardized ? '<span class="tag tag--ok">Đã chuẩn</span>' : '<span class="tag">Ảnh gốc</span>'}</td></tr>`).join('')
          : '<tr><td colspan="4"><div class="empty"><b>Không có sản phẩm khớp</b></div></td></tr>';
      }
      async function preview(r) {
        const pv = $('#ipv', view);
        pv.innerHTML = `<div class="img-compare"><figure><img src="${esc(r.first)}" alt=""><figcaption>Hiện tại</figcaption></figure><figure><img id="pvAfter" alt="" style="opacity:.35"><figcaption>Sau khi chuẩn hoá · ${opts.size}×${opts.size}</figcaption></figure></div>
          <div class="row" style="margin-top:10px">${r.standardized ? '' : `<button class="btn btn--primary btn--sm" data-apply="${esc(r.id)}">Áp dụng cho sản phẩm này</button>`}${r.can_revert ? `<button class="btn btn--sm btn--ghost" data-revert="${esc(r.id)}">Hoàn tác về ảnh gốc</button>` : ''}
          <a class="btn btn--sm btn--ghost" href="#/products" data-open="${esc(r.id)}">Mở sản phẩm</a></div>`;
        if (r.standardized) { const im = $('#pvAfter', pv); im.src = r.first; im.style.opacity = 1; return; }
        try {
          const blob = await A.api('/api/admin/images/preview', { method: 'POST', body: { src: r.first, options: opts } });
          if (previewUrl) URL.revokeObjectURL(previewUrl);
          previewUrl = URL.createObjectURL(blob);
          const im = $('#pvAfter', pv); if (im) { im.src = previewUrl; im.style.opacity = 1; }
        } catch (ex) { const im = $('#pvAfter', pv); if (im) im.closest('figure').innerHTML = `<div class="empty" style="padding:30px 10px"><b>Không xử lý được ảnh</b>${esc(ex.message)}</div>`; }
      }
      async function apply(id) {
        const r = await A.api('/api/admin/images/normalize/' + encodeURIComponent(id), { method: 'POST', body: { options: opts } });
        if (r.errors && r.errors.length) console.warn('[chuẩn hoá ảnh]', r.errors);
        return r;
      }
      async function refresh() { rows = await A.api('/api/admin/images/status'); if (sel) sel = rows.find(r => r.id === sel.id) || null; draw(); }

      view.addEventListener('click', async (e) => {
        const c = e.target.closest('[data-cat]'); if (c) { cat = c.dataset.cat; draw(); return; }
        const ap = e.target.closest('[data-apply]');
        if (ap) {
          A.busy(ap, true, 'Đang xử lý…');
          try { const r = await apply(ap.dataset.apply); toast(r.errors.length ? `Xong, ${r.errors.length} ảnh lỗi (giữ ảnh gốc)` : `Đã chuẩn hoá ${r.converted} ảnh`, !!r.errors.length); await A.reload('products'); await refresh(); if (sel) preview(sel); }
          catch (ex) { toast(ex.message, true); A.busy(ap, false); }
          return;
        }
        const rv = e.target.closest('[data-revert]');
        if (rv) {
          try { await A.api('/api/admin/images/revert/' + encodeURIComponent(rv.dataset.revert), { method: 'POST' }); toast('Đã khôi phục ảnh gốc'); await A.reload('products'); await refresh(); if (sel) preview(sel); } catch (ex) { toast(ex.message, true); }
          return;
        }
        const op = e.target.closest('[data-open]');
        if (op) { e.preventDefault(); const p = A.data.products.find(x => x.id === op.dataset.open); location.hash = '#/products'; setTimeout(() => p && document.querySelector(`#ptbody tr[data-id="${CSS.escape(p.id)}"]`)?.click(), 400); return; }
        const tr = e.target.closest('#itb tr[data-id]');
        if (tr) { sel = rows.find(r => r.id === tr.dataset.id); draw(); preview(sel); }
      });
      $('#iq', view).addEventListener('input', draw);
      $('#ist', view).addEventListener('change', draw);
      let stop = false;
      $('#istop', view).onclick = () => { stop = true; };
      $('#batch', view).onclick = async () => {
        const todo = list().filter(r => !r.standardized);
        if (!todo.length) return;
        if (!(await A.confirm(`Chuẩn hoá ${todo.length} sản phẩm?`, `Ảnh mới ${opts.size}×${opts.size}px, logo ${opts.logo === 'none' ? 'không có' : opts.logo === 'center' ? 'giữa ảnh' : 'góc phải'}. Ảnh gốc vẫn được giữ, có thể hoàn tác từng sản phẩm.`, 'Bắt đầu'))) return;
        running = true; stop = false; draw();
        const box = $('#iprog', view); box.hidden = false;
        let ok = 0, fail = 0;
        for (let i = 0; i < todo.length && !stop; i++) {
          $('#iprogT', view).textContent = `Đang xử lý ${i + 1}/${todo.length}: ${todo[i].name}`;
          $('#iprogBar', view).style.width = Math.round(i / todo.length * 100) + '%';
          try { const r = await apply(todo[i].id); if (r.errors.length) fail++; else ok++; } catch { fail++; }
        }
        $('#iprogBar', view).style.width = '100%';
        $('#iprogT', view).textContent = `${stop ? 'Đã dừng. ' : 'Hoàn tất. '}${ok} sản phẩm thành công${fail ? `, ${fail} có ảnh lỗi (giữ ảnh gốc)` : ''}.`;
        running = false; await A.reload('products'); await refresh();
      };
      draw();
    },
  };
})();
