# Kiểm kê quyền G5 — 30/11/2026

Trạng thái bản kiểm kê: **SOURCE_REVIEWED**, chưa thay thế kết quả HTTP/browser. Phạm vi gồm toàn bộ 13 file route Admin và 10 file route Client hiện có (bao gồm hai router gốc và notification G5). Các đường dẫn Admin bên dưới có tiền tố `/{pathAdmin}`. Dấu `+` là đồng thời, `hoặc` là một trong các quyền.

## Nền phiên và giao diện

- `routes/admin/index.route.js`: mọi module nghiệp vụ đi qua `auth.verifyToken`; Auth là public theo từng giai đoạn. Mọi request Admin `Cache-Control: no-store`; mutation có Origin phải cùng host. `/`, `/start` chọn landing theo quyền hoặc hồ sơ của chính mình, wildcard kiểm phiên rồi 404.
- `helpers/admin-token.helper.js:resolve`: chỉ token đầy đủ, account active/chưa xóa, đúng email lưu và sessionVersion, Role còn tồn tại. Nếu phiên có cardId hoặc account có cardRequired thì thẻ staff phải đúng chủ, active, current. Frontend không cấp quyền. `auth.middleware.js` tạo effective permissions cho Pug; `requirePermission` và controller phải kiểm server.
- `views/admin/partials/sider.pug`: Dashboard, Category/Tour/Order (gồm lối vào trash), Customer, Card list/issue/checkin/log, Contact và Settings đều có điều kiện quyền. Header/profile là scope phiên bản thân.
- `views/admin/mixins/{admin-list,tour-list-table}.pug` và các trang list: bulk/hàng động phải có cùng quyền với endpoint. Client JS, checkbox disabled, hidden button hoặc URL không phải biện pháp phân quyền.
- Quyền mới tối thiểu cần có: `contact-delete`, `account-admin-delete`, `role-delete`. Chúng gắn hành động thật; không thuộc legacy fallback G1, không tự sửa Role/demo. Cấp lại thẻ dùng tổ hợp `card-issue + card-revoke`, trạng thái nhanh account dùng `account-admin-edit`.

## Admin: route, hành động, guard và bề mặt UI

