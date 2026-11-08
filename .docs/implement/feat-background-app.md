# feat/background-app

- **Branch:** `feat/background-app`
- **Bước trong bảng tổng:** 3
- **Mốc thời gian:** lên kế hoạch 2026-11-08 · bắt đầu 2026-11-08

## Mục tiêu

Đóng cửa sổ app vẫn chạy trong khay; tự khởi động; mở lần hai chỉ hiện cửa sổ cũ.

## Thiết kế

- `requestSingleInstanceLock` + sự kiện `second-instance`.
- `Tray` với menu Mở/Thoát; `close` ẩn cửa sổ khi bật `closeToTray`, Thoát đặt cờ `quitting`.
- Tự khởi động: `setLoginItemSettings` (macOS/Windows), file `.desktop` (Linux), tham số `--hidden`.
- Webview tắt `backgroundThrottling` để vẫn phát thông báo khi cửa sổ ẩn.

## Kiểm thử

Smoke test Electron với `XDG_CONFIG_HOME` tạm: mở lần hai thoát ngay, đóng cửa sổ tiến trình còn chạy, file autostart được ghi và xoá.

## Điều kiện hoàn thành

Đóng cửa sổ app vẫn chạy; mở lần hai chỉ hiện cửa sổ cũ.
