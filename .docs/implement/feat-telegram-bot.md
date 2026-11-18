# feat/telegram-bot

- **Branch:** `feat/telegram-bot`
- **Bước trong bảng tổng:** 28
- **Mốc thời gian:** lên kế hoạch 2026-11-19 · bắt đầu 2026-11-19

## Mục tiêu

Chat với trợ lý Ubox qua bot Telegram và nhận thông báo khi không ngồi ở máy, chỉ cần nhập bot token và user ID. Đây là kênh đầu tiên; WhatsApp làm sau theo cùng cách.

Lựa chọn của người dùng:
- Bot chủ động gửi báo cáo việc tự động và các tin cần duyệt gửi (kèm nút duyệt).
- Agent dùng đủ tool như khi chat trên máy.
- Cuộc trò chuyện qua Telegram nằm chung lịch sử trong app.

## Thiết kế

Tham khảo gateway Telegram của Hermes Agent (`plugins/platforms/telegram`, MIT). Bản đó dùng python-telegram-bot và dài hơn 8.700 dòng. Ở đây chỉ giữ các cơ chế cốt lõi, gọi thẳng Bot API bằng `fetch` và không thêm thư viện.

**Kết nối** (`src/main/channels/telegram-bot.ts`)
- Long polling `getUpdates` (30 giây) nên không cần URL công khai.
- Lỗi mạng thì thử lại sau 1 giây, tăng gấp đôi mỗi lần tới tối đa 60 giây.
- Token sai (401) thì dừng hẳn. Trùng `getUpdates` (409) thì báo có chương trình khác đang đọc tin của bot.
- Đi qua proxy AI (`httpProxy`) nếu có.
- Thông báo lỗi không bao giờ chứa URL, vì URL chứa token.

**Phân quyền**
- Chỉ chat riêng; nhóm bị bỏ qua để agent không lộ cho người khác.
- Chỉ user ID trong danh sách được phép mới chat và bấm được nút duyệt.
- Người lạ nhắn `/start` chỉ nhận lại ID của chính họ, để chủ bot biết ID cần thêm.
- Danh sách trống thì bot vẫn chạy, chỉ để trả lời ID.

**Một lượt trả lời**
- Gửi tin "⏳ Đang suy nghĩ…" và trạng thái "đang gõ" (lặp lại mỗi 4,5 giây).
- Sửa tin đó theo bước agent đang làm (`describeStep`, chuyển sang `src/main/ai/steps.ts` để giao diện và bot dùng chung) và theo chữ đang stream, tối đa 1,5 giây một lần để không bị Telegram giới hạn tốc độ.
- Xong thì thay bằng câu trả lời đã định dạng.
- Mỗi chat chỉ chạy một lượt một lúc.
- Ảnh gửi kèm được tải về và đưa cho agent như ảnh dán trong app (tối đa 5 MB).

**Định dạng** (`telegram-format.ts`)
- Markdown được chuyển sang HTML mà Telegram hỗ trợ:
  - tiêu đề thành dòng đậm, danh sách thành "•";
  - bảng và khối code thành khối chữ đều cột (`pre`);
  - link chỉ giữ `http(s)`;
  - chữ của model và của trang web đều được escape.
- Tin dài được chia dưới 3.500 ký tự theo ranh giới dòng, đóng và mở lại khối code bị cắt.
- Telegram từ chối HTML thì gửi lại dạng chữ thường.

**Lệnh**
- `/new`: bắt đầu phiên mới.
- `/stop`: dừng lượt đang chạy. Tin hiện "⏹ Bạn đã dừng câu trả lời.", app lưu tin bị dừng như trên máy.
- `/help` và `/start`: xem hướng dẫn.

**Lịch sử chung**
- Phiên Telegram là một cuộc trò chuyện bình thường; cột mới `conversations.channel = 'telegram'` để sidebar gắn nhãn "Telegram".
- Phiên đang dùng của mỗi chat được lưu ở `settings` (`telegramBot:conversation:<chatId>`). Phiên bị xoá trong app thì tự bắt đầu phiên mới.
- Lượt chạy từ Telegram dùng chung `runConversation` với app (tự đặt tên, mức suy luận, hồ sơ). Lượt đó không chiếm khung chat trên máy; sidebar tự làm mới qua sự kiện `chat:updated`.

**Thông báo chủ động**
- Báo cáo và lỗi của việc tự động gửi tới mọi user được phép, kể cả khi đang tắt thông báo toàn app, vì đây là kênh bật riêng cho lúc vắng mặt.
- Đề xuất gửi tin có hai nút **Duyệt & gửi** / **Huỷ**. Duyệt chạy đúng hàm `decideAction` của app.
- Duyệt ở đâu thì tin ở nơi kia cũng cập nhật: duyệt trong app thì tin Telegram mất nút và ghi "Đã xử lý trong app".

**Cài đặt**
- Mục "Kênh Telegram (bot)": bật/tắt, bot token (lưu mã hoá trong keyring, kiểm tra đúng dạng), danh sách user ID, trạng thái (đang chạy @tên_bot, cảnh báo hoặc lỗi).
- Lưu thì bot khởi động lại; một bot cũ đã thay thì không còn báo trạng thái.

## Kiểm thử

**Unit test** (108 test đạt)
- Định dạng: tiêu đề, danh sách, đậm, nghiêng, code, `snake_case`, escape HTML, URL có `_` và `&`, chặn `javascript:`, bảng, chia tin, khối code bị cắt.
- Bot, chạy với Bot API giả:
  - chủ bot nhận câu trả lời stream rồi định dạng, có "đang gõ", phiên được ghi nhớ;
  - người lạ và nhóm bị bỏ qua, người lạ chỉ nhận ID khi `/start`;
  - `/new` và `/stop`;
  - nút duyệt chỉ chủ bot bấm được, tin cập nhật kết quả;
  - token sai thì báo lỗi và không polling.

**Smoke test** trên Electron thật, profile tạm:
- Mục cài đặt hiện "Đang tắt".
- Token sai dạng bị từ chối kèm hướng dẫn.
- Token đúng dạng nhưng giả: app gọi Telegram thật và hiện "Bot token không hợp lệ".
- Token nằm trong kho bí mật, không nằm trong cài đặt.

**Chưa kiểm thử:** chat thật với một bot thật. Cần bot token và user ID của người dùng.

## Điều kiện hoàn thành

Nhập token và user ID thì chat được với agent qua Telegram, phiên hiện trong app, nhận báo cáo việc tự động và duyệt được tin gửi từ điện thoại.
