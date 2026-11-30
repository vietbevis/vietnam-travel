# G5 — Liên hệ, cấu hình, nhân viên, phân quyền và thông báo

Ngày: 30/11/2026. Trạng thái: **APPROVED — chủ dự án đã duyệt triển khai đủ10 mục G5**. Kết quả triển khai/kiểm thử/owner acceptance được ghi riêng tại [G5_REPORT](../../G5_REPORT.md); việc duyệt thiết kế không đồng nghĩa đã nghiệm thu sản phẩm. Chưa commit/push hoặc chuyển G6.

## 1. Mục tiêu và phạm vi được yêu cầu

Hoàn thiện 10 nhóm yêu cầu của chủ dự án: liên hệ nhận tin; thông tin website; tài khoản Admin; nhóm quyền; kiểm kê phân quyền; hồ sơ Admin; đăng nhập/đăng ký/OTP/quên mật khẩu; thông báo Admin Socket.IO; đồng bộ giao diện; kiểm thử desktop/mobile và hồi quy. Tiêu chí là thao tác thật qua HTTP, dữ liệu lưu thật trên fixture riêng, quyền kiểm tại server và bảo toàn cơ chế thẻ đã nghiệm thu.

Đây là phạm vi G5 trong `docs/PROJECT_COMPLETION_PLAN.md`. Không tự triển khai Client G6 hoặc chat/LiveKit G6.5. Theo quyết định30/11/2026, khách tự sửa họ tên/ngày sinh/ảnh chân dung chip đã REMOVED_BY_OWNER, không còn BLOCKED hoặc chờ capability mới; cập nhật qua Admin. Phần Client thuộc G5 gồm đăng ký nhận tin, hiển thị cấu hình và phát sinh thông báo từ nghiệp vụ hiện hữu.

Giữ nguyên các sửa đổi có sẵn của G4/G4.1. HEAD khi khảo sát: `08932ce` trên nhánh `feature/smartcard`; cây làm việc đang có thay đổi. Không checkpoint, commit/push, deploy, thay Role thật hoặc chạy migration trên database demo trong lần thiết kế này. Không sửa secrets, không đổi AID/APDU, `cardRequired`, PIN, nonce, receipt, step-up, ownership, hoặc các hạng mục REMOVED_BY_OWNER.

## 2. Hiện trạng đã xác minh bằng mã nguồn

| Nhóm | Bằng chứng hiện tại | Khoảng thiếu phải xử lý |
|---|---|---|
| Liên hệ | `controllers/client/contact.controller.js` tra `email` nguyên chuỗi rồi `save(req.body)`; `models/contact.model.js` chưa có ràng buộc unique. Admin chỉ có GET list với `contact-view`. | Validation/chuẩn hóa, chống đăng ký đồng thời, lọc/tìm kiếm, xóa riêng/bulk. Phân trang đã có, cần ghép chuẩn G2. |
| Website | Client nạp `settingWebsiteInfo` trong `routes/client/index.route.js`; `setting.controller.js` đã allowlist, xử lý ảnh và xung đột ảnh. | Admin chưa có locals cấu hình chung; header Admin ghi `KMA. Admin`, footer Client ghi bản quyền cố định; layout Admin chưa có favicon. Cần rà title/layout auth và trạng thái không có cấu hình. |
| Tài khoản | `setting.controller.js` đã có create/edit/status trong edit, kiểm quyền gán, chống tự đổi quyền/trạng thái/email/mật khẩu, bảo vệ quản trị viên cuối và tăng sessionVersion. | Chưa có xóa, bộ lọc, tìm kiếm hoặc thông tin thẻ. List đã phân trang nhưng tra Role theo từng dòng. |
| Nhóm quyền | Có create/edit và phân trang, kiểm tập quyền được giao và chống tự đổi quyền mình. | Chưa có xóa, số nhân viên hoặc tìm kiếm. Cần bảo vệ race gán tài khoản vào Role đang xóa. |
| Phân quyền | `config/permission.js`, middleware và controller card đã có nhiều guard. Quyền mới không tự thuộc fallback G1. | Phải kiểm kê toàn bộ route/action/partial động; bổ sung quyền thiếu và sửa lệch giữa menu, UI, route/controller; không suy ra thiếu quyền chỉ vì guard nằm trong controller. |
| Hồ sơ | `profile.controller.js` allowlist tên/điện thoại/ảnh, email chỉ đọc, đổi mật khẩu kiểm mật khẩu cũ và thu hồi phiên; Pug khóa chức vụ/Role. | Thông tin thẻ nhân viên, kiểm đồng bộ ảnh/header, đối chiếu validation browser/server. |
| Auth | `account.controller.js`, `admin-token.helper.js`, `admin-otp.helper.js` có initial/active/inactive, preToken, reset-only, quota, TTL, one-time OTP, phiên gắn thẻ hiện hành. | Đăng ký/login tra email nguyên chuỗi trong khi reset tìm không phân biệt hoa/thường. Cần regression và giải pháp trùng đồng thời không làm nhập nhằng tài khoản cũ. |
| Thông báo | `index.js` hiện `app.listen`; package hiện chưa có Socket.IO; header chưa có chuông. | Nguồn sự kiện bền, lưu người nhận/readAt, HTTP API, Socket.IO, UI chuông/list và kiểm quyền xuyên suốt. |
| Giao diện | Có `admin-list.pug`, `list-pagination.pug`, `admin-pagination.helper.js`, JS danh sách và SweetAlert2. | Áp dụng cho các trang G5; giữ phân trang dạng khoảng kết quả + kích thước + ô chọn trang như G2/G4.1 mới nhất. |

