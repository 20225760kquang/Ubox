# feat/chat-ui

- **Branch:** `feat/chat-ui`
- **Bước trong bảng tổng:** 23
- **Mốc thời gian:** lên kế hoạch 2026-11-18 · bắt đầu 2026-11-18

## Mục tiêu

Làm lại chatbox theo phản hồi của người dùng:

- Câu trả lời hiện dần trong lúc agent viết, không phải chờ xong cả lượt.
- Markdown (tiêu đề, in đậm, danh sách, bảng, code) được hiển thị thay vì hiện ký hiệu thô.

Bố cục tham khảo Hermes WebUI (MIT, `nesquena/hermes-webui`, `DESIGN.md` và `static/messages.js`).

## Thiết kế

**Stream từ main**

- `runAssistant` nhận `onText(delta, fresh)`. Khi có `onText`, agent chạy với `stream: true` của Agents SDK.
  - `response_started` báo đầu mỗi lượt gọi model.
  - `output_text_delta` là từng mẩu chữ.
- Lượt chạy nền không truyền `onText`, nên vẫn chạy như cũ.
- Bấm Dừng làm stream kết thúc mà không báo lỗi. Vì vậy sau stream phải gọi `signal.throwIfAborted()`, để không lưu câu trả lời rỗng (lỗi do smoke test phát hiện).
- IPC `chat:delta` gửi `{ text, fresh }` tới renderer.

**Render Markdown**

- Dùng thư viện `streaming-markdown` 0.2.15 (MIT), chính là thư viện Hermes WebUI dùng. Thư viện dựng DOM tăng dần từ từng mẩu chữ, nên bảng đang viết dở vẫn hiện đúng.
- Chữ luôn được thêm vào bằng text node, không bao giờ parse thành HTML.
- `set_attr` được bọc lại:
  - Link chỉ giữ `http(s)` và `mailto`, mở bằng trình duyệt ngoài qua `target=_blank` và `setWindowOpenHandler` có sẵn.
  - Ảnh bị bỏ, vì CSP vốn đã chặn ảnh ngoài.
- Style `.md` chỉ dùng biến màu sẵn có, nên chế độ tối tự đúng. Bảng rộng thì cuộn ngang.

**Bố cục kiểu Hermes**

- Tin người dùng là bong bóng bên phải; câu trả lời của trợ lý là văn bản trơn không khung, cột giữa rộng tối đa `max-w-3xl`.
- Các bước dùng tool gom thành một dòng "Hoạt động: N bước", mặc định thu gọn. Khi đang chạy, dòng này hiện thêm bước mới nhất.
- Các bước được lưu vào cột mới `chat_messages.steps` (JSON), nên mở lại hội thoại vẫn còn.
- Chữ model viết trước khi gọi tool (`fresh` đến khi bản nháp đang có chữ) được chuyển thành dòng 💭 trong phần Hoạt động. Nhờ vậy phần hiện ra khớp với câu trả lời cuối được lưu.
- Ô nhập nhiều dòng, tự cao tối đa 200px:
  - Enter gửi, Shift+Enter xuống dòng.
  - Bỏ qua Enter khi bộ gõ tiếng Việt đang soạn chữ (`isComposing`).
- Khi đang chạy, nút Gửi thành nút Dừng.
- Có nút sao chép câu trả lời.
- Chỉ tự cuộn khi người dùng đang ở gần cuối hội thoại.

## Kiểm thử

**Unit test** (84 test đạt):

- Stream qua hai lượt model có gọi tool: thứ tự các mẩu chữ và cờ `fresh` đúng; câu trả lời và các bước được lưu cùng tin.
- Dừng giữa stream thì không lưu gì; test này fail nếu bỏ phần sửa.
- `isSafeHref` chặn `javascript:`, `data:`, `file:` và link tương đối.

**Smoke test** trên Electron thật, profile tạm, LLM thật (Together AI, GLM-5.3-Flash), điều khiển qua CDP. Đạt cả 7 bước:

- Enter khi đang soạn bằng bộ gõ không gửi tin.
- Câu trả lời đến thành 15–19 mẩu, chữ đầu tiên hiện trước khi xong. Bảng hiện được cả khi đang viết dở.
- DOM có `h2`, `strong`, `table`, và không còn `**` hay `|---`.
- Câu hỏi cần tool có dòng "Hoạt động: 3 bước", mở lại hội thoại vẫn còn.
- Bấm Dừng thì lượt bị huỷ, không lưu câu trả lời dở.
- Chế độ tối hiển thị đúng.

## Điều kiện hoàn thành

Câu trả lời hiện dần, Markdown hiển thị đúng ở cả chế độ sáng và tối, các bước dùng tool gọn trong một dòng thu gọn, Dừng không để lại câu trả lời dở.
