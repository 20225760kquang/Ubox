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

Ubox **không giới hạn số lượng dịch vụ**: người dùng có thể thêm bất kỳ web app nào bằng cách cung cấp URL. Agent thao tác trên trình duyệt theo
đúng dịch vụ được chỉ định, nên việc thêm dịch vụ mới không cần tích hợp riêng cho từng nền tảng.

Ứng dụng có sẵn **12 nền tảng phổ biến** để thêm nhanh, đã kèm logo:

| Nhóm | Nền tảng |
|---|---|
| Mạng xã hội | Facebook, Threads, Instagram, LinkedIn |
| Email | Gmail, Outlook |
| Nhắn tin | Zalo, Messenger, Telegram, Discord, Teams, Slack |

Telegram kết nối qua giao thức MTProto. Các nền tảng còn lại và dịch vụ do người dùng thêm chạy dưới dạng web app nhúng trong ứng dụng.

## 3. Chức năng

### 3.1. Đã có trong code

| Nhóm | Chức năng | Ghi chú |
|---|---|---|
| Tổng hợp web app | Thêm dịch vụ từ 12 nền tảng có sẵn, đổi URL của dịch vụ | |
| | Sidebar logo kèm số chưa đọc, thanh điều hướng (lùi, tiến, tải lại, trang chủ) | Số chưa đọc phụ thuộc tiêu đề tab của trang |
| | Nhiều tài khoản trên cùng nền tảng, mỗi tài khoản một phiên riêng | Chưa kiểm thử với tài khoản thật |
| | Workspace nhóm dịch vụ theo ngữ cảnh | |
| | Bật/tắt dịch vụ, sắp xếp bằng nút lên/xuống | |
| Hộp thư | Hộp thư hợp nhất, tìm kiếm, phân loại ưu tiên, nhắc tin chưa trả lời | |
| Trợ lý AI | Chat tra cứu, soạn nháp, gửi Telegram sau khi người dùng duyệt | |
| | Thao tác trình duyệt trên web app đã đăng nhập | Bản demo, chưa có bước duyệt |
| | Chọn nhà cung cấp AI (OpenRouter, Together AI) | |

### 3.2. Sẽ làm

| Ưu tiên | Nhóm | Chức năng |
|---|---|---|
| Cao | Nghiệp vụ AI | Theo dõi tự động: đọc định kỳ thông báo, group và bài viết; báo phần thay đổi |
| Cao | Tổng hợp web app | Thêm web app bất kỳ bằng URL, ngoài 12 nền tảng có sẵn |
| Cao | Chạy nền | Khay hệ thống, chạy nền khi đóng cửa sổ, tự khởi động, chỉ cho một tiến trình app |
| Cao | Thông báo | Tắt thông báo và âm thanh theo dịch vụ và toàn app |
| Cao | Hiệu năng | Ngủ đông dịch vụ để tiết kiệm RAM |
| Cao | Thao tác | Phím tắt chuyển dịch vụ và workspace, menu chuột phải, tìm trong trang, thu phóng |
| Cao | Thao tác | Quản lý tải xuống, chọn thư mục lưu |
| Cao | Độ ổn định | Màn hình lỗi và tải lại khi dịch vụ crash |
| Trung bình | Nghiệp vụ AI | Memory: hiểu sở thích người dùng, cải thiện từ phản hồi |
| Trung bình | Giao diện | Chế độ tối cho giao diện và trang web, icon tuỳ chỉnh, kéo thả sắp xếp, quick switcher |
| Trung bình | Bảo mật | Khoá app bằng mật khẩu |
| Trung bình | Tuỳ biến dịch vụ | Kiểm tra chính tả, proxy và user agent theo từng dịch vụ |
| Trung bình | An toàn AI | Guardrail nhiều lớp: duyệt hành động trên trình duyệt, giới hạn tốc độ, kiểm duyệt nội dung, audit |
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
| Hoàn thiện gom web app | Làm trước tính năng AI: nhiều tài khoản với tài khoản thật, thêm web app bằng URL, chạy nền, kiểm soát thông báo, ngủ đông, thao tác cơ bản, tải xuống, xử lý lỗi; sau đó là giao diện, khoá app và tuỳ chọn theo dịch vụ | Dự kiến |
| Tính năng AI | Theo dõi tự động và memory theo phản hồi của giảng viên; guardrail và agent trình duyệt bản sản phẩm; thêm nhà cung cấp AI bằng URL và API key | Dự kiến |
| Mở rộng | Kết nối API cho Gmail, Outlook, Slack, Teams; các tính năng web app ưu tiên thấp | Dự kiến |
| Đánh giá | Đo tỷ lệ chặn của guardrail bằng bộ kịch bản tấn công, lấy số liệu cho báo cáo cuối; app làm MCP server (tuỳ chọn) | Dự kiến |

## 6. Tài liệu liên quan

- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md): các triển khai kỹ thuật, mốc thời gian và nhánh thực hiện.
- [CHANGE_LOG.md](CHANGE_LOG.md): các checkpoint đã code của toàn bộ repo.
- [Q&A.md](Q&A.md): giải đáp thắc mắc, lý do của các quyết định kỹ thuật.
- [archive/](archive/): tài liệu giai đoạn MVP.
