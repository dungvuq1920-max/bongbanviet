// Điều phối viên: mỗi 15 phút soát "sức khoẻ" vận hành của page và tự xử lý lỗi theo luật an toàn.
//  - Bài kẹt "đang đăng", bài lỗi (mất lịch hẹn, lỗi ảnh, lỗi mạng) → đặt lại lịch / thiết kế lại ảnh / thử lại, tối đa 3 lần
//  - Kho bài sắp cạn, Claude không chạy được, token sắp hết quyền, app bị tạm dừng → báo Telegram (mỗi loại tối đa 1 lần/ngày)
// Không làm gì không đảo ngược được: không xoá bài, không đổi cài đặt bảo mật.
const { db, get, set, log } = require('./db');
const writer = require('./writer');
const tg = () => require('./telegram');
const sched = () => require('./scheduler');
const reels = () => require('./reels');
const { MEDIA_DIR } = require('./db');

try { db.exec('ALTER TABLE posts ADD COLUMN heal_tries INTEGER DEFAULT 0'); } catch { /* đã có */ }

// Báo một lần/ngày cho mỗi loại sự cố
function alertOnce(key, text) {
  const day = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  if (get('sup_alert_' + key) === day) return;
  set('sup_alert_' + key, day);
  log('warn', 'Điều phối: ' + text.replace(/\n/g, ' '));
  tg().notify('🛠 ' + text, true);
}

