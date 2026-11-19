# feat/account-avatar

- **Branch:** `feat/account-avatar`
- **Bước trong bảng tổng:** 39
- **Mốc thời gian:** lên kế hoạch 2026-11-19 · bắt đầu 2026-11-19

## Mục tiêu

Khi một nền tảng có từ 2 tài khoản trở lên (Facebook, Facebook 2…), logo trên thanh bên có thêm một ảnh nhỏ là avatar của tài khoản để dễ phân biệt. Người dùng đã đồng ý hướng làm: tự lấy avatar từ trang đã đăng nhập, và cho phép tự chọn ảnh.

## Thiết kế

**Tự lấy avatar** (`connectors/avatar.ts`, `connectors/social.ts`)
- `AVATAR_SELECTORS`: với mỗi nền tảng, danh sách bộ chọn tới ảnh đại diện trên thanh trên, lấy phần tử khớp cuối cùng. Hiện có Facebook, Messenger, Instagram, Threads, LinkedIn, Gmail, Outlook, Teams, Discord, Slack, Zalo. Telegram và web app tự thêm không có.
- Sau mỗi `did-finish-load` của webview, đọc lại sau 5 giây, 20 giây và 60 giây, vì trang SPA vẽ thanh trên muộn.
- Ảnh được tải bằng `session.fetch` của chính dịch vụ (cùng cookie) rồi đổi thành data URL. Chỉ nhận PNG/JPEG/WebP/GIF dưới 200 KB. Như vậy CSP của giao diện không phải mở `img-src https:`.
- Lưu vào `options.avatarAuto` và gửi `services:changed` để thanh bên tải lại. Địa chỉ ảnh giống lần trước thì bỏ qua.
- Khi trang đổi giao diện và không còn bộ chọn nào khớp, chỉ là không có avatar, không có lỗi.

**Tự chọn ảnh**
- Menu chuột phải có dòng "Ảnh tài khoản": nút Đổi (chọn tệp) và nút Bỏ ảnh.
- Ảnh tự chọn lưu ở `options.avatar` và được ưu tiên hơn ảnh tự lấy.
- `checkOptions` kiểm tra `avatar` và `avatarAuto` giống như icon.

**Hiển thị**
- Avatar tròn 16px ở góc dưới bên phải logo, có viền trắng.
- Chỉ hiện khi cùng nền tảng có từ 2 dịch vụ trở lên (web app tự thêm: cùng URL).
- Số chưa đọc vẫn ở góc trên.

## Kiểm thử

- Unit test: 95 test đạt. Thêm `tests/avatar.test.ts`:
  - tải ảnh thành data URL; từ chối SVG, ảnh quá cỡ, lỗi 404 và data URL không phải ảnh;
  - đoạn script nhúng vào trang chỉ chứa bộ chọn trong bảng và chạy được;
  - `checkOptions` từ chối avatar SVG hoặc URL ngoài.
- Bộ dò thiết kế: không có phát hiện.
- Smoke test trên Electron thật, profile tạm, đạt 6/6. Dịch vụ LinkedIn được trỏ tới example.com và chèn vào trang một ảnh có class `global-nav__me-photo`.
  - Ảnh được đọc và lưu.
  - Khi có một tài khoản thì không có huy hiệu; thêm LinkedIn 2 thì huy hiệu hiện.
  - Menu có dòng Account picture; ảnh chọn tay hiện trên tài khoản thứ 2.
  - Ảnh SVG bị từ chối.
- **Chưa kiểm:** các bộ chọn với tài khoản thật của từng nền tảng.

## Điều kiện hoàn thành

Nhiều tài khoản của một nền tảng phân biệt được trên thanh bên bằng avatar, tự lấy hoặc tự chọn.
