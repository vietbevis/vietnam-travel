# Chạy thử VNPay và ZaloPay Sandbox

Ngày cập nhật: 30/11/2026. Website và đăng nhập tiếp tục dùng **http://localhost:3002**. Card Agent giữ nguyên địa chỉ, Origin, key và quy trình hiện tại. Không đổi key trong `.env`; không đưa `.env`, log ngrok hoặc request chứa MAC/token lên GitHub.

## 1. Cấu hình và khởi động

`.env` hiện tại đã có hai origin đúng mục đích:

```dotenv
DOMAIN_WEBSITE="http://localhost:3002"
DOMAIN_CALLBACK="https://human-culinary-legroom.ngrok-free.dev"
```

Không thay file này bằng `.env.example`. Các key riêng của merchant phải giữ nguyên. `VNPAY_QUERY_URL` không bắt buộc: mặc định cùng origin của `VNPAY_URL`, path `/merchant_webapi/api/transaction`. Nếu VNPay cấp endpoint QueryDr khác, chỉ bổ sung biến URL đó theo thông tin merchant được cấp. URL pay trong `.env` hiện tại dùng `sandbox.vnpaytest.vn`; không tự đổi sang host của ví dụ tài liệu hoặc dùng nhầm key giữa hai môi trường.

1. Giữ website đang chạy ở cổng 3002; nếu chưa chạy, mở PowerShell tại `D:\vietnam-travel` và chạy `npm.cmd start`. MongoDB phải hỗ trợ transaction/replica set, như quy trình thẻ hiện tại. Khởi động lại website sau khi cập nhật source nếu không dùng nodemon.
2. Giữ Card Agent hiện tại chạy với Origin `http://localhost:3002`. Không thêm ngrok vào Origin của Agent. Dùng chính trình duyệt localhost đã đăng nhập để đặt tour/nạp ví.
3. Mở PowerShell thứ hai, tại thư mục dự án:

```powershell
node scripts/payment-callback-proxy.js
```

Kết quả: `Callback proxy: http://127.0.0.1:3004 (3 payment routes only)`. Có thể đổi cổng bằng `PAYMENT_CALLBACK_PORT`, mặc định 3004. Proxy chỉ nhận IPN/callback; các trang Admin, đăng nhập, Socket.IO và API nạp tiền không được công khai qua tunnel.

4. Mở PowerShell thứ ba:

```powershell
ngrok http http://127.0.0.1:3004 --url=https://human-culinary-legroom.ngrok-free.dev
```

Nếu terminal chưa nhận `ngrok` sau khi cài WinGet, mở terminal mới, hoặc dùng đường dẫn đã tìm thấy trên máy:

```powershell
& "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\Ngrok.Ngrok_Microsoft.Winget.Source_8wekyb3d8bbwe\ngrok.exe" http http://127.0.0.1:3004 --url=https://human-culinary-legroom.ngrok-free.dev
```

Chỉ chạy một tunnel cho domain này. Nếu đã có tiến trình proxy/ngrok do phiên hỗ trợ khởi động thì giữ chúng chạy; không mở bản thứ hai trùng cổng/domain. Dừng tunnel trong console bằng Ctrl+C khi kết thúc thử nghiệm. Với tiến trình chạy nền, dùng Task Manager hoặc `Get-NetTCPConnection -State Listen -LocalPort 4040` để xác định tiến trình ngrok trước khi dừng.

5. Kiểm tra kết nối, không tạo đơn hoặc thanh toán:

```powershell
node scripts/payment-sandbox-check.js
```

Mong đợi: website 200; ba callback route có `status:204` và `allowed:GET/POST`. `ERR_NGROK_3200`: tunnel chưa online. `ERR_NGROK_8012`: ngrok không nối được proxy; kiểm tra cổng 3004. Kiểm tra này **chưa xác nhận key, whitelist hay một giao dịch thành công**. Public endpoint Sandbox có thể chuyển hướng; xem thông tin merchant nếu trả lỗi.

## 2. Đăng ký URL và phân biệt IPN/Return

