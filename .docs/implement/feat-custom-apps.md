# feat/custom-apps

- **Branch:** `feat/custom-apps`
- **Bước trong bảng tổng:** 38
- **Mốc thời gian:** lên kế hoạch 2026-11-19 · bắt đầu 2026-11-19

## Mục tiêu

Theo phản hồi của người dùng:
- Web app ngoài 12 nền tảng có sẵn có riêng một mục **Khác (Others)**, ngang hàng Social / Email / Messaging.
- Thay hàng nhập tên và URL bằng nút **Add custom app** ở dưới cùng. Nút này mở popup nhập tên, logo (tệp ảnh) và URL.
- App tự thêm được lưu lại trong mục Khác kèm logo, để thêm tài khoản thứ 2, 3… chỉ cần một lần bấm.

## Thiết kế

**DB**
- Bảng `custom_apps (id, name, url, icon, position)`.
- Khi bảng mới được tạo lần đầu, các dịch vụ `custom` sẵn có được chuyển thành mục trong Khác: mỗi địa chỉ một mục, lấy icon của dịch vụ và bỏ hậu tố số khỏi tên ("Notion 2" thành "Notion").

**IPC**
- `customApps:list|add|remove`. `add` kiểm tra:
  - tên 1–40 ký tự;
  - URL `https://`;
  - icon dùng chung kiểm tra với icon dịch vụ: PNG/JPEG/WebP/GIF dạng data URL, dưới 200 KB, không nhận SVG vì SVG có thể chứa script.
- `services:add` nhận thêm `icon`, nên dịch vụ tạo từ app tuỳ chỉnh có logo ngay.

**Giao diện** (`views/AddService.tsx`)
- Mục Khác liệt kê các app đã lưu. Bấm vào một app thì thêm dịch vụ với tên "Tên", "Tên 2", … (đếm theo URL) và cùng logo.
- Rê chuột hoặc focus vào một app hiện nút × để bỏ app khỏi danh sách. Dịch vụ đã thêm từ app đó vẫn giữ nguyên.
- Nút "Add custom app" ngang toàn chiều rộng ở cuối, mở popup thứ hai chồng lên:
  - ô tên được focus sẵn;
  - ô URL;
  - logo: chọn ảnh, xem trước; không chọn thì dùng chữ cái đầu của tên.
- Bấm Thêm thì lưu app vào Khác, thêm dịch vụ, đóng popup và mở dịch vụ.
- Nhãn danh mục `custom` đổi từ "Tuỳ chỉnh" thành "Khác" (EN "Others").

## Kiểm thử

- Unit test: 92 test đạt. Thêm:
  - test lưu và xoá app tuỳ chỉnh (xoá không đụng tới dịch vụ);
  - test chuyển dịch vụ `custom` cũ sang mục Khác (một mục mỗi địa chỉ, giữ icon).
- Bộ dò thiết kế: không có phát hiện.
- Smoke test trên Electron thật, profile tạm, đạt 6/6:
  - Popup thêm dịch vụ có mục OTHERS và nút Add custom app, không còn hàng nhập URL.
  - Popup thứ hai mở với ô tên được focus.
  - Chọn logo bằng ô chọn tệp thật thì logo được xem trước.
  - Bấm Thêm: dịch vụ được tạo với logo, các popup đóng, dịch vụ được mở.
  - Bấm app trong OTHERS: thêm "Example App 2" với cùng logo.
  - Bỏ app khỏi OTHERS: hai dịch vụ vẫn còn.

## Điều kiện hoàn thành

Thêm web app bất kỳ có tên và logo riêng, và thêm tài khoản tiếp theo của nó chỉ bằng một lần bấm.