Những kết luận trên là kiểm tra source, **chưa phải bằng chứng runtime hay PASS của G5**. Các số PASS G4.1 trong báo cáo cũ chỉ là lịch sử.

## 3. Cách triển khai được đề xuất

Dùng Express/Mongoose/Pug và các thành phần hiện hữu. Thay đổi theo từng lát có kiểm thử: nền quyền/cấu hình; liên hệ; tài khoản/Role/hồ sơ/Auth; thông báo; browser/hồi quy/bàn giao. Đây là lựa chọn kỹ thuật của người triển khai dựa trên yêu cầu tận dụng code có sẵn.

Phương án viết giao diện hoặc dịch vụ thông báo riêng sẽ tăng bề mặt tích hợp và đi ngược yêu cầu đồng bộ giao diện. Phương án chỉ phát socket sau mỗi request thiếu lịch sử khi offline và có thể mất thông báo khi process dừng. Vì vậy chọn MongoDB lưu sự kiện cùng nghiệp vụ, worker phát và HTTP đọc lại, Socket.IO dùng cùng HTTP server. Dependency mới giới hạn vào Socket.IO và client dùng cho kiểm thử tích hợp; khóa phiên bản qua công cụ quản lý dependency hiện dùng của repo (`yarn.lock`), không nâng thư viện khác.

## 4. Hợp đồng hành vi từng nhóm

### 4.1 Liên hệ nhận tin

- Chỉ nhận email chuỗi hợp lệ, trim và lowercase; không tin `deleted`, `_id`, `deletedBy` hoặc field ngoài form. Giới hạn độ dài và lỗi thân thiện.
- Một email chuẩn hóa chỉ có một bản ghi canonical. Cùng email đang đăng ký trả thông báo đã đăng ký; hai request đồng thời chỉ một request tạo mới. Dùng unique key chuẩn hóa và bắt lỗi duplicate ở DB, không chỉ check trước save.
- Xóa là **xóa mềm**, lưu người/thời điểm xóa. Email đã xóa có thể đăng ký lại bằng cách khôi phục chính bản ghi đó; hai lượt khôi phục đồng thời không sinh bản sao và chỉ một lượt thắng chuyển trạng thái. Giữ lịch sử thời điểm tạo, ghi thêm thời điểm đăng ký lại nếu cần hiển thị ngày đăng ký hiện hành.
- Dữ liệu cũ: báo cáo read-only email không hợp lệ/trùng sau chuẩn hóa trước migration. Không tự gộp/xóa dữ liệu demo. Cung cấp script dry-run và hướng dẫn rollout index/backfill; nếu còn trùng thì dừng rollout, yêu cầu xử lý dữ liệu riêng.
- Admin tìm email literal, lọc khoảng ngày đăng ký theo múi giờ Việt Nam, reset, paging mặc định 10 và size 5/10/20/50/100. Đếm và truy vấn cùng điều kiện, thứ tự ngày giảm dần + `_id`.
- Xóa một và nhiều mục cần `contact-delete`; xem cần `contact-view`. Bulk xác minh tập ID giới hạn kích thước, quyền và toàn bộ bản ghi trước khi ghi trong transaction; dữ liệu thay đổi trả xung đột rõ ràng. Chỉ chọn các dòng trang hiện tại; xác nhận trước xóa, clamp trang sau xóa.

### 4.2 Thông tin website

