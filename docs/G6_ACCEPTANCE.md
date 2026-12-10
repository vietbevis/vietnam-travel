# Nghiệm thu G6

Chỉ nghiệm thu chức năng G6 mới và lỗi vừa sửa. Các kết quả tự động/giới hạn xem [G6_REPORT.md](G6_REPORT.md). Không dùng seed/reset demo để nghiệm thu.

## Mở fixture riêng

Từ `D:\vietnam-travel`, chạy:

```powershell
node scripts/acceptance-g1.cjs --g6
```

Đợi `READY`, ghi Run ID và giữ cửa sổ mở. Nếu cổng bận thì dừng, không tắt dịch vụ khác. Launcher tạo website `http://127.0.0.1:3302`, mailbox `http://localhost:3303/mailbox`, Mongo replica set và jCardSim riêng; không đọc `.env`, không sửa demo. Admin fixture: `admin@g1.example.com`, mật khẩu kiểm thử `G16Fixture-2026!`. Chỉ dùng mật khẩu này cho fixture. Dừng bằng Ctrl+C hoặc `node scripts/acceptance-g1.cjs --stop RUN_ID`.

Fixture có sẵn danh mục đã gán domestic/foreign, 15 tour biển hai điểm đi, một tour quá ngày, dữ liệu G4/G5 và đơn My Orders. Có thể chạy automation mới trên fixture mới:

```powershell
node scripts/acceptance-g6-browser.cjs RUN_ID
```

Script browser mặc định dùng Chromium/Playwright cache hiện có trên máy phát triển; có thể chỉ định `G17_PLAYWRIGHT` là module Playwright và `G6_CHROMIUM` là executable tuyệt đối đã cài. Không cần cài thêm dependency dự án. Browser tạo/sửa dữ liệu acceptance, không dùng DB demo; luôn dùng fixture mới khi chạy lại toàn bộ.

Để tự nghiệm thu Đơn hàng của tôi bằng thẻ, phát hành thẻ cho **G4 Khách chờ phát hành** (`g4-member@g1.example.com`, ngày sinh15/04/1994) theo [hướng dẫn phát hành](huong-dan-test-the/03-phat-hanh-the-khach-hang.md), dùng slot jCardSim trống của fixture. Đăng nhập Client bằng thẻ đó rồi đặt một số đơn thử và xem `/order/mine`. Các đơn `G6-OWN-*` dành cho automation dùng session injection; bản ghi thẻ G6 trong seed chưa được ghi lên chip, không dùng nó để xác nhận luồng đăng nhập thẻ. Không dùng thẻ hoặc thông tin từ database demo vào fixture.

Để tự nghiệm thu Đơn hàng của tôi bằng thẻ, phát hành thẻ cho **G4 Khách chờ phát hành** (`g4-member@g1.example.com`, ngày sinh15/04/1994) theo [hướng dẫn phát hành](huong-dan-test-the/03-phat-hanh-the-khach-hang.md), dùng slot jCardSim trống của fixture. Đăng nhập Client bằng thẻ đó rồi đặt một số đơn thử và xem `/order/mine`. Các đơn `G6-OWN-*` dành cho automation dùng session injection; bản ghi thẻ G6 trong seed chưa được ghi lên chip, không dùng nó để xác nhận luồng đăng nhập thẻ. Không dùng thẻ hoặc thông tin từ database demo vào fixture.

## Bảy nhóm cần xác nhận

