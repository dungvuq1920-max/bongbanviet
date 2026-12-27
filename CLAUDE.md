# BongBanViet.com — Claude Project Guide

## Thông tin thương hiệu

| | |
|-|-|
| Website | bongbanviet.com |
| Tên | BÓNG BÀN VIỆT |
| Slogan | Tư Vấn Chuẩn - Hàng Chính Hãng |
| Địa chỉ | 286 Nguyễn Xiển, Thanh Liệt, Hà Nội |
| Hotline / Zalo | 096.1269.386 |
| Facebook | facebook.com/bongbanviet.official |
| Instagram | instagram.com/bongbanviet |
| TikTok | tiktok.com/@bongbanviet |

**Mục đích:** Showcase dụng cụ bóng bàn. Giỏ hàng/thanh toán online có code nhưng đang **ẩn** — khách xem rồi liên hệ Zalo/điện thoại.

---

## Tech Stack thực tế

| Layer | Công nghệ |
|-------|-----------|
| Runtime | Node.js ≥ 20 |
| Web server | Express 4 (`server.js`) |
| Database | SQLite qua `better-sqlite3` (`db.js`) |
| Frontend | Vanilla HTML + CSS + JS, không framework, không build step |
| Motion | GSAP 3.13 (ScrollTrigger, SplitText, Flip) + Lenis, file local trong `vendor/` |
| Upload | Multer · Excel import: ExcelJS |
| Deploy | Railway (nixpacks, `node server.js`) |
| Port | `process.env.PORT \|\| 24680` |

> **Không phải Next.js.** Express phục vụ HTML tĩnh, dữ liệu load qua `fetch()` từ REST API.

---

## Giao diện 2026 (nhánh `redesign-2026`)

Mọi trang storefront mới có `<html data-bbv-shell>`. Khi thấy thuộc tính này, `sendThemedHtml()` chỉ chèn SEO meta,
**không** chèn `light-theme.css`, `GLOBAL_POLISH_CSS`, `storefront.css/js` cũ.

### Cấu trúc thư mục

```
/
├── server.js / db.js / db-seed.json
├── index.html               # Trang chủ (css/front.css + js/home.js): hero canvas mặt bàn phối cảnh + pha bóng, tuyên ngôn chữ sáng theo cuộn,
│                            #   danh mục bento, "Tìm vợt theo lối chơi" (bản đồ Tốc độ × Kiểm soát), băng nổi bật kéo ngang,
│                            #   combo xếp chồng, kiến thức, ghé cửa hàng. Section xếp lớp kiểu "sheet" bo góc trên. /demo → 301 về /
├── danh-muc.html            # MỘT template cho mọi danh mục: /cot-vot.html, /cot-vot/butterfly.html, /combo-vot.html, /do-cu.html
├── san-pham.html            # Chi tiết sản phẩm: /{danh-muc}/{hang}/{slug} hoặc /san-pham.html?id={slug}
├── kien-thuc.html           # Thư viện bài viết (tìm kiếm; danh sách link dựng sẵn từ máy chủ; link cũ #slug tự chuyển)
├── article-pages.js         # Mỗi bài kiến thức một trang /kien-thuc/{tieu-de}.html (mẫu: templates/kien-thuc-bai.html), sitemap, địa chỉ bài
├── scripts/articles-rewrite.js  # Áp dụng bài agent MONEY_HUB viết lại (danh sách scripts/articles/rewrite.json); tự chạy khi deploy, bỏ qua bài đã sửa tay
├── lien-he.html             # Liên hệ + form soạn sẵn tin nhắn Zalo (không lưu server)
├── huong-dan-mua-hang.html  # Các bước mua hàng (rail + bóng chạy theo cuộn), FAQ
├── chinh-sach-doi-tra.html  # Chính sách, mục lục dính + scrollspy
├── admin.html               # Admin mới (shell) — logic ở js/admin.js + js/admin-tools.js, CSS ở css/admin.css
├── admin-don-hang.html      # Module Đơn hàng + Kho + Vận đơn (tách từ admin cũ, nhúng iframe trong admin)
├── chatbot.js               # Chatbot: kho tri thức (SQLite FTS5) + Claude/OpenAI + API /api/chat, /api/admin/chatbot/*
├── image-tools.js           # Chuẩn hoá ảnh sản phẩm (sharp): /api/admin/images/*
├── scripts/pull-production.js # Kéo dữ liệu công khai từ bongbanviet.com về DB local (--apply, có sao lưu)
├── css/
│   ├── bbv.css              # Design system: tokens, header, footer, product card, reveal, view transitions
│   ├── front.css            # Riêng trang chủ
│   ├── home.css / catalog.css / product.css / page.css   # home.css vẫn dùng cho các trang phụ (kien-thuc, lien-he…)
├── js/
│   ├── bbv.js               # Shell dùng chung: header/footer/menu/search, Lenis, hiệu ứng, BBV.card(), cờ checkout
│   ├── home.js / catalog.js / product.js / page.js   # home.js = logic trang chủ mới
│   ├── chat.js              # Khung chat trên web (bbv.js tự tải; chỉ hiện khi admin bật chatbot) + css/chat.css
│   ├── admin.js / admin-tools.js
│   └── storefront.js        # Giỏ hàng/checkout CŨ — đang tắt bằng cờ (giữ code)
├── vendor/                  # gsap.min.js, ScrollTrigger, SplitText, Flip, lenis (không phụ thuộc CDN)
├── images/ (products, banners, brand, optimized)
├── fanpage/                 # App LOCAL (npm run fanpage → :24700, chỉ 127.0.0.1): tự lái page Facebook — Claude Code trên máy
│                            #   (Opus 5.5, effort medium, không cần API key) nghiên cứu web, viết bài, thiết kế ảnh/reel (sharp+ffmpeg),
│                            #   tự duyệt qua kiểm tra, đăng qua Graph API, phân tích & tự chỉnh. Token/DB/media ở fanpage/data (gitignore). Xem fanpage/README.md
├── lichtap/                 # App lịch tập học viên (/lichtap) — dữ liệu lưu máy chủ qua /api/lichtap (cần đăng nhập admin)
└── vandon/                  # Bản vận đơn độc lập cũ (localStorage), serve tại /vandon/
```

