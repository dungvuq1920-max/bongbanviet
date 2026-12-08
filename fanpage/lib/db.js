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

CREATE TABLE IF NOT EXISTS log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT DEFAULT (datetime('now')),
  level TEXT, msg TEXT
);
`);

const DEFAULTS = {
  page_id: '', page_token: '', graph_version: 'v24.0',
  page_name: '', page_picture: '', page_link: '',
  app_id: '', app_secret: '',     // ứng dụng Facebook — để đổi token sang dài hạn và kiểm tra hạn token
  anthropic_key: '', claude_model: 'claude-opus-5-5',
  writer_engine: 'auto',          // auto | claude-code (tài khoản Claude trên máy, không cần API key) | api
  claude_cli_path: '',            // để trống = tự tìm claude trong ~/.local/bin
  site_url: 'https://bongbanviet.com',
  post_times: '19:30',            // giờ đăng mỗi ngày, cách nhau bằng dấu phẩy
  post_days: '1,2,3,4,5,6,0',     // 0 = Chủ nhật
  lead_days: '3',                 // chuẩn bị bài trước bao nhiêu ngày
  max_per_day: '2',
  reels_per_week: '3',
  mix_kien_thuc: '40', mix_review: '30', mix_cong_dong: '20', mix_khuyen_mai: '10',
  auto_generate: '1',
  auto_approve: '0',
  paused: '1',                    // mặc định TẠM DỪNG đăng cho tới khi bạn bật
  link_in_comment: '1',
  base_hashtags: '#bongbanviet #bongban',
  promo_text: '',                 // khuyến mãi đang chạy — trống = không viết bài khuyến mãi
  extra_rules: '',
};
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
