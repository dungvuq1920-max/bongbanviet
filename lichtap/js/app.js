'use strict';
/* Screens & interactions */

const OLD_WEB_API = 'https://bongbanviet.com/api/lichtap';
const P = () => (window.Capacitor && Capacitor.Plugins) || {};

const UI = {
  current: 'today',
  detailId: null,
  detailSeg: 'sessions',
  weekOffset: 0,
  selDate: todayISO(),
  filter: 'all',
  query: '',
  openHist: {},
  choose,

  /* ── Navigation ── */
  tab(name) {
    this.current = name;
    $$('.bnav button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
    $$('.tab-page').forEach(p => p.classList.toggle('active', p.id === 'tab-' + name));
    $('#main').scrollTop = 0;
    this.render();
  },

  fab() {
    if (this.current === 'today') this.pickStudent('Ghi buổi học cho…', s => this.sessionForm(s.id, null, this.selDate));
    else if (this.current === 'students') this.studentForm();
    else if (this.current === 'week') this.pickStudent('Thêm lịch cho…', s => this.scheduleForm(s.id));
  },

  render() {
    this.renderTop();
    this.renderSync();
    const fab = $('#fab');
    const fabs = { today: ['plus', 'Ghi buổi'], students: ['plus', 'Học viên'], week: ['plus', 'Thêm lịch'] };
    const f = fabs[this.current];
    fab.classList.toggle('hidden', !f || (this.current !== 'students' && !Store.students.length));
    if (f) fab.innerHTML = ic(f[0]) + f[1];
    if (this.current === 'today') this.renderToday();
    if (this.current === 'students') this.renderStudents();
    if (this.current === 'week') this.renderWeek();
    if (this.current === 'settings') this.renderSettings();
    if (this.detailId) this.renderDetail();
  },

  renderTop() {
    const d = new Date();
    const titles = { today: 'Hôm nay', students: 'Học viên', week: 'Lịch tuần', settings: 'Cài đặt' };
    $('#top-title').textContent = titles[this.current];
    $('#top-sub').textContent = this.current === 'today'
      ? DAY_LABEL[dayKeyOf(todayISO())] + ', ' + d.getDate() + ' tháng ' + (d.getMonth() + 1)
      : this.current === 'students' ? Store.students.length + ' học viên' : this.current === 'week' ? 'Lịch cố định hằng tuần' : 'Lịch Tập Bóng Bàn';
  },

  renderSync() {
    const el = $('#sync-pill');
    const st = Sync.state;
    const map = {
      off: ['cloudOff', 'Chưa đồng bộ', ''],
      idle: ['cloud', 'Chờ đồng bộ', 'busy'],
      busy: ['refresh', 'Đang đồng bộ', 'busy'],
      ok: ['cloudOk', 'Đã đồng bộ', 'ok'],
      err: ['cloudOff', 'Lỗi đồng bộ', 'err'],
      offline: ['cloudOff', 'Ngoại tuyến', ''],
    };
    const [icon, label, cls] = map[st] || map.off;
    el.className = 'sync-pill ' + cls;
    el.innerHTML = ic(icon) + `<span>${label}</span>`;
    if (this.current === 'settings') this.renderSyncCard();
  },

  /* ══════════ TODAY ══════════ */
  renderToday() {
    const root = $('#tab-today');
    const today = todayISO();
    const ws = addDays(weekStart(today), this.weekOffset * 7);
    if (weekStart(this.selDate) !== ws) this.selDate = this.weekOffset === 0 ? today : ws;
    const sel = this.selDate;
    const tot = Store.totals();

    if (!Store.students.length) {
      root.innerHTML = `<div class="empty" style="padding-top:60px"><div class="big">🏓</div>
        <p style="font-size:17px;font-weight:700;color:var(--text);margin-bottom:6px">Chào mừng bạn!</p>
        <p>Thêm học viên đầu tiên để bắt đầu quản lý lịch tập, buổi học và học phí.</p>
        <div style="display:flex;flex-direction:column;gap:10px;margin-top:22px">
          <button class="btn primary block" onclick="UI.studentForm()">${ic('plus')} Thêm học viên</button>
          ${Sync.meta.signedIn ? '' : `<button class="g-btn" onclick="UI.signIn()">${GOOGLE_G} Khôi phục từ Google Drive</button>`}
          <button class="btn ghost block" onclick="UI.importOldWeb()">${ic('globe')} Nhập dữ liệu từ web cũ</button>
        </div></div>`;
      return;
    }

    const strip = DAYS.map((k, i) => {
      const iso = addDays(ws, i);
      const has = Store.slotsFor(k).length > 0;
      return `<button class="${iso === sel ? 'on' : ''} ${iso === today ? 'today' : ''}" onclick="UI.pickDay('${iso}')">
        ${k}<b>${parseISO(iso).getDate()}</b>${has ? '<span class="dot"></span>' : ''}</button>`;
    }).join('');

    const slots = Store.slotsFor(dayKeyOf(sel));
    const slotIds = new Set(slots.map(x => x.student.id));
    const slotHTML = slots.map(({ student: s, f }) => {
      const done = Store.sessionOn(s.id, sel);
      return `<div class="slot ${done ? 'done' : ''}" style="--c:${s.color}">
        <div class="time" onclick="UI.openDetail('${s.id}')"><b>${esc(f.startTime)}</b><span>${fmtDurMin(f.duration)}</span></div>
        <div class="info" onclick="UI.openDetail('${s.id}')">
          <div class="n">${esc(s.name)}</div>
          <div class="m">${done ? `${esc(done.type)} · ${esc(done.duration)} · <b style="color:var(--green)">${esc(done.fee)}</b>` : `đến ${tadd(f.startTime, +f.duration)}${this.balanceText(s)}`}</div>
        </div>
        <button class="check-btn ${done ? 'done' : ''}" onclick="UI.checkIn('${s.id}','${f.id}')">${ic('check')}${done ? 'Đã học' : 'Điểm danh'}</button>
      </div>`;
    }).join('');

    // sessions logged on this date for students not on the schedule
    const extra = [];
    for (const s of Store.students) if (!slotIds.has(s.id)) for (const se of s.sessions) if (se.date === sel) extra.push({ s, se });
    const extraHTML = extra.map(({ s, se }) => `<div class="slot done" style="--c:${s.color}">
        <div class="time" onclick="UI.openDetail('${s.id}')"><b>${esc(se.duration)}</b><span>ngoài lịch</span></div>
        <div class="info" onclick="UI.openDetail('${s.id}')"><div class="n">${esc(s.name)}</div><div class="m">${esc(se.type)} · <b style="color:var(--green)">${esc(se.fee)}</b></div></div>
        <button class="check-btn done" onclick="UI.sessionForm('${s.id}','${se.id}')">${ic('edit')}Sửa</button></div>`).join('');

    const isToday = sel === today;
    const label = isToday ? 'Lịch hôm nay' : DAY_LABEL[dayKeyOf(sel)] + ' ' + fmtDMY(sel);
    root.innerHTML = `
      <div class="section-title" style="margin-top:4px">
        <span>${this.weekOffset === 0 ? 'Tuần này' : this.weekOffset === -1 ? 'Tuần trước' : this.weekOffset === 1 ? 'Tuần sau' : fmtDM(ws) + ' – ' + fmtDM(addDays(ws, 6))}</span>
        <span style="display:flex;gap:2px">
          <button onclick="UI.shiftWeek(-1)">‹ Trước</button>
          ${this.weekOffset !== 0 ? '<button onclick="UI.shiftWeek(0)">Hôm nay</button>' : ''}
          <button onclick="UI.shiftWeek(1)">Sau ›</button>
        </span>
      </div>
      <div class="weekstrip">${strip}</div>
      <div class="stats-row">
        <div class="stat"><div class="k">Tháng này</div><div class="v">${tot.sessionsMonth} <small>buổi · ${fmtMoneyShort(tot.incomeMonth)}</small></div></div>
        <div class="stat" onclick="UI.filter='owed';UI.tab('students')"><div class="k">Học viên còn nợ</div><div class="v" style="color:${tot.owed ? 'var(--red)' : 'var(--green)'}">${fmtMoneyShort(tot.owed)}</div></div>
      </div>
      <div class="section-title"><span>${label}</span><span style="font-size:12px;text-transform:none;letter-spacing:0">${slots.length} lịch</span></div>
      ${slotHTML || `<div class="empty" style="padding:22px">Không có lịch cố định ngày này.<br><button class="btn soft sm" style="margin-top:12px" onclick="UI.fab()">${ic('plus')} Ghi buổi học</button></div>`}
      ${extraHTML ? `<div class="section-title"><span>Buổi ngoài lịch</span></div>${extraHTML}` : ''}
    `;
  },
  pickDay(iso) { this.selDate = iso; this.renderToday(); },
  shiftWeek(d) { this.weekOffset = d === 0 ? 0 : this.weekOffset + d; this.selDate = this.weekOffset === 0 ? todayISO() : addDays(weekStart(todayISO()), this.weekOffset * 7); this.renderToday(); },

  balanceText(s) {
    const st = Store.stats(s);
    if (st.owed) return ` · <span style="color:var(--red)">nợ ${fmtMoneyShort(st.owed)}</span>`;
    if (st.prepaid) return ` · <span style="color:var(--amber)">dư ${fmtMoneyShort(st.prepaid)}</span>`;
    return '';
  },

  /* One-tap attendance from the schedule */
  checkIn(sid, fid) {
    const s = Store.student(sid); if (!s) return;
    const date = this.selDate;
    const existing = Store.sessionOn(sid, date);
    if (existing) return this.sessionForm(sid, existing.id);
    const f = s.fixedSchedules.find(x => x.id === fid);
    const def = Store.lastSessionDefaults(s);
    const dur = f ? fmtDurMin(f.duration) : def.duration;
    const duration = DURS.includes(dur) ? dur : def.duration;
    const fee = duration === def.duration ? def.fee : Store.autoFee(def.type, duration);
    const snap = Store.snapshot();
    const before = Store.stats(s);
    const rec = Store.addSession(sid, { date, type: def.type, duration, fee });
    if (navigator.vibrate) navigator.vibrate(15);
    toast(`Đã ghi buổi ${fmtDM(date)} cho ${s.name} · ${fee}`, 'Hoàn tác', () => { Store.restore(snap); toast('Đã hoàn tác'); });
    this.afterSessionAdded(sid, before, rec);
  },

  /* If a prepaid amount has just been fully used, offer to close the cycle */
  afterSessionAdded(sid, before, rec) {
    const s = Store.student(sid); if (!s || !rec) return;
    const after = Store.stats(s);
    if (before.paid > 0 && before.total < before.paid && after.total >= after.paid && rec.date <= todayISO()) {
      setTimeout(async () => {
        const r = await choose('Đã học hết tiền trả trước',
          `${s.name} đã học đủ số buổi tương ứng ${fmtMoney(after.paid)} đã thanh toán.\nChốt sổ chu kỳ này (lưu vào Lịch sử) và xuất ảnh gửi học viên?`,
          [{ id: 'yes', label: 'Chốt sổ & xuất ảnh', cls: 'primary' }, { id: 'no', label: 'Để sau', cls: 'ghost' }]);
        if (r === 'yes') this.doCloseCycle(sid, true);
      }, 300);
    }
  },

  /* ══════════ STUDENTS ══════════ */
  renderStudents() {
    const root = $('#tab-students');
    if (!Store.students.length) {
      root.innerHTML = `<div class="empty" style="padding-top:60px"><div class="big">👥</div>Chưa có học viên nào.<br>Bấm <b>+ Học viên</b> để thêm.</div>`;
      return;
    }
    const f = this.filter;
    const chip = (id, label) => `<button class="chip sm ${f === id ? 'on' : ''}" onclick="UI.filter='${id}';UI.renderStudents()">${label}</button>`;
    const counts = { owed: 0, prepaid: 0 };
    Store.students.forEach(s => { const st = Store.stats(s); if (st.owed) counts.owed++; if (st.prepaid) counts.prepaid++; });
    root.innerHTML = `
      <div class="search">${ic('search')}<input id="st-q" type="text" placeholder="Tìm học viên…" value="${esc(this.query)}" oninput="UI.query=this.value;UI.renderStudentList()"></div>
      <div class="filter-chips">${chip('all', 'Tất cả')}${chip('owed', 'Còn nợ · ' + counts.owed)}${chip('prepaid', 'Trả trước · ' + counts.prepaid)}${chip('today', 'Học hôm nay')}</div>
      <div id="st-list"></div>`;
    this.renderStudentList();
  },
  renderStudentList() {
    const q = this.query.trim().toLowerCase();
    const norm = t => t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
    const todayKey = dayKeyOf(todayISO());
    const list = Store.students.filter(s => {
      if (q && !norm(s.name.toLowerCase()).includes(norm(q))) return false;
      const st = Store.stats(s);
      if (this.filter === 'owed') return st.owed > 0;
      if (this.filter === 'prepaid') return st.prepaid > 0;
      if (this.filter === 'today') return s.fixedSchedules.some(x => x.day === todayKey);
      return true;
    });
    $('#st-list').innerHTML = list.map(s => {
      const st = Store.stats(s);
      const sched = s.fixedSchedules.map(x => x.day + ' ' + x.startTime).join(' · ') || 'Chưa có lịch cố định';
      const badge = st.owed ? `<span class="badge red">Nợ ${fmtMoneyShort(st.owed)}</span>`
        : st.prepaid ? `<span class="badge amber">Dư ${fmtMoneyShort(st.prepaid)}</span>`
          : st.count ? '<span class="badge green">Đã đủ</span>' : '<span class="badge gray">Mới</span>';
      return `<div class="st-item" onclick="UI.openDetail('${s.id}')">
        <div class="avatar" style="background:${s.color}">${esc(initials(s.name))}</div>
        <div class="info"><div class="n">${esc(s.name)}</div><div class="m">${esc(sched)}</div></div>
        <div class="r">${badge}<span class="cnt">${st.count} buổi</span></div>
      </div>`;
    }).join('') || '<div class="empty">Không tìm thấy học viên phù hợp.</div>';
  },

  /* ══════════ WEEK ══════════ */
  renderWeek() {
    const root = $('#tab-week');
    if (!Store.students.length) { root.innerHTML = '<div class="empty" style="padding-top:60px"><div class="big">📅</div>Chưa có lịch. Thêm học viên trước nhé.</div>'; return; }
    const todayKey = dayKeyOf(todayISO());
    let totalSlots = 0;
    root.innerHTML = DAYS.map(k => {
      const slots = Store.slotsFor(k);
      totalSlots += slots.length;
      const rows = slots.map(({ student: s, f }) => {
        const clash = Store.conflicts(s.id, f, f.id).length > 0;
        return `<div class="wk-row ${clash ? 'conflict' : ''}" onclick="UI.scheduleForm('${s.id}','${f.id}')">
          <div class="t">${esc(f.startTime)}<small>đến ${tadd(f.startTime, +f.duration)}</small></div>
          <div class="n"><span class="cd" style="background:${s.color}"></span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.name)}</span></div>
          ${clash ? '<span class="badge red">Trùng</span>' : `<span class="badge gray">${fmtDurMin(f.duration)}</span>`}
        </div>`;
      }).join('');
      return `<div class="day-block"><div class="day-hd">${DAY_LABEL[k]}${k === todayKey ? '<span class="today-tag">Hôm nay</span>' : ''}<span class="cnt">${slots.length ? slots.length + ' buổi' : ''}</span></div>
        ${rows || '<div class="wk-empty">Trống</div>'}</div>`;
    }).join('') + `<p style="text-align:center;color:var(--muted);font-size:13px;margin-top:6px">Tổng ${totalSlots} buổi/tuần · chạm vào một lịch để sửa</p>`;
  },

  /* ══════════ SETTINGS ══════════ */
  renderSettings() {
    const root = $('#tab-settings');
    const r = Store.rates;
    root.innerHTML = `
      <div class="section-title" style="margin-top:4px"><span>Đồng bộ Google</span></div>
      <div class="set-group sync-card" id="sync-card"></div>

      <div class="section-title"><span>Học phí mặc định (nghìn đồng / 1 giờ)</span></div>
      <div class="set-group"><div class="rate-grid">
        ${TYPES.map(t => `<label>${t === 'nhóm' ? 'Nhóm' : 'Lớp ' + t}<input type="number" inputmode="numeric" value="${r[t]}" onchange="UI.setRate('${t}',this.value)"></label>`).join('')}
      </div><p style="font-size:12.5px;color:var(--muted);padding:0 16px 14px">Dùng để tự tính học phí khi ghi buổi mới. Ví dụ 250 = 250k/giờ, buổi 1.5h = 375k.</p></div>

      <div class="section-title"><span>Dữ liệu</span></div>
      <div class="set-group">
        <button class="set-row" onclick="UI.exportBackup()"><span class="ic">${ic('download')}</span><span class="tx"><b>Xuất file sao lưu</b><span>Lưu/gửi file .json chứa toàn bộ dữ liệu</span></span>${ic('chev')}</button>
        <button class="set-row" onclick="$('#imp-file').click()"><span class="ic">${ic('upload')}</span><span class="tx"><b>Nhập file sao lưu</b><span>Khôi phục từ file .json</span></span>${ic('chev')}</button>
        <button class="set-row" onclick="UI.importOldWeb()"><span class="ic">${ic('globe')}</span><span class="tx"><b>Nhập từ web cũ</b><span>Lấy dữ liệu từ bongbanviet.com/lichtap</span></span>${ic('chev')}</button>
        <button class="set-row" onclick="UI.restoreBackup()"><span class="ic">${ic('refresh')}</span><span class="tx"><b>Khôi phục bản trước</b><span>Quay lại dữ liệu trước lần thay thế gần nhất</span></span>${ic('chev')}</button>
      </div>
      <input type="file" id="imp-file" accept="application/json,.json" class="hidden" onchange="UI.importFile(this)">
      <p style="text-align:center;color:var(--faint);font-size:12px;margin:22px 0 4px">🏓 Lịch Tập Bóng Bàn · phiên bản 2.0</p>`;
    this.renderSyncCard();
  },

  renderSyncCard() {
    const el = $('#sync-card'); if (!el) return;
    const m = Sync.meta;
    if (!m.signedIn) {
      el.innerHTML = `<p>Đăng nhập Google để tự động lưu dữ liệu lên Google Drive của bạn sau mỗi thay đổi. Khi đổi điện thoại, chỉ cần đăng nhập lại là có đầy đủ dữ liệu.</p>
        <button class="g-btn" onclick="UI.signIn()">${GOOGLE_G} Đăng nhập với Google</button>
        ${Sync.error ? `<div class="warn-box" style="margin:12px 0 0">${esc(Sync.error)}</div>` : ''}
        ${!Sync.available ? '<p style="margin:12px 0 0;font-size:12.5px">(Chỉ hoạt động trong ứng dụng Android.)</p>' : ''}`;
      return;
    }
    const st = { busy: 'Đang đồng bộ…', idle: 'Có thay đổi chờ đồng bộ', ok: 'Đã đồng bộ ' + relTime(m.lastSync), err: 'Lỗi: ' + Sync.error, offline: 'Mất mạng — sẽ đồng bộ khi có mạng' }[Sync.state] || '';
    el.innerHTML = `<div class="who"><div class="avatar">${esc(initials(m.name || m.email))}</div>
        <div style="min-width:0"><b style="display:block">${esc(m.name || 'Tài khoản Google')}</b><span style="font-size:13px;color:var(--muted)">${esc(m.email)}</span></div></div>
      <p style="color:${Sync.state === 'err' ? 'var(--red)' : 'var(--muted)'}">${esc(st)}<br><span style="font-size:12px">Dữ liệu lưu trong thư mục ẩn của ứng dụng trên Google Drive.</span></p>
      <div style="display:flex;gap:10px">
        <button class="btn primary" style="flex:1" onclick="UI.syncNow()" ${Sync.state === 'busy' ? 'disabled' : ''}>${ic('refresh')} Đồng bộ ngay</button>
        <button class="btn ghost" onclick="UI.signOut()">${ic('logout')}</button>
      </div>
      ${Sync.state === 'err' && /đăng nhập/i.test(Sync.error) ? `<button class="g-btn" style="margin-top:10px" onclick="UI.signIn()">${GOOGLE_G} Đăng nhập lại</button>` : ''}`;
  },

  setRate(t, v) { const n = Math.max(0, parseFloat(v) || 0); Store.D.settings.rates[t] = n; Store.commit(); toast('Đã lưu học phí ' + t + ': ' + n + 'k/giờ'); },

  async signIn() {
    try { await Sync.signIn(); toast('Đã kết nối Google Drive'); }
    catch (e) {
      const msg = (e && e.message) || String(e);
      if (!/hủy|cancel/i.test(msg)) choose('Không đăng nhập được', msg + '\n\nKiểm tra kết nối mạng, và chắc chắn ứng dụng đã được cấu hình Google Cloud (xem HUONG-DAN-GOOGLE-SYNC.md).', [{ id: 'ok', label: 'Đóng', cls: 'primary' }]);
    }
    this.render();
  },
  async signOut() {
    if (!await confirmDlg('Đăng xuất Google?', 'Dữ liệu vẫn còn trên máy này và trên Google Drive. Thay đổi mới sẽ không được đồng bộ cho đến khi đăng nhập lại.', 'Đăng xuất')) return;
    await Sync.signOut(); toast('Đã đăng xuất');
  },
  async syncNow() { await Sync.syncNow(); if (Sync.state === 'ok') toast('Đồng bộ xong'); },

  /* ── Backup / import ── */
  async shareFile(name, base64, mime, title) {
    const { Filesystem, Share } = P();
    if (Filesystem && Share && Sync.native) {
      const w = await Filesystem.writeFile({ path: name, data: base64, directory: 'CACHE' });
      await Share.share({ title, files: [w.uri], dialogTitle: title });
    } else {
      const a = document.createElement('a'); a.href = `data:${mime};base64,${base64}`; a.download = name; a.click();
    }
  },
  async exportBackup() {
    const json = JSON.stringify(Store.D, null, 1);
    const b64 = btoa(unescape(encodeURIComponent(json)));
    try { await this.shareFile(`lichtap-saoluu-${todayISO()}.json`, b64, 'application/json', 'Sao lưu Lịch Tập'); }
    catch (e) { if (!/cancel/i.test(e.message || '')) toast('Không xuất được: ' + e.message); }
  },
  async importData(d, sourceLabel) {
    d = Store.normalize(d);
    if (!await confirmDlg('Thay thế dữ liệu?', `${sourceLabel}: ${d.students.length} học viên.\nDữ liệu hiện tại (${Store.students.length} học viên) sẽ được thay thế (vẫn có thể "Khôi phục bản trước").`, 'Nhập dữ liệu')) return;
    d.updatedAt = Date.now();
    Store.replace(d, 'import');
    Sync.markDirty();
    toast('Đã nhập ' + d.students.length + ' học viên');
  },
  importFile(input) {
    const f = input.files && input.files[0]; input.value = '';
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try { const d = JSON.parse(rd.result); if (!Array.isArray(d.students)) throw new Error('File không đúng định dạng'); this.importData(d, 'File ' + f.name); }
      catch (e) { toast('Không đọc được file: ' + e.message); }
    };
    rd.readAsText(f);
  },
  async importOldWeb() {
    toast('Đang tải dữ liệu từ web cũ…');
    try {
      let d;
      const http = P().CapacitorHttp;
      if (http && Sync.native) {
        const r = await http.get({ url: OLD_WEB_API, headers: { Accept: 'application/json' } });
        if (r.status !== 200) throw new Error('HTTP ' + r.status);
        d = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
      } else {
        const r = await fetch(OLD_WEB_API); if (!r.ok) throw new Error('HTTP ' + r.status); d = await r.json();
      }
      if (!d || !Array.isArray(d.students)) throw new Error('Dữ liệu không hợp lệ');
      $('#toast').classList.remove('show');
      await this.importData(d, 'Web cũ bongbanviet.com');
    } catch (e) { toast('Không tải được: ' + (e.message || e)); }
  },
  async restoreBackup() {
    const b = Store.backup();
    if (!b) return toast('Chưa có bản dự phòng nào');
    await this.importData(b, 'Bản dự phòng');
  },

  /* ══════════ STUDENT DETAIL ══════════ */
  openDetail(id) {
    this.detailId = id; this.detailSeg = 'sessions'; this.openHist = {};
    const pg = $('#detail');
    this.renderDetail();
    $('.page-body', pg) && ($('.page-body', pg).scrollTop = 0);
    requestAnimationFrame(() => pg.classList.add('open'));
    Layers.push(this._closeDetail = () => this.closeDetail());
  },
  closeDetail() {
    Layers.pop(this._closeDetail);
    $('#detail').classList.remove('open');
    this.detailId = null;
    this.render();
  },
  seg(name) { this.detailSeg = name; this.renderDetail(); },

  renderDetail() {
    const s = Store.student(this.detailId);
    const pg = $('#detail');
    if (!s) { if (this.detailId) this.closeDetail(); return; }
    const st = Store.stats(s);
    const body = $('.page-body', pg); const scroll = body ? body.scrollTop : 0;
    const today = todayISO();
    const big = st.owed ? ['Còn nợ', fmtMoney(st.owed)] : st.prepaid ? ['Trả trước còn dư', fmtMoney(st.prepaid)] : [st.count ? 'Đã thanh toán đủ' : 'Chưa có buổi học', st.count ? '✓ ' + fmtMoney(st.paid) : '0đ'];
    const seg = this.detailSeg;
    const segBtn = (id, label) => `<button class="${seg === id ? 'on' : ''}" onclick="UI.seg('${id}')">${label}</button>`;

    let content = '';
    if (seg === 'sessions') {
      const list = [...s.sessions].sort((a, b) => b.date.localeCompare(a.date));
      content = list.length ? `<div class="list">${list.map(se => `<button class="li" onclick="UI.sessionForm('${s.id}','${se.id}')">
          <div class="date"><b>${fmtDM(se.date)}</b><span>${dayKeyOf(se.date)}</span></div>
          <div class="mid"><b>${esc(se.type)}</b> <span>· ${esc(se.duration)}</span>${se.date > today ? ' <span class="future">· sắp tới</span>' : ''}${se.note ? `<br><span>${esc(se.note)}</span>` : ''}</div>
          <div class="amt">${fmtMoneyShort(parseFee(se.fee))}</div></button>`).join('')}</div>`
        : `<div class="empty">Chưa có buổi học trong chu kỳ này.<br><button class="btn soft sm" style="margin-top:12px" onclick="UI.sessionForm('${s.id}')">${ic('plus')} Ghi buổi học</button></div>`;
    } else if (seg === 'payments') {
      const list = [...s.payments].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      content = list.length ? `<div class="list">${list.map(p => `<button class="li" onclick="UI.paymentForm('${s.id}','${p.id}')">
          <div class="date"><b>${fmtDM(p.date) || '—'}</b><span>${p.date ? dayKeyOf(p.date) : ''}</span></div>
          <div class="mid"><b>Thanh toán</b></div>
          <div class="amt green">+${fmtMoneyShort(parseFee(p.amount))}</div></button>`).join('')}</div>`
        : `<div class="empty">Chưa có thanh toán.<br><button class="btn soft sm" style="margin-top:12px" onclick="UI.paymentForm('${s.id}')">${ic('plus')} Thu tiền</button></div>`;
    } else if (seg === 'schedule') {
      content = (s.fixedSchedules.length ? `<div class="list">${s.fixedSchedules.map(f => {
        const clash = Store.conflicts(s.id, f, f.id);
        return `<button class="li" onclick="UI.scheduleForm('${s.id}','${f.id}')">
          <div class="date"><b>${f.day}</b><span>${fmtDurMin(f.duration)}</span></div>
          <div class="mid"><b>${DAY_LABEL[f.day]}</b><br><span>${esc(f.startTime)} – ${tadd(f.startTime, +f.duration)}</span>${clash.length ? `<br><span style="color:var(--red)">Trùng với ${esc(clash.map(c => c.student.name).join(', '))}</span>` : ''}</div>
          ${ic('edit')}</button>`;
      }).join('')}</div>` : '<div class="empty">Chưa có lịch tập cố định.</div>') +
        `<button class="btn soft block" style="margin-top:12px" onclick="UI.scheduleForm('${s.id}')">${ic('plus')} Thêm lịch tập</button>`;
    } else if (seg === 'history') {
      const h = s.resetHistory.map((b, i) => ({ b, i })).reverse();
      content = h.length ? h.map(({ b, i }) => {
        const total = b.total ?? (b.sessions || []).reduce((a, se) => a + parseFee(se.fee), 0);
        const paid = b.paid ?? (b.payments || []).reduce((a, p) => a + parseFee(p.amount), 0);
        const open = this.openHist[i];
        return `<div class="hist-card">
          <button class="hh" onclick="UI.openHist[${i}]=!UI.openHist[${i}];UI.renderDetail()">
            <span class="tx"><b>${(b.sessions || []).length} buổi · ${fmtMoney(total)}</b><span>Chốt ngày ${fmtDMY(b.at)}${paid ? ' · đã trả ' + fmtMoneyShort(paid) : ''}</span></span>
            ${ic(open ? 'up' : 'down')}</button>
          ${open ? `<div class="hb">${[...(b.sessions || [])].sort((x, y) => x.date.localeCompare(y.date)).map(se => `<span class="mini-chip">${fmtDM(se.date)} <i>${esc(se.type)} ${esc(se.duration)}</i> ${esc(se.fee)}</span>`).join('')}
            <div style="display:flex;gap:8px;width:100%;margin-top:6px">
              <button class="btn soft sm" style="flex:1" onclick="UI.exportHistory('${s.id}',${i})">${ic('image')} Xuất ảnh</button>
              <button class="btn danger sm" onclick="UI.deleteHistory('${s.id}',${i})">${ic('trash')}</button>
            </div></div>` : ''}
        </div>`;
      }).join('') : '<div class="empty">Chưa có chu kỳ nào được chốt sổ.<br><span style="font-size:13px">Khi học viên thanh toán đủ, dùng <b>Chốt sổ</b> để lưu lại và bắt đầu chu kỳ mới.</span></div>';
    }

    pg.innerHTML = `
      <div class="page-hd">
        <button class="icon-btn" onclick="UI.closeDetail()">${ic('back')}</button>
        <div class="ttl" onclick="UI.studentForm('${s.id}')"><div class="avatar sm" style="background:${s.color}">${esc(initials(s.name))}</div><div class="n">${esc(s.name)}</div></div>
        <button class="icon-btn" onclick="UI.studentMenu('${s.id}')">${ic('more')}</button>
      </div>
      <div class="page-body">
        <div class="sum-card" style="--c1:${s.color};--c2:${shade(s.color, -60)}">
          <div class="lbl">${big[0]}</div><div class="big">${big[1]}</div>
          <div class="grid3">
            <div><b>${st.count}</b><span>buổi đã học</span></div>
            <div><b>${fmtMoneyShort(st.total)}</b><span>học phí</span></div>
            <div><b>${fmtMoneyShort(st.paid)}</b><span>đã trả</span></div>
          </div>
        </div>
        <div class="quick-acts">
          <button onclick="UI.sessionForm('${s.id}')"><span class="qi" style="background:var(--primary-soft);color:var(--primary)">${ic('plus')}</span>Ghi buổi</button>
          <button onclick="UI.paymentForm('${s.id}')"><span class="qi" style="background:var(--green-soft);color:var(--green)">${ic('wallet')}</span>Thu tiền</button>
          <button onclick="UI.exportCurrent('${s.id}')"><span class="qi" style="background:#ede9fe;color:#7c3aed">${ic('image')}</span>Xuất ảnh</button>
          <button onclick="UI.closeCycle('${s.id}')"><span class="qi" style="background:var(--accent-soft);color:var(--accent)">${ic('archive')}</span>Chốt sổ</button>
        </div>
        <div class="seg">${segBtn('sessions', 'Buổi học')}${segBtn('payments', 'Thanh toán')}${segBtn('schedule', 'Lịch')}${segBtn('history', 'Lịch sử')}</div>
        ${content}
        <div class="section-title"><span>Ghi chú</span></div>
        <textarea class="note-box" placeholder="Ghi chú về học viên…" onchange="Store.updateStudent('${s.id}',{note:this.value})">${esc(s.note)}</textarea>
      </div>`;
    const nb = $('.page-body', pg); if (nb) nb.scrollTop = scroll;
  },

  studentMenu(sid) {
    const s = Store.student(sid); if (!s) return;
    const i = Store.students.indexOf(s);
    const sh = openSheet({
      title: s.name,
      body: `<div class="set-group" style="box-shadow:none;background:var(--s2)">
        <button class="set-row" data-a="edit"><span class="ic">${ic('edit')}</span><span class="tx"><b>Sửa tên & màu</b></span></button>
        ${i > 0 ? `<button class="set-row" data-a="up"><span class="ic">${ic('up')}</span><span class="tx"><b>Đưa lên trên</b></span></button>` : ''}
        ${i < Store.students.length - 1 ? `<button class="set-row" data-a="down"><span class="ic">${ic('down')}</span><span class="tx"><b>Đưa xuống dưới</b></span></button>` : ''}
        <button class="set-row" data-a="del"><span class="ic" style="color:var(--red)">${ic('trash')}</span><span class="tx"><b style="color:var(--red)">Xóa học viên</b></span></button>
      </div>`,
      onMount: el => el.addEventListener('click', async e => {
        const a = e.target.closest('[data-a]'); if (!a) return;
        sh.close();
        if (a.dataset.a === 'edit') this.studentForm(sid);
        if (a.dataset.a === 'up') { Store.moveStudent(sid, -1); toast('Đã đưa lên'); }
        if (a.dataset.a === 'down') { Store.moveStudent(sid, 1); toast('Đã đưa xuống'); }
        if (a.dataset.a === 'del') {
          if (!await confirmDlg('Xóa học viên?', `Xóa "${s.name}" cùng toàn bộ buổi học, thanh toán và lịch sử?`, 'Xóa', true)) return;
          const snap = Store.snapshot();
          this.closeDetail();
          Store.deleteStudent(sid);
          toast('Đã xóa ' + s.name, 'Hoàn tác', () => Store.restore(snap));
        }
      }),
    });
  },

  /* ══════════ FORMS ══════════ */
  pickStudent(title, cb) {
    const todayKey = dayKeyOf(this.selDate || todayISO());
    const list = [...Store.students].sort((a, b) => (b.fixedSchedules.some(x => x.day === todayKey) ? 1 : 0) - (a.fixedSchedules.some(x => x.day === todayKey) ? 1 : 0));
    const sh = openSheet({
      title,
      body: `<div class="search" style="box-shadow:none;background:var(--s2)">${ic('search')}<input type="text" id="pk-q" placeholder="Tìm…"></div>
        <div id="pk-list">${list.map(s => `<div class="st-item" style="box-shadow:none;background:var(--s2)" data-id="${s.id}" data-n="${esc(s.name.toLowerCase())}">
          <div class="avatar sm" style="background:${s.color}">${esc(initials(s.name))}</div><div class="info"><div class="n">${esc(s.name)}</div></div>${ic('chev')}</div>`).join('')}</div>`,
      onMount: el => {
        $('#pk-list', el).onclick = e => { const it = e.target.closest('[data-id]'); if (!it) return; sh.close(); setTimeout(() => cb(Store.student(it.dataset.id)), 120); };
        $('#pk-q', el).oninput = e => { const q = e.target.value.toLowerCase(); $$('[data-id]', el).forEach(it => it.style.display = it.dataset.n.includes(q) ? '' : 'none'); };
      },
    });
  },

  studentForm(sid) {
    const s = sid ? Store.student(sid) : null;
    let color = s ? s.color : COLORS[Store.students.length % COLORS.length];
    const sh = openSheet({
      title: s ? 'Sửa học viên' : 'Thêm học viên',
      body: `<div class="field"><label>Tên học viên</label><input type="text" id="f-name" value="${esc(s ? s.name : '')}" placeholder="VD: Anh Minh" autocomplete="off"></div>
        <div class="field"><label>Màu nhận diện</label><div class="color-row">${COLORS.map(c => `<button type="button" data-c="${c}" class="${c === color ? 'on' : ''}" style="background:${c}"></button>`).join('')}</div></div>
        ${s ? '' : `<p style="font-size:13px;color:var(--muted)">Sau khi thêm, bạn có thể đặt lịch tập cố định trong tuần.</p>`}`,
      footer: `<button class="btn primary" id="f-save">${s ? 'Lưu' : 'Thêm học viên'}</button>`,
      onMount: el => {
        const inp = $('#f-name', el);
        setTimeout(() => inp.focus(), 280);
        $('.color-row', el).onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; color = b.dataset.c; $$('[data-c]', el).forEach(x => x.classList.toggle('on', x === b)); };
        const save = () => {
          const name = inp.value.trim(); if (!name) { inp.focus(); return; }
          sh.close();
          if (s) { Store.updateStudent(sid, { name, color }); toast('Đã lưu'); }
          else {
            const ns = Store.addStudent(name, color);
            toast('Đã thêm ' + name);
            setTimeout(() => { this.openDetail(ns.id); this.seg('schedule'); setTimeout(() => this.scheduleForm(ns.id), 350); }, 200);
          }
        };
        $('#f-save', el).onclick = save;
        inp.onkeydown = e => { if (e.key === 'Enter') save(); };
      },
    });
  },

  moneyField(id, value, quick) {
    return `<div class="field"><label>Số tiền</label>
      <div class="money-wrap"><input type="text" inputmode="decimal" id="${id}" value="${esc(value)}" placeholder="250k, 1.5tr…" autocomplete="off"><span class="hint" id="${id}-h"></span></div>
      ${quick && quick.length ? `<div class="chips" style="margin-top:10px" data-quick="${id}">${quick.map(q => `<button type="button" class="chip sm" data-q="${esc(q.v)}">${esc(q.l)}</button>`).join('')}</div>` : ''}</div>`;
  },
  bindMoney(el, id, onInput) {
    const inp = $('#' + id, el), h = $('#' + id + '-h', el);
    const upd = () => { const n = parseFee(inp.value); h.textContent = n ? '= ' + fmtMoney(n) : ''; };
    inp.addEventListener('input', () => { upd(); onInput && onInput(); });
    const q = $(`[data-quick="${id}"]`, el);
    if (q) q.onclick = e => { const b = e.target.closest('[data-q]'); if (!b) return; inp.value = b.dataset.q; upd(); onInput && onInput(); };
    upd();
    return { get: () => inp.value.trim(), set: v => { inp.value = v; upd(); } };
  },
  dateField(id, value) {
    const t = todayISO(), y = addDays(t, -1);
    return `<div class="field"><label>Ngày</label>
      <div style="display:flex;gap:8px"><input type="date" id="${id}" value="${value}" style="flex:1">
      <button type="button" class="chip" data-d="${t}">Hôm nay</button><button type="button" class="chip" data-d="${y}">Hôm qua</button></div></div>`;
  },
  bindDate(el, id) {
    const inp = $('#' + id, el);
    const sync = () => $$('[data-d]', el).forEach(b => b.classList.toggle('on', b.dataset.d === inp.value));
    $$('[data-d]', el).forEach(b => b.onclick = () => { inp.value = b.dataset.d; sync(); });
    inp.onchange = sync; sync();
    return () => inp.value;
  },

  sessionForm(sid, seid, date) {
    const s = Store.student(sid); if (!s) return;
    const se = seid ? s.sessions.find(x => x.id === seid) : null;
    const def = se || Store.lastSessionDefaults(s);
    let feeTouched = !!se;
    const sh = openSheet({
      title: se ? 'Sửa buổi học' : 'Ghi buổi học · ' + s.name,
      body: this.dateField('f-date', se ? se.date : (date || todayISO())) +
        `<div class="field"><label>Hình thức</label>${chipsHTML('type', TYPES, def.type)}</div>
         <div class="field"><label>Thời lượng</label>${chipsHTML('dur', DURS, def.duration)}</div>` +
        this.moneyField('f-fee', def.fee) +
        `<div class="field"><label>Ghi chú (không bắt buộc)</label><input type="text" id="f-note" value="${esc(se ? se.note : '')}" placeholder="VD: tập giao bóng"></div>`,
      footer: (se ? `<button class="btn danger" id="f-del" style="flex:0 0 auto">${ic('trash')}</button>` : '') + `<button class="btn primary" id="f-save">${se ? 'Lưu thay đổi' : 'Ghi buổi học'}</button>`,
      onMount: el => {
        const getDate = this.bindDate(el, 'f-date');
        const fee = this.bindMoney(el, 'f-fee', () => { feeTouched = true; });
        const recalc = () => { if (!feeTouched) fee.set(Store.autoFee(getType(), getDur())); };
        const getType = bindChips(el, 'type', () => { feeTouched = false; recalc(); });
        const getDur = bindChips(el, 'dur', () => { feeTouched = false; recalc(); });
        $('#f-save', el).onclick = () => {
          const rec = { date: getDate(), type: getType(), duration: getDur(), fee: fee.get(), note: $('#f-note', el).value.trim() };
          if (!rec.date) return toast('Chọn ngày');
          if (!parseFee(rec.fee)) rec.fee = Store.autoFee(rec.type, rec.duration);
          sh.close();
          if (se) { Store.updateSession(sid, seid, rec); toast('Đã lưu buổi học'); }
          else {
            const before = Store.stats(s); const snap = Store.snapshot();
            const added = Store.addSession(sid, rec);
            toast(`Đã ghi buổi ${fmtDM(rec.date)} · ${rec.fee}`, 'Hoàn tác', () => Store.restore(snap));
            this.afterSessionAdded(sid, before, added);
          }
        };
        if (se) $('#f-del', el).onclick = () => { const snap = Store.snapshot(); sh.close(); Store.deleteSession(sid, seid); toast('Đã xóa buổi học', 'Hoàn tác', () => Store.restore(snap)); };
      },
    });
  },

  paymentForm(sid, pid) {
    const s = Store.student(sid); if (!s) return;
    const p = pid ? s.payments.find(x => x.id === pid) : null;
    const st = Store.stats(s);
    const quick = [];
    if (!p && st.owed) quick.push({ v: shortMoney(st.owed), l: 'Đúng số nợ ' + fmtMoneyShort(st.owed) });
    ['500k', '1tr', '1.5tr', '2tr', '3tr'].forEach(v => quick.push({ v, l: v }));
    const sh = openSheet({
      title: p ? 'Sửa thanh toán' : 'Thu tiền · ' + s.name,
      body: (!p ? `<div class="stats-row" style="margin-bottom:14px"><div class="stat" style="box-shadow:none;background:var(--s2)"><div class="k">Học phí chu kỳ</div><div class="v" style="font-size:18px">${fmtMoney(st.total)}</div></div>
        <div class="stat" style="box-shadow:none;background:var(--s2)"><div class="k">${st.prepaid ? 'Đang dư' : 'Còn nợ'}</div><div class="v" style="font-size:18px;color:${st.owed ? 'var(--red)' : 'var(--green)'}">${fmtMoney(st.owed || st.prepaid)}</div></div></div>` : '') +
        this.moneyField('f-amt', p ? p.amount : (st.owed ? shortMoney(st.owed) : ''), quick) +
        this.dateField('f-date', p ? (p.date || todayISO()) : todayISO()),
      footer: (p ? `<button class="btn danger" id="f-del" style="flex:0 0 auto">${ic('trash')}</button>` : '') + `<button class="btn green" id="f-save">${p ? 'Lưu thay đổi' : 'Ghi thanh toán'}</button>`,
      onMount: el => {
        const amt = this.bindMoney(el, 'f-amt');
        const getDate = this.bindDate(el, 'f-date');
        $('#f-save', el).onclick = async () => {
          const amount = amt.get();
          if (!parseFee(amount)) return toast('Nhập số tiền');
          const date = getDate() || todayISO();
          sh.close();
          if (p) { Store.updatePayment(sid, pid, { amount, date }); toast('Đã lưu'); return; }
          const after = st.paid + parseFee(amount);
          if (st.total > 0 && after === st.total) {
            const r = await choose('Đã thanh toán đủ', `${s.name} đã trả đủ ${fmtMoney(st.total)} cho ${st.count} buổi.\nChốt sổ chu kỳ này (lưu vào Lịch sử, bắt đầu chu kỳ mới)?`,
              [{ id: 'close', label: 'Chốt sổ & xuất ảnh', cls: 'primary' }, { id: 'closeonly', label: 'Chỉ chốt sổ', cls: 'soft' }, { id: 'pay', label: 'Chỉ ghi thanh toán', cls: 'ghost' }]);
            if (r === 'close' || r === 'closeonly') {
              Store.addPayment(sid, { date, amount });
              if (r === 'close') await this.exportCurrent(sid);
              Store.archiveAndReset(sid, null);
              toast('Đã chốt sổ, bắt đầu chu kỳ mới');
              return;
            }
            if (r === null) return;
          }
          const snap = Store.snapshot();
          Store.addPayment(sid, { date, amount });
          toast('Đã ghi thanh toán ' + fmtMoneyShort(parseFee(amount)), 'Hoàn tác', () => Store.restore(snap));
        };
        if (p) $('#f-del', el).onclick = () => { const snap = Store.snapshot(); sh.close(); Store.deletePayment(sid, pid); toast('Đã xóa thanh toán', 'Hoàn tác', () => Store.restore(snap)); };
      },
    });
  },

  scheduleForm(sid, fid) {
    const s = Store.student(sid); if (!s) return;
    const f = fid ? s.fixedSchedules.find(x => x.id === fid) : null;
    const durMins = [30, 45, 60, 90, 120];
    const durLabels = {}; durMins.forEach(m => durLabels[m] = fmtDurMin(m));
    const days = new Set(f ? [f.day] : []);
    const sh = openSheet({
      title: (f ? 'Sửa lịch · ' : 'Thêm lịch · ') + s.name,
      body: `<div class="field"><label>${f ? 'Thứ' : 'Thứ (chọn được nhiều ngày)'}</label><div class="chips" id="f-days">${DAYS.map(d => `<button type="button" class="chip ${days.has(d) ? 'on' : ''}" data-d="${d}">${d}</button>`).join('')}</div></div>
        <div class="field"><label>Giờ bắt đầu</label><input type="time" id="f-time" value="${f ? f.startTime : '17:30'}"></div>
        <div class="field"><label>Thời lượng</label>${chipsHTML('fdur', durMins.map(String), String(f ? f.duration : 60), durLabels)}</div>
        <div id="f-warn"></div>`,
      footer: (f ? `<button class="btn danger" id="f-del" style="flex:0 0 auto">${ic('trash')}</button>` : '') + `<button class="btn primary" id="f-save">${f ? 'Lưu' : 'Thêm lịch'}</button>`,
      onMount: el => {
        const time = $('#f-time', el);
        const check = () => {
          const out = [];
          days.forEach(d => Store.conflicts(sid, { day: d, startTime: time.value, duration: +getDur() }, f && f.id).forEach(c => out.push(`${c.student.name} (${c.f.day} ${c.f.startTime})`)));
          $('#f-warn', el).innerHTML = out.length ? `<div class="warn-box">⚠ Trùng lịch với: ${esc(out.join(', '))}</div>` : '';
          return out;
        };
        $('#f-days', el).onclick = e => {
          const b = e.target.closest('[data-d]'); if (!b) return;
          if (f) { days.clear(); $$('[data-d]', el).forEach(x => x.classList.remove('on')); }
          days.has(b.dataset.d) ? days.delete(b.dataset.d) : days.add(b.dataset.d);
          b.classList.toggle('on', days.has(b.dataset.d));
          check();
        };
        const getDur = bindChips(el, 'fdur', check);
        time.oninput = check;
        check();
        $('#f-save', el).onclick = async () => {
          if (!days.size) return toast('Chọn ít nhất một thứ');
          if (!time.value) return toast('Nhập giờ bắt đầu');
          const clashes = check();
          if (clashes.length && !await confirmDlg('Trùng lịch', 'Lịch này trùng với: ' + clashes.join(', ') + '.\nVẫn lưu?', 'Vẫn lưu')) return;
          sh.close();
          if (f) { Store.updateSchedule(sid, fid, { day: [...days][0], startTime: time.value, duration: +getDur() }); toast('Đã lưu lịch'); }
          else { [...days].sort((a, b) => DAYS.indexOf(a) - DAYS.indexOf(b)).forEach(d => Store.addSchedule(sid, { day: d, startTime: time.value, duration: +getDur() })); toast('Đã thêm ' + days.size + ' lịch'); }
        };
        if (f) $('#f-del', el).onclick = () => { const snap = Store.snapshot(); sh.close(); Store.deleteSchedule(sid, fid); toast('Đã xóa lịch', 'Hoàn tác', () => Store.restore(snap)); };
      },
    });
  },

  /* ══════════ CLOSE CYCLE ("chốt sổ") ══════════ */
  async closeCycle(sid) {
    const s = Store.student(sid); if (!s) return;
    if (!s.sessions.length) return toast('Chưa có buổi học để chốt sổ');
    const upto = s.sessions.filter(se => !se.date || se.date <= todayISO());
    const total = upto.reduce((a, se) => a + parseFee(se.fee), 0);
    const st = Store.stats(s);
    const future = s.sessions.length - upto.length;
    const r = await choose('Chốt sổ chu kỳ?',
      `${upto.length} buổi đến hôm nay · học phí ${fmtMoney(total)} · đã trả ${fmtMoney(st.paid)}.` +
      (future ? `\n${future} buổi sau hôm nay sẽ được giữ lại.` : '') +
      `\n\nCác buổi học và thanh toán sẽ được lưu vào Lịch sử, bắt đầu chu kỳ mới.`,
      [{ id: 'export', label: 'Chốt sổ & xuất ảnh', cls: 'primary' }, { id: 'only', label: 'Chỉ chốt sổ', cls: 'soft' }, { id: 'no', label: 'Hủy', cls: 'ghost' }]);
    if (r === 'export') this.doCloseCycle(sid, true);
    if (r === 'only') this.doCloseCycle(sid, false);
  },
  async doCloseCycle(sid, withImage) {
    const s = Store.student(sid); if (!s) return;
    const upto = s.sessions.filter(se => !se.date || se.date <= todayISO());
    if (!upto.length) return toast('Chưa có buổi học đến hôm nay');
    const total = upto.reduce((a, se) => a + parseFee(se.fee), 0);
    const paid = Store.stats(s).paid;
    if (withImage) await this.exportImage(s, upto, total, paid, 'Sổ buổi tập đến ' + fmtDMY(todayISO()));
    const snap = Store.snapshot();
    Store.archiveAndReset(sid, null, { sessions: upto });
    toast('Đã chốt sổ, lưu vào Lịch sử', 'Hoàn tác', () => Store.restore(snap));
  },
  async deleteHistory(sid, i) {
    if (!await confirmDlg('Xóa chu kỳ này?', 'Dữ liệu của chu kỳ trong Lịch sử sẽ bị xóa.', 'Xóa', true)) return;
    const snap = Store.snapshot();
    Store.deleteHistory(sid, i);
    toast('Đã xóa', 'Hoàn tác', () => Store.restore(snap));
  },

  /* ══════════ EXPORT IMAGE ══════════ */
  exportCurrent(sid) {
    const s = Store.student(sid); if (!s) return;
    const st = Store.stats(s);
    return this.exportImage(s, s.sessions, st.total, st.paid, 'Sổ buổi tập · ' + fmtDMY(todayISO()));
  },
  exportHistory(sid, i) {
    const s = Store.student(sid); const b = s && s.resetHistory[i]; if (!b) return;
    const total = b.total ?? (b.sessions || []).reduce((a, se) => a + parseFee(se.fee), 0);
    const paid = b.paid ?? (b.payments || []).reduce((a, p) => a + parseFee(p.amount), 0);
    return this.exportImage(s, b.sessions || [], total, paid, 'Chu kỳ chốt ngày ' + fmtDMY(b.at));
  },
  async exportImage(s, sessions, total, paid, subtitle) {
    const list = [...sessions].sort((a, b) => a.date.localeCompare(b.date));
    const row = (k, v, color, bold) => `<div style="display:flex;justify-content:space-between;padding:4px 0;font-size:14px"><span style="color:#64748b">${k}</span><span style="font-weight:${bold ? 800 : 700};color:${color || '#1e293b'}">${v}</span></div>`;
    const stage = $('#export-stage');
    stage.innerHTML = `<div class="xcard" id="xcard">
      <div style="display:flex;align-items:center;gap:12px;padding-bottom:14px;margin-bottom:10px;border-bottom:2px solid #e2e8f0">
        <div style="width:42px;height:42px;border-radius:50%;background:${s.color};color:#fff;font-weight:800;font-size:17px;display:flex;align-items:center;justify-content:center">${esc(initials(s.name))}</div>
        <div><div style="font-size:18px;font-weight:800">${esc(s.name)}</div><div style="font-size:12.5px;color:#64748b">${esc(subtitle)}</div></div>
      </div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:10px;font-size:14px">
        ${list.length ? list.map((se, i) => `<tr style="background:${i % 2 ? '#f8fafc' : '#fff'}">
          <td style="padding:6px 6px;color:#94a3b8;width:22px">${i + 1}</td>
          <td style="padding:6px 6px;color:#2563eb;font-weight:700;white-space:nowrap">${dayKeyOf(se.date)} ${fmtDM(se.date)}</td>
          <td style="padding:6px 6px;color:#059669;font-weight:600">${esc(se.type)}</td>
          <td style="padding:6px 6px;color:#64748b">${esc(se.duration)}</td>
          <td style="padding:6px 6px;color:#d97706;font-weight:700;text-align:right">${fmtMoney(parseFee(se.fee))}</td></tr>`).join('')
        : '<tr><td style="color:#94a3b8;font-style:italic;padding:8px 0">Chưa có buổi học</td></tr>'}
      </table>
      <div style="padding-top:10px;border-top:2px solid #e2e8f0">
        ${row('Tổng số buổi', list.length + ' buổi')}
        ${row('Tổng học phí', fmtMoney(total), '#1e293b', true)}
        ${paid ? row('Đã thanh toán', fmtMoney(paid), '#059669') : ''}
        ${total > paid ? row('Còn lại', fmtMoney(total - paid), '#dc2626', true) : ''}
        ${paid > total ? row('Còn dư', fmtMoney(paid - total), '#d97706') : ''}
      </div>
      <div style="margin-top:14px;font-size:11.5px;color:#94a3b8;text-align:right">🏓 Lịch Tập Bóng Bàn</div>
    </div>`;
    let dataUrl;
    try {
      const canvas = await html2canvas($('#xcard'), { scale: 2.5, backgroundColor: '#ffffff' });
      dataUrl = canvas.toDataURL('image/png');
    } catch (e) { toast('Không tạo được ảnh: ' + e.message); return; }
    stage.innerHTML = '';
    const fname = 'lichtap-' + s.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').replace(/[^\w]+/g, '-') + '-' + todayISO() + '.png';
    return new Promise(resolve => {
      const sh = openSheet({
        title: 'Ảnh sổ buổi tập',
        body: `<img src="${dataUrl}" style="width:100%;border-radius:14px;border:1px solid var(--line);display:block">`,
        footer: `<button class="btn primary" id="x-share">${ic('upload')} Chia sẻ (Zalo, Messenger…)</button>`,
        onClose: resolve,
        onMount: el => {
          $('#x-share', el).onclick = async () => {
            try { await this.shareFile(fname, dataUrl.split(',')[1], 'image/png', 'Sổ buổi tập ' + s.name); }
            catch (e) { if (!/cancel/i.test(e.message || '')) toast('Không chia sẻ được: ' + e.message); }
          };
        },
      });
    });
  },
};

