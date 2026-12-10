# G6 · Client, khách hàng và khôi phục quản trị

Ngày triển khai: 30/11/2026. Phạm vi theo yêu cầu bảy nhóm của chủ dự án. **IMPLEMENTED, TESTED trên fixture; chờ chủ dự án nghiệm thu.** Không chuyển thành DONE V3 từ kết quả tự động.

## Cập nhật menu và trang chủ ngày 04/12/2026

Menu desktop mở các cấp con bằng khung bên cạnh, giữ nguyên tọa độ các hàng Bắc/Trung/Nam khi rê chuột; đổi phía/giới hạn khung theo viewport, vẫn đóng khi rời chuột. Mobile giữ touch accordion. Home hỗ trợ dữ liệu cũ chưa có marker bằng cách nhận đúng root public duy nhất theo tên/slug chuẩn của header, ưu tiên cấu hình `semanticKey` tường minh và loại trường hợp mâu thuẫn/trùng. Lấy đủ nhánh domestic; cả hai CTA dẫn cùng URL với header, không tự cập nhật danh mục demo.

Lượt mới: **403 Node + 543 Mongo/HTTP = 946 PASS, 0 FAIL, 0 SKIP**, **42 nhóm browser PASS, 0 page errors**, **85 Pug + 74 JS/CJS PASS**. Log `.superpowers/g6/home-nav-verified-run-aW43Ng/{node,integration}.log`; browser `.superpowers/g6-nav-stable/after/results.json`. Các lần chạy riêng không cộng chồng vào tổng này. Truy cập HTTP GET chỉ đọc website thực tại `127.0.0.1:3002` xác nhận Home có 8 tour trong nước và hai CTA lần lượt là `/category/tour-trong-nuoc`, `/category/tour-nuoc-ngoai`, khớp header. Chi tiết nguyên nhân, ảnh, phạm vi và nghiệm thu tại [G6_ADMIN_UI_REPORT.md](G6_ADMIN_UI_REPORT.md).

Java suites riêng, provider thật, thẻ vật lý không chạy lại trong lượt này. Hồi quy ghi trên database test riêng; dữ liệu demo chỉ truy vấn đọc. Không G6.5, commit/push; owner acceptance vẫn chờ xác nhận. Các kết quả phía dưới là những mốc lịch sử trước lượt sửa này.

## Cập nhật kiểm chứng ngày 04/12/2026

Đã xử lý tám Integration FAIL từ fixture tour trong `test/integration/card-pay.test.js`: ngày cố định 01/12/2026 được thay bằng thời điểm chạy từng test cộng 30 ngày. Không đổi điều kiện ngày khởi hành trong production. Bổ sung một bài kiểm tra ngày quá hạn, vừa chạm thời điểm khởi hành và thiếu ngày: đều trả `OUT_OF_STOCK`, không tạo Order/Tx/Op và không trừ chỗ.

| Phạm vi | Kết quả mới | Bằng chứng |
| --- | --- | --- |
| Tái hiện card-pay trước sửa | **27 PASS, 8 FAIL** | [card-pay-red.log](../.superpowers/g6-fixture-dates/card-pay-red.log) |
| Card-pay sau sửa | **36 PASS, 0 FAIL, 0 SKIP** | [card-pay-green.log](../.superpowers/g6-fixture-dates/card-pay-green.log); 35 bài cũ và một bài bảo vệ ngày mới |
| Toàn bộ Node, có Agent simulator riêng | **400 PASS, 0 FAIL, 0 SKIP** | [node.log](../.superpowers/g6/relative-dates-run-U4tvQk/node.log) |
| Toàn bộ Integration, chạy tuần tự trên replica test riêng | **540 PASS, 0 FAIL, 0 SKIP** | [integration.log](../.superpowers/g6/relative-dates-run-U4tvQk/integration.log) |

