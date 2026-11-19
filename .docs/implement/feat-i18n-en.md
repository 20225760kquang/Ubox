# feat/i18n-en

- **Branch:** `feat/i18n-en`
- **Bước trong bảng tổng:** 31
- **Mốc thời gian:** lên kế hoạch 2026-11-19 · bắt đầu 2026-11-19

## Mục tiêu

Thêm giao diện tiếng Anh, đặt làm ngôn ngữ mặc định, và cho chọn English hoặc Tiếng Việt trong Cài đặt.

## Thiết kế

**Cách dịch**
- `src/main/i18n.ts` không phụ thuộc Node, main và renderer dùng chung.
- Chữ trong code vẫn viết bằng tiếng Việt và dùng chính nó làm khoá: `t('Đã gửi tới {name}', { name })`.
- `src/main/i18n-en.ts` chứa 435 chuỗi tiếng Anh. Thiếu bản dịch thì hiện tiếng Việt chứ không hiện khoá.
- Lý do chọn cách này: code vẫn dễ đọc, và không phải đặt tên khoá cho hơn 400 chuỗi.

**Phạm vi dịch**
- Mọi chữ người dùng thấy: giao diện, menu ứng dụng, menu chuột phải, khay, popup thông báo, lỗi trả về giao diện, tin của bot Telegram, báo cáo theo dõi bài, ngày giờ theo `locale()`.
- Nhãn trong các bảng hằng số (loại việc, trạng thái, bước của agent…) giữ tiếng Việt và được dịch tại chỗ hiển thị `t(MAP[x])`. Nếu gọi `t()` ngay khi nạp module thì đổi ngôn ngữ sẽ không có tác dụng.

**Prompt gửi cho model**
- Không dịch prompt. Thay vào đó yêu cầu viết theo `outputLanguage()` cho:
  - báo cáo chạy nền;
  - lọc bài, tóm tắt bình luận, review tiêu chí;
  - sở thích học được;
  - lý do phân loại hộp thư.
- Yêu cầu ngôn ngữ cho báo cáo chạy nền được lặp lại ngay trong prompt của từng lần chạy.
- Chat thì trả lời theo ngôn ngữ người dùng đang viết.

**Đổi ngôn ngữ**
- Cài đặt → Ứng dụng → "Language · Ngôn ngữ". Nhãn ghi cả hai thứ tiếng để ai cũng tìm được.
- Renderer đọc ngôn ngữ trước lần vẽ đầu nên không nháy chữ.
- Khi đổi, cả cây React vẽ lại ngay qua `settings:changed`; webview các dịch vụ không bị tải lại.
- Main dựng lại menu và khay.
- Cài đặt `language` mặc định là `en`, nên bản đang cài sẽ chuyển sang tiếng Anh cho tới khi chọn lại.

## Kiểm thử

**Unit test** (113 test đạt)
- Mọi chuỗi `t('…')` trong code và mọi chuỗi tiếng Việt trong renderer đều có bản tiếng Anh.
- Các biến `{…}` khớp giữa hai ngôn ngữ.
- `t`, `locale`, `outputLanguage` đúng cho `en`, `vi` và giá trị lạ.
- Các test cũ chạy ở tiếng Việt qua `tests/setup.ts`.

**Smoke test** trên Electron thật, profile tạm, LLM thật:
- Mặc định tiếng Anh: đi qua 10 màn hình (Chat, Channels, Model, Memory, Cron, Inbox, Downloads, Services, Accounts, Settings) và không còn chữ tiếng Việt nào hiển thị, trừ nhãn song ngữ của ô ngôn ngữ.
- Hỏi bằng tiếng Anh thì trả lời bằng tiếng Anh.
- Báo cáo của việc Cron vào phiên "Report: Greeting", viết bằng tiếng Anh.
- Đổi sang Tiếng Việt thì áp dụng ngay.

**Giới hạn:** chữ không dấu không bị test tự động bắt; smoke test đã tìm ra 3 chuỗi loại này ("Cao", "Proxy cho Telegram", "Trang hay xem") và đã sửa. Khi nhiệm vụ của việc Cron viết bằng tiếng Việt và chính nó là câu cần trả lời (vd. "chào tôi"), model đôi khi vẫn viết phần đó bằng tiếng Việt.

## Điều kiện hoàn thành

App mở bằng tiếng Anh; chọn được Tiếng Việt và đổi ngay, không phải khởi động lại; báo cáo của agent theo ngôn ngữ đã chọn.
