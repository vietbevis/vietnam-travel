# Reset Smart Card Demo từ đầu — V3

Script dành riêng cho **database demo local** và thẻ ảo jCardSim. Sau mỗi buổi demo, xóa dữ liệu nghiệp vụ thẻ và tiền demo để lần sau phát hành thẻ nhân viên/khách hàng mới từ đầu. Không bảo toàn số dư, không chuyển vé, không cấp lại từ thẻ nguồn. Yêu cầu V3 thay thế cách xử lý V1/V2.

**Chưa thực hiện reset thật trong lần triển khai này.** Các kiểm thử có ghi/xóa chỉ chạy trên database kiểm thử riêng. Những lệnh `--apply` dưới đây dành cho lần người phụ trách đã xác nhận cho phép dọn demo.

## Cách dùng hằng ngày

1. Tắt Website/nodemon, Card Agent, Simulator Console và mọi worker khác dùng database demo. Giữ MongoDB demo chạy. Không khởi động lại các dịch vụ trong lúc script làm việc.
2. Tại PowerShell ở `D:\vietnam-travel`, chạy một lệnh:

```powershell
node .\scripts\reset-smartcard-demo.cjs --apply
```

3. Script kiểm tra đúng database và trạng thái offline, hiển thị số bản ghi sẽ xóa, đơn liên quan và số chỗ sẽ hoàn. Nếu đồng ý với kế hoạch, nhập chính xác:

```text
RESET vietnam-travel-smartcard-demo
```

4. Sau xác nhận, script tự sao lưu **toàn bộ database**, kiểm tra checksum/nội dung, đọc lại kế hoạch và thực hiện dọn trong một transaction. Chỉ khi kết quả cuối có `mode: applied`, lưu lại `backupDirectory`, rồi khởi động Website và Card Agent với các slot trắng.
5. Đăng nhập Admin bằng mật khẩu hiện có, phát hành thẻ nhân viên mới, đăng nhập lại theo yêu cầu thẻ, rồi phát hành thẻ khách hàng bình thường. Không có `operator-id`, `replaceOf` hoặc bước chuyển tài sản. Tiếp tục demo đăng nhập, nạp tiền, thanh toán, ghi vé và check-in.

Muốn chỉ xem trước, không xóa, không ghi database và không tạo thư mục backup:

```powershell
node .\scripts\reset-smartcard-demo.cjs --dry-run
```

Không tham số cũng là dry-run. Không có `--yes` hay `--force`; không chấp nhận xác nhận qua pipe. Sai câu xác nhận thì dừng trước backup và mọi ghi dữ liệu. Không tự chạy script khi Agent/Website khởi động.

## Dữ liệu bị xóa và được giữ

| Dữ liệu | Xử lý V3 |
| --- | --- |
| `cards`, `card-transactions` | Xóa toàn bộ, kể cả số dư/giao dịch demo chưa hoàn tất. Không tạo giao dịch hoàn tiền/chuyển tiền/biên nhận giả. |
| `card-issuance-requests`, `card-operations`, `card-nonces`, `card-logs` | Xóa toàn bộ lịch sử phát hành, lệnh, nonce và nhật ký Smart Card. |
| `accounts-admin` | Giữ tài khoản, password hash, role, Super Admin và trạng thái; chỉ đặt `cardRequired=false`, tăng `sessionVersion`. Cookie Admin/preToken/resetToken cũ không còn hợp lệ. |
| `customers` | Giữ hồ sơ, loại guest/member, xác minh thành viên, liên hệ và ảnh; đặt **mọi** `totalSpent=0`, tăng `authEpoch`. Không còn thẻ nào gắn với khách sau khi xóa `cards`. |
| Đơn hàng/vé phát sinh từ Smart Card | Xóa đơn cùng toàn bộ item/vé; hoàn lại số chỗ chưa từng hoàn. Không giữ vé đã dùng, vé pending hay lịch sử check-in của những đơn bị xóa. |
| `payment-attempts` | Xóa mọi khoản topup và mọi attempt của đơn được chọn, bất kể pending/paid/reviewRequired. Không truy vấn cổng, không sửa thành thành công/thất bại. Khoản của đơn độc lập không liên quan thẻ được giữ nguyên. |
| Thông báo/outbox/watch | Xóa sự kiện, thông báo và watch của thẻ hoặc đơn bị xóa. Xóa snapshot outbox còn trỏ tới tài nguyên bị xóa, tránh worker phát lại. Giữ thông báo của tài nguyên độc lập. |
| OTP/proof gắn thẻ | Xóa OTP khóa thẻ và quota liên quan, proof đổi email gắn phiên thẻ. Giữ OTP/quota quản trị và đăng ký thành viên độc lập. |
| `roles`, Super Admin, `categories`, `cities`, `tours`, `setting-website-info`, `contacts`, dữ liệu nền không liên quan | Giữ nguyên; ở tour chỉ cập nhật số chỗ cần hoàn theo các đơn thực sự bị xóa. |
| `checkout-attempts` | Giữ hàng rào idempotency để request đặt hàng cũ không tái tạo đơn vừa xóa. Lần demo mới dùng intent mới do website cấp bình thường. |

