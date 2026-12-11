# Fanpage tự động — BÓNG BÀN VIỆT

App chạy trên máy để quản lý page facebook.com/bongbanviet.official từ đầu đến cuối:
nghiên cứu tin tức → viết bài → thiết kế ảnh / dựng reel → kiểm tra → đăng theo lịch → đọc số liệu → tự điều chỉnh.

Nguồn nội dung:
- dữ liệu thật của bongbanviet.com (sản phẩm, combo, bài kiến thức);
- ý tưởng Claude nghiên cứu trên web mỗi tuần (tin thi đấu, sản phẩm mới, kỹ thuật), luôn kèm nguồn;
- ảnh và video thật bạn bỏ vào kho.

App đăng bài qua Graph API chính thức của Facebook, không bấm tay trên giao diện web.

## Chạy app

```
npm run fanpage
```
Lệnh này mở app tại http://localhost:24700. Trên Windows bạn cũng có thể nhấp đúp `fanpage/start-fanpage.bat`,
hoặc bật **Tự lái → Tự chạy khi mở máy** để app tự chạy ẩn mỗi khi đăng nhập Windows
(tạo file `BBV-Fanpage.vbs` trong thư mục Startup; tắt công tắc là xoá file).

App chỉ nhận kết nối từ chính máy này (127.0.0.1). Token, bài viết, ảnh/video, ý tưởng và báo cáo nằm ở `fanpage/data/` (gitignore).

**App chỉ làm việc khi máy bật và app đang chạy.** Máy tắt quá 6 tiếng thì bài lỡ giờ được dời sang khung trống kế tiếp.

## Claude — không cần API key

Mặc định app dùng **Claude Code đã cài trên máy** (`~/.local/bin/claude.exe`), tức tài khoản Claude bạn đang đăng nhập.
Model và mức suy nghĩ chọn ở Cài đặt → Kết nối (mặc định **Claude Opus 5.5, effort medium**).
App gọi `claude -p` ở thư mục tạm ngoài repo (không kích hoạt hook git của dự án):
- viết bài: không công cụ, trả JSON theo schema;
- nghiên cứu: chỉ cho phép `WebSearch`, `WebFetch`.

Vẫn có thể dùng API key Anthropic (Cài đặt → Kết nối → "API key").

## Thiết lập lần đầu

1. **Cài đặt → Kết nối Facebook Page:** tạo ứng dụng Facebook (App ID + Secret), lấy token người dùng ở Graph API Explorer
   (tích thêm `pages_manage_metadata` nếu muốn app sửa thông tin page), dán vào app, chọn page.
2. **Kho ảnh/video:** thêm ảnh/video thật của cửa hàng. Bài "Cộng đồng" chỉ viết khi có ảnh thật chủ đề Cộng đồng/Cửa hàng.
3. **Tự lái & nghiên cứu:** bật **Chế độ tự lái hoàn toàn**.
4. **Tối ưu Page:** bấm "Kiểm tra page", áp dụng các đề xuất, tải ảnh bìa thương hiệu.

## Tự lái làm gì

Mỗi phút app chạy một lượt:
- Đồng bộ dữ liệu web (6 giờ/lần).
- Đăng bài đã duyệt khi tới giờ; link web ở bình luận đầu, có mã utm.
- Viết bài cho khung giờ trống trong N ngày tới (mỗi lượt 1 bài), theo tỷ lệ chủ đề
  Kiến thức / Review / Tin tức & xu hướng / Cộng đồng / Khuyến mãi, có tính **khung giờ**:
  - sáng (trước 11h, mặc định 8:30): ưu tiên tin mới và mẹo kỹ thuật ngắn, bài viết gọn 4–6 dòng, không xếp reel;
  - trưa: kiến thức, cộng đồng;
  - tối (mặc định 19:30): review sản phẩm, reel, ưu đãi, bài phân tích sâu.
  Hai bài cùng ngày tránh trùng chuyên mục. Đăng 2 bài/ngày thì nghiên cứu web chạy 3,5 ngày/lần (hoặc sớm hơn khi hết ý tưởng).
- **Viết trước 7 ngày** (Lịch & tự động → Chuẩn bị trước). Riêng **tin nóng** (giải trong nước, giải quốc tế — hết thời sự ≤ 14 ngày)
  không viết trước: mỗi sáng app quét tin giải đấu; có tin mới thì viết ngay và **chèn vào khung sớm nhất** (còn ≥ 45 phút),
  bài đang ở khung đó dời sang khung trống kế tiếp. Ý tưởng trùng sự kiện với bài đã/sắp đăng trong 21 ngày bị bỏ qua.

