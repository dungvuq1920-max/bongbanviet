'use strict';
/* Google Drive sync.
   Data is stored as one JSON file in the user's hidden Drive "appDataFolder"
   (only this app can see it). Sign-in uses:
   - Native: Capacitor GoogleDrive plugin (Android APK)
   - Web: Google Identity Services (GIS) token client with drive.appdata scope

   Conflict rule: every change stamps D.updatedAt. We remember the remote
   updatedAt seen at the last successful sync (meta.remoteVer).
   - remote unchanged since last sync  -> upload if we have local changes
   - remote changed, no local changes  -> take remote
   - both changed                      -> ask the user which copy to keep */

/* ── Web-only Google auth (no-op in native APK) ── */
const WebSync = {
  _client: null,
  _token: null,
  _resolve: null,
  _reject: null,

  setup() {
    if (this._client) return;
    const clientId = window.__GDRIVE_CLIENT_ID__ || '';
    if (!clientId) return;
    if (typeof google === 'undefined' || !google.accounts || !google.accounts.oauth2) return;
    this._client = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: 'https://www.googleapis.com/auth/drive.appdata',
      callback: (resp) => {
        if (resp && resp.error) {
          if (this._reject) { this._reject(new Error(resp.error)); this._resolve = null; this._reject = null; }
          return;
        }
        this._token = resp.access_token;
        if (this._resolve) { this._resolve(this._token); this._resolve = null; this._reject = null; }
      },
      error_callback: (err) => {
        const msg = (err && err.message) || (err && err.type) || 'Google auth thất bại';
        if (this._reject) { this._reject(new Error(msg)); this._resolve = null; this._reject = null; }
      },
    });
  },

  async getToken(interactive) {
    this.setup();
    if (!this._client) {
      const clientId = window.__GDRIVE_CLIENT_ID__ || '';
      if (!clientId) throw new Error('Chưa cấu hình Google Client ID. Liên hệ quản trị viên.');
      throw new Error('Google Sign-In SDK chưa sẵn sàng. Hãy tải lại trang.');
    }
    // Reuse existing token (expires in ~1h; api() will clear it on 401 and retry)
    if (this._token) return this._token;
    return new Promise((resolve, reject) => {
      this._resolve = resolve;
      this._reject = reject;
      this._client.requestAccessToken({ prompt: interactive ? 'consent' : '' });
    });
  },

  invalidate() { this._token = null; },
};
const META_KEY = 'lichtap.sync.v2';
const FILE_NAME = 'lichtap-data.json';
const DRIVE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

