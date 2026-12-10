# G6 Admin UI — 04/12/2026

Trạng thái: **IMPLEMENTED**, đã kiểm tra Chromium trên fixture riêng. Owner acceptance trên môi trường sử dụng thực tế vẫn chờ người dùng kiểm tra. Không triển khai G6.5, không commit/push, không ghi database demo.

## Menu không nhảy vị trí và khối tour trang chủ — 04/12/2026

**Nguyên nhân menu:** bản hover trước mở các cấp con trong luồng dọc của cùng một cột. Mở/đóng miền Bắc làm đổi tọa độ các hàng miền Trung/miền Nam ngay dưới con trỏ. Đã thay bằng khung con mở bên cạnh trên desktop (`public/assets/js/script.js::positionPanel`, CSS header): hàng anh em và chiều cao panel gốc không đổi; khung tự đổi phía/giới hạn tọa độ để nằm trong viewport. Menu dài vẫn có cuộn; cuộn panel cha đóng các khung con để không treo ở tọa độ cũ. Fit/resize định vị lại khung đang mở. Mobile giữ kiểu mở dọc bằng touch, nền phủ kín hàng và Enter/Escape giữ nguyên.

**Nguyên nhân Home:** kiểm tra trực tiếp chỉ đọc xác nhận hai root public `Tour Trong Nước` / `tour-trong-nuoc` và `Tour Nước Ngoài` / `tour-nuoc-ngoai` đều chưa có `semanticKey`. Trong snapshot có 136 tour `active` thuộc 15 danh mục domestic đang public, nhưng controller chỉ nhận marker nên trả danh sách rỗng và link `/search`. Không sửa marker hay dữ liệu demo. `home.controller.js` hiện ưu tiên marker duy nhất; khi dữ liệu cũ chưa có marker thì dùng root public duy nhất khớp chính xác tên/slug chuẩn trên header. Không dùng ID cố định hoặc khớp từ khóa gần đúng; cấu hình trùng/mâu thuẫn tiếp tục bị loại. Tour được lấy trong cả root và các cấp con đang public, giới hạn 8 như cũ; CTA dùng slug thật của cùng root.

**Kiểm chứng mới:**

- Baseline menu: **19 PASS, 4 FAIL**, tái hiện tọa độ anh em/chiều cao panel thay đổi và đường đi chuột Bắc → Trung bị sai ở 1440/1024px. Sau sửa: **42 PASS, 0 FAIL, 0 page errors**, gồm đi chuột chậm, hover nhiều cấp/Xem thêm, rời chuột, giới hạn viewport của các khung đang mở, cuộn bằng bánh xe để đóng nhánh con, bàn phím, touch 768/390/320px, dữ liệu tour Home và click đối chiếu cả hai CTA với header tại năm kích thước.
- Toàn bộ Node có simulator: **403 PASS, 0 FAIL, 0 SKIP**. Toàn bộ Integration: **543 PASS, 0 FAIL, 0 SKIP**. Tổng **946 PASS** không cộng chồng các bài chạy riêng/browser. Ba unit mới và ba Mongo/Pug mới kiểm dữ liệu cũ thiếu marker, kế thừa cấu hình khi đổi tên, toàn bộ nhánh public, URL header/CTA, danh mục mâu thuẫn/ẩn và không ghi marker.
- Kiểm tra HTTP GET chỉ đọc tại website đang chạy `http://127.0.0.1:3002`: khối trong nước có **8 thẻ tour**, “Xem tất cả” là `/category/tour-trong-nuoc`, “Tìm tour nước ngoài” là `/category/tour-nuoc-ngoai`, khớp header. Đây là kiểm tra trực tiếp, tách với browser fixture.
- Pug **85/85**, syntax JS/CJS **74/74 PASS**. Không chạy lại Java suites riêng hoặc provider/thẻ vật lý; simulator phục vụ tám E2E Node như các lượt trước.