## Bot Telegram

Cài đặt → Kết nối → **Bot Telegram**: tạo bot ở @BotFather (`/newbot`), dán token, bấm Start với bot rồi bấm **Liên kết**.
- Báo ngay: đăng xong (kèm link), đăng lỗi, bài bị giữ lại chờ duyệt, tin nóng được chèn lịch, nghiên cứu xong.
- Báo cáo cuối ngày (mặc định 21:00): bài đã đăng + tiếp cận/cảm xúc/bình luận, bài còn lại, lịch ngày mai, việc cần xem.
- Lệnh: `/homnay` `/lich` `/cho` `/tamdung` `/chay`. Bot chỉ trả lời đúng tài khoản đã liên kết; token chỉ lưu trên máy.
- **Thiết kế** (`lib/creative.js`, sharp + ffmpeg): bài thiếu ảnh thật có ảnh 1080×1350 theo màu thương hiệu
  (ảnh sản phẩm thật + chữ Claude viết); mỗi tuần dựng vài **reel hoạt cảnh** 1080×1920 ~14 giây từ ảnh sản phẩm.
  Ảnh/video thật trong kho luôn được ưu tiên, không bị thay.
- **Kiểm tra trước khi tự duyệt:** giá trong bài phải khớp web, không nhãn ngoặc vuông, không "tốt nhất/số 1/rẻ nhất"
  (thứ hạng có thật như "hạt giống số 1", "số 1 thế giới" không tính; số hotline không bị coi là giá), không viết theo mẫu.
- **Claude tự sửa** (Lịch & tự động → "Claude tự sửa bài bị giữ lại", mặc định bật): bài không qua kiểm tra được Claude viết lại
  đúng chỗ lỗi (giữ ý và dữ kiện), kiểm tra lại, tối đa 2 vòng; đạt thì tự duyệt, không đạt thì giữ ở Hàng chờ và báo Telegram.
  Bài đang bị giữ cũng được tự sửa dần (mỗi phút 1 bài). Trên thẻ bài có nút **Claude tự sửa** để chạy ngay.
- **Nghiên cứu** (`lib/brain.js`, mỗi tuần): Claude tìm tư liệu trên web theo **kế hoạch nội dung** (`lib/topics.js`),
  lưu ý tưởng có dữ kiện + URL nguồn + sản phẩm liên quan.

## Kế hoạch nội dung (`lib/topics.js`)

10 mảng: Kỹ thuật · Chiến thuật · Quá trình phát triển · Trận kinh điển · Vận động viên · Giải trong nước · Giải quốc tế ·
Trang thiết bị thi đấu · Sản phẩm mới · Đánh giá chi tiết. Mỗi mảng ghi rõ cần tìm gì, nguồn được dùng và cách lấy ảnh thật.
Mỗi đợt nghiên cứu chọn khoảng 6 mảng, ưu tiên mảng đang thiếu ý tưởng. Mức ưu tiên (Tắt/Ít/Vừa/Nhiều) chỉnh ở **Tự lái → Kế hoạch nội dung**.

- **Nguồn:** chỉ nguồn chính thống: ITTF, WTT, ATTU, Liên đoàn Bóng bàn Việt Nam, Cục TDTT, báo chính thống, trang hãng.
  App tự loại URL mạng xã hội, diễn đàn, Wikipedia và sàn bán lẻ. Bài dựa trên nghiên cứu luôn có dòng "Nguồn: …" do app tự thêm.