Tổng lượt Node + Mongo/HTTP mới: **940 PASS**, không cộng lại 36 bài card-pay đã nằm trong Integration. Tám SKIP ở lệnh Node mặc định là tám bài E2E trong `test/card-e2e.test.js`, chủ động yêu cầu `AGENT_URL`; lượt mặc định thiếu biến này nên đạt 392 PASS/8 SKIP. Khi cung cấp Agent Java/jCardSim riêng ở cổng 32044, cả tám đã chạy và PASS, không sửa guard SKIP. Danh sách tám bài và giải thích chi tiết nằm tại [báo cáo G6 Admin UI](G6_ADMIN_UI_REPORT.md#giải-thích-tám-unit-skip).

Replica test mới cổng 27018 có kiểm tra dbPath/PRIMARY, database `vietnam-travel-smartcard-test`; không nạp cấu hình database demo. Runner dừng Mongo/Agent do nó tạo sau kiểm thử. Lượt follow-up chỉ sửa test và báo cáo; không sửa nghiệp vụ, UI, Java, secrets, dependencies, database demo hoặc điều kiện quyền/ngày. Chưa G6.5, chưa commit/push; owner acceptance vẫn chờ nghiệm thu. Bằng chứng browser UI và các mốc Java trước đó không được tính thành lần chạy mới trong lượt này.

## Phạm vi source

| Nhóm | Thay đổi và điểm đọc code |
|---|---|
| 1 · Trang chủ | `controllers/client/home.controller.js`, `models/category.model.js`, `helpers/category.helper.js`: ưu tiên `semanticKey` domestic/foreign do Admin chọn. Dữ liệu cũ thiếu marker được nhận qua root public duy nhất có tên/slug chuẩn như header; không dùng ID cố định. Lấy tour trong cả nhánh và dùng slug thật cho CTA. Marker trùng bị chặn trong transaction; root thiếu/ẩn/mâu thuẫn/trùng không được đoán. Admin vẫn có thể chọn marker khi đổi sang tên/slug khác. Không tự gán marker trên demo. |
| 2 · Category/Search | `helpers/tour-listing.helper.js`, hai controller và `views/client/partials/tour-filter.pug`, `tour-results.pug`: chung tên tour, điểm đi/đến, ngày Việt Nam, số khách, giá; GET giữ điều kiện khi sort/page, sort ổn định với `_id`, chặn query array/object/regex/date/số sai. 9 tour mỗi trang. CSS cho panel lọc mobile cuộn được đến Apply/reset. |
| 3 · Detail/cart/checkout | `helpers/tour-booking.helper.js`, `cart.controller.js`, `tour.controller.js`, `order.controller.js`, `public/assets/js/cart-state.js`, `cart-page.js`: chặn ngày đã qua/ngừng bán/hết chỗ; giữ item lỗi, cảnh báo giá/chỗ/trạng thái, định danh tour+điểm đi, thoát lỗi HTTP/JSON/mạng không xóa giỏ. Giữ số khách đã chọn để sửa. Reconcile nhiều tab/generation; HTML escape; không lộ nội dung tour ẩn từ ID đoán. Giá chào trên UI thay đổi trước checkout trả PRICE_CHANGED và rollback. Giữ transaction/CAS/idempotency/gateway settlement G1–G5. |
| 4 · Đơn hàng của tôi | `/order/mine`, `/order/mine/:id`, `my-orders.controller.js`: bắt buộc phiên thẻ hiện hành; customerId từ server. Tìm mã/tên tour, lọc trạng thái/thanh toán/phương thức/ngày, page/size, chi tiết snapshot, khách, giá/giảm/tổng, hoàn tiền và vé. `order-refund-presentation.helper.js` tách nguyên logic đọc đối soát từ Admin để dùng chung. Không cấp quyền từ query/body. |
| 5 · Khách hàng | `user.controller.js`, `customer-management.helper.js`, `customer-management-enrollment.helper.js`, Customer/Enrollment model: CRUD/xóa mềm/trash/restore, loại/nguồn/hạng/thẻ/ngày/tìm/page, chi tiết hồ sơ/đơn/thẻ/ví/vé. Checkout transaction tạo guest bằng hash scope đã ký, không dedup email/phone. `guestCustomerId` là tham chiếu hồ sơ, customerId vẫn là quyền sở hữu member. Chi tiêu thống kê từ snapshot thu tiền hợp lệ; đơn paid thiếu chứng cứ có đếm cảnh báo, không cộng giả. totalSpent tính hạng giữ nguyên. Dashboard tách vãng lai/thành viên. |
| 5 · Xác minh thành viên | Khách có lịch sử: đúng browser signed guest scope + email OTP. Hồ sơ Admin chưa có bất kỳ đơn/thẻ/scope: lời mời + OTP email. Proof ngắn hạn, hash, quota, revision, một lần, consume transaction với Admin có customer-enroll; chỉ lúc đó liên kết lịch sử. Vé tour đã trả tiền trước conversion đủ chứng cứ/snapshot/ngày mới vào pending; không replay settlement/cộng hạng. Phát hành thẻ chặn guest chưa xác minh; nút từ profile member không có thẻ điền sẵn khách. Không có đăng ký/mật khẩu Customer. |
| 6 · Thùng rác Admin/Role | `setting.controller.js`, `setting.route.js`, hai trang trash: tìm kiếm/page/size, restore một/bulk all-or-nothing, quyền trash và restore riêng. Account restore inactive, tăng sessionVersion; giữ password/role/cardRequired. Actor/target/Role locks, chống leo thang, manager cuối và staff card G5 vẫn có hiệu lực. Không hard-delete. Sidebar/landing/settings hỗ trợ người chỉ có quyền trash. |
| 7 · Super Admin | `scripts/g6-super-admin.cjs`, [hướng dẫn](G6_SUPER_ADMIN.md): nhóm riêng nhận toàn bộ registry quyền, local dry-run mặc định, guard đúng URI/DB/rsdemo PRIMARY/6 seed markers. Hướng dẫn tự tạo account/mật khẩu qua UI rồi operator gán đúng ID+email. Không đổi Smartcard Full và không nới web delegation. Chưa chạy script vào demo, kể cả dry-run. |

## Kiểm chứng

Mốc kiểm chứng ngày 30/11/2026 (lịch sử): **1.176 PASS,0 FAIL,0 SKIP** (361 Node +518 Mongo/HTTP +266 Applet +31 Agent), **85 Pug +63 JS/CJS PASS**, **14 nhóm browser PASS,0 page errors**. Review độc lập không còn finding P0–P2 trong phạm vi. Node/Mongo ở `.superpowers/g6/verified-run-LCLmeJ/`, Java `gradle.log`, browser `browser-results.json`/`browser-verified.log`. Fixture6e5043749d4cc1d2 đã dừng, nghiệm thu mở fixture mới.

Kết quả cuối được ghi đồng bộ tại [báo cáo kiểm thử](PROJECT_TEST_REPORT.md). Log từng vòng và review trong `.superpowers/g6/` cùng `.superpowers/g6-*-review.md`. Các vòng RED/harness lỗi giữ riêng, không cộng vào PASS cuối.

- Regression mới đã tái hiện rồi sửa: guest email trùng chặn member OTP/đổi email; vé paid trước conversion chưa vào queue; readonly DOB sai so sánh khi sửa địa chỉ; blank guest email bị validator Query coi là member; giỏ thay đổi nhiều tab và chữ hoa/thường ID; panel mobile không cuộn được.
- Fixture role-mapping đã bỏ quyền trash G6 tường minh khỏi tập legacy để tiếp tục kiểm đúng fallback. Bài G2 từng kỳ vọng tự bỏ item khi category tạm dừng được đổi đúng G6: giữ item unavailable, booking vẫn từ chối. Assertion G3.1 cập nhật nhãn chi tiêu dùng tính hạng để phân biệt thống kê. Không bỏ/nới guard quyền/stock/payment để có PASS.
- Browser dùng Chromium thật, click/form và kiểm Mongo đã persist; provider/SMTP/upload là mock fixture. Riêng session My Orders được mock service fixture cấp để kiểm UI; RSA/card auth có hồi quy integration riêng. Không gọi đây là đăng nhập thẻ vật lý hoặc production E2E.
- Super Admin CLI chỉ unit/mock với guard; account/Role restore có Mongo thật trong DB kiểm thử riêng. Demo local tool apply, SMTP thật, gateway thật, thẻ vật lý và nghiệm thu chủ dự án: **NOT_RUN**.

## Bảo toàn và bàn giao

Không sửa `.env`, keys/secrets, dependencies; không reset demo, không chạy seed vào demo, không commit/push/deploy. `debug.log` có sẵn giữ nguyên. Fixture dùng replica set mới và DB `vietnam-travel-smartcard-test` hoặc DB acceptance có Run ID, kiểm lại host/dbPath trước mutation. G6.5 chưa triển khai. Quyết định REMOVED_BY_OWNER về MoMo và tự sửa định danh chip được giữ.

Chủ dự án chỉ nghiệm thu phần G6 mới và lỗi sửa theo [G6_ACCEPTANCE.md](G6_ACCEPTANCE.md); hồi quy G1–G5 do suite tự động thực hiện. Tình trạng G5 chưa được tự đổi thành owner accepted.
