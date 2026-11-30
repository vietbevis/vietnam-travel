# G5 bổ sung mạng xã hội và chuyển khoản

Yêu cầu đã được chủ dự án giao triển khai trong phạm vi G5; chưa commit/push/G6.

- [x] Kiểm thử trước: lưu/đọc 5 URL, thông tin ngân hàng, QR giữ/thay/xóa và URL không an toàn; MoMo không được tạo mới.
- [x] Mở rộng model, validation, multipart và form website bằng cơ chế form/ảnh hiện có. Instagram là mục “ins”.
- [x] Client hiển thị đúng 5 nền tảng; URL trống không dẫn tới `#`. Thông tin ngân hàng hiện ở giỏ hàng và đơn chuyển khoản thuộc khách, không tự xác nhận thanh toán.
- [x] Loại MoMo khỏi phương thức đang hỗ trợ; giữ dữ liệu và nhãn tra cứu lịch sử.
- [x] Chạy hồi quy, trình duyệt máy tính/điện thoại trên fixture riêng; cập nhật báo cáo và bước nghiệm thu.

Bằng chứng: 294 unit +480 Mongo integration =774 PASS,0 FAIL,0 SKIP; Pug76. Browser6 nhóm mới +18 nhóm G5 +342 viewport checks PASS. Log `.superpowers/g31/g5-website-verified-run-kLA6G6/`, `.superpowers/g5-website/`, báo cáo G5. Provider mocked, native input fallback, viewport mobile; không xác nhận QR/chuyển tiền/thiết bị vật lý thật. Chờ chủ dự án nghiệm thu, không commit/push/G6.

Thông tin thật do Admin nhập. Số tài khoản là chuỗi để giữ số 0 đầu. QR là ảnh Admin tải lên (không gọi dịch vụ QR bên ngoài). Thiếu thông tin nhận tiền thì hướng dẫn liên hệ nhân viên, không bịa dữ liệu. Giữ nguyên bảo mật thẻ và quy trình nhân viên xác nhận tiền thực nhận.
