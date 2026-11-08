# feat/service-hibernation

- **Branch:** `feat/service-hibernation`
- **Bước trong bảng tổng:** 5
- **Mốc thời gian:** lên kế hoạch 2026-11-08 · bắt đầu 2026-11-08

## Mục tiêu

Giải phóng RAM của dịch vụ không dùng; mở lại không mất đăng nhập; agent đánh thức được.

## Thiết kế

- Ngủ đông = gỡ `<webview>`; phiên `persist:` vẫn trên đĩa.
- Thủ công bằng nút trên thanh trên, tự động theo `hibernateMinutes` và tuỳ chọn `autoHibernate`.
- Mọi đường tới dịch vụ (kể cả agent) đi qua `view`, effect của `view` đánh thức; `BrowserControl.open` chờ webview xuất hiện.

## Kiểm thử

Smoke test Electron: đo `app.getAppMetrics` trước/sau khi ngủ đông và đánh thức lại.

## Điều kiện hoàn thành

RAM giảm khi ngủ đông, mở lại không mất đăng nhập, agent đánh thức được dịch vụ.
