// Lên kế hoạch bài (chọn chủ đề theo tỷ lệ) và viết nội dung bằng Claude — chỉ dựa trên dữ liệu thật của cửa hàng
const { db, get, set, log } = require('./db');
const catalog = require('./catalog');
const topics = require('./topics');
const images = () => require('./images'); // nạp muộn (images → catalog → db)

const PILLARS = {
  'kien-thuc': { label: 'Kiến thức & tư vấn', key: 'mix_kien_thuc' },
  review: { label: 'Review sản phẩm', key: 'mix_review' },
  'tin-tuc': { label: 'Tin tức & xu hướng', key: 'mix_tin_tuc' },
  'cong-dong': { label: 'Cộng đồng', key: 'mix_cong_dong' },
  'khuyen-mai': { label: 'Khuyến mãi', key: 'mix_khuyen_mai' },
};

const daysAgo = n => new Date(Date.now() - n * 864e5).toISOString();
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

function recentPosts(n = 20) {
  return db.prepare(`SELECT * FROM posts WHERE status NOT IN ('rejected','failed')
    ORDER BY COALESCE(scheduled_at, created_at) DESC LIMIT ?`).all(n);
}
function usedSince(field, value, days) {
  return !!db.prepare(`SELECT 1 FROM posts WHERE ${field} = ? AND status != 'rejected' AND COALESCE(scheduled_at, created_at) >= ? LIMIT 1`).get(value, daysAgo(days));
}
function unusedMedia(where, params = []) {
  return db.prepare(`SELECT * FROM media WHERE ${where} AND id NOT IN (
      SELECT CAST(j.value ->> '$.id' AS INTEGER) FROM posts, json_each(posts.media) j WHERE posts.status != 'rejected' AND j.value ->> '$.type' = 'media'
    ) ORDER BY created_at`).all(...params);
}
function weekStart(d) {
  const x = new Date(d); const day = (x.getDay() + 6) % 7; x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - day); return x;
}

function mixStatus() {
  const rec = recentPosts(20);
  const total = rec.length || 1;
  const out = {};
  let sum = 0;
  for (const [k, p] of Object.entries(PILLARS)) sum += Math.max(0, Number(get(p.key)) || 0);
  for (const [k, p] of Object.entries(PILLARS)) {
    const target = (Math.max(0, Number(get(p.key)) || 0) / (sum || 1)) * 100;
    const actual = (rec.filter(r => r.pillar === k).length / total) * 100;
    out[k] = { label: p.label, target: Math.round(target), actual: Math.round(actual), count: rec.filter(r => r.pillar === k).length };
  }
  return { sample: rec.length, pillars: out };
}

// Chọn nguồn cho từng chủ đề; trả null nếu chưa đủ dữ liệu thật
function candidateFor(pillar) {
  if (pillar === 'review') {
    // Bài đánh giá chi tiết có nghiên cứu thông số từ trang hãng
    if (Math.random() < 0.4) { const ic = ideaCandidate(['review']); if (ic) return ic; }
    const prods = db.prepare(`SELECT * FROM catalog WHERE kind IN ('product','combo') AND in_stock = 1 AND image != ''`).all()
      .filter(p => !usedSince('product_slug', p.kind + ':' + p.slug, 30));
    if (!prods.length) return null;
    // Ưu tiên sản phẩm đã có ảnh/video thật trong kho
    const withReal = prods.filter(p => db.prepare(`SELECT 1 FROM media WHERE product_slug = ? AND source = 'real' LIMIT 1`).get(p.kind + ':' + p.slug));
    const pool = withReal.length && Math.random() < 0.75 ? withReal : prods.filter(p => p.price);
    const p = pick(pool.length ? pool : prods);
    const ref = p.kind + ':' + p.slug;
    const real = db.prepare(`SELECT * FROM media WHERE product_slug = ? AND kind = 'image' AND source != 'design' ORDER BY used_count, created_at LIMIT 4`).all(ref);
    // Không có ảnh kho thì đăng album các ảnh sản phẩm trên web (nhiều góc chụp)
    const media = real.length ? real.map(m => ({ type: 'media', id: m.id })) : images().productGallery(ref, 4);
    return { pillar, product_slug: ref, media, link: p.url };
  }
  if (pillar === 'tin-tuc') return ideaCandidate(['tin-tuc']);
  if (pillar === 'kien-thuc') {
    const arts = db.prepare(`SELECT * FROM catalog WHERE kind = 'article'`).all().filter(a => !usedSince('article_slug', a.slug, 120));
    if (!arts.length || Math.random() < 0.6) { const ic = ideaCandidate(['kien-thuc']); if (ic) return ic; }
    if (!arts.length) return null;
    const a = pick(arts);
    const m = unusedMedia(`kind = 'image' AND topic = 'kien-thuc'`)[0];
    const media = m ? [{ type: 'media', id: m.id }] : a.image ? [{ type: 'web', url: catalog.absUrl(a.image) }] : [];
    return { pillar, article_slug: a.slug, media, link: a.url };
  }
  if (pillar === 'cong-dong') {
    const ms = unusedMedia(`kind = 'image' AND source = 'real' AND topic IN ('cong-dong','cua-hang')`);
    if (!ms.length) return null;
    // Gom ảnh cùng ghi chú thành 1 album (tối đa 4)
    const first = ms[0];
    const group = ms.filter(m => m.note && m.note === first.note).slice(0, 4);
    const chosen = group.length ? group : [first];
    return { pillar, media: chosen.map(m => ({ type: 'media', id: m.id })), product_slug: first.product_slug || '', link: '' };
  }
  if (pillar === 'khuyen-mai') {
    if (!get('promo_text').trim()) return null;
    if (recentPosts(7).some(p => p.pillar === 'khuyen-mai')) return null; // không quá 1 bài khuyến mãi / 7 bài
    const m = unusedMedia(`kind = 'image' AND topic = 'khuyen-mai'`)[0] || db.prepare(`SELECT * FROM media WHERE kind='image' AND topic='khuyen-mai' ORDER BY used_count LIMIT 1`).get();
    return { pillar, media: m ? [{ type: 'media', id: m.id }] : [], link: '/' };
  }
  return null;
}

// Tin nóng (giải đấu…): hết thời sự sau ≤ 14 ngày → chỉ viết cho khung trong 36 giờ tới, hoặc được chèn vào khung gần nhất ngay khi có
const URGENT_TOPICS = Object.entries(topics.TOPICS).filter(([, t]) => t.days <= 14).map(([k]) => k);
let slotCtx = null; // khung giờ đang lên kế hoạch
const isFar = () => slotCtx && new Date(slotCtx).getTime() - Date.now() > 36 * 3600e3;