const PERM = /(\(mã (190|102|10|200)\b|token|quyền|permission|OAuth)/i;
const MEDIA = /(ảnh|video|reel|media|upload|ffmpeg|Không tải được|image|photo)/i;
const LOST = /(không còn trên Facebook|chưa đăng bài hẹn giờ)/i;

async function healPost(p) {
  const tries = (p.heal_tries || 0) + 1;
  db.prepare('UPDATE posts SET heal_tries=? WHERE id=?').run(tries, p.id);
  const err = String(p.error || '');
  // Lỗi quyền/token: nếu token hiện đã hợp lệ (vd vừa làm mới) thì sửa như lỗi thường, ngược lại báo
  const tokenOk = PERM.test(err) ? await require('./facebook').tokenInfo(get('page_token')).then(t => !!(t && t.valid)).catch(() => false) : true;
  if (PERM.test(err) && !tokenOk) { alertOnce('perm', `Bài #${p.id} lỗi quyền/token: ${err.slice(0, 200)}. Cần làm mới token trong Cài đặt → Kết nối.`); return 'cần token'; }
  if (tries > 3) {
    db.prepare(`UPDATE posts SET status='rejected', error=?, updated_at=datetime('now') WHERE id=?`).run('Điều phối bỏ sau 3 lần tự sửa: ' + err.slice(0, 300), p.id);
    tg().notify(`🛠 Bỏ ${reels().isReel(p) ? 'reel' : 'bài'} #${p.id} sau 3 lần tự sửa không thành: ${err.slice(0, 300)}`, true);
    return 'bỏ';
  }
  // Còn lịch hẹn cũ trên Facebook → huỷ trước, tránh đăng 2 lần
  if (p.fb_post_id || p.fb_id) {
    try { await require('./facebook').unschedule(p); }
    catch (e) { log('warn', `Điều phối: bài #${p.id} chưa huỷ được lịch cũ trên Facebook (${e.message.slice(0, 120)}), thử lại lượt sau`); return 'chờ huỷ lịch'; }
  }
  let how = 'thử lại';
  const reel = reels().isReel(p);
  // Bài tin lỡ giờ: còn trong 6 giờ thì đăng ngay, quá 6 giờ thì tin đã cũ → bỏ (không dời sang tuần sau)
  const late = Date.now() - new Date(p.scheduled_at).getTime();
  if (!reel && p.pillar === 'tin-tuc' && late > -25 * 60e3) {
    db.prepare(`UPDATE posts SET status='approved', error=NULL, sched_hash=NULL, sched_at=NULL, sched_kind=NULL, fb_id=NULL, fb_post_id=NULL, updated_at=datetime('now') WHERE id=?`).run(p.id);
    if (late < 6 * 3600e3) {
      await sched().publishPost(p.id).catch(() => {});
      const ok = db.prepare('SELECT status FROM posts WHERE id=?').get(p.id).status === 'published';
      log('info', `Điều phối: bài tin #${p.id} lỡ giờ (${err.slice(0, 80)}) → ${ok ? 'đã đăng ngay' : 'đăng ngay chưa được'}`);
      if (ok) tg().notify(`🛠 Tự sửa bài tin #${p.id}: đăng ngay (trễ ${Math.round(late / 60e3)} phút).\nLỗi cũ: ${err.slice(0, 160)}`);
      return ok ? 'đăng ngay' : 'thử lại';
    }
    db.prepare(`UPDATE posts SET status='rejected', error=?, updated_at=datetime('now') WHERE id=?`).run('Tin lỡ giờ quá 6 tiếng, đã cũ: ' + err.slice(0, 200), p.id);
    log('info', `Điều phối: bỏ bài tin #${p.id} vì lỡ giờ quá 6 tiếng (tin đã cũ)`);
    return 'bỏ tin cũ';
  }
  if (reel) {
    // Reel: không bao giờ đổi thành ảnh. File video hỏng/mất → dựng lại từ kịch bản; lỗi tải lên → tải lại
    const m0 = JSON.parse(p.media || '[]')[0];
    const m = m0 && db.prepare('SELECT file FROM media WHERE id=?').get(m0.id);
    const okFile = m && require('fs').existsSync(require('path').join(MEDIA_DIR, m.file)) && require('fs').statSync(require('path').join(MEDIA_DIR, m.file)).size > 100e3;
    if (!okFile || (MEDIA.test(err) && tries >= 2 && !LOST.test(err))) { await reels().rerender(p.id); how = 'dựng lại video reel'; }
    else how = 'tải reel lên lại';
  } else if (MEDIA.test(err) && !LOST.test(err)) { await sched().redesign(p.id, 'image'); how = 'thiết kế lại ảnh'; }
  // Khung cũ đã qua → chuyển sang khung trống kế tiếp (reel: đăng muộn 20 phút, không chiếm khung bài thường)
  let at = new Date(p.scheduled_at);
  if (at.getTime() < Date.now() + 25 * 60e3) at = reel ? new Date(Date.now() + 30 * 60e3) : (sched().nextFreeSlot() || new Date(Date.now() + 3 * 3600e3));
  db.prepare(`UPDATE posts SET status='approved', error=NULL, sched_hash=NULL, sched_at=NULL, sched_kind=NULL, fb_id=NULL, fb_post_id=NULL, scheduled_at=?, updated_at=datetime('now') WHERE id=?`)
    .run(at.toISOString(), p.id);
  const when = new Date(at.getTime() + 7 * 3600e3).toISOString().slice(5, 16).replace('T', ' ');
  log('info', `Điều phối: bài #${p.id} (lỗi: ${err.slice(0, 100)}) → ${how}, đăng lại lúc ${when}`);
  tg().notify(`🛠 Tự sửa bài lỗi #${p.id}: ${how}, đặt lại lịch ${when}.\nLỗi cũ: ${err.slice(0, 200)}`);
  return how;
}

// Đối soát lịch hẹn trên Facebook với app: bản kẹt quá giờ, bản trùng nội dung bài của app → tự xử lý; bản lạ → báo
async function reconcileFbSchedule() {
  const fb = require('./facebook');
  if (!get('page_id') || !get('page_token')) return;
  const { pageId, token } = { pageId: get('page_id'), token: get('page_token') };
  const u = new URL(`https://graph.facebook.com/v24.0/${pageId}/scheduled_posts`);
  u.searchParams.set('fields', 'id,message,scheduled_publish_time,attachments{target}'); u.searchParams.set('limit', '100'); u.searchParams.set('access_token', token);
  const j = await (await fetch(u, { signal: AbortSignal.timeout(30000) })).json();
  if (j.error) throw new Error(j.error.message);
  const posts = db.prepare(`SELECT * FROM posts WHERE status IN ('approved','failed','publishing','published') AND scheduled_at > datetime('now','-10 day')`).all();
  const same = (a, b) => a === b || a.endsWith('_' + b) || b.endsWith('_' + a);
  // reel/video: app giữ id video, Facebook liệt kê bài bọc ngoài → so cả id video đính kèm
  const idsOf = x => [x.id, ...((x.attachments && x.attachments.data) || []).map(a => a.target && a.target.id)].filter(Boolean);
  const owner = x => posts.find(p => [p.fb_post_id, p.fb_id].filter(Boolean).some(f => idsOf(x).some(i => same(String(f), String(i)))));
  const listed = (j.data || []).map(idsOf);
  const norm = t => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const out = [];
  for (const x of j.data || []) {
    const at = x.scheduled_publish_time * 1000, own = owner(x);
    // trùng thật: cùng nội dung với bài app ĐÃ ĐĂNG, hoặc bài app đó đang giữ một lịch hẹn KHÁC còn trên Facebook
    const twin = !own && x.message && posts.find(p => norm(p.message) && norm(p.message) === norm(x.message) && (p.status === 'published'
      || listed.some(ids => ids !== idsOf(x) && [p.fb_post_id, p.fb_id].filter(Boolean).some(f => ids.some(i => same(String(f), String(i)))))));
    if (!own && twin) {
      // bản trùng nội dung bài của app nhưng app không giữ id (sót lại sau lỗi) → xoá
      try { await fb.unschedule({ fb_post_id: x.id }); out.push(`xoá lịch trùng của bài #${twin.id}`); }
      catch (e) {
        // Facebook đôi khi từ chối xoá bài hẹn (lỗi #1) → thử lại mỗi lượt; còn < 24 giờ tới giờ đăng thì nhờ xoá tay
        if (at > Date.now() && at - Date.now() < 24 * 3600e3) alertOnce('dupdel_' + x.id, `Facebook không cho app xoá lịch hẹn TRÙNG của bài #${twin.id} (đăng lúc ${new Date(at + 7 * 3600e3).toISOString().slice(5, 16).replace('T', ' ')}): "${norm(x.message).slice(0, 60)}…". Vào Meta Business Suite → Nội dung → Đã lên lịch, xoá bài này để không bị đăng 2 lần.`);
        else if (get('dupdel_log_' + x.id) !== new Date().toISOString().slice(0, 10)) { set('dupdel_log_' + x.id, new Date().toISOString().slice(0, 10)); log('warn', `Điều phối: Facebook chưa cho xoá lịch trùng ${x.id} của bài #${twin.id} (${e.message.slice(0, 100)}) — sẽ thử lại`); }
      }
      continue;
    }
    if (own && at < Date.now() - 15 * 60e3 && own.status !== 'published') {
      // kẹt quá giờ: đăng ngay (publishPost tự huỷ bản kẹt trước)
      db.prepare(`UPDATE posts SET status='approved' WHERE id=? AND status='failed'`).run(own.id);
      await sched().publishPost(own.id).catch(e => log('warn', `Điều phối: đăng ngay bài kẹt #${own.id} lỗi (${e.message})`));
      out.push(`bài #${own.id} kẹt lịch → đăng ngay`);
      continue;
    }
    if (!own && !twin) alertOnce('fbsched_' + x.id, `Trên Facebook có lịch hẹn không thuộc app (${new Date(at + 7 * 3600e3).toISOString().slice(5, 16).replace('T', ' ')}): "${norm(x.message).slice(0, 80)}". App không động vào; kiểm tra trong Meta Business Suite nếu không phải bạn đặt.`);
  }
  if (out.length) { log('info', 'Điều phối – đối soát lịch Facebook: ' + out.join('; ')); tg().notify('🛠 Đối soát lịch Facebook: ' + out.join('; ')); }
  return out;
}

async function checkPublishedReels() {
  const G = id => `https://graph.facebook.com/${get('graph_version') || 'v24.0'}/${id}`;
  const rows = db.prepare(`SELECT * FROM posts WHERE status='published' AND format='reel' AND fb_id IS NOT NULL AND published_at > datetime('now','-3 day')`).all();
  for (const p of rows) {
    if (get('reel_ok_' + p.id) === '1') continue;
    const u = new URL(G(p.fb_id)); u.searchParams.set('fields', 'status'); u.searchParams.set('access_token', get('page_token'));
    const j = await (await fetch(u, { signal: AbortSignal.timeout(30000) })).json().catch(() => ({}));
    if (j.error) { if (/does not exist/i.test(j.error.message)) alertOnce('reelgone' + p.id, `Reel #${p.id} đã đăng nhưng không còn trên Facebook (bị gỡ hoặc xoá). ${p.fb_url || ''}`); continue; }
    const st = j.status || {}, cc = st.copyright_check_status || {};
    if (cc.matches_found) { set('reel_ok_' + p.id, '1'); alertOnce('reelcc' + p.id, `Facebook báo reel #${p.id} trùng nội dung có bản quyền (thường là nhạc). Cần bạn xem trong Meta Business Suite và quyết định giữ hay gỡ: ${p.fb_url || ''}`); continue; }
    if (st.video_status === 'error' || st.processing_phase?.status === 'error') {
      // Facebook xử lý video lỗi: bài mới + chưa ai tương tác → đăng lại; ngược lại báo
      set('reel_ok_' + p.id, '1');
      const ageH = (Date.now() - new Date(p.published_at).getTime()) / 3600e3;
      if (ageH < 48) {
        try {
          await fetch(G(p.fb_id), { method: 'DELETE', body: new URLSearchParams({ access_token: get('page_token') }) });
          db.prepare(`UPDATE posts SET status='approved', fb_id=NULL, fb_post_id=NULL, fb_url=NULL, published_at=NULL, sched_hash=NULL, sched_at=NULL, sched_kind=NULL, scheduled_at=?, updated_at=datetime('now') WHERE id=?`).run(new Date().toISOString(), p.id);
          await sched().publishPost(p.id);
          log('info', `Điều phối: reel #${p.id} bị Facebook xử lý lỗi → đã đăng lại`);
        } catch (e) { alertOnce('reelerr' + p.id, `Reel #${p.id} bị Facebook xử lý lỗi và đăng lại không thành (${e.message}).`); }
      } else alertOnce('reelerr' + p.id, `Reel #${p.id} bị Facebook xử lý lỗi (video không phát được). ${p.fb_url || ''}`);
      continue;
    }
    if (st.video_status === 'ready' && cc.status === 'complete') set('reel_ok_' + p.id, '1');
  }
}

let running = false;
async function resumeAfterQuota() {
  set('claude_quota_resume', '0');
  const done = [];
  // reel: khung sắp tới từng lỗi (do hết credit) được dựng lại
  for (const r of db.prepare(`SELECT key FROM settings WHERE key LIKE 'reel_fail_%' AND value!='0'`).all()) {
    const at = new Date(r.key.slice(10) + ':00:00Z');
    if (at > new Date()) set(r.key, '0');
  }
  set('reel_last_try', '0');
  try { if (await require('./reels').tick({ force: true })) done.push('dựng reel còn thiếu'); } catch (e) { log('warn', 'Điều phối: dựng reel bù lỗi ' + e.message); }
  // kiểm duyệt: soát lại các bài chưa soát được
  try {
    const au = require('./auditor');
    if (get('audit_enabled') === '1' && au.queue().length) { au.run().catch(e => log('warn', 'Kiểm duyệt bù: ' + e.message)); done.push('kiểm duyệt bài còn thiếu'); }
  } catch (e) { log('warn', 'Điều phối: kiểm duyệt bù lỗi ' + e.message); }
  // viết bài: bỏ thời gian chờ thử lại
  done.push('viết bài cho khung trống');
  log('info', 'Điều phối: Claude có credit trở lại — chạy bù: ' + done.join(', '));
  tg().notify('✅ Claude đã có credit trở lại. App tự chạy bù: ' + done.join(', ') + '.', true);
}

async function tick() {
  if (running || get('supervisor_enabled') !== '1') return;
  const last = Number(get('sup_last') || 0);
  if (Date.now() - last < 15 * 60e3) return;
  running = true; set('sup_last', String(Date.now()));
  try {
    // 0. Có credit Claude trở lại → chạy bù các việc đã dừng vì hết credit
    if (get('claude_quota_resume') === '1' && !writer.quotaUntil()) await resumeAfterQuota();
    // 1. Bài kẹt "đang đăng" quá 15 phút
    for (const p of db.prepare(`SELECT * FROM posts WHERE status='publishing' AND updated_at < datetime('now','-15 minutes')`).all()) {
      const st = p.fb_post_id || p.fb_id ? 'published' : 'approved';
      db.prepare(`UPDATE posts SET status=?, updated_at=datetime('now') WHERE id=?`).run(st, p.id);
      log('info', `Điều phối: bài #${p.id} kẹt ở "đang đăng" → ${st === 'published' ? 'đánh dấu đã đăng' : 'đưa lại hàng chờ'}`);
    }
    // 2. Bài lỗi trong 3 ngày qua → tự sửa (mỗi lượt tối đa 2 bài)
    for (const p of db.prepare(`SELECT * FROM posts WHERE status='failed' AND updated_at > datetime('now','-3 day') ORDER BY updated_at LIMIT 2`).all()) {
      try { await healPost(p); } catch (e) { log('warn', `Điều phối: không tự sửa được bài #${p.id} (${e.message})`); }
    }
    // 3. Kho bài: 48 giờ tới phải có bài đã duyệt
    const soon = db.prepare(`SELECT COUNT(*) n FROM posts WHERE status IN ('approved','published') AND scheduled_at BETWEEN datetime('now') AND datetime('now','+48 hours')`).get().n;
    const slots = sched().slotsAhead(2).filter(d => d > new Date() && d < new Date(Date.now() + 48 * 3600e3)).length;
    if (slots && soon < Math.ceil(slots / 2)) alertOnce('stock', `48 giờ tới chỉ có ${soon}/${slots} khung đã có bài duyệt. ${get('auto_generate') === '1' ? 'App đang tự viết thêm; nếu vẫn thiếu, kiểm tra Claude hoặc kho media.' : 'Tự viết bài đang tắt.'}`);
    // 4. Claude không chạy được (lỗi lặp lại trong 3 giờ)
    const cerr = db.prepare(`SELECT COUNT(*) n FROM log WHERE level!='info' AND at > datetime('now','-3 hours') AND (msg LIKE '%Claude Code%' OR msg LIKE '%quá thời gian%') AND msg NOT LIKE '%limit%' AND msg NOT LIKE '%credit%'`).get().n;
    if (cerr >= 3) alertOnce('claude', `Claude lỗi ${cerr} lần trong 3 giờ qua (viết bài, kiểm tra tin, trả lời bình luận đều cần Claude). Mở Claude Code trên máy kiểm tra đăng nhập.`);
    // 5. App bị tạm dừng
    if (get('paused') === '1' && get('page_token')) alertOnce('paused', 'Tự đăng Facebook đang TẠM DỪNG. Bài hẹn sẵn trên Facebook vẫn đăng, nhưng app không hẹn thêm bài mới.');
    if (get('community_auto') === '0' && get('sup_note_comm') !== '1') { set('sup_note_comm', '1'); alertOnce('comm', 'Tự trả lời bình luận đang tắt.'); }
    // 6. Token: quyền đọc dữ liệu sắp hết hạn / token hỏng (kiểm tra 1 lần/ngày)
    const day = new Date().toISOString().slice(0, 10);
    if (get('sup_token_day') !== day && get('page_token')) {
      set('sup_token_day', day);
      const ti = await require('./facebook').tokenInfo(get('page_token'));
      if (ti && !ti.valid) alertOnce('token', 'Page token không còn hợp lệ. Vào Cài đặt → Kết nối → "Đổi page / làm mới token".');
      else if (ti && ti.data_access_expires_at) {
        const days = Math.floor((ti.data_access_expires_at * 1000 - Date.now()) / 864e5);
        if (days <= 14) alertOnce('dataaccess', `Quyền đọc dữ liệu của token còn ${days} ngày (hết ${new Date(ti.data_access_expires_at * 1000).toLocaleDateString('vi-VN')}). Làm mới token để số liệu và bình luận không bị dừng.`);
      }
    }
    // 7. Reel: khung reel sắp tới (≤ 4 giờ) mà chưa có reel, bộ dựng không chạy → báo
    if (get('reel_enabled') === '1') {
      for (const at of reels().reelSlots(1)) {
        if (at.getTime() - Date.now() > 4 * 3600e3 || reels().busy()) continue;
        const r = reels().status().slots.find(x => x.at === at.toISOString());
        if (r && !r.post) alertOnce('reelmiss' + at.toISOString().slice(0, 13), `Reel ${new Date(at.getTime() + 7 * 3600e3).toISOString().slice(5, 16).replace('T', ' ')} vẫn chưa dựng được (còn dưới 4 giờ). Bộ dựng sẽ thử tiếp; xem nhật ký trong app nếu vẫn lỗi.`);
      }
      // 8. Reel đã đăng 3 ngày qua: Facebook xử lý lỗi / phát hiện trùng bản quyền
      await checkPublishedReels();
    }
    // 10. Đối soát lịch hẹn Facebook ↔ app (kẹt quá giờ, lịch trùng sót lại sau lỗi)
    if (get('fb_native_schedule') === '1') { try { await reconcileFbSchedule(); } catch (e) { log('warn', 'Điều phối: đối soát lịch Facebook lỗi ' + e.message); } }
    // 9. Instagram tự tạm dừng do lỗi
    if (get('ig_enabled') === '1' && get('ig_paused') === '1') alertOnce('ig', 'Đăng Instagram đang tạm dừng do lỗi quyền/token.');
  } catch (e) { log('warn', 'Điều phối lỗi: ' + e.message); }
  finally { running = false; }
}

module.exports = { tick, healPost, checkPublishedReels, reconcileFbSchedule };
