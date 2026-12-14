// Bộ lập lịch: chuẩn bị bài trước N ngày, đăng bài đã duyệt khi tới giờ, cập nhật số liệu
const { db, get, log } = require('./db');
const writer = require('./writer');
const fb = require('./facebook');
const catalog = require('./catalog');
const creative = require('./creative');
const brain = require('./brain');
const images = require('./images');
const tg = () => require('./telegram');
const ig = () => require('./instagram');
const nd = () => require('./newsdesk'); // nạp muộn (telegram → scheduler)

const GRACE_MS = 6 * 3600e3;   // máy tắt quá 6 tiếng thì dời bài sang khung kế tiếp thay vì đăng muộn
let busy = false;
let lastCatalog = 0, lastMetrics = 0, genPauseUntil = 0;

function slotsAhead(days) {
  const times = get('post_times').split(',').map(s => s.trim()).filter(s => /^\d{1,2}:\d{2}$/.test(s));
  const okDays = new Set(get('post_days').split(',').map(s => s.trim()).filter(Boolean).map(Number));
  const out = [];
  const now = new Date();
  for (let d = 0; d <= days; d++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
    if (!okDays.has(day.getDay())) continue;
    for (const t of times) {
      const [h, m] = t.split(':').map(Number);
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m, 0, 0);
      if (at.getTime() > now.getTime() + 10 * 60e3) out.push(at);
    }
  }
  return out.sort((a, b) => a - b);
}

function postAtSlot(at) {
  // Coi như khung đã có bài nếu có bài (chưa bị bỏ) trong ±30 phút
  const a = new Date(at.getTime() - 30 * 60e3).toISOString(), b = new Date(at.getTime() + 30 * 60e3).toISOString();
  return db.prepare(`SELECT id FROM posts WHERE status NOT IN ('rejected','failed') AND scheduled_at BETWEEN ? AND ? LIMIT 1`).get(a, b);
}
function countOnDay(at) {
  const s = new Date(at.getFullYear(), at.getMonth(), at.getDate()).toISOString();
  const e = new Date(at.getFullYear(), at.getMonth(), at.getDate() + 1).toISOString();
  return db.prepare(`SELECT COUNT(*) n FROM posts WHERE status NOT IN ('rejected','failed') AND COALESCE(slot_kind,'') NOT IN ('news','reel') AND scheduled_at >= ? AND scheduled_at < ?`).get(s, e).n;
}
function nextFreeSlot(skip) {
  const skipT = skip ? skip.getTime() : 0;
  for (const at of slotsAhead(30)) if (at.getTime() !== skipT && !postAtSlot(at) && countOnDay(at) < (Number(get('max_per_day')) || 2)) return at;
  return null;
}

async function createPost({ slot, force, breaking } = {}) {
  const at = slot || nextFreeSlot() || new Date(Date.now() + 864e5);
  let c = writer.plan(at, force || {});
  if (!c) throw new Error('Chưa đủ dữ liệu để viết bài mới: hãy thêm ảnh/video thật vào Kho media hoặc đồng bộ dữ liệu web');
  // Bổ sung ảnh thật: album sản phẩm, ảnh hãng, ảnh tư liệu Wikimedia Commons
  c = await images.enrich(c);
  let w = await writer.write(c);
  // Thiết kế ảnh / sơ đồ / dựng reel khi bài thiếu ảnh thật
  let cr = null;
  try { cr = await creative.forPost(c, w.overlay, w.diagram); } catch (e) { log('warn', 'Thiết kế ảnh lỗi: ' + e.message); }
  if (cr) { c.media = cr.media; c.format = cr.format; }
  else if (c.motion) { c.format = (c.media || []).length ? 'photo' : 'text'; }
  let issues = writer.qa(c, w);
  const auto = (get('auto_approve') === '1' || get('autopilot') === '1') && (!force || breaking);
  let fixedNote = '';
  if (auto && issues.length) {
    const r = await claudeFix(c, w, issues);
    if (r.fixed) fixedNote = ` (Claude đã tự sửa: ${issues.join('; ')})`;
    w = { ...w, title: r.w.title, message: r.w.message, link: r.w.link, writer: r.w.writer };
    issues = r.issues;
  }
  const status = auto && !issues.length ? 'approved' : 'draft';
  const info = db.prepare(`INSERT INTO posts (pillar, format, status, title, message, link, product_slug, article_slug, media, scheduled_at, writer, creative, idea_id, error)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(c.pillar, c.format, status, w.title, w.message, w.link, c.product_slug || '', c.article_slug || '',
    JSON.stringify(c.media || []), at.toISOString(), w.writer, JSON.stringify(cr ? cr.creative : { kind: 'none', overlay: w.overlay }), c.idea_id || null,
    auto && issues.length ? 'Chưa tự duyệt: ' + issues.join('; ') : null);
  if (c.idea_id) db.prepare(`UPDATE ideas SET status='used' WHERE id=?`).run(c.idea_id);
  if (auto && issues.length) tg().notify(`⚠️ Bài #${info.lastInsertRowid} (${whenVN(at)}) vẫn chưa qua kiểm tra sau khi Claude tự sửa: ${issues.join('; ')}
Mở app → Hàng chờ để xem.`);
  log(auto && issues.length ? 'warn' : 'info', `Đã viết bài #${info.lastInsertRowid} (${writer.PILLARS[c.pillar].label}, ${FMT[c.format] || c.format}${cr ? ', ' + ({ reel: 'reel hoạt cảnh', diagram: 'sơ đồ' }[cr.creative.kind] || 'ảnh thiết kế') : ''}) cho ${at.toLocaleString('vi-VN')} — `
    + (status === 'approved' ? 'tự duyệt' + fixedNote : auto ? 'giữ lại chờ duyệt: ' + issues.join('; ') : 'chờ duyệt'));
  return info.lastInsertRowid;
}