Bằng chứng: [browser results](../.superpowers/g6-nav-stable/after/results.json), [menu miền Trung ổn định](../.superpowers/g6-nav-stable/after/stable-central-1440.png), [nhiều cấp/đổi phía](../.superpowers/g6-nav-stable/after/nested-hover-1024.png), [tour Home](../.superpowers/g6-nav-stable/after/home-domestic-1440.png), [HTTP Home chỉ đọc](../.superpowers/g6-nav-stable/live-home-read-only.json), [Node](../.superpowers/g6/home-nav-verified-run-aW43Ng/node.log), [Integration](../.superpowers/g6/home-nav-verified-run-aW43Ng/integration.log). Các phép ghi tạo dữ liệu browser chỉ dùng DB acceptance `c3546d14d2268e70`; hồi quy dùng replica/database test riêng. Không đổi dữ liệu demo, đặt tour, thanh toán, Smart Card hoặc phân quyền; chưa commit/push, chưa G6.5.

[Tổng hợp kiểm chứng cuối](../.superpowers/g6-nav-stable/final-verification.json) đối chiếu trực tiếp các log và xác nhận các cổng fixture đã trống sau khi dừng đúng dịch vụ test sở hữu. Website thực cổng 3002 được giữ nguyên. Review độc lập không có phát hiện Critical/Important; hai khoảng trống bằng chứng về cuộn và giới hạn khung đã được bổ sung vào lượt browser 42/42.

## Thứ tự nút Nhóm quyền và hover danh mục Client — 04/12/2026

Theo điều chỉnh mới của owner, toolbar Nhóm quyền có thứ tự **tìm kiếm → Xóa bộ lọc → Tạo mới → Thùng rác**. Chỉ di chuyển wrapper reset có sẵn trong `setting-role-list.pug`, giữ nguyên khoảng cách và các điều kiện quyền.

Menu danh mục Client trước đó chỉ nhận hover ở danh mục nằm trực tiếp trên thanh điều hướng; các cấp con và danh mục trong **Xem thêm** phải bấm mới mở. `public/assets/js/script.js` hiện dùng cùng `pointerenter/pointerleave` cho mọi toggle, gồm Xem thêm: chuột mở danh mục con khi đi vào và đóng khi đi ra, kể cả sau khi toggle đã nhận focus từ click. Khi đóng một nhánh, các cấp con và `aria-expanded` cũng được đóng đồng bộ. Hover chỉ áp dụng cho chuột trên giao diện desktop; thao tác chạm, Enter/Escape và đường dẫn danh mục giữ nguyên.

`public/assets/css/style.css` cho link phủ phần chiều rộng còn lại trong hàng, tô nền hover/focus cho **cả hàng, gồm vùng mũi tên** và đổi chữ/mũi tên sang trắng. Đây là mốc hover ban đầu; bố cục mở dọc trên desktop sau đó đã được thay bằng khung bên cạnh trong lượt sửa menu không nhảy vị trí ở đầu báo cáo. Mobile tiếp tục mở dọc, thụt lề ở chữ để nền vẫn phủ cả hàng. Không thêm thư viện.

Kiểm tra mới trên fixture riêng `059cb180dac81940`: baseline **5 PASS, 14 FAIL**; sau sửa **19 PASS, 0 FAIL, 0 page errors** tại 1440/1024px (chuột, nhiều cấp, Xem thêm, rời chuột sau click, Enter/Escape), 768/390/320px (touch, link danh mục, đóng qua overlay) và toolbar Admin 1440/768/390/320px. Đã mở ảnh kiểm tra nền phủ hàng, chữ trắng và vị trí nút; hồi quy Node liên quan **32/32 PASS**, Pug **85/85**, syntax JS/CJS **73/73 PASS**. Đây là lượt UI bổ sung, không cộng vào tổng các lượt kiểm thử trước đó.

