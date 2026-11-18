# feat/agent-hub

- **Branch:** `feat/agent-hub`
- **Bước trong bảng tổng:** 29
- **Mốc thời gian:** lên kế hoạch 2026-11-19 · bắt đầu 2026-11-19

## Mục tiêu

Gom mọi cấu hình của trợ lý vào khu Trợ lý Ubox (ô đầu sidebar), theo bố cục dashboard của Hermes Agent: Chat, Kênh, Model, Bộ nhớ, Cron. Trang Cài đặt chỉ còn cấu hình chung của app. Kết quả của việc Cron báo về bot Telegram hoặc một phiên chat trong app.

Lựa chọn của người dùng:
- Các mục ở trên, phiên chat gần đây ở dưới (như sidebar của Claude).
- Kết quả báo về nơi tạo việc, đổi được cho từng việc.
- Vẫn giữ popup thông báo của hệ điều hành.

## Thiết kế

**Khu Trợ lý Ubox** (`views/Assistant.tsx`)

Sidebar gồm 5 mục, bên dưới là nút "Cuộc trò chuyện mới" và 15 phiên gần đây ("Xem tất cả" giữ như cũ).

| Mục | Nội dung | Chuyển từ |
|---|---|---|
| Chat | Hội thoại, danh sách phiên | Như cũ |
| Kênh (`agent/ChannelsPage.tsx`) | Bot Telegram: bật, token, user ID, trạng thái; WhatsApp ghi "Sắp có" | Cài đặt |
| Model (`agent/ModelPage.tsx`) | Nhà cung cấp, model (ô chọn có tìm kiếm), mức suy luận mặc định, API key, proxy HTTP | Cài đặt |
| Bộ nhớ (`agent/MemoryPage.tsx`) | Hồ sơ người dùng tự viết; sở thích học từ thói quen; tiêu chí mỗi việc học từ phản hồi 👍/👎, có nút "Mở trong Cron" | Cài đặt và màn Tự động |
| Cron | Màn Tự động cũ, thêm "Báo kết quả về" | Icon đồng hồ trên thanh trên (đã bỏ) |

- Các nơi trước đây mở màn Tự động (bấm popup báo cáo, nút 👁 theo dõi bài) giờ mở khu trợ lý tại mục Cron và việc tương ứng.
- Lỗi thiếu API key mở trang Model thay vì Cài đặt.

**Trang Cài đặt** chỉ còn: tài khoản Telegram (MTProto, có ghi rõ đây là đọc tin vào hộp thư, không phải kênh chat với trợ lý), nhắc nhở, ứng dụng, tự khoá, khoá app.

**Lưu cài đặt**
- `views/form.tsx`: hook `useSettingsForm` để mỗi trang có nút Lưu riêng và chỉ gửi các trường đã đổi trên trang đó, kèm `Field`, `Card`, `Page`, `SaveBar` dùng chung.

**Báo kết quả về đâu** (theo cách "origin" của Hermes)
- Mỗi việc có `deliver`, lưu ở hai cột `jobs.deliver_channel` và `jobs.deliver_conversation`:
  - `chat`: đăng vào một phiên chat trong app.
  - `telegram`: gửi qua bot.
- Nơi tạo việc quyết định mặc định:
  - Nhờ trợ lý tạo trong một phiên chat trên máy: báo vào đúng phiên đó (`ToolContext.origin`).
  - Nhờ qua Telegram: báo về Telegram.
  - Tạo ở trang Cron: chọn trong form; mặc định Telegram nếu bot đang chạy, nếu không thì một phiên riêng.
- Đổi được trên thẻ của từng việc, có nút mở phiên chat.
- `deliverReport` trong main:
  - Telegram chỉ dùng khi bot đang chạy, nếu không thì báo vào app để không mất báo cáo.
  - Báo vào app là thêm một tin của trợ lý (`🤖 tên việc · thời điểm` + báo cáo). Việc chưa có phiên thì tạo phiên "Báo cáo: tên việc" và lưu lại cho lần sau.
  - Phiên đang mở trên máy cập nhật ngay qua `chat:updated`.
- Vì báo cáo nằm trong phiên chat, có thể hỏi tiếp ngay dưới báo cáo.
- Popup hệ điều hành vẫn hiện như trước (tắt bằng nút chuông).
- Giá trị `deliver` từ renderer được kiểm lại: kênh lạ hoặc mã phiên không phải chuỗi thì quay về `chat` và phiên mới.

## Kiểm thử

**Unit test** (109 test đạt):
- Việc tạo trong phiên chat báo về phiên đó.
- Việc tạo qua Telegram báo về Telegram.
- Việc không rõ nơi tạo báo vào một phiên riêng.
- Đổi nơi báo được lưu; giá trị lạ quay về mặc định.

**Smoke test** trên Electron thật, profile tạm, LLM thật. Đạt cả 13 bước:
- Sidebar có Chat, Kênh, Model, Bộ nhớ, Cron và mục "Gần đây"; thanh trên không còn nút Tự động.
- Trang Model, Kênh, Bộ nhớ hiển thị đúng; lưu hồ sơ ở Bộ nhớ được.
- Trang Cài đặt chỉ còn Tài khoản Telegram, Nhắc nhở, Ứng dụng, Tự khoá, Khoá ứng dụng.
- Nhờ trợ lý tạo "Nhắc uống nước" trong chat thì việc được gắn vào phiên đó. Bấm chạy ngay thì báo cáo hiện ngay trong phiên đang mở.
- Việc tạo ở trang Cron có phiên riêng "Báo cáo: Chào buổi sáng" trong sidebar.
- Thẻ việc hiện "Báo kết quả về".
- Bộ nhớ liệt kê tiêu chí của việc; "Mở trong Cron" mở đúng việc.
- Chế độ tối hiển thị đúng.

**Chưa kiểm thử:** báo về Telegram với bot thật (cần token của người dùng). Đường gửi tới bot đã có unit test ở `feat/telegram-bot`.

## Điều kiện hoàn thành

Mọi cấu hình của trợ lý nằm trong khu Trợ lý Ubox, Cài đặt chỉ còn phần chung; kết quả việc Cron báo về Telegram hoặc phiên chat đã chọn.