// Ý tưởng Claude đã nghiên cứu trên web (còn hạn, chưa dùng)
function ideaCandidate(pillars) {
  const skip = isFar() ? URGENT_TOPICS : [];
  const rows = db.prepare(`SELECT * FROM ideas WHERE status = 'new' AND pillar IN (${pillars.map(() => '?').join(',')})
    ${skip.length ? `AND topic NOT IN (${skip.map(() => '?').join(',')})` : ''}
    AND (expires_at IS NULL OR expires_at > ?) ORDER BY created_at LIMIT 10`).all(...pillars, ...skip, new Date().toISOString());
  for (const idea of rows) {
    if (dupIdea(idea)) { db.prepare(`UPDATE ideas SET status = 'skipped' WHERE id = ?`).run(idea.id); log('info', `Bỏ ý tưởng trùng chủ đề: ${idea.title}`); continue; }
    return fromIdea(idea);
  }
  return null;
}

// Trùng chủ đề với bài đã/sắp đăng trong ±21 ngày: so TÊN RIÊNG (người, giải, hãng — chữ viết hoa) và con số trong tiêu đề
const fold = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
const COMMON = new Set(['kien', 'thuc', 'tin', 'tuc', 'review', 'trận', 'tran', 'kinh', 'dien', 'ky', 'thuat', 'so', 'sanh', 'giai', 'cup', 'the', 'gioi']);
function properWords(t) {
  const out = new Set();
  const words = String(t || '').split(/[\s:,.!?()/–\-"“”]+/).filter(Boolean);
  words.forEach((w, i) => {
    const f = fold(w).replace(/[^a-z0-9]/g, '');
    if (!f) return;
    if (/^(19|20)\d\d$/.test(f)) return;                                      // năm: không phân biệt sự kiện
    const upper = w[0] !== w[0].toLowerCase();
    if (/^\d{2,}$/.test(f)) out.add(f);                                       // số (tỷ số, số tay vợt…)
    else if (upper && i > 0 && f.length >= 2 && !COMMON.has(f)) out.add(f);   // tên riêng (bỏ chữ đầu câu)
    else if (/^[A-Z0-9]{2,}$/.test(w)) out.add(f);                            // viết tắt: WTT, XIII, ALC
  });
  return out;
}
function dupIdea(idea) {
  const k = properWords(idea.title);
  if (k.size < 2) return false;
  const rows = db.prepare(`SELECT p.title, i.title AS it FROM posts p LEFT JOIN ideas i ON i.id = p.idea_id
    WHERE p.status NOT IN ('rejected','failed') AND (p.idea_id IS NULL OR p.idea_id != ?) AND COALESCE(p.scheduled_at, p.created_at) >= ?`).all(idea.id, daysAgo(21));
  return rows.some(r => [r.title, r.it].some(t => {
    const o = properWords(t); let n = 0;
    for (const w of k) if (o.has(w)) n++;
    return n >= 3 || (n >= 2 && n / Math.min(k.size, o.size || 1) >= 0.6);
  }));
}

// Ý tưởng → bài: chọn ảnh THẬT theo chính sách của mảng đề tài (topics.js)
//  product: ảnh sản phẩm thật (kho cửa hàng trước, rồi ảnh trên web) · own: ảnh/video cửa hàng tự chụp
//  link (và mọi trường hợp không có ảnh thật): đăng kèm link bài gốc, Facebook hiện ảnh của chính nguồn
function fromIdea(idea) {
  const t = topics.TOPICS[idea.topic] || {};
  const prods = JSON.parse(idea.products || '[]').filter(ref => { const [k, sl] = String(ref).split(':'); return catalog.item(k, sl); });
  const ref = prods[0] || '';
  const it = ref ? catalog.item(...ref.split(':')) : null;
  const base = { pillar: idea.pillar, idea_id: idea.id, topic: idea.topic || '', product_slug: ref };
  if (t.image === 'product' && it) {
    const real = db.prepare(`SELECT id FROM media WHERE product_slug = ? AND kind = 'image' AND source != 'design' ORDER BY used_count LIMIT 4`).all(ref);
    const media = real.length ? real.map(m => ({ type: 'media', id: m.id })) : images().productGallery(ref, 4);
    if (media.length) return { ...base, media, link: it.url };
  }
  if (t.image === 'own') {
    const m = unusedMedia(`source = 'real' AND topic = 'kien-thuc'`)[0];
    if (m) return { ...base, media: [{ type: 'media', id: m.id }], link: idea.source_url || '', external: true };
  }
  const src = idea.source_url || (JSON.parse(idea.sources || '[]')[0] || {}).url || '';
  if (src) return { ...base, format: 'link', media: [], link: src, external: true };
  return null;
}

function weekCount(slotDate, where) {
  const ws = weekStart(slotDate), we = new Date(ws.getTime() + 7 * 864e5);
  return db.prepare(`SELECT COUNT(*) n FROM posts WHERE ${where} AND status != 'rejected' AND scheduled_at >= ? AND scheduled_at < ?`).get(ws.toISOString(), we.toISOString()).n;
}

// Reel hoạt cảnh dựng từ ảnh sản phẩm (khi chưa có video thật) — chỉ khi bật tự thiết kế
function motionCandidate(slotDate) {
  if (get('auto_creative') !== '1') return null;
  const target = Number(get('motion_reels_per_week')) || 0;
  if (!target || weekCount(slotDate, `format = 'reel' AND creative LIKE '%"reel"%'`) >= target) return null;
  const c = candidateFor('review');
  if (!c) return null;
  return { ...c, format: 'reel', motion: true };
}

function videoCandidate(slotDate) {
  const target = Number(get('reels_per_week')) || 0;
  if (!target) return null;
  const ws = weekStart(slotDate), we = new Date(ws.getTime() + 7 * 864e5);
  const n = db.prepare(`SELECT COUNT(*) n FROM posts WHERE format = 'reel' AND status != 'rejected' AND scheduled_at >= ? AND scheduled_at < ?`)
    .get(ws.toISOString(), we.toISOString()).n;
  if (n >= target) return null;
  const v = unusedMedia(`kind = 'video' AND source = 'real'`)[0];
  if (!v) return null;
  let pillar = v.topic === 'kien-thuc' ? 'kien-thuc' : v.product_slug ? 'review' : 'cong-dong';
  const link = v.product_slug ? (catalog.item(...v.product_slug.split(':')) || {}).url || '' : '';
  return { pillar, format: 'reel', media: [{ type: 'media', id: v.id }], product_slug: v.product_slug || '', link };
}

function plan(slotDate = new Date(), force = {}) {
  slotCtx = slotDate;
  if (force.idea_id) {
    const r = db.prepare('SELECT * FROM ideas WHERE id = ?').get(force.idea_id);
    const c = r && fromIdea(r);
    return c ? finalizeFormat(c) : null;
  }
  if (force.pillar || force.product_slug || force.article_slug || (force.media && force.media.length)) {
    const c = force.pillar ? (candidateFor(force.pillar) || { pillar: force.pillar, media: [] }) : { pillar: 'review', media: [] };
    if (force.product_slug) {
      const [kind, slug] = force.product_slug.split(':');
      const it = catalog.item(kind, slug);
      if (it) { c.product_slug = force.product_slug; c.link = it.url; c.article_slug = ''; c.media = images().productGallery(force.product_slug, 4); }
      const real = db.prepare(`SELECT id FROM media WHERE product_slug = ? AND kind='image' AND source != 'design' ORDER BY used_count LIMIT 4`).all(force.product_slug);
      if (real.length) c.media = real.map(m => ({ type: 'media', id: m.id }));
    }
    if (force.article_slug) {
      const it = catalog.item('article', force.article_slug);
      if (it) { c.article_slug = force.article_slug; c.link = it.url; c.product_slug = ''; c.media = it.image ? [{ type: 'web', url: catalog.absUrl(it.image) }] : []; }
    }
    if (force.media && force.media.length) c.media = force.media;
    return finalizeFormat(c);
  }
  const part = dayPart(slotDate);
  // Reel/video để buổi tối (người xem rảnh, xem video lâu hơn); buổi sáng chỉ dùng khi không còn bài khác
  const v = part !== 'sang' ? (videoCandidate(slotDate) || motionCandidate(slotDate)) : null;
  if (v) return { ...v, part };
  const mix = mixStatus().pillars;
  // Điểm = phần còn thiếu so với tỷ lệ mục tiêu + mức hợp với khung giờ − trùng chuyên mục trong cùng ngày
  const same = sameDayPillars(slotDate);
  const score = p => (mix[p].target - mix[p].actual) + mix[p].target * ((DAYPART_FIT[part][p] || 1) - 1) - (same.has(p) ? 25 : 0);
  const order = Object.keys(PILLARS).sort((a, b) => score(b) - score(a));
  for (const p of order) {
    if (!mix[p].target) continue;
    const c = candidateFor(p);
    if (c) return { ...finalizeFormat(c), part };
  }
  if (part === 'sang') { const v2 = videoCandidate(slotDate) || motionCandidate(slotDate); if (v2) return { ...v2, part }; }
  return null;
}

// Khung giờ trong ngày (giờ Việt Nam). Sáng: đọc nhanh trên đường đi làm → tin mới, mẹo ngắn.
// Trưa: nghỉ ngơi → kiến thức, cộng đồng. Tối: thời gian rảnh, dễ ra quyết định mua → review, reel, ưu đãi, bài sâu.
function dayPart(d) {
  const h = Number(new Date(d).toLocaleString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hour12: false }));
  return h < 11 ? 'sang' : h < 17 ? 'trua' : 'toi';
}
const DAYPART_FIT = {
  sang: { 'tin-tuc': 1.8, 'kien-thuc': 1.3, review: 0.4, 'cong-dong': 0.8, 'khuyen-mai': 0.3 },
  trua: { 'kien-thuc': 1.3, 'cong-dong': 1.3, 'tin-tuc': 1.1, review: 0.9, 'khuyen-mai': 0.8 },
  toi: { review: 1.5, 'khuyen-mai': 1.4, 'cong-dong': 1.2, 'kien-thuc': 1.0, 'tin-tuc': 0.6 },
};
const PART_LABEL = { sang: 'buổi sáng', trua: 'buổi trưa', toi: 'buổi tối' };
function sameDayPillars(d) {
  const x = new Date(d), s = new Date(x.getFullYear(), x.getMonth(), x.getDate()).toISOString(), e = new Date(x.getFullYear(), x.getMonth(), x.getDate() + 1).toISOString();
  return new Set(db.prepare(`SELECT pillar FROM posts WHERE status NOT IN ('rejected','failed') AND scheduled_at >= ? AND scheduled_at < ?`).all(s, e).map(r => r.pillar));
}

