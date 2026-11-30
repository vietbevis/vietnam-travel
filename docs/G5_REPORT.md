# G5 — Admin, phân quyền và thông báo

Ngày bàn giao: 30/11/2026. Trạng thái: **IMPLEMENTED, TESTED trên fixture; chờ chủ dự án nghiệm thu 10 nhóm**. Lượt bổ sung mới nhất: **774 PASS Node/Mongo,0 FAIL,0 SKIP**, Pug76/76, browser342 checks +18 nhóm G5 +6 nhóm mạng xã hội/chuyển khoản. Mốc G5 trước bổ sung đạt1.059 PASS gồm297 Applet/Agent,9 nhóm browser G4; giữ bằng chứng lịch sử, không cộng vào lượt mới. Chưa commit/push hoặc chuyển G6. Đặc tả đã được duyệt trước triển khai: [G5 design](superpowers/specs/2026-11-30-g5-admin-design.md). Kế hoạch và ledger: `docs/superpowers/plans/2026-11-30-g5-admin.md`, `.superpowers/g5/progress.md`.

## Bổ sung mạng xã hội và chuyển khoản · 30/11/2026

- Admin **Cài đặt → Thông tin website** có Facebook, YouTube, Zalo, TikTok, Instagram; họ tên chủ tài khoản, số tài khoản (chuỗi giữ số 0 đầu), ngân hàng và ảnh QR. Tận dụng form, FilePond/native fallback, validation, quyền `website-view/edit` và cơ chế giữ/thay/xóa ảnh/CAS/cleanup có sẵn; không thêm dependency.
- Client có đúng **5** biểu tượng theo thứ tự trên, lấy URL từ cấu hình. Liên kết mở tab mới có `noopener noreferrer`; URL trống hiện biểu tượng chưa cấu hình, không dẫn tới `#`. Từ chối giao thức không an toàn và thông tin đăng nhập nhúng trong URL. Thay Viber cũ bằng Zalo; bốn brand khác dùng Font Awesome hiện hữu, Zalo dùng [asset chính thức và ghi nguồn](../public/assets/images/ZALO_ATTRIBUTION.md).
- Chọn chuyển khoản trong giỏ để xem người nhận/QR. Sau đặt đơn, trang thành công của đúng chủ đơn hiển thị **mã đơn làm nội dung chuyển khoản và tổng tiền từ server**. Chỉ hiện hướng dẫn trên đơn bank chưa thanh toán, chưa hủy. Thiếu thông tin nhận tiền thì hướng dẫn liên hệ nhân viên. Cấu hình hiển thị theo lần tải trang; không sửa dữ liệu người đặt.
- **MoMo: REMOVED_BY_OWNER / không phát triển.** Đã bỏ lựa chọn Client/Admin và loại khỏi allow-list tạo/đổi phương thức. Giữ bản ghi cũ, hiển thị “MoMo (ngừng hỗ trợ)” chỉ để tra cứu, không tạo route thanh toán MoMo mới. VNPay, ZaloPay, tiền mặt, ví thẻ và guard hiện có được giữ.
- QR do Admin cung cấp, không tự tạo bằng API bên ngoài và không tự xác nhận đã nhận tiền. Admin cần kiểm tài khoản/QR khớp nhau trước khi lưu; nhân viên chỉ xác nhận paid sau đối chiếu tiền thực nhận. Chưa nhập thông tin nhận tiền hoặc URL thật vào database demo.
- Bằng chứng trình duyệt mới: `.superpowers/g5-website/result.json` và ảnh Admin/cart/order360/1440, RunID `bcb5434818a6003d`. **6 nhóm mới PASS**, upload có lưu DB, icon/font/bàn phím, checkout bank unpaid và ownership; **18 nhóm G5 cũ +342 kiểm viewport PASS**, không page error. Nhà cung cấp là mock, ảnh test không phải QR ngân hàng thật; không coi đây là bằng chứng quét QR/chuyển tiền thật hay điện thoại vật lý.
- Kế hoạch: [website-payment](superpowers/plans/2026-11-30-g5-website-payment.md). Nghiệm thu: [G5-02A](MANUAL_TEST_GUIDE.md#g5-02a--mạng-xã-hội-và-chuyển-khoản). Chưa commit/push/G6; chờ chủ dự án nghiệm thu.
- Hồi quy toàn bộ Node/Mongo sau bổ sung: **294 unit +480 integration =774 PASS,0 FAIL,0 SKIP**, log `.superpowers/g31/g5-website-verified-run-kLA6G6/`. Có12 ca mới (7 unit +5 integration); **76/76 Pug** và syntax các JS/CJS sửa PASS. Applet266/Agent31 thuộc lượt G5 trước, source Java không đổi, không cộng thành lượt chạy mới. Hai lỗi harness ban đầu (thiếu locals permissions; assertion nút submit quét cả header) đã sửa trong fixture/assertion, không nới guard sản phẩm. Diff whitespace scoped PASS với `core.whitespace=cr-at-eol`; toàn cây còn cảnh báo CRLF của `yarn.lock`/phần làm trước, không chuẩn hóa lại ngoài phạm vi.
- Rà soát mã nguồn độc lập phạm vi bổ sung: **không Critical/Important**; người rà chạy lại7/7 unit PASS. Gợi ý nhỏ không chặn: validation URL có logic phòng vệ tương đương trong template Client; nếu đổi quy tắc sau này cần giữ đồng bộ với helper server và các test URL hiện có.
- Đã dừng fixture `bcb5434818a6003d` và suite do lượt này tạo; xác minh27018/32058/3302/3303/27022/32033 không còn listener. HEAD vẫn `08932ce`, không commit/push, không thay `.env` hoặc dữ liệu demo.

## Bổ sung theo phản hồi chủ dự án30/11/2026

- **REMOVED_BY_OWNER:** khách tự sửa họ tên/ngày sinh/ảnh chân dung chip đã bỏ hoàn toàn khỏi phạm vi, không còn BLOCKED hoặc chờ phiên bản mới. Client chỉ xem và hướng dẫn liên hệ Admin; luồng Admin/PIN/guard hiện có giữ nguyên. Email, liên hệ chip và ảnh đại diện website không bị rút. Tracker, roadmap và guide đã đồng bộ; không tăng DONE và không xóa ID MEM-04 còn các chức năng khác trong66 ID.
- **UI Nhóm quyền:** nút Xóa bộ lọc dùng container/style thao tác sẵn có, căn giữa đúng hàng tìm kiếm/Tạo mới. Trước sửa, anchor có màu link mặc định và thiếu căn giữa; sau sửa dùng màu reset chung, cao68 px trong hàng70 px ở1440 và cao40 px trong khung42 px ở360. Keyboard Enter xóa đúng query tìm kiếm/page/size.
- **Icon trạng thái Admin:** Tạm dừng dùng Font Awesome `fa-user-lock`, Kích hoạt dùng `fa-user-check`; giữ endpoint, quyền, nhãn accessible và popup xác nhận cũ. Browser kiểm font6.6 đã tải, click hai chiều và trạng thái giữ sau reload ở360/1440; không dùng icon play/pause.
- Kiểm lại lần bổ sung: **20 unit +27 customer integration +15 staff integration =62 PASS,0 FAIL,0 SKIP**; **75/75 Pug**. Browser desktop/mobile không có page error; render Client không có input tự sửa ba trường và có hướng dẫn Admin. Đây là lượt scoped sau sửa UI/copy, không phải chạy lại toàn bộ1.059 ca lịch sử phía trên.
- Log/ảnh: `.superpowers/g5-followup/browser.log`, `after-role-360.png`, `after-role-1440.png`, `after-account-360.png`, `after-account-1440.png`; integration tại `.superpowers/g31/g5-followup-customer-run-BSLAFB/` và `g5-followup-staff-run-M8WRPs/`. Font Awesome được cache chỉ cho fixture để xác minh icon thật, không thay dependency/library ứng dụng. Giữ chưa commit/push/G6.

## Phạm vi và kết quả theo yêu cầu

| Nhóm | Thay đổi thực tế | Bằng chứng và điểm nghiệm thu |
|---|---|---|
| G5-01 · Liên hệ | Email được validate, chuẩn hóa và khóa theo canonical; unique partial emailKey; email legacy nhập nhằng fail closed. Đăng ký lại liên hệ xóa mềm khôi phục bản ghi cũ. Admin tìm email literal, lọc ngày VN, phân trang, xóa riêng/bulk theo `contact-delete`, all-or-nothing, clamp sau xóa. | `controllers/{client,admin}/contact.controller.js`, `models/contact.model.js`; `g5-contact` và browser360/1440, đối chiếu Mongo thật. |
| G5-02 · Website | Loader settings chung theo request cho Admin/Auth/Client, fallback `{}`, title/logo/favicon và các vị trí thông tin doanh nghiệp lấy cấu hình. Giữ ảnh upload/CAS/cleanup đã có, không thay thông tin trong đơn lịch sử hoặc cấu hình bảo mật. | `middlewares/website-info.middleware.js`, layouts/header/footer, `index.js`; render/HTTP và browser cập nhật đủ sáu trường. Provider ảnh dùng mock. |
| G5-03 · Tài khoản Admin | Tạo/sửa/status/xóa mềm; tìm tên/email/điện thoại, lọc Role/chức vụ/trạng thái/thẻ, phân trang và batch joins. Hiển thị thẻ thật trong Card, link theo `card-view`. Không tự xóa, không xóa tài khoản cao quyền hoặc admin cuối, chặn xóa còn thẻ issuing/active/locked. | `setting.controller.js`, `admin-write-lock.helper.js`, `g5-staff`; hai tiến trình kiểm cả hai thứ tự account-delete/staff-issue. SessionVersion/email/expiry/thẻ được kiểm lại tại lúc ghi. |
| G5-04 · Role | Tìm kiếm/phân trang, đếm mọi nhân viên chưa xóa (cả pending/inactive), CRUD với xóa mềm `role-delete`; chặn Role đang dùng, của bản thân hoặc vượt quyền. Gán account và xóa Role cùng khóa document Role. | `setting.controller.js`, `g5-staff`, `g5-permissions`, browser Role create/edit/delete và in-use guard. |
| G5-05 · Quyền | Kiểm kê 13 router Admin/10 router Client cùng guard trong controller, action thẻ, bulk, upload, callback và scope bản thân. Thêm ba quyền delete explicit; không mở rộng legacy fallback. Menu/nút/modal/bulk và URL trực tiếp theo cùng quyền. Chi tiết thẻ không query/render nhật ký nếu thiếu `card-log-view`. | [Inventory](G5_PERMISSION_AUDIT.md), `config/permission.js`, `g5-permissions`, `g5-business-events`; browser role chỉ xem và không quyền. |
| G5-06 · Hồ sơ | Giữ cập nhật tên/điện thoại/ảnh và đổi mật khẩu với mật khẩu cũ; metadata thẻ staff của bản thân chỉ đọc, projection hẹp. Email/chức vụ/Role/cardRequired không tự sửa. Điện thoại tùy chọn có thể để trống như form. | `profile.controller.js`, `profile-edit.pug`, `g5-staff`, các ca profile hiện hữu và browser lưu tên/điện thoại/header. |
| G5-07 · Auth | Canonical email thống nhất, đăng ký ban đầu initial, shared email lock với tạo/sửa account, chặn duplicate race và legacy ambiguity. Login đối chiếu credential cũ có giới hạn độ dài; policy mật khẩu mới giữ nguyên. Giữ OTP quota/TTL/one-time, reset-only, phiên bản, preToken, password+staff card và recovery. | `account.controller.js`, `admin-email.helper.js`, `account.validate.js`; `g5-auth`, `admin-auth`, `admin-account-setting`, `phase1-admin-recovery`. SMTP mock; card tests dùng jCardSim. |
| G5-08 · Thông báo | Socket.IO4.8.4 cùng HTTP server, cookie HttpOnly, same-origin cả polling/WebSocket. Mongo lưu event/snapshot người nhận, worker leased fan-out/retry, một notification/người nhận/event, readAt riêng. API list/count/read/read-all luôn kiểm người nhận và quyền hiện tại; reconnect refetch dữ liệu đã lưu. Chuông/dropdown/trang toàn bộ, link nội bộ theo quyền. | `admin-notification{,-socket}.helper.js`, `notification.controller.js`, UI/partial và `g5-notifications`; browser có offline, socket thật, reconnect, HTTP lỗi và read-all race. |
| G5-09 · UI | Dùng lại `admin-list.pug`, `list-pagination.pug`, CSS/JS G2, Font Awesome/SweetAlert2; select lọc, search Enter/nút, reset, size5/10/20/50/100, khoảng kết quả/ô chọn trang; checkbox18×18, page-only/indeterminate và xác nhận. Giữ thiết kế các trang đã nghiệm thu. | Browser57 routes/trạng thái ×6 viewport, action360/1440; không phục hồi bộ đếm chọn đã bỏ. |
| G5-10 · Kiểm thử | Unit/HTTP/Mongo transaction/socket, Applet/Agent, Pug, browser có lưu DB và kiểm quyền, hồi quy G2/G3/G4. Bàn giao guide từng nhóm và phân biệt fixture/thiết bị thật. | [Báo cáo test](PROJECT_TEST_REPORT.md#g5--hồi-quy-admin-và-thông-báo), [nghiệm thu10 nhóm](MANUAL_TEST_GUIDE.md#g5--nghiệm-thu-10-nhóm-admin-và-thông-báo). |

## Hợp đồng thông báo và nghiệp vụ thẻ

| Loại | Lúc lưu sự kiện | Người nhận |
|---|---|---|
| Đơn mới | Cùng transaction tạo đơn/tồn kho; retry checkout intent không phát trùng | `order-view` |
| Thanh toán đơn | Sau chuyển unpaid→paid đã xác minh; cùng transaction nếu có, hoặc embedded outbox trong chính Order CAS cho đơn guest legacy | `order-view` |
| Nạp qua gateway | Callback đúng chữ ký/tiền/reference ghi nhận tiền; nội dung nói tiền chờ đồng bộ, không giả receipt chip | `card-view` + `card-log-view` |
| Báo mất | Chỉ sau OTP hợp lệ, lock và audit commit, không khi xin OTP | `card-view` + `card-lock` |
| Hoàn tiền | Tách tạo credit hoàn chờ đồng bộ và receipt xác nhận ghi lên chip; lần khôi phục/mất ACK không phát trùng | `order-view`; trang thẻ riêng vẫn cần `card-view` |
| Đối soát | Tx thực sự chuyển reconciliation, hoặc watch của lệnh ký đã qua deadline mà còn thiếu xác nhận bền | Theo đích đơn `order-view`; đích thẻ `card-view` + `card-log-view` |

Không đổi giao thức/AID/APDU/PIN/receipt hay `cardRequired`. Watch sao chép deadline trước khi Op bị TTL xóa; Order/Tx lưu dấu đúng op, xác nhận thành công resolve watch cùng transaction. Không tự suy ra thất bại tài chính, tự gửi lại APDU hoặc mở chốt hủy/hoàn. Theo quyết định ngày30/11/2026, khách tự sửa họ tên/ngày sinh/ảnh chân dung chip đã **REMOVED_BY_OWNER**, không còn BLOCKED; khách liên hệ Admin khi cần cập nhật. Hai hạng mục đã REMOVED_BY_OWNER trước đó và guard hiện hành giữ nguyên.

Người nhận được snapshot theo account active/Role có quyền tại sự kiện; trước fan-out, API và mỗi tín hiệu socket đều kiểm lại điều kiện hiện hành. Thu hồi quyền làm ẩn thông báo/count. Quyền mới không nhận ngược backlog cũ. Socket chỉ phát tín hiệu tối thiểu, không đưa tiền/PIN/OTP/token/APDU hoặc PII vào payload; nội dung qua API scope. HTTP mutation thành công kích hoạt revalidation; logout đóng các socket gắn đúng credential, expiry/card/account/Role không còn hợp lệ bị chặn.

Worker hiện dùng cho **một tiến trình website**. Event được ghi bền có thể do CLI/process khác tạo, nhưng worker website là nơi fan-out và phát socket. Đưa nhiều instance vào production cần adapter/pubsub riêng; không thuộc G5 đã duyệt.

## Review và các lượt sửa có chứng cứ

- Từ baseline: email newsletter nguyên chuỗi và không ràng buộc race; account/Role thiếu delete/filter/card metadata; Admin hardcode branding, N01 chưa có backend/socket. RED được ghi trước triển khai.
- Review độc lập phát hiện quick-status dùng `Object.create(req)` làm mất WeakMap context. Regression với request gắn bằng `adminToken.attach` chứng minh full edit từ chối nhưng quick-status vẫn ghi sau thẻ khóa/hết hạn. Đã sửa giữ request gốc, restore body trong `finally`; **15/15** staff regression PASS. Review lại: **FIXED_REVIEWED**, không còn Critical/Important trong phạm vi kiểm. `.superpowers/g5/review-report.md`.
- Matrix socket mới tái hiện logout không đóng socket vì đọc `req.path` sau nested router rewrite. Review tiếp tục tái hiện URL khác case hoặc thêm slash được Express chấp nhận. Đã đặt ngắt socket trực tiếp trong `logoutPost`, bao phủ cùng contract route; regression kiểm cả ba URL chuẩn/case/slash, có timeout/cleanup để không để worker treo. Lượt cuối xác nhận lại trong suite.
- Hai unit adapter cũ được điều chỉnh khi entrypoint dùng HTTP server riêng và checkout có notification transaction dependency; giữ nguyên assertion parser không lộ OTP và giá server/DTO. Không sửa guard sản phẩm để chiều test.
- Hồi quy toàn bộ tái hiện `g2-admin-lists` cart/detail mất tour dù tổ tiên đã được kích hoạt: bộ lọc chỉ tải page locals đã bỏ qua category locals trên POST. Đã giới hạn việc bỏ qua vào branding loader; category loader nghiệp vụ giữ hành vi cũ. Ca đang fail được chạy lại cùng suite cuối, không bỏ test hoặc hạ guard danh mục.
- Browser notification lần đầu gọi `drain` ở process runner làm mất tín hiệu tới bus của website; runner được sửa để worker website xử lý. Browser read-all race đợi baseline thực sự delivered trước khi thêm event mới. Đây là sửa harness, không được cộng thành sửa sản phẩm.

## Bằng chứng thực thi

Kết quả cuối cập nhật trong [PROJECT_TEST_REPORT](PROJECT_TEST_REPORT.md#g5--hồi-quy-admin-và-thông-báo). Các lượt scoped có thể trùng phạm vi suite toàn bộ, không cộng chồng thành tổng PASS.

- Source business **12/12**, staff sau review **15/15**, card-op regression **66/66** trên Mongo/Agent riêng.
- Gradle9.7.0 offline `--no-daemon --rerun-tasks :applet:test :agent:test`: Applet **266**, Agent **31**, không fail/skip. Log `.superpowers/g5/gradle.log`.
- Node **287** và Mongo **475** ở `.superpowers/g31/g5-verified-run-qU9IPL/`, cộng Applet266/Agent31 thành **1.059 PASS,0 FAIL,0 SKIP**. Full suite cuối có đủ ca logout slash/case, stale request/card/expiry và G2 cart regression sau sửa.
- Pug **75/75**, syntax JS/CJS **57** tại lượt kiểm. Browser fixture RunID `c8eed1c3df51de8c`: **18 nhóm action**, **342 kiểm tra viewport**, không lỗi trang, thêm **9 nhóm G4 lifecycle/jCardSim** PASS. Log `.superpowers/g5/browser-actions-verified.log`, `browser-matrix-verified.log`, `browser-g4-lifecycle-verified.log`, `browser-actions.json`, `browser-report.md`. Fixture/Console sở hữu đã dừng, probes xác nhận các cổng đóng.
- Ảnh desktop/mobile và JSON chi tiết trong `.superpowers/g5/`; fixture có mock gateway/mail/ảnh, Agent jCardSim riêng và dữ liệu tổng hợp. Browser notification event được seed/tạo có nhãn synthetic; HTTP/Mongo source tests kiểm riêng các hook thật.

## Dữ liệu và rollout

Không truy cập/ghi database demo, không tự backfill email, gộp bản ghi cũ, sửa Role thật hoặc chạy migration. Ba quyền mới `contact-delete`, `account-admin-delete`, `role-delete` cần được cấp tường minh; full fixture có sẵn, Role cũ không tự được nâng quyền qua fallback.

Script [g5-data-audit](../scripts/g5-data-audit.js) chỉ đọc, yêu cầu `--uri` tường minh, không nạp `.env`/DATABASE, không init model/index, không in URI/credential/hash/OTP hay email đầy đủ. Kiểm canonical duplicate/invalid, completeness và index; `--out` chỉ tạo file mới, exit3 khi có blocker. Native fixture test so sánh cả documents/indexes trước/sau để chứng minh không ghi. Chạy trên dữ liệu thật/mapping/backfill cần review kết quả và phê duyệt riêng theo gate hiện hữu.

## Giới hạn và nghiệm thu

**IMPLEMENTED/TESTED trên fixture**, chưa phải owner accepted hoặc DONE V3. Điện thoại vật lý, thẻ PC/SC thật, SMTP/gateway/Cloudinary thật và deployment **NOT_RUN**. Chromium mobile viewport chứng minh responsive và thao tác browser, chưa chứng minh tương thích thiết bị/card-reader vật lý. Chưa thay đổi trạng thái nghiệm thu G4.1, chưa mở G6/G6.5/G7.

Chủ dự án chạy [guide G5](MANUAL_TEST_GUIDE.md#g5--nghiệm-thu-10-nhóm-admin-và-thông-báo) và trả kết quả từng nhóm PASS/FAIL với route, bước, ảnh/log đã che dữ liệu nhạy cảm. Cây làm việc giữ uncommitted; baseline được lưu tại `.superpowers/g5/before-*`, diff G5 tách khỏi phần G4 có sẵn tại `.superpowers/g5/review-package.diff`.
