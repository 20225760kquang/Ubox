# fix/chat-ux

- **Branch:** `fix/chat-ux`
- **Bước trong bảng tổng:** 27
- **Mốc thời gian:** lên kế hoạch 2026-11-18 · bắt đầu 2026-11-18

## Mục tiêu

Chỉnh chatbox theo phản hồi của người dùng sau `feat/chat-composer` và `feat/chat-sessions`:

1. Dừng một lượt trả lời thì thông báo nằm ngay trong hội thoại, chỗ câu trả lời, giống "You stopped Claude's response". Không hiện thành dòng lỗi đỏ phía trên ô nhập.
2. Ô nhập vẫn hiện tên model đang chat nhưng không cho đổi ở đó, vì danh sách quá dài. Chỉ mức suy luận là đổi được ngay tại ô nhập.
3. Ô chọn model trong Cài đặt hiện đủ danh sách model từ API của nhà cung cấp, tìm được và vẫn cho gõ tay.
4. Bỏ ô "Model đặt tiêu đề": model đang chọn cũng dùng để đặt tên phiên.

## Thiết kế

**Lưu lượt bị dừng**
- `chat()` theo dõi phần chữ của lượt model hiện tại (đếm lại từ đầu ở mỗi lượt gọi model mới) và các bước đã chạy.
- Khi bị dừng, `chat()` lưu một tin trả lời có cờ `stopped` (cột mới `chat_messages.stopped`), gồm phần chữ đã viết và các bước, rồi ném lỗi như trước.
- Renderer gặp lỗi abort thì tải lại hội thoại. Tin bị dừng hiện phần chữ dở và dòng xám "Bạn đã dừng câu trả lời.", mở lại phiên vẫn còn.
- Lượt sau gửi phần chữ dở cho model như một câu trả lời bình thường. Lượt bị dừng khi chưa có chữ nào thì không gửi.

**Ô nhập**
- Bỏ popover chọn model; thay bằng nhãn chỉ đọc hiện tên model (rê chuột hiện tên đầy đủ và gợi ý "đổi trong Cài đặt").
- Màn trợ lý luôn được giữ trong bộ nhớ, nên main phát sự kiện `settings:changed` sau mỗi lần lưu cài đặt; nhãn cập nhật ngay khi đổi model trong Cài đặt.
- Nút mức suy luận ghi rõ "Suy luận: …".

**Ô chọn model** (`views/ModelSelect.tsx`), là một combobox theo ARIA:
- Focus vào ô thì mở toàn bộ danh sách, tô và cuộn tới model đang dùng. Danh sách có thể tải xong sau khi đã focus; khi đó vẫn tô lại đúng model.
- Gõ để lọc; mũi tên lên xuống để di chuyển; Enter để chọn; Esc để đóng.
- Tên gõ tay không có trong danh sách vẫn được giữ và lưu.
- Cuối danh sách có dòng "N/M model".
- Danh sách xếp không phân biệt hoa thường, để `zai-org/…` và `meta-llama/…` không bị dồn xuống cuối.
- Danh sách chỉ gồm model chat, vì API của Together liệt kê lẫn ảnh, video, âm thanh, embedding (273 mục, trong đó 179 model chat).

**Đặt tên phiên**
- Bỏ cài đặt `titleModel`; `generateTitle` dùng đúng model chat đang chọn.

## Kiểm thử

**Unit test** (96 test đạt):
- Dừng giữa stream thì lưu tin `stopped` với đúng phần chữ đã viết.
- Lượt bị dừng khi chưa có chữ không được gửi ở lượt sau.
- Danh sách model xếp không phân biệt hoa thường.

**Smoke test** trên Electron thật, profile tạm, LLM thật. Chạy 4 lần: 3 lần đạt cả 9 bước; 1 lần đầu lỗi ở bước mở danh sách model vì danh sách đã đóng, không tái hiện được ở 4 lần chạy sau (kể cả lần gỡ lỗi riêng). Các bước:
- Ô nhập hiện "GLM-5.3-Flash" (chỉ đọc) và nút "Suy luận: Mặc định". Lưu model `Qwen/Qwen3.5-9B` trong Cài đặt thì nhãn đổi thành "Qwen3.5-9B".
- Dừng giữa chừng: dòng "Bạn đã dừng câu trả lời." hiện dưới phần chữ dở, không có dòng lỗi đỏ; mở lại phiên vẫn còn; hỏi tiếp vẫn trả lời bình thường.
- Cài đặt không còn ô "Model đặt tiêu đề".
- Danh sách có đủ 179 model chat, tô và cuộn tới `zai-org/GLM-5.3-Flash`.
- Gõ "qwen3.5" lọc còn 7 model; mũi tên xuống và Enter chọn đúng model.
- Tên gõ tay `my-org/custom-model-x` được lưu.

## Điều kiện hoàn thành

Thông báo dừng nằm trong hội thoại và được lưu; ô nhập chỉ đổi mức suy luận; Cài đặt chọn được mọi model chat của nhà cung cấp hoặc gõ tay.
