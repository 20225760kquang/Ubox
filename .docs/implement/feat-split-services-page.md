# feat/split-services-page

- **Branch:** `feat/split-services-page`
- **Bước trong bảng tổng:** 40
- **Mốc thời gian:** lên kế hoạch 2026-11-19 · bắt đầu 2026-11-19

## Mục tiêu

Theo phản hồi của người dùng:
- Tách trang "Dịch vụ & Workspace" thành hai trang riêng, mỗi trang một icon trên thanh trên.
- Mục "Dịch vụ của bạn" không bày sẵn mọi trường cấu hình; bấm vào một dịch vụ thì mới mở popup chi tiết.

## Thiết kế

**Thanh trên**
- Nút "Services" dùng icon `blocks` của Lucide, gợi ý các khối ứng dụng.
- Nút "Workspace" dùng icon `layers`.
- Bỏ icon `grid` cũ.

**Trang Dịch vụ** (`views/Services.tsx`)
- Mục "Thêm dịch vụ" giữ nguyên (`AddServicePanel`).
- "Dịch vụ của bạn" là danh sách gọn, mỗi dòng gồm logo, tên, tên miền, workspace (nếu có) và nhãn "Đang tắt" khi dịch vụ bị tắt.
- Bấm vào một dòng mở `ServiceDetail`.

**Popup chi tiết** (`views/ServiceDetail.tsx`)
- Các trường: tên, URL, workspace; công tắc Bật, Thông báo, Âm thanh, Tự ngủ đông, Kiểm tra chính tả; icon (đổi hoặc bỏ); proxy; user agent.
- Nút "Xoá dịch vụ" và "Lưu". Lưu chỉ gửi những trường đã đổi, để không ghi đè tuỳ chọn mà app tự cập nhật trong lúc popup đang mở, ví dụ ảnh tài khoản.
- Nút bánh răng trong menu chuột phải của dịch vụ cũng mở popup này, thay vì chuyển trang.

**Trang Workspace** (`views/Workspaces.tsx`)
- Dùng chung `WorkspaceList` (ô tạo + danh sách kèm số dịch vụ) và `EditWorkspace` với popup Workspace trên thanh bên.
- Tạo xong hoặc bấm vào một workspace thì mở popup sửa.

**Đã bỏ**
- Nút ↑/↓ sắp xếp trên trang. Việc sắp xếp làm bằng kéo thả trên thanh bên, như trước.

## Kiểm thử

- Unit test: 95 test đạt. Bộ dò thiết kế: không có phát hiện.
- Smoke test trên Electron thật, profile tạm, đạt 7/7:
  - Thanh trên có hai nút Services và Workspace.
  - Trang Dịch vụ không còn ô proxy hay ô chọn workspace bày sẵn.
  - Bấm Instagram mở popup có 5 công tắc. Đổi tên và tắt âm thanh rồi Lưu: chỉ hai thay đổi đó được lưu, popup đóng.
  - Bánh răng trong menu chuột phải mở popup của Facebook.
  - Trang Workspace: tạo "Học tập" mở popup sửa; bật Threads rồi lưu, danh sách ghi "1 services".
- Đã xem ảnh chụp trang và popup.

## Điều kiện hoàn thành

Dịch vụ và workspace có trang riêng; chi tiết một dịch vụ chỉ hiện khi người dùng chọn dịch vụ đó.
