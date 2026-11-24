## 2026-11-24 · `dev`

- Logo mới hình lục giác 6 cánh (`assets/ubox.svg`, `build/icon.png`); header nền `#0F3B3C`; font toàn app Inter đóng gói sẵn (`@fontsource-variable/inter`).

## 2026-11-24 · `feat/observability`

- Tracing agent sang Langfuse self-host (OpenInference + OpenTelemetry) khi đặt `LANGFUSE_*`: mỗi run một trace gồm lần gọi model kèm token và tool call, gom theo cuộc trò chuyện, tag chat/telegram/nền/benchmark.

## 2026-11-20 · `feat/skills`

- Skill theo web app: `SKILL.md` + danh sách bước/script chạy không cần LLM qua tool `skill_run`; skill `facebook-use` (đọc thông báo, đăng bài với quyền riêng tư).
- Đo token usage mỗi lần chạy agent (Agents SDK usage, tool call, ký tự tool trả về); tracing SDK ghi cục bộ khi đặt `UBOX_TRACE_DIR`; benchmark có/không skill qua `UBOX_BENCH`.

## 2026-11-19 · `feat/split-services-page`

- Tách trang Dịch vụ và trang Workspace, mỗi trang một icon; danh sách dịch vụ gọn, bấm để mở popup chi tiết (cũng mở từ bánh răng ở menu chuột phải).

## 2026-11-19 · `feat/account-avatar`

- Avatar tài khoản trên logo khi một nền tảng có từ 2 tài khoản: tự đọc từ trang đã đăng nhập (11 nền tảng), hoặc tự chọn trong menu chuột phải.

## 2026-11-19 · `feat/custom-apps`

- Mục Khác (Others) trong popup thêm dịch vụ lưu các web app tự thêm kèm logo; nút Add custom app mở popup nhập tên, logo, URL; bấm lại để thêm tài khoản khác.

## 2026-11-19 · `feat/workspace-modal`

- Popup Workspace kiểu Ferdium: tạo, đổi tên, gán dịch vụ có sẵn hoặc thêm mới, xoá; chuột phải vào workspace để sửa.
- Nút "+" dịch vụ mở popup thêm dịch vụ (vào workspace đang chọn) thay vì chuyển trang.
- Workspace chỉ hiện dịch vụ được gán cho nó.

## 2026-11-19 · `fix/topbar-nav`

- Cụm lùi/tiến/tải lại/trang chủ chuyển lên cạnh logo Ubox; màn chat trống bỏ các gợi ý về tin chưa đọc.

## 2026-11-19 · `refactor/remove-inbox`

- Tạm bỏ bắt thông báo web app: gỡ Hộp thư hợp nhất, nút tắt thông báo toàn app, ô tìm kiếm, phân loại ưu tiên, nhắc tin, việc "Khi có tin mới", các tool hộp thư của agent và duyệt gửi tin.
- Gỡ kết nối Telegram MTProto và thư viện `teleproto`; Telegram chỉ còn là bot chat với agent. Bỏ thẻ WhatsApp.
- DB cũ được dọn khi mở: bảng `items`, việc `event`, phiên MTProto đã lưu.

## 2026-11-19 · `feat/accounts-cleanup`

- Bỏ màn Accounts và thẻ đăng nhập Telegram (MTProto) trong Cài đặt; workspace Google dùng logo Google.

## 2026-11-19 · `feat/download-toast`

- Thanh trên căn giữa cụm điều hướng và ô tìm kiếm; bỏ màn Tải xuống, thay bằng thông báo "Download complete" có nút mở tệp và mở thư mục (thư mục lưu đặt trong Cài đặt).

## 2026-11-19 · `feat/rail-ux`

- Chuột phải vào dịch vụ để bật/ngủ đông, tắt âm thanh, thông báo hoặc xoá; workspace hiển thị trên thanh bên (Tất cả, Google Workspace, Microsoft 365, workspace tự tạo, nút +); thanh trên bỏ nút theo dõi bài, ngủ đông và ô chọn workspace, đổi icon Cài đặt; bỏ chú thích ở các trang cấu hình.

## 2026-11-19 · `feat/i18n-en`

- Giao diện tiếng Anh (mặc định) và tiếng Việt, chọn trong Cài đặt và đổi ngay; menu, khay, thông báo, bot Telegram cũng đổi theo; báo cáo của agent viết theo ngôn ngữ đã chọn.

## 2026-11-19 · `fix/chat-nav`

- Mục Chat trong khu Trợ lý mở cuộc trò chuyện mới; bỏ nút "+ Cuộc trò chuyện mới".

## 2026-11-19 · `feat/agent-hub`

- Khu Trợ lý Ubox kiểu dashboard Hermes: Chat, Kênh, Model, Bộ nhớ, Cron; Cài đặt chỉ còn cấu hình chung. Kết quả việc Cron báo về nơi tạo việc (phiên chat trong app hoặc bot Telegram), đổi được cho từng việc.