function finalizeFormat(c) {
  if (c.format) return c;
  const media = c.media || [];
  const hasVideo = media.some(m => m.type === 'media' && (db.prepare('SELECT kind FROM media WHERE id = ?').get(m.id) || {}).kind === 'video');
  c.format = hasVideo ? 'reel' : media.length > 1 ? 'album' : media.length === 1 ? 'photo' : 'text';
  return c;
}

// ---------- Viết nội dung ----------
const SYSTEM = `Bạn là người viết bài cho fanpage Facebook của BÓNG BÀN VIỆT — cửa hàng dụng cụ bóng bàn chính hãng tại 286 Nguyễn Xiển, Thanh Liệt, Hà Nội. Hotline/Zalo 096.1269.386. Website bongbanviet.com. Slogan: "Tư vấn chuẩn - Hàng chính hãng".

Giọng văn: như một người bán hàng am hiểu bóng bàn đang tư vấn cho bạn chơi, chuyên nghiệp nhưng gần gũi. Xưng "chúng tôi", gọi người đọc là "bạn". Toàn bộ bằng tiếng Việt có dấu.

Quy tắc bắt buộc:
- Câu đầu là một câu hỏi hoặc một vấn đề người chơi hay gặp, đủ hấp dẫn để dừng lướt. Không mở đầu bằng tên cửa hàng.
- Thân bài 5–8 dòng ngắn. Được dùng tối đa 3 emoji, không trang trí bằng ký tự gạch ngang hay khung.
- Không dùng nhãn trong ngoặc vuông như [Promo], [Combo], [Tương tác]. Không viết hoa toàn bộ câu.
- Câu cuối là một câu hỏi mở để người đọc bình luận (ví dụ hỏi họ đang dùng mặt gì, lối chơi thế nào).
- Chỉ dùng dữ kiện có trong phần DỮ LIỆU. Không bịa thông số, giá, khuyến mãi, quà tặng, số lượng, tên khách hàng, câu chuyện hay lời chứng thực. Thiếu dữ kiện thì nói chung chung hoặc mời nhắn tin để được tư vấn.
- Giá viết đúng như dữ liệu (ví dụ 1.700.000₫). Không có giá thì ghi "liên hệ để được báo giá".
- Không chèn đường link trong nội dung (hệ thống tự thêm). Không viết hashtag trong nội dung, đưa riêng vào trường hashtags (2–3 hashtag tiếng Việt không dấu, liên quan trực tiếp).
- Không hứa hẹn tuyệt đối ("tốt nhất", "số 1", "rẻ nhất") và không so sánh hạ thấp cửa hàng khác.`;