- Một loader/shared helper cung cấp cấu hình an toàn `{}` cho Admin, trang Auth và Client. Query theo request để lần mở/tải trang sau lấy dữ liệu mới, không cache vô thời hạn. Request callback cổng thanh toán không bị buộc tải cấu hình phục vụ giao diện.
- Áp dụng websiteName/logo/favicon/phone/email/address lên các vị trí hiển thị tương ứng: head/title/favicon, header, footer, thông tin liên hệ và layout đăng nhập/đăng ký/reset. Chỉ thêm nơi phù hợp bố cục hiện hữu; không nhét mọi trường vào mọi trang.
- Thay chuỗi thương hiệu cố định bằng cấu hình. Placeholder ví dụ email, địa chỉ khách/đơn hàng snapshot và thông tin pháp lý lịch sử không tự đổi theo thông tin doanh nghiệp.
- Logo/favicon thiếu có fallback chữ/không render ảnh lỗi. URL ảnh mới tránh cache favicon cũ; giữ thao tác giữ/xóa/thay ảnh tường minh, guard trước upload và cleanup ảnh upload mới khi lưu thất bại. Không xóa tài nguyên ảnh dùng chung.
- Cấu hình dùng cho hiển thị không thay SMTP credential, callback origin, khóa gateway hay cấu hình bảo mật server. Test thiếu settings, đổi đủ sáu trường, xóa/thay ảnh, lỗi storage/DB và mở lại cả hai phía.

Phần bổ sung mục4.2 theo yêu cầu trực tiếp30/11: URL Facebook/YouTube/Zalo/TikTok/Instagram, thông tin người nhận ngân hàng và QR dùng cơ chế ảnh hiện có. Client5 biểu tượng và thông tin chuyển khoản giỏ/đơn sở hữu; đơn chưa paid cần nhân viên đối chiếu tiền thực nhận. MoMo REMOVED_BY_OWNER, không phát triển mới, giữ tra cứu lịch sử. Chi tiết tại [kế hoạch bổ sung](../plans/2026-11-30-g5-website-payment.md).

### 4.3 Tài khoản Admin và thẻ nhân viên

- Tìm tên/email/điện thoại literal có escape; lọc nhóm quyền, chức vụ `positionCompany`, initial/active/inactive và tình trạng thẻ; nguồn lựa chọn lấy từ DB. Paging cùng chuẩn chung. Batch query Role/Card, tránh query theo từng dòng.
- Thẻ phân biệt chưa từng phát hành, đang phát hành, thẻ hiện hành active/locked và chỉ còn thẻ cũ revoked/failed. Không dùng `cardRequired` để giả định đã phát hành thành công. Hiển thị badge và mã/trạng thái đúng dữ liệu `Card.cardType='staff'`, `ownerId`.
- Link tới chi tiết thẻ chỉ xuất hiện khi có `card-view`; endpoint đích vẫn kiểm quyền hiện hữu. Không cấp quyền quản lý thẻ chỉ vì có quyền xem tài khoản. Người dùng xem hồ sơ bản thân được xem phần metadata tối thiểu của thẻ riêng ở 4.6.
- Tạo/sửa/thay trạng thái giữ allowlist, kiểm Role còn tồn tại và giới hạn quyền của actor tại lúc ghi, validation email/mật khẩu và ảnh hiện hữu. Thay trạng thái nhanh dùng `account-admin-edit`, không cần một quyền trùng nghĩa mới.
- Xóa mềm dùng quyền mới `account-admin-delete`, không tự xóa chính mình, không xóa account cao quyền hơn, không làm mất quản trị viên hợp lệ cuối cùng. Vô hiệu phiên bằng sessionVersion và giữ lịch sử tham chiếu.
- Tài khoản đang có thẻ staff hiện hành (issuing/active/locked) phải kết thúc phát hành hoặc thu hồi theo luồng thẻ hiện có trước khi xóa. Thông báo lý do và chỉ dẫn trang liên quan theo quyền; không tự thu hồi chip hoặc gỡ `cardRequired`. Khóa tài khoản vẫn chặn phiên/login ngay cả khi thẻ còn active.
- Xóa account và phát hành/cấp lại thẻ staff phải cùng ghi khóa/version trên document Account trong transaction trước khi kiểm thẻ/owner. `issuePrepare` hiện chỉ `Account.exists` trong transaction, chưa có tranh chấp write với xóa; phải thêm guard dùng chung cho cả hai phía. Nếu xóa thắng trước thì không tạo Card; nếu phát hành thắng trước thì xóa bị chặn bởi thẻ issuing. Kiểm cả hai thứ tự bằng hai tiến trình; giữ cleanup upload/issuance hiện có khi owner không còn hợp lệ. Các bước init/finish vẫn kiểm owner active/chưa xóa theo contract thẻ.
- Guard admin cuối phải được kiểm trong transaction và cùng khóa tập quản trị viên với các luồng đổi Role/trạng thái hiện hữu, kể cả hai thao tác quản trị viên khác nhau chạy đồng thời.

