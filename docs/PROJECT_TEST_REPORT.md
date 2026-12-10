# Báo cáo kiểm thử baseline — Vietnam Travel

## G6 · Menu ổn định và Home khớp danh mục header — 04/12/2026

**946 PASS, 0 FAIL, 0 SKIP** = **403 Node + 543 Mongo/HTTP** trên replica test/simulator riêng. Browser bổ sung **42 PASS, 0 page errors** ở desktop 1440/1024, tablet 768 và mobile 390/320; kiểm đi chuột chậm Bắc → Trung, tọa độ hàng/panel không đổi khi mở nhánh, hover/Xem thêm/đổi phía/keyboard/touch, tour Home thiếu marker và click hai CTA trùng với header. **85 Pug + 74 JS/CJS PASS**. [Báo cáo và ảnh](G6_ADMIN_UI_REPORT.md), [báo cáo G6](G6_REPORT.md).

Bằng chứng `.superpowers/g6/home-nav-verified-run-aW43Ng/{node,integration}.log`, `.superpowers/g6-nav-stable/after/results.json`. HTTP GET chỉ đọc tại website thực xác nhận Home hiện 8 tour trong nước và URL `/category/tour-trong-nuoc` / `/category/tour-nuoc-ngoai` khớp header; snapshot tại `.superpowers/g6-nav-stable/live-home-read-only.json`. Ba unit + ba Integration/Pug mới kiểm legacy root chính xác, cấu hình tường minh/đổi tên, nhánh public, mâu thuẫn và không ghi marker. Không cộng chồng lượt test riêng hay browser vào tổng Node/Mongo. Không chạy lại Java suites riêng/provider/thẻ vật lý. Không ghi demo, không G6.5, commit/push; owner acceptance còn chờ. Các mốc bên dưới là lịch sử.

## G6 · Sửa fixture ngày khởi hành và xác minh Unit SKIP — 04/12/2026

**940 PASS, 0 FAIL, 0 SKIP** = **400 Node + 540 Mongo/HTTP** trên fixture riêng. Không cộng lại các bài chạy riêng hoặc các lượt Java/browser lịch sử. [Báo cáo G6](G6_REPORT.md) · [G6 Admin UI và phân tích SKIP](G6_ADMIN_UI_REPORT.md).

| Kiểm tra | Kết quả | Bằng chứng / giới hạn |
| --- | --- | --- |
| Card-pay RED → GREEN | **27 PASS/8 FAIL → 36 PASS/0 FAIL/0 SKIP** | `.superpowers/g6-fixture-dates/card-pay-{red,green}.log`; fixture `beforeEach` dùng `Date.now() + 30 ngày`, thêm một bài kiểm tra guard quá hạn/hiện tại/thiếu ngày. Không sửa production. |
| Node mặc định không có Agent | **392 PASS, 8 SKIP, 0 FAIL** | `.superpowers/g6-fixture-dates/unit-tap-before.log`; tám bài E2E `card-e2e.test.js` thiếu `AGENT_URL`, không phải tám bài unit lỗi. |
| Toàn bộ Node có Agent Java/jCardSim riêng | **400 PASS, 0 FAIL, 0 SKIP** | `.superpowers/g6/relative-dates-run-U4tvQk/node.log`; cả tám bài E2E đã chạy/PASS trên simulator cổng 32044, không sửa điều kiện SKIP. |
| Toàn bộ Integration, concurrency 1 | **540 PASS, 0 FAIL, 0 SKIP** | `.superpowers/g6/relative-dates-run-U4tvQk/integration.log`; gồm 539 bài cũ và một bài bảo vệ ngày mới. Replica `g2Suite` mới cổng 27018, kiểm dbPath/PRIMARY, DB test chuyên dụng. |

Runner log: `.superpowers/g6-fixture-dates/regression.log`. Cách chạy lại: `$env:G2_AGENT_PORT='32044'`, sau đó `node .superpowers/g6/run-suite.cjs relative-dates`. Tiến trình Mongo/Agent sở hữu đã dừng sau kiểm; không ghi database demo, không sửa chức năng, secrets hay dependencies, không commit/push. E2E thẻ trong lượt Node dùng simulator/test key, không phải thẻ vật lý. Java Applet/Agent suites và browser UI không chạy lại vì lượt này chỉ sửa fixture test; các kết quả bên dưới giữ nguyên là lịch sử. G6 vẫn **IMPLEMENTED, TESTED trên fixture**, chưa owner acceptance, chưa G6.5.

## G6 · Lượt kiểm chứng cuối ngày30/11/2026

**1.176 PASS,0 FAIL,0 SKIP** =361 Node +518 Mongo/HTTP +266 Applet +31 Agent. G6 **IMPLEMENTED, TESTED trên fixture**, chờ nghiệm thu chủ dự án; không gọi đây là production E2E. [Báo cáo](G6_REPORT.md) · [Nghiệm thu phần mới/lỗi sửa](G6_ACCEPTANCE.md) · [Super Admin](G6_SUPER_ADMIN.md).

| Kiểm tra | Kết quả cuối | Bằng chứng / giới hạn |
|---|---|---|
| Toàn bộ Node `test/*.test.js`, Agent simulator riêng | **361 PASS,0 FAIL,0 SKIP** | `.superpowers/g6/verified-run-LCLmeJ/node.log`; có AGENT_URL32036. |
| Toàn bộ Mongo `test/integration/*.test.js`, concurrency1 | **518 PASS,0 FAIL,0 SKIP** | `.superpowers/g6/verified-run-LCLmeJ/integration.log`; DB test chuyên dụng trên replica set mới27018, runner tự kiểm dbPath và dừng process sở hữu. Gồm transaction/stock/refund/gateway mock/Socket.IO/role/card cũ và G6 mới. |
| Java Applet / Agent | **266 +31 PASS,0 FAIL/SKIP** | `.superpowers/g6/gradle.log`, XML `smartcard/{applet,agent}/build/test-results/test`; Gradle9.7.0 offline `--no-daemon --rerun-tasks :applet:test :agent:test`, cache workspace. Đây là jCardSim/test keys. |
| Pug / JS-CJS syntax | **85/85 +63/63 PASS** | `node .superpowers/g6/verify-source.cjs`; mọi Pug và file JS/CJS thay đổi, không phải browser/device acceptance. |
| Browser G6 real Chromium | **14 nhóm PASS,0 FAIL,0 page errors** | `.superpowers/g6/browser-results.json`, `browser-verified.log`; fixture6e5043749d4cc1d2, click/form và persisted Mongo. Home đổi tên/slug, cả2listing sort/page/filter, expired/cart/multi-origin/network, checkout guest, OTP conversion, customerCRUD, account/Role single+bulk restore, MyOrders và mobile360x800/320x568/844x390. |
| Review độc lập | **0 finding P0–P2 mở trong phạm vi** | `.superpowers/g6-catalog-review.md`, `g6-customer-review.md`, `g6-security-review.md`, `.superpowers/g6/final-review.md`. Các lỗi đã tìm có RED→GREEN hoặc probe/browser trước/sau và review lại. |
| Whitespace | **PASS** | `git diff --check` exit0. Giữ line endings dòng gốc, thay đổi source được kiểm lại syntax/Pug. |

Browser provider/SMTP/upload dùng mock, CDN ngoài bị giới hạn theo harness; riêng My Orders dùng session token do mock fixture cấp, không phải login thẻ thật. Auth/card session/RSA/receipt có suite integration và Java riêng. Ảnh tham khảo `.superpowers/g6/g6-my-orders-{1440,360}.png` dùng asset ngoài bị chặn nên không xác nhận font/CDN production. Fixture đã dừng sau kiểm; để nghiệm thu, mở fixture mới bằng `node scripts/acceptance-g1.cjs --g6`.