const PILLAR_BRIEF = {
  // (overlay: chữ in lên ảnh thiết kế — luôn viết kèm, app tự dùng khi cần)
  review: 'Bài review/giới thiệu một sản phẩm thật đang bán. Nêu nó hợp với ai, lối chơi nào, 2–3 điểm đáng chú ý lấy từ dữ liệu, giá, và mời nhắn Zalo/inbox để được tư vấn chọn đúng.',
  'kien-thuc': 'Bài kiến thức/tư vấn dựa trên bài viết trên website. Rút ra 1 ý chính hữu ích, giải thích ngắn gọn dễ áp dụng, mời đọc bài đầy đủ trên web.',
  'cong-dong': 'Bài cộng đồng dựa trên ảnh/video thật tại cửa hàng hoặc sân chơi. Chỉ kể đúng những gì có trong ghi chú ảnh; không có ghi chú thì viết về không khí chơi bóng/cửa hàng một cách chung chung, không bịa người hay sự kiện.',
  'tin-tuc': 'Bài tin tức/xu hướng bóng bàn dựa trên phần NGHIÊN CỨU (đã có nguồn). Tóm tắt điều đáng chú ý, vì sao người chơi phong trào nên quan tâm, liên hệ tự nhiên tới dụng cụ/lối chơi nếu hợp lý (không ép bán). Nhắc tên nguồn (ví dụ "theo WTT") khi nêu số liệu, kết quả.',
};

// Hướng dẫn riêng cho từng mảng đề tài (khi bài dựa trên ý tưởng đã nghiên cứu)
const TOPIC_BRIEF = {
  'ky-thuat': 'Giải thích 1 kỹ thuật: lỗi hay gặp → cách sửa → 1 bài tập cụ thể. Dễ áp dụng cho người chơi phong trào.',
  'chien-thuat': 'Phân tích 1 mẫu chiến thuật qua pha bóng/trận có thật trong dữ liệu; rút ra cách người chơi phong trào áp dụng.',
  'lich-su': 'Kể 1 mốc phát triển của bóng bàn như một câu chuyện ngắn, có năm và tên cụ thể, nói nó thay đổi cách chơi ngày nay thế nào.',
  'tran-kinh-dien': 'Kể lại trận đấu: bối cảnh, tỷ số, bước ngoặt, điều đáng học. Đúng tỷ số và tên như dữ liệu.',
  'van-dong-vien': 'Chân dung tay vợt: thứ hạng (ghi rõ thời điểm), thành tích, lối chơi, dụng cụ theo công bố. Không bàn đời tư.',
  'giai-trong-nuoc': 'Tin giải đấu trong nước: thời gian, địa điểm, kết quả/nhà vô địch đúng như nguồn; chúc mừng, cổ vũ phong trào.',
  'giai-quoc-te': 'Tin giải quốc tế: kết quả/lịch nổi bật, điều bất ngờ, liên hệ tay vợt Việt Nam nếu có.',
  'dung-cu': 'Kiến thức dụng cụ có căn cứ (quy định ITTF, cấu tạo, bảo quản). Dùng đúng thuật ngữ, nêu con số từ nguồn.',
  'san-pham-moi': 'Giới thiệu sản phẩm mới theo thông tin hãng: ra mắt khi nào, công nghệ, thông số. Nếu cửa hàng chưa có hàng, mời nhắn tin để đặt/tư vấn, không hứa ngày về.',
  'danh-gia': 'Đánh giá chi tiết: thông số hãng công bố, so sánh bằng số với sản phẩm cùng phân khúc, hợp lối chơi/trình độ nào, ai không nên chọn. Cảm nhận thực tế chỉ khi có trong ghi chú ảnh/video.',
};
PILLAR_BRIEF['khuyen-mai'] = 'Bài khuyến mãi thẳng. Chỉ nói đúng nội dung khuyến mãi được cung cấp, rõ điều kiện và thời hạn nếu có, kêu gọi nhắn tin.';

const SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Tiêu đề nội bộ ngắn để quản lý, tối đa 60 ký tự' },
    message: { type: 'string', description: 'Nội dung bài đăng, không có hashtag và link' },
    hashtags: { type: 'array', items: { type: 'string' } },
    overlay: {
      type: 'object',
      description: 'Chữ in lên ảnh/reel thiết kế. Ngắn, mạnh, tiếng Việt có dấu, không emoji.',
      properties: {
        headline: { type: 'string', description: 'Tiêu đề lớn trên ảnh, tối đa 42 ký tự' },
        sub: { type: 'string', description: 'Dòng phụ, tối đa 60 ký tự' },
        points: { type: 'array', items: { type: 'string' }, description: '3 ý ngắn, mỗi ý tối đa 48 ký tự, lấy từ dữ liệu' },
      },
      required: ['headline', 'sub', 'points'],
      additionalProperties: false,
    },
    diagram: {
      type: 'object',
      description: 'Sơ đồ mặt bàn nhìn từ trên xuống để minh hoạ kỹ thuật/chiến thuật. Toạ độ: x từ 0 (mép trái) đến 1 (mép phải); y từ 0 (cuối bàn phía BẠN, ở dưới) đến 1 (cuối bàn phía ĐỐI THỦ, ở trên); lưới ở y=0.5. Được dùng giá trị ngoài bàn (-0.2..1.2) cho vị trí đứng/di chuyển.',
      properties: {
        use: { type: 'boolean', description: 'true chỉ khi bài nói về đường bóng, vị trí trên bàn hoặc di chuyển mà sơ đồ giúp hiểu rõ hơn' },
        title: { type: 'string', description: 'Tiêu đề sơ đồ, tối đa 40 ký tự' },
        shots: { type: 'array', items: { type: 'object', properties: {
          from: { type: 'array', items: { type: 'number' }, description: '[x, y]' }, to: { type: 'array', items: { type: 'number' }, description: '[x, y]' },
          kind: { type: 'string', enum: ['ball', 'move'], description: 'ball = đường bóng (đỏ), move = di chuyển của người chơi (trắng)' },
          label: { type: 'string', description: 'Nhãn ngắn ≤ 18 ký tự, ví dụ "1. Đối thủ giật"' } }, required: ['from', 'to', 'kind', 'label'], additionalProperties: false },
          description: '2–5 mũi tên theo thứ tự diễn biến' },
        zones: { type: 'array', items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, label: { type: 'string', description: '≤ 16 ký tự' } },
          required: ['x', 'y', 'label'], additionalProperties: false }, description: '0–3 vùng cần chú ý' },
        note: { type: 'string', description: 'Một câu chú thích dưới sơ đồ, tối đa 90 ký tự' },
      },
      required: ['use', 'title', 'shots', 'zones', 'note'],
      additionalProperties: false,
    },
  },
  required: ['title', 'message', 'hashtags', 'overlay', 'diagram'],
  additionalProperties: false,
};

