# OVERVIEW — Ubox

Đồ án tốt nghiệp · 20225760 - Nguyễn Khắc Quang · Cập nhật: 2026-11-19

*Ubox là tên tạm thời từ 2026-10-30 (trước đó: Unify Inbox).*

## 1. Ubox là gì

Ubox là ứng dụng desktop gom các web app mạng xã hội, email và nhắn tin vào một giao diện, tương tự Ferdium hay Rambox, và có thêm một
**AI agent** làm trợ lý. Người làm việc trên nhiều nền tảng không phải mở từng ứng dụng để biết có gì cần xử lý.

Mục tiêu của agent:

- **Tự theo dõi:** định kỳ đọc thông báo và nội dung người dùng quan tâm, rồi báo lại khi có gì mới.
- **Làm thay khi được cho phép:** thao tác trực tiếp trên web app đã đăng nhập theo yêu cầu.
- **An toàn:** hành động ghi (gửi, đăng, bình luận) do người dùng duyệt; chặn lạm dụng như crawl, spam, bôi nhọ, xâm phạm thông tin người khác.

## 2. Phạm vi

Ubox **không giới hạn số lượng dịch vụ**: người dùng có thể thêm bất kỳ web app nào bằng cách cung cấp URL. Agent thao tác trên trình duyệt theo
đúng dịch vụ được chỉ định, nên việc thêm dịch vụ mới không cần tích hợp riêng cho từng nền tảng.

Ứng dụng có sẵn **12 nền tảng phổ biến** để thêm nhanh, đã kèm logo:

| Nhóm | Nền tảng |
|---|---|
| Mạng xã hội | Facebook, Threads, Instagram, LinkedIn |
| Email | Gmail, Outlook |
| Nhắn tin | Zalo, Messenger, Telegram, Discord, Teams, Slack |

Mọi nền tảng và dịch vụ do người dùng thêm đều chạy dưới dạng web app nhúng trong ứng dụng.

## 3. Chức năng

### 3.1. Đã có trong code

| Nhóm | Chức năng | Ghi chú |
|---|---|---|
| Tổng hợp web app | Thêm dịch vụ từ 12 nền tảng có sẵn hoặc web app bất kỳ (tên, logo, URL), web app tự thêm được lưu trong mục Khác để thêm tài khoản khác | |
| | Sidebar logo kèm số chưa đọc, thanh điều hướng (lùi, tiến, tải lại, trang chủ) | Số chưa đọc phụ thuộc tiêu đề tab của trang |
| | Nhiều tài khoản trên cùng nền tảng, mỗi tài khoản một phiên riêng, phân biệt bằng avatar tài khoản (tự lấy từ trang hoặc tự chọn) | Chưa kiểm thử với tài khoản thật; bộ chọn avatar có thể hỏng khi trang đổi giao diện |
| | Workspace nhóm dịch vụ theo ngữ cảnh: tạo và gán dịch vụ trong popup ngay từ thanh bên, thêm dịch vụ bằng popup; có sẵn Google Workspace và Microsoft 365 | Mỗi dịch vụ thuộc tối đa một workspace |
| | Bật/tắt dịch vụ, kéo thả sắp xếp, icon tuỳ chỉnh, quick switcher; chuột phải vào dịch vụ để ngủ đông, tắt âm thanh, thông báo hoặc xoá | |
| | Kiểm tra chính tả, proxy và user agent theo từng dịch vụ | |
| Ứng dụng | Khay hệ thống, chạy nền khi đóng cửa sổ, tự khởi động, chỉ cho một tiến trình app | |
| | Tắt thông báo theo dịch vụ, tắt âm thanh theo dịch vụ và toàn app | Chỉ áp dụng cho thông báo trang tự gọi; Facebook, Instagram, Threads dùng Web Push nên không có |
| | Ngủ đông dịch vụ để tiết kiệm RAM | |
| | Phím tắt chuyển dịch vụ và workspace, menu chuột phải, tìm trong trang, thu phóng | |
| | Tải xuống vào thư mục chọn trong Cài đặt, thông báo khi tải xong kèm nút mở tệp hoặc thư mục | |
| | Màn hình lỗi và tải lại khi dịch vụ crash | |
| | Giao diện tiếng Anh (mặc định) và tiếng Việt | |
| | Chế độ tối cho giao diện và trang web | |
| | Khoá app bằng mật khẩu | |
| Trợ lý AI | Chat với trợ lý qua bot Telegram khi không ở máy (chỉ cần bot token và user ID), nhận báo cáo việc tự động | Chưa thử với bot thật |
| | Khu Trợ lý Ubox gom Chat, Kênh, Model, Bộ nhớ, Cron; báo cáo việc tự động về phiên chat hoặc Telegram, hỏi tiếp ngay dưới báo cáo | |
| | Trả lời hiện dần, hiển thị Markdown (bảng, danh sách, code), các bước của agent gọn trong một dòng thu gọn | |
| | Dán ảnh để hỏi agent, ô nhập hiện model đang chat và chọn được mức suy luận; chọn model từ danh sách của nhà cung cấp trong Cài đặt | |
| | Phiên chat tự đặt tên, đổi tên được, xem và tìm mọi phiên cũ | |
| | Thao tác trình duyệt trên web app đã đăng nhập, giới hạn trong tên miền của dịch vụ | Bản demo, chưa có bước duyệt |
| | Chọn nhà cung cấp AI (OpenRouter, Together AI) | |
| Agent chạy nền | Theo dõi trang (group, trang thông báo) theo lịch, chỉ báo bài mới đúng chủ đề | Đọc bằng cửa sổ ẩn, chưa thử trên group Facebook thật |
| | Theo dõi bình luận và cảm xúc của một bài trong thời gian ngắn, nút "Theo dõi bài này" | Chưa thử trên bài Facebook thật |
| | Nhiệm vụ theo lịch (vd. nhắc việc) | |
| | Lịch kiểu Hermes Agent: chạy bù khi app mở lại, tự dừng, giám sát và lịch sử báo cáo | |
| Tự cải thiện | Phản hồi 👍/👎 trên báo cáo thành tiêu chí của từng việc, người dùng duyệt | Có số liệu trước/sau trên tập gán nhãn |
| | Học sở thích từ thói quen dùng app (chỉ metadata), gợi ý theo dõi trang hay xem | Bật/tắt và xoá được |
| | Hồ sơ người dùng tự viết, tìm lại báo cáo và chat cũ | |

