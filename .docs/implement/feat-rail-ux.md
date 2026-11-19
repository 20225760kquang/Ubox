# feat/rail-ux

- **Branch:** `feat/rail-ux`
- **Bước trong bảng tổng:** 32
- **Mốc thời gian:** lên kế hoạch 2026-11-19 · bắt đầu 2026-11-19

## Mục tiêu

Gọn hoá điều hướng theo phản hồi của người dùng sau đợt đánh giá UI/UX (`.impeccable/critique/2026-11-19T14-27-40Z__src-renderer-src.md`, 22/40), học theo Rambox.

## Thiết kế

1. **Chuột phải vào dịch vụ trên thanh bên** (`views/ServiceMenu.tsx`)
   - Mở bảng nhanh như Rambox: tên, tên miền, nút cài đặt (mở trang Dịch vụ).
   - Ba công tắc: **Enabled** (tắt là ngủ đông, thay cho nút mặt trăng trên thanh trên), **Âm thanh**, **Thông báo**.
   - Nút **Xoá dịch vụ**, có hỏi lại trước khi xoá.
   - Đóng bằng Esc hoặc bấm ra ngoài.
2. **Workspace trên thanh bên**, nằm giữa icon Ubox và danh sách dịch vụ:
   - **Tất cả dịch vụ**.
   - **Google Workspace** (dịch vụ Gmail) và **Microsoft 365** (Outlook, Teams). Hai mục này luôn có dù người dùng chưa tạo workspace nào; chúng là bộ lọc theo nền tảng, không lưu trong DB.
   - Các workspace người dùng tạo, hiện bằng chữ cái đầu.
   - Nút **+** tạo workspace ngay tại chỗ: gõ tên rồi Enter.
   - Bỏ ô chọn workspace trên thanh trên.
3. **Thanh trên:**
   - Bỏ nút con mắt (theo dõi bài viết), vì việc này đã làm được qua Cron và chat.
   - Bỏ nút mặt trăng (ngủ đông), vì đã có công tắc Enabled trong bảng chuột phải.
   - Icon Cài đặt đổi thành bánh răng thật (Lucide, ISC). Icon cũ giống mặt trời nên dễ nhầm là nút đổi giao diện.
4. **Bỏ chú thích ở các trang cấu hình:** gỡ toàn bộ dòng gợi ý dưới ô nhập, đoạn giới thiệu đầu trang và đoạn giải thích trong Cài đặt, Model, Kênh, Bộ nhớ, Cron, Dịch vụ, Tài khoản. `Field` và `Page` không còn prop `hint`/`intro`.

## Kiểm thử

- **Unit test:** 113 test đạt, gồm test i18n cho các chuỗi mới.
- **Bộ dò thiết kế** trên các file đã đổi: không có phát hiện.
- **Smoke test** trên Electron thật, profile tạm, đạt cả 8 bước:
  - Thanh trên không còn con mắt, mặt trăng và ô chọn workspace.
  - Thanh bên có Tất cả, Google Workspace, Microsoft 365 và nút +.
  - Google lọc ra đúng dịch vụ Gmail, Microsoft trống, Tất cả hiện đủ 5 dịch vụ.
  - Nút + tạo và chọn ngay workspace "Study".
  - Chuột phải mở đúng bảng dịch vụ.
  - Tắt Âm thanh được lưu; tắt Enabled thì dịch vụ ngủ đông.
  - Xoá (đồng ý hộp xác nhận) thì dịch vụ biến mất.
  - Cài đặt không còn đoạn chú thích nào.

## Điều kiện hoàn thành

Quản lý nhanh dịch vụ bằng chuột phải; chọn và tạo workspace trên thanh bên; thanh trên không còn nút trùng chức năng; trang cấu hình không còn chữ thừa.
