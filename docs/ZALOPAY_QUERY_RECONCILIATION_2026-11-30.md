# ZaloPay: sửa query và khôi phục giao dịch Visa thực tế

Ngày 30/11/2026, giờ Việt Nam. Phạm vi: hai reference owner cung cấp, API Query Order, callback URL và ngrok. Không tạo thêm giao dịch thanh toán; không gọi `/v2/create` ra cổng trong lần sửa này; không đổi `.env`, key, VNPay, ngrok hoặc nghiệp vụ khác. Không tự update `paid` trong MongoDB.

## Nguyên nhân query đã xác nhận bằng API thật

Code cũ lấy AppID từ `.env` rồi gửi JSON `{"app_id":"2554",...}`. ZaloPay yêu cầu kiểu **Int** khi gửi JSON; mặc dù HTTP 200, cả hai reference đều bị từ chối vì sai dữ liệu. Helper trước đây gộp response lỗi thành `unknown`, CLI không hiển thị mã chi tiết.

Endpoint: `POST https://sb-openapi.zalopay.vn/v2/query`. Response thật trước sửa, với JSON app_id là chuỗi:

```json
{
  "return_code": 2,
  "return_message": "Giao dịch thất bại",
  "sub_return_code": -401,
  "sub_return_message": "Dữ liệu yêu cầu không hợp lệ"
}
```

HTTP status **200**, Content-Type `application/json; charset=utf-8`. Không coi HTTP 200 đơn thuần là thanh toán thành công.

Cách ký hiện có đúng: `HMAC-SHA256(key1, app_id + "|" + app_trans_id + "|" + key1)`. Cùng key, reference và MAC, thử chỉ đọc JSON AppID dạng **số** hoặc form-urlencoded đều nhận được trạng thái giao dịch thật. Không có bằng chứng phải đổi key.

