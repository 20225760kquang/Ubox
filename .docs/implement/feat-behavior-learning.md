# feat/behavior-learning

- **Branch:** `feat/behavior-learning`
- **Bước trong bảng tổng:** 22
- **Mốc thời gian:** lên kế hoạch 2026-11-08 · bắt đầu 2026-11-17

## Mục tiêu

Tự cải thiện từ hành vi của người dùng trên mạng xã hội, chat và email (họ hay xem gì, mở và trả lời cuộc trò chuyện nào), không chỉ từ 👍/👎.

## Thiết kế

Quyết định của người dùng (2026-11-17): chỉ ghi metadata; sở thích học được tự áp dụng nhưng xem, sửa và xoá được.

- **Ghi** (`activity`, giữ 30 ngày, chỉ trên máy): webview đo thời gian mỗi trang thực sự hiện trên màn hình (dịch vụ đang mở, cửa sổ không ẩn, tối thiểu 5 giây), theo cả điều hướng trong trang (SPA); mở một cuộc trò chuyện trong hộp thư. Main chỉ nhận từ cửa sổ chính, chỉ lưu `origin + path` (bỏ query vì có thể chứa token), tiêu đề tối đa 200 ký tự, bỏ tiền tố số thông báo "(3)".
- **Tổng hợp** (`Db.activitySummary`): trang hay xem kèm số lần, số phút, số ngày quay lại; cuộc trò chuyện hay mở; cuộc trò chuyện hay trả lời (tin `fromMe`).
- **Học** (`agent/interests.ts`): LLM rút tối đa 12 cụm sở thích ngắn từ metadata, nhận lại hồ sơ hiện tại để giữ chỗ người dùng sửa; đầu ra bị giới hạn (một dòng, 80 ký tự, không đường dẫn, tổng 1.000 ký tự). Tự chạy tối đa 6 giờ một lần khi có từ 20 lượt mới; có nút Cập nhật ngay.
- **Dùng**: hồ sơ của người dùng + sở thích học được đi vào chat, job nền, bộ lọc watch/post và **phân loại ưu tiên hộp thư**; trang xem từ 3 ngày trong 2 tuần (không phải trang chủ, chưa theo dõi) thành gợi ý "Theo dõi bài mới" một chạm trong màn hình Tự động.
- **Quyền riêng tư**: bật/tắt, xem số lượt đã ghi, xoá toàn bộ dữ liệu thói quen và sở thích trong Cài đặt.

## Kiểm thử

- Unit test `tests/interests.test.ts`: làm sạch URL, giới hạn đầu ra LLM, tổng hợp hành vi, gợi ý (loại trang chủ, trang đã theo dõi, dưới 3 ngày), xoá dữ liệu quá 30 ngày.
- Smoke test Electron với LLM thật: điều hướng webview giữa các trang (lượt dưới 5 giây không tính), query và tiền tố "(3)" bị bỏ, mở cuộc trò chuyện được ghi, tắt học thì ngừng ghi; học ra sở thích từ metadata; gợi ý hiện và tạo watch một chạm rồi biến mất; xoá dữ liệu hoạt động.

## Điều kiện hoàn thành

Sở thích học từ thói quen hiện ra, sửa và xoá được, và được dùng khi phân loại, lọc và gợi ý theo dõi.