`totalSpent` được đặt về 0 theo yêu cầu demo ngay cả khi khách còn đơn nền được giữ lại. Không tính lại tổng này từ các đơn nền; hạng khách bắt đầu lại từ đầu. Đây là thay đổi dữ liệu demo, không sửa công thức tính hạng hoặc settlement chính thức.

### Cách nhận diện đơn liên quan Smart Card

Script đọc **toàn bộ collection, document, index và options** trước khi lập kế hoạch. Chọn đơn qua ít nhất một dấu vết rõ ràng:

- `paymentMethod=card`, tham chiếu debit/refund hoặc mốc giữ chỗ ví.
- Trạng thái vé khác `none`, check-in/used hoặc ID/dấu ký lệnh chip.
- Liên kết ngược từ `CardTransaction.orderId`, `CardOperation.params.orderId`, watch của lệnh thẻ.
- `checkout.scope=customer:<id>`: đơn đặt trong phiên đăng nhập thành viên bằng thẻ.

Chỉ có `customerId` hoặc từng phát hành thẻ **không đủ** để xóa đơn: enrollment có thể gắn lịch sử guest vào hồ sơ thành viên. Các đơn này, đơn seed `VT_SMARTCARD_DEMO_2026_V1` và đơn guest độc lập chỉ bị chọn khi có dấu nghiệp vụ thẻ rõ ràng nêu trên. Sáu khoản ZaloPay đã rà soát ở lượt trước không tự bị xóa chỉ vì là Sandbox; chúng không cản dọn thẻ và vẫn giữ khả năng đối soát của chính chúng.

### Hoàn số chỗ

Cộng tổng `quantityAdult/Children/Baby` theo tour từ các đơn bị xóa, gồm cả đơn demo đã check-in, để bắt đầu lại buổi demo. Nếu có `stockRestoredAt` hoặc `walletHoldReleasedAt` là Date hợp lệ thì không cộng lần nữa. Marker có mặt nhưng null/sai kiểu/sai ngày bị từ chối bằng `INVALID_STOCK_MARKER`. Xóa đơn và cộng chỗ cùng transaction; chạy lại reset không hoàn chỗ hai lần vì đơn đã bị xóa.

Không đoán khi thiếu tour, thiếu/sai số lượng, stock bị tràn hoặc đơn legacy đã hủy nhưng không rõ đã hoàn chỗ hay chưa (`STOCK_PROVENANCE`). Dry-run chỉ rõ ID cần xem lại. Không chặn vì số dư demo, giao dịch ký dở hoặc chưa đối soát Sandbox.

## Callback cũ sau khi reset

Xóa attempt mà bỏ qua legacy fallback có thể cho callback đã ký tái tạo attempt nếu một ID cũ được nhập lại. Vì vậy V3 giữ một collection kỹ thuật `smartcard-demo-callback-tombstones`:

