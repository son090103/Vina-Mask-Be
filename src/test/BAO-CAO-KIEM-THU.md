# Báo cáo kiểm thử VinaMask – 25/12/2026

## Tóm tắt

- **Phạm vi:**
  - API: đăng nhập, hồ sơ, thành viên, công việc, tệp đính kèm, trạng thái, nộp bài, duyệt, gia hạn, xóa, đánh giá, xuất Excel/CSV.
  - Realtime (socket.io), thông báo, job báo quá hạn, xử lý lỗi, thao tác đồng thời.
  - File schema `database/vinamask-postgres.sql`.
  - Giao diện: type-check, lint, build.
- **Cách chạy lại:** `cd api && npm run test:full` (file [full-check.js](full-check.js)).
  - Script tự tạo DB tạm, bật API ở cổng 3999 (đổi bằng `TEST_PORT`), chạy hết rồi xóa DB tạm. Không đụng tới DB thật hay API đang chạy.
  - Kết quả chi tiết nằm ở `full-check.result.json` cạnh script. Có kiểm tra hỏng thì thoát với mã 1.
- **Lần 1 (trước khi sửa):** 157 / 168 đạt, tìm ra 11 vấn đề.
- **Lần cuối (sau khi sửa):** **202 / 202 đạt**. Log API không có lỗi 500. Giao diện qua type-check, lint, build.

| # | Mức | Vấn đề | Trạng thái |
|---|---|---|---|
| 1 | 🔴 Nghiêm trọng | Điều hành đổi được mật khẩu, email, khóa được tài khoản Quản trị | ✅ Đã sửa |
| 2 | 🟠 Cao | Không giới hạn số lần đăng nhập sai | ✅ Đã sửa |
| 3 | 🟠 Cao | Quyền "Nhập liệu" mô tả sai với thực tế | ✅ Đã sửa |
| 4 | 🟡 Trung bình | Refresh token không xoay vòng | ✅ Đã sửa |
| 5 | 🟡 Trung bình | Xóa được việc đã duyệt | ✅ Đã sửa |
| 6 | 🟡 Trung bình | Chưa có tự sửa hồ sơ / đổi mật khẩu | ✅ Đã làm |
| 7 | 🔵 Thấp | Tab "Đánh giá" hiện cho người không có quyền | ✅ Đã sửa |
| 8 | 🔵 Thấp | Tìm kiếm không dấu không ra kết quả | ✅ Đã sửa |
| 9 | 🔵 Thấp | Duyệt và trả lại cùng lúc: người thua nhận 400 thay vì 409 | ✅ Đã sửa |
| 10 | 🔵 Thấp | Socket vẫn mở sau khi access token hết hạn | ✅ Đã sửa |
| 11 | 🔵 Thấp | Sắp xếp tên: "Đ" đứng trước "D" | ✅ Đã sửa |
| 12 | 🔵 Thấp | Đánh dấu đã đọc thông báo của người khác trả 200 | ✅ Đã sửa |
| 13 | ⚪ Ghi chú | Prettier, quyền xem email, tệp xóa mềm | Giữ nguyên |

Mục 11 và 12 tìm ra ở lần chạy lại.

---

## 1. Điều hành sửa được tài khoản Quản trị

- **Lỗi:** Điều hành gửi `PUT /api/members/<id Quản trị>` đổi được mật khẩu, email hoặc khóa Quản trị. Từ đó có thể đăng nhập vào tài khoản Quản trị.
- **Sửa:**
  - [member.service.js](../service/member.service.js): người bị sửa là Quản trị mà người sửa không phải Quản trị thì trả 403 "Chỉ Quản trị mới được sửa tài khoản Quản trị".
  - Trang Thành viên ẩn nút Sửa / Khóa và khóa nút phân quyền trên dòng của Quản trị.
- **Test:** Điều hành đổi mật khẩu / email / khóa Quản trị đều bị 403. Điều hành vẫn sửa được thành viên thường và không cấp được quyền Quản trị.

## 2. Giới hạn đăng nhập sai