function mediaNotes(media) {
  const notes = [];
  for (const m of media || []) {
    if (m.type !== 'media') continue;
    const r = db.prepare('SELECT * FROM media WHERE id = ?').get(m.id);
    if (!r) continue;
    if (r.source === 'licensed') { notes.push(`- Ảnh tư liệu từ Wikimedia Commons (KHÔNG phải ảnh của sự kiện trong bài — đừng mô tả như ảnh sự kiện, đừng viết lời bình về ảnh): ${String(r.note).split(' — ')[1] || ''}`); continue; }
    if (r.source === 'brand') { notes.push('- Ảnh sản phẩm từ trang chính thức của hãng'); continue; }
    notes.push(`- ${r.kind === 'video' ? 'Video' : 'Ảnh'} ${r.source === 'real' ? 'chụp/quay thật' : 'infographic'}${r.note ? ': ' + r.note : ''}`);
  }
  const web = (media || []).filter(m => m.type === 'web').length;
  if (web) notes.push(`- ${web} ảnh sản phẩm chụp thật trên website cửa hàng${web > 1 ? ' (album nhiều góc)' : ''}`);
  return notes.join('\n');
}

function buildBrief(c) {
  const parts = [`LOẠI BÀI: ${PILLARS[c.pillar].label}. ${PILLAR_BRIEF[c.pillar]}`];
  if (c.topic && TOPIC_BRIEF[c.topic]) parts.push(`MẢNG ĐỀ TÀI: ${topics.TOPICS[c.topic].label}. ${TOPIC_BRIEF[c.topic]}`);
  parts.push(`ĐỊNH DẠNG: ${c.format === 'link' ? 'Bài chữ kèm link bài gốc của nguồn chính thống (Facebook hiện ảnh và tiêu đề của bài gốc bên dưới) — đừng mô tả ảnh' : c.motion ?'Caption cho Reel hoạt cảnh dựng từ ảnh sản phẩm — ngắn, 3–5 dòng. Phần overlay là chữ của từng cảnh trong reel' : c.format === 'reel' ? 'Caption cho Reel (video ngắn) — ngắn hơn, 3–5 dòng' : c.format === 'album' ? 'Bài nhiều ảnh' : c.format === 'photo' ? 'Bài 1 ảnh' : 'Bài chữ có link xem trước'}`);
  if (c.part === 'sang') parts.push('KHUNG GIỜ: 8:30 sáng — người đọc lướt nhanh trên đường đi làm. Viết gọn hơn (4–6 dòng ngắn), một ý chính rõ ràng ngay câu đầu, câu hỏi cuối dễ trả lời. Không chào "buổi sáng" sáo rỗng.');
  else if (c.part === 'toi') parts.push('KHUNG GIỜ: buổi tối — người đọc có thời gian, dễ cân nhắc mua. Có thể phân tích kỹ hơn và kêu gọi nhắn tin tư vấn rõ ràng.');
  let facts = '';
  if (c.product_slug) { const [k, s] = c.product_slug.split(':'); const f = catalog.factSheet(k, s); if (f) facts += f.text + '\n'; }
  if (c.article_slug) { const f = catalog.factSheet('article', c.article_slug); if (f) facts += f.text + '\n'; }
  if (c.pillar === 'khuyen-mai') facts += `Khuyến mãi đang chạy: ${get('promo_text')}\n`;
  if (c.idea_id) {
    const idea = db.prepare('SELECT * FROM ideas WHERE id = ?').get(c.idea_id);
    if (idea) {
      facts += `NGHIÊN CỨU (Claude đã tìm trên web, chỉ dùng các dữ kiện này):\nChủ đề: ${idea.title}\nGóc viết: ${idea.angle}\n`
        + JSON.parse(idea.facts || '[]').map(f => '- ' + f).join('\n') + '\nNguồn: ' + JSON.parse(idea.sources || '[]').map(x => x.title || x.url).join('; ') + '\n';
    }
  }
  const mn = mediaNotes(c.media);
  if (mn) facts += `Ảnh/video đi kèm:\n${mn}\n`;
  parts.push(`DỮ LIỆU:\n${facts || '(không có dữ liệu cụ thể — viết chung, không bịa)'}`);
  // Nói đúng link kèm bài dẫn tới đâu (tránh mời "đọc bài" khi link là trang sản phẩm)
  const lk = c.external ? 'bài gốc của nguồn chính thống (có thể nói "xem bài gốc bên dưới"); hệ thống tự thêm dòng "Nguồn:" cuối bài'
    : c.article_slug ?'bài viết trên website (có thể mời đọc bài đầy đủ)'
    : c.product_slug ? 'trang sản phẩm trên website (mời xem giá/chi tiết, KHÔNG nói là bài viết)'
      : c.link ? 'trang chủ website' : 'không có link — đừng nhắc "link" hay "xem trên website"';
  parts.push(`LINK KÈM BÀI: ${lk}.`);
  const hasPic = (c.media || []).length > 0;
  parts.push(c.pillar === 'kien-thuc' && !hasPic && c.format !== 'link'
    ? 'SƠ ĐỒ: bài này chưa có ảnh thật. Nếu nội dung có đường bóng, vị trí trên bàn hoặc di chuyển, hãy điền "diagram" (use=true) — app sẽ vẽ sơ đồ mặt bàn làm ảnh bài. Mũi tên phải đúng với nội dung bài, đúng thứ tự diễn biến, không bịa chi tiết ngoài DỮ LIỆU. Nếu không hợp thì use=false.'
    : 'SƠ ĐỒ: không cần — điền diagram.use=false, các mảng rỗng.');
  const recent = recentPosts(10).map(p => (p.message || '').split('\n')[0]).filter(Boolean);
  if (recent.length) parts.push(`Các câu mở đầu gần đây (đừng lặp lại kiểu mở bài này):\n${recent.map(r => '- ' + r.slice(0, 120)).join('\n')}`);
  const notes = get('insight_notes').trim();
  if (notes) parts.push(`BÀI HỌC TỪ SỐ LIỆU PAGE (áp dụng nếu hợp):\n${notes}`);
  const extra = get('extra_rules').trim();
  if (extra) parts.push(`YÊU CẦU THÊM CỦA CỬA HÀNG:\n${extra}`);
  if (c.fix) {
    // Vòng tự sửa: đưa bản trước + đúng lỗi bị chặn, yêu cầu sửa tối thiểu
    const hint = c.fix.issues.map(i => '- ' + i + ((FIX_HINT.find(([re]) => re.test(i)) || [])[1] || '')).join('\n');
    parts.push(`SỬA BÀI (bắt buộc): bản trước bị hệ thống kiểm tra chặn vì:\n${hint}\n\nBản trước:\n<<<\n${String(c.fix.message).slice(0, 2500)}\n>>>\nViết lại giữ nguyên ý, dữ kiện và giọng văn; chỉ sửa đúng các lỗi trên. Không thêm dữ kiện mới.`);
  }
  return parts.join('\n\n');
}

