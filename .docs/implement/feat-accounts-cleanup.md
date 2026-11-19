# feat/accounts-cleanup

- **Branch:** `feat/accounts-cleanup`
- **Bước trong bảng tổng:** 34
- **Mốc thời gian:** lên kế hoạch 2026-11-19 · bắt đầu 2026-11-19

## Mục tiêu

Theo phản hồi của người dùng:
- Workspace Google dùng logo Google.
- Bỏ màn Accounts (đăng nhập tài khoản Telegram qua MTProto) vì không cần lưu thông tin đăng nhập trong app.

## Thiết kế

- Logo Google nằm ở `assets/google.svg`, do người dùng cung cấp từ icons8. Tệp đã được kiểm tra: chỉ có path, không có script.
- Bỏ:
  - nút Accounts trên thanh trên và màn `views/Accounts.tsx`;
  - thẻ "Telegram account" (api_id, api_hash, proxy) trong Cài đặt;
  - các IPC `telegram:login|code|password|logout` và API tương ứng ở preload.
- Màn Hộp thư trống ghi "Chưa có tin hay thông báo nào" thay cho lời nhắc kết nối Telegram.
- `connectors/telegram.ts` vẫn còn và chỉ chạy nếu máy đã có phiên đăng nhập cũ. Việc xoá hẳn chờ người dùng quyết định.

## Kiểm thử

- Unit test: 113 test đạt.
- Smoke test trên Electron thật, profile tạm:
  - thanh trên không còn Accounts;
  - workspace Google hiện logo Google (ảnh nạp được, rộng 48px);
  - Cài đặt không còn thẻ Telegram account;
  - Hộp thư trống hiện câu mới.

## Điều kiện hoàn thành

Không còn màn hay thẻ nào để nhập thông tin đăng nhập; workspace Google có logo đúng.