- **Ảnh thật** (`lib/images.js`): app không dùng ảnh AI và không tải lại ảnh báo chí. Ảnh/video cửa hàng tự chụp luôn được ưu tiên.
  - **Album sản phẩm:** nhiều ảnh của cùng sản phẩm (hoặc mỗi sản phẩm một ảnh khi bài so sánh) lấy từ bongbanviet.com.
  - **Wikimedia Commons:** bài tay vợt, trận kinh điển, lịch sử. Chỉ lấy ảnh có giấy phép dùng thương mại (CC BY, CC BY-SA, CC0, phạm vi công cộng),
    không lấy ảnh có ghi chú hạn chế. Cuối bài tự ghi "Ảnh tư liệu: tác giả / Wikimedia Commons (giấy phép)". Ảnh được lưu vào Kho media (nguồn `licensed`).
  - **Trang hãng:** bài sản phẩm mới/dụng cụ có nguồn là trang chính thức của hãng thì lấy ảnh đại diện của trang đó, ghi "Ảnh: <hãng>" (nguồn `brand`).
  - **Sơ đồ mặt bàn:** bài kỹ thuật/chiến thuật chưa có ảnh thật: Claude mô tả đường bóng, di chuyển, vùng đánh; app vẽ sơ đồ 1080×1350.
  - Tin giải đấu: đăng kèm link bài gốc (định dạng "link nguồn"), Facebook hiện ảnh của chính nguồn.
- **Phân tích** (mỗi tuần): đọc số liệu bài đã đăng, viết báo cáo; khi có ≥ 6 bài có số liệu thì tự chỉnh tỷ lệ chủ đề
  (giới hạn, khuyến mãi ≤ 15%), số reel/tuần; ≥ 10 bài thì chỉnh cả giờ đăng. Bài học rút ra được đưa vào brief cho bài sau.
- Số liệu bài đã đăng cập nhật 3 giờ/lần.

Khi token hết hạn hoặc bị thu hồi, app tự tạm dừng đăng và ghi vào Nhật ký.

## Luôn chạy (Windows)
- Tác vụ Task Scheduler **BBV-Fanpage**: chạy khi đăng nhập Windows và kiểm tra mỗi 5 phút. App tắt/lỗi sẽ tự mở lại (bản thừa tự thoát vì cổng 24700 đã dùng).
- Script: `data/keepalive.vbs` (chạy ẩn), đầu ra ghi vào `data/server.log` (tự xoá khi > 5 MB). Bật/tắt ở Tự lái → "Luôn chạy".
- Mỗi phút app ghi `last_alive`; lần khởi động sau nếu app đã tắt > 10 phút sẽ ghi nhật ký và báo Telegram.
- Không chạy app bằng khung xem trước của Claude (Claude tự tắt nó khi phiên rảnh). `.claude/launch.json` chỉ gắn vào app đang chạy.
- Áp dụng code mới: tắt tiến trình node `fanpage/server.js`, tác vụ sẽ mở lại trong ≤ 5 phút (hoặc chạy `Start-ScheduledTask BBV-Fanpage`).
- Máy ngủ/gập máy thì không đăng được: đã đặt "không bao giờ ngủ"; bài lỡ giờ < 6 tiếng được đăng bù, quá 6 tiếng thì dời sang khung kế tiếp.

## Hẹn giờ sẵn trên Facebook
- Bài đã duyệt (20 phút → 28 ngày tới) được đặt lịch ngay trên page (`scheduled_publish_time`): tới giờ Facebook tự đăng, máy tắt/mất mạng cũng không sao. Bật/tắt: Cài đặt → Lịch & tự động → "Hẹn giờ sẵn trên Facebook".
- App giữ hai lịch khớp nhau (`syncNative` trong `lib/scheduler.js`): sửa nội dung/ảnh/giờ, bỏ duyệt, xoá, tạm dừng → huỷ lịch cũ trên Facebook và đặt lại. "Đăng ngay" huỷ lịch hẹn trước để không đăng 2 lần.
- Khi app chạy lại sau giờ đăng: kiểm tra bài đã lên, thêm bình luận link (nếu bật), cập nhật link bài, báo Telegram. Bài hẹn bị xoá trong Meta Business Suite → đánh dấu lỗi.
- Instagram không có hẹn giờ qua API → bài IG vẫn cần app chạy lúc đăng.

## Bàn tin tức (`lib/newsdesk.js`)
- Bài Tin tức chỉ được hẹn giờ/đăng sau khi Claude kiểm tra lại nguồn trên web trong N giờ trước giờ đăng (mặc định 3): còn đúng → hẹn giờ; có diễn biến mới → sửa bài (qua kiểm tra) rồi hẹn; tin đã cũ → bỏ bài, báo Telegram. Lỗi công cụ thì vẫn đăng bản đã duyệt.
- Khung tin trong ngày (mặc định 12:00): trong N giờ trước giờ đăng, quét tin mới (nếu lần quét cuối > 4 giờ) rồi viết bài từ tin mới nhất, không trùng; không có tin thì để trống. Khung này không tính vào "tối đa bài/ngày" và tin nóng ưu tiên vào khung này thay vì đẩy bài thường.