### Thêm trang storefront mới
1. Copy `<head>`/scripts từ một trang có sẵn (fonts Archivo + Be Vietnam Pro, `vendor/*`, `bbv.js`).
2. Đặt `<div id="bbv-header" data-overlay></div>` (bỏ `data-overlay` nếu đầu trang nền sáng) và `<div id="bbv-footer"></div>`.
3. Thuộc tính hiệu ứng có sẵn: `data-split` (tiêu đề chữ trồi lên), `data-reveal` / `data-reveal="clip"`,
   `data-parallax="0.2"`, `data-line` (kẻ vạch theo cuộn), `data-magnetic` (nút hút chuột), `data-marquee`, `data-stagger`.
4. Render sản phẩm bằng `BBV.card(product)` rồi `BBV.animateCards(container)`.
5. Đổi CSS/JS → tăng `?v=` trong các trang (production cache 7 ngày).

### API JS dùng chung (`window.BBV`)
`esc, fmtPrice, priceNum, productUrl, catUrl, zaloLink, brandLabel, firstImage, plainText, meters(specs), card(p),
cardSkeletons(n), api(path), observe(), animateCards(el), initSplits(el), refresh(), lenis`

`BBV.meters(specs)` đọc "Tốc độ / Kiểm soát / Độ xoáy" từ specs → thanh đo trên thẻ và bảng tỉ số ở trang chi tiết.

### Thanh toán online: ĐANG ẨN
- Frontend: `window.BBV_CHECKOUT_ENABLED !== true` → `html.no-checkout`, ẩn mọi phần tử `[data-commerce]`, `storefront.js` thoát sớm.
- Backend: `POST /api/storefront/checkout` trả 503 trừ khi `CHECKOUT_ENABLED=1`.
- Bật lại: đặt cả hai cờ. Nút "Thêm vào giỏ" ở `san-pham.html` phát sự kiện `bbv:add-to-cart`.

### Quy tắc chuyển động
- Chỉ animate `transform`/`opacity`/`clip-path`. Tôn trọng `prefers-reduced-motion` (BBV.REDUCED tắt GSAP/Lenis).
- Cuộn ngang ghim chỉ bật ≥ 900px (`gsap.matchMedia`); mobile dùng scroll-snap.
- SplitText dùng `type: 'words', mask: 'words'` — chế độ `lines` làm mất dấu cách tiếng Việt.
- View Transitions xuyên trang: ảnh thẻ sản phẩm có `data-vt`, khi click được gán `view-transition-name: prod-img`
  trùng với ảnh chính ở `san-pham.html`.

---

