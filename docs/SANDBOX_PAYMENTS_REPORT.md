# Báo cáo hoàn thiện callback thanh toán Sandbox

## Bổ sung tự cập nhật trang kết quả ZaloPay

Owner xác nhận F5 Admin đã thấy paid cho hai đơn mới: **OD8951870345 Visa** (mã cổng 261130000004276, ghi nhận 16:56:13) và **OD2736941029 ATM** (261130000004277, 16:57:28), mỗi đơn 1.690.000đ. API query thật trả code/subcode 1/1; worker tự xử lý mỗi đơn đúng một lần, không CLI settlement hoặc sửa paid thủ công trong lần kiểm tra tiếp.

Callback thật vẫn chưa có trong log giữ lại. Worker query lần đầu sau khoảng hai phút; trang khách cũ render một lần nên không đổi theo DB. Đã thêm API đọc trạng thái có kiểm tra chủ đơn, chỉ áp dụng ZaloPay, và tự cập nhật trang chờ/trang đơn sau khi đã có xác nhận. Không đổi worker/callback/VNPay/Admin/Agent hoặc `.env`. Tab khách đang mở cần F5 lần đầu để nạp script mới. Xem [bằng chứng hai đơn và kiểm chứng trình duyệt](ZALOPAY_QUERY_RECONCILIATION_2026-11-30.md#kiểm-tra-tiếp-trang-khách-giữ-trạng-thái-cũ-sau-đối-soát).

Kiểm chứng bản sửa hiển thị: **311 unit/Agent + 497 integration PASS**, 0 FAIL/0 SKIP; Chromium fixture tự cập nhật cả trang chờ và trang đơn, một event thanh toán mỗi luồng, không lỗi JavaScript. Hai đơn Sandbox thật được xác nhận riêng bằng query API, không giả lập callback thành công.

## Đối soát Visa thật và sửa lỗi query JSON

Owner đã thử VNPay thành công; Visa ZaloPay đã thu tiền nhưng website chưa ghi nhận. Đã đọc response thật của hai reference và xác định JSON `app_id` dạng chuỗi gây HTTP 200 / code 2 / subcode -401. Cùng MAC và reference với JSON số hoặc form nhận được kết quả thật. Đã sửa kiểu AppID và thêm diagnostics có lọc secrets trong helper, PaymentAttempt và CLI.

Giao dịch Visa `261130_5702adcaaf8e7a3d9a26b929`, mã cổng `261130000004146`, được API xác nhận 1.590.000đ và đã đối soát bằng CLI/transaction chuẩn: đơn **OD9722929487 paid**, một sự kiện order-paid, không trùng recipient notice khi gọi lại. Không gán paid trực tiếp, không tạo thanh toán mới hoặc đổi key/VNPay. ATM `261130_1c91977ac9eb1a6fd77f768d` trả BANK_ERROR -217 và processing=true, vẫn chờ.

Callback URL dựng đúng, ngrok nhận POST chẩn đoán MAC sai và từ chối đúng; chưa có bằng chứng callback thật từ ZaloPay trong log giữ lại. Owner không có Merchant Portal nên nguyên nhân gốc bên gửi/delivery chưa xác nhận, không gán chắc cho Sandbox. Toàn bộ response thật, đối chiếu tài liệu, giới hạn bằng chứng và trước/sau đối soát tại [báo cáo Query/Visa](ZALOPAY_QUERY_RECONCILIATION_2026-11-30.md).

---

## Đã khôi phục bộ Sandbox 2554 theo chấp thuận của owner

Ngày 30/11/2026, owner đồng ý chuyển đồng bộ AppID/key1/key2 về bộ Sandbox 2554 công khai trong tài liệu ZaloPay. `.env` đã đổi đúng ba biến chính; bộ 554 được giữ ở `ZALOPAY_PREVIOUS_APPID/KEY1/KEY2` để xử lý các yêu cầu cũ. Các biến cấu hình khác, bao gồm toàn bộ VNPay, domain và Agent giữ nguyên. Bản sao `.env` trước chuyển nằm trong `.superpowers/` đã xác minh Git ignore; không ghi key ra báo cáo hoặc commit/push. SHA256 `.env` sau chuyển: `9d75c4b442df7b0777a174e09c2e0b22fc9fbc22e92dea1f21bd59a0385a3091`.

Để giữ đối soát cũ, thêm `merchantAppId` vào PaymentAttempt; gắn metadata 554 cho đúng bốn yêu cầu cũ xác định từ link checkout đã lưu. Không đổi amount, trạng thái thanh toán hoặc số dư khi chuyển. Giao dịch mới lưu AppID hiện tại; callback phải khớp cả AppID và key của chính app đó. Callback app cũ chỉ được đi tiếp với reference lịch sử có metadata phù hợp; không nhận reference chưa biết qua fallback để thanh toán target mới. Query tự chọn key1 theo AppID lưu trên attempt, kể cả CLI query-only. Giữ các biến PREVIOUS cho đến khi đã đối soát xong các yêu cầu 554; hết hạn link không chứng minh chưa thu tiền.

Kiểm tra: **304 Node/Agent PASS**, **494 full integration PASS**, không skip; sau bổ sung chặn fallback cross-app đã chạy lại **14 integration thanh toán PASS**. Log local `.superpowers/zalo-switch-unit-final.log`, `.superpowers/zalo-switch-integration.log`, `.superpowers/zalo-switch-targeted-final.log`. Regression kiểm tra MAC đúng cặp app/key, query app cũ, nhận callback lặp app cũ một lần, từ chối callback app khác và từ chối reference cũ chưa đăng ký.

API tạo checkout thực tế bằng `.env` mới trả URL thành công với AppID 2554. Chromium mở URL đó vẫn thấy HTTP 400/trang báo bảo trì; **menu thanh toán đầy đủ còn UNVERIFIED**, không khẳng định đã sửa xong giao diện phía cổng. Owner cần tạo đơn mới trên localhost để thử; không dùng lại link 554. Không thay host URL thanh toán do ZaloPay trả về và không thực hiện trả tiền trong phiên hỗ trợ. Kết quả thao tác an toàn được ghi tại `.superpowers/zalo-switch-summary.json` (không chứa key).

---

## Bổ sung: phương thức ZaloPay cho AppID 554 (30/11/2026)

### Đối chiếu khi owner tiếp tục thấy chỉ QR

Owner xác nhận bộ từng hiển thị ATM/thẻ quốc tế là AppID **2554**. Đọc cấu hình hiện tại và metadata tối đa 5 checkout gần nhất (chỉ đọc, không in URL/token/khách) xác nhận website thực tế đang tạo bằng **554**; bốn attempt gần nhất còn pending. `.env` vẫn có SHA256 nguyên như đầu phiên, không có lần hỗ trợ nào tự thay bộ key. `.env.example` ở commit `a039703` từng dùng AppID 2554; đây là mẫu cấu hình lịch sử, không phải bằng chứng nội dung `.env` trước đây.

Thử đối chiếu cùng helper/request giữa bộ 554 hiện tại và bộ demo 2554 công khai từ tài liệu ZaloPay, chỉ đổi biến trong tiến trình chẩn đoán: cả hai API tạo checkout thành công, cùng trả host qcgateway.zalopay.vn. Chromium mở cả hai đều HTTP 400 với trang báo bảo trì; mở link checkout thật gần nhất của owner bằng Chromium cũng cho kết quả này. Vì vậy chưa chứng minh 554 là nguyên nhân duy nhất, hoặc khôi phục 2554 chắc chắn làm menu hiển thị đầy đủ. Key1 được API tạo request chấp nhận; key2 dùng xác minh callback, không chọn phương thức hiển thị. Không thay .env hoặc source, không trả tiền, không ghi DB website trong vòng chẩn đoán này. Nếu đổi Merchant, phải dùng bộ AppID/key1/key2 đồng bộ và giữ khả năng đối soát những yêu cầu 554 đang chờ.

Bằng chứng local Git ignore: `.superpowers/zalo-app-comparison-ui.json`, `.superpowers/zalo-actual-checkout-observation.json`. Không chia sẻ file chứa URL checkout trong thư mục chẩn đoán. Tham chiếu: [bộ Sandbox 2554 công khai](https://developer.zalopay.vn/v2/start/), [phương thức phụ thuộc cấu hình Merchant](https://docs.zalopay.vn/docs/guides/payment-acceptance/payment-gateway/intro/).

Tra cứu query-only bốn attempt 554 đang pending đều cho `providerState: unknown`; không settlement hoặc ghi DB. Không xem unknown là chưa thu tiền, không đóng hoặc bỏ các giao dịch này khi cân nhắc đổi Merchant. Bằng chứng local: `.superpowers/zalo-554-pending-query-only.json`.

### Thay đổi và kiểm thử trước vòng đối chiếu

- Owner báo đã thanh toán VNPay thành công. Phần VNPay được giữ nguyên trong lần sửa này; thông tin này không đồng nghĩa xác nhận ghi chip hoặc mọi ca Sandbox.
- Phát hiện request ZaloPay thiếu `preferred_payment_method`. Chỉ sửa helper dùng chung: `embed_data` thêm `preferred_payment_method: []`, giữ `redirecturl`, `bank_code: ""`, cách ký MAC, callback và các luồng nghiệp vụ. Áp dụng cho tour và nạp ví; không sửa .env, VNPay, IPN, ngrok hoặc engine đối soát.
- RED → GREEN: regression cho cả hai app_user/callback/redirect, mảng phương thức rỗng và HMAC tính lại; integration kiểm tra request thật từ hai controller.
- Kiểm tra Merchant qua API chính thức `getlistmerchantbanks` với AppID 554/key1 hiện có, không in key/MAC: HTTP 200, returncode 1, nhóm 36 (CC), 38 (zalopayapp), 39 (36 ngân hàng ATM). API này liệt kê ngân hàng được hỗ trợ; chưa kết luận toàn bộ quyền/hợp đồng của Merchant. Không đăng nhập hoặc đổi cấu hình tài khoản Merchant Portal.
- Tạo hai checkout ZaloPay Sandbox thử nghiệm bằng helper đã sửa, không mở/ghi DB website, không thanh toán. Cả hai trả URL trên `qcgateway.zalopay.vn`; Chromium mở cả hai đều thấy “Dịch vụ thanh toán đang được bảo trì”. **PARTIAL**: request và API phương thức đã kiểm tra, menu checkout đầy đủ và thanh toán ZaloPay thực tế còn **UNVERIFIED** do trang cổng bảo trì.
- Bằng chứng local được Git ignore: `.superpowers/zalo-554-bank-methods.json`, `.superpowers/zalo-554-ui-methods.json`, ảnh `zalo-554-order-methods.png` và `zalo-554-topup-methods.png`. Không chia sẻ file URL checkout/token.
- Kiểm tra thêm HTTP của URL checkout trả 400 kèm trang báo bảo trì. Chưa đủ dữ kiện để phân biệt sự cố dịch vụ và cấu hình Merchant phía ZaloPay chỉ từ trang lỗi này; không quy kết AppID chỉ được cấp QR, không tự sửa host URL cổng.
- Hướng dẫn thử lại với checkout mới và cách phân biệt giới hạn Merchant tại `docs/SANDBOX_PAYMENTS.md`, mục “ZaloPay hiển thị các phương thức thanh toán”.
- Kiểm thử sau sửa: **301/301 Node/Agent PASS**, **493/493 integration PASS**, không skip. Log `.superpowers/zalo-methods-unit.log` và `.superpowers/zalo-methods-integration.log`. Regression kiểm tra cả request tour/topup có mảng rỗng, bank_code rỗng, callback/redirect/thời hạn cũ và MAC đúng. `.env` giữ nguyên SHA256 đã ghi bên dưới; không commit/push.

---

Ngày: 30/11/2026. **IMPLEMENTED / TESTED tự động; chờ owner kiểm thử thanh toán Sandbox thực tế.** Không đánh dấu nghiệm thu thanh toán thật hoặc thẻ vật lý.

## Kết quả theo yêu cầu

| Yêu cầu | Kết quả và điểm kiểm tra |
|---|---|
| Tách domain | `helpers/payment-config.helper.js`; website/Return dùng `DOMAIN_WEBSITE`, Zalo callback dùng `DOMAIN_CALLBACK`. `.env` vốn đã có đúng localhost/ngrok nên không sửa file. Không thay auth cookie, JWT, Card Agent hay Origin Agent |
| VNPay IPN | `routes/client/payment.route.js` và `controllers/client/payment.controller.js`: GET `/payment/vnpay/ipn` xử lý cả tour và nạp ví. Kiểm HMAC, merchant, reference, amount và trạng thái; ACK 00/02/01/04/97/99 theo kết quả. IPN đang xử lý trả 99 để retry |
| Return URL | `order.controller.js:paymentVNPayResult` và `card-api.controller.js:topupVnpayResult` chỉ điều hướng về website. Không paid, không tạo credit, không phát sự kiện thanh toán từ browser Return |
| ZaloPay | Hai callback tour/topup dùng chung verifier key2 + settlement, ràng buộc reference/app_user/amount/purpose. App gửi callback URL ngrok riêng cho từng chức năng; redirect về localhost. Reference GMT+7 có entropy thay mã ngẫu nhiên sáu chữ số |
| Mất/chậm callback | `models/payment-attempt.model.js` lưu trước request cổng; `helpers/gateway-payment.helper.js:reconcile/drain/start` gọi VNPay QueryDr hoặc Zalo `/v2/query`, không phụ thuộc browser. `scripts/payment-reconcile.js` cho phép liệt kê, query-only hoặc tra cứu và áp dụng kết quả. Sau 48 giờ chưa giải quyết đánh dấu cần xem trên Merchant Portal |
| Chống lặp | Unique gateway/reference; Order settlement, spend/tickets và outbox cùng transaction. Topup dùng transaction của engine cũ, liên kết `gatewayReference`, replay sau commit chỉ đọc lại Tx. Một lần thu thêm cho đơn/khoản nạp đã nhận tiền trở thành reconciliation; không tự ghi tiền hoặc tự hoàn |
| Quy trình chip | Callback chỉ đưa credit vào `pending-card` hoặc `reconciliation`. Không sửa balance/counter/receipt tại callback. Engine và quy trình ký/receipt chip hiện tại giữ nguyên |
| Socket.IO Admin | Sự kiện order-paid/card-topup-paid đi qua outbox lưu bền, chỉ recipient có quyền hiện tại. Kiểm thử kết nối Socket.IO thật nhận đúng hai thông báo sau replay callback, không tăng số recipient rows |
| Hướng dẫn và bảo mật | `.env.example` bổ sung hai domain, proxy và QueryDr URL tuỳ chọn, bỏ các key mẫu cứng. `docs/SANDBOX_PAYMENTS.md` có lệnh chạy, bốn luồng, dữ liệu test chính thức, ma trận lỗi, replay và CLI đối soát |

## Bằng chứng tự động trên mã cuối

Không nạp `.env` vào các test. Mongo fixture: `mongodb://127.0.0.1:27018/vietnam-travel-smartcard-test`, replica set riêng `paymentTest`; chạy integration tuần tự. Agent/jCardSim riêng ở cổng 32047; không dùng slot của Agent đang phục vụ người dùng.

```powershell
$env:AGENT_URL='http://127.0.0.1:32047'
npm.cmd test
# tests 300; pass 300; fail 0; skipped 0

$env:TEST_DATABASE='mongodb://127.0.0.1:27018/vietnam-travel-smartcard-test'
npm.cmd run test:integration
# tests 493; pass 493; fail 0; skipped 0
```

Log local được Git ignore: `.superpowers/sandbox-unit-final-green.log`, `.superpowers/sandbox-integration-final-green.log`. Chỉ chạy lại các lệnh trên khi chính bạn đã khởi động fixture đúng cổng; test reset dữ liệu trong DB chuyên dụng, không dùng DATABASE của website.

Regression chính: callback đồng thời; browser đóng/Return reload không ghi; thiếu callback khôi phục bằng query; timeout giữ pending; failed rồi success muộn; invalid MAC/merchant/amount/purpose; cancelled/deleted order; signed credit đã move/refund; vượt hạn mức/thẻ không còn nhận tiền; lỗi audit rollback; callback/query replay không nhân spend/tickets/event; reference khác không thừa kế receipt của khoản đã thu.

Rà soát độc lập đã chỉ ra và xác minh sửa 5 điểm: proxy xử lý body quá lớn không gửi headers lần hai; QueryDr ký đủ 15 trường kể cả promotion và chỉ nhận transaction type thanh toán; Zalo lỗi query không tự thành thất bại thanh toán; lưu backoff trước settlement để giao dịch lỗi không chiếm hàng đợi; thất bại trên reference khác không được kế thừa paymentReceivedAt. Kiểm thử RED → GREEN cho các lỗi này đã chạy. Không còn phát hiện production rõ ràng trong phạm vi rà soát; đây không phải chứng nhận từ cổng thanh toán.

Một lần chạy hồi quy trung gian gặp `card-op: ... fresh step-up may release ...` do runner kiểm thử riêng khác reset chung DB. Đã dừng chạy integration chồng nhau và chạy lại toàn bộ tuần tự: **493 PASS, 0 FAIL**. Không sửa nghiệp vụ Card Agent để làm xanh test.

## Kết nối thật và trạng thái vận hành khi bàn giao

`node scripts/payment-sandbox-check.js` không mở DB, không gửi key, không tạo giao dịch:

- Website `http://localhost:3002`: HTTP 200.
- VNPay pay endpoint đã cấu hình `https://sandbox.vnpaytest.vn`: HTTP 302.
- ZaloPay `https://sb-openapi.zalopay.vn`: HTTP 200.
- Ngrok `/payment/vnpay/ipn`: OPTIONS 204, Allow GET.
- Ngrok hai callback ZaloPay: OPTIONS 204, Allow POST.
- Truy cập ngrok `/admin`, `/account/login`, `/card-api/topup`: HTTP 404 từ proxy.

Domain giữ nguyên `https://human-culinary-legroom.ngrok-free.dev`. IPN URL đăng ký không đổi. Tunnel dùng **proxy loopback 3004**, upstream website 3002. Proxy chỉ cho ba đường dẫn thanh toán; không forward cookie/Authorization/Origin hoặc Set-Cookie. Đã khởi động proxy và ngrok, giữ chạy cho owner thử; không cần mở bản thứ hai. PID tại lần kiểm tra cuối: proxy **13996**, ngrok **27236**; PID thay đổi nếu bạn tự khởi động lại. Ngrok inspector tại `http://127.0.0.1:4040`.

Lệnh ngrok trực tiếp vào 3002 đã bị bộ duyệt tự động từ chối vì mở toàn website lên Internet. Đã dùng phương án được phép an toàn hơn: proxy allowlist và ngrok trỏ 3004. Không bỏ qua quyết định duyệt để mở cả Admin.

SHA256 `.env` đầu/cuối giống nhau: `AC4172F29420863CD5C416096B9A0CC31B1FB893165F145F55A5ABFD8AF42881`. `.env` được Git ignore và không tracked. Không commit/push, không đổi dependencies, không đụng `debug.log` có sẵn. Không chạy checkout có thu tiền hay lệnh CLI đối soát ghi DB website trong phiên hỗ trợ.

## Phần owner cần xác nhận

**NOT_RUN:** bốn checkout trả tiền thực tế qua VNPay/ZaloPay Sandbox; xác nhận AppID/TMN và keys hợp lệ với môi trường merchant, URL đã được nhà cung cấp chấp nhận; callback thật/replay thật từ cổng; đồng bộ khoản nạp Sandbox lên thẻ vật lý. HTTP 200/302/OPTIONS không chứng minh các mục đó.

Thực hiện theo `docs/SANDBOX_PAYMENTS.md`, ghi lại orderCode/reference, số tiền, kết quả trên Merchant Portal, trạng thái Tx trước/sau sync và số thông báo. Nếu thấy `unknown`, `reviewRequired` hoặc `reconciliation`, giữ giao dịch để đối soát; không sửa trực tiếp paid/balance và không thanh toán bù khi chưa xác minh.
