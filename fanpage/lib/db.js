// SQLite cho app fanpage — file nằm ở fanpage/data (đã gitignore)
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DATA_DIR = process.env.FANPAGE_DATA_DIR || path.join(__dirname, '..', 'data');
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const CACHE_DIR = path.join(DATA_DIR, 'cache');
for (const d of [DATA_DIR, MEDIA_DIR, CACHE_DIR]) fs.mkdirSync(d, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'fanpage.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS catalog (
  kind TEXT NOT NULL,            -- product | combo | article
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT, brand TEXT,
  price TEXT, in_stock INTEGER DEFAULT 1,
  url TEXT, image TEXT,
  data TEXT,                     -- JSON gốc từ web
  updated_at TEXT,
  PRIMARY KEY (kind, slug)
);

CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file TEXT NOT NULL,
  original_name TEXT,
  kind TEXT NOT NULL,            -- image | video
  mime TEXT, size INTEGER, width INTEGER, height INTEGER,
  source TEXT DEFAULT 'real',    -- real | ai
  topic TEXT DEFAULT '',         -- review | kien-thuc | cong-dong | cua-hang
  product_slug TEXT DEFAULT '',
  note TEXT DEFAULT '',
  used_count INTEGER DEFAULT 0,
  last_used_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pillar TEXT NOT NULL,          -- kien-thuc | review | cong-dong | khuyen-mai
  format TEXT NOT NULL,          -- photo | album | reel | video | text
  status TEXT NOT NULL DEFAULT 'draft', -- draft | approved | publishing | published | failed | rejected
  title TEXT DEFAULT '',
  message TEXT DEFAULT '',
  link TEXT DEFAULT '',
  product_slug TEXT DEFAULT '',
  article_slug TEXT DEFAULT '',
  media TEXT DEFAULT '[]',       -- JSON [{type:'media',id}|{type:'web',url}]
  scheduled_at TEXT,             -- ISO UTC
  published_at TEXT,
  fb_id TEXT, fb_post_id TEXT, fb_url TEXT,
  error TEXT,
  writer TEXT,                   -- model hoặc 'mau'
  metrics TEXT, metrics_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS posts_status ON posts(status, scheduled_at);