| Module / method + route | Guard server và scope | UI / ca âm cần giữ |
|---|---|---|
| `GET /dashboard`, `POST /dashboard/revenue-chart` | `dashboard-view`; chart validate khoảng thời gian trước query | Sider, form tháng; thiếu quyền POST trực tiếp bị 403 |
| `GET /category/list` | `category-view` | Menu/list; zero permission không đọc |
| `GET /category/trash` | `category-trash` | Lối vào trash chỉ khi có quyền |
| `GET, POST /category/create` | `category-create`; POST kiểm trước multer | Nút tạo; không upload khi thiếu quyền |
| `GET, PATCH /category/edit/:id` | `category-edit`; ID + ảnh + validation | Link/sửa; view-only không ghi |
| `PATCH /category/delete/:id` | `category-delete` | Nút xóa; xác nhận; direct URL thiếu quyền |
| `PATCH /category/change-multi` | Controller `changeMultiPatch`: delete cần `category-delete`, trạng thái cần `category-edit` | Bulk options theo quyền; không gắn nhãn thiếu guard vì nằm ở controller |
| `PATCH /category/undo/:id` | `category-trash + category-edit` | Trash restore; thiếu một quyền đều từ chối |
| `PATCH /category/delete-destroy/:id` | `category-trash + category-delete` | Trash destroy; kiểm tham chiếu nguyên tử |
| `PATCH /category/trash/change-multi` | Route `category-trash`; controller kiểm `category-edit`/`category-delete` theo option | Bulk all-or-nothing, quyền từng loại |
| `GET /tour/list` | `tour-view` | Menu/list |
| `GET, POST /tour/create` | `tour-create`; POST guard trước upload | Nút tạo, editor/upload |
| `GET, PATCH /tour/edit/:id` | `tour-edit`; POST/PATCH validation ảnh/nội dung | Link/sửa; direct request bị chặn |
| `PATCH /tour/delete/:id` | `tour-delete` | Nút/bulk delete |
| `PATCH /tour/change-multi` | Controller: delete cần `tour-delete`, active/inactive cần `tour-edit` | Bulk options theo quyền |
| `GET /tour/trash`; `PATCH /tour/undo/:id`, `/tour/delete-destroy/:id`, `/tour/trash/change-multi` | Chính sách hiện hữu: `tour-trash` gồm restore/destroy; controller `updateTrash` kiểm lại, tham chiếu đơn chặn destroy | Pug tour-trash hiển thị hai thao tác cùng chính sách; không tự đổi thành quyền mới hoặc kết luận regression chỉ do khác Category |
| `GET /order/list`, `GET /order/edit/:id` | `order-view`; detail đọc | Danh sách/link xem, form read-only nếu thiếu edit |
| `GET /order/trash` | `order-trash` | Lối vào trash |
| `POST /order/edit/:id` | `order-view + order-edit` | Native form POST; chỉ xem không đổi trạng thái |
| `PATCH /order/edit/:id` | `order-edit`; dữ liệu trạng thái hợp lệ, guard ví/vé | Mutation JSON; write-only được theo route contract |
| `PATCH /order/delete/:id` | `order-delete` | Nút xóa chỉ khi đủ quyền |
| `PATCH /order/undo/:id`, `/order/trash/change-multi` | `order-trash + order-edit` | Restore, bulk; không phục hồi quyền truy cập Client |
| `GET /user/list` | `customer-view` hoặc `card-view` hoặc `card-issue`; projection giảm khi chỉ picker thẻ | Menu Customer cùng OR; không suy ra toàn quyền hồ sơ |
| `GET /user/detail/:id` | `customer-view`; controller `tabConfig`: orders thêm order-view; wallet/cards thêm card-view; tickets thêm order-view + (card-view hoặc card-checkin) | Tab/link theo quyền; direct tab thiếu quyền bị chặn trước query |
| `GET /contact/list` | `contact-view` | Menu/list |
| `PATCH /contact/delete/:id`, `/contact/change-multi` (G5 tích hợp) | `contact-delete`; validate toàn bộ ID + transaction | Single/bulk ẩn khi không có quyền; không nhận xóa một phần |
| `GET /setting/list` | website-view hoặc account-admin-view hoặc role-view | Sider và các ô Settings cùng OR |
| `GET /setting/website-info` | `website-view` | Form trường readonly, upload disabled nếu thiếu website-edit |
| `PATCH /setting/website-info` | `website-edit` trước upload; allowlist, conflict ảnh | Save chỉ khi có quyền; giả multipart thiếu quyền không upload |
| `GET /setting/account-admin/list` | `account-admin-view` | List, metadata thẻ; link card chỉ thêm card-view |
| `GET, POST /setting/account-admin/create` | `account-admin-create`; POST trước upload; Role được gán không vượt actor; canonical email lock trong transaction | Nút tạo; forged Role/status/cardRequired theo allowlist; email race |
| `GET, PATCH /setting/account-admin/edit/:id` | `account-admin-edit`; ID + actor/target/Role delegation, self guard, manager cuối | Link/sửa; role checkbox disabled không thay server guard |
| `PATCH /setting/account-admin/status/:id`, `/setting/account-admin/status/:id/:status` (G5) | `account-admin-edit`; tự khóa/manager cuối/high-role bị chặn; tăng sessionVersion | Status nhanh theo cùng quyền sửa, route thứ hai dùng cho list action |
| `PATCH /setting/account-admin/delete/:id` (G5) | `account-admin-delete`; self/high-role/manager cuối; current staff card chặn; Account shared write lock | Delete chỉ có quyền; không tự revoke thẻ/cardRequired |
| `GET /setting/role/list` | `role-view` | List, số nhân viên |
| `GET, POST /setting/role/create` | `role-create`; tập quyền không vượt actor | Nút tạo, checkbox được cấp |
| `GET, PATCH /setting/role/edit/:id` | `role-edit`; tập quyền trước/sau không vượt actor; self guard | Nút/sửa checkbox; forged permissions bị chặn |
| `PATCH /setting/role/delete/:id` (G5) | `role-delete`; không self/high-role/Role còn account nondeleted; cùng Role write lock với assign | Delete theo quyền; race assign/delete |
| `GET /profile/edit`, `PATCH /profile/edit` | Phiên hợp lệ scope `req.account`; allowlist tên/phone/avatar; không gán Role/status/email/cardRequired | Profile/header; readonly email/chức vụ/Role; metadata thẻ riêng tối thiểu |
| `GET /profile/change-password`, `PATCH /profile/change-password` | Phiên bản thân; JSON/origin; mật khẩu cũ + confirm + password policy; CAS password/sessionVersion | Form đổi mật khẩu; không có currentPassword không ghi |
| `POST /upload/image` | tour-create hoặc tour-edit trước multer/storage | TinyMCE/editor upload, direct multipart thiếu quyền bị chặn |
| `GET /card/issue`; `POST /card/issue/prepare`, `/issue/init-confirm`, `/issue/finish`, `/issue/status`, `/issue/cancel` | `card.controller:authenticate`, endpoint `card-issue`; request/issuedBy/actor binding; schema; replace bổ sung card-revoke + step-up theo luồng | Menu issue, workflow động; không nhận requestId/owner khác; current staff card và shared Account lock với delete |
| `GET /card/list`, `/card/detail/:cardId` | `card-view`; projection không private issuance/PIN; target card tồn tại | Menu/list/link detail; actions riêng theo quyền |
| `GET /card/log` | `card-log-view` | Menu log, filter; zero/view-card-only không đọc log |
| `POST /card/status` | lock/unlock: `card-lock`; revoke: `card-revoke + step-up` | Modal trạng thái/revoke; không đổi trạng thái chỉ do card-view |
| `POST /card/reset-pin` | `card-reset-pin + step-up`; PIN do server tạo | Modal xác nhận; không nhận PIN tùy ý/không vượt ownership/op contract |
| `POST /card/topup-cash` | `card-topup + step-up`; cashRequestId idempotent, giới hạn từng lần/ngày | Modal tiền, không tự báo hoàn thành trước receipt |
| `POST /card/profile/build` | `card-edit`; customer active owner, schema/profile + staged commit | Form định danh/chip, current-card guard |
| `POST /card/replace` | `card-issue + card-revoke + step-up`; nghĩa vụ tài chính/vé/source binding | Nút cấp lại cần cả hai quyền |
| `POST /card/step-up/challenge`, `/step-up/verify` | Phiên Admin đầy đủ; thẻ staff current đúng chủ, nonce one-time, signature; không tạo quyền module mới | PIN modal; thiếu thẻ staff/old/foreign/replay bị chặn |
| `POST /card/op/sign`, `/card/op/confirm` | Forward sang Client API dùng `actor`, recheck phiên/quyền theo type; issuing commit phải đúng issuedBy/actor/op | Dynamic staged UI; không chỉ dựa quyền tại lúc tạo op |
| `GET /card/checkin`; `POST /card/checkin/lookup`, `/card/checkin/use` | `card-checkin` ở controller; owner/vé/paid order/counter/receipt theo luồng | Menu/scan/use; không đọc/ghi bằng ID đơn tùy ý |
| `GET /notification/list`, `/notification/count` | Phiên Admin đầy đủ + quyền nguồn order-view hoặc card-view; từng row phải recipientId=req.account.id và còn toàn bộ required permissions | Chuông/list/count ẩn khi không có quyền nguồn; cross-account hoặc thiếu quyền nguồn không rò nội dung/count |
| `PATCH /notification/read/:id` | Cùng guard + row đúng recipient và required permissions hiện hành; thiếu/foreign/hidden row trả 404 | Click link không tự cấp quyền đích; đánh dấu đọc không tác động account khác |
| `PATCH /notification/read-all` | Cùng guard; chỉ unread của recipient, permissions còn hiệu lực, createdAt <= watermark before hợp lệ | Không nhận recipientId/actor/permission từ body; sự kiện mới sau watermark vẫn unread |