const Sync = {
  token: null,
  fileId: null,
  state: 'off',          // off | idle | busy | ok | err | offline
  error: '',
  running: null,
  meta: { signedIn: false, email: '', name: '', lastSync: 0, remoteVer: null, dirty: false },
  listeners: [],

  init() {
    try { Object.assign(this.meta, JSON.parse(localStorage.getItem(META_KEY) || '{}')); } catch (e) { }
    if (!this.meta.signedIn) this.state = 'off';
    else this.state = this.meta.dirty ? 'idle' : 'ok';
  },
  saveMeta() { localStorage.setItem(META_KEY, JSON.stringify(this.meta)); },
  on(fn) { this.listeners.push(fn); },
  set(state, error = '') { this.state = state; this.error = error; this.listeners.forEach(fn => fn()); },

  get plugin() { return window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.GoogleDrive; },
  get native() { return !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()); },
  get available() { return this.native && !!this.plugin; },

  async auth(interactive) {
    if (this.native) {
      if (!this.available) throw new Error('Plugin Google Drive không khả dụng.');
      const r = await this.plugin.authorize({ interactive: !!interactive });
      if (!r || !r.accessToken) throw new Error('Không nhận được quyền truy cập Google Drive.');
      this.token = r.accessToken;
      return this.token;
    }
    // Web fallback via GIS
    this.token = await WebSync.getToken(!!interactive);
    return this.token;
  },

  async api(url, opts = {}, retried = false) {
    if (!this.token) await this.auth(false);
    const res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + this.token } });
    if (res.status === 401 && !retried) { this.token = null; await this.auth(false); return this.api(url, opts, true); }
    if (!res.ok) {
      let msg = 'HTTP ' + res.status;
      try { const j = await res.json(); msg = (j.error && j.error.message) || msg; } catch (e) { }
      throw new Error(msg);
    }
    return res;
  },

  async findFile() {
    const q = encodeURIComponent(`name='${FILE_NAME}' and trashed=false`);
    const r = await this.api(`${DRIVE}/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)&orderBy=modifiedTime desc`);
    const j = await r.json();
    this.fileId = j.files && j.files[0] ? j.files[0].id : null;
    return this.fileId;
  },

  async download() {
    if (!this.fileId) await this.findFile();
    if (!this.fileId) return null;
    try {
      const r = await this.api(`${DRIVE}/files/${this.fileId}?alt=media`);
      return await r.json();
    } catch (e) {
      if (/404|not found/i.test(e.message)) { this.fileId = null; return null; }
      throw e;
    }
  },

  async upload(data) {
    const boundary = 'lichtap' + Math.random().toString(36).slice(2);
    const meta = this.fileId ? { name: FILE_NAME } : { name: FILE_NAME, parents: ['appDataFolder'] };
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
      `--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(data)}\r\n--${boundary}--`;
    const url = this.fileId ? `${UPLOAD}/files/${this.fileId}?uploadType=multipart&fields=id` : `${UPLOAD}/files?uploadType=multipart&fields=id`;
    const r = await this.api(url, { method: this.fileId ? 'PATCH' : 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body });
    const j = await r.json();
    this.fileId = j.id;
  },

  async signIn() {
    this.set('busy');
    try {
      await this.auth(true);
      const r = await this.api(`${DRIVE}/about?fields=user(displayName,emailAddress)`);
      const j = await r.json();
      this.meta.signedIn = true;
      this.meta.email = (j.user && j.user.emailAddress) || '';
      this.meta.name = (j.user && j.user.displayName) || '';
      this.meta.remoteVer = null; // first sync on this device
      this.meta.dirty = Store.students.length > 0;
      this.saveMeta();
      await this.syncNow({ firstTime: true });
    } catch (e) {
      this.set(this.meta.signedIn ? 'err' : 'off', e.message || String(e));
      throw e;
    }
  },

  async signOut() {
    const t = this.token;
    this.token = null; this.fileId = null;
    WebSync.invalidate();
    this.meta = { signedIn: false, email: '', name: '', lastSync: 0, remoteVer: null, dirty: false };
    this.saveMeta();
    this.set('off');
    if (t) { try { await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(t), { method: 'POST' }); } catch (e) { } }
  },

  markDirty() {
    if (!this.meta.signedIn) return;
    this.meta.dirty = true;
    this.saveMeta();
    if (this.state !== 'busy') this.set('idle');
    this.schedule();
  },
  schedule: null, // set in init below (debounced)

  /* Main sync. Returns when done. Never runs twice at once. */
  syncNow(opts = {}) {
    if (!this.meta.signedIn) return Promise.resolve();
    if (this.running) { this.again = true; return this.running; }
    this.running = this._sync(opts).finally(() => {
      this.running = null;
      if (this.again) { this.again = false; this.syncNow(); }
    });
    return this.running;
  },

  async _sync(opts) {
    if (!navigator.onLine) { this.set('offline'); return; }
    this.set('busy');
    try {
      const remote = await this.download();
      const local = Store.D;
      if (!remote || !Array.isArray(remote.students)) {
        const v = local.updatedAt;
        await this.upload(local);
        this.done(v);
        return;
      }
      const remoteVer = +remote.updatedAt || 0;
      const remoteChanged = remoteVer !== this.meta.remoteVer;
      if (!remoteChanged) {
        if (this.meta.dirty) { const v = local.updatedAt; await this.upload(local); this.done(v); }
        else this.done(remoteVer);
        return;
      }
      // remote changed since our last sync
      if (!this.meta.dirty || remoteVer === local.updatedAt || (local.students.length === 0 && this.meta.remoteVer === null)) {
        Store.replace(remote, 'sync');
        this.done(remoteVer);
        return;
      }
      // both sides changed -> ask
      const pick = await UI.choose(
        opts.firstTime ? 'Đã có dữ liệu trên Google Drive' : 'Dữ liệu bị thay đổi ở 2 nơi',
        `Bản trên Drive: ${remote.students.length} học viên, cập nhật ${relTime(remoteVer)}.\n` +
        `Bản trên máy này: ${local.students.length} học viên, cập nhật ${relTime(local.updatedAt)}.\n\nBạn muốn giữ bản nào? (Bản còn lại vẫn được lưu dự phòng trong máy.)`,
        [{ id: 'remote', label: 'Dùng bản trên Drive', cls: 'primary' }, { id: 'local', label: 'Giữ bản trên máy này', cls: 'ghost' }]
      );
      if (pick === 'remote') { Store.replace(remote, 'sync'); this.done(remoteVer); }
      else if (pick === 'local') {
        Store.D.updatedAt = Date.now(); Store.persist();
        const v = Store.D.updatedAt;
        await this.upload(Store.D); this.done(v);
      } else { this.set('idle'); }
    } catch (e) {
      console.error('sync', e);
      const msg = e && e.message || String(e);
      if (/NEED_UI|Cần đăng nhập/i.test(msg) || (e && e.code === 'NEED_UI')) {
        this.set('err', 'Cần đăng nhập lại Google');
      } else this.set(navigator.onLine ? 'err' : 'offline', msg);
    }
  },

  done(ver) {
    this.meta.remoteVer = ver;
    // a change made while we were uploading stays dirty and syncs next round
    this.meta.dirty = Store.D.updatedAt !== ver;
    this.meta.lastSync = Date.now();
    this.saveMeta();
    this.set(this.meta.dirty ? 'idle' : 'ok');
    if (this.meta.dirty) this.schedule();
  },
};
Sync.schedule = debounce(() => Sync.syncNow(), 2500);