- Chỉ lưu SHA256 của tham chiếu cổng/identity đích, marker kỹ thuật và thời điểm reset; không lưu số tiền, chủ thẻ, vé hoặc lịch sử thanh toán.
- Không TTL và không xóa các khóa này ở lần reset tiếp theo. Chúng không hiển thị trong các trang nghiệp vụ.
- Callback vẫn phải qua kiểm tra MAC/chữ ký và merchant trước. Tham chiếu đã reset được phản hồi đã bỏ qua, không ghi lại order/attempt/credit/notice; kể cả legacy reference và tình huống ID cũ được dùng lại.
- Mã/ID giao dịch mới và khoản độc lập được giữ lại vẫn chạy settlement bình thường. Không tắt guard số tiền, quyền, đối soát hoặc kiểm tra biên nhận.

Hook trong gateway chỉ có hiệu lực với đúng Mongo demo loopback `127.0.0.1:27019`, tên demo và `directConnection=true`; namespace kiểm thử riêng cũng bật hook để chạy regression. Database chính thức/tên khác/remote không đọc tombstone và giữ nguyên luồng thanh toán. Không đổi applet, Agent startup, mật khẩu, key hoặc cơ chế đăng nhập chính thức.

`smartcard-demo-resets` chỉ giữ biên bản kỹ thuật **lần gần nhất** gồm số lượng xóa và checksum backup. Lịch sử nghiệp vụ thẻ trước đó nằm trong backup, không còn trong database đang demo.

## Sao lưu và kiểm tra

Backup tự động được tạo **sau xác nhận, trước ghi/xóa**, trong:

```text
D:\vietnam-travel\.superpowers\smartcard-demo-backups\<thoi-diem_UUID>\
    manifest.json
    snapshot.ejson.gz
```

Gói lưu mọi collection, BSON ObjectId/Date/Long/Int32/Double, cấu hình collection và thứ tự khóa compound index. Snapshot đọc với `promoteValues=false` để giữ cả Long nhỏ và Double nguyên; planner dùng bản số hóa riêng. Manifest ghi số document và SHA256 của file nén. Script giải nén, đọc EJSON và đối chiếu fingerprint trước mọi xóa. Thiếu file, checksum sai, không ghi được backup hoặc dữ liệu thay đổi trong lúc sao lưu đều dừng. Không tự xóa các backup cũ.

Kiểm tra backup mà không mở database:

```powershell
node .\scripts\reset-smartcard-demo.cjs --verify-backup 'D:\vietnam-travel\.superpowers\smartcard-demo-backups\<thu-muc>'
```

Đây là **snapshot EJSON gzip**, không phải archive `mongodump` để đưa trực tiếp vào `mongorestore`. Có thể đọc bằng `mongoose.mongo.BSON.EJSON` và khôi phục dữ liệu/index/options trong môi trường dừng dịch vụ. Regression đã khôi phục đầy đủ snapshot vào database kiểm thử và so sánh từng document. Script không tự restore vào demo. Backup chứa dữ liệu tài khoản/hồ sơ; thư mục `.superpowers` được Git bỏ qua và không được đưa lên repository.

## Chốt an toàn và giới hạn

- Không đọc `.env`/`DATABASE` để chọn đích. URI cố định là `mongodb://127.0.0.1:27019/vietnam-travel-smartcard-demo?directConnection=true`; kiểm tra client, tên DB, `rsdemo` PRIMARY và marker seed ở sáu collection nền. Từ chối `NODE_ENV=production`.
- Kiểm tra process/cổng Website và Agent trước preview áp dụng, trước backup/ghi và trước commit. Nhận diện theo đường dẫn đúng repository/quan hệ cha–con, cổng thực tế theo PID, kết nối của worker tới Mongo demo và dấu nhận diện HTTP của Vietnam Travel khi thiếu thông tin đường dẫn. Không chặn chỉ vì cổng 3000 hoặc một `index.js`/nodemon của dự án khác đang chạy. Không cần tắt Docker hay các dự án độc lập.
- Offline check chỉ đọc `PORT`, `CARD_AGENT_URL`, định danh DATABASE từ `.env` và port từ `agent.properties` để nhận diện dịch vụ; không export key vào môi trường, không in command line/secret, không dùng cấu hình đó để đổi URI reset cố định. Website mặc định 3002, Agent mặc định 31999. Fixture được xác định thuộc môi trường riêng và không kết nối Mongo demo không chặn reset.
- Lỗi chỉ rõ dịch vụ, PID và cổng đang nghe, hoặc PID chưa bind cổng khi đang khởi động. Nếu không đọc được inventory/quyền kiểm tra hoặc không nhận diện được dịch vụ treo trên cổng demo đã cấu hình thì dừng trước mọi ghi và báo rõ cổng/PID có thể xác định. Người vận hành vẫn phải dừng các worker tùy chỉnh dùng demo; script không tự dừng dịch vụ hay giết tiến trình.
- Khóa chạy độc quyền ở `%TEMP%\vietnam-travel-smartcard-demo-reset.lock`. Chỉ xóa đúng file khóa sau khi kiểm tra PID bên trong đã dừng và không có reset khác đang chạy.
- Ghi/xóa, hoàn chỗ, tăng phiên và tombstone cùng transaction snapshot/majority. Lỗi giữa chừng rollback. Nếu mất phản hồi đúng lúc commit, kiểm tra biên bản `smartcard-demo-resets` và chạy dry-run trước khi thử lại.
- Không sửa các thay đổi sẵn có trong workspace; không commit/push/deploy hay thực hiện reset demo khi chưa được chủ dự án xác nhận.