| Chức năng | URL | Vai trò |
|---|---|---|
| VNPay, cả tour và nạp ví | `GET https://human-culinary-legroom.ngrok-free.dev/payment/vnpay/ipn` | VNPay gọi từ server, JSON ACK; đây là IPN đã đăng ký |
| VNPay, tour | `http://localhost:3002/order/payment-vnpay-result` | Browser quay về; chỉ chuyển tới trang kiểm tra trạng thái |
| VNPay, nạp ví | `http://localhost:3002/card-api/topup-vnpay-result` | Browser quay về `/account/card/return`; không cộng tiền |
| ZaloPay, tour | `POST https://human-culinary-legroom.ngrok-free.dev/order/payment-zalopay-result` | Callback JSON có MAC key2 |
| ZaloPay, nạp ví | `POST https://human-culinary-legroom.ngrok-free.dev/card-api/topup-zalopay-result` | Callback JSON có MAC key2 |
| ZaloPay, redirect tour | `http://localhost:3002/order/processing?...` | Trình duyệt xem trạng thái theo quyền sở hữu |
| ZaloPay, redirect nạp ví | `http://localhost:3002/account/card/return` | Quay lại thẻ và đồng bộ |

VNPay: giữ đúng IPN trên Merchant Portal/email đã đăng ký, không dùng Return URL làm IPN. ZaloPay: ứng dụng truyền `callback_url` riêng trong mỗi lệnh `/v2/create`; kiểm tra app trên [Sandbox Merchant Portal](https://sbmc.zalopay.vn/) cùng AppID/key1/key2 được cấp. Nếu merchant bật kiểm soát URL, đăng ký đúng hai callback và redirect localhost tương ứng với bộ phận hỗ trợ.

Callback không cần cookie của khách/Admin. Proxy không chuyển cookie, Authorization, Origin hoặc Set-Cookie giữa ngrok và website. Không truy cập website qua ngrok để đăng nhập hoặc dùng Agent.

VNPay ACK: `00` đã xử lý/lưu nghĩa vụ đối soát; `02` lặp đã xác nhận; `01` không tìm thấy; `04` sai số tiền; `97` sai chữ ký/merchant; `99` chưa xử lý được, cần gọi lại. ZaloPay ACK: `1` ghi nhận hoặc callback lặp cùng identity; `-1` chữ ký/identity không hợp lệ; `0` lỗi xử lý, cần retry/query. **ACK thành công có thể là đã lưu nghĩa vụ đối soát, không đồng nghĩa chip đã tăng tiền.**

## 3. Chạy bốn luồng thanh toán thật trên Sandbox

Mở Admin trên localhost ở một tab riêng, đăng nhập tài khoản có `order-view` để nhận thông báo tour; nạp ví cần `card-view` và `card-log-view`. Chuông thông báo dùng Socket.IO cùng origin localhost. Ghi lại mã đơn, mã giao dịch cổng, số tiền, trạng thái trước/sau và số thông báo; không chụp key, cookie, MAC hay token thanh toán.

1. **Tour VNPay:** đặt một đơn mới bằng VNPay trên localhost, mở trang cổng, thanh toán bằng dữ liệu test do VNPay cấp. Xem [trang thẻ thử chính thức](https://sandbox.vnpayment.vn/apis/vnpay-demo/) hoặc hướng dẫn Sandbox trong email merchant. Sau khi trả tiền: đơn `paid`, `paidAmount` đúng tổng; khách liên kết tăng chi tiêu một lần; vé từ `none` sang `pending`; Admin nhận một thông báo thanh toán.
2. **Tour ZaloPay:** tạo đơn mới riêng bằng ZaloPay. Dùng ví ZaloPay **Sandbox** hoặc thẻ test của môi trường đó. [Hướng dẫn ví kiểm thử chính thức](https://docs.zalopay.vn/vi/docs/developer-tools/test-instructions/test-wallets/) có link cài ứng dụng, đăng ký và nạp tiền giả lập. Quét QR trên máy tính bằng ví Sandbox; callback vẫn về máy tính qua ngrok, không phụ thuộc trình duyệt điện thoại. Kiểm tra trạng thái/chi tiêu/vé/thông báo như VNPay.
3. **Nạp ví VNPay:** đăng nhập tài khoản thẻ hiện tại, ghi số dư, nạp thử 10.000đ hoặc mức thử phù hợp, thanh toán ở VNPay Sandbox. Giao dịch chuyển `awaiting-payment → pending-card`; Admin nhận một thông báo nạp đã thu tiền. Khi chưa đồng bộ, số dư server/chip **chưa tăng**. Quay lại localhost, dùng chức năng đồng bộ đang có qua Agent, trình thẻ/PIN theo quy trình hiện tại. Chỉ biên nhận chip hợp lệ mới làm giao dịch `done` và tăng số dư một lần.
4. **Nạp ví ZaloPay:** dùng một giao dịch mới sau khi khoản nạp trước đã hoàn tất, thanh toán qua ví/thẻ Sandbox; kiểm tra callback, chuông và đồng bộ chip tương tự. Mỗi thẻ vẫn chỉ một khoản nạp online đang dở; không bỏ chặn để thử nhiều khoản song song.

Sau mỗi ca, reload Return URL, trang thẻ và trang đơn. Không được tăng chi tiêu, số dư, số giao dịch credit hay số thông báo lần hai. Tải lại trang Return không tự sửa trạng thái thanh toán.

### Dữ liệu thanh toán Sandbox

VNPay: chọn ngân hàng NCB, thẻ `9704198526191432198`, chủ thẻ `NGUYEN VAN A`, ngày phát hành `07/15`, OTP `123456`. Đây là bộ dữ liệu thử nghiệm công khai trên [trang demo chính thức VNPay](https://sandbox.vnpayment.vn/apis/vnpay-demo/); nếu môi trường merchant mới hiển thị hướng dẫn riêng thì dùng bộ test VNPay cấp tương ứng.

ZaloPay: cài ví Sandbox từ [hướng dẫn ví kiểm thử](https://docs.zalopay.vn/vi/docs/developer-tools/test-instructions/test-wallets/), đăng ký với OTP Sandbox `111111`, rồi nạp tiền thử theo trang đó. Hoặc chọn kênh thẻ ATM được Sandbox hỗ trợ và dùng thẻ hợp lệ `9704540000000062`, chủ thẻ `NGUYEN VAN A`, ngày phát hành `10/18`. Thẻ cố ý hết tiền là `9704540000000047`; thẻ cố ý timeout là `9704540000000039`. Đối chiếu tại [danh sách thẻ kiểm thử ZaloPay](https://docs.zalopay.vn/vi/docs/developer-tools/test-instructions/testing/) trước khi dùng. OTP xác thực thanh toán thẻ làm theo màn hình Sandbox, khác OTP đăng ký ví.

Mở thêm một tab Admin trên localhost, đăng nhập bằng tài khoản có `order-view` để nhận thông báo tour và `card-view` + `card-log-view` để nhận thông báo nạp. Bật DevTools → Network → WS: namespace `/admin-notifications` phải kết nối bằng cookie Admin hiện tại. Callback nhận thành công thì chuông tăng một mục phù hợp; worker outbox thường phát trong khoảng một giây. Reload trang hoặc replay callback không tạo mục thứ hai. Hai thông báo đối soát/thu tiền khác loại có thể cùng xuất hiện nếu có ngoại lệ nghiệp vụ, đó không phải hai lần cộng tiền.

## 4. Thành công, thất bại, mất callback và đối soát

Mỗi lần khởi tạo được lưu trong collection `payment-attempts` **trước** khi gọi cổng: gateway, reference, target, amount, `vnp_CreateDate` GMT+7/app_user. Không TTL dữ liệu này. Worker chạy cùng website: kiểm tra hàng đợi mỗi 30 giây, truy vấn lần đầu sau khoảng 2 phút, rồi khoảng 5 phút/lần khi chưa xác nhận. Mỗi HTTP ra cổng giới hạn 10 giây. Worker không cần khách giữ trình duyệt mở. Sau 48 giờ chưa xác định, đánh dấu `reviewRequired`; dùng Merchant Portal để đối soát, không tự kết luận chưa thu tiền.

| Ca thử trên cả hai cổng | Thao tác và kết quả mong đợi |
|---|---|
| Thanh toán thất bại/hủy ở cổng | Không chuyển đơn sang paid, không tăng số dư. VNPay IPN thất bại đóng khoản nạp chờ; ZaloPay chủ yếu callback thành công nên thất bại được kiểm qua query |
| Đóng tab sau khi trả tiền, chưa về Return | Callback/IPN hoặc query vẫn ghi nhận và phát chuông Admin; mở lại localhost để xem kết quả |
| Đóng tab khi chưa trả tiền | Không có bằng chứng thu tiền thì không paid/credit. Khoản nạp bỏ dở thôi chặn sau khoảng 20 phút theo quy tắc hiện tại |
| Callback đến chậm | Trả tiền trên Sandbox khi tunnel đang tắt, rồi bật lại. Callback retry hoặc worker query phải phục hồi; không tự tạo khoản nạp bù |
| Không có callback | Tắt ngrok nhưng giữ website/Internet, thanh toán Sandbox, chờ worker hoặc gọi CLI query dưới đây. Kiểm tra không phụ thuộc Return |
| Callback nhiều lần | Dùng chức năng replay trong ngrok inspector `http://127.0.0.1:4040` trên request callback đã nhận; số tiền/chi tiêu/sự kiện không tăng thêm. Inspector chứa MAC, không chia sẻ hoặc commit bản export |
| Đã thu tiền nhưng đơn bị hủy hoặc có lần thu khác | Lưu `reconciliation`, có thông báo đối soát; không tăng chi tiêu/vé lần hai, không tự hoàn tiền |
| Đã thu tiền nhưng thẻ khóa/thu hồi/vượt hạn mức | Lưu nghĩa vụ `reconciliation` trên khoản nạp; không ký hoặc ghi tiền lên chip trái quy tắc |

Tránh thanh toán lại nếu cổng đã trừ tiền mà website còn đang xử lý. URL tour hết hạn sau 15 phút; sau khoảng 20 phút có thể khởi tạo lần mới, nhưng lần cũ vẫn được query và nhận callback muộn. Nếu cả hai lần đều thu tiền, lần thu thêm được giữ để nhân viên đối soát.

CLI vận hành dùng DATABASE/key hiện tại trong `.env`. Chỉ chạy trên giao dịch bạn đang thử; lệnh không in URL checkout, MAC hoặc key:

```powershell
# Xem tối đa 50 khoản chưa hoàn tất/cần đối soát, lấy đúng reference
node scripts/payment-reconcile.js --list

# Chỉ hỏi cổng, không cập nhật dữ liệu
node scripts/payment-reconcile.js --gateway vnpay --reference MA_VNP_TXNREF --query-only
node scripts/payment-reconcile.js --gateway zalopay --reference MA_APP_TRANS_ID --query-only

# Hỏi cổng và ghi nhận qua cùng bộ xử lý chống trùng như callback
node scripts/payment-reconcile.js --gateway vnpay --reference MA_VNP_TXNREF
node scripts/payment-reconcile.js --gateway zalopay --reference MA_APP_TRANS_ID
```

`providerState:unknown` là chưa xác định (timeout, lỗi xác thực, response/chữ ký/số tiền không khớp...), tuyệt đối không coi là thành công hay đã hoàn tiền. `state:reconciliation` cần kiểm tra trên Merchant Portal và đối soát thủ công, CLI không phải công cụ hoàn tiền. Giao dịch tạo trước bản sửa vẫn nhận callback đã ký theo identity cũ; giao dịch VNPay cũ không có ngày tạo chính xác thì có thể cần đối soát trên Portal thay vì QueryDr.

**Chẩn đoán ZaloPay:** CLI hiện hiển thị `diagnostics.httpStatus`, `returnCode`, `subReturnCode`, thông báo và `processing`; worker lưu vào `lastQueryDetails`. HTTP 200 kèm code 2/subcode -401 là lỗi request, không phải kết luận thanh toán thất bại. JSON AppID phải là số; MAC vẫn dùng key1 theo tài liệu. Với `processing:true`, giữ chờ và tra cứu lại. Visa Sandbox thực tế đã được phục hồi qua query sau sửa này; xem [bằng chứng response thật và đối soát](ZALOPAY_QUERY_RECONCILIATION_2026-11-30.md). Không tạo lại giao dịch đã trả tiền để kiểm tra callback.

**Trang kết quả ZaloPay:** trang chờ/trang đơn chưa paid tự đọc trạng thái đã lưu mỗi 5 giây, chỉ cho đúng chủ đơn, rồi tải lại kết quả khi đã paid. Không gọi tạo thanh toán lại và không tin kết quả từ URL trình duyệt. Khi thiếu callback, vẫn cần chờ worker query lần đầu khoảng 2 phút từ lúc tạo yêu cầu; kiểm tra tiếp mỗi khoảng 5 phút nếu chưa xác nhận. Tab đã mở trước bản sửa cần F5 một lần để nạp script. Admin đang mở cần F5 để xem trạng thái mới. Không thanh toán bù khi cổng đã báo thành công.

## 5. ZaloPay hiển thị các phương thức thanh toán

**Cấu hình hiện tại sau khi owner đồng ý khôi phục:** AppID chính là **2554** với key1/key2 cùng bộ Sandbox chính thức; bộ 554 cũ giữ trong các biến `ZALOPAY_PREVIOUS_*` phía server. Các yêu cầu cũ đã gắn AppID trong metadata để callback/query vẫn dùng đúng key. Không xóa bộ cũ khi còn khoản cần đối soát. Không dùng chéo AppID của bộ này với key của bộ kia. Khi thử lại hãy đặt **đơn mới** hoặc tạo khoản nạp mới sau khi hoàn tất khoản trước; link 554 cũ không tự đổi AppID chỉ bằng reload/restart.

Từ bản sửa ngày 30/11/2026, helper dùng chung cho tour và nạp ví gửi `bank_code: ""` và `embed_data.preferred_payment_method: []`, bên cạnh `redirecturl` hiện có. Mảng rỗng yêu cầu liệt kê tất cả phương thức mà Merchant được hỗ trợ; không ép riêng QR/ví và không tự bật phương thức chưa được ZaloPay cấp. MAC key1 ký trên toàn bộ chuỗi embed_data mới. Cách cấu hình này theo [API Create Order](https://docs.zalopay.vn/docs/specs/order-create/) và [hướng dẫn cổng ZaloPay](https://docs.zalopay.vn/vi/docs/guides/payment-acceptance/payment-gateway/intro/).

Kiểm tra trực tiếp AppID 554: API `getlistmerchantbanks` trả HTTP 200, returncode 1; có nhóm 36 (CC/thẻ quốc tế), 38 (ví ZaloPay), 39 (36 ngân hàng ATM). Đây là bằng chứng API danh sách phương thức, chưa thay thế việc kiểm tra hợp đồng/cấu hình quyền trên Merchant Portal. Không đổi AppID hoặc key. API tạo hai checkout thử nghiệm cũng trả URL, nhưng lúc mở bằng Chromium, cả hai URL `qcgateway.zalopay.vn` đều báo dịch vụ đang bảo trì; chưa xác nhận đầy đủ menu thanh toán trên giao diện thật và không thực hiện trả tiền.

Sau khi dịch vụ hết bảo trì, thử bằng yêu cầu thanh toán **mới** cho cả tour và nạp ví, kiểm tra có ATM nội địa, thẻ quốc tế và ví. Link checkout cũ giữ cấu hình lúc được tạo; reload không tạo lại menu mới. Với khoản đang chờ, tuân thủ thời hạn và chặn giao dịch hiện có; nếu đã trả tiền thì đối soát trước, không tạo khoản trả bù. Nếu request mới đã gửi đúng mảng rỗng mà vẫn chỉ có QR, kiểm tra app 554 trên [Merchant Portal Sandbox](https://sbmc.zalopay.vn/) hoặc yêu cầu ZaloPay xác nhận những kênh đã bật cho app. Không tự đổi host URL thanh toán hoặc tắt các bảo vệ callback để xử lý giao diện.

## 6. Giới hạn bằng chứng

Test tự động sử dụng Mongo replica set loopback riêng và transport gateway fixture, kèm Socket.IO thật và Agent/jCardSim riêng. Chúng không chứng minh ngân hàng/ví Sandbox đã thu tiền, merchant đã đăng ký URL đúng, hoặc thẻ vật lý đã ghi thành công. Hoàn tất ma trận trên bằng tài khoản/thẻ Sandbox và quy trình chip của bạn trước khi xác nhận nghiệm thu. Không dùng tiền/thẻ ngân hàng thật cho những ca thử này.

Tham chiếu kỹ thuật: [VNPay IPN/Return](https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html), [VNPay QueryDr](https://sandbox.vnpayment.vn/apis/docs/truy-van-hoan-tien/querydr%26refund.html), [ZaloPay callback](https://docs.zalopay.vn/vi/docs/developer-tools/knowledge-base/callback/), [ZaloPay query](https://docs.zalopay.vn/docs/specs/order-query/).
