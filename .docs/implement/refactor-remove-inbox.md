# refactor/remove-inbox

- **Branch:** `refactor/remove-inbox`
- **Bước trong bảng tổng:** 35
- **Mốc thời gian:** lên kế hoạch 2026-11-19 · bắt đầu 2026-11-19

## Mục tiêu

Người dùng quyết định tạm bỏ việc bắt thông báo của web app nhúng và gỡ mọi phần phụ thuộc vào nó; chỉ giữ Telegram dưới dạng bot để chat với agent.

Lý do:
- Hộp thư hợp nhất luôn trống: Facebook, Instagram, Threads gửi thông báo qua Web Push, mà Electron không có dịch vụ push.
- Nguồn dữ liệu còn lại của Hộp thư là kết nối Telegram MTProto, và người dùng đã bỏ phần đăng nhập này ở `feat/accounts-cleanup`.

Việc làm lại sau được ghi ở mục "Sẽ làm" của OVERVIEW và trong Q&A.

## Phạm vi đã gỡ

**Giao diện**
- Màn Hộp thư, nút chuông tắt thông báo toàn app, ô tìm kiếm và nút Hộp thư trên thanh trên.
- Chấm "có thông báo mới" trên thanh bên.
- Banner lỗi phân loại AI.
- Mục Nhắc nhở trong Cài đặt.
- Khung "Chờ bạn duyệt" trong màn chat.
- Loại việc "Khi có tin mới" trong Cron.
- Thẻ WhatsApp "Sắp có" trong Channels.

**Main**
- `connectors/telegram.ts` (MTProto) và `connectors/registry.ts`.
- Phân loại ưu tiên (`ai/classify.ts`), soạn nháp (`ai/draft.ts`), hàng chờ gửi (`ai/pending.ts`), `ai/format.ts`, nhắc tin (`reminders.ts`).
- Các IPC `items:*`, `actions:*`, `send:direct`, `ai:draft`, `ai:classifyNow`, `connectors:status`.
- Thư viện `teleproto`.

**Agent**
- Bỏ các tool `list_unread`, `search_items`, `get_thread`, `draft_reply`, `send_message`.
- Chạy nền chỉ còn `search_memory`.
- Prompt hệ thống không còn nhắc tới hộp thư.

**Bot Telegram**
- Bỏ nút "Duyệt & gửi" / "Huỷ" và xử lý `callback_query`.
- Giữ chat, `/new`, `/stop`, ảnh và báo cáo việc tự động.

**Cài đặt**
- Bỏ `telegramApiId`, `telegramProxy`, `reminderMinutes`, `notificationsMuted` và các secret `telegramApiHash`, `telegramSession`.
- Bot vẫn dùng `httpProxy` chung.

## Giữ lại

- Hook `Notification` trong webview vẫn bật hoặc tắt popup và âm thanh theo công tắc Thông báo / Âm thanh của từng dịch vụ (vd. Gmail khi bật Desktop notifications), nhưng không còn ghi lại thông báo.
- Telegram vẫn có sẵn dưới dạng web app nhúng.

## Dữ liệu cũ

Mỗi lần mở DB (idempotent):
- Xoá bảng `items` và `items_fts`.
- Xoá các việc `kind = 'event'`.
- Xoá các bản ghi thói quen `kind = 'read'` (mở hội thoại trong Hộp thư).

Khi nạp cài đặt: xoá secret `telegramApiHash` và `telegramSession`, vì phiên MTProto cũ vẫn mở được tài khoản.

Học sở thích giờ chỉ dựa trên trang đã xem.

## Kiểm thử

- **Typecheck và build:** sạch.
- **Unit test:** 89 test đạt.
  - Bỏ test của các phần đã gỡ.
  - Chuyển test proxy sang `tests/net.test.ts`.
  - Thêm test migration: DB cũ có `items`, việc `event` và bản ghi `read` được dọn khi mở; việc `prompt` giữ nguyên.
- **Smoke test** trên Electron thật, profile tạm, đạt 6/6:
  - Thanh trên chỉ còn Back, Forward, Reload, Service home, Services & workspaces, Settings; cụm điều hướng lệch tâm 0px.
  - `window.api` không còn `items`, `actions`, `connectors`.
  - Cài đặt không còn Reminders.
  - Tạo việc `event` bị từ chối; việc `prompt` vẫn tạo được.
  - Channels chỉ có Telegram bot.

## Điều kiện hoàn thành

Không còn giao diện hay mã nào phụ thuộc vào Hộp thư hoặc MTProto; chat với agent trong app và qua bot Telegram vẫn chạy.