## Bảo mật (đã áp dụng)
- Static chỉ serve `css/ js/ vendor/ images/` + ảnh ở gốc + HTML qua route. **Không** `express.static(__dirname)`.
- Đã gỡ toàn bộ tính năng thử nghiệm (Douyin, Facebook, TikTok, Telegram tracker, Shopee AI, subtitle, lịch tập…) và API key cũ.
  Repo public: key cũ từng commit phải được thu hồi ở nhà cung cấp.
- Mọi API ghi dữ liệu + `/api/orders`, `/api/price-list`, `/api/admin/*` cần `x-admin-token`. Local dev (`IS_LOCAL_DEV`) được miễn khi gọi từ localhost.
- API key chatbot lưu trong bảng `chatbot_config` (hoặc env `ANTHROPIC_API_KEY` / `OPENAI_API_KEY`), không bao giờ trả về client (chỉ 4 ký tự cuối).
- Bảng giá đại lý: file gốc trong repo là seed, bản ghi thật ở `DATA_DIR/bang_gia_dai_ly.xlsx`.

---

## Logo

`logo_bongbanviet.png` là PNG vuông, logo tròn nền trắng — luôn dùng `border-radius: 50%`.
Bản nhỏ: `/images/optimized/logo-bongbanviet-160.webp`.

---

## Database Schema (SQLite)

### Bảng `products`
```
id, slug, name, category_slug, brand_slug, gear_subcategory,
description, specs (JSON obj), images (JSON arr), featured (0/1),
condition ('new'|'used'), badge, sort_order, price (text),
in_stock (0/1), variants (JSON arr), created_at, updated_at
```

**variants** — mảng object `{name, price, color, color_code, image}`. Khi có variants, giá hiển thị theo variant được chọn, định dạng bằng `fmtPrice()` (dấu chấm ngăn cách hàng nghìn, kiểu Việt Nam).

### Bảng `combos`
```
id, slug, name, level, blade, rubber_fh, rubber_bh,
description, images (JSON arr), badge, sort_order, price, in_stock
```

### Bảng `articles`
```
id, slug, title, excerpt, content, cover_image,
category, tags (JSON arr), published_at, created_at
```

### Bảng `categories`
```
slug, label, description, image, sort_order
```

### Bảng `brands`
```
slug, label, logo, sort_order
```

### Bảng `settings`
```
key, value, updated_at
```
Dùng để lưu URL ảnh banner: key = `banner_{category_slug}`.

---

## API Routes (server.js)

| Method | Path | Mô tả |
|--------|------|-------|
| GET | `/api/products` | Danh sách sản phẩm (query: `category`, `brand`, `featured`, `limit`, `q`) |
| GET | `/api/products/:slug` | Chi tiết 1 sản phẩm |
| POST | `/api/products` | Thêm sản phẩm mới |
| PUT | `/api/products/:id` | Cập nhật sản phẩm |
| DELETE | `/api/products/:id` | Xóa sản phẩm |
| GET | `/api/combos` | Danh sách combo |
| POST | `/api/combos` | Thêm combo |
| PUT | `/api/combos/:id` | Cập nhật combo |
| DELETE | `/api/combos/:id` | Xóa combo |
| GET | `/api/articles` | Danh sách bài viết |
| GET | `/api/articles/:slug` | Chi tiết bài viết |
| POST | `/api/articles` | Thêm bài viết |
| PUT | `/api/articles/:id` | Cập nhật bài viết |
| DELETE | `/api/articles/:id` | Xóa bài viết |
| GET | `/api/categories` | Danh sách categories |
| GET | `/api/brands` | Danh sách brands |
| GET | `/api/settings` | Tất cả settings (banner URLs...) |
| GET | `/api/settings/:key` | 1 setting theo key |
| PUT | `/api/settings/:key` | Cập nhật setting |
| DELETE | `/api/settings/:key` | Xóa setting |
| POST | `/api/settings/:key/upload` | Upload ảnh banner cho key |
| POST | `/api/upload` | Upload ảnh sản phẩm → trả về URL |
| GET | `/api/download-template` | Tải file Excel template import |
| POST | `/api/import-excel` | Import sản phẩm từ file Excel |
| GET | `/api/stats` | Thống kê (số lượng sản phẩm, combo, bài viết) |
| GET/POST/PUT/DELETE | `/api/orders…`, `/api/inventory…` | Đơn hàng, kho (admin) |
| GET/PUT/POST | `/api/price-list` | Bảng giá đại lý (admin) |
| GET | `/api/chat/config` | Chatbot bật/tắt + lời chào (public) |
| POST | `/api/chat` | Hỏi chatbot `{message, history, session}` — 20 câu/10 phút/IP |
| * | `/api/admin/chatbot/{config,test,stats,sync,knowledge,import-url,logs}` | Quản lý chatbot (admin) |
| * | `/api/admin/images/{preview,normalize/:id,revert/:id,status}` | Chuẩn hoá ảnh (admin) |