const whenVN = d => { const x = new Date(new Date(d).getTime() + 7 * 3600e3); return `${String(x.getUTCHours()).padStart(2, '0')}:${String(x.getUTCMinutes()).padStart(2, '0')} ${x.getUTCDate()}/${x.getUTCMonth() + 1}`; };

// Claude tự sửa bài không qua kiểm tra: viết lại kèm đúng lỗi bị chặn, kiểm tra lại; tối đa `rounds` vòng
async function claudeFix(c, w, issues, rounds = 2) {
  if (get('auto_fix') !== '1' || writer.engine() === 'template' || !issues.length) return { w, issues, fixed: false };
  let cur = w, iss = issues;
  for (let i = 0; i < rounds && iss.length; i++) {
    try {
      const w2 = await writer.write({ ...c, fix: { issues: iss, message: cur.message } });
      const i2 = writer.qa(c, w2);
      log('info', `Claude tự sửa (vòng ${i + 1}): ${iss.join('; ')} → ${i2.length ? 'còn: ' + i2.join('; ') : 'đạt'}`);
      cur = w2; iss = i2;
    } catch (e) { log('warn', 'Claude tự sửa lỗi: ' + e.message); break; }
  }
  return { w: cur, issues: iss, fixed: !iss.length };
}

// Dựng lại ngữ cảnh viết bài từ một bài đã lưu (dùng cho viết lại / tự sửa)
function contextOf(p) {
  const c = { pillar: p.pillar, format: p.format, product_slug: p.product_slug, article_slug: p.article_slug, media: JSON.parse(p.media || '[]'),
    link: p.product_slug ? (catalog.item(...p.product_slug.split(':')) || {}).url : p.article_slug ? (catalog.item('article', p.article_slug) || {}).url : p.pillar === 'khuyen-mai' ? '/' : '' };
  c.idea_id = p.idea_id;
  c.part = writer.dayPart(p.scheduled_at || new Date());
  if (p.idea_id) {
    const idea = db.prepare('SELECT topic FROM ideas WHERE id = ?').get(p.idea_id);
    c.topic = idea ? idea.topic : '';
    if (p.link && !p.link.startsWith(get('site_url').replace(/\/$/, ''))) { c.link = p.link; c.external = true; }
  }
  return c;
}