## 2026-11-19 · `feat/telegram-bot`

- Kênh Telegram: chat với trợ lý qua bot (token + danh sách user ID), trả lời hiện dần, lệnh /new /stop, gửi ảnh; nhận báo cáo việc tự động và duyệt tin gửi bằng nút ngay trong Telegram; phiên chung lịch sử với app.

## 2026-11-18 · `fix/chat-ux`

- Thông báo "Bạn đã dừng câu trả lời" nằm trong hội thoại và được lưu cùng phần chữ dở; ô nhập hiện tên model đang chat nhưng chỉ đổi được mức suy luận; Cài đặt có ô tìm và chọn mọi model chat của nhà cung cấp (vẫn gõ tay được); bỏ ô model đặt tiêu đề.

## 2026-11-18 · `feat/chat-sessions`

- Tự đặt tên phiên chat bằng request LLM riêng chạy song song, đổi tên phiên (tên tự đặt không ghi đè tên người dùng), sidebar 15 phiên gần nhất và trang "Xem tất cả" có tìm kiếm.

## 2026-11-18 · `feat/chat-composer`

- Ô nhập kiểu Claude: dán ảnh bằng Ctrl+V để hỏi agent, chọn model và mức suy luận ngay tại ô nhập; danh sách model chỉ còn model chat.

## 2026-11-18 · `fix/chat-markdown`

- Sửa bảng trong câu trả lời bị vỡ khi ô có chữ chứa dấu gạch dưới (vd. `no_change`).

## 2026-11-18 · `feat/chat-ui`

- Chatbox trả lời hiện dần (stream), hiển thị Markdown (bảng, danh sách, code), bố cục kiểu Hermes WebUI với dòng "Hoạt động" thu gọn được lưu cùng tin, ô nhập nhiều dòng và nút Dừng.

## 2026-11-17 · `feat/behavior-learning`

- Học từ thói quen dùng app (chỉ metadata): sở thích tự áp dụng vào phân loại, lọc, chat; gợi ý theo dõi trang hay xem.

## 2026-11-17 · `feat/post-monitor`

- Theo dõi bình luận và cảm xúc của một bài viết (mặc định 15 phút/lần trong 6 giờ), nút "Theo dõi bài này", thời hạn tự dừng cho mọi việc tự động.

## 2026-11-17 · `feat/agent-memory`

- Tự cải thiện từ phản hồi 👍/👎 (playbook theo job, phải duyệt), hồ sơ người dùng, tìm trong báo cáo và chat cũ; bài đánh giá trước/sau.

## 2026-11-17 · `feat/monitor`

- Agent chạy nền theo kiểu Hermes: lịch, chạy bù, theo dõi trang, nhiệm vụ theo lịch, xử lý tin mới; tool chat `manage_jobs`; màn hình Tự động.

## 2026-11-17 · `feat/background-reader`

- Cửa sổ ẩn đọc trang của dịch vụ trong nền, dùng chung phiên đăng nhập, chỉ đọc.

## 2026-11-08 · `feat/service-options`

- Kiểm tra chính tả, proxy và user agent theo từng dịch vụ.

## 2026-11-08 · `feat/app-lock`

- Khoá ứng dụng bằng mật khẩu, phím tắt và tự khoá khi máy không dùng.
- Khôi phục mật khẩu đã quên bằng mã khôi phục.

## 2026-11-08 · `feat/appearance`

- Chế độ tối, icon tuỳ chỉnh, kéo thả sắp xếp dịch vụ, quick switcher (Ctrl+K).

## 2026-11-08 · `feat/service-recovery`

- Màn hình lỗi và tải lại khi dịch vụ crash hoặc không tải được.

## 2026-11-08 · `feat/download-manager`

- Quản lý tải xuống: tiến độ, huỷ, mở thư mục, chọn thư mục lưu.

## 2026-11-08 · `feat/app-controls`

- Phím tắt, menu chuột phải, tìm trong trang, thu phóng.

## 2026-11-08 · `feat/service-hibernation`

- Ngủ đông dịch vụ thủ công và tự động; agent tự đánh thức dịch vụ đang ngủ.

## 2026-11-08 · `feat/notification-controls`

- Tắt thông báo và âm thanh theo dịch vụ và toàn app; hộp thư vẫn ghi nhận.

## 2026-11-08 · `feat/background-app`

- Khay hệ thống, chạy nền khi đóng cửa sổ, một tiến trình, tự khởi động cùng hệ thống.

## 2026-11-08 · `feat/custom-service`

- Thêm web app bất kỳ bằng URL `https://`, logo chữ cái thay thế.
- Giới hạn browser agent trong tên miền đăng ký của dịch vụ.

## 2026-11-08 · `feat/multi-account`

- Sửa thuộc tính `allowpopups` của webview để popup đăng nhập mở được, không còn cảnh báo React.