---

## Danh mục sản phẩm

### Categories (slug → label)
| Slug | Label | Ghi chú |
|------|-------|---------|
| `cot-vot` | Cốt Vợt | Có filter brand |
| `mat-vot` | Mặt Vợt | Có filter brand |
| `bong` | Bóng | — |
| `ban` | Bàn | — |
| `do-thi-dau` | Đồ Thi Đấu | Có subcategory: `giay`, `trang-phuc-phu-kien` |
| `combo-vot` | Combo Vợt | Lưu trong bảng `combos` riêng |
| `do-cu` | Đồ Cũ | `condition = 'used'` |
| `kien-thuc` | Kiến Thức | Lưu trong bảng `articles` riêng, mỗi bài một trang (`article-pages.js`) |

### Brands (áp dụng cho cot-vot và mat-vot)
| Slug | Label |
|------|-------|
| `butterfly` | BUTTERFLY |
| `tibhar` | TIBHAR |
| `unrex` | UNREX |
| `yinhe` | YINHE |
| `khac` | Các Hãng Khác |

---

## Design System 2026

### Ý tưởng
Mặt bàn xanh + vạch trắng + đỏ mặt vợt. Điểm nhấn duy nhất: "pha bóng" ở hero (bóng bay vòng cung qua lưới, chữ trồi lên khi bóng chạm bàn).
Vạch trắng giữa bàn là motif nối các section (khối "Bốn điều chúng tôi giữ" = 4 ô mặt bàn).

### Màu (CSS variables trong `css/bbv.css`)
```css
--table: #1D5FA8   /* xanh mặt bàn */
--deep:  #0E2A4F   /* navy sâu, section tối, footer */
--ink:   #142033   /* chữ chính */
--mute:  #5B6779   /* chữ phụ */
--paper: #EEF2F7   /* nền sáng lạnh */
--rubber:#D62B2B   /* đỏ thương hiệu — CTA, giá */
--rule:  #D5DCE6
```

### Chữ
- Display: **Archivo** giãn rộng (`font-variation-settings: 'wdth' 125`), 800–900 — kiểu bảng tỉ số.
- Body: **Be Vietnam Pro** 400–700.
- Không viết hoa toàn bộ cho nhãn; câu viết hoa chữ đầu (sentence case).

### Quy tắc UI
- Thẻ bo 14–22px, nút dạng pill. Giá: `BBV.fmtPrice()` → "1.700.000₫", "Từ 950.000₫", không có giá → "Liên hệ báo giá".
- Không thêm hiệu ứng trang trí lặp lại cho mọi section; hiệu ứng phải gắn với hành động hoặc nội dung.

---

## Trang Chi Tiết Sản Phẩm (`san-pham.html` + `js/product.js`)
Gallery dính (zoom theo chuột, đổi ảnh crossfade), tên + giá, biến thể (đổi giá/ảnh/specs), bảng tỉ số
Tốc độ/Kiểm soát/Độ xoáy, CTA Zalo kèm tên sản phẩm, bảng thông số, mô tả (tự chuyển dòng emoji/•/ALLCAPS thành h3/ul),
sản phẩm liên quan (cùng hãng, giá gần), JSON-LD Product.

---

## Admin Panel (`admin.html`)

URL: `/admin.html` — router hash `#/products`, `#/chatbot/knowledge`… Trình sửa mở dạng ngăn kéo (Ctrl+S lưu, Esc đóng).

Màn hình: Tổng quan (việc cần làm) · Sản phẩm (lọc theo danh mục/hãng/thiếu dữ liệu, ảnh kéo thả, phiên bản, thông số)
· Combo · Kiến thức · Banner & ảnh bìa · Đơn hàng & kho (iframe `admin-don-hang.html`) · Bảng giá đại lý
· Chatbot (cài đặt, thử trò chuyện, kho tri thức, câu hỏi chưa trả lời) · Chuẩn hoá ảnh · Nhập Excel · Tài khoản.