Bằng chứng: [results.json](../.superpowers/g6-nav-hover/after/results.json), [menu nhiều cấp](../.superpowers/g6-nav-hover/after/background-1440.png), [Xem thêm](../.superpowers/g6-nav-hover/after/more-nested-1024.png), [mobile](../.superpowers/g6-nav-hover/after/touch-menu-320.png), [toolbar Nhóm quyền](../.superpowers/g6-nav-hover/after/roles-390.png). Tài nguyên font/icon được cache đúng font hiện có để chụp ảnh. Seed danh mục nhiều cấp và thay đổi trạng thái dữ liệu cũ chỉ nằm trong DB acceptance có Run ID/dbPath đã kiểm tra; không ghi demo. Review độc lập không có finding Critical/Important; fixture test đã dừng. Không đổi API, nghiệp vụ hoặc phân quyền; chưa commit/push, chưa G6.5.

## Sửa khoảng cách nút hồ sơ — 04/12/2026

Đã tái hiện hai nút chữ **Sửa hồ sơ / Xóa hồ sơ** trên trang chi tiết khách hàng dính nhau với khoảng cách đo được **0px** tại 1440, 768, 390 và 320px. `views/admin/pages/user-detail.pug` chỉ thêm class `ca-btn-row` sẵn có vào wrapper `ca-actions`: khoảng cách 10px, cho phép xuống dòng, có khoảng cách với thanh tab; không thêm CSS hoặc đổi nghiệp vụ/quyền/hook action.

Browser sau sửa: **8 PASS, 0 FAIL, 0 page errors** — kiểm tra khoảng cách/không tràn trang ở bốn kích thước, điều hướng Sửa bằng bàn phím, mở xác nhận Xóa rồi hủy và xác nhận không phát sinh PATCH khách hàng. Hồi quy `node --test test/g31-ui.test.js`: **3/3 PASS**. [Kết quả](../.superpowers/g6-customer-actions/after/results.json), [ảnh desktop](../.superpowers/g6-customer-actions/after/customer-detail-1440.png), [ảnh mobile 320](../.superpowers/g6-customer-actions/after/customer-detail-320.png). Fixture `c6339130937a65a2` riêng đã được dừng sau kiểm thử; không ghi database demo, chưa commit/push. Đây là lượt kiểm tra bổ sung riêng, không cộng chồng vào các tổng test trước đó.

## Thay đổi

| Phần | Kết quả và nguồn code |
| --- | --- |
| Khách hàng | `views/admin/pages/user-list.pug`: dùng `listFilter`, `listDates`, `listSearch`, `listReset`, `listPagination` và cấu trúc `section-4/5/6` của danh mục/tour. Đổi thành **+ Tạo mới**, đặt trước **Thùng rác**, dùng đúng hai class nút cũ. Gộp hai ngày thành một nhóm, giữ nguyên các tham số lọc và giới hạn từ khóa 120 ký tự. |
| Thao tác khách hàng | Dùng `inner-buttons`, icon mắt/bút/thùng rác và tooltip. Chi tiết xanh, sửa đen, xóa đỏ theo giao diện cũ. Giữ hook `data-customer-action` và xác nhận/xử lý request hiện có. |
| Bảng khách hàng | Giữ đủ thông tin, hạn chế xuống dòng ở tiêu đề, email, điện thoại, ngày và tiền. Họ tên vẫn được phép xuống dòng. Bảng có cuộn ngang bên trong và nhận focus bàn phím, không kéo tràn toàn bộ trang. |
| Cài đặt chung | `setting-list.pug` chỉ còn ba loại ô: Thông tin website, Tài khoản quản trị, Nhóm quyền. Ô tài khoản/nhóm quyền dẫn vào danh sách nếu có quyền xem; nếu chỉ có quyền thùng rác thì dẫn trực tiếp vào thùng rác. Không đổi middleware/phân quyền. |
| Danh sách tài khoản/nhóm quyền | Tạo mới đứng trước Thùng rác; tái sử dụng `inner-button-create` và `inner-button-trash`. Theo điều chỉnh mới của owner, Xóa bộ lọc của nhóm quyền đứng trước cả hai nút. |
| Ba thùng rác G6 | Tái sử dụng checkbox, chọn tất cả, bulk select, Áp dụng, tìm kiếm, khôi phục, quay về danh sách và phân trang có sẵn. Thùng rác tài khoản/nhóm quyền đặt reset vào wrapper `inner-change-status` đã có để căn giữa. Giữ kiểm tra `subjectEditable`, các quyền khôi phục và cảnh báo nghiệp vụ cũ. |
| CSS/mixin chung | `style.css` chỉ bổ sung giới hạn chiều rộng bộ lọc để không tràn ở 320px và quy tắc riêng cho bảng khách hàng/màu Chi tiết. Không sao chép CSS tạo nút. `admin-list.pug` thêm `title` cho action mixin hiện có. |

