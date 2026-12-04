# Fanpage tự động — BÓNG BÀN VIỆT

App chạy trên máy để viết bài và đăng lên page facebook.com/bongbanviet.official.

App lấy nội dung từ hai nguồn:
- dữ liệu thật của bongbanviet.com (sản phẩm, combo, bài kiến thức);
- ảnh và video thật bạn bỏ vào kho.

Claude viết bài theo tỷ lệ nội dung. App đăng bài qua Graph API chính thức của Facebook, không bấm tay trên giao diện web.

## Chạy app

```
npm run fanpage
```
Lệnh này mở app tại http://localhost:24700. Trên Windows bạn cũng có thể nhấp đúp `fanpage/start-fanpage.bat`.

App chỉ nhận kết nối từ chính máy này (127.0.0.1). Token, API key, bài viết và ảnh/video nằm ở `fanpage/data/`. Thư mục này đã gitignore, không lên GitHub.

**App chỉ đăng khi máy bật và app đang chạy.** Nếu máy tắt quá 6 tiếng, bài lỡ giờ sẽ được dời sang khung giờ trống tiếp theo, không đăng muộn.

## Thiết lập lần đầu

1. **Cài đặt → Facebook Page:** làm theo 4 bước trong app để lấy Page ID và Page access token, rồi bấm "Kiểm tra kết nối".
2. **Cài đặt → Claude:** dán API key từ console.anthropic.com. Chưa có key thì app không tự viết bài; bạn vẫn bấm "Viết bài mới" được, nhưng bài được viết theo mẫu có sẵn.
3. **Kho ảnh/video:** thêm 20–30 ảnh hoặc video thật. Với mỗi file, gắn sản phẩm, chủ đề và ghi chú:
   - Video dọc 9:16, dài 5–60 giây sẽ được đăng thành Reel.
   - Bài "Cộng đồng" chỉ được viết khi có ảnh thật thuộc chủ đề Cộng đồng hoặc Cửa hàng.
4. **Duyệt bài:** xem các bài trong Hàng chờ và bấm Duyệt. Sau đó vào Cài đặt, bật **Tự đăng**.
5. Sau vài tuần, nếu hài lòng với chất lượng, có thể bật **Tự duyệt** để app chạy hoàn toàn tự động.

## Cách app chạy

Mỗi phút app kiểm tra một lần:
- Đồng bộ dữ liệu web, 6 giờ một lần.
- Đăng các bài đã duyệt khi tới giờ.
- Viết bài cho các khung giờ trống trong N ngày tới, mỗi lần 1 bài.
- Cập nhật tương tác và tiếp cận của bài đã đăng, 3 giờ một lần.

Cách chọn nội dung:
- **Chủ đề bài:** chọn theo phần thiếu nhiều nhất so với tỷ lệ mục tiêu (40/30/20/10) trong 20 bài gần nhất.
- **Sản phẩm:** không nhắc lại cùng sản phẩm trong 30 ngày, cùng bài kiến thức trong 120 ngày. Ưu tiên sản phẩm đã có ảnh thật trong kho.
- **Ràng buộc nội dung:** Claude chỉ dùng dữ kiện có trong dữ liệu, không bịa giá, khuyến mãi hay khách hàng.
- **Bài khuyến mãi:** chỉ viết khi ô "Khuyến mãi đang chạy" trong Cài đặt có nội dung.
- **Link website:** đặt ở bình luận đầu, có gắn mã utm để đo lượng khách từ Facebook sang web.

Khi token hết hạn hoặc bị thu hồi, app tự tạm dừng đăng và ghi lại vào Nhật ký.