## Auth Admin: public có schema, không phải quyền nhân viên

| Route dưới `/account` | Guard/contract | Ca âm |
|---|---|---|
| `GET /login`, `/register`, `/register-initial`, `/forgot-password`, `/otp-password`, `/reset-password` | Render public; trang reset GET không tự cấp grant | Không xem trang đồng nghĩa có quyền reset |
| `POST /login` | JSON/origin + scalar input; canonical ASCII email; giới hạn input/quota; đúng hash + active; ambiguous legacy fail closed | Operator, array, hai account canonical, initial/inactive; cardRequired chỉ preToken |
| `POST /register` | Schema allowlist; shared canonical email lock + transaction; bcrypt <=72 bytes; chỉ initial | Fields privilege, concurrent register/create/edit, deleted historical identity reserved |
| `POST /login-card/challenge`, `/login-card/verify` | preToken stage card, TTL/version; staff active/current đúng owner; one-time nonce/signature | Main/reset token hoặc card locked/revoked/foreign/old không cấp main token |
| `POST /forgot-password` | Thông báo chung; canonical/quota email+IP; không lộ tồn tại account; ambiguous không gửi | Không log OTP; SMTP có mock nhãn riêng |
| `POST /otp-password` | Schema 6 số, quota, one-time TTL; canonical sole account active; version-bound code | Active/inactive duplicate không chọn sole active; replay/expired không grant |
| `POST /reset-password` | resetToken stage + version/passwordTag, active account; newPassword; CAS + sessionVersion; clear cookies, login lại | Main/preToken, password đổi đồng thời, token dùng lại bị chặn; cardRequired giữ nguyên |
| `POST /logout` | Clear token/preToken/resetToken; không làm nghiệp vụ ngoài phiên | Socket phải được invalidation theo phiên bởi tích hợp G5 |