## Ngoại lệ backend đã được owner cho phép

Owner bổ sung yêu cầu khôi phục khách hàng hàng loạt trong lượt trao đổi này. Ngoài phần đó, các thay đổi sản phẩm chỉ thuộc UI/UX.

`PATCH /admin/user/trash/change-multi` nhận `{ "option": "undo", "ids": [...] }`.

- `controllers/admin/user.controller.js::changeMultiPatch` kiểm tra từ 1 đến 100 ID hợp lệ, không trùng và tất cả còn nằm trong thùng rác.
- Route yêu cầu cả `customer-trash` và `customer-restore`; `mutation` đọc lại actor, session và quyền hiện tại trong transaction.
- `checkRestore` kiểm tra toàn bộ xung đột email với thành viên đang có và giữa các thành viên được chọn, trước lần cập nhật khách hàng đầu tiên.
- Các lần cập nhật có kiểm tra phiên bản cùng nằm trong một transaction. Test đã gây lỗi ở lần ghi thứ hai sau khi lần ghi thứ nhất thực sự chạy và xác nhận toàn bộ được rollback.
- Giữ khôi phục từng hồ sơ, xử lý chuẩn hóa email legacy và các trường được bảo toàn. Không thêm xóa vĩnh viễn, schema/migration hay thay đổi luồng Smart Card.
- UI dùng nguyên `listCheckAll`, `listCheck`, `listBulk` và JavaScript danh sách chung; chỉ thêm nhãn tài nguyên `user: "khách hàng"`.

## Kiểm chứng

| Kiểm tra | Kết quả | Bằng chứng |
| --- | --- | --- |
| Browser baseline | Tái hiện 12 lỗi kiểm tra thứ tự nút, số ô cài đặt và reset lệch wrapper | [before/results.json](../.superpowers/g6-admin-ui/before/results.json) |
| Chromium cuối | **116 PASS, 0 FAIL, 0 page errors** | [results.json](../.superpowers/g6-admin-ui/after/results.json), [log](../.superpowers/g6-admin-ui/browser-final.log) |
| Phạm vi ảnh | 7 trang G6 × 4 kích thước; thêm 4 trang danh mục/tour × 4 kích thước làm hồi quy CSS chung | [Ảnh sau sửa](../.superpowers/g6-admin-ui/after/) |
| Node toàn repo, có Card Agent simulator riêng | **400 PASS, 0 SKIP, 0 FAIL** | [node.log](../.superpowers/g6/relative-dates-run-U4tvQk/node.log); gồm tám ca E2E trước đây SKIP |
| Node mặc định, không có `AGENT_URL` | **392 PASS, 8 SKIP, 0 FAIL** | [unit-tap-before.log](../.superpowers/g6-fixture-dates/unit-tap-before.log); SKIP có lý do, không được cộng thành PASS |
| G6 customer Mongo | **20/20 PASS**, bao gồm 9 ca bổ sung cho khôi phục hàng loạt và email legacy | Trong [integration log](../.superpowers/customer-bulk-integration-27018.log), test `test/integration/g6-customers.test.js` |
| Integration trước khi sửa fixture ngày | **531 PASS, 8 FAIL, 0 SKIP** — kết quả lịch sử | [integration log](../.superpowers/customer-bulk-integration-27018.log) |
| Card-pay sau khi sửa fixture ngày | **36 PASS, 0 FAIL, 0 SKIP** | [card-pay-green.log](../.superpowers/g6-fixture-dates/card-pay-green.log); thêm một ca bảo vệ ngày quá hạn/hiện tại/thiếu |
| Integration toàn repo sau khi sửa fixture ngày | **540 PASS, 0 FAIL, 0 SKIP** | [integration.log](../.superpowers/g6/relative-dates-run-U4tvQk/integration.log), [runner log](../.superpowers/g6-fixture-dates/regression.log); 539 bài cũ và một bài bảo vệ ngày bổ sung |
| Pug/syntax | **85 Pug + 72 JS/CJS PASS** | `node .superpowers/g6/verify-source.cjs` |
| Review | Không có Critical/Important trong delta được giao; đã cập nhật plan và bằng chứng browser sau review | Review độc lập chỉ đọc code/ảnh, không đổi git hoặc database |