| Mã | Thao tác | Mong đợi |
|---|---|---|
| G6-01 · Home | Admin sửa tên danh mục “Hành trình Việt Nam G6”, giữ vị trí Home “Trong nước”; mở Home và liên kết Xem tất cả. Đổi marker hoặc tạm dừng danh mục. Thử gán domestic cho một danh mục khác khi marker cũ vẫn còn. Với dữ liệu cũ chưa có marker, kiểm hai root public Tour Trong Nước/Tour Nước Ngoài và tour ở các nhánh con; rê chuột chậm Bắc → Trung → Nam. | Cấu hình marker được ưu tiên và không phụ thuộc tên/ID seed. Dữ liệu cũ có root chuẩn duy nhất vẫn hiện tour; Xem tất cả/Tìm tour nước ngoài phải mở đúng URL như hai link trên header. Marker trùng bị từ chối; danh mục không public, thiếu hoặc mâu thuẫn không được đoán. Menu desktop mở khung con bên cạnh và không làm các hàng dưới nhảy vị trí; mobile giữ touch. Không tự gán marker hoặc sửa dữ liệu demo. |
| G6-02 · Lọc/tìm | Category và Search nhập `G6 Hành trình biển`, chọn Hải Phòng G6, giá dưới 1tr; Apply, sort giá tăng, trang2. Thử ngày/điểm đi/số khách, xóa lọc; lặp bằng keyboard và mobile. | Cùng giao diện, đủ kết quả/page, toàn bộ điều kiện giữ khi sort/page. Category giữ route slug. Tên có/không dấu tìm được. Lỗi query không gây lỗi server; mobile cuộn đến Apply/reset. |
| G6-03 · Detail/cart | Tour quá ngày không thêm được; thêm cùng tour với hai điểm đi. Sửa/xóa/bỏ chọn một mục. Ở Admin thay giá/chỗ/status, tải lại giỏ. Ngắt mạng khi tải/gửi rồi bật lại và retry. | Hai mục độc lập; giữ số khách và cảnh báo cụ thể. Tour không hợp lệ không checkout. Giá mới nhất hiển thị; giá đổi giữa xem và gửi cần kiểm lại. Lỗi mạng/JSON/HTTP không làm mất giỏ, retry không tạo đơn/giữ chỗ trùng. Sau thành công chỉ xóa mục đã đặt. |
| G6-04 · Đơn của tôi | Đăng nhập bằng thẻ khách qua luồng đã có; mở icon Đơn hàng của tôi. Tìm mã/tên tour, lọc/page/size; mở chi tiết paid/unpaid/cancel/refund/tickets. Thử URL đơn của khách khác và khóa thẻ rồi tải lại. | Chỉ đơn thuộc tài khoản hiện tại; chặn đoán ID hoặc đổi customerId query. Snapshot tour, số khách, giá/giảm/tổng/phương thức/trạng thái/hoàn/vé đúng. Khóa thẻ mất quyền vào trang. Browser automation có injected session fixture riêng; nghiệm thu thủ công dùng thẻ/jCardSim của chính khách. |
| G6-05 · Khách hàng | Guest đặt tour thành công rồi xem Admin/Khách hàng; đặt lại cùng browser, thử guest browser khác cùng số điện thoại. Tạo/sửa guest không email; tìm/lọc loại/nguồn/ngày/hạng/thẻ/page, xóa/trash/restore. Mở profile/orders/cards/wallet/tickets. | Một scope dùng một hồ sơ, browser khác không bị gộp vì email/phone. Guest không password/member quyền. Sửa guest trống email được. Khách còn thẻ hiện hành, số dư hoặc giao dịch ví chưa xử lý không thể xóa. Xóa mềm guest vẫn giữ đơn/lịch sử; cần khôi phục hồ sơ trước khi chuyển thành viên. Tổng thống kê và chi tiêu tính hạng tách rõ; thiếu snapshot tiền có cảnh báo. Dashboard phân loại đúng. |
| G6-05A · Chuyển member | Từ guest order-success mở Xác minh hồ sơ, dùng đúng browser đặt đơn, nhập email `g6-owner@g1.example.com`, lấy OTP mailbox, xác nhận. Gửi mã proof cho Admin → hồ sơ guest → Chuyển thành viên; dùng proof lại và thử proof sau khi sửa hồ sơ. Với hồ sơ Admin chưa có đơn/thẻ, gửi lời mời rồi xác nhận mã mời+OTP ở Client. | Proof hết hạn sau5phút, một lần, đúng hồ sơ/revision. Khác browser không claim lịch sử. Email đã thuộc member khác bị từ chối, không gộp. Invitation không thay thế signed scope khi đã có lịch sử. Sau conversion mới link lịch sử và có nút Phát hành thẻ chọn đúng khách. Vé đã paid đủ chứng cứ/ngày vào pending; không cộng lại hạng, không đổi tiền/chỗ. |
| G6-05B · Bảo vệ member | Guest có email trùng member; thử lost-card OTP/đổi email của member theo luồng đã có. Member có DOB/thẻ chỉ sửa address trong form Admin. | Guest không chặn xác minh của member. Địa chỉ lưu được khi DOB không đổi; không tự đổi dữ liệu chip/email qua CRUD. |
| G6-06 · Trash Admin/Role | Tạo account/role rỗng fixture, xóa theo G5; mở trash, tìm/page/size, restore từng/bulk. Thử người thiếu trash/restore và nhóm có quyền cao hơn. Thử kích hoạt account restore khi role bị xóa. | Restore account mặc định inactive, session cũ hết hiệu lực; role phải hợp lệ khi active. Batch sai một mục không ghi một phần; quyền xem/restore tách riêng. Giữ guard manager cuối/tự sửa/staff card; không nút xóa vĩnh viễn. |
| G6-07 · Super Admin | Đọc [hướng dẫn tạo tài khoản riêng](G6_SUPER_ADMIN.md). Chủ dự án tự đặt password trên UI; chạy dry-run, đối chiếu đúng DB/account/group trước khi tự apply. Thử URI sai/DB sai/marker thiếu và refresh quyền khi registry thêm quyền. | Script dừng trước ghi nếu sai mục tiêu. Nhóm riêng đầy đủ quyền G6; không đổi Smartcard Full, password hoặc bypass chống leo thang web. Lượt agent chưa tạo/gán Super Admin trên demo. |

Gửi kết quả `G6-01 PASS/FAIL … G6-07 PASS/FAIL` (kèm G6-05A/B), route, viewport và bước tái hiện nếu FAIL. Chỉ sau xác nhận của chủ dự án mới chốt nghiệm thu; không tự chuyển G6.5 hoặc commit/push.
