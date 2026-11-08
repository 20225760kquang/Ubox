# feat/service-recovery

- **Branch:** `feat/service-recovery`
- **Bước trong bảng tổng:** 8
- **Mốc thời gian:** lên kế hoạch 2026-11-08 · bắt đầu 2026-11-08

## Mục tiêu

Webview crash hoặc không tải được thì hiện lỗi và tải lại được.

## Thiết kế

- Main báo `service:crashed` từ `render-process-gone`; webview báo `did-fail-load` khung chính (bỏ qua `ERR_ABORTED`).
- Nút Tải lại tạo lại webview vì `reload` không dùng được trên tiến trình đã chết; phiên đăng nhập giữ nguyên.
- Agent coi webview đã crash là chưa sẵn sàng.

## Kiểm thử

Smoke test: làm crash renderer của webview qua `chrome://crash`, kiểm tra màn hình lỗi và tải lại.

## Điều kiện hoàn thành

Webview crash hiện lỗi và tải lại được.
