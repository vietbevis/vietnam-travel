# 07. Nạp ví online (VNPay / ZaloPay)

Cập nhật 30/11/2026. Khách tự nạp từ trang “Thẻ của tôi”. Cổng xác nhận thu tiền thì server chuẩn bị credit; chỉ biên nhận chip hợp lệ mới tăng số dư.

Hướng dẫn Sandbox đầy đủ, gồm lệnh ngrok/proxy, dữ liệu thẻ thử, thanh toán tour và ma trận mất callback: [SANDBOX_PAYMENTS](../SANDBOX_PAYMENTS.md). Kết quả tự động và phần chưa nghiệm thu: [báo cáo](../SANDBOX_PAYMENTS_REPORT.md).

## Điều kiện

- Hoàn tất [04 đăng nhập bằng thẻ](04-khach-dang-nhap-bang-the.md) và [05 Thẻ của tôi](05-trang-the-cua-toi.md); đúng thẻ khách đang active/current.
- Website, đăng nhập và Agent vẫn dùng localhost:3002. DOMAIN_CALLBACK là origin HTTPS ngrok; không đổi DOMAIN_WEBSITE thành ngrok.
- Giữ key merchant đã điền trong .env. Mở callback proxy cổng 3004 rồi cho ngrok trỏ vào proxy theo hướng dẫn Sandbox. Không cần mở bản thứ hai nếu các tiến trình hỗ trợ còn chạy.
- VNPay đăng ký GET /payment/vnpay/ipn, dùng chung tour và nạp ví. ZaloPay callback nạp là POST /card-api/topup-zalopay-result; request tạo thanh toán tự gửi callback_url công khai.
- Tối thiểu 10.000 đ; số dư + các khoản chờ + khoản mới không vượt 50.000.000 đ. Mỗi thẻ chỉ một khoản nạp online đang dở; giữ nguyên chặn này.

## Thử nạp và đồng bộ

1. Trên localhost, đăng nhập khách và mở /account/card. Ghi lại số dư hệ thống, số dư chip và lịch sử giao dịch. Admin mở chuông thông báo bằng phiên localhost riêng.
2. Nhập 100.000 đ, chọn VNPay hoặc ZaloPay, bấm Nạp tiền. Server tạo Tx awaiting-payment và lưu reference trong payment-attempts trước khi gửi yêu cầu tới cổng.
3. Hoàn tất thanh toán bằng tài khoản/thẻ Sandbox chính thức trong hướng dẫn liên kết ở trên.
4. Server nhận VNPay IPN hoặc ZaloPay callback đã ký. Giao dịch chuyển pending-card; số dư chưa tăng. Admin nhận thông báo cổng đã thu tiền đúng một lần.
5. VNPay Return về /card-api/topup-vnpay-result rồi chuyển tới /account/card/return; ZaloPay redirect trực tiếp về /account/card/return. Return chỉ điều hướng, không phải bằng chứng thu tiền.
6. Từ trang quay về, bấm về thẻ. Giữ đúng thẻ trong Agent, nhập PIN và đồng bộ theo [09](09-ghi-ve-len-the-dong-bo.md). Credit đi qua pending-card → sent → done bằng biên nhận chip; khi hoàn tất số dư tăng 100.000 đ và counter tăng một lần.
7. Đọc thẻ lại, reload trang thẻ/Return, kiểm tra lịch sử và chuông Admin: không có lần cộng tiền, credit hoặc thông báo thanh toán thứ hai.
8. Hoàn tất khoản trước rồi thử cổng còn lại. Không tạo nhiều khoản song song để vượt chặn.

## Ca lỗi cần kiểm tra

| Tình huống | Kết quả |
|---|---|
| Dưới 10.000 / vượt hạn mức | Từ chối trước cổng; không phát sinh khoản thu |
| Còn khoản nạp online đang dở | 409 TOPUP_IN_PROGRESS; không tạo khoản thứ hai |
| Timeout lúc tạo giao dịch | Giữ identity và trạng thái chưa xác định để query/callback muộn; không coi timeout là chắc chắn thất bại |
| Cổng xác nhận thất bại | Không credit; khoản chờ chuyển failed theo bằng chứng cổng |
| Khách đóng tab trước khi trả tiền | Không tự ghi nhận thành công; khoản chờ cũ thôi chặn sau khoảng 20 phút |
| Khách đã trả tiền rồi đóng tab | Callback hoặc worker query vẫn xử lý; không phụ thuộc khách quay lại |
| Callback chậm/mất | Worker query lần đầu sau khoảng 2 phút, rồi khoảng 5 phút/lần; có CLI tra cứu trong hướng dẫn Sandbox |
| Callback lặp | ACK, không nhân Tx, credit, audit chuyển trạng thái hoặc sự kiện thanh toán |
| Sai MAC/chữ ký/merchant/amount/reference | Không ghi nhận tiền; trả mã lỗi callback/IPN |
| Tiền về sau khi khoản đã hết hạn | Khi thẻ/hạn mức còn phù hợp thì chờ ghi thẻ; nếu không thể áp dụng an toàn thì giữ reconciliation |
| Thẻ khóa/thu hồi/ví đầy hoặc cổng báo mâu thuẫn | Giữ nghĩa vụ reconciliation; không tự ghi chip, tự hoàn tiền hay cho phép bỏ qua bảo vệ |
| Không cắm thẻ / cắm thẻ khác / phiên hết hạn | Quay lại đúng thẻ và đăng nhập để đồng bộ; không thanh toán lại để bù |
| Nhiều reference cùng thu cho một yêu cầu nạp | Khoản thu thêm được giữ để đối soát, không tạo credit lần hai |

“Chờ ghi thẻ” khác “Hoàn tất”. Callback thành công chưa chứng minh chip đã tăng tiền. Nếu cổng đã trừ tiền nhưng website chưa cập nhật, dùng reference để tra cứu trước khi thử nạp lại.

## Checklist nghiệm thu thực tế

- [ ] VNPay và ZaloPay đều nạp được bằng Sandbox, callback thực sự tới ngrok.
- [ ] Số dư chỉ tăng sau đồng bộ và receipt; không tăng khi mới nhận callback.
- [ ] Đóng browser sau thanh toán vẫn ghi nhận khoản nạp; mở lại đồng bộ được.
- [ ] Tắt ngrok lúc thử để kiểm tra worker query; bật lại callback retry không nhân tiền.
- [ ] Replay callback từ ngrok inspector không nhân credit/thông báo.
- [ ] Thử hạn mức, khoản đang dở, thẻ không khả dụng và reconciliation.
- [ ] Xác nhận chuông Admin cập nhật qua Socket.IO ở localhost.
- [ ] Chỉ nghiệm thu thẻ vật lý sau khi đã đọc lại chip thật.

## Liên quan

[06 Tiền mặt](06-nap-tien-mat-tai-quay.md) | [09 Đồng bộ](09-ghi-ve-len-the-dong-bo.md) | [16 Đối soát](16-dong-bo-doi-soat-bien-nhan.md) | [92 Sự cố](92-han-che-va-xu-ly-su-co.md)