function parseJsonLoose(text) {
  const m = String(text || '').match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Claude không trả về JSON');
  return JSON.parse(m[0]);
}

async function callClaude(brief) {
  const Anthropic = require('@anthropic-ai/sdk');
  const Client = Anthropic.default || Anthropic;
  const client = new Client({ apiKey: get('anthropic_key'), timeout: 90000, maxRetries: 2 });
  const params = {
    model: get('claude_model') || 'claude-opus-5-5',
    max_tokens: 4000,
    system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: brief }],
  };
  let res;
  try {
    res = await client.messages.create({ ...params, output_config: { effort: get('claude_effort') || 'medium', format: { type: 'json_schema', schema: SCHEMA } } });
  } catch (e) {
    if (e && e.status === 400) {
      // Model/API không hỗ trợ structured output → yêu cầu JSON bằng lời
      res = await client.messages.create({ ...params, messages: [{ role: 'user', content: brief + '\n\nChỉ trả về một đối tượng JSON {"title","message","hashtags","overlay":{"headline","sub","points"},"diagram":{"use","title","shots","zones","note"}}.' }] });
    } else throw e;
  }
  if (res.stop_reason === 'refusal') throw new Error('Claude từ chối viết bài này');
  const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
  const out = parseJsonLoose(text);
  return { ...out, writer: res.model };
}

// ---------- Claude Code trên máy: dùng tài khoản Claude đang đăng nhập, không cần API key ----------
const { spawn } = require('child_process');
const os = require('os');
const fs = require('fs');
const path = require('path');