Tám lỗi integration cũ đã được tái hiện trong lượt follow-up ngày **04/12/2026**: fixture `test/integration/card-pay.test.js::beforeEach` cố định ngày khởi hành **01/12/2026**, nên guard đặt tour trả `OUT_OF_STOCK` trước các kỳ vọng về ví/giá/giữ chỗ. Lượt RED: **27 PASS, 8 FAIL** trong [card-pay-red.log](../.superpowers/g6-fixture-dates/card-pay-red.log). Fixture đã đổi sang `new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)` ở mỗi lần chạy test, không thay bằng một ngày lịch cố định xa hơn và không đổi đồng hồ ứng dụng. Giữ nguyên điều kiện `departureDate: { $gt: new Date() }` trong `controllers/client/order.controller.js`; test mới xác nhận ngày quá hạn, vừa chạm thời điểm khởi hành hoặc thiếu ngày đều bị từ chối, không tạo Order/Tx/Op và không trừ chỗ. Chỉ sửa test và báo cáo trong lượt follow-up, không sửa nghiệp vụ.

### Giải thích tám Unit SKIP

Lệnh `npm.cmd test` chạy toàn bộ `test/*.test.js`, trong đó có tám bài **E2E Card Agent**, không chỉ unit thuần. `test/card-e2e.test.js:16` chủ động SKIP nếu `AGENT_URL === undefined`, với lý do rõ ràng: cần Agent simulator thật. Lượt trước thiếu biến môi trường đó; không phải test bị disable để che lỗi và cũng không liên quan tới ngày khởi hành. Đã xác nhận lại bằng reporter TAP, không suy luận chỉ từ tổng số SKIP.

Tám bài gồm:

1. `issue → change pin → auth`.
2. `signed lock/unlock`.
3. `credit/debit receipts verify`.
4. `reset pin via escrow`.
5. `profile write+commit`.
6. `ticket write → read → use → delete`.
7. `delete of an absent ticket returns 6A88`.
8. `rotating the challenge before GET_RECEIPT 6A88 makes a stale signed credit unrunnable`.

Đã chạy lại tất cả bằng Agent Java/jCardSim riêng ở `http://127.0.0.1:32044`, xác nhận `mode=sim`; cả tám **PASS** trong lượt Node **400/400**, không sửa điều kiện SKIP hay mock transport để ép chạy. Đây là E2E với simulator và test key công khai; không phải thẻ vật lý/PCSC. Lệnh mặc định khi không cấp Agent vẫn SKIP đúng tám bài này theo thiết kế.

