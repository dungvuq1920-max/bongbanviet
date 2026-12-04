'use strict';
/* Data model (compatible with the old web app's /api/lichtap JSON):
   { students:[{ id,name,note,color,paidAmount,
       fixedSchedules:[{id,day,startTime,duration(min)}],
       sessions:[{id,date,type,duration,fee,note}],
       payments:[{id,date,amount}],
       resetHistory:[{at,sessions,payments,total,paid}] }],
     settings:{ rates:{'1:1':250,...} },
     updatedAt:<ms> }
*/
const KEY = 'lichtap.data.v2';
const BACKUP_KEY = 'lichtap.backup.v2';
const DEFAULT_RATES = { '1:1': 250, '1:2': 300, '1:3': 200, 'nhóm': 100 };

const Store = {
  D: null,
  listeners: [],

  load() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { d = null; }
    this.D = this.normalize(d || { students: [], updatedAt: 0 });
  },

  normalize(d) {
    if (!d || typeof d !== 'object') d = {};
    if (!Array.isArray(d.students)) d.students = [];
    d.students.forEach((s, i) => {
      s.id = s.id || gid();
      s.name = s.name || 'Học viên';
      s.color = s.color || COLORS[i % COLORS.length];
      s.note = s.note || '';
      s.fixedSchedules = Array.isArray(s.fixedSchedules) ? s.fixedSchedules : [];
      s.sessions = Array.isArray(s.sessions) ? s.sessions : [];
      s.payments = Array.isArray(s.payments) ? s.payments : [];
      s.resetHistory = Array.isArray(s.resetHistory) ? s.resetHistory : [];
      s.fixedSchedules.forEach(f => { f.id = f.id || gid(); f.duration = +f.duration || 60; });
      s.sessions.forEach(se => { se.id = se.id || gid(); });
      s.payments.forEach(p => { p.id = p.id || gid(); });
    });
    d.settings = d.settings || {};
    d.settings.rates = Object.assign({}, DEFAULT_RATES, d.settings.rates || {});
    d.updatedAt = +d.updatedAt || 0;
    return d;
  },

  persist() {
    try { localStorage.setItem(KEY, JSON.stringify(this.D)); } catch (e) { console.error(e); }
  },

  /* Call after every user mutation */
  commit() {
    this.D.updatedAt = Date.now();
    this.persist();
    this.listeners.forEach(fn => fn('local'));
  },

  /* Replace all data (from Drive / import). Keeps a local backup of what was replaced. */
  replace(d, source) {
    try { localStorage.setItem(BACKUP_KEY, JSON.stringify(this.D)); } catch (e) { }
    this.D = this.normalize(JSON.parse(JSON.stringify(d)));
    this.persist();
    this.listeners.forEach(fn => fn(source || 'replace'));
  },

  backup() { try { return JSON.parse(localStorage.getItem(BACKUP_KEY) || 'null'); } catch (e) { return null; } },
  snapshot() { return JSON.stringify(this.D); },
  restore(snap) { this.D = this.normalize(JSON.parse(snap)); this.commit(); },
  on(fn) { this.listeners.push(fn); },

  get students() { return this.D.students; },
  get rates() { return this.D.settings.rates; },
  student(id) { return this.D.students.find(s => s.id === id); },

  /* ── Money ── */
  autoFee(type, dur) {
    const r = this.rates[type] ?? 250;
    return shortMoney(Math.round(r * (DUR_MUL[dur] || 1)) * 1000);
  },

  stats(s) {
    const sessions = s.sessions || [];
    const total = sessions.reduce((a, se) => a + parseFee(se.fee), 0);
    const pm = s.payments || [];
    const paid = pm.length ? pm.reduce((a, p) => a + parseFee(p.amount), 0) : parseFee(s.paidAmount);
    return { count: sessions.length, total, paid, owed: Math.max(0, total - paid), prepaid: Math.max(0, paid - total), balance: paid - total };
  },

  /* Defaults for a new session: copy the student's most recent session */
  lastSessionDefaults(s) {
    const last = [...(s.sessions || [])].sort((a, b) => b.date.localeCompare(a.date))[0]
      || [...(s.resetHistory || [])].flatMap(h => h.sessions || []).sort((a, b) => b.date.localeCompare(a.date))[0];
    if (last) return { type: last.type || '1:1', duration: last.duration || '1h', fee: last.fee || this.autoFee(last.type, last.duration) };
    return { type: '1:1', duration: '1h', fee: this.autoFee('1:1', '1h') };
  },

  /* ── Students ── */
  addStudent(name, color) {
    const s = { id: gid(), name: name.trim(), note: '', paidAmount: '0', color: color || COLORS[this.D.students.length % COLORS.length], fixedSchedules: [], sessions: [], payments: [], resetHistory: [] };
    this.D.students.push(s);
    this.commit();
    return s;
  },
  updateStudent(id, patch) { const s = this.student(id); if (!s) return; Object.assign(s, patch); this.commit(); },
  deleteStudent(id) { this.D.students = this.D.students.filter(s => s.id !== id); this.commit(); },
  moveStudent(id, dir) {
    const a = this.D.students, i = a.findIndex(s => s.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]];
    this.commit();
  },

  /* ── Sessions ── */
  addSession(sid, se) {
    const s = this.student(sid); if (!s) return null;
    const rec = { id: gid(), date: se.date, type: se.type, duration: se.duration, fee: se.fee, note: se.note || '' };
    s.sessions.push(rec);
    s.sessions.sort((a, b) => b.date.localeCompare(a.date));
    this.commit();
    return rec;
  },
  updateSession(sid, id, patch) {
    const s = this.student(sid); const se = s && s.sessions.find(x => x.id === id); if (!se) return;
    Object.assign(se, patch);
    s.sessions.sort((a, b) => b.date.localeCompare(a.date));
    this.commit();
  },
  deleteSession(sid, id) { const s = this.student(sid); if (!s) return; s.sessions = s.sessions.filter(x => x.id !== id); this.commit(); },
  sessionOn(sid, date) { const s = this.student(sid); return s ? s.sessions.find(x => x.date === date) : null; },

  /* ── Payments ── */
  addPayment(sid, p) {
    const s = this.student(sid); if (!s) return;
    s.payments.push({ id: gid(), date: p.date, amount: p.amount });
    this.commit();
  },
  updatePayment(sid, id, patch) { const s = this.student(sid); const p = s && s.payments.find(x => x.id === id); if (!p) return; Object.assign(p, patch); this.commit(); },
  deletePayment(sid, id) { const s = this.student(sid); if (!s) return; s.payments = s.payments.filter(x => x.id !== id); this.commit(); },

  /* ── Weekly schedule ── */
  conflicts(sid, ns, ignoreId) {
    const out = [];
    const a0 = tmin(ns.startTime), a1 = a0 + (+ns.duration || 60);
    for (const s of this.D.students) {
      for (const f of s.fixedSchedules) {
        if (f.id === ignoreId || f.day !== ns.day) continue;
        if (s.id === sid && f.id === ignoreId) continue;
        const b0 = tmin(f.startTime), b1 = b0 + (+f.duration || 60);
        if (a0 < b1 && b0 < a1) out.push({ student: s, f });
      }
    }
    return out;
  },
  addSchedule(sid, f) {
    const s = this.student(sid); if (!s) return;
    s.fixedSchedules.push({ id: gid(), day: f.day, startTime: f.startTime, duration: +f.duration });
    s.fixedSchedules.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || tmin(a.startTime) - tmin(b.startTime));
    this.commit();
  },
  updateSchedule(sid, id, patch) {
    const s = this.student(sid); const f = s && s.fixedSchedules.find(x => x.id === id); if (!f) return;
    Object.assign(f, patch, { duration: +(patch.duration ?? f.duration) });
    s.fixedSchedules.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || tmin(a.startTime) - tmin(b.startTime));
    this.commit();
  },
  deleteSchedule(sid, id) { const s = this.student(sid); if (!s) return; s.fixedSchedules = s.fixedSchedules.filter(x => x.id !== id); this.commit(); },

  /* All weekly slots for a weekday, sorted by time */
  slotsFor(day) {
    const out = [];
    for (const s of this.D.students) for (const f of s.fixedSchedules) if (f.day === day) out.push({ student: s, f });
    return out.sort((a, b) => tmin(a.f.startTime) - tmin(b.f.startTime));
  },

  /* ── Close a cycle ("chốt sổ"): archive sessions + payments into history ──
     opts.sessions: only archive these sessions (e.g. those up to today) */
  archiveAndReset(sid, extraPayment, opts = {}) {
    const s = this.student(sid); if (!s) return;
    const arch = [...(opts.sessions || s.sessions)];
    const pmts = [...s.payments];
    if (extraPayment) pmts.push({ id: gid(), ...extraPayment });
    const total = arch.reduce((a, se) => a + parseFee(se.fee), 0);
    const paid = pmts.length ? pmts.reduce((a, p) => a + parseFee(p.amount), 0) : parseFee(s.paidAmount);
    s.resetHistory.push({ at: todayISO(), sessions: arch, payments: pmts, total, paid });
    if (opts.sessions) { const ids = new Set(arch.map(x => x.id)); s.sessions = s.sessions.filter(x => !ids.has(x.id)); }
    else s.sessions = [];
    s.payments = [];
    s.paidAmount = '0';
    this.commit();
  },
  deleteHistory(sid, idx) { const s = this.student(sid); if (!s) return; s.resetHistory.splice(idx, 1); this.commit(); },

  totals() {
    let owed = 0, prepaid = 0, sessionsMonth = 0, incomeMonth = 0;
    const m = todayISO().slice(0, 7);
    for (const s of this.D.students) {
      const st = this.stats(s); owed += st.owed; prepaid += st.prepaid;
      const all = [...s.sessions, ...s.resetHistory.flatMap(h => h.sessions || [])];
      for (const se of all) if ((se.date || '').startsWith(m)) { sessionsMonth++; incomeMonth += parseFee(se.fee); }
    }
    return { owed, prepaid, sessionsMonth, incomeMonth };
  },
};