function claudeBin() {
  const custom = get('claude_cli_path').trim();
  if (custom) return fs.existsSync(custom) ? custom : '';
  const home = os.homedir();
  const cands = process.platform === 'win32'
    ? [path.join(home, '.local', 'bin', 'claude.exe'), path.join(process.env.APPDATA || '', 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js')]
    : [path.join(home, '.local', 'bin', 'claude'), '/usr/local/bin/claude', '/opt/homebrew/bin/claude'];
  return cands.find(f => f && fs.existsSync(f)) || '';
}

function engine() {
  const e = get('writer_engine') || 'auto';
  const key = !!get('anthropic_key');
  if (e === 'api') return key ? 'api' : 'template';
  if (e === 'claude-code') return claudeBin() ? 'claude-code' : 'template';
  return claudeBin() ? 'claude-code' : key ? 'api' : 'template';
}

// Chạy `claude -p` ở thư mục tạm (ngoài repo để không kích hoạt hook git của dự án), không công cụ, trả JSON theo schema
// Claude Code còn gọi model nhỏ cho việc phụ — lấy model viết ra nhiều chữ nhất
function mainModel(usage, want) {
  const keys = Object.keys(usage || {});
  const hit = want && keys.find(k => k.startsWith(want));
  if (hit) return hit.replace(/\[.*\]$/, '');
  let best = '', n = -1;
  for (const [k, v] of Object.entries(usage || {})) { const t = (v && v.outputTokens) || 0; if (t > n) { n = t; best = k; } }
  return best.replace(/\[.*\]$/, '');
}

// ---------- Cổng credit: hết hạn mức Claude → chờ tới giờ reset, không gọi vô ích, điều phối tự chạy bù ----------
const QUOTA_RE = /hit your (?:\w+ )?limit|usage limit|limit reached|out of (?:extra )?usage|credit balance is too low|rate.?limit/i;
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
// "resets 3pm (Asia/Ho_Chi_Minh)", "resets Dec 15, 10:30am", "resets 15:00" → thời điểm (giờ máy = giờ VN)
function parseReset(msg, now = new Date()) {
  const m = String(msg).match(/resets?\s+(?:at\s+)?(?:([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s*(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!m) return null;
  let h = Number(m[3]) % 24; const mi = Number(m[4] || 0), ap = (m[5] || '').toLowerCase();
  if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
  const d = new Date(now); d.setSeconds(0, 0); d.setHours(h, mi);
  if (m[1] && MONTHS[m[1].toLowerCase()] !== undefined) { d.setMonth(MONTHS[m[1].toLowerCase()], Number(m[2])); if (d < now - 864e5) d.setFullYear(d.getFullYear() + 1); }
  else if (d <= now) d.setDate(d.getDate() + 1);
  return d;
}
function quotaUntil() { const t = Number(get('claude_blocked_until') || 0); return t > Date.now() ? t : 0; }
const quotaErr = (msg) => Object.assign(new Error(msg), { quota: true });
const isQuota = (e) => !!(e && (e.quota || QUOTA_RE.test(String(e.message || e))));
function hitQuota(msg) {
  const r = parseReset(msg);
  const until = (r ? r.getTime() : Date.now() + 3600e3) + 3 * 60e3; // +3 phút cho chắc
  const was = quotaUntil();
  set('claude_blocked_until', String(until));
  set('claude_quota_resume', '1');
  if (!was) {
    const hh = new Date(until).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
    log('warn', `Claude hết credit — tạm chờ tới ${hh}, rồi tự chạy bù (${String(msg).slice(0, 120)})`);
    try { require('./telegram').notify(`⏳ Claude hết credit (${String(msg).slice(0, 100)}). App tạm dừng viết bài/dựng reel/kiểm duyệt tới ${hh} rồi tự chạy bù. Bài đã hẹn trên Facebook vẫn đăng bình thường.`, true); } catch {}
  }
  return until;
}

// tools: [] = không công cụ (viết bài); ['WebSearch','WebFetch'] = cho phép tìm web (nghiên cứu xu hướng)
function runClaudeCode({ prompt, system, schema, model, effort, tools = [], timeout = 240000, cwd: cwdIn }) {
  const qu = quotaUntil();
  if (qu) return Promise.reject(quotaErr('Claude Code: đang chờ credit tới ' + new Date(qu).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })));
  const bin = claudeBin();
  if (!bin) return Promise.reject(new Error('Không tìm thấy Claude Code trên máy. Cài Claude Code hoặc nhập đường dẫn ở Cài đặt → Kết nối.'));
  const cwd = cwdIn || path.join(os.tmpdir(), 'bbv-fanpage-writer');
  fs.mkdirSync(cwd, { recursive: true });
  const args = ['-p', '--output-format', 'json', '--tools', tools.join(','), '--setting-sources', 'user', '--strict-mcp-config', '--no-session-persistence'];
  if (tools.length) args.push('--allowedTools', ...tools);
  if (model) args.push('--model', model);
  const eff = effort || get('claude_effort');
  if (eff) args.push('--effort', eff);
  if (system) args.push('--system-prompt', system);
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^CLAUDE_?CODE/i.test(k) || k === 'CLAUDECODE') delete env[k];
  const isJs = bin.endsWith('.js');
  return new Promise((resolve, reject) => {
    const child = spawn(isJs ? process.execPath : bin, isJs ? [bin, ...args] : args, { cwd, env, windowsHide: true });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Claude Code quá thời gian (' + Math.round(timeout / 1000) + ' giây)')); }, timeout);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(timer); reject(new Error('Không chạy được Claude Code: ' + e.message)); });
    child.on('close', () => {
      clearTimeout(timer);
      let j;
      try { j = JSON.parse(out.trim().split('\n').filter(Boolean).pop() || ''); }
      catch {
        const all = out + '\n' + err;
        if (QUOTA_RE.test(all)) { hitQuota(all); return reject(quotaErr('Claude Code: ' + all.trim().slice(-300))); }
        return reject(new Error('Claude Code không trả kết quả' + (err ? ': ' + err.trim().split('\n').slice(-2).join(' ').slice(0, 300) : '')));
      }
      if (j.is_error) {
        const msg = String(j.result || j.subtype || 'lỗi không rõ');
        if (QUOTA_RE.test(msg)) { hitQuota(msg); return reject(quotaErr('Claude Code: ' + msg.slice(0, 300))); }
        return reject(new Error(/login|api key|auth/i.test(msg) ? 'Claude Code chưa đăng nhập — mở Claude Code và đăng nhập tài khoản Claude của bạn (' + msg.slice(0, 120) + ')' : 'Claude Code: ' + msg.slice(0, 300)));
      }
      resolve({ data: j.structured_output ?? null, text: String(j.result || ''), model: mainModel(j.modelUsage, model) || model || '' });
    });
    child.stdin.end(prompt);
  });
}

async function callClaudeCode(brief) {
  const r = await runClaudeCode({ prompt: brief + '\n\nChỉ trả về một đối tượng JSON {"title","message","hashtags","overlay","diagram"}.', system: SYSTEM, schema: SCHEMA, model: get('claude_model') });
  const out = r.data && r.data.message ? r.data : parseJsonLoose(r.text);
  return { ...out, writer: (r.model || 'claude') + ' · Claude Code' };
}

// Viết theo mẫu khi chưa có Claude — để thử luồng, nên thay bằng Claude khi đăng thật
function templateWrite(c) {
  let title = PILLARS[c.pillar].label, message = '', tags = [];
  if (c.product_slug) {
    const [k, s] = c.product_slug.split(':');
    const it = catalog.item(k, s);
    if (it) {
      const d = it.data;
      title = it.name;
      const cat = catalog.CAT_LABEL[it.category] || 'dụng cụ';
      const desc = catalog.plain(d.description || (d.variants || []).map(v => v.desc || '').join('\n'))
        .split('\n').map(l => l.replace(/^[•\-\s]+/, '').trim()).filter(l => l.length > 25 && l.length < 220 && !/:\s*$/.test(l)).slice(0, 3);
      message = [`Bạn đang tìm một ${cat.toLowerCase()} ${k === 'combo' ? 'phối sẵn' : ''} dễ làm quen mà vẫn đủ chất lượng?`.replace(/\s+/g, ' '),
        '', `${it.name}${catalog.BRAND_LABEL[it.brand] ? ' của ' + catalog.BRAND_LABEL[it.brand] : ''} là lựa chọn chúng tôi hay tư vấn cho khách.`,
        ...desc.map(l => '• ' + l), '', `Giá: ${it.price || 'liên hệ để được báo giá'}.`,
        'Nhắn Zalo 096.1269.386 để chúng tôi tư vấn đúng lối chơi của bạn.', '', 'Bạn đang dùng cốt/mặt vợt nào? Chia sẻ ở bình luận nhé!'].join('\n');
      tags = [cat.toLowerCase().replace(/\s+/g, ''), it.brand].filter(Boolean);
    }
  } else if (c.article_slug) {
    const it = catalog.item('article', c.article_slug);
    if (it) {
      title = it.name;
      const ex = catalog.plain(it.data.excerpt || '') || catalog.plain(it.data.content).split('\n')[0];
      message = [`${it.name.charAt(0)}${it.name.slice(1).toLowerCase()}`, '', ex.slice(0, 400), '', 'Chúng tôi đã viết bài chi tiết trên website, link ở bình luận.', '', 'Bạn từng gặp tình huống này chưa?'].join('\n');
      tags = ['kienthucbongban'];
    }
  } else if (c.pillar === 'khuyen-mai') {
    message = ['Đang tính sắm đồ mới?', '', get('promo_text'), '', 'Nhắn Zalo 096.1269.386 để được giữ suất.', '', 'Bạn đang cần món gì nhất?'].join('\n');
    tags = ['khuyenmai'];
  } else {
    const n = [...new Set((c.media || []).filter(m => m.type === 'media')
      .map(m => (db.prepare('SELECT note FROM media WHERE id = ?').get(m.id) || {}).note).filter(Boolean))].join('\n');
    message = ['Một góc ở Bóng Bàn Việt hôm nay.', '', n || 'Cửa hàng ở 286 Nguyễn Xiển luôn sẵn sàng để bạn ghé thử cốt, thử mặt.', '', 'Cuối tuần này bạn có lịch đánh bóng không?'].join('\n');
    tags = ['bongbanhanoi'];
  }
  const lines = message.split('\n').map(l => l.replace(/^[•\-\s]+/, '').trim()).filter(l => l && l.length <= 48);
  return { title, message, hashtags: tags, writer: 'mau', overlay: { headline: title.slice(0, 42), sub: 'Tư vấn chuẩn - Hàng chính hãng', points: lines.slice(1, 4) } };
}

function finalHashtags(list) {
  const base = get('base_hashtags').split(/\s+/).filter(Boolean);
  const all = [...base, ...(list || [])].map(t => '#' + String(t).replace(/^#+/, '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd').replace(/[^\p{L}\p{N}_]/gu, '').toLowerCase())
    .filter(t => t.length > 1);
  return [...new Set(all)].slice(0, 5);
}

function composeMessage(body, hashtags, link, opt = {}) {
  let msg = String(body || '').trim().replace(/\[[^\]\n]{1,20}\]\s*/g, '').replace(/\n*Nguồn:[^\n]*$/i, '');
  if (opt.source) msg += `\n\n${opt.source}`;
  if (link && !opt.preview && get('link_in_comment') !== '1') msg += `\n\nXem chi tiết: ${link}`;
  const tags = finalHashtags(hashtags);
  if (tags.length) msg += '\n\n' + tags.join(' ');
  return msg;
}

// Dòng ghi nguồn tự động cho bài dựa trên nghiên cứu (không để Claude tự viết)
function sourceLine(c) {
  if (!c.idea_id) return '';
  const idea = db.prepare('SELECT sources FROM ideas WHERE id = ?').get(c.idea_id);
  const names = [...new Set(JSON.parse((idea && idea.sources) || '[]').map(s => {
    try { return new URL(s.url).hostname.replace(/^www\./, ''); } catch { return ''; }
  }).filter(Boolean))].slice(0, 3);
  return names.length ? 'Nguồn: ' + names.join(', ') : '';
}

async function write(c) {
  const link = !c.link ? '' : c.external ? c.link : catalog.trackedLink(c.link, c.pillar);
  const eng = engine();
  const out = eng === 'claude-code' ? await callClaudeCode(buildBrief(c))
    : eng === 'api' ? await callClaude(buildBrief(c))
      : templateWrite(c);
  const ov = out.overlay || {};
  const overlay = { headline: String(ov.headline || out.title || '').slice(0, 60), sub: String(ov.sub || '').slice(0, 80),
    points: (Array.isArray(ov.points) ? ov.points : []).map(x => String(x).slice(0, 70)).filter(Boolean).slice(0, 4) };
  const credit = images().creditLine(c.media);
  const src = [sourceLine(c), credit].filter(Boolean).join('\n');
  const dg = out.diagram && out.diagram.use && Array.isArray(out.diagram.shots) && out.diagram.shots.length ? out.diagram : null;
  return { title: String(out.title || '').slice(0, 80), message: composeMessage(out.message, out.hashtags, link, { source: src, preview: c.format === 'link' }), link, writer: out.writer, overlay, diagram: dg };
}

const FIX_HINT = [
  [/tuyệt đối/, ' → bỏ hoặc thay bằng cách nói có căn cứ (ví dụ "được nhiều người chơi chọn", "nổi bật ở…"). Thứ hạng có thật thì ghi rõ "hạt giống số 1", "số 1 thế giới".'],
  [/giá không khớp/, ' → chỉ dùng giá có trong DỮ LIỆU, không có thì ghi "liên hệ để được báo giá".'],
  [/ngoặc vuông/, ' → bỏ nhãn trong ngoặc vuông.'],
  [/quá ngắn/, ' → viết đủ 5–8 dòng.'],
  [/quá dài/, ' → rút gọn còn 5–8 dòng.'],
  [/nguồn/, ' → nhắc tên nguồn trong bài (hệ thống tự thêm dòng "Nguồn:").'],
];

// Kiểm tra trước khi tự duyệt: chặn bài có giá lạ, nhãn ngoặc vuông, quá ngắn/dài, viết theo mẫu
function qa(c, w) {
  const issues = [];
  const msg = String(w.message || '');
  if (w.writer === 'mau') issues.push('viết theo mẫu, cần người xem lại');
  if (msg.length < 120) issues.push('nội dung quá ngắn');
  if (msg.length > 2200) issues.push('nội dung quá dài');
  if (/\[[^\]\n]{1,20}\]/.test(msg)) issues.push('còn nhãn trong ngoặc vuông');
  // Bỏ các cụm thứ hạng có thật ("hạt giống số 1", "số 1 thế giới") trước khi bắt lời hứa tuyệt đối
  const claim = msg.replace(/(hạt giống|tay vợt|vị trí|hạng|xếp hạng|thứ hạng|cặp|ngôi)\s+số\s*1/gi, '')
    .replace(/số\s*1\s+(thế giới|châu|quốc gia|đông nam á|bxh|ittf|wtt|nhật|trung quốc|việt nam|đơn|đôi)/gi, '');
  const abs = claim.match(/tốt nhất|số\s*1|rẻ nhất|đỉnh nhất/gi);
  if (abs) issues.push('có lời hứa tuyệt đối: "' + [...new Set(abs.map(x => x.toLowerCase()))].join('", "') + '"');
  if (c.idea_id && !/\nNguồn: /.test(msg)) issues.push('thiếu dòng ghi nguồn');
  if (c.format === 'link' && !w.link) issues.push('thiếu link bài gốc');
  // Giá: số có dấu nghìn + đơn vị — bỏ số điện thoại; "đ" phải đứng riêng (không phải chữ "để", "đánh"…)
  const noPhone = msg.replace(/0\d{2,3}[.\s]?\d{3,4}[.\s]?\d{3,4}/g, ' ');
  const prices = (noPhone.match(/\d{1,3}(?:[.,]\d{3})+\s*(?:₫|vn[đd]|đồng|đ(?!\p{L}))/giu) || []).map(x => x.replace(/[^\d]/g, ''));
  if (prices.length) {
    let facts = '';
    if (c.product_slug) { const [k, s] = c.product_slug.split(':'); const f = catalog.factSheet(k, s); if (f) facts = f.text; }
    if (c.pillar === 'khuyen-mai') facts += get('promo_text');
    if (c.idea_id) { const i = db.prepare('SELECT facts FROM ideas WHERE id = ?').get(c.idea_id); if (i) facts += i.facts; }
    const known = new Set((facts.match(/\d{1,3}(?:[.,]\d{3})+/g) || []).map(x => x.replace(/[^\d]/g, '')));
    const odd = prices.filter(x => !known.has(x));
    if (odd.length) issues.push('giá không khớp dữ liệu web: ' + odd.join(', '));
  }
  return issues;
}

module.exports = { PILLARS, URGENT_TOPICS, dupIdea, properWords, DAYPART_FIT, PART_LABEL, dayPart, plan, write, qa, mixStatus, buildBrief, composeMessage, engine, claudeBin, runClaudeCode, parseJsonLoose, recentPosts, quotaUntil, isQuota, parseReset, hitQuota };