Lượt hồi quy cuối sau sửa fixture: **940 PASS, 0 FAIL, 0 SKIP** = 400 Node + 540 Mongo/HTTP. Không cộng chồng 36 bài card-pay chạy riêng vào tổng này. Runner dùng replica mới `g2Suite` trên `127.0.0.1:27018`, database `vietnam-travel-smartcard-test`, xác nhận `dbPath` đúng `.superpowers/g6/relative-dates-run-U4tvQk/db` và PRIMARY trước khi chạy, môi trường không nạp `.env`/`DATABASE` demo. Tiến trình Mongo/Agent do runner sở hữu đã dừng sau kiểm thử. Các kết quả browser/Java ở mốc trước vẫn là bằng chứng lịch sử; lượt fixture follow-up không sửa UI hay Java và không chạy lại các suite Java riêng.

Chạy lại cùng bộ Node + Integration với simulator: đặt `$env:G2_AGENT_PORT='32044'` rồi `node .superpowers/g6/run-suite.cjs relative-dates`. Chạy riêng card-pay trên replica riêng: `node .superpowers/customer-bulk-backend-run-27018.cjs test/integration/card-pay.test.js`. Hai runner từ chối cổng đã bị chiếm; không trỏ chúng vào database demo hay Agent đang dùng với thẻ thật.

Browser kiểm tra bằng click/form thật: tạo/sửa/chi tiết/xóa hồ sơ qua icon; tìm kiếm, reset, loại/nguồn hồ sơ, ngày, kích thước trang, chuyển trang và quay về danh sách. Ba thùng rác đều được chọn tất cả bằng bàn phím, kiểm tra trạng thái indeterminate, hủy xác nhận, khôi phục hàng loạt, khôi phục từng dòng và đối chiếu request PATCH/trạng thái lưu Mongo. Ca xung đột email giữ nguyên toàn bộ hồ sơ đã chọn. Có kiểm tra thùng rác rỗng, người chỉ có quyền xem thùng rác và danh sách khách hàng giới hạn của người chỉ xem thẻ.

Các viewport: **1440×960**, **768×960**, **390×960**, **320×960**. Test kiểm tra tràn ngang trang, chồng lấn toolbar, căn giữa reset, icon đã nạp, tooltip và cụm action một hàng; đồng thời đã mở ảnh để kiểm tra trực quan. Bảng rộng cuộn trong container là hành vi chủ ý để không ép các cột thành nhiều dòng.

Toàn bộ phép ghi browser chạy trên replica fixture `127.0.0.1:27022`, database `vietnam-travel-g16-acceptance-9ec176fdc05d5812`, có guard xác nhận run ID, replica PRIMARY và dbPath. Integration dùng replica test riêng; các tiến trình do test tạo đã dừng sau kiểm tra. Font/icon CDN được cache vào thư mục bằng chứng để screenshot có đủ tài nguyên thực tế; không cài dependency và không sửa URL tài nguyên sản phẩm.

## Ảnh để kiểm tra

