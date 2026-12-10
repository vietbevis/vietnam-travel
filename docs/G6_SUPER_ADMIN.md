# G6 · Nhóm Super Admin local

Script `scripts/g6-super-admin.cjs` dành cho operator tại máy demo. Mặc định chỉ đọc và in kế hoạch; không tải `.env`, không đọc `DATABASE` môi trường, không tạo tài khoản, không đặt hoặc đổi mật khẩu. Tập quyền được lấy từ toàn bộ `config/permission.js` mỗi lần chạy, gồm các quyền G6.

Script chỉ chấp nhận đúng URI `mongodb://127.0.0.1:27019/vietnam-travel-smartcard-demo?directConnection=true`. Sau kết nối, script kiểm tên database, host/port/options của client, replica set `rsdemo` PRIMARY và marker `demoSeed: VT_SMARTCARD_DEMO_2026_V1` trên cả sáu collection `categories`, `cities`, `tours`, `customers`, `orders`, `contacts`. Thiếu một kiểm tra thì dừng trước khi ghi.

## Tạo nhóm riêng

Chạy dry-run từ thư mục dự án:

```powershell
node scripts/g6-super-admin.cjs --uri "mongodb://127.0.0.1:27019/vietnam-travel-smartcard-demo?directConnection=true"
```

Kết quả mong đợi có `mode: "dry-run"`, `roleName: "Super Admin"`, tập quyền và `accountId: null`. Chưa có quyền hoặc dữ liệu nào được thay đổi. Nhóm đích có ID cố định `6a6000000000000000000001` và marker `G6_LOCAL_SUPER_ADMIN_V1`; nếu gặp một nhóm cùng tên/ID nhưng thiếu marker hoặc một nhóm có marker dưới tên khác thì dừng. Không tiếp quản nhóm đã có, không sửa `Smartcard Full`.

Chỉ sau khi tự đối chiếu đúng máy demo và kế hoạch, operator có thể tạo nhóm bằng:

```powershell
node scripts/g6-super-admin.cjs --uri "mongodb://127.0.0.1:27019/vietnam-travel-smartcard-demo?directConnection=true" --apply --confirm-demo-db vietnam-travel-smartcard-demo
```

## Tạo tài khoản riêng qua UI rồi gán nhóm

1. Đăng nhập bằng người quản lý hiện có. Vào **Cài đặt → Nhóm quyền → Tạo mới**, tạo một nhóm riêng, ví dụ `Chờ gán Super Admin`, không chọn quyền nào.
2. Vào **Tài khoản quản trị → Tạo mới**. Người dùng tự nhập họ tên, email đăng nhập riêng và mật khẩu mạnh tại form hiện có; chọn nhóm rỗng vừa tạo và trạng thái **Hoạt động**. Không dùng lại tài khoản trong nhóm `Smartcard Full`, không phát hành thẻ nhân viên cho tài khoản mới ở bước này.
3. Lấy ID 24 ký tự từ URL trang sửa tài khoản. Đối chiếu lại email và ID. Dùng chúng thay hai placeholder dưới đây rồi chạy dry-run:

```powershell
node scripts/g6-super-admin.cjs --uri "mongodb://127.0.0.1:27019/vietnam-travel-smartcard-demo?directConnection=true" --account-id "ID_24_KY_TU" --account-email "EMAIL_TAI_KHOAN_MOI"
```

4. Kiểm `mode: "dry-run"` và `accountId` đúng. Để gán nhóm, chạy lại chính lệnh đó với `--apply --confirm-demo-db vietnam-travel-smartcard-demo`.
5. Đăng nhập lại bằng tài khoản mới. Kiểm nhóm `Super Admin`, quyền G6 trên form nhóm quyền và đường dẫn thùng rác tài khoản/nhóm quyền. Tài khoản cũ và `Smartcard Full` phải giữ nguyên quyền và thông tin.