## Socket thông báo

`helpers/admin-notification-socket.helper.js:attach` dùng cùng HTTP server, Engine.IO path mặc định `/socket.io`, namespace `/admin-notifications`. Handshake cùng Origin/Host hoặc Sec-Fetch-Site same-origin, credential chỉ từ cookie token. `current` bắt buộc JWT có exp hữu hạn/chưa hết, đúng stage đầy đủ, `adminToken.resolve` kiểm account/Role/version/card hiện hành và còn quyền nguồn order-view hoặc card-view. Không có client join-room/actor/permission mutation handler. Socket chỉ gửi tín hiệu changed không có dữ liệu nguồn; HTTP refetch kiểm quyền/người nhận lại. Khi mất quyền/phiên/thẻ hoặc hết hạn, reset/disconnect; `disconnectToken` phục vụ logout đúng phiên. Nguồn sự kiện vẫn phải ghi transaction và snapshot recipients theo spec, không dùng kết nối online làm danh sách người nhận.

Không tạo `notification-view` độc lập hoặc tự cấp quyền mới. Read/list/count cùng một điều kiện visibility trên notification đã lưu. Kiểm socket transport/revoke/exp thuộc suite notification của root; bảng HTTP bên dưới không chứng minh socket/browser đã PASS.

## Client: route và ownership/chữ ký

Không gắn quyền nhân viên cho public page, phiên khách hoặc callback gateway. Không kết luận thiếu `requirePermission` ở những route này.