### 4.4 Nhóm quyền

- Tìm tên/mô tả literal, paging chuẩn; đếm account chưa xóa đang gán Role, gồm active/inactive/initial. Chuẩn hóa quan hệ ObjectId dạng chuỗi để không bỏ sót tham chiếu cũ khác hoa/thường.
- Xóa mềm dùng quyền mới `role-delete`. Chặn Role của actor, Role vượt phạm vi quản lý và bất kỳ Role đang có account chưa xóa. Không tự bỏ gán Role hoặc xóa nhân viên.
- Chống race bằng cùng write lock/version trên Role giữa create/edit/activate account, đổi Role account và xóa Role; check count và xóa ở trong transaction. Transaction đơn thuần với các document khác nhau chưa đủ tránh write skew.
- Tạo/sửa Role tiếp tục chỉ nhận permission key được công bố, chặn quyền cao hơn actor và chặn tự đổi quyền. Khi thay quyền, thu hồi phiên thành viên như hiện tại; bảo vệ quản trị viên cuối.

### 4.5 Kiểm kê quyền toàn website

- Lập bảng route + method + thao tác + quyền/ownership/step-up + menu/nút + ca âm, cho mọi module đã có: Dashboard, Category, Tour, Order, Customer, Contact, Settings, AdminAccount, Role, Profile, Auth, upload, Card issue/replace/status/PIN/topup/profile/op/receipt/log/check-in và các API Client/callback tương ứng.
- Public page/Auth/reset/Client-owned API/callback không dùng quyền nhân viên một cách máy móc. Chúng vẫn cần schema, token đúng giai đoạn, ownership/chữ ký/nonce theo contract hiện có. Hồ sơ bản thân là quyền phiên hợp lệ có scope, không phải quyền sửa mọi nhân viên.
- Bổ sung tối thiểu `contact-delete`, `account-admin-delete`, `role-delete`. Các hành động vốn có quyền tổng hợp như cấp lại thẻ (`card-issue` + `card-revoke`) vẫn hiển thị/kiểm theo tổ hợp hiện hữu, không tạo quyền mới trùng nghĩa. Quyền thiếu khác chỉ thêm sau đối chiếu action thật.
- Menu và nút dùng cùng effective permissions với server. Hành động không đủ quyền không render cả trong modal, hàng động và bulk. Truy cập trực tiếp/HTTP giả lập vẫn bị từ chối trước upload/ghi dữ liệu; list/detail không rò rỉ trường nhạy cảm.
- Giữ tập kích hoạt legacy fallback G1; quyền mới phải được gán tường minh. Không âm thầm cấp quyền mới cho Role thật hoặc đổi env fallback. Chuẩn bị bảng gán/dry-run cho rollout riêng, kiểm strict và fallback trên fixture.
- Không cho actor cấp, gán hoặc sửa một Role/target vượt tập effective permissions của mình; kiểm cả trạng thái hiện tại của target và trạng thái định gán. Kiểm lại quyền/phiên tại server, không tin checkbox disabled.

### 4.6 Thông tin cá nhân Admin

- Giữ tên/điện thoại/ảnh được sửa qua form hiện tại; email đăng nhập, chức vụ, Role, trạng thái account, cardRequired và trạng thái thẻ chỉ đọc.
- Thêm khối metadata thẻ staff của chính account: mã, trạng thái, ngày phát hành, trạng thái hiện hành hoặc chưa phát hành. Không đưa issuance/PIN/private credential, không tự đọc chip hoặc giả hiển thị PIN còn lại. Người có `card-view` có thể mở chi tiết; người không có chỉ thấy metadata tối thiểu bản thân.
- Đổi mật khẩu tiếp tục đòi mật khẩu cũ, kiểm confirm, cập nhật nguyên tử và đăng xuất mọi phiên cũ. Không reset PIN hay bỏ bước đăng nhập bằng thẻ. Kiểm header/avatar sau lưu, lỗi provider và conflict ảnh.

### 4.7 Đăng nhập, đăng ký và quên mật khẩu