-- Ý tưởng bài do Claude nghiên cứu trên web (tin tức, xu hướng) — có nguồn để kiểm chứng
CREATE TABLE IF NOT EXISTS ideas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pillar TEXT NOT NULL,          -- tin-tuc | kien-thuc | review
  title TEXT NOT NULL,
  angle TEXT DEFAULT '',
  facts TEXT DEFAULT '[]',       -- JSON [string] dữ kiện đã kiểm chứng
  sources TEXT DEFAULT '[]',     -- JSON [{title,url}]
  products TEXT DEFAULT '[]',    -- JSON [ref kind:slug] sản phẩm liên quan trong cửa hàng
  status TEXT DEFAULT 'new',     -- new | used | dismissed
  expires_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Báo cáo: nghiên cứu, phân tích hiệu quả, kiểm tra page
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,            -- research | analysis | audit
  body TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT DEFAULT (datetime('now')),
  level TEXT, msg TEXT
);
`);

// Nâng cấp bảng cũ
for (const col of ['creative TEXT', 'idea_id INTEGER', 'fix_tries INTEGER DEFAULT 0', 'sched_hash TEXT', 'sched_at TEXT', 'sched_kind TEXT']) {
  try { db.exec('ALTER TABLE posts ADD COLUMN ' + col); } catch { /* đã có */ }
}
// Ý tưởng: mảng đề tài + link nguồn chính thống dùng làm ảnh xem trước
for (const col of [`topic TEXT DEFAULT ''`, `source_url TEXT DEFAULT ''`, `image_query TEXT DEFAULT ''`]) {
  try { db.exec('ALTER TABLE ideas ADD COLUMN ' + col); } catch { /* đã có */ }
}

const DEFAULTS = {
  page_id: '', page_token: '', graph_version: 'v24.0',
  page_name: '', page_picture: '', page_link: '',
  app_id: '', app_secret: '',     // ứng dụng Facebook — để đổi token sang dài hạn và kiểm tra hạn token
  anthropic_key: '', claude_model: 'claude-opus-5-5', claude_effort: 'medium', // low | medium | high
  writer_engine: 'auto',          // auto | claude-code (tài khoản Claude trên máy, không cần API key) | api
  claude_cli_path: '',            // để trống = tự tìm claude trong ~/.local/bin
  ffmpeg_path: '',                // để trống = dùng ffmpeg trong PATH (dựng reel)
  site_url: 'https://bongbanviet.com',
  post_times: '19:30',            // giờ đăng mỗi ngày, cách nhau bằng dấu phẩy
  post_days: '1,2,3,4,5,6,0',     // 0 = Chủ nhật
  lead_days: '7',                // chuẩn bị bài trước bao nhiêu ngày
  max_per_day: '2',
  reels_per_week: '3',
  mix_kien_thuc: '35', mix_review: '30', mix_tin_tuc: '15', mix_cong_dong: '10', mix_khuyen_mai: '10',
  auto_generate: '1',
  auto_approve: '0',
  paused: '1',                    // mặc định TẠM DỪNG đăng cho tới khi bạn bật
  link_in_comment: '1',
  base_hashtags: '#bongbanviet #bongban',
  promo_text: '',                 // khuyến mãi đang chạy — trống = không viết bài khuyến mãi
  extra_rules: '',
  // Tự lái: Claude tự nghiên cứu → viết → thiết kế ảnh/reel → duyệt → đăng → phân tích → điều chỉnh
  autopilot: '0',
  auto_research: '1',             // mỗi tuần tìm tin tức/xu hướng bóng bàn trên web
  research_focus: '',             // chủ đề muốn ưu tiên khi nghiên cứu
  auto_creative: '1',             // tự thiết kế ảnh thương hiệu + reel hoạt cảnh khi bài thiếu ảnh/video
  motion_reels_per_week: '2',     // số reel hoạt cảnh tự dựng mỗi tuần (từ ảnh sản phẩm)
  auto_optimize: '1',             // mỗi tuần phân tích số liệu và tự chỉnh tỷ lệ chủ đề/giờ đăng
  last_research_at: '', last_analysis_at: '', last_news_at: '',
  // Bot Telegram báo tình hình (token lấy từ @BotFather, chỉ lưu trên máy)
  tg_token: '', tg_chat_id: '', tg_chat_name: '',
  auto_fix: '1',                  // bài không qua kiểm tra → Claude tự sửa đúng lỗi rồi kiểm tra lại (tối đa 2 lần)
  tg_alerts_all: '0',              // báo ngay cả việc app đã tự xử lý (mặc định chỉ báo việc cần bạn)
  tg_alerts: '1',                 // báo ngay khi đăng bài, lỗi, bài bị giữ lại, tin nóng
  tg_daily_time: '21:00',         // giờ gửi báo cáo cuối ngày ('' = tắt)
  tg_offset: '', tg_last_daily: '',
  insight_notes: '',
  last_alive: '',
  news_times: '12:00,16:30,21:30',            // khung tin trong ngày: viết ngay trong ngày từ tin vừa quét ('' = tắt)
  news_check_hours: '3',          // bài tin được Claude kiểm tra lại trên web trong N giờ trước giờ đăng, rồi mới hẹn giờ/đăng
  last_news_skip: '',
  fb_native_schedule: '1',        // hẹn giờ sẵn trên Facebook: tới giờ Facebook tự đăng dù máy tắt/mất mạng
  community_auto: '1',            // Claude tự trả lời bình luận (câu khó → báo Telegram)
  community_scan_at: '',
  audit_enabled: '1',             // agent kiểm duyệt: soát bài sắp đăng + đã đăng mỗi ngày
  audit_time: '06:00',
  reel_enabled: '1',              // mỗi ngày 1 reel thông tin (lib/reels.js, dựng bằng HyperFrames)
  reel_time: '07:15',             // ngày thường: giờ đi làm
  reel_time_weekend: '09:30',     // thứ Bảy, Chủ nhật
  reel_days_ahead: '2',           // dựng sẵn trước bao nhiêu ngày
  reel_photo_max_age: '3',        // ảnh VĐV cho tin/hồ sơ: chỉ dùng ảnh chụp trong N năm gần nhất
  audit_fix_published: '1',       // bài đã đăng có lỗi: tự sửa chữ trên Facebook; ảnh sai + mới đăng <48h + gần như chưa tương tác → xoá và đăng lại
  supervisor_enabled: '1',        // điều phối: tự xử lý bài lỗi/kẹt, theo dõi token, kho bài, Claude
  audit_last_day: '',
  audit_last_report: '',
  // Instagram (tài khoản chuyên nghiệp liên kết với Page, dùng chung Page token)
  ig_enabled: '0', ig_autopilot: '1', ig_paused: '0',
  ig_user_id: '', ig_username: '', ig_picture: '',
  ig_post_times: '12:00,20:30', ig_days: '1,2,3,4,5,6,0',
  ig_reels_per_week: '3', ig_story: '1',
  ig_hashtags: '#bongbanviet #bongban #tabletennis', ig_rules: '',             // bài học rút ra từ số liệu, đưa vào brief cho người viết
};
// Trọng số từng mảng đề tài trong kế hoạch nội dung (lib/topics.js); '' = mặc định, 0 = tắt
for (const t of ['ky-thuat', 'chien-thuat', 'lich-su', 'tran-kinh-dien', 'van-dong-vien', 'giai-trong-nuoc', 'giai-quoc-te', 'dung-cu', 'san-pham-moi', 'danh-gia']) DEFAULTS['topic_w_' + t] = '';
const getStmt = db.prepare('SELECT value FROM settings WHERE key = ?');
const setStmt = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');

function get(key) {
  if (key === 'anthropic_key' && process.env.ANTHROPIC_API_KEY) {
    const v = getStmt.get(key);
    return (v && v.value) || process.env.ANTHROPIC_API_KEY;
  }
  const r = getStmt.get(key);
  return r && r.value != null ? r.value : (DEFAULTS[key] ?? '');
}
function set(key, value) { setStmt.run(key, value == null ? '' : String(value)); }
function all() { const o = {}; for (const k of Object.keys(DEFAULTS)) o[k] = get(k); return o; }

function log(level, msg) {
  db.prepare('INSERT INTO log (level, msg) VALUES (?, ?)').run(level, String(msg).slice(0, 2000));
  db.prepare('DELETE FROM log WHERE id < (SELECT MAX(id) - 500 FROM log)').run();
  console.log(`[${level}] ${msg}`);
}

module.exports = { db, get, set, all, log, DEFAULTS, DATA_DIR, MEDIA_DIR, CACHE_DIR };