| Route / method | Guard và scope thực tế | Bề mặt/ca âm |
|---|---|---|
| `GET /`, `/tour/detail/:slug`, `/category/:slug`, `/search` | Public; Tour/Category public eligibility tại controller/helper | Không hiện tour inactive/trashed hoặc category không public |
| `GET /cart`, `POST /cart/detail` | Public; ID/quantity, public pricing/data; không ghi quyền staff | Giả giá/quantity không được dùng làm giá đặt tour |
| `POST /contact/create` | Public email schema/canonical; G5 unique và restore soft-delete | Injection, duplicate concurrent, dữ liệu ngoài form |
| `GET /order/checkout-session`; `POST /order/checkout-status`, `/order/create` | Checkout guest cookie ký HttpOnly hoặc customer scope; intent HMAC + TTL + fence/idempotency; giá/stock server transaction | Foreign/missing intent, scope khác, concurrent retry và overflow |
| `GET /order/success`, `/order/processing`, `/order/payment-card`, `/order/payment-zalopay`, `/order/payment-vnpay` | `checkout-access:orderAccessFilter` và trạng thái đơn/phương thức tương ứng; không tin orderId đơn lẻ | ID đơn người khác/khách khác không đọc hoặc trả tiền |
| `POST /order/payment-zalopay-result`, `GET /order/payment-vnpay-result` | Chữ ký gateway và identity/app/amount/reference/status; settlement CAS/transaction | HMAC sai/duplicate/query object/amount sai không paid |
| `GET /account/login`, `/account/card-lock` | Public entry pages; không tự cấp quyền | Không tiết lộ khóa thẻ chỉ bởi mở trang |
| `GET /account/card`, `/account/card/snapshot` | cardAccess/customer token cho dữ liệu | Foreign/stale session không đọc snapshot |
| `GET /account/card/return` | Public trang trung gian trung tính cho cookie Strict sau gateway return, không query dữ liệu riêng hoặc tự khẳng định paid/chip success | Return URL giả không cấp phiên hoặc báo tiền đã lên chip |
| `GET /account/profile`, `PATCH /account/profile/web` | customer-auth required/apiRequired, origin, profile allowlist; ảnh scope request | Không sửa định danh chip/email/owner tùy ý |
| `POST /account/profile/email/challenge`, `/verify`, `/confirm` | Phiên customer + reauth/token epoch + OTP pending-change/ownership lock | Token/email changed, stale challenge, email canonical race |
| `POST /account/card-lock/otp`, `/confirm` | Recovery OTP có quota/TTL/one-time; đúng card/customer; lost lock commit | Xin OTP không khóa ngay; foreign/replay/expired không khóa |
| `POST /card-api/login/challenge`, `/login/verify` | JSON/origin/schema; purpose login-customer, nonce một lần/signature/current owner | Staff card, inactive customer, old/foreign card/replay |
| `POST /card-api/logout` | Xóa customer session/cookie theo contract | Không làm logout Admin |
| `POST /card-api/profile/build`, `/pay/prepare`, `/topup` | customerHandler(required) + schema; req.customer/card/epoch; owner current; amount/gateway/stock server | Staff JWT không giả thành customer hoặc thay ownerId |
| `POST /card-api/topup-zalopay-result`, `GET /card-api/topup-vnpay-result` | Gateway signature + Tx source/reference/amount; không nhầm order callback; chỉ pending-card sau paid | Không giả receipt/credit chip thành công từ return URL |
| `POST /card-api/sync/next`, `/sync/confirm`, `/sync/receipt` | JSON/origin/schema; publicSync chỉ các bước server cho phép; sensitive op phải actor, receipt ký và counter/context hợp lệ | Không có cookie không đồng nghĩa cho phép mọi op; replay/foreign tx và stale signedOpId bị chặn |
| `POST /card-api/op/sign`, `/op/confirm` | `actor`: customer owner + epoch hoặc Admin resolve đầy đủ; type→permission; op.actorId binding, issuing actor riêng | Staged JWT, revoked/locked bound staff card, thiếu quyền/step-up bị chặn |
| Client/Card API wildcard | 404 theo HTML/JSON, không trả một trang công khai thay lỗi API | Không rò dữ liệu qua fallback |

Type→quyền trong `controllers/client/card-api.controller.js:actor`: set-state lock dùng card-lock, state=127 dùng card-revoke; reset-pin dùng card-reset-pin; credit dùng card-topup; write-ticket dùng card-edit hoặc card-checkin; delete-ticket/commit-write thông thường dùng card-edit; use-ticket dùng card-checkin; issuing commit-write dùng card-issue + actor phát hành. Reset-pin/revoke/cash credit cần step-up. Đây là guard thực tế sau tạo op, không được xóa khi chỉnh route.

## Phát hiện và phạm vi kiểm chứng

| Mục | Bằng chứng source | Trạng thái |
|---|---|---|
| Thiếu hành động/quyền delete Contact, AdminAccount, Role | Chưa có delete ở baseline; G5 bổ sung endpoint và ba permission explicit | IMPLEMENTED, TESTED trên fixture; không tự gán Role thật |
| Email Auth lệch canonical và race | Baseline login/register exact email; OTP khác case nhưng không surrounding whitespace; không shared lock | RED đã tái hiện; source sửa trong task Auth, GREEN integration xem báo cáo tổng |
| Chi tiết thẻ đọc log với card-view | Baseline `card.controller:detail` query/render Log không card-log-view trong khi `/log` yêu cầu quyền này | FIXED_TESTED: query và khối nhật ký chỉ có khi `card-log-view`; negative HTTP và query spy trong g5-business-events |
| Bulk Category/Tour có guard tại controller | category.changeMulti/trashChangeMulti, tour.changeMulti/updateTrash | Không có finding thiếu guard route chỉ từ việc nhìn router |
| Tour trash có chính sách tổng hợp sẵn | Route/controller/Pug cùng tour-trash | Giữ contract hiện có; không tự thêm quyền trùng hoặc đổi semantics G2 |
| Profile không đòi account-admin-edit | req.account scope + allowlist/CAS mật khẩu | Đúng self-service contract, không là bypass quyền nhân viên |
| Notification routes/socket và nguồn sự kiện | Đã kiểm kê route/helper hiện có; HTTP guard dựa quyền nguồn, recipient và required permissions; namespace chỉ changed signal | SOURCE_REVIEWED; log HTTP/socket/browser lấy tại báo cáo tổng sau chạy fixture |