- Rà thống nhất trim/canonical email giữa đăng ký/create/edit/login/OTP, chống duplicate đồng thời và operator injection. Tài khoản cũ nhập nhằng email sau chuẩn hóa phải fail closed và được liệt kê trong dry-run; không chọn ngẫu nhiên một account. Không tự đổi email tài khoản thật.
- Đăng ký luôn initial, không nhận Role/status/cardRequired từ client; chưa kích hoạt hoặc inactive không vào hệ thống bằng password, preToken, resetToken hoặc socket.
- Password đúng với cardRequired chỉ tạo preToken có TTL; challenge/verify phải đúng chủ/thẻ staff active hiện hành, nonce một lần, counter/chữ ký và stage. Thẻ locked/revoked/old, replay hoặc hủy PIN không tạo phiên hoàn chỉnh.
- Forgot-password giữ thông báo chung, quota theo email/IP, không log OTP; OTP đúng hạn dùng một lần, gửi lại vô hiệu mã cũ theo policy hiện có. Reset token chỉ phục vụ đổi mật khẩu, không cấp quyền Admin. Account/thẻ/Role thay đổi giữa các bước phải bị chặn theo guard hiện hữu.
- Reset mật khẩu tăng sessionVersion, xóa preToken/resetToken, giữ `cardRequired` và yêu cầu đăng nhập lại. Kiểm SMTP mock riêng; gửi mail thật là một lớp nghiệm thu khác.

### 4.8 Thông báo Admin Socket.IO

**Nguồn dữ liệu và chống mất/trùng**

- Tạo bản ghi sự kiện bền trong cùng transaction với chuyển trạng thái nghiệp vụ. Event key duy nhất theo loại + ID nguồn + lần chuyển trạng thái; gateway retry, HTTP retry, transaction retry và worker restart không tạo lại thông báo.
- Những đường hiện đang ghi đơn/thanh toán không có transaction chung phải được đưa vào wrapper/session phù hợp để ghi event atomically; không ghi outbox sau commit một cách best-effort rồi tuyên bố bảo đảm không mất.
- Ruling triển khai để giữ luồng đã hoạt động: thanh toán đơn guest legacy vẫn hỗ trợ standalone. Lưu snapshot event trong chính một Order CAS chuyển paid (embedded outbox), rồi worker ghi event bền trước khi bỏ marker bằng identity CAS. Bảo đảm nghiệp vụ và event cùng một atomic document write; các luồng linked/card tiếp tục transaction hiện hữu. Đây là cách thực hiện invariant nguyên tử, không hạ cấp thành hai update sau commit.
- Worker đọc event, fan-out tới nhân viên đủ điều kiện, lưu notification per recipient với unique `(eventKey, recipientId)` rồi phát. Có lease/retry bounded, log lỗi không chứa dữ liệu bí mật và graceful shutdown. Process dừng giữa các bước có thể xử lý lại; unique key chặn trùng.
- Người nhận là account active, chưa xóa, Role tồn tại và có quyền đích tại thời điểm sự kiện. Snapshot danh sách recipient ID tối thiểu trong transaction sự kiện; worker và mọi lần đọc/phát vẫn đối chiếu lại quyền hiện hành. Nhân viên được cấp quyền về sau không tự nhận backlog trước lúc mình có quyền; thu hồi quyền làm ẩn ngay cả unread count. Không fan-out người nhận chỉ dựa theo connection đang online.
- Notification lưu event ID, recipientId, loại, resource type/ID, required permissions, nội dung tối thiểu, createdAt và readAt. Không chứa PIN, OTP, token, APDU hoặc payload tài chính/thông tin cá nhân đầy đủ. Link nội bộ được server dựng từ allowlist, không nhận URL tùy ý từ client.

**Loại và điều kiện phát**

| Sự kiện | Điểm nghiệp vụ cần gắn | Quyền nhận và trang đích |
|---|---|---|
| Đơn mới | Sau tạo Order + giữ tồn kho thành công trong transaction `client/order.createPost`; retry cùng checkout intent không phát lại | `order-view`, trang xem đơn hiện có `/order/edit/:id` |
| Thanh toán thành công | Chỉ chuyển unpaid → paid đã xác minh tiền/chữ ký/receipt tại helper thanh toán và nhánh card | `order-view`, trang đơn; topup gateway riêng theo quyền xem thẻ và nguồn giao dịch |
| Khách báo mất thẻ | Sau OTP báo mất hợp lệ và lock đã commit, không phải lúc xin OTP hoặc mọi lần nhân viên khóa | Đồng thời `card-view` + `card-lock`, chi tiết thẻ |
| Hoàn tiền | Khi hủy/khởi tạo credit hoàn đã commit và khi credit lên chip được xác nhận, phân biệt hai thông điệp | `order-view` đối với metadata đơn; link/thông tin thẻ chỉ khi có thêm `card-view` |
| Cần đối soát | Chỉ khi trạng thái bền chuyển sang reconciliation/uncertain hiện hữu, gồm topup, credit/debit/receipt/check-in theo guard hiện có | Đích đơn cần `order-view`; đích thẻ cần `card-view` + `card-log-view`, thêm quyền thao tác nếu hiển thị nút xử lý |