## Bằng chứng triển khai

Các test dùng replica set và database `vietnam-travel-smartcard-test` riêng. Bao phủ backup/khôi phục dữ liệu BSON và compound index, backup lỗi, hash cũ, rollback sau delete, hoàn chỗ một lần, vô hiệu session, giữ tài khoản/quyền/profiles/seed, phát hành mới không nguồn, callback VNPay/ZaloPay cũ và legacy không hồi sinh dữ liệu, topup cũ không ảnh hưởng intent mới, callback mới/khoản độc lập vẫn settlement một lần. Chữ ký callback, chip receipt, email và ảnh là fixture; không phải kiểm thử thẻ vật lý hoặc thanh toán provider thật.

Ngày **04/12/2026**: **92 unit/hồi quy + 12 reset/MongoDB/API + 15 gateway integration = 119 PASS, 0 FAIL, 0 SKIP**. Review độc lập đã phát hiện ba vấn đề và cả ba đã có kiểm thử tái hiện rồi sửa: phạm vi đơn theo chủ thẻ quá rộng, marker stock sai kiểu và BSON numeric promotion. Khôi phục fixture đã kiểm tra lại cả validator/index và kiểu BSON gốc.

Dry-run trên demo hiện tại: **exit 0, blocked=false**; dự kiến xóa **13 yêu cầu phát hành, 48 log**, cập nhật auth/cardRequired của **2 Admin**, reset authEpoch/chi tiêu của **851 khách**. Hiện không có thẻ/giao dịch/đơn liên quan cần xóa; giữ **1527 đơn** và không cộng chỗ tour. Đây chỉ là preview, **chưa reset thật và chưa tạo backup demo**. Lần demo sau, preview sẽ tính lại theo dữ liệu mới.

### Sửa nhận diện offline, 04/12/2026

Không còn coi cổng 3000 là Website của dự án. Kiểm tra chỉ đọc trên máy xác nhận `com.docker.backend.exe` vẫn nghe cổng **3000**, trong khi offline check **PASS**. Không dừng Docker hoặc dịch vụ khác. Đường dẫn cài đặt npm/npx/IDE không bị dùng làm bằng chứng nhầm dự án; tiến trình tương đối được nhận diện tiếp qua cha–con hoặc fingerprint HTTP trên cổng cấu hình.

Khi có dịch vụ liên quan, lỗi nêu cụ thể, ví dụ `Website Vietnam Travel: PID <pid>, cổng 3002` hoặc `Card Agent Vietnam Travel: PID <pid>, cổng 31999`. Không in toàn bộ command line hoặc key. Hồi quy mới có **20 ca offline**, nằm trong **112 unit/hồi quy PASS**, cùng **12 reset/MongoDB/API PASS**, 0 FAIL/SKIP. Các test backup lỗi, rollback và giữ nguyên điều kiện transaction vẫn qua. Dry-run tiếp tục PASS; **chưa reset thật**.