Suite đối chiếu: `admin-category`, `g2-admin-lists`, `g3-admin`, `phase1-tour-trash`, `admin-account-setting`, `role-mapping`, `admin-auth`, `g5-auth`, `g5-staff`, `g5-contact`, `g5-permissions`, `card-admin-ops`, `card-status`, `card-replace`, `ticket-checkin`, `card-customer`, `customer-email`, `phase1-guest-checkout`, `order-payment`, `order-card-refund`, `topup`, `card-op`. Có suite hiện hữu không tự đồng nghĩa ca G5 vừa PASS: ghi log/mốc source cụ thể tại báo cáo G5.

`test/integration/g5-permissions.test.js` chuẩn bị chín ca thật qua HTTP/Mongo: anonymous, zero permission và staged JWT, read-only controls, forged direct writes/upload với persisted state, delete-only, high-role delegation, strict/fallback không cấp ba delete mới, notification source/recipient/revoke và audit CLI không đổi documents/indexes. Fixture phải do runner G5 sở hữu và chạy tuần tự; chưa chạy file này không được ghi PASS. Unit `test/g5-data-audit.test.js` đã RED 6 FAIL → GREEN 6 PASS và thêm regression RED1 → GREEN1 chống đăng ký application models; hiện **7 PASS**, gồm phân tích dữ liệu, CLI không đọc DATABASE, masking/không in credential, từ chối mutation flags và giới hạn form login.

## Dry-run dữ liệu và điểm dừng rollout

`scripts/g5-data-audit.js` chỉ đọc bằng native MongoClient, không kết nối Mongoose/model init/autoIndex, không tự đọc `.env` hoặc biến DATABASE. Bắt buộc `--uri` chỉ rõ database; không có chế độ write/apply/backfill/drop-index. Chỉ thực thi với fixture trong lượt G5 này; chưa truy cập demo/live. Email luôn che, URI/credential/hash không xuất vào console hay file; ID được giữ để chủ dữ liệu tìm lại bản ghi. `--out` chỉ tạo file JSON mới, không ghi đè file cũ.

```powershell
node scripts/g5-data-audit.js --help
node scripts/g5-data-audit.js --uri 'mongodb://127.0.0.1:27018/vietnam-travel-smartcard-test' --out '.superpowers/g5/data-audit-fixture.json'
```

Exit 0 = không còn blocker trong phạm vi audit; 3 = cần xử lý/review trước rollout; 2 = input/kết nối/đọc/xuất file lỗi. CLI chỉ in lỗi chung khi driver thất bại để không lộ URI/credential. Report gồm canonical duplicate của Contact và Admin (kể cả deleted), invalid email/legacy formatting, Contact thiếu/sai emailKey, account thiếu trường/active thiếu Role hiện hành và các index bảo vệ. Không tự hợp nhất/xóa/sửa email.

Trước rollout thật cần review dry-run trên đích được chủ dự án cho phép riêng; nếu có duplicate/invalid/active incomplete thì dừng và lập phương án sửa dữ liệu theo ID, không tự chọn tài khoản để giữ. Sau khi xử lý được duyệt, backfill emailKey Contact trong maintenance window được duyệt và tạo/đối chiếu unique partial index `{emailKey:1}` với `unique:true`, `partialFilterExpression:{emailKey:{$type:'string'}}`; giữ khóa `_id` của hai collection email locks. Script này chỉ báo thiếu, không làm các bước đó. Không backfill lowercase vào email Admin cũ bằng dry-run vì token/recovery còn gắn identity lưu; dữ liệu legacy đơn nhất đã được canonical lookup, dữ liệu nhập nhằng phải xử lý riêng.

Matrix nghiệm thu cuối phải chạy: anonymous; phiên hợp lệ zero permissions; view-only; write-only; actor thấp cố gán/sửa/xóa target/Role cao; direct HTTP khi nút ẩn; hidden bulk/modal/dynamic rows; role/session/card revoke trong khi socket mở. Kiểm ở 360/1440 bằng click/form thật, thêm responsive matrix theo spec. Bản kiểm kê source này không tuyên bố đã chạy các lượt đó.