/* ══════════ BOOT ══════════ */
(function boot() {
  $$('[data-icon]').forEach(el => el.innerHTML = ic(el.dataset.icon));
  $$('.bnav button').forEach(b => b.onclick = () => UI.tab(b.dataset.tab));

  Store.load();
  Sync.init();
  Store.on(src => { if (src !== 'sync') Sync.markDirty(); UI.render(); });
  Sync.on(() => UI.renderSync());

  UI.tab('today');

  const { App } = P();
  if (App) {
    App.addListener('backButton', () => {
      if (Layers.back()) return;
      if (UI.current !== 'today') return UI.tab('today');
      App.minimizeApp();
    });
    App.addListener('resume', () => { UI.selDate = UI.weekOffset ? UI.selDate : todayISO(); UI.render(); Sync.syncNow(); });
    App.addListener('pause', () => { if (Sync.meta.dirty) Sync.syncNow(); });
  }
  window.addEventListener('online', () => Sync.syncNow());
  window.addEventListener('offline', () => Sync.meta.signedIn && Sync.set('offline'));
  // refresh "x phút trước" labels and date roll-over
  setInterval(() => { if (UI.current === 'settings') UI.renderSyncCard(); }, 30000);

  if (Sync.meta.signedIn) setTimeout(() => Sync.syncNow(), 400);
})();