- **Sửa:** [login-limiter.js](../util/login-limiter.js), đếm trong bộ nhớ.
  - Theo IP + email: sai 5 lần trong 15 phút thì trả 429 kèm header `Retry-After`. Trong lúc bị chặn, nhập đúng mật khẩu cũng bị chặn.
  - Theo IP: tối đa 100 lần sai, để chặn một máy dò nhiều email. Mức này để cao vì cả văn phòng có thể dùng chung một IP.
  - Đăng nhập đúng thì xóa bộ đếm của email đó.
  - Chỉnh bằng biến môi trường `LOGIN_MAX_FAILS`, `LOGIN_MAX_FAILS_PER_IP`, `LOGIN_WINDOW_MINUTES`.
- **Lưu ý:**
  - Bộ đếm mất khi khởi động lại API, và không dùng chung giữa nhiều tiến trình API.
  - Nếu API chạy sau nginx hoặc proxy, cần bật `app.set("trust proxy", ...)`, nếu không mọi người sẽ có chung IP của proxy.

## 3. Quyền "Nhập liệu"

- **Đã chốt:** Nhập liệu được xem và sửa công việc. Không giao, duyệt, gia hạn hay xóa việc.
- **Sửa:**
  - `ACL_ROLE_ACTIONS.WRITER` chỉ còn `[READ]`.
  - Mô tả quyền đổi thành "Xem, sửa công việc".
  - Popup phân quyền liệt kê từng việc được làm, tính theo đúng luật API đang dùng (`access_rules`, `TASK_EXTEND_ROLES`), nên không lệch nhau nữa.

## 4. Refresh token xoay vòng

- **Sửa:**
  - Mỗi lần `POST /api/auth/refresh` cấp refresh token mới và đưa token cũ vào blacklist. Dùng lại token cũ thì trả 401.
  - Hai request refresh cùng lúc bằng một token: chỉ một request thành công.
  - Giao diện dùng `navigator.locks` để nhiều tab không cùng refresh một token. Tab nào thấy token đã được tab khác làm mới thì dùng luôn.
- **Phát hiện khi test lại:** hàm `tokenBlacklist.add` đọc sai kết quả INSERT của Sequelize, nên mọi lần refresh đều bị từ chối. Đã sửa ở [token-blacklist.service.js](../service/token-blacklist.service.js).

## 5. Xóa việc đã duyệt

- **Sửa:** `DELETE /api/tasks/:id` với việc đã duyệt trả 409 "Công việc đã được duyệt, không xóa được nữa". Số liệu trang Đánh giá của kỳ đã chốt không bị đổi.

## 6. Tự sửa hồ sơ / đổi mật khẩu

- **API `PUT /api/profile`:**
  - Đổi họ tên.
  - Đổi mật khẩu: phải nhập đúng mật khẩu hiện tại; mật khẩu mới dài 8–72 ký tự và phải khác mật khẩu cũ.
  - Không đổi được email hay quyền qua đây.
- **Giao diện:** bấm vào tên mình trên thanh trên cùng để mở popup Hồ sơ.
- **Phát hiện khi test lại:** đổi mật khẩu bị lỗi 500 vì model User mặc định không lấy cột mật khẩu. Đã sửa bằng `scope("withPassword")`.

## 7. Tab "Đánh giá" và "Công việc công ty"

- **Sửa:**
  - Tab và route Đánh giá chỉ hiện với người có quyền xem.
  - Người không có quyền nào vào trang chủ thì được chuyển sang "Việc của tôi".

## 8. Tìm kiếm không dấu

- **Sửa:**
  - Thêm hàm SQL `vn_fold()`: đưa chữ về chữ thường và bỏ dấu tiếng Việt (đ → d). Không cần cài extension `unaccent`.
  - Thêm bằng migration `20261225090000-vn-fold-search.js`, và có trong file schema SQL.
  - Áp dụng cho tìm thành viên (tên, email) và tìm công việc (tên việc).