| Trang | Desktop 1440 | Tablet 768 | Mobile 390 | Mobile 320 |
| --- | --- | --- | --- | --- |
| Khách hàng | [Ảnh](../.superpowers/g6-admin-ui/after/user-list-1440.png) | [Ảnh](../.superpowers/g6-admin-ui/after/user-list-768.png) | [Ảnh](../.superpowers/g6-admin-ui/after/user-list-390.png) | [Ảnh](../.superpowers/g6-admin-ui/after/user-list-320.png) |
| Thùng rác khách hàng | [Ảnh](../.superpowers/g6-admin-ui/after/user-trash-1440.png) | [Ảnh](../.superpowers/g6-admin-ui/after/user-trash-768.png) | [Ảnh](../.superpowers/g6-admin-ui/after/user-trash-390.png) | [Ảnh](../.superpowers/g6-admin-ui/after/user-trash-320.png) |
| Cài đặt chung | [Ảnh](../.superpowers/g6-admin-ui/after/setting-list-1440.png) | [Ảnh](../.superpowers/g6-admin-ui/after/setting-list-768.png) | [Ảnh](../.superpowers/g6-admin-ui/after/setting-list-390.png) | [Ảnh](../.superpowers/g6-admin-ui/after/setting-list-320.png) |
| Tài khoản quản trị | [Ảnh](../.superpowers/g6-admin-ui/after/setting-account-admin-list-1440.png) | [Ảnh](../.superpowers/g6-admin-ui/after/setting-account-admin-list-768.png) | [Ảnh](../.superpowers/g6-admin-ui/after/setting-account-admin-list-390.png) | [Ảnh](../.superpowers/g6-admin-ui/after/setting-account-admin-list-320.png) |
| Nhóm quyền | [Ảnh](../.superpowers/g6-admin-ui/after/setting-role-list-1440.png) | [Ảnh](../.superpowers/g6-admin-ui/after/setting-role-list-768.png) | [Ảnh](../.superpowers/g6-admin-ui/after/setting-role-list-390.png) | [Ảnh](../.superpowers/g6-admin-ui/after/setting-role-list-320.png) |
| Thùng rác tài khoản | [Ảnh](../.superpowers/g6-admin-ui/after/setting-account-admin-trash-1440.png) | [Ảnh](../.superpowers/g6-admin-ui/after/setting-account-admin-trash-768.png) | [Ảnh](../.superpowers/g6-admin-ui/after/setting-account-admin-trash-390.png) | [Ảnh](../.superpowers/g6-admin-ui/after/setting-account-admin-trash-320.png) |
| Thùng rác nhóm quyền | [Ảnh](../.superpowers/g6-admin-ui/after/setting-role-trash-1440.png) | [Ảnh](../.superpowers/g6-admin-ui/after/setting-role-trash-768.png) | [Ảnh](../.superpowers/g6-admin-ui/after/setting-role-trash-390.png) | [Ảnh](../.superpowers/g6-admin-ui/after/setting-role-trash-320.png) |

Ảnh bổ sung: [cụm thao tác desktop](../.superpowers/g6-admin-ui/after/user-list-actions-1440.png), [cụm thao tác 320](../.superpowers/g6-admin-ui/after/user-list-actions-320.png), [cài đặt chỉ có quyền thùng rác](../.superpowers/g6-admin-ui/after/setting-trash-only-768.png). Ảnh thùng rác rỗng và ảnh danh mục/tour tham chiếu nằm cùng thư mục `after`.

## Owner retest và chạy lại

1. Mở khách hàng, tài khoản quản trị, nhóm quyền ở desktop và mobile; kiểm tra thứ tự Tạo mới → Thùng rác, khoảng cách và cuộn bảng bên trong trang.
2. Khách hàng: lọc loại/nguồn/thẻ/hạng/ngày, tìm kiếm rồi Xóa bộ lọc; cuộn đến cột Thao tác để kiểm tra màu/icon/tooltip. Dùng hồ sơ thử nếu thao tác sửa/xóa.
3. Cài đặt chung: tài khoản có đủ quyền thấy ba ô; người chỉ có quyền thùng rác tài khoản/nhóm quyền vẫn đi vào thùng rác hợp lệ, không bị dẫn vào danh sách bị cấm.
4. Ba thùng rác: dùng dữ liệu thử, chọn từng dòng/chọn tất cả bằng click và phím Space, chọn Khôi phục rồi Áp dụng; kiểm tra hủy xác nhận, khôi phục đơn và trạng thái sau reload. Không có hành động xóa vĩnh viễn khách hàng.

Khởi động fixture mới bằng `node scripts/acceptance-g1.cjs --g6`, lấy Run ID được in ra; chạy `node scripts/acceptance-g6-admin-ui.cjs <RunID>`. Dừng bằng `node scripts/acceptance-g1.cjs --stop <RunID>`. Không chạy script này với database demo; script tự kiểm tra danh tính fixture trước mọi thao tác ghi.