## Agent kiểm duyệt + điều phối
- `lib/auditor.js` — 06:00 mỗi ngày (bật/tắt: `audit_enabled`). Claude soát bài sắp đăng 3 ngày tới và đã đăng 7 ngày qua: mở lại nguồn, **xem chính ảnh sẽ hiện trên Facebook** (Read), đối chiếu giá/thông số với web, bài trùng, tin lỗi thời.
  - Chưa đăng: sửa chữ (qua kiểm tra tự động) / thiết kế lại ảnh → lịch trên Facebook tự cập nhật. Không cứu được → bỏ bài, viết bài thay cho đúng khung.
  - Đã đăng (`audit_fix_published`): lỗi chữ → sửa thẳng trên Facebook; ảnh/nội dung sai nặng + mới < 48 giờ + gần như chưa tương tác → xoá và đăng lại; còn lại chỉ báo Telegram.
  - Chạy tay: `POST /api/audit/run`, một bài: `POST /api/posts/:id/audit`, lịch sử: `GET /api/audit`.
- `lib/supervisor.js` — 15 phút/lần (`supervisor_enabled`): bài kẹt "đang đăng", bài lỗi (mất lịch hẹn, lỗi ảnh) → thiết kế lại ảnh / dời sang khung trống, tối đa 3 lần; báo Telegram khi kho bài 48 giờ tới thiếu, Claude lỗi lặp lại, token sắp hết quyền đọc dữ liệu, app/IG bị tạm dừng. Không xoá bài, không đổi cài đặt bảo mật.

## Reel mỗi ngày (`lib/reels.js` + `reels/kit`)
- Giờ: ngày thường `reel_time` 07:15 (giờ đi làm), T7/CN `reel_time_weekend` 09:30; dựng trước `reel_days_ahead` ngày, riêng reel tin (T6, T7) chỉ dựng khi còn ≤ 20 giờ.
- Đề tài theo thứ: T2 review mặt vợt · T3 VĐV · T4 lối đánh · T5 review cốt · T6 bản tin giải · T7 tài năng trẻ/bóng bàn VN · CN hiểu lầm thường gặp. Không ghi giá, không kêu gọi mua.
- Quy trình: Claude viết kịch bản (WebSearch/WebFetch, thông số đọc từ dữ liệu web) → kiểm tra kịch bản → ảnh sản phẩm từ web; ảnh VĐV chỉ từ Wikimedia Commons có giấy phép tự do, tin/hồ sơ chỉ ảnh ≤ `reel_photo_max_age` năm (tin lịch sử: ảnh gần năm sự kiện), Claude xem ảnh để chọn đúng người và cắt khung; không có ảnh đạt → cảnh chạy đồ hoạ → `reels/kit/build.js` (HyperFrames) → `hyperframes check --safe-zone reels` (chữ tràn → Claude rút gọn) → render → nhạc CC0 (`reels/kit/music`, −16 LUFS) → bài reel `slot_kind='reel'` đã duyệt → hẹn giờ trên Facebook → agent kiểm duyệt soát ngay.
- Dự án dựng nằm ở `data/reels/`. Chạy tay: `POST /api/reels/run`, trạng thái `GET /api/reels`.
- Kiểm duyệt reel: xem 1 khung hình mỗi cảnh + chữ từng cảnh. Lỗi trong video → Claude sửa kịch bản (`reels.fixScript`) và dựng lại, rồi soát lại 1 lần; không cứu được → bỏ reel, bộ dựng làm reel mới cho khung đó (`reels.remake`). Reel đã đăng sai video, < 48 giờ, ≤ 3 tương tác → sửa video, gỡ bản cũ, đăng lại.
- Điều phối với reel: không bao giờ đổi reel thành ảnh; file hỏng → dựng lại từ kịch bản; báo khi khung reel còn < 4 giờ mà chưa có reel; soát reel đã đăng 3 ngày (Facebook xử lý lỗi → đăng lại; trùng bản quyền → báo).
- Telegram: mặc định chỉ báo ngay việc cần bạn (`notify(text, true)`); việc app tự xử lý nằm trong báo cáo cuối ngày, bật `tg_alerts_all` để báo ngay tất cả.
