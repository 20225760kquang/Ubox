# feat/notification-controls

- **Branch:** `feat/notification-controls`
- **Bước trong bảng tổng:** 4
- **Mốc thời gian:** lên kế hoạch 2026-11-08 · bắt đầu 2026-11-08

## Mục tiêu

Tắt thông báo và âm thanh theo từng dịch vụ và toàn app.

## Thiết kế

- Cột `services.options` (JSON) chứa tuỳ chọn theo dịch vụ, có migration cho DB cũ.
- Preload hỏi main đồng bộ (`social:notify-policy`) trước khi tạo thông báo; bị tắt thì vẫn ghi vào hộp thư nhưng không hiện.
- Quyền `notifications` trả về theo chính sách để chặn cả thông báo từ service worker.
- Âm thanh: `setAudioMuted` trên webview và cờ `silent` của thông báo.

## Kiểm thử

Unit test gộp tuỳ chọn trong `tests/db.test.ts`; smoke test Electron phát `new Notification` với dịch vụ bị tắt.

## Điều kiện hoàn thành

Dịch vụ bị tắt không phát thông báo hay âm thanh.