Không dùng sự kiện timeout phía browser làm bằng chứng tiền đã hoàn/thẻ đã khóa. Nhánh đang chờ receipt phải ghi thông báo chờ đối soát đúng bản chất. Nội dung ghi có hoàn chờ đồng bộ không được nói tiền đã ghi lên chip.

**Predicate và thời điểm đối soát**

- Với Tx chuyển sang `status='reconciliation'`, phát ngay khi chuyển trạng thái commit, key theo txRef + trạng thái; callback lặp không phát thêm.
- `Tx.sent`, `Op.prepared`, `writeSignedAt` và `checkinOpId` đơn độc là đang chờ xác nhận, không phát cảnh báo ngay. Tại lần ký lệnh tạo trạng thái chờ, ghi một watch bền trong cùng transaction, gồm opId/txRef/orderId/itemIndex phù hợp và bản sao deadline `Op.expireAt` hiện hữu. Không thay thời hạn hoặc guard lệnh thẻ.
- Worker khi qua deadline mới đối chiếu nguồn bền: debit/credit chưa có receipt done; check-in còn đúng checkinOpId và chưa checkedInAt; write/delete-ticket vẫn còn marker của lệnh chưa được confirm. Nếu chứng cứ hoàn tất đã được ghi thì đóng watch, không phát. Nếu vẫn thiếu xác nhận thì tạo duy nhất thông báo **Chưa nhận xác nhận, cần kiểm tra đối soát**, không nói giao dịch thất bại và không sửa tiền/vé/trạng thái chip. Key theo chính opId; retry cùng op không tạo thêm cảnh báo.
- `CardOperation` hiện có TTL nên watch phải giữ đủ định danh/deadline độc lập với document Op, còn kết quả giải quyết đối chiếu Order/Tx/receipt/marker hoặc đánh dấu watch resolved cùng transaction confirm thành công. Không coi Op bị TTL xóa là bằng chứng thành công hay thất bại. Lỗi confirm đã lưu chỉ có thể báo sớm nếu kiểm lại đúng operation còn unresolved và actor hợp lệ; lỗi schema/quyền/replay không tạo cảnh báo nghiệp vụ. Có thể giữ mọi nhánh chưa chắc chắn đến deadline để tránh thông báo sai.
- Đây là giám sát trạng thái chờ đã có, không thêm giao thức biên nhận check-in, tự đối soát chip, tự retry APDU hoặc cơ chế khóa slot đã REMOVED_BY_OWNER. Fixture phải kiểm trong hạn không báo, qua hạn unresolved có báo, confirm trước hạn không báo và mất HTTP ACK sau commit không báo sai.

**HTTP, socket và quyền**

- HTTP API có list phân trang/lọc đã đọc/chưa đọc, count, mark-one và mark-all; luôn scope theo recipient từ phiên. Mark-one idempotent; ID của người khác trả từ chối/không tìm thấy. Mark-all dùng watermark snapshot để thông báo đến sau click vẫn chưa đọc.
- Socket.IO gắn `http.createServer(app)`, cùng server/port với Express và worker. Client dùng cookie HttpOnly hiện có; không đưa JWT vào JS/localStorage, không nhận accountId/permissions/room tùy ý từ browser.
- `allowRequest` kiểm Host/Origin cho cả polling và WebSocket cùng nguồn; CORS không được coi là xác thực. Handshake dùng `adminToken.decode/resolve`, chặn pre/reset token, account inactive/deleted, sessionVersion cũ, Role mất và thẻ không còn hợp lệ.
- Middleware kết nối không đủ cho toàn bộ vòng đời socket: kiểm lại phiên/quyền trước mỗi delivery, có timeout theo JWT exp, đóng mọi socket của account khi logout/đổi mật khẩu/đổi Role/khóa account/khóa-thu hồi-cấp lại thẻ và recheck định kỳ dự phòng. Các nhánh mutation card hiện hữu phải gọi cơ chế invalidation sau commit. Không tái xác thực bằng credential do client tự khai.
- Socket phát tín hiệu notification ID hoặc invalidation tối thiểu; nội dung/count lấy từ API đã kiểm quyền. Khi reconnect, refetch danh sách/count từ DB; sự kiện cũ phát lại không nhân đôi hàng hoặc số chuông. Không coi room permission cũ là bằng chứng quyền hiện hành.
- Không cần quyền `notification-view` trùng với quyền nghiệp vụ: có ít nhất một nhóm sự kiện được phép mới hiện chuông/menu; quyền nguồn được kiểm cho từng thông báo và khi mở trang đích.

**Giao diện**