- **Ví dụ:** "dieu", "DIEU HANH", "hanh" đều ra "Điều Hành"; "co tep" ra "Có tệp".
- **Lưu ý:** gõ có dấu cũng khớp với chữ khác dấu ("điêu" ra "Điều"), giống cách Google tìm.

## 9. Duyệt / trả lại cùng lúc

- **Sửa:** khi duyệt, API khóa dòng công việc (`SELECT … FOR UPDATE`) rồi mới kiểm tra trạng thái.
  - Người đến sau nhận 409 "Công việc không còn ở trạng thái chờ duyệt (có thể người khác vừa duyệt / trả lại)".
  - Test chạy 3 lần đồng thời, cả 3 lần đều cho kết quả 200 + 409.

## 10. Socket khi token hết hạn

- **Sửa:**
  - Server hẹn giờ đúng lúc access token hết hạn: gửi sự kiện `session:expired` rồi ngắt kết nối.
  - Giao diện nhận sự kiện này thì làm mới token và nối lại. Khi nối lại, các trang tự tải lại dữ liệu.
  - Đăng xuất chỉ ngắt socket của phiên đó.

## 11. Sắp xếp tên theo tiếng Việt

- **Lỗi:** sắp xếp A→Z cho ra "Đã Khóa, Điều Hành, Dò Mật Khẩu", vì DB dùng collation tiếng Anh.
- **Sửa:**
  - Danh sách và file xuất thành viên sắp tên theo collation tiếng Việt của PostgreSQL (`vi-x-icu`), nên D đứng trước Đ.
  - API tự kiểm tra collation có sẵn không. Máy chủ không có thì sắp như cũ, không báo lỗi.

## 12. Thông báo của người khác

- **Sửa:** `PATCH /api/notifications/:id/read` với thông báo không phải của mình (hoặc không tồn tại) trả 404.
- Trước đây API trả 200 nhưng không sửa gì, nên không lộ dữ liệu.

## 13. Ghi chú, giữ nguyên

- **Prettier:** 25 file trong `ui/src` chưa được format. Chỉ là kiểu chữ, không phải lỗi. Không format hàng loạt để tránh diff lớn; file mới hoặc file vốn đã format thì vẫn giữ format.
- **Email thành viên:** Chỉ xem và Nhập liệu xem được danh sách thành viên kèm email, vì có quyền READ. Cần xác nhận đây là ý muốn.
- **Tệp xóa mềm:** tệp kết quả bị bỏ khi sửa bài nộp chỉ xóa mềm, tệp vẫn nằm trên đĩa để giữ lịch sử. Về lâu dài nên dọn định kỳ.

---

## Kết quả lần chạy cuối theo nhóm

| Nhóm | Đạt / Tổng |
|---|---|
| Xác thực: đăng nhập, khóa, refresh xoay vòng, đăng xuất, giới hạn đăng nhập sai | 24 / 24 |
| Hồ sơ: đổi tên, đổi mật khẩu, kiểm tra dữ liệu | 11 / 11 |
| Thành viên: lọc, tìm không dấu, sắp xếp, tạo/sửa, CSV, khóa, phân quyền Quản trị | 43 / 43 |
| Giao việc và tệp đính kèm | 17 / 17 |
| Danh sách và phạm vi xem | 15 / 15 |
| Trạng thái, nộp bài, duyệt, trả lại, chặn xóa việc đã duyệt | 30 / 30 |
| Gia hạn, quá hạn, xóa, lịch sử thay đổi | 13 / 13 |
| Đồng thời: duyệt cùng lúc ×3, gia hạn cùng lúc | 4 / 4 |
| Xử lý lỗi chung | 4 / 4 |
| Đánh giá và Excel | 12 / 12 |
| Realtime và thông báo: socket, đọc/đọc hết, khóa, gỡ quyền, đăng xuất, token hết hạn | 25 / 25 |
| Job báo quá hạn | 1 / 1 |
| File schema SQL chạy trên DB trống, `vn_fold` đúng | 2 / 2 |
| Log API không có lỗi 500 | 1 / 1 |
| Giao diện: type-check, lint, build | Đạt |