## Chatbot (`chatbot.js`)
- Chỉ trả lời từ dữ liệu cửa hàng. Kho tri thức tự đồng bộ từ products/combos/articles + 3 trang chính sách
  (lúc khởi động và 3 giây sau mỗi lần sửa). Admin thêm "Hỏi đáp", nhập nguồn từ URL (nhập ở trạng thái tắt, duyệt rồi bật).
- Tìm kiếm FTS5 bỏ dấu, lọc theo giá ("dưới 2 triệu"), danh mục, hãng; không có hàng trong ngân sách → gợi ý giá gần nhất.
- Chưa có API key / quá giới hạn ngày → chế độ tìm kiếm (liệt kê kết quả). Có key → Claude (mặc định `claude-opus-5-5`) hoặc OpenAI.
- Câu bot không trả lời được nằm ở "Câu hỏi của khách" để admin thêm câu trả lời.

## Chuẩn hoá ảnh (`image-tools.js`)
Cắt viền trắng → đặt sản phẩm giữa khung vuông (800–1500px) → logo tròn chìm → WebP. Ảnh mới ở `DATA_DIR/images/products/std/`,
ảnh gốc giữ nguyên, bảng `image_jobs` cho phép hoàn tác từng sản phẩm. Nền ảnh được làm phẳng (loang từ mép qua điểm gần trắng).
- Chạy đồng loạt 1 lần lúc khởi động, đánh dấu bằng key `BATCH_KEY` trong `settings` (đổi key để chạy lại; tắt bằng `IMAGE_AUTO_BATCH=0`).
- Web hiển thị ảnh trên nền phẳng `--imgbg` + `mix-blend-mode: multiply` để nền trắng của ảnh hoà vào nền thẻ.

## Lịch tập (`/lichtap`)
App quản lý học viên/lịch tập/học phí (khôi phục từ bản v2). Dữ liệu vẫn có trong máy (localStorage) nhưng được đồng bộ lên
`DATA_DIR/lichtap-data.json` qua `lichtap/js/server-sync.js`: đăng nhập bằng mật khẩu admin (phiên 30 ngày), bản mới hơn thắng (409 khi ghi bản cũ),
máy chủ giữ 30 bản sao lưu ở `DATA_DIR/lichtap-backups/`. Đồng bộ Google Drive chỉ bật khi có env `GDRIVE_WEB_CLIENT_ID`.

## Pháp lý
Footer có logo "Đã thông báo Bộ Công Thương" (`images/brand/da-thong-bao-bct.webp`) link tới online.gov.vn — bắt buộc khi niêm yết giá.

---

## Deploy & Automation

### Railway
- File `railway.toml`: builder = nixpacks, startCommand = `node server.js`
- Push lên GitHub → Railway tự deploy
- Database SQLite lưu vào `DATA_DIR` (Railway volume) để persist qua deploy
- Nếu Railway stuck QUEUED: tạo empty commit để retrigger (`git commit --allow-empty -m "retrigger"`)

### Auto push GitHub
Lưu ý: hook đẩy `origin main` — khi đang ở nhánh khác (vd. `redesign-2026`) commit vẫn tạo trên nhánh đó nhưng **không** lên production.
`.claude/settings.json` có Stop hook: mỗi khi session Claude kết thúc, tự động:
1. `git add -A`
2. Nếu có thay đổi: `git commit -m "Auto-save: {timestamp}"` + `git push origin main`

### Server tự-heal EADDRINUSE
`server.js` bắt sự kiện `EADDRINUSE` → dùng `netstat + taskkill` kill process cũ → retry sau 500ms. Không cần tắt tay khi restart.

---

## Development Commands

```bash
npm start       # Chạy server tại localhost:24680
npm run dev     # Như trên
```

Đồng bộ dữ liệu thật từ production về local: `node scripts/pull-production.js` (xem trước) → `--apply`.

Sau khi chạy:
- Website: http://localhost:24680/
- Admin: http://localhost:24680/admin.html

---

## SEO & Metadata

- Mỗi trang có `<title>` và `<meta description>` riêng
- Title format: `{Tên trang} | BÓNG BÀN VIỆT`
- Description tiếng Việt ~150 ký tự, có slogan "Tư Vấn Chuẩn - Hàng Chính Hãng"
- Canonical: `https://bongbanviet.com`

---

## Tone & Voice

- Chuyên nghiệp nhưng gần gũi, tập trung vào đam mê bóng bàn
- Ngắn gọn, súc tích — không dài dòng
- Dùng "chúng tôi" (không phải "mình" hay "tôi")
- Toàn bộ nội dung **tiếng Việt**