Đối chiếu [đặc tả Query Order](https://docs.zalopay.vn/docs/specs/order-query/), [API v2 và code mẫu](https://developer.zalopay.vn/v2/general/overview.html) và [mã trạng thái](https://docs.zalopay.vn/docs/developer-tools/knowledge-base/status-codes/). Kiểm thử mock cũ đã không kiểm tra kiểu app_id trên wire, nên bỏ sót lỗi này; regression mới mô phỏng đúng nhánh -401 thu được từ cổng.

## Response thật sau sửa định dạng

### Visa: `261130_5702adcaaf8e7a3d9a26b929`

JSON AppID số và form-urlencoded đều trả HTTP 200:

```json
{
  "return_code": 1,
  "sub_return_code": 1,
  "return_message": "Giao dịch thành công",
  "is_processing": false,
  "amount": 1590000,
  "zp_trans_id": 261130000004146,
  "server_time": 1796030347098,
  "discount_amount": 0
}
```

### ATM/NAPAS: `261130_1c91977ac9eb1a6fd77f768d`

JSON AppID số và form-urlencoded đều trả HTTP 200:

```json
{
  "return_code": 2,
  "sub_return_code": -217,
  "return_message": "[UserAndSystem] Thanh toán thất bại",
  "sub_return_message": "[UserAndSystem] Thanh toán thất bại",
  "is_processing": true,
  "amount": 0,
  "zp_trans_id": 0,
  "discount_amount": 0
}
```

`-217` là BANK_ERROR theo tài liệu. Với `is_processing=true`, helper giữ `pending` để tiếp tục đối soát, không paid và không kết luận đã thu tiền. Website không điều khiển trang NAPAS; bằng chứng API cho thấy cổng chưa xác nhận thanh toán giao dịch này. Mã lỗi tổng quát chưa xác định được nguyên nhân kỹ thuật chi tiết bên NAPAS.

Bốn giao dịch AppID 554 cũ trả `-54` kèm thông báo hết hạn, `is_processing=true`, amount/zp_trans_id bằng 0. Đã kiểm tra query-only; không tự đóng hoặc sửa trạng thái những khoản này.

## Bản sửa

- `helpers/zalopay.helper.js:queryTransaction`: JSON `app_id` là số nguyên an toàn; giữ đúng HMAC và chọn đúng key1 theo Merchant của attempt. HTTP/API lỗi không biến thành paid; `is_processing=true` ưu tiên trạng thái chờ. Chỉ paid khi cổng trả thành công, số tiền khớp và mã giao dịch hợp lệ.
- Trả diagnostics có cấu trúc: HTTP status, return/sub-return code/message, processing, amount, mã giao dịch cổng, reason/errorCode. Chỉ whitelist trường cần thiết; che key1/key2/MAC, không log raw Axios request/config hoặc URL token.
- PaymentAttempt lưu `lastQueryDetails`; worker ghi bằng chứng query trước settlement để retry vẫn an toàn. CLI `--list`, `--query-only` và đối soát hiển thị chẩn đoán thay vì chỉ `unknown`.
- Snapshot `callbackUrl` trước khi gửi tạo đơn cho các yêu cầu mới. Không bịa callbackUrl đã lưu cho những giao dịch cũ vốn chưa có snapshot.

## Visa đã đối soát thật, không sửa paid trực tiếp

Trước đối soát: attempt pending; đơn **OD9722929487** unpaid, tổng **1.590.000đ**, chưa có sự kiện order-paid. Đây là đơn guest, không có customerId; không tự gắn khách hàng hoặc cộng chi tiêu cho người khác.

Chạy API query-only xác nhận paid trước, rồi dùng CLI hiện có:

```powershell
node scripts/payment-reconcile.js --gateway zalopay --reference 261130_5702adcaaf8e7a3d9a26b929
```

CLI gọi `gateway.reconcile` và settlement transaction chuẩn. Kết quả đã đọc lại trong DB:

- Attempt `paid`, `reason=settled`, `receivedAt=2026-11-30T09:34:39.594Z` (16:34:39 giờ Việt Nam).
- Đơn OD9722929487 `paymentStatus=paid`, `paidAmount=1590000`.
- `lastQueryDetails` lưu HTTP 200, code/subcode 1/1 và mã cổng **261130000004146**.
- Chạy lại cùng CLI vẫn chỉ có **1** sự kiện `order-paid`; không có recipient notice bị trùng.
- Không tạo thêm Order, PaymentAttempt, CardTransaction hoặc giao dịch cổng khi phục hồi. Đường ghi tiền là settlement chuẩn, không có câu lệnh gán paid thủ công.

Owner có thể tải lại trang đơn để kiểm tra. Phiên trình duyệt của owner không được giả lập hoặc lấy cookie trong phiên hỗ trợ.

## Callback: chứng minh được gì và chưa chứng minh được gì

Code tạo request hiện tại, dùng đúng `.env` và chặn hoàn toàn transport `/v2/create` trong phép kiểm tra local, dựng:

```text
callback_url = https://human-culinary-legroom.ngrok-free.dev/order/payment-zalopay-result
redirecturl = http://localhost:3002/order/processing...
app_id = 2554
bank_code = ""
preferred_payment_method = []
```

Luồng nạp ví dùng cùng helper và path `/card-api/topup-zalopay-result`. Transport create hiện tại là POST với query parameters, giống mẫu Node chính thức; không có bằng chứng riêng cho thấy cách này làm mất callback_url, nên không thay transport theo phỏng đoán. Hai giao dịch cũ không lưu request snapshot; `.env` vẫn nguyên hash từ lúc chuyển 2554, nhưng không thể khẳng định URL mà ZaloPay thực tế đã lưu nếu thiếu delivery log của họ.

Kiểm tra ngrok thật:

- Tunnel công khai đúng domain, upstream `http://127.0.0.1:3004`.
- Ban đầu inspector có 4 request được giữ lại, **0 POST callback** ZaloPay.
- Gửi đúng **một POST chẩn đoán** với MAC cố ý sai đến callback tour: HTTP 200, `return_code=-1`, `return_message=mac not equal`; request bị từ chối trước mọi ghi nhận tiền.
- Inspector sau đó có 1 POST chính là request chẩn đoán của phiên hỗ trợ (16:30:18 giờ Việt Nam), **không phải callback thật từ ZaloPay**. Không giả callback thành công để làm xanh kết quả.

Như vậy tuyến Internet → ngrok → proxy → handler hoạt động. Chưa có request thực tế tới ngrok nên chưa có cơ sở đổ lỗi cho verifyCallback/key2 hoặc settlement trong website. Nhưng kiểm tra từ một nguồn ngoài không chứng minh được khả năng kết nối từ hạ tầng ZaloPay. Các khả năng như cổng chưa gửi, cấu hình URL phía app demo, DNS/TLS/network trước ngrok cần delivery log phía ZaloPay để phân biệt; **chưa xác nhận nguyên nhân gốc callback không đến**. Owner xác nhận chỉ có bộ Sandbox và không có quyền Merchant Portal 2554. Không đăng nhập tài khoản dùng chung hoặc gửi tin nhắn đến bên ngoài.

Theo [đặc tả callback](https://docs.zalopay.vn/docs/specs/callback-api), cổng gọi khi thu tiền thành công. ATM chưa thành công không đòi hỏi có callback success. Visa đã được xác nhận thu tiền qua API; thiếu callback được phục hồi bằng query. Không tạo giao dịch mới để thử lại callback vì owner đã cấm.

## Kiểm chứng sau sửa

- Bộ unit/Agent: **306 PASS**, 0 FAIL, 0 SKIP.
- Bộ integration: **495 PASS**, 0 FAIL, 0 SKIP; chạy tuần tự trên replica set loopback port 27018, database riêng `vietnam-travel-smartcard-test`, không dùng database thật của website.
- Regression kiểm tra kiểu JSON AppID, response thật dạng Visa thành công/-401/-217, lỗi HTTP và che secrets; kiểm tra settlement lặp vẫn chỉ ghi nhận một lần. Luồng tạo đơn mới lưu cùng callback URL với request gửi đi.
- API Sandbox thật xác nhận Visa; CLI settlement và truy vấn chỉ đọc DB xác nhận kết quả. Đây không phải bằng chứng callback thật đã về hoặc ATM đã thanh toán.
- Log test: `.superpowers/zalo-query-fix-unit.log`, `.superpowers/zalo-query-fix-integration.log`.

## Bằng chứng local

Các file sau ở `.superpowers/` được Git ignore, đã lọc secrets; không chia sẻ file URL/token checkout:

- `zalo-query-raw-diagnosis.json`: response lỗi nguyên bản trước sửa.
- `zalo-query-format-comparison.json`: đối chiếu JSON number và form trên hai reference thật.
- `zalo-callback-request-audit.json`: request dựng từ cấu hình thật, transport ra ngoài bị stub.
- `zalo-visa-reconcile-before.json`, `zalo-visa-reconcile-after.json`: bằng chứng trạng thái trước/sau.
- `zalo-final-readonly-evidence.json`: query-only sáu giao dịch và lịch sử callback ngrok.

Không đổi `.env` trong lần sửa này. SHA256 giữ `9d75c4b442df7b0777a174e09c2e0b22fc9fbc22e92dea1f21bd59a0385a3091`. Không commit/push, không sửa source VNPay hoặc bỏ bảo vệ thanh toán để hợp thức hoá lỗi.

## Kiểm tra tiếp: trang khách giữ trạng thái cũ sau đối soát

Owner tiếp tục thanh toán thực tế và cung cấp đúng hai mã đơn sau. Đọc DB lúc 16:58:26 và gọi query-only trực tiếp cho từng reference đều xác nhận thành công HTTP 200, return/sub-return code 1/1, `is_processing=false`, số tiền khớp **1.690.000đ** mỗi đơn:

| Đơn | Phương thức owner xác nhận | Reference | Mã ZaloPay | Website tự ghi nhận (giờ Việt Nam) |
|---|---|---|---|---|
| OD8951870345 | Visa | 261130_06fde9da0dbf91563005f3ba | 261130000004276 | 16:56:13 |
| OD2736941029 | ATM | 261130_4e6cdbf72adb71241920ead4 | 261130000004277 | 16:57:28 |

Cả hai được **worker đang chạy tự ghi nhận**, không chạy CLI settlement hay gán paid thủ công trong lần kiểm tra tiếp. Mỗi đơn có đúng một event `order-paid`. Owner xác nhận F5 trang Admin đã thấy đã thanh toán.

Nguyên nhân chậm nhìn thấy kết quả có hai phần: không có callback thật trong log ngrok được giữ lại, nên worker phải query; lịch hiện có query lần đầu khoảng hai phút sau tạo yêu cầu. Trang chờ và trang đơn trước đó chỉ render trạng thái tại lúc tải, không tự đọc lại sau khi worker xử lý. Không coi hai đơn mới này là lỗi -217 của giao dịch ATM cũ; mỗi reference phải được đối chiếu riêng.

Bản sửa tiếp theo chỉ áp dụng hiển thị ZaloPay tour:

- `GET /order/payment-status` chỉ trả trạng thái của đơn ZaloPay thuộc đúng cookie guest hoặc customer hiện tại, `Cache-Control: no-store`; không lộ thông tin liên hệ/checkout URL, không gọi API cổng hay ghi tiền. Sai quyền, sai ID, đơn đã xóa hoặc phương thức khác trả 404 chung.
- Trang chờ và trang đơn ZaloPay chưa paid tự đọc trạng thái mỗi năm giây và chuyển/tải lại trang đơn sau khi DB đã paid. Dừng khi đơn hủy, phiên không có quyền, sau 15 phút, hoặc khi rời trang; hủy request và bỏ response cũ sau pagehide. Có thông báo chờ và hướng dẫn không thanh toán lại.
- Không đổi thời gian query của worker, Return/IPN/callback, key, VNPay, Admin, Agent hoặc quy trình chip. Trang Admin đang mở vẫn cần tải lại để đọc trạng thái mới; notification hiện có không bị sửa.
- Tab khách mở trước bản sửa cần F5 một lần để tải script mới. Không tạo thêm thanh toán thật để kiểm tra; bằng chứng Chromium dùng database fixture riêng và stub transport cổng, sau đó chạy settlement chuẩn.

Regression API và Chromium đã tái hiện lỗi trước sửa (RED), sau sửa hai trang tự cập nhật (GREEN), không gửi lại payment/create. Bằng chứng: `.superpowers/zalo-followup-readonly.json`, `.superpowers/zalo-status-browser.json`, `zalo-status-browser-processing.png`, `zalo-status-browser-success.png`. Kết quả API thật cho hai đơn đã kiểm tra riêng, không gộp với kết quả browser fixture.

Kiểm chứng cuối bản sửa hiển thị: **311 unit/Agent PASS**, **497 integration PASS**, 0 FAIL và 0 SKIP; integration chạy tuần tự trên database fixture riêng. Chromium kiểm tra hai trang thực tế của ứng dụng trong fixture, không có JavaScript error; mỗi luồng chỉ tạo một event thanh toán. Website local đang chạy trả HTTP 200 cho script mới, API status trả 404 với request không có quyền xem đơn. Log: `.superpowers/zalo-followup-unit-complete.log`, `.superpowers/zalo-followup-integration.log`, `.superpowers/zalo-status-browser-green.log`.