Các vòng trước giữ trong `initial-run-AAPywI`, `final-run-3bt8mh`, `review-red-run-BnA8RX`, `review-green-run-zTq4Jt`, browser-first/browser-final logs; không cộng chồng PASS của chúng. Runner lúc đầu dùng27026 trong khi2nhóm SmartCard bắt27018; sửa runner về đúngguard, không sửa guard. Một assertion cart-empty cũ được đổi sang unavailable giữ item theo G6; label chi tiêu đổi đúng nghĩa; fixture role-mapping loại quyền trash G6 tường minh khỏi tập legacy để kiểm đúng fallback. Các lỗi thật được sửa gồm guest email collision/readonlyDOB/blank-email Query validator, paid ticket enrollment, stale cart/case identity/mobile overflow và message VN thiếu.

CLI Super Admin: **unit/mock TESTED**, đúng demo dry-run/apply **NOT_RUN**; không tạo account/password/group trên demo. SMTP/gateway thật, thẻ vật lý/PCSC/production và owner acceptance **NOT_RUN**. Không reset demo, không sửa secrets/dependencies, không commit/push/deploy, chưa G6.5. Các mốc G5 và trước đó bên dưới là lịch sử.


**Lượt mới nhất G5 mạng xã hội/chuyển khoản30/11:** full Node/Mongo **774 PASS (294 unit +480 integration),0 FAIL,0 SKIP** tại `.superpowers/g31/g5-website-verified-run-kLA6G6/`; **76/76 Pug**, syntax JS/CJS sửa PASS. Browser fixture `bcb5434818a6003d`: **6 nhóm mới360/1440 +18 nhóm G5 cũ +342 kiểm tra57 route/6 viewport PASS**,0 page errors. `.superpowers/g5-website/result.json` và ảnh, `.superpowers/g5/browser-actions.json`, `browser-report.md` ghi bằng chứng. MoMo không tạo mới, đơn lịch sử vẫn đọc; bank không tự paid. Provider/QR test là mock, FilePond không tải trong browser harness nên kiểm native fallback; quét QR thật/chuyển tiền/điện thoại vật lý NOT_RUN. Source Java không đổi; Applet266/Agent31 phía dưới là kết quả lịch sử, không cộng vào lượt774. [Thay đổi](G5_REPORT.md#bổ-sung-mạng-xã-hội-và-chuyển-khoản--30112026) · [Nghiệm thu G5-02A](MANUAL_TEST_GUIDE.md#g5-02a--mạng-xã-hội-và-chuyển-khoản).

Lượt đầu có lỗi harness mới (locals permissions thiếu và assertion readonly quét cả nút tìm kiếm header); đã sửa harness, không nới quyền sản phẩm. Toàn suite sau sửa PASS như trên. Diff whitespace của các file bổ sung PASS khi nhận CRLF; cảnh báo CRLF trong `yarn.lock` và phần có sẵn giữ nguyên.

**Bổ sung UI/phạm vi theo phản hồi30/11:** Xóa bộ lọc Nhóm quyền, icon trạng thái account và hướng dẫn định danh chip đã sửa. Lượt scoped mới đạt **62 PASS (20 unit +27 customer +15 staff),0 FAIL,0 SKIP**, Pug75/75; browser360/1440 kiểm reset bằng bàn phím, xác nhận đổi trạng thái hai chiều và render icon Font Awesome thật,0 page errors. Log `.superpowers/g5-followup/`; nguồn/hướng dẫn tại [G5_REPORT](G5_REPORT.md#bổ-sung-theo-phản-hồi-chủ-dự-án30112026). Tự sửa họ tên/ngày sinh/ảnh chip đã REMOVED_BY_OWNER; guard từ chối Client vẫn được kiểm. Mốc1.059 test bên dưới là hồi quy G5 trước lượt chỉnh UI này, không được hiểu là đã chạy lại toàn bộ sau thay đổi.

**Mốc G5 ban đầu ngày30/11/2026 trước bổ sung: 1.059 PASS, 0 FAIL, 0 SKIP** (Node287 + Mongo475 + Applet266 + Agent31). Pug75/75; browser57 routes ×6 viewports =342 checks;18 nhóm G5 và9 nhóm hồi quy G4 browser/jCardSim PASS. Chủ dự án chưa nghiệm thu G5. [Báo cáo](G5_REPORT.md) · [Chi tiết](#g5--hồi-quy-admin-và-thông-báo) · [Guide10 nhóm](MANUAL_TEST_GUIDE.md#g5--nghiệm-thu-10-nhóm-admin-và-thông-báo).

## G5 · Hồi quy Admin và thông báo

Source trên HEAD `08932ce` + phần G4/G4.1 có sẵn và G5 uncommitted. Đủ10 mục được chủ dự án duyệt triển khai, **IMPLEMENTED/TESTED trên fixture**, chờ owner acceptance. Không commit/push, không G6. Source review độc lập đã đóng G5-REVIEW-01/02 và không còn Critical/Important trong phạm vi kiểm.

| Bộ kiểm tra cuối | Kết quả | Bằng chứng và giới hạn |
|---|---|---|
| Node unit/schema/logic/render + HTTP Agent jCardSim | **287 PASS, 0 FAIL, 0 SKIP** | `.superpowers/g31/g5-verified-run-qU9IPL/node.log`, Node thực thi toàn bộ `test/*.test.js`, AGENT_URL riêng32058. |
| Mongo/HTTP/transaction/socket/CLI, chạy tuần tự | **475 PASS, 0 FAIL, 0 SKIP** | `.superpowers/g31/g5-verified-run-qU9IPL/integration.log`, replica set mới27018, `vietnam-travel-smartcard-test`, có native polling/WebSocket thật. |
| Applet Java | **266 PASS, 0 FAIL, 0 SKIP** | Gradle9.7.0 offline, `--no-daemon --rerun-tasks :applet:test :agent:test`; `.superpowers/g5/gradle.log`, XML trong `smartcard/applet/build/test-results/test`. |
| Agent Java | **31 PASS, 0 FAIL, 0 SKIP** | Cùng lượt Gradle; XML `smartcard/agent/build/test-results/test`. Không là thẻ PC/SC vật lý. |
| Tổng bốn suite trên | **1.059 PASS, 0 FAIL, 0 SKIP** | Không cộng chồng các lượt scoped/retry, Pug hoặc viewport vào tổng này. |
| Pug và syntax | **75/75 Pug;57 JS/CJS;0 lỗi** | Biên dịch toàn bộ `views`; syntax check các file G5 có thay đổi. |
| Browser G5 actual actions, 360/1440 | **18 nhóm PASS;0 FAIL;0 page errors** | `.superpowers/g5/browser-actions-verified.log`, `browser-actions.json`; source cuối, HTTP/click/modal/DB thực trên fixture. |
| Browser route/state matrix | **57×6 =342 checks;0 issue** | `.superpowers/g5/browser-matrix-verified.log`, widths320/360/390/768/1024/1440; 200/403/404 và các surface G2/G3/G4/G5. |
| Browser G4 lifecycle với jCardSim | **9 nhóm PASS;0 FAIL;0 baseline observation** | `.superpowers/g5/browser-g4-lifecycle-verified.log`; thực hiện sau G5, có checkout cart/ví, PIN/card/profile/photo/receipt/reset. |

Lệnh tái chạy Node/Mongo (cần hai cổng trống, runner tự tạo/dừng process sở hữu):

```powershell
$env:G2_MONGO_PORT='27018'
$env:G2_AGENT_PORT='32058'
node .superpowers/g31/run-suites.cjs g5-verified
```

Browser cuối RunID **`c8eed1c3df51de8c`** trên fixture `--g5`, database riêng `vietnam-travel-g16-acceptance-c8eed1c3df51de8c`, Mongo dbpath được đối chiếu RunID. Sau chạy, launcher và Console riêng dừng; probes xác nhận3302/3303/27022/32033 và IPv6 3304 đóng. Script tái chạy và đầy đủ route inventory tại `.superpowers/g5/browser-report.md`; hướng dẫn owner tại [G5 manual](MANUAL_TEST_GUIDE.md#g5--nghiệm-thu-10-nhóm-admin-và-thông-báo).

Các ca quan trọng mới: contact canonical/duplicate đồng thời/restore/xóa bulk rollback; account/Role count/filter/last-manager/high-role/sharedlocks; hai tiến trình staff issue-vs-account-delete cả hai thứ tự; sessionVersion/email/thẻ/expiry recheck; Role delete-vs-assignment; readonly own-card metadata; initial/inactive/OTP/reset-only; recipient snapshot/offline/idempotency/read state/cross-account/read-all watermark; socket staged/no-exp/expired/inactive/deleted/roleless/same-origin và real expiry/logout/card lock/revoke; source event commit/rollback/checkout intent retry; receipt mất HTTP ACK; watch quá hạn và TTL/superseded op; CLI native read-only documents/indexes trước/sau.

Các lượt lỗi trung gian được giữ để truy nguyên, không là kết quả cuối:

- Unit adapter entrypoint cũ và unit checkout pricing boundary chưa mock dependency notification mới:2 FAIL; đã sửa adapter, giữ assertion chống lộ OTP/giá từ server, final287/287.
- G5-REVIEW-01: quick-status mất WeakMap context; RED14PASS/1FAIL → GREEN15/15 với original attached request, thẻ khóa và JWT hết hạn.
- Socket lifecycle RED8PASS/1FAIL cho logout và lại8/1 cho biến thể slash/case. Ngắt socket đặt trực tiếp tại `logoutPost`; scoped9/9 rồi full475/475. Lượt trước khi thêm timeout có test treo và được dừng; không báo PASS lượt bị dừng.
- `g5-final-run-PWVoQD`: Node287 PASS, Mongo474 PASS/1 FAIL ở `inactive ancestor hides linked tours in Client browsing, cart and transactional checkout` (`g2-admin-lists.test.js:420`). Root sửa branding-only skip để category locals vẫn phục vụ POST/cart. Final `g5-verified-run-qU9IPL`475/475 xác nhận regression được khôi phục.
- Browser harness selector trùng modal PIN, drain ở process khác bus website và baseline fan-out chưa xong được sửa ở runner, không đổi business code để làm test qua. Lượt source cuối18/18 và342/342 thay các snapshot trước đó.

Provider Cloudinary/SMTP/gateway là mock có nhãn; browser notification nguồn tổng hợp, còn nguồn nghiệp vụ thật được kiểm riêng bằng HTTP/Mongo. Chromium mobile viewport không thay nghiệm thu điện thoại vật lý. PC/SC/thẻ thật, dịch vụ Internet thật, database demo/Role thật, backfill/migration và deployment **NOT_RUN**. Trạng thái BLOCKED/REMOVED_BY_OWNER ở G4.1 giữ nguyên; chưa chuyển DONE V3 hay owner accepted.

**G4 trên checkpoint `08932ce` đạt 961 PASS, 0 FAIL, 0 SKIP.** Chủ dự án xác nhận PASS 6/6 nhóm đã bàn giao. G4.1 FIX đạt **965 PASS, 0 FAIL, 0 SKIP**, Pug **73/73**, Chromium **324/324** theo ma trận. [Kết quả G4](#g4--smart-card) · [Kết quả G4.1 FIX](#g41-fix--hồi-quy)

**Baseline checkpoint G3/G3.1 từ mốc G2 `2e1e450` đạt 938 PASS, 0 FAIL, 0 SKIP.** Pug 73/73, Chromium 324/324. Chủ dự án xác nhận G3 PASS 3/3 nhóm chức năng và G3.1 PASS 2/2 nhóm giao diện. [Báo cáo G3.1](G3_1_REPORT.md) · [Kết quả chi tiết](#g31--hồi-quy-giao-diện)

**G3 trên checkpoint `2e1e450` đạt 935 PASS, 0 FAIL, 0 SKIP.** Pug 72/72, Chromium 324/324. [Báo cáo G3](G3_REPORT.md) · [Kết quả chi tiết](#g3--kiểm-thử-dashboard-và-khách)

**G2.1** có **929 PASS**, **0 FAIL**, **0 SKIP** trên fixture riêng. Ma trận Chromium đạt **294/294**, Pug đạt **70/70**. Chủ dự án xác nhận manual PASS 6/6 nhóm G2 và 2/2 nhóm G2.1. [Hồi quy G2.1](#hồi-quy-g21) · [Báo cáo theo ID](G2_REPORT.md)

Kết quả mới và bằng chứng trước/sau nằm trong [báo cáo kiểm thử G1.7](G1_7_REPORT.md#kết-quả-kiểm-thử). Các số G0, G1.1–G1.5 và G1.6 bên dưới là kết quả theo từng mốc.

**Giai đoạn 0 · 25/11/2026 · HEAD `2fcc3684b32478d5efe2c22682d452b7c3db253c`**

## Kết quả chạy mới trên HEAD

| Bộ kiểm tra | Kết quả | Phạm vi |
|---|---|---|
| `npm.cmd test`, Agent riêng ở loopback 32013 | **214 PASS · 0 FAIL · 0 SKIP** | 206 test Node gồm unit, schema, auth/UI logic và fixture render. 8 test HTTP Agent với jCardSim thật cho giao thức, PIN, ví, vé, receipt và hồ sơ. |
| `npm.cmd run test:integration` | **336 PASS · 0 FAIL · 0 SKIP** | MongoDB 8.3 replica set mới trên loopback 27018, `vietnam-travel-smartcard-test`. Các file chạy tuần tự. Có HTTP/permission, DB, transaction, đồng thời và provider mocks. |
| Java Applet · `:applet:test` | **266 PASS · 0 FAIL · 0 SKIP** | Gradle 9.7.0 offline, build lại source Applet với JDK 17 target release 8. JUnit 5.11.4 dùng jCardSim 3.0.5.11 từ cache. |
| Java Card Agent · `:agent:test` | **30 PASS · 0 FAIL · 0 SKIP** | Gradle 9.7.0 offline, build lại Agent/test target release 17. HTTP server loopback, config, codec, simulator và PC/SC test doubles. |
| Pug `compileFile` | **60/60 PASS** | 46 page và 14 layout/partial/mixin. Kiểm cú pháp/biên dịch. |
| HTTP smoke web · route thật + Mongo fixture | **43/43 render PASS · 1 lỗi status tái hiện** | 33 đường dẫn Admin, 10 Client. Đăng nhập mật khẩu qua route thật, cookie khách được cấp bằng fixture cho các ca render. Guest bị chuyển login Admin, snapshot khách trả 401. Catch-all Admin render đúng nội dung 404 với HTTP 200. |
| Chromium + Playwright · fixture | **3 nhóm PASS · 2 lỗi UI tái hiện** | Client menu mobile 390px, danh mục filter/search/reset, sidebar thẻ 6 đường dẫn ở 1280px. Fixture Pug/JS thật, CDN bị chặn trong harness, không chạy DB nghiệp vụ qua browser. |

Kết quả của lượt Node không có Agent trên HEAD là 206 PASS, 8 SKIP. Lượt có Agent trong bảng thay thế kết quả tổng hợp này. Checkpoint trước đó trên bản sao `d3ebf52` ghi 336 Mongo integration PASS và 206 Node PASS/8 SKIP. Số liệu đó là đối chiếu lịch sử. HEAD tuy chỉ đổi định dạng ở ba schema và hai file đổi xuống dòng, vẫn được chạy lại auth/schema và toàn bộ hai suite. Các test Java và Node qua Agent cũng chạy từ mã nguồn HEAD. Phiên chạy dùng dependency có sẵn, JDK 17.0.21 và Node v25.9.0.

## Kiểm chứng theo nhóm

| Nhóm | Bằng chứng | Giới hạn |
|---|---|---|
| Hủy đơn ví, hoàn tiền | **17/17 PASS** trong `order-card-refund`. Bao gồm hủy đồng thời, unique index, hoàn kho một lần, giảm chi tiêu và đổi vé, thẻ nhận sau cấp lại, chặn thẻ không active, debit thiếu receipt, ngoại lệ phương thức khác, cap held, rollback audit, chặn vé check-in, kiểm credit gắn đúng đơn. | Integration dùng receipt ký bằng fixture để xác nhận Node/Mongo. Agent E2E riêng xác minh credit/debit receipt trên chip giả lập. Chuỗi đầy đủ hủy/hoàn đến browser + chip vẫn **NOT_RUN**. [Suite](../test/integration/order-card-refund.test.js) |
| Đặt đơn, payment và check-in | Suite Mongo gồm stock concurrent, rollback, idempotency, cập nhật order/khách/vé, kiểm quyền check-in, ca trùng và vé đã dùng. | Callback fixture/mocks. Cổng sandbox thật và tiếp nhận tiền thật **NOT_RUN**. [Order payment](../test/integration/order-payment.test.js) · [Card pay](../test/integration/card-pay.test.js) · [Check-in](../test/integration/ticket-checkin.test.js) |
| Auth, PIN và phát hành | Unit/HTTP integration gồm stale password session, preToken/step-up, lỗi tiếng Việt, issue và recovery quyết định. Applet/Agent E2E gồm tạo thẻ, đổi PIN, proof, lock/unlock, ghi hồ sơ và reset PIN. JUnit Pin/PinGuard kiểm sai và hết lượt. | Bộ SC-DEMO 01–07 qua website + Mongo + chip trên cùng phiên browser vẫn **NOT_RUN**. SMTP/Cloudinary là mock trong ca có gọi các dịch vụ đó. [Admin UX](../test/card-admin-ux.test.js) · [Admin auth](../test/integration/admin-auth.test.js) · [Agent E2E](../test/card-e2e.test.js) |
| Danh mục · TEST 09 | **14/14 PASS** trong `admin-category`. Chromium fixture xác minh bộ lọc trạng thái, tìm và reset URL. | A/B được người dùng công nhận lịch sử. Group C nghiệm thu tay và browser luồng ghi đầy đủ **NOT_RUN**. [Admin category](../test/integration/admin-category.test.js) |
| Sidebar và quyền hiển thị | **PASS** một active item ở list, detail, issue, issue cấp lại, check-in và log ở Chromium fixture. **FAIL · UI-05** vai trò fixture chỉ có `card-view` vẫn thấy CTA Phát hành thẻ, trong khi sidebar ẩn. | Ở các path ngoài list, dùng cùng phần render fixture để kiểm rule sidebar. Chưa chạy đầy đủ các form thao tác thẻ qua browser. |
| Console Client | **FAIL · UI-04** Chromium báo lỗi khai báo lặp trên login thẻ sau khi tải script hai lần. **PASS** thao tác mở menu mobile ở fixture đó. | Trạng thái CDN và console của toàn bộ trang trên mạng thật **NOT_RUN**. |
| Bảo mật phòng thủ | Đối chiếu quan hệ route → middleware → handler → schema cho SEC-01–10. Có guard chống reset nhầm DB, kiểm quyền ở suite riêng cho danh mục, đơn ví, check-in và Card API. | Các lỗ hổng được xác nhận qua đường dẫn và điều kiện trong mã nguồn. Hậu quả runtime và thao tác ghi nguy hiểm chưa được tái hiện. Recovery runbook hiện chỉ có kiểm parse/quyết định/log payload, chưa chạy CLI ghi DB tại Giai đoạn 0. [Audit](PROJECT_AUDIT.md) |

## Môi trường và giới hạn vận hành

- Mongo mới được xác nhận PRIMARY trước khi chạy. Chỉ khởi tạo replica set và dữ liệu test ở dbpath mới. Guard đối chiếu loopback, tên database và kết nối trước mỗi reset. Không dùng container demo. Sau suite, dừng tiến trình Mongo test do phiên audit tạo.
- Agent jCardSim riêng bắt đầu ở slot 0 trên cổng 32013. Test có reset slot 0 của Agent test. Agent demo 31999 và slot hiện hữu không được dùng. Dừng tiến trình Agent test sau khi chạy.
- Lần đầu Gradle wrapper bị chặn khi tạo lock/cache, và cache sao chép ở thư mục temp gặp lỗi quyền Java khi đóng JAR. Sau khi chuyển cache và bản build từ source HEAD vào thư mục audit được Git bỏ qua, chạy Gradle offline với `--rerun-tasks` thành công, 7 task chạy. Lượt javac + JUnit độc lập cũng cho cùng số lượng pass. Bộ CAP và đầu đọc/thẻ vật lý **NOT_RUN**.
- HTTP smoke dùng Mongo standalone mới trên cổng 27021 cho render, login fixture và kiểm trạng thái HTTP. Các ca transaction dùng replica set ở cổng 27018. Các trang thanh toán qua cổng và render processing không được gọi trong smoke để tránh I/O thanh toán. Chúng có kiểm tra thích hợp bằng Pug và suite mock.
- Docker API trả `permission denied`, nên trạng thái container/replica set demo **UNVERIFIED**. Cấu hình local được đối chiếu bằng các giá trị công khai cho phép. Website demo chưa được dùng để kiểm dữ liệu.
- Không gọi cổng thanh toán thật, không gửi SMTP thật, không cài dependencies và không dùng credentials của demo cho các suite. Chromium dùng fixture, chặn request ra ngoài. Chưa có xác nhận từ một vòng test responsive toàn trang hoặc nghiệm thu của chủ dự án.

Các nhóm thiếu kiểm thử gắn ID ở [tracker](PROJECT_FEATURE_TRACKER.md). Ca tay và kết quả kỳ vọng ở [hướng dẫn nghiệm thu](MANUAL_TEST_GUIDE.md). Giai đoạn 0 ghi nhận hiện trạng và kế hoạch xử lý.

## Hồi quy Giai đoạn 1 · 26/11/2026

Baseline G0 được giữ nguyên ở trên. Các lượt G1 chạy trên cây làm việc chưa commit, HEAD `2fcc368`. Mongo replica set test mới, Agent jCardSim mới trên 32013, Chromium fixture và cache Gradle offline tách khỏi môi trường demo.

| Lớp kiểm thử | Kết quả G1 |
|---|---|
| `npm.cmd test` với Agent jCardSim | 228 PASS, 0 FAIL, 0 SKIP. Giữ 8 ca qua Agent từ baseline. |
| `npm.cmd run test:integration` | **345 PASS, 0 FAIL, 0 SKIP.** Chạy tuần tự từ script npm. Các vòng trung gian lần lượt đạt 340 và 343 PASS. Vòng cuối bổ sung các ca chuẩn hóa thành viên Role và từ chối thay đổi thông tin đăng nhập không hợp lệ. |
| Gradle offline `:applet:test :agent:test --rerun-tasks` | 266 Applet PASS và 30 Agent PASS. 7 task thực thi, 0 FAIL và 0 SKIP. Source Java không đổi so với G0. |
| Pug compile | 61/61 PASS, gồm mixin phân trang mới. |
| HTTP fixture | 43/43 render PASS, guest Admin chuyển đăng nhập, API snapshot thiếu phiên trả 401, Admin catch-all trả HTTP 404. |
| Chromium/Playwright | PASS menu mobile Client, script tải một lần và không có lỗi khai báo trùng, bộ lọc/tìm/đổi page size/reset, sidebar 6 đường dẫn, CTA phát hành theo quyền. |

Tổng bốn suite Node, Mongo, Applet và Agent đạt **869 PASS, 0 FAIL, 0 SKIP**, hơn 23 ca so với baseline G0. Pug, HTTP và Chromium báo riêng. Các log chạy cuối lưu trong thư mục bỏ qua của Git `.superpowers/phase1`, gồm `node-reviewed.log`, `integration-reviewed.log` và `gradle.log`.

| Lát | Trước sửa | Sau sửa |
|---|---|---|
| G1.1 và UI | 4 FAIL có mục tiêu. Admin 404 trả 200, range chart sai được chấp nhận, script Client nạp hai lần, CTA phát hành hiển thị sai quyền. | 4 PASS sau sửa. Thêm ca trang đích của Role giới hạn, route chặn theo quyền và DB lỗi không làm request sau hỏng. |
| G1.2 | Profile ghi dữ liệu trực tiếp, đổi mật khẩu không xác minh mật khẩu hiện tại. Ba regression profile FAIL, sau đó thêm RED cho email đăng nhập phải chỉ đọc. | Profile tests PASS, gồm kiểm mật khẩu, xác nhận, phiên bản phiên và email chỉ đọc. Test rich text giữ bảng, định dạng, ảnh và link an toàn. Route upload kiểm quyền trước nhận file. |
| G1.3 | Checkout làm thay đổi đối tượng request. Regression xóa hẳn trên fixture phát hiện tour ngoài trash có thể bị xóa. | DTO/giá/City từ server, regression trash và hai ca cạnh tranh PASS. Suites thanh toán/hoàn tiền/check-in giữ kết quả. Thay dữ liệu fixture điểm xuất phát thành City thật trong Mongo test để kiểm hợp đồng mới. |
| G1.4 | Regression reset-only cho tài khoản chưa bật thẻ FAIL theo hợp đồng cũ. Lượt đầu sau sửa bộc lộ cookie reset vừa xóa đứng trước cookie mới trong HTTP response. | Chỉ cấp một reset grant, các ca legacy và OTP mới PASS. Giữ kiểm một lần, hết hạn, cạnh tranh. CLI fixture dry run, rollback audit, phiên bản phiên và thẻ còn active đều PASS. |
| G1.5 | Ca mặc định 10 và xóa mục cuối trang FAIL khi controller còn cố định 5. | Integration/phân trang và browser fixture PASS. Ca TEST 09 cũ yêu cầu rõ page size 5 để giữ cùng số lượng mong đợi. |

Chỉnh test baseline có căn cứ gồm chuyển kỳ vọng OTP Admin từ token đầy đủ sang reset-only theo duyệt G1.4, dùng mã mới từ mock SMTP thay vì đọc OTP plaintext trong DB, tạo Role và City fixture có thật trước khi xác minh input. Các assertion về tồn kho, thanh toán, đối soát, quyền, OTP có và không có thẻ, và chống ghi lặp được giữ.

Review mã nguồn qua ba lượt đã bắt các vấn đề về điều hướng Role giới hạn, phản hồi lỗi async, chuẩn hóa số điện thoại quay trang success, phiên bản OTP, ObjectId danh mục/Role và kiểm thông tin đăng nhập trong Settings. Đã có smoke hoặc regression cho các nhánh chính. Thẻ vật lý, cổng/SMTP/Cloudinary thật, luồng end-to-end SC-DEMO 01–07 theo cùng một phiên browser và mapping live vẫn chờ nghiệm thu. [Manual G1](MANUAL_TEST_GUIDE.md#kiểm-tra-thay-đổi-giai-đoạn-1)

## Hồi quy G1.6

Chạy ngày 26/11/2026 trên `feature/smartcard`, cây làm việc của HEAD `2fcc368`. Mốc **869 PASS** phía trên được giữ để đối chiếu. Các lượt chạy lặp, Pug, smoke và Chromium đứng ngoài tổng bốn suite.

| Suite | PASS | FAIL | SKIP | So với G1.5 |
|---|---:|---:|---:|---:|
| `npm.cmd test`, Agent jCardSim test 32013 | 229 | 0 | 0 | +1 |
| `npm.cmd run test:integration`, Mongo replica set test 27018 | 356 | 0 | 0 | +11 |
| Gradle offline `:applet:test`, đọc JUnit XML | 266 | 0 | 0 | 0 |
| Gradle offline `:agent:test`, đọc JUnit XML | 30 | 0 | 0 | 0 |
| **Tổng** | **881** | **0** | **0** | **+12** |

- **Pug 61/61 PASS. HTTP 43/43 PASS** trên Mongo standalone test 27021, 33 trang Admin và 10 trang Client. Trang success dùng đơn và cookie thành viên fixture theo hợp đồng mới. Admin thiếu phiên chuyển đăng nhập, snapshot khách thiếu phiên trả 401 và catch-all Admin trả 404.
- **Chromium fixture PASS** cho menu mobile, sidebar, CTA phát hành theo quyền, một lần tải script Client và bộ lọc/phân trang danh mục. Từ trang tour qua giỏ đi đến VNPay và ZaloPay mock, guest quay lại đúng đơn đã thanh toán. Phiên browser khác bị từ chối. Sau khi server lưu nhưng mất phản hồi, tải lại và bấm **Kiểm tra đơn** mở đúng đơn mà không nhập lại tên/điện thoại. Kiểm thêm phát hành thẻ khách, đổi PIN và ký đăng nhập qua jCardSim, về từ VNPay khác site với trang trung gian rồi bấm **Mở đơn hàng**. Browser dùng mã website và Agent thực, mock cổng thanh toán và thư viện CDN cần thiết khi chạy ngoại tuyến.
- **Môi trường nghiệm thu PASS.** Launcher thử trên một lượt mới, website 3302, mock gateway/hộp thư 3303, Mongo replica set 27022 và Agent jCardSim 32033. Xác nhận Admin đủ quyền và giới hạn, OTP từ hộp thư, Agent Origin, và lệnh dừng giải phóng cả bốn cổng. PowerShell gửi lại cùng intent trả cùng ID, đổi số khách trả 409. [Guide và lệnh](MANUAL_TEST_GUIDE.md#g16--môi-trường-nghiệm-thu-riêng)

| Nhóm | Kiểm chứng |
|---|---|
| Guest/member · WEB-05–WEB-11, MEM-01 | Một ca Node mới kiểm cookie HttpOnly, SameSite Lax, Secure theo HTTPS, session ổn định và intent trước ghi kho. Bảy ca Mongo mới kiểm bấm lặp/đồng thời tranh chỗ cuối, mất phản hồi sau commit, đổi số khách/tour, cách ly guest và member khi dùng cùng intent, đơn lịch sử, intent hết hạn và đơn xóa mềm, lỗi ghi/rollback, các route thanh toán và trang quay về trung gian. [Node](../test/phase1-checkout-session.test.js) · [Mongo](../test/integration/phase1-guest-checkout.test.js) |
| Role · ACC-07–ACC-09 | Bốn ca Mongo mới kiểm gán, mapping, chuyển sang quyền tường minh, khôi phục bộ quyền gốc và fallback trên fixture, Role giới hạn, mapping một phần, hiển thị route/menu và biến cấu hình sai. Dữ liệu demo chỉ kiểm kê Role. [Regression](../test/integration/role-mapping.test.js) · [Bản đồ và rollback](G1_6_ROLE_MAPPING.md) |
| Smart Card và thanh toán | Giữ suite callback ký, đối chiếu định danh/tiền, callback duplicate và đối soát. Hồi quy ví, nạp tiền, refund, hoàn kho, vé, receipt, Card Agent, OTP và recovery CLI đều chạy. Adapter test lấy intent/phiên hợp lệ theo checkout mới, đổi fixture success sang URL chỉ có order ID. Ca Node Zalo cập nhật request/response fixture theo guard mới và tiếp tục xác nhận mô tả tiếng Việt cùng chữ ký. [Gateway](../test/integration/order-payment.test.js) · [Ví](../test/integration/card-pay.test.js) · [Refund](../test/integration/order-card-refund.test.js) |

Log tự động lần cuối trong thư mục được Git bỏ qua `.superpowers/g16`, gồm `node-final.log`, `integration-final.log`, `java-full.log` và `http-final.log`. Applet/APDU/Agent source không đổi so với HEAD. **NOT_RUN** cho thẻ vật lý, gateway sandbox thật, SMTP/Cloudinary thật, đăng nhập demo và migration Role live. Nghiệm thu chủ dự án và chuỗi Smart Card tay SC-DEMO 01–07 vẫn chờ thực hiện trên fixture.

## Hồi quy G1.8 · 27/11/2026

| Suite | Chạy lại baseline | Sau thay đổi | FAIL | SKIP |
|---|---:|---:|---:|---:|
| Node với Agent fixture 32034 | 244 | 246 | 0 | 0 |
| Integration với Mongo replica set test 27018 | 363 | 364 | 0 | 0 |
| Gradle offline Applet | 266 | 266 | 0 | 0 |
| Gradle offline Agent | 31 | 31 | 0 | 0 |
| **Tổng** | **904** | **907** | **0** | **0** |

Pug 67/67. Chromium kiểm 47 đường dẫn/trạng thái HTTP ở 320, 360, 390, 768, 1024 và 1440 px, tổng 282 phép kiểm. Các kịch bản thao tác riêng dùng form, checkbox và nút trong Chromium để kiểm PATCH hủy đơn, album, TinyMCE, checkout mất phản hồi, hồ sơ, ký vé, PIN, xác thực hết hạn thực, hoàn tiền sau cấp lại và thu hồi trên fixture. Mongo và chip được dùng để đối chiếu các điểm đã ghi. [Chi tiết từng phép kiểm và log](G1_8_REPORT.md#bằng-chứng-và-hồi-quy)

Tại lượt chạy tự động G1.8, thiết bị thật, gateway thật, SMTP/Cloudinary thật và Tiny Cloud với hostname đã duyệt là NOT_RUN. Lần thử Agent PC/SC trong browser fixture dừng ở bước readiness. Chủ dự án đã xác nhận 6/6 nhóm G1.8 trong luồng thường. Lượt này kiểm khóa từng lô APDU, còn yêu cầu mở rộng khóa giữa các lô sau đó được rút tại G1.9 với trạng thái REMOVED_BY_OWNER.

## Hồi quy G1.9 · 27/11/2026

| Suite | Baseline | G1.9 PASS | FAIL | SKIP |
|---|---:|---:|---:|---:|
| Node với Agent jCardSim riêng | 246 | 247 | 0 | 0 |
| Mongo replica set test | 364 | 367 | 0 | 0 |
| Applet Gradle offline | 266 | 266 | 0 | 0 |
| Agent Gradle offline | 31 | 31 | 0 | 0 |
| **Tổng** | **907** | **911** | **0** | **0** |

Pug 67/67. Chromium kiểm 47 route/trạng thái × 6 viewport, 282 phép kiểm. Các phép kiểm thao tác riêng bao gồm FilePond và album, bảy trường ảnh tùy chọn, hồ sơ có phiên, checkout ví với Agent jCardSim và mock gateway, menu Client, fault injection check-in và TinyMCE local GPL. Bằng chứng chạy mới ở `.superpowers/g19/`. Manual PASS G1.8 của chủ dự án được ghi riêng. Tiny Cloud có key/domain thật, thẻ vật lý, gateway sandbox/live, SMTP/Cloudinary thật và Role migration vẫn NOT_RUN cho G1.9. [Chi tiết và giới hạn](G1_9_REPORT.md#kiểm-thử-g19)

Chủ dự án xác nhận manual PASS **4/4 nhóm G1.9**. Hai yêu cầu phát triển biên nhận check-in có chữ ký để tự đối soát và khóa chuyển slot giữa các lô APDU được đánh dấu REMOVED_BY_OWNER. Hồi quy tiếp tục kiểm các guard đang vận hành. [Quyết định phạm vi](G1_9_REPORT.md#yêu-cầu-đã-rút)

## Hồi quy trước khi chốt G1

| Suite | PASS | FAIL | SKIP |
|---|---:|---:|---:|
| Node + Agent jCardSim riêng | 247 | 0 | 0 |
| Mongo integration trên replica set riêng | 367 | 0 | 0 |
| Gradle Applet offline | 266 | 0 | 0 |
| Gradle Agent offline | 31 | 0 | 0 |
| **Tổng** | **911** | **0** | **0** |

- **RED/GREEN checkbox.** Trước sửa, ô bỏ ảnh tour ở 1440 px đo 1.038 × 52 px, ô điều khoản ở 320 px đo 13 × 18 px. Sau sửa, 522 lượt đo trên form/bảng/giỏ và 36 lượt đo trên hồ sơ Client, chi tiết thẻ Admin, check-in đều đạt 18 × 18 px. Kiểm nhãn, phím Space, clear ảnh, trạng thái chọn một/nhiều vé và chọn tất cả. Xem `checkbox-red.log`, `checkbox-green.log`, `checkbox-card.log` và `media.log`.
- **Browser và Pug.** 47 route/trạng thái × 6 viewport, 282 lượt, 0 vấn đề. Pug compile 67/67. Chromium với Mongo và jCardSim chạy lại hồ sơ, ví, hoàn tiền, check-in ba vé và retry HTTP confirm. Xem `site.log`, `pug.log` và `checkbox-card.log`.
- **Lưu bằng chứng.** `.superpowers/g19-close/` giữ log suite, ảnh trước/sau và Git status. Fixture dùng dịch vụ mock và Agent jCardSim riêng. [Hướng dẫn rà checkbox](MANUAL_TEST_GUIDE.md#rà-checkbox-trước-khi-chốt-g1)

## Hồi quy G2

| Bộ chạy | Baseline ở checkpoint 6902f24 | Lượt G2 | FAIL | SKIP |
|---|---:|---:|---:|---:|
| Node và Agent fixture | 247 | 247 | 0 | 0 |
| Mongo integration serial | 367 | 379 | 0 | 0 |
| Applet Gradle offline | 266 | 266 | 0 | 0 |
| Agent Gradle offline | 31 | 31 | 0 | 0 |
| **Tổng** | **911** | **923** | **0** | **0** |

- Suite G2 mới có **12** ca trong **g2-admin-lists.test.js**. TEST 09 A/B/C gồm biên ngày Việt Nam, page size, tìm danh mục, role, cây, xóa và khôi phục. Có test hai tiến trình Node, rollback sau update thật và kiểm song song restore. Suite hủy/hoàn/check-in/checkout G1 chạy lại trong tổng trên. [Suite G2](../test/integration/g2-admin-lists.test.js)
- Lượt RED sáu ca thất bại tại baseline. Lượt GREEN đầu đạt sáu ca, các lượt sau kiểm legacy, giá Client, rollback và scope owner. Rà soát cuối tái hiện POST dự phòng, giá chuỗi Mongo và nguy cơ chọn lại vé chờ xóa. Tổng chỉ tính lượt hoàn chỉnh. Logs dưới **.superpowers/g2/handoff-verified-run-Jigtrn/**, baseline dưới **.superpowers/g2/baseline-source/**. [Báo cáo G2](G2_REPORT.md#kiểm-thử)
- **Chromium** có ma trận 49 route/trạng thái ở sáu độ rộng và lượt click riêng trên sáu list/trash. FilePond lưu thứ tự ảnh qua reload. TinyMCE fallback lưu HTML qua reload. Kiểm GET lọc/tìm và POST dự phòng liên hệ khi chặn JS. Ảnh, log browser-matrix-final.log, browser-actions.log, browser-fallback-final.log, filepond-verified.log và tinymce-fallback-verified.log ở **.superpowers/g2/**.
- **Manual** chủ dự án đã xác nhận chốt G1 và 6/6 nhóm G2 trong phạm vi luồng đã kiểm. PC/SC, gateway thật, SMTP/Cloudinary thật, Tiny Cloud G2, kiểm giá demo và migration Role thật vẫn **NOT_RUN**. [Nghiệm thu G2](MANUAL_TEST_GUIDE.md#g2--nghiệm-thu-danh-mục-tour-và-đơn)

## Hồi quy G2.1

| Bộ chạy | G2 | G2.1 PASS | FAIL | SKIP |
|---|---:|---:|---:|---:|
| Node và jCardSim riêng | 247 | 247 | 0 | 0 |
| Mongo integration serial | 379 | 385 | 0 | 0 |
| Applet Gradle offline | 266 | 266 | 0 | 0 |
| Agent Gradle offline | 31 | 31 | 0 | 0 |
| **Tổng** | **923** | **929** | **0** | **0** |

- **Mongo.** Sáu ca mới gồm tập ID/quyền/Origin, danh mục con theo từng trạng thái, tour và lịch sử liên quan, rollback sau khi đã xóa một bản ghi trên Mongo và hai thứ tự thắng khóa giữa xóa với khôi phục khi có tiến trình tạo con/gắn tour. Tổng 385 đã gồm sáu ca mới và các suite kho, ví, receipt, vé, check-in, phân quyền. Xem `.superpowers/g2/g21-regression-run-mzE4OU/`. [Ca tích hợp](../test/integration/g2-admin-lists.test.js)
- **Applet và Agent.** Chạy Gradle offline với JDK 17 và `--rerun-tasks`. Đếm từ báo cáo JUnit XML của hai subproject. Xem `.superpowers/g21/java.log`.
- **Chromium và Pug.** Pug 70/70. Chromium 294/294, 49 route/trạng thái ở 320/360/390/768/1024/1440 px. Lượt bấm thật ở 360 và 1440 px chạy riêng qua sáu trang, gồm kiểm chọn, ID bulk, không dịch layout, xác nhận/hủy, quyền, xóa danh mục, kết quả F5 và clamp. Các lượt Chromium/Pug đứng ngoài tổng 929. Xem `.superpowers/g21/browser-matrix.log`, `browser-actions-360.log` và `browser-actions-1440.log`.
- **Hồi quy thao tác G2.** Fixture mặc định khởi động từ `node scripts/acceptance-g1.cjs --g2`. Chạy lại tạo/sửa/xóa mềm/khôi phục danh mục, giá/tồn/lịch trình và trash tour, sửa/hủy/ẩn/khôi phục đơn và đối chiếu snapshot Mongo, kho, ledger. Xem `.superpowers/g21/browser-g2-regression.log`.
- **Nghiệm thu chủ dự án.** Chủ dự án đã xác nhận 6/6 nhóm G2 và cả UI-G2-001, FUNC-G2-001. Thẻ vật lý, dịch vụ và migration Role thật vẫn NOT_RUN. [Hướng dẫn tập trung](MANUAL_TEST_GUIDE.md#g21--nghiệm-thu-hai-thay-đổi-cuối)

## G3 · Kiểm thử Dashboard và khách

Kết quả ngày 28/11/2026, nhánh `feature/smartcard`, HEAD `2e1e450`. Baseline chạy lại từ nguồn G2 trước khi sửa. Lượt cuối dùng Node 25.9, MongoDB 8.3 replica set test loopback, Agent jCardSim, JDK 17 và Gradle offline.

| Suite | Baseline G2 | G3 PASS | FAIL | SKIP |
|---|---:|---:|---:|---:|
| Node và Agent mô phỏng | 247 | 247 | 0 | 0 |
| Mongo integration tuần tự | 385 | 391 | 0 | 0 |
| Java Card Applet | 266 | 266 | 0 | 0 |
| Java Agent | 31 | 31 | 0 | 0 |
| **Tổng** | **929** | **935** | **0** | **0** |

- **Node/Mongo.** Lượt cuối có log `.superpowers/g3/g3-delivery-run-yV7yh3/node.log` và `integration.log`. Test Mongo G3 có sáu ca mới, thêm assertion mốc settlement/receipt và replay ở suite ví/hoàn đã có. Hồi quy checkout, signed callback, ví, hoàn, check-in, quyền, restore, xóa vĩnh viễn danh mục và rollback trong cùng lượt. Baseline dưới `.superpowers/g3/baseline-run-IxNMpl/`.
- **Rà soát độc lập và RED/GREEN.** Đóng các phát hiện quan trọng về scope archive, nghĩa vụ thẻ cũ và thẻ thiếu, đối chiếu nội dung receipt, log biên nhận muộn lặp. Lượt full trước bàn giao bắt thêm khác biệt câu 403 ở route khách, sửa và chạy lại toàn suite. Log lượt RED trong `red-run-42uAhM/`, `review-red-run-LPRPjN/` và `reconciliation-red-run-285Jml/`.
- **Applet/Agent.** Gradle chạy mới với `--offline --rerun-tasks` từ bản phân phối đã cache. Đếm XML từ hai subproject. Java và APDU giữ cùng mã nguồn giữa baseline và G3. Log `.superpowers/g3/gradle.log` và `gradle-counts.log`.
- **Pug.** 72/72 compile thành công, từ baseline 70/70.
- **Chromium.** 54 route/trạng thái × 6 viewport = **324/324**, log `site-matrix-delivery.log`. Lượt G3 riêng có click/form và xác minh chart, số tháng, lỗi mạng, response sai thứ tự, reload/Back/Forward, tab, phân quyền và layout ở 320/360/390/768/1024/1440 px. Xem `browser-actions-delivery.log`. Ảnh Dashboard và list trước/sau ở 360/1440 px đặt dưới `.superpowers/g3/`.
- **G2.1 qua Chromium trên source G3.** Fixture `--g2` riêng, 360 px, 18 thao tác modal, 0 lỗi trang. Kiểm không có bộ đếm bulk, chọn bằng bàn phím/nhãn, ID chính xác, ẩn/khôi phục đơn và xóa vĩnh viễn danh mục đủ điều kiện. Log `browser-g21-delivery.log`.
- **Manual và NOT_RUN.** Chủ dự án đã xác nhận 3/3 nhóm chức năng G3. DB thật, migration Role, backfill, dịch vụ thật, PC/SC và thẻ vật lý là **NOT_RUN**. [Hướng dẫn nghiệm thu](MANUAL_TEST_GUIDE.md#g31--nghiệm-thu-giao-diện)

## G3.1 · Hồi quy giao diện

Chủ dự án xác nhận manual PASS 2/2 nhóm, gồm G31-01 Dashboard và G31-02 Chi tiết khách hàng. [Kịch bản nghiệm thu](MANUAL_TEST_GUIDE.md#g31--nghiệm-thu-giao-diện)

| Bộ kiểm | Baseline chạy lại | Bàn giao | FAIL / SKIP lần cuối |
|---|---:|---:|---:|
| Node và jCardSim | 247 | 250 | 0 / 0 |
| Mongo replica set serial | 391 | 391 | 0 / 0 |
| Applet Gradle offline | 266 | 266 | 0 / 0 |
| Agent Gradle offline | 31 | 31 | 0 / 0 |
| **Tổng** | **935** | **938** | **0 / 0** |
| Pug | 72/72 | 73/73 | 0 / 0 |
| Chromium 54 route/trạng thái × 6 viewport | 324/324 | 324/324 | 0 / 0 |

Ba ca Node mới kiểm 40 binding, HTML restricted và semantics hồ sơ. Browser riêng bấm disclosure/nút mở đơn, đổi tháng, kiểm chart và 40 giá trị, lỗi mạng, race, hướng quay lại đúng query qua nhiều tab, bảng cuộn và quyền. Kết quả, ảnh 360/1440 px và mã thoát trong `.superpowers/g31/`. [Báo cáo G3.1 và phạm vi NOT_RUN](G3_1_REPORT.md#kiểm-thử)

## G4 · Smart Card

| Bộ kiểm thử | Checkpoint G3/G3.1 chạy lại | G4 PASS | FAIL / SKIP |
|---|---:|---:|---:|
| Node với Agent jCardSim | 250 | 252 | 0 / 0 |
| Node tích hợp MongoDB replica set tuần tự | 391 | 412 | 0 / 0 |
| Java Card Applet | 266 | 266 | 0 / 0 |
| Java Agent | 31 | 31 | 0 / 0 |
| **Tổng** | **938** | **961** | **0 / 0** |
| Pug compile | 73/73 | 73/73 | 0 / 0 |
| Chromium · 54 route/trạng thái × 6 viewport | 324/324 | 324/324 | 0 / 0 |

Suite Node/MongoDB dùng replica set loopback cổng 27018 và Agent 32037. Log cuối ở `.superpowers/g31/g4-final-run-leYeIb/`. Gradle chạy `:applet:test :agent:test :agent:installDist` với `--offline --rerun-tasks`. Số Java lấy từ XML. Ma trận Chromium dùng fixture mới, sáu viewport 320/360/390/768/1024/1440. Log ở `.superpowers/g4/final-matrix-fresh.log`.

Hồi quy Chromium G2 chạy 18 thao tác modal cùng bộ lọc/phân trang và bulk danh mục, tour, đơn, 0 lỗi trang. Hồi quy G3/G3.1 đối chiếu 40 chỉ số, quyền hồ sơ, phản hồi đến sai thứ tự, lọc và điều hướng. Lượt Agent riêng tiêm phiên bản applet không hỗ trợ vào phản hồi GET_PUBLIC_INFO và kiểm bị từ chối trước PIN/phiên. Log tương ứng ở `.superpowers/g4/g2-browser-regression.log`, `g3-ui-regression.log` và `incompatible-transport.log`.

| Nhóm | Bằng chứng mục tiêu |
|---|---|
| G4.1 | DOM tái hiện giữ dữ liệu chip cũ rồi chạy xanh. Chromium/jCardSim 9/9 nhóm luồng vòng đời. Có ba cách phát hành, đổi PIN, đọc/ghi hồ sơ/JPEG, lỗi Agent ở lớp transport, PIN sai năm lần và reset giữ 100.000 đ, một vé cùng ảnh. |
| G4.2 | Suite phát hành 29/29 và suite vòng đời/Admin 22/22. Kiểm chuẩn hóa, race, ảnh chỉ cập nhật lúc finish, tra cứu và mất response, thu hồi chặn dấu check-in khi bản ghi thao tác đã hết hạn. Cấp lại qua Chromium/jCardSim chuyển 800.000 đ, khoản nạp chờ 30.000 đ và một vé sang thẻ mới. |
| G4.3 | Suite khách 26/26 và suite hủy/hoàn 20/20. Kiểm lịch sử thẻ cũ thuộc đúng chủ, khoản cổng tới muộn, cap, receipt, hoàn tiền mặt và rollback. Chromium nạp tiền mặt 20.000 đ một lần trên thẻ cấp lại và đọc thấy 850.000 đ. Lượt khác dùng VNPay mock và checkout qua jCardSim, làm mất phản hồi rồi đối chiếu tồn và hoàn. |
| G4.4 | Suite check-in 16/16. Kiểm ngày VN, số mục vé và số khách, phân trang, loại vé hủy legacy khỏi quét/ghi và giữ chốt pending. Chromium lọc chuyến, xác nhận ba vé, hủy modal, mất một response xác nhận và quét lại. |
| G4.5 | Chromium thao tác 4/4 nhóm tra cứu, gồm lọc theo tên không dấu, 202 thẻ, Enter, F5/Back/Forward, trang nhật ký/giao dịch độc lập và giới hạn vai trò. |
| G4.6 | Suite email HTTP/MongoDB 7/7. Kiểm nonce đúng mục đích, cùng phiên, thẻ thay thế, TTL, thử sai, hai chủ tranh địa chỉ, epoch và rollback audit. Chromium kiểm lọc ví, xác thực thẻ qua jCardSim, OTP sai, hai OTP hợp lệ và đăng nhập lại. |

Hai yêu cầu **REMOVED_BY_OWNER** giữ trạng thái. **NOT_RUN** cho PC/SC, thẻ vật lý/CAP, SMTP/Cloudinary thật, gateway sandbox/live, demo DB và migration Role. Tự sửa họ tên, ngày sinh và ảnh chip **BLOCKED** ở applet v1. [Đối chiếu và thiết kế](G4_REPORT.md)

## G4.1 FIX · Hồi quy

| Bộ kiểm thử | G4 baseline PASS | G4.1 FIX PASS | FAIL / SKIP |
|---|---:|---:|---:|
| Node và Agent jCardSim | 252 | 253 | 0 / 0 |
| HTTP/Mongo replica set, chạy tuần tự | 412 | 415 | 0 / 0 |
| Java Card applet | 266 | 266 | 0 / 0 |
| Java Agent | 31 | 31 | 0 / 0 |
| **Tổng** | **961** | **965** | **0 / 0** |

- Thêm một ca Node về hủy PIN và đổi thẻ trong modal. Thêm ba ca Mongo về scanner hiện khi chưa chọn chuyến, đối chiếu hai đơn cùng thẻ theo đúng ngày và từ chối tự sửa định danh trên v1. Ca trang âm kiểm HTTP 200 và trang 1 theo đặc tả mới. Ca khác vẫn kiểm bộ lọc trạng thái không hợp lệ bị từ chối. [Scanner](../test/card-admin.test.js) · [Check-in](../test/integration/ticket-checkin.test.js) · [Hồ sơ v1](../test/integration/card-customer.test.js)
- Build `:agent:installDist` thành công. Pug **73/73**. Chromium **54 route/trạng thái × 6 viewport = 324/324**, 0 issue ghi nhận. G41F-01 kiểm trang 20/41, F5/Back/Forward, clamp và quyền. G41F-02 kiểm bố cục 320/360/390/768/1024/1440, PIN và ba đơn thật trên chip ảo qua hai lượt success/partial. G41F-03 kiểm tương thích v1 và từ chối định danh. Luồng đổi email hai OTP chạy lại thành công bằng Chromium, Agent và mailbox mock.
- **BLOCKED/NOT_RUN** cho ghi và phục hồi định danh capability mới. PC/SC, thẻ vật lý, EEPROM/CAP mới, demo DB, gateway thật, SMTP thật và Cloudinary thật **NOT_RUN**. [Số chạy, log và trình tự nghiệm thu](G4_1_FIX_REPORT.md#review-và-kiểm-thử)