Script chỉ gán tài khoản có đúng ID + email canonical, đang active/chưa xóa, đã có bcrypt hash hợp lệ, có họ tên, `cardRequired: false`, chưa từng có thẻ nhân viên và đang ở một nhóm rỗng còn hiệu lực. Script giữ nguyên mật khẩu, trạng thái và cờ thẻ, tăng `sessionVersion` để phiên cũ mất hiệu lực. Gán lại chính tài khoản thuộc nhóm Super Admin có marker cũng được nếu chưa có lịch sử thẻ. Khi yêu cầu gán tài khoản, nhóm đích có thành viên khác ID đã chỉ định thì dừng. Không có tùy chọn ép bỏ kiểm tra.

Nhóm không thay thế kiểm soát thẻ nhân viên. Nếu cần phát hành thẻ, thực hiện qua luồng quản lý thẻ hiện có sau khi hoàn thành gán nhóm; sau khi tài khoản có lịch sử thẻ, script sẽ từ chối yêu cầu gán lại tài khoản đó.

## Cập nhật toàn bộ quyền khi registry có quyền mới

Nhóm `Super Admin` đã được script tạo có thể được cập nhật ngay cả khi đang có nhiều thành viên hoặc thành viên đã sử dụng thẻ nhân viên. Chạy **chỉ cập nhật nhóm**, bỏ cả `--account-id` và `--account-email`: dùng lại lệnh dry-run ở phần **Tạo nhóm riêng**. Kết quả phải có `createRole: false`, `accountId: null` và toàn bộ quyền mới từ `config/permission.js`. Sau khi đối chiếu, dùng lệnh `--apply --confirm-demo-db vietnam-travel-smartcard-demo` của phần đó.

Luồng này chỉ ghi quyền và metadata của đúng Role có ID cố định, tên `Super Admin`, marker hợp lệ và chưa xóa. Không gán thành viên, không ghi Account/Card, không đổi mật khẩu, trạng thái, `cardRequired` hoặc `sessionVersion`; ràng buộc thẻ hiện có tiếp tục được kiểm ở luồng đăng nhập. Nhóm `Smartcard Full` và các tài khoản của nhóm đó giữ nguyên. Một nhóm có sẵn cùng tên nhưng sai ID/thiếu marker, nhóm mang marker nhưng đã đổi tên, hoặc thành viên mồ côi đang tham chiếu ID của nhóm chưa được tạo đều bị từ chối. Không dùng tùy chọn gán tài khoản để cập nhật quyền cho nhóm đã có thành viên sử dụng thẻ.

## Thùng rác tài khoản và nhóm quyền

- `account-admin-trash` / `role-trash` cho xem thùng rác và tìm kiếm/phân trang. Quyền khôi phục riêng là `account-admin-restore` / `role-restore`; yêu cầu đồng thời quyền xem thùng rác tương ứng.
- Khôi phục từng mục hoặc nhiều mục tối đa 100 ID riêng biệt. Bất kỳ mục sai trạng thái hoặc vượt phạm vi quyền thì toàn bộ batch không được khôi phục. Không có xóa vĩnh viễn.
- Account luôn khôi phục **Tạm dừng**, giữ mật khẩu, nhóm quyền, ràng buộc thẻ và tăng `sessionVersion`. Chỉ kích hoạt bằng luồng sửa/trạng thái hiện có sau khi kiểm nhóm hợp lệ; nhóm đã xóa/không tồn tại sẽ bị từ chối kích hoạt.
- Role giữ nguyên quyền khi khôi phục. Nếu dữ liệu cũ còn tài khoản active đang dùng Role đã xóa, phải tạm dừng hoặc chuyển nhóm tài khoản đó trước; không ngầm cấp lại quyền qua khôi phục Role.
- Các guard G5 về actor hiện hành, chống leo thang, tự sửa quyền, manager cuối, staff card và session vẫn giữ nguyên. Người chỉ có quyền thấp hơn nhóm đích không được khôi phục nhóm/tài khoản đó.

Lượt triển khai G6 chỉ kiểm thử bằng unit/mocked transport và database kiểm thử riêng do bộ tích hợp quản lý. Không chạy script vào DB demo, kể cả dry-run; chưa tạo nhóm hoặc gán tài khoản thật. Operator cần tự chạy các bước trên sau khi nhận bàn giao. Đây chưa phải bằng chứng nghiệm thu tài khoản Super Admin trên dữ liệu demo.
