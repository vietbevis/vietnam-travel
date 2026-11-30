# Sandbox callbacks and reconciliation

Phạm vi được chủ dự án yêu cầu: hoàn thiện VNPay/ZaloPay cho tour và nạp ví, giữ localhost cho trình duyệt và ngrok cho máy chủ cổng. Thực hiện trực tiếp trong checkout hiện tại, không commit/push, không sửa `.env`, không đổi dependencies hay dữ liệu demo.

Thiết kế: Return URL chỉ điều hướng về `DOMAIN_WEBSITE`; callback dùng `DOMAIN_CALLBACK` (fallback website để tương thích cấu hình cũ). VNPay có GET `/payment/vnpay/ipn`, ACK JSON chuẩn. Lưu PaymentAttempt trước khi gọi cổng, gồm reference, số tiền, target, thời gian tạo và trạng thái, không lưu key/MAC/payload. ZaloPay giữ hai callback đang có, truyền callback_url riêng khi tạo thanh toán. Callback xác minh chữ ký, merchant, reference và amount. Kết quả query đi qua cùng settlement với callback. Thành công đến sau thất bại/hết hạn được xử lý an toàn; tiền không thể áp dụng giữ `reconciliation`. Topup không cộng trực tiếp server/chip: vẫn `pending-card` rồi APDU/receipt hiện có. Outbox Admin hiện có chịu trách nhiệm thông báo bền vững.

Lựa chọn: dùng worker tra cứu định kỳ + CLI tra cứu theo reference, thay vì phụ thuộc khách quay lại Return URL hoặc chỉ đối soát thủ công trên portal. Worker dùng timeout, retry có khoảng nghỉ, không biến lỗi mạng/missing callback thành thành công. Giao dịch chưa có kết luận cuối cùng tiếp tục theo dõi đến 48h, sau đó báo cần đối soát thủ công; CLI vẫn dùng được. Các giao dịch legacy không có metadata chỉ tiếp nhận callback ký hợp lệ, không bịa ngày tạo để query.

## Task 1: Helpers và metadata
- [x] RED: test origin tách biệt, GMT+7, query request/response signatures, sai amount và timeout.
- [x] GREEN: cập nhật helpers VNPay/ZaloPay; thêm PaymentAttempt có unique gateway/reference; khóa Order trong transaction để tái dùng target đang pending.

## Task 2: Settlement và callback
- [x] RED: integration HTTP IPN tour/topup, return không ghi, callback trễ/lặp/đồng thời, thất bại rồi success, rollback, giữ chip/spend/notification một lần.
- [x] GREEN: service chung, routes độc lập auth/presentation, tạo attempt trước provider; worker/query CLI dùng cùng settlement.

## Task 3: Handoff
- [x] Chạy unit + integration serial trên loopback DB riêng; kiểm tra Socket.IO thật với fixture: 300 Node/Agent + 493 integration PASS, không skip.
- [x] Kiểm tra cấu hình và kết nối Sandbox/ngrok không thu tiền; live checkout NOT_RUN, bàn giao owner.
- [x] Cập nhật `.env.example`, hướng dẫn Sandbox và báo cáo PASS/NOT_RUN. Hash `.env` không đổi và không tracked. Xem `docs/SANDBOX_PAYMENTS_REPORT.md`.

## Review focus
Đóng trình duyệt không chặn settlement; không có callback thì query. Sai chữ ký/amount/merchant không ghi. Retry sau commit nhưng trước ACK không nhân tiền/thông báo. Đơn huỷ hoặc thanh toán hai lần giữ nghĩa vụ đối soát. Topup paid chưa có nghĩa chip đã tăng tiền. Không đưa payload/secret vào log hoặc CLI output.
