# OVERVIEW — Ubox

Đồ án tốt nghiệp · 20225760 - Nguyễn Khắc Quang · Cập nhật: 2026-11-08

*Ubox là tên tạm thời từ 2026-10-30 (trước đó: Unify Inbox).*

## 1. Ubox là gì

Ubox là ứng dụng desktop gom các web app mạng xã hội, email và nhắn tin vào một giao diện, tương tự Ferdium hay Rambox, và có thêm một
**AI agent** làm trợ lý. Người làm việc trên nhiều nền tảng không phải mở từng ứng dụng để biết có gì cần xử lý.

Mục tiêu của agent:

- **Không bỏ lỡ:** phân loại mức ưu tiên, nhắc tin và thông báo quan trọng chưa xử lý.
- **Tự theo dõi:** định kỳ đọc thông báo và nội dung người dùng quan tâm, rồi báo lại khi có gì mới.
- **Làm thay khi được cho phép:** tìm thông tin, soạn và gửi email, trả lời tin nhắn.
- **An toàn:** hành động ghi (gửi, đăng, bình luận) do người dùng duyệt; chặn lạm dụng như crawl, spam, bôi nhọ, xâm phạm thông tin người khác.

## 2. Phạm vi

Ubox hỗ trợ **12 nền tảng**:

| Nhóm | Nền tảng |
|---|---|
| Mạng xã hội | Facebook, Threads, Instagram, LinkedIn |
| Email | Gmail, Outlook |
| Nhắn tin | Zalo, Messenger, Telegram, Discord, Teams, Slack |

Telegram kết nối qua giao thức MTProto. Các nền tảng còn lại hiện chạy dưới dạng web app nhúng trong ứng dụng.

## 3. Chức năng

| Nhóm | Chức năng | Trạng thái |
|---|---|---|
| Tổng hợp web app | Thêm dịch vụ, sidebar logo kèm số chưa đọc, thanh điều hướng | Đã có |
| | Nhiều tài khoản trên cùng nền tảng, mỗi tài khoản một phiên riêng | Đã có, chưa kiểm thử với tài khoản thật |
| | Workspace nhóm dịch vụ theo ngữ cảnh | Đã có |
| Hộp thư | Hộp thư hợp nhất, tìm kiếm, phân loại ưu tiên, nhắc tin chưa trả lời | Đã có |
| Trợ lý AI | Chat tra cứu, soạn nháp, gửi Telegram sau khi người dùng duyệt | Đã có |
| | Thao tác trình duyệt trên web app đã đăng nhập | Bản demo, chưa có bước duyệt |
| | Chọn nhà cung cấp AI (OpenRouter, Together AI) | Đã có |
| Theo dõi tự động | Đọc định kỳ thông báo, group và bài viết; báo phần thay đổi | Đang lên kế hoạch |
| Memory | Hiểu sở thích người dùng, cải thiện từ phản hồi | Đang lên kế hoạch |
| An toàn | Guardrail nhiều lớp: giới hạn tốc độ, kiểm duyệt nội dung, audit | Giai đoạn sau |

## 4. Kiến trúc

Ubox là ứng dụng Electron chạy hoàn toàn trên máy người dùng. Dữ liệu lưu cục bộ trong SQLite; chỉ nội dung cần xử lý mới được gửi tới nhà
cung cấp AI do người dùng cấu hình.

```mermaid
flowchart LR
  subgraph UI[Giao diện]
    A[Trợ lý AI]
    B[Hộp thư hợp nhất]
    C[Web app của từng dịch vụ]
  end
  subgraph Main[Tiến trình chính]
    D[Kết nối nền tảng]
    E[(SQLite)]
    F[Phân loại và nhắc việc]
    G[AI agent và công cụ]
  end
  C -- thông báo --> D
  D --> E --> F
  F --> B
  A <--> G
  G <--> E
  G -- điều khiển --> C
  G <--> H[Nhà cung cấp AI]
```

Công nghệ chính: Electron, React, Tailwind, SQLite (FTS5), OpenAI Agents SDK.

## 5. Lộ trình

| Giai đoạn | Nội dung | Trạng thái |
|---|---|---|
| MVP (báo cáo đợt 1) | Tổng hợp 12 nền tảng, đa tài khoản, workspace, trợ lý AI, agent trình duyệt bản demo | Hoàn thành |
| Theo dõi tự động và memory | Thực hiện phản hồi của giảng viên sau báo cáo đợt 1 | Đang thực hiện |
| Mở rộng và an toàn | Guardrail, thêm nhà cung cấp AI, kết nối API cho Gmail, Outlook, Slack, Teams, agent trình duyệt bản sản phẩm | Dự kiến |
| Đánh giá | Đo tỷ lệ chặn của guardrail bằng bộ kịch bản tấn công, lấy số liệu cho báo cáo cuối; app làm MCP server (tuỳ chọn) | Dự kiến |

## 6. Tài liệu liên quan

- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md): các triển khai kỹ thuật, mốc thời gian và nhánh thực hiện.
- [CHANGE_LOG.md](CHANGE_LOG.md): các checkpoint đã code của toàn bộ repo.
- [Q&A.md](Q&A.md): giải đáp thắc mắc, lý do của các quyết định kỹ thuật.
- [archive/](archive/): tài liệu giai đoạn MVP.
