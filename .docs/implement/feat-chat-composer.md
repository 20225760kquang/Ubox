# feat/chat-composer

- **Branch:** `feat/chat-composer`
- **Bước trong bảng tổng:** 25
- **Mốc thời gian:** lên kế hoạch 2026-11-18 · bắt đầu 2026-11-18

## Mục tiêu

Ô nhập của trợ lý theo kiểu Claude: thấy và đổi model đang chat, mức suy luận (reasoning effort), và dán ảnh bằng Ctrl+V để hỏi agent. Người dùng chỉ cần dán ảnh, chưa cần chèn tệp.

## Thiết kế

**Ô nhập** (`views/Composer.tsx`)
- Một khung bo góc gồm: ảnh đã dán, ô chữ, và một hàng dưới.
- Hàng dưới có gợi ý phím tắt, nút model, nút mức suy luận và nút Gửi (đang chạy thì thành Dừng).
- **Nút model:** mở popover tải danh sách model của nhà cung cấp, có ô lọc, Enter để dùng tên gõ tay.
- **Nút mức suy luận:** Mặc định, Thấp, Trung bình, Cao.
- Cả hai lưu vào cài đặt (`llmModel`, `llmEffort`) và áp dụng từ tin kế tiếp.

**Danh sách model**
- `listModels` chỉ giữ model có `type: 'chat'` khi nhà cung cấp có ghi loại.
- Together liệt kê lẫn model embedding và tạo ảnh. Smoke test chọn nhầm `BAAI/bge-base-en-v1.5` và nhận lỗi 400.

**Mức suy luận**
- `RunOptions.effort` chuyển thành `modelSettings.reasoning.effort`, Agents SDK gửi đi dưới dạng `reasoning_effort`.
- Để Mặc định thì không gửi tham số này.
- Chỉ áp cho chat, không áp cho các lượt chạy nền.

**Ảnh dán vào**
- Chỉ nhận PNG, JPEG, WebP, GIF; tối đa 4 ảnh, mỗi ảnh 5 MB.
- Renderer đọc ảnh thành data URL.
- Main kiểm tra lại ở biên IPC (`validateImages`): đúng định dạng data URL base64, đúng loại ảnh, đúng kích thước.
- Ảnh lưu ở cột `chat_messages.images` (JSON) và hiện phía trên bong bóng tin, kể cả khi mở lại hội thoại.
- Chỉ lượt user cuối cùng gửi ảnh thật cho model (`input_image` → `image_url`). Lượt cũ chỉ ghi chú `[đã đính kèm N ảnh]`, để không gửi lại ảnh mỗi lượt.
- Tin chỉ có ảnh thì tên hội thoại tạm là "Ảnh".

## Kiểm thử

**Unit test** (90 test đạt):
- Ảnh đi kèm lượt cuối dưới dạng `image_url`; lượt sau không gửi lại ảnh.
- `reasoning_effort` chỉ có khi đã chọn mức.
- Ảnh được lưu cùng tin.
- `validateImages` chặn: quá 4 ảnh, SVG, URL ngoài, giá trị không phải mảng, ảnh lớn hơn 5 MB.
- `chatModelIds` lọc đúng model chat.

**Smoke test** trên Electron thật, profile tạm, LLM thật (Together AI). Đạt cả 8 bước:
- Bảng có `no_change` hiện liền một bảng.
- Dán PNG logo Facebook qua `ClipboardEvent`: ảnh thu nhỏ hiện ra, model trả lời "Đây là logo của mạng xã hội Facebook.", mở lại hội thoại ảnh vẫn còn.
- Đổi mức suy luận sang Thấp được lưu.
- Popover model tải 60 model, lọc "Qwen3.5-9B" còn 2 model, chọn `Qwen/Qwen3.5-9B` được lưu và vẫn chat được với mức Thấp.
- Chế độ tối hiển thị đúng.

## Điều kiện hoàn thành

Dán ảnh để hỏi agent; thấy và đổi model, mức suy luận ngay tại ô nhập; các lựa chọn được lưu.