// Bài đang bị giữ lại: kiểm tra lại (luật mới có thể đã hết lỗi) → Claude tự sửa → đạt thì tự duyệt
async function fixPost(id, { manual } = {}) {
  const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
  if (!p) throw new Error('Không tìm thấy bài');
  if (!['draft', 'failed'].includes(p.status)) throw new Error('Chỉ sửa được bài chờ duyệt hoặc bị lỗi');
  db.prepare('UPDATE posts SET fix_tries = COALESCE(fix_tries, 0) + 1 WHERE id = ?').run(id);
  const c = contextOf(p);
  const w0 = { title: p.title, message: p.message, link: p.link, writer: p.writer };
  let issues = writer.qa(c, w0);
  let r = { w: w0, issues, fixed: false };
  if (issues.length) r = await claudeFix(c, w0, issues);
  const ok = !r.issues.length;
  const autoMode = get('auto_approve') === '1' || get('autopilot') === '1';
  // Bài đăng lỗi do Facebook (không phải nội dung) thì không tự duyệt lại ở đây
  const status = ok && p.status === 'draft' && (autoMode || manual) ? 'approved' : p.status;
  db.prepare(`UPDATE posts SET title=?, message=?, link=?, writer=?, status=?, error=?, updated_at=datetime('now') WHERE id=?`)
    .run(r.w.title, r.w.message, r.w.link, r.w.writer || p.writer, status, ok ? (p.status === 'failed' ? p.error : null) : 'Chưa tự duyệt: ' + r.issues.join('; '), id);
  const msg = ok ? (issues.length ? `🛠 Claude đã tự sửa bài #${id} (${issues.join('; ')})` : `✔️ Bài #${id} đã qua kiểm tra`) + (status === 'approved' ? ` — đã duyệt, đăng lúc ${whenVN(p.scheduled_at)}` : '')
    : `⚠️ Bài #${id} (${whenVN(p.scheduled_at)}) Claude chưa sửa được: ${r.issues.join('; ')}. Mở app → Hàng chờ để xem.`;
  log(ok ? 'info' : 'warn', msg.replace(/^\S+\s/, ''));
  tg().notify(msg, !ok);
  return { ok, status, issues: r.issues, fixed: r.fixed };
}

const FMT = { photo: 'ảnh', album: 'album', reel: 'reel', video: 'video', text: 'chữ', link: 'link nguồn' };

