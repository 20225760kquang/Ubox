# feat/app-controls

- **Branch:** `feat/app-controls`
- **Bước trong bảng tổng:** 6
- **Mốc thời gian:** lên kế hoạch 2026-11-08 · bắt đầu 2026-11-08

## Mục tiêu

Phím tắt, menu chuột phải, tìm trong trang, thu phóng trên mọi webview.

## Thiết kế

- Phím tắt là accelerator của application menu: Ctrl+F, Ctrl+R, Ctrl+= / - / 0, Ctrl+Tab, Ctrl+1..9.
- Menu chuột phải dựng ở main từ sự kiện `context-menu` của webview.
- Tìm trong trang: `findInPage` và `found-in-page`, component `FindBar`.

## Kiểm thử

Smoke test Electron: gửi lệnh menu và kiểm tra số kết quả tìm, mức zoom, chuyển dịch vụ.

## Điều kiện hoàn thành

Các thao tác hoạt động trên mọi webview.
