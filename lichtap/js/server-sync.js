'use strict';
/* Lưu dữ liệu lịch tập lên máy chủ bongbanviet.com (bắt buộc đăng nhập bằng mật khẩu admin).
   - Dữ liệu vẫn lưu trong máy (localStorage) để dùng khi mất mạng.
   - Mỗi thay đổi được đẩy lên máy chủ sau 1,5 giây. Mở app / quay lại tab thì tải bản mới nhất về.
   - Xung đột: bản có updatedAt mới hơn thắng; máy chủ giữ 30 bản sao lưu gần nhất. */
const ServerSync = {
  TOKEN_KEY: 'lichtap.serverToken',
  token: '',
  timer: null,
  busy: false,
  pill: null,

  init() {
    this.token = localStorage.getItem(this.TOKEN_KEY) || '';
    this.pill = document.createElement('div');
    this.pill.className = 'srv-pill';
    this.pill.setAttribute('role', 'status');
    document.body.appendChild(this.pill);
    Store.on((src) => { if (src !== 'server') this.schedule(); });
    window.addEventListener('focus', () => this.pull());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.pull(); });
    window.addEventListener('online', () => this.pull());
    if (this.token) this.pull(); else this.login();
  },

  status(text, kind) {
    this.pill.textContent = text;
    this.pill.dataset.kind = kind || '';
    this.pill.onclick = kind === 'err' && !this.token ? () => this.login() : null;
  },

  async req(method, body) {
    const r = await fetch('/api/lichtap', {
      method, cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': this.token },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status === 401) { this.token = ''; localStorage.removeItem(this.TOKEN_KEY); this.status('Chưa đăng nhập máy chủ', 'err'); this.login(); throw new Error('401'); }
    const j = await r.json().catch(() => ({}));
    return { status: r.status, j };
  },

  async pull() {
    if (!this.token || this.busy) return;
    this.busy = true;
    try {
      const { status, j } = await this.req('GET');
      if (status !== 200) throw new Error(j.error || 'HTTP ' + status);
      const remote = j.data;
      const localVer = +Store.D.updatedAt || 0;
      const remoteVer = remote ? +remote.updatedAt || 0 : 0;
      if (remote && remoteVer > localVer) {
        Store.replace(remote, 'server');
        this.status('Đã tải bản mới nhất', 'ok');
      } else if (localVer > remoteVer && Store.D.students.length) {
        this.busy = false; return this.push();
      } else this.status('Đã lưu máy chủ', 'ok');
    } catch (e) { if (e.message !== '401') this.status(navigator.onLine ? 'Lỗi đồng bộ, sẽ thử lại' : 'Đang ngoại tuyến', 'err'); }
    this.busy = false;
  },

  schedule() {
    if (!this.token) return;
    this.status('Đang lưu…', 'busy');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.push(), 1500);
  },

  async push() {
    if (!this.token) return;
    if (this.busy) { this.schedule(); return; }
    this.busy = true;
    try {
      const { status, j } = await this.req('POST', { data: Store.D });
      if (status === 409 && j.data) {
        // Máy khác vừa lưu bản mới hơn: lấy bản đó (bản trong máy được giữ ở mục sao lưu của app).
        Store.replace(j.data, 'server');
        if (typeof toast === 'function') toast('Có bản mới hơn từ thiết bị khác, đã tải về.');
        this.status('Đã tải bản mới nhất', 'ok');
      } else if (status === 200) this.status('Đã lưu máy chủ', 'ok');
      else throw new Error(j.error || 'HTTP ' + status);
    } catch (e) { if (e.message !== '401') { this.status('Chưa lưu được, sẽ thử lại', 'err'); clearTimeout(this.timer); this.timer = setTimeout(() => this.push(), 15000); } }
    this.busy = false;
  },

  login() {
    if (document.getElementById('srv-login')) return;
    const box = document.createElement('div');
    box.id = 'srv-login';
    box.innerHTML = '<form><h2>Đăng nhập lịch tập</h2><p>Dữ liệu học viên được lưu trên máy chủ bongbanviet.com. Dùng mật khẩu quản trị cửa hàng.</p>' +
      '<input type="password" autocomplete="current-password" placeholder="Mật khẩu" required><p class="err" role="alert"></p>' +
      '<button type="submit">Đăng nhập</button><button type="button" class="later">Dùng tạm trên máy này</button></form>';
    document.body.appendChild(box);
    const form = box.querySelector('form'), inp = box.querySelector('input'), err = box.querySelector('.err');
    setTimeout(() => inp.focus(), 50);
    box.querySelector('.later').onclick = () => { box.remove(); this.status('Chỉ lưu trên máy này', 'err'); };
    form.onsubmit = async (e) => {
      e.preventDefault(); err.textContent = '';
      try {
        const r = await fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: inp.value, remember: true }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.token) { err.textContent = j.error || 'Đăng nhập thất bại'; return; }
        this.token = j.token; localStorage.setItem(this.TOKEN_KEY, j.token);
        box.remove(); this.pull();
      } catch (ex) { err.textContent = 'Không kết nối được máy chủ'; }
    };
  },
};
ServerSync.init();
