# feat/app-lock

- **Branch:** `feat/app-lock`
- **Bước trong bảng tổng:** 10
- **Mốc thời gian:** lên kế hoạch 2026-11-08 · bắt đầu 2026-11-08

## Mục tiêu

Khoá giao diện và webview đến khi nhập đúng mật khẩu.

## Thiết kế

- `AppLock` lưu hash scrypt có salt ngoài `AppSettings`; có mật khẩu thì khởi động ở trạng thái khoá.
- Khi khoá, toàn bộ giao diện bị `display:none`, webview vẫn chạy nhưng không nhận bàn phím; lệnh menu bị bỏ qua.
- Khoá bằng Ctrl+Shift+L hoặc tự khoá theo thời gian rảnh của hệ thống.
- Quên mật khẩu: app không có server nên dùng mã khôi phục 80 bit, chỉ lưu hash, hiện một lần khi đặt mật khẩu và đổi sau mỗi lần đặt hoặc khôi phục.

## Kiểm thử

Unit test `tests/lock.test.ts`; smoke test khoá, sai mật khẩu, mở khoá.

## Điều kiện hoàn thành

App khoá giao diện và webview đến khi nhập đúng mật khẩu.