- Chuông Font Awesome trong header, badge unread, dropdown preview, đọc từng mục, đánh dấu tất cả và Xem toàn bộ. Bấm thông báo thực hiện mark-one rồi điều hướng link nội bộ, không cấp quyền truy cập đích. Lỗi mark/read hiển thị trạng thái và không giả thành công.
- Trang toàn bộ dùng layout/filter/search/paging đã có, empty/loading/error phù hợp; dropdown đóng bằng Escape/click ngoài, keyboard vào từng nút/link, nhãn accessible, hiển thị gọn trên mobile. Số unread lấy DB, không cộng/trừ mù theo mỗi socket event.
- Mất kết nối có trạng thái và reconnect tự đồng bộ; dữ liệu đã lưu vẫn xem được qua HTTP. Không chuyển thành polling thay cho yêu cầu Socket.IO.

Tài liệu chính thức đã đối chiếu ngày 30/11/2026: [middleware chạy một lần mỗi kết nối](https://socket.io/docs/v4/middlewares/), [delivery mặc định và yêu cầu lưu sự kiện](https://socket.io/docs/v4/delivery-guarantees/), [giới hạn CORS và allowRequest](https://socket.io/docs/v4/handling-cors/). Những lựa chọn authorization, recipient snapshot và outbox ở trên là thiết kế của dự án.

### 4.9 Chuẩn giao diện dùng chung

Giữ CSS/layout/form/file upload/SweetAlert2 đã nghiệm thu. Dùng `admin-list.pug`, `list-pagination.pug`, `admin-pagination.helper.js`, handler `data-list-*`. Kích thước 5/10/20/50/100; thay lọc/size về trang 1; search Enter/nút; select tự áp dụng theo mẫu hiện hành; giữ URL lọc khi chuyển trang/quay lại. Checkbox 18 × 18, chọn tất cả trong trang, indeterminate, label click và keyboard. Không khôi phục bộ đếm chọn đã bỏ ở G2.1. Không thêm bộ icon hoặc kiểu modal/phân trang mới.

Minh họa bố cục giữ theo G2:

```text
Tiêu đề                              [Tạo mới nếu có quyền]
[Bộ lọc 1] [Bộ lọc 2] [Khoảng ngày] [Xóa bộ lọc]
[Tìm kiếm ................]          [Hành động bulk] [Áp dụng]
[ ] | Dữ liệu thật | Trạng thái | Hành động theo quyền
Kết quả x–y / tổng         [Số dòng: 10] [Trang: 1]
```

## 5. Kiểm thử và bằng chứng phải bàn giao

| Nhóm | Điều kiện đạt tối thiểu |
|---|---|
| Contact | Email malformed/field injection, trim/case, hai request đồng thời, đăng ký lại sau soft delete, filter/date/count, single/bulk rollback, quyền view/delete, clamp sau xóa |
| Settings | Thiếu bản ghi; đổi tên/logo/favicon/phone/email/address nhìn thấy ở Admin/Auth/Client; ảnh giữ/xóa/thay, conflict, DB/storage fail; tải lại có dữ liệu mới |
| Account/Role | CRUD, status, tất cả filter, exact count/paging; thẻ staff các trạng thái; chặn xóa có thẻ hiện hành; race xóa account/phát hành staff cả hai thứ tự; Role in use; race gán/xóa; hai admin cùng xóa/khóa/hạ quyền; target cao quyền; session invalidation |
| Permissions | Route/action inventory có mỗi hàng PASS/FAIL/NOT_RUN; anonymous, zero-permission, view-only, write-only, grant subset, owner; URL trực tiếp, request giả và upload trước guard; strict/fallback |
| Profile/Auth | Avatar/header, field chỉ đọc, mật khẩu cũ sai, login pending/inactive, duplicate/case/race, quota/OTP TTL/replay/resend/mail failure, pre/reset token không truy cập Admin/socket, card login và recovery cũ |
| Notifications | Sự kiện thật trên fixture, rollback không có event, retry không trùng, process crash/restart fan-out, watch trong hạn/quá hạn/TTL/confirm mất ACK, offline/reconnect, cross-account ID, role revoke khi socket mở, exp/logout/card invalidation, read/read-all race, count/list nhất quán, click đúng đích và không rò rỉ payload |
| UI và hồi quy | Render mọi view G5 và các partial/layout bị ảnh hưởng; click/form/modal thật ở 360/1440; matrix 320/360/390/768/1024/1440; keyboard/label, không tràn toàn trang, console/request/DB; G2/G3/G4 cùng checkout/thanh toán/hoàn/vé/check-in |

Dùng `test/helpers/db.js`: chỉ loopback database `vietnam-travel-smartcard-test`, replica set riêng, integration chạy tuần tự. Tái sử dụng runner `.superpowers/g31/run-suites.cjs` và launcher `scripts/acceptance-g1.cjs`/`acceptance-g1-web.cjs` theo guard sở hữu Run ID. Cổng đang bận không dừng process của phiên khác; dùng cấu hình/fixture riêng và dừng đúng các process do lượt G5 tạo. SMTP/CDN/gateway dùng mock có nhãn; Card Agent dùng jCardSim riêng.

Viết regression có ý nghĩa trước phần sửa logic, ghi RED → GREEN cho lỗi đã tái hiện. Khi hoàn tất chạy unit toàn bộ, integration toàn bộ, Applet/Agent, Pug và browser; nếu hạ tầng làm thiếu suite thì ghi NOT_RUN/SKIP đúng lớp, không cộng thành PASS. Mobile viewport Chromium là bằng chứng responsive, chưa là điện thoại vật lý; nghiệm thu thiết bị thật và thẻ thật phải ghi riêng khi có điều kiện.

Bàn giao `docs/G5_REPORT.md`, cập nhật tracker/kế hoạch/test report/manual guide theo phạm vi G5, danh sách route/view đã kiểm, file/function anchors, log/ảnh, hướng dẫn owner retest và những giới hạn thực tế. IMPLEMENTED/TESTED không tự chuyển thành DONE hay owner accepted.

## 6. Lựa chọn kỹ thuật và việc còn để người triển khai quyết định

Các mặc định đã đề xuất ở đây: xóa mềm; liên hệ đã xóa đăng ký lại trên cùng bản ghi; chặn xóa account có thẻ hiện hành; filter gồm cả chức vụ lẫn Role; xem metadata thẻ riêng qua hồ sơ; không thêm quyền notification độc lập; recipient tại thời điểm sự kiện và tái kiểm quyền; notification bền với outbox; một HTTP server; giữ bộ lọc/phân trang đã nghiệm thu. Các lựa chọn này cần chủ dự án duyệt cùng đặc tả.

Người triển khai được quyết tên helper/model/API chi tiết, index phụ, giới hạn batch/retry hợp lý, cách tổ chức worker và test fixture trong các hợp đồng trên. Không tự thay chính sách bảo mật hoặc retention dữ liệu thật. Không cần xây adapter nhiều node, Redis, push/email thông báo, chat hoặc dịch vụ mới cho phạm vi G5.

Sau khi đặc tả được duyệt, lập kế hoạch thực thi cụ thể theo `superpowers:writing-plans`, triển khai đủ phạm vi được giao và dừng tại nghiệm thu G5. Chưa chạy migration/backfill/index mới trên dữ liệu demo, chưa sửa Role thật; các bước đó cần kết quả dry-run có thể review riêng.

## 7. Review thiết kế và kiểm tra nền trong lượt khảo sát

Review độc lập đã yêu cầu bổ sung khóa Account chung khi xóa/phát hành thẻ staff và predicate/thời điểm thông báo đối soát. Hai điểm đã được ghi tại 4.3 và 4.8; lượt review lại kết luận không còn câu hỏi quan trọng chặn lập kế hoạch. Đây là review thiết kế, không thay nghiệm thu của chủ dự án.

Đã chạy Node unit hiện tại: **254 PASS, 0 FAIL, 0 SKIP**; biên dịch Pug: **73/73**. Log Node: `.superpowers/g31/g5-baseline-run-QeXa6E/node.log`.

Integration lượt đầu: **377 PASS, 39 FAIL, 0 SKIP** do `card-admin-ops.test.js` và `card-replace.test.js` bắt buộc URI Mongo cổng 27018 trong before-hook, trong khi fixture dùng cổng 27038. Những lỗi khởi tạo này chưa là bằng chứng lỗi nghiệp vụ. Không sửa assertion hoặc bỏ guard để chạy. Log: `.superpowers/g31/g5-baseline-run-QeXa6E/integration.log`.

Sau khi xác nhận cổng 27018 trống, đã chạy lại toàn bộ integration trên replica set mới do runner sở hữu: **416 PASS, 0 FAIL, 0 SKIP**, exit code 0. Log: `.superpowers/g31/g5-baseline-port18-run-yj3HUF/integration.log`. Lệnh: `$env:G2_MONGO_PORT='27018'`, `$env:G2_AGENT_PORT='32058'`, `node .superpowers/g31/run-suites.cjs g5-baseline-port18 'test/integration/*.test.js'`. Kết quả nền tổng cộng Node/Mongo **670 PASS**, chỉ áp dụng cho source hiện tại trước triển khai G5.

Không chạy Applet/Agent test Java hoặc browser nghiệm thu G5 trong lượt thiết kế. Agent jCardSim chỉ được dùng làm hạ tầng cho các ca Node/Mongo hiện tại. Chưa cài dependency, chưa sửa product code, chưa ghi database demo hoặc Role thật.