### 3.2. Sẽ làm

| Ưu tiên | Nhóm | Chức năng |
|---|---|---|
| Cao | Nghiệp vụ AI | Kiểm thử theo dõi group và bài viết trên Facebook thật bằng tài khoản phụ |
| Tạm hoãn | Thông báo | Bắt thông báo của web app nhúng để làm hộp thư hợp nhất, nút tắt thông báo toàn app, phân loại ưu tiên và nhắc tin chưa trả lời. Đã gỡ ngày 2026-11-19 vì Facebook, Instagram, Threads dùng Web Push mà Electron không hỗ trợ. Hướng làm lại: tạo mục từ số chưa đọc trên tiêu đề tab, rồi đọc trang thông báo bằng cửa sổ ẩn để lấy nội dung |
| Trung bình | An toàn AI | Guardrail nhiều lớp: duyệt hành động trên trình duyệt, giới hạn tốc độ, kiểm duyệt nội dung, audit; tự gửi tin theo quy tắc người dùng đặt trước |
| Trung bình | Nhà cung cấp AI | Thêm nhà cung cấp bất kỳ bằng URL và API key, ngoài OpenRouter và Together AI |
| Thấp | Thông báo | Lịch không làm phiền |
| Thấp | Giao diện | Chia đôi màn hình, nhiều tab trong một dịch vụ, command palette, chế độ tập trung |
| Thấp | Tuỳ biến dịch vụ | Tiêm CSS/JS theo dịch vụ, extension, dịch trang |
| Thấp | Dữ liệu | Đồng bộ và nhập cấu hình giữa các máy, công việc (todo) |

## 4. Kiến trúc

Ubox là ứng dụng Electron chạy hoàn toàn trên máy người dùng. Dữ liệu lưu cục bộ trong SQLite; chỉ nội dung cần xử lý mới được gửi tới nhà
cung cấp AI do người dùng cấu hình.

```mermaid
flowchart LR
  subgraph UI[Giao diện]
    A[Trợ lý AI]
    C[Web app của từng dịch vụ]
  end
  subgraph Main[Tiến trình chính]
    E[(SQLite)]
    G[AI agent và công cụ]
  end
  A <--> G
  K[Bot Telegram] <--> G
  G <--> E
  G -- điều khiển --> C
  G <--> H[Nhà cung cấp AI]
  I[Lịch chạy nền] --> J[Cửa sổ ẩn đọc trang] --> E
  I --> G
  C -- thói quen xem --> E
```

Công nghệ chính: Electron, React, Tailwind, SQLite (FTS5), OpenAI Agents SDK.

## 5. Lộ trình

| Giai đoạn | Nội dung | Trạng thái |
|---|---|---|
| MVP (báo cáo đợt 1) | Tổng hợp 12 nền tảng, đa tài khoản, workspace, trợ lý AI, agent trình duyệt bản demo | Hoàn thành |
| Hoàn thiện gom web app | Làm trước tính năng AI: thêm web app bằng URL, chạy nền, kiểm soát thông báo, ngủ đông, thao tác cơ bản, tải xuống, xử lý lỗi, giao diện, khoá app và tuỳ chọn theo dịch vụ | Đã code, còn kiểm thử nhiều tài khoản thật |
| Tính năng AI | Agent chạy nền theo dõi group, bài viết; tự cải thiện từ phản hồi và thói quen; chatbox trả lời hiện dần và hiển thị Markdown | Đã code, còn kiểm thử trên Facebook thật |
| An toàn và mở rộng AI | Guardrail và agent trình duyệt bản sản phẩm; thêm nhà cung cấp AI bằng URL và API key | Tiếp theo |
| Mở rộng | Kết nối API cho Gmail, Outlook, Slack, Teams; các tính năng web app ưu tiên thấp | Dự kiến |
| Đánh giá | Đo tỷ lệ chặn của guardrail bằng bộ kịch bản tấn công, lấy số liệu cho báo cáo cuối; app làm MCP server (tuỳ chọn) | Dự kiến |

## 6. Tài liệu liên quan

- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md): các triển khai kỹ thuật, mốc thời gian và nhánh thực hiện.
- [CHANGE_LOG.md](CHANGE_LOG.md): các checkpoint đã code của toàn bộ repo.
- [Q&A.md](Q&A.md): giải đáp thắc mắc, lý do của các quyết định kỹ thuật.
- [archive/](archive/): tài liệu giai đoạn MVP.