// Tạo lại / tạo mới ảnh thiết kế hoặc reel cho bài có sẵn
async function redesign(id, kind) {
  const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
  if (!p) throw new Error('Không tìm thấy bài');
  const cr0 = p.creative ? JSON.parse(p.creative) : {};
  const ov = { headline: p.title, sub: '', points: [], ...(cr0.overlay || {}) };
  if (!ov.points || !ov.points.length) {
    // Bài cũ chưa có chữ cho ảnh: rút các câu ngắn trong nội dung làm ý chính
    ov.points = String(p.message || '').split(/\n|(?<=[.!])\s+/).map(x => x.replace(/^[•\-\s]+/, '').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').trim())
      .filter(x => x.length >= 14 && x.length <= 60 && !x.startsWith('#') && !/\?$/.test(x)).slice(0, 3);
  }
  const old = JSON.parse(p.media || '[]');
  const c = { pillar: p.pillar, product_slug: p.product_slug, article_slug: p.article_slug, idea_id: p.idea_id,
    media: old.filter(m => !(m.type === 'media' && (db.prepare('SELECT source FROM media WHERE id=?').get(m.id) || {}).source === 'design')) };
  const mid = kind === 'reel' ? await creative.makeReel({ ...c, motion: true }, ov) : await creative.makeImage(c, ov);
  const media = [{ type: 'media', id: mid }];
  const format = kind === 'reel' ? 'reel' : 'photo';
  db.prepare(`UPDATE posts SET media=?, format=?, creative=?, updated_at=datetime('now') WHERE id=?`).run(JSON.stringify(media), format, JSON.stringify({ kind, overlay: ov }), id);
  log('info', `Bài #${id}: đã ${kind === 'reel' ? 'dựng reel hoạt cảnh' : 'thiết kế ảnh'} mới`);
}

async function rewrite(id) {
  const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
  if (!p) throw new Error('Không tìm thấy bài');
  const c = contextOf(p);
  const w = await writer.write(c);
  const cr0 = p.creative ? JSON.parse(p.creative) : {};
  db.prepare(`UPDATE posts SET title=?, message=?, link=?, writer=?, creative=?, status=CASE WHEN status='failed' THEN 'draft' ELSE status END, updated_at=datetime('now') WHERE id=?`)
    .run(w.title, w.message, w.link, w.writer, JSON.stringify({ ...cr0, overlay: w.overlay, ...(w.diagram ? { diagram: w.diagram } : {}) }), id);
  if (cr0.kind === 'diagram' && w.diagram) {
    const mid = await creative.makeDiagram(c, w.diagram);
    db.prepare(`UPDATE posts SET media=?, format='photo', updated_at=datetime('now') WHERE id=?`).run(JSON.stringify([{ type: 'media', id: mid }]), id);
  } else if (cr0.kind === 'image' || cr0.kind === 'reel') await redesign(id, cr0.kind).catch(e => log('warn', `Bài #${id}: thiết kế lại lỗi (${e.message})`));
}


// ---------- Hẹn giờ sẵn trên Facebook ----------
// Bài đã duyệt được đặt lịch luôn trên page → tới giờ Facebook tự đăng, không cần máy bật.
// App giữ lịch hai bên khớp nhau: sửa/dời/bỏ/tạm dừng → huỷ lịch cũ trên Facebook và đặt lại.
const crypto = require('crypto');
const schedHash = p => crypto.createHash('sha1').update([p.message, p.link, p.format, p.media, p.scheduled_at, get('link_in_comment')].join('\u0001')).digest('hex');
const schedRetry = new Map(); // id → thời điểm được thử lại sau lỗi
function clearSched(id) { db.prepare(`UPDATE posts SET sched_hash=NULL, sched_at=NULL, sched_kind=NULL, fb_id=NULL, fb_post_id=NULL WHERE id=?`).run(id); }
async function cancelSched(p, why) {
  await fb.unschedule(p);
  clearSched(p.id);
  log('info', `Bài #${p.id}: đã huỷ lịch hẹn trên Facebook (${why})`);
}
async function syncNative() {
  if (!get('page_id') || !get('page_token')) return;
  const now = Date.now();
  const on = get('fb_native_schedule') === '1' && get('paused') !== '1';
  const scheduled = db.prepare(`SELECT * FROM posts WHERE sched_hash IS NOT NULL`).all();
  for (const p of scheduled) {
    const at = new Date(p.sched_at).getTime();
    const live = at <= now + 60e3; // đã tới giờ (Facebook đã/đang đăng)
    if (!live) {
      const why = !on ? (get('paused') === '1' ? 'đang tạm dừng' : 'tắt hẹn giờ trên Facebook') : p.status !== 'approved' ? 'bài không còn ở trạng thái đã duyệt'
        : schedHash(p) !== p.sched_hash ? 'bài đã sửa hoặc đổi giờ' : '';
      if (why) await cancelSched(p, why).catch(e => log('warn', `Bài #${p.id}: ${e.message}`));
      continue;
    }
    if (now < at + 2 * 60e3) continue;
    // Đã qua giờ: kiểm tra bài đã lên chưa
    let st;
    try { st = await fb.scheduledState(p); } catch (e) { log('warn', `Bài #${p.id}: không kiểm tra được bài hẹn giờ (${e.message})`); continue; }
    if (st.state === 'published') {
      const r = { fb_id: p.fb_id, fb_post_id: p.fb_post_id };
      try { await fb.afterPublish(p, r); } catch (e) { log('warn', `Bài #${p.id}: ${e.message}`); }
      db.prepare(`UPDATE posts SET status='published', published_at=?, fb_url=?, sched_hash=NULL, error=NULL, updated_at=datetime('now') WHERE id=?`)
        .run(new Date(at).toISOString(), st.url || r.fb_url || '', p.id);
      for (const m of JSON.parse(p.media || '[]')) if (m.type === 'media') db.prepare(`UPDATE media SET used_count = used_count + 1, last_used_at = datetime('now') WHERE id = ?`).run(m.id);
      const late = now - at > 15 * 60e3 ? ' (app ghi nhận muộn vì máy tắt — bài vẫn lên đúng giờ)' : '';
      log('info', `Facebook đã đăng bài hẹn giờ #${p.id}${st.url ? ': ' + st.url : ''}${late}`);
      tg().notify(`✅ Đã đăng (hẹn giờ trên Facebook): ${p.title}${st.url ? '\n' + st.url : ''}`);
    } else if (st.state === 'missing') {
      db.prepare(`UPDATE posts SET status='failed', sched_hash=NULL, error=?, updated_at=datetime('now') WHERE id=?`).run('Bài hẹn giờ không còn trên Facebook (có thể đã bị xoá trong Meta Business Suite)', p.id);
      log('error', `Bài #${p.id}: bài hẹn giờ không còn trên Facebook`);
      tg().notify(`❌ Bài #${p.id} hẹn giờ trên Facebook đã biến mất — mở app để đăng lại.`);
    } else if (now > at + 30 * 60e3) {
      // Facebook kẹt lịch hẹn: huỷ bản kẹt rồi đăng ngay (≤ 6 giờ trễ); không huỷ được thì để điều phối xử lý, không báo lặp
      try { await cancelSched(p, 'Facebook kẹt lịch hẹn'); }
      catch (e) {
        if (p.status !== 'failed') {
          db.prepare(`UPDATE posts SET status='failed', error=?, updated_at=datetime('now') WHERE id=?`).run('Facebook kẹt lịch hẹn, chưa huỷ được bản kẹt: ' + e.message.slice(0, 150), p.id);
          log('error', `Bài #${p.id}: Facebook kẹt lịch hẹn, chưa huỷ được (${e.message.slice(0, 150)})`);
        }
        continue;
      }
      if (now - at < 6 * 3600e3 && p.status === 'approved') {
        log('warn', `Bài #${p.id}: Facebook kẹt lịch hẹn quá 30 phút — đã huỷ bản kẹt, đăng ngay`);
        tg().notify(`🛠 Bài #${p.id}: Facebook kẹt lịch hẹn quá 30 phút. App đã huỷ bản kẹt và đăng ngay.`, true);
        await publishPost(p.id).catch(() => {});
      } else {
        db.prepare(`UPDATE posts SET status='failed', error=?, updated_at=datetime('now') WHERE id=?`).run('Facebook chưa đăng bài hẹn giờ (đã huỷ bản kẹt)', p.id);
        log('error', `Bài #${p.id}: Facebook kẹt lịch hẹn, đã huỷ bản kẹt — điều phối sẽ đặt lại`);
      }
    }
  }
  if (!on) return;
  // Đặt lịch cho bài đã duyệt (từ 20 phút tới 28 ngày tới), mỗi lượt tối đa 3 bài
  // Bài tin tức chỉ hẹn giờ sau khi đã kiểm tra lại gần giờ đăng (bàn tin)
  const rows = db.prepare(`SELECT * FROM posts WHERE status='approved' AND sched_hash IS NULL AND (pillar != 'tin-tuc' OR news_checked_at IS NOT NULL) AND scheduled_at BETWEEN ? AND ? ORDER BY scheduled_at LIMIT 3`)
    .all(new Date(now + 20 * 60e3).toISOString(), new Date(now + 28 * 864e5).toISOString());
  for (let p of rows) {
    if ((schedRetry.get(p.id) || 0) > now) continue;
    try {
      p = await require('./linkcheck').ensure(p); // ảnh xem trước của link nguồn phải đúng chủ đề
      const at = new Date(p.scheduled_at);
      const r = await fb.publish(p, { sched: Math.floor(at.getTime() / 1000) });
      // Ảnh hẹn giờ chỉ trả id ảnh → tìm id bài trong danh sách hẹn giờ của page (để kiểm tra/huỷ chính xác)
      if (!r.fb_post_id && r.kind === 'photo') {
        try {
          const used = new Set(db.prepare(`SELECT fb_post_id FROM posts WHERE sched_hash IS NOT NULL AND fb_post_id != ''`).all().map(x => x.fb_post_id));
          const hit = (await fb.scheduledIds()).find(x => Number(x.scheduled_publish_time) === Math.floor(at.getTime() / 1000) && !used.has(x.id));
          if (hit) r.fb_post_id = hit.id;
        } catch { /* bỏ qua */ }
      }
      db.prepare(`UPDATE posts SET fb_id=?, fb_post_id=?, sched_kind=?, sched_hash=?, sched_at=?, error=NULL WHERE id=?`)
        .run(r.fb_id || '', r.fb_post_id || '', r.kind || 'post', schedHash(p), p.scheduled_at, p.id);
      log('info', `Bài #${p.id}: đã hẹn giờ trên Facebook lúc ${whenVN(at)}`);
    } catch (e) {
      schedRetry.set(p.id, now + 30 * 60e3);
      log('warn', `Bài #${p.id}: không hẹn giờ được trên Facebook (${e.message}) — app sẽ tự đăng lúc tới giờ, thử hẹn lại sau 30 phút`);
      if (e.fb && [190, 102].includes(e.fb.code)) break;
    }
  }
}

async function publishPost(id) {
  let p = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
  if (!p) throw new Error('Không tìm thấy bài');
  if (p.status === 'published') throw new Error('Bài này đã đăng');
  // Đăng ngay một bài đang hẹn giờ trên Facebook → huỷ lịch hẹn trước để không bị đăng 2 lần
  if (p.sched_hash) { await cancelSched(p, 'đăng ngay'); p = db.prepare('SELECT * FROM posts WHERE id = ?').get(id); }
  try { p = await require('./linkcheck').ensure(p); } catch (e) { log('warn', `Bài #${id}: không kiểm tra được link nguồn (${e.message})`); }
  db.prepare(`UPDATE posts SET status='publishing', error=NULL, updated_at=datetime('now') WHERE id=?`).run(id);
  try {
    const r = await fb.publish(p);
    db.prepare(`UPDATE posts SET status='published', published_at=?, fb_id=?, fb_post_id=?, fb_url=?, updated_at=datetime('now') WHERE id=?`)
      .run(new Date().toISOString(), r.fb_id || '', r.fb_post_id || '', r.fb_url || '', id);
    for (const m of JSON.parse(p.media || '[]')) {
      if (m.type === 'media') db.prepare(`UPDATE media SET used_count = used_count + 1, last_used_at = datetime('now') WHERE id = ?`).run(m.id);
    }
    log('info', `Đã đăng bài #${id} lên Facebook${r.fb_url ? ': ' + r.fb_url : ''}`);
    tg().notify(`✅ Đã đăng: ${p.title}${r.fb_url ? '\n' + r.fb_url : ''}`);
  } catch (e) {
    db.prepare(`UPDATE posts SET status='failed', error=?, updated_at=datetime('now') WHERE id=?`).run(e.message, id);
    log('error', `Đăng bài #${id} thất bại: ${e.message}`);
    // Token hết hạn/thu hồi → tạm dừng để không lỗi liên tục
    tg().notify(`❌ Đăng bài #${id} thất bại: ${e.message}${e.fb && [190, 102, 200, 10].includes(e.fb.code) ? '\nĐã tạm dừng tự đăng vì lỗi quyền/token — cần làm mới token.' : ''}`, !!(e.fb && [190, 102, 200, 10].includes(e.fb.code)));
    if (e.fb && [190, 102, 200, 10].includes(e.fb.code)) { require('./db').set('paused', '1'); log('warn', 'Đã tạm dừng tự đăng vì lỗi quyền/token. Kiểm tra lại Cài đặt Facebook.'); tg().notify('⏸ Đã tạm dừng tự đăng vì lỗi quyền/token Facebook. Kiểm tra Cài đặt → Kết nối.'); }
    throw e;
  }
}

async function refreshMetrics(limitDays = 30) {
  const posts = db.prepare(`SELECT * FROM posts WHERE status='published' AND published_at >= ?`).all(new Date(Date.now() - limitDays * 864e5).toISOString());
  let n = 0;
  for (const p of posts) {
    try {
      const m = await fb.metrics(p);
      if (m) { db.prepare(`UPDATE posts SET metrics=?, metrics_at=datetime('now') WHERE id=?`).run(JSON.stringify(m), p.id); n++; }
    } catch (e) { log('warn', `Số liệu bài #${p.id}: ${e.message}`); }
  }
  return n;
}

async function tick() {
  if (busy) return;
  busy = true;
  try {
    // 1. Đồng bộ dữ liệu web mỗi 6 giờ
    if (Date.now() - lastCatalog > 6 * 3600e3) {
      lastCatalog = Date.now();
      await catalog.refresh().catch(e => log('warn', 'Đồng bộ web lỗi: ' + e.message));
    }
    // 2a. Hẹn giờ sẵn trên Facebook + ghi nhận bài hẹn giờ đã lên
    await syncNative().catch(e => log('warn', 'Hẹn giờ Facebook: ' + e.message));
    // 2. Đăng bài đã duyệt tới giờ (bài đã hẹn trên Facebook thì Facebook tự đăng)
    if (get('paused') !== '1') {
      const due = db.prepare(`SELECT * FROM posts WHERE status='approved' AND sched_hash IS NULL AND scheduled_at <= ? ORDER BY scheduled_at`).all(new Date().toISOString());
      for (const p of due) {
        if (Date.now() - new Date(p.scheduled_at).getTime() > GRACE_MS) {
          const at = nextFreeSlot();
          if (at) {
            db.prepare(`UPDATE posts SET scheduled_at=?, updated_at=datetime('now') WHERE id=?`).run(at.toISOString(), p.id);
            log('warn', `Bài #${p.id} lỡ giờ (máy tắt?) — dời sang ${at.toLocaleString('vi-VN')}`);
          }
          continue;
        }
        // Bài tin chưa kiểm tra lại → kiểm tra trước (tối đa 20 phút), rồi mới đăng
        if (p.pillar === 'tin-tuc' && !p.news_checked_at && Date.now() - new Date(p.scheduled_at).getTime() < 20 * 60e3) { nd().ensureCheck(p); continue; }
        await publishPost(p.id).catch(() => {});
        if (get('paused') === '1') break;
      }
    }
    // 2b. Bàn tin: kiểm tra lại bài tin sắp đăng, viết bài cho khung tin trưa
    const newsBusy = nd().tick();
    require('./community').tick().catch(e => log('warn', 'Bình luận: ' + e.message));
    require('./auditor').tick();
    if (!newsBusy) require('./reels').tick().catch(e => log('warn', 'Reel: ' + e.message));
    require('./supervisor').tick().catch(e => log('warn', 'Điều phối: ' + e.message));
    // 3·. Bài bị giữ lại (sắp tới, chưa tự sửa quá 2 lần) → Claude tự sửa, mỗi lượt 1 bài
    let fixedOne = !!newsBusy;
    if (!fixedOne && get('auto_fix') === '1' && get('autopilot') === '1' && writer.engine() !== 'template' && Date.now() > genPauseUntil && !writer.quotaUntil()) {
      const held = db.prepare(`SELECT id FROM posts WHERE status = 'draft' AND error LIKE 'Chưa tự duyệt:%' AND COALESCE(fix_tries, 0) < 2 AND scheduled_at > ? ORDER BY scheduled_at LIMIT 1`).get(new Date(Date.now() + 15 * 60e3).toISOString());
      if (held) { fixedOne = true; await fixPost(held.id).catch(e => log('warn', `Tự sửa bài #${held.id}: ${e.message}`)); }
    }
    // 3a. Tin nóng mới nghiên cứu → chèn vào khung gần nhất (bài đang ở đó dời sang khung trống kế tiếp)
    let inserted = fixedOne;
    if (!fixedOne && (get('auto_generate') === '1' || get('autopilot') === '1') && writer.engine() !== 'template' && Date.now() > genPauseUntil && !writer.quotaUntil()) {
      inserted = await insertBreaking().catch(e => { genPauseUntil = Date.now() + 30 * 60e3; log('warn', 'Chèn tin nóng: ' + e.message); return false; });
    }
    // 3. Chuẩn bị bài cho các khung sắp tới (mỗi lượt tối đa 1 bài để tiết kiệm)
    // Chỉ tự viết khi có Claude (Claude Code trên máy hoặc API key) — bài theo mẫu chỉ dùng khi bạn bấm tay "Viết bài mới"
    let worked = !!inserted;
    if (!inserted && (get('auto_generate') === '1' || get('autopilot') === '1') && writer.engine() !== 'template' && Date.now() > genPauseUntil && !writer.quotaUntil()) {
      const lead = Math.min(14, Math.max(1, Number(get('lead_days')) || 3));
      for (const at of slotsAhead(lead)) {
        if (postAtSlot(at) || countOnDay(at) >= (Number(get('max_per_day')) || 2)) continue;
        worked = true;
        await createPost({ slot: at }).catch(e => { genPauseUntil = Date.now() + 30 * 60e3; log('warn', 'Tự viết bài: ' + e.message + ' (thử lại sau 30 phút)'); });
        break;
      }
    }
    // 3b. Instagram: đăng bài tới giờ; lượt nào page không dùng Claude thì chuẩn bị/tự sửa 1 bài IG
    await ig().tick(!worked).catch(e => log('warn', 'Instagram: ' + e.message));
    // 4. Nghiên cứu (mỗi tuần) và phân tích (mỗi tuần khi tự lái) — chạy nền, không chặn đăng bài
    brain.autoTick().catch(() => {});
    // 5. Telegram: lệnh từ chủ page + báo cáo cuối ngày
    await tg().tick().catch(e => log('warn', 'Telegram: ' + e.message));
    // 6. Số liệu mỗi 3 giờ
    if (get('page_token') && Date.now() - lastMetrics > 3 * 3600e3) {
      lastMetrics = Date.now();
      await refreshMetrics().catch(() => {});
    }
  } finally { busy = false; }
}

// Chèn 1 tin nóng (giải đấu, hết thời sự ≤ 14 ngày) vào khung sớm nhất còn ≥ 45 phút
async function insertBreaking() {
  const urg = writer.URGENT_TOPICS;
  if (!urg.length) return false;
  // Còn khung tin trưa trống trong 12 giờ tới → để bàn tin viết vào đó, không đẩy bài thường
  if (nd().newsSlotOpenWithin(12)) return false;
  const now = new Date().toISOString();
  const idea = db.prepare(`SELECT * FROM ideas WHERE status = 'new' AND topic IN (${urg.map(() => '?').join(',')}) AND (expires_at IS NULL OR expires_at > ?)
    ORDER BY created_at DESC LIMIT 1`).get(...urg, now);
  if (!idea) return false;
  if (writer.dupIdea(idea)) { db.prepare(`UPDATE ideas SET status = 'skipped' WHERE id = ?`).run(idea.id); log('info', `Bỏ tin trùng chủ đề: ${idea.title}`); return false; }
  for (const at of slotsAhead(2).filter(a => a.getTime() - Date.now() > 45 * 60e3).slice(0, 3)) {
    const hit = postAtSlot(at);
    const cur = hit && db.prepare('SELECT * FROM posts WHERE id = ?').get(hit.id);
    if (cur) {
      if (cur.status === 'published' || cur.status === 'publishing') continue;
      // Không đẩy một tin nóng khác
      const ci = cur.idea_id && db.prepare('SELECT topic FROM ideas WHERE id = ?').get(cur.idea_id);
      if (ci && urg.includes(ci.topic)) continue;
    }
    let moved = null;
    if (cur) {
      // Dời bài đang chiếm khung tạm ra xa để tìm khung trống kế tiếp
      db.prepare(`UPDATE posts SET scheduled_at = ? WHERE id = ?`).run(new Date(Date.now() + 400 * 864e5).toISOString(), cur.id);
      moved = nextFreeSlot(at);
      db.prepare(`UPDATE posts SET scheduled_at = ?, updated_at = datetime('now') WHERE id = ?`).run((moved || new Date(cur.scheduled_at)).toISOString(), cur.id);
      if (!moved) return false;
    }
    try {
      const id = await createPost({ slot: at, force: { idea_id: idea.id }, breaking: true });
      const when = d => { const x = new Date(d.getTime() + 7 * 3600e3); return `${String(x.getUTCHours()).padStart(2, '0')}:${String(x.getUTCMinutes()).padStart(2, '0')} ${x.getUTCDate()}/${x.getUTCMonth() + 1}`; };
      log('info', `Tin nóng "${idea.title}" chèn vào ${when(at)}` + (cur ? ` — bài #${cur.id} dời sang ${when(moved)}` : ''));
      tg().notify(`🔥 Tin mới được xếp đăng lúc ${when(at)}: ${idea.title}` + (cur ? `
(Bài "${cur.title}" dời sang ${when(moved)})` : ''));
      return id;
    } catch (e) {
      if (cur) db.prepare(`UPDATE posts SET scheduled_at = ? WHERE id = ?`).run(cur.scheduled_at, cur.id); // trả bài về chỗ cũ
      db.prepare(`UPDATE ideas SET status = 'skipped' WHERE id = ?`).run(idea.id);
      throw e;
    }
  }
  return false;
}

function start() {
  nd(); // tạo cột dữ liệu của bàn tin
  setTimeout(tick, 3000);
  setInterval(tick, 60e3);
}

module.exports = { start, tick, syncNative, cancelSched, createPost, fixPost, claudeFix, contextOf, rewrite, redesign, publishPost, refreshMetrics, slotsAhead, nextFreeSlot };
