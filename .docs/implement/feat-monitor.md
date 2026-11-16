# feat/monitor

- **Branch:** `feat/monitor`
- **Bước trong bảng tổng:** 13
- **Mốc thời gian:** lên kế hoạch 2026-11-08 · bắt đầu 2026-11-17

## Mục tiêu

Agent chạy nền liên tục khi Ubox chạy: theo dõi trang theo lịch, giao việc theo lịch, xử lý ngay khi có tin mới; báo cáo và giám sát được.

## Thiết kế

Port từ Hermes Agent (MIT, `cron/jobs.py`, `cron/scheduler*.py`, `cron/monitor.py`), giữ nguyên các quy tắc đã kiểm chứng:

- **Lịch** (`agent/schedule.ts`): `every 2h`, `30m` (lặp), `in 30m` (một lần), `every monday 9am`, `weekdays at 9am`, cron 5 trường, thời điểm ISO; giờ địa phương.
- **Bộ lập lịch** (`agent/scheduler.ts`): tick 60 giây và khi máy thức dậy; đặt lịch lần sau trước khi chạy (mỗi lần đến hạn chạy tối đa một lần); lỡ nhiều lần do app tắt thì gộp thành một lần chạy bù, có ghi chú; chạy lần lượt từng job; watch giãn ngẫu nhiên tối đa 3 phút.
- **Ba loại job**:
  - `watch`: đọc trang bằng cửa sổ ẩn (`feat/background-reader`), chỉ giữ bài chưa báo (`observed`), không có gì mới thì không gọi LLM; LLM không có tool, chỉ lọc theo chủ đề và tóm tắt.
  - `prompt`: chạy agent theo lịch với hướng dẫn chạy nền (chuyển thể `_CRON_HINT` của Hermes).
  - `event`: chạy agent khi có tin hoặc thông báo mới khớp nền tảng và từ khoá, gom tin trong 30 giây.
- **Quyền khi chạy nền**: chỉ tool đọc hộp thư, soạn nháp và `send_message` (chỉ tạo đề xuất, người dùng phải duyệt); không có tool trình duyệt, không tạo job. Tương ứng `approvals.cron_mode: deny` của Hermes.
- **Báo cáo**: `[SILENT]` thì không gửi gì; có nội dung thì lưu `job_runs` và hiện thông báo hệ thống (tôn trọng chế độ tắt thông báo); lỗi chỉ thông báo lần đầu của chuỗi lỗi.
- **Trạng thái**: `ok`, `silent`, `no_change`, `error`; giữ 50 lần chạy gần nhất mỗi job.
- **Quản lý**: tool chat `manage_jobs` (một tool nhiều action như `cronjob_manage`), màn hình "Tự động" có nhịp sống của bộ lập lịch, lần tới, lần gần nhất, lỗi, lịch sử báo cáo.
- Xoá dịch vụ thì xoá các watch của nó và dữ liệu đã quan sát.

## Kiểm thử

- Unit test: `tests/schedule.test.ts` (định dạng lịch, cron, cửa sổ chạy bù), `tests/scheduler.test.ts` (chỉ báo bài mới, không gọi LLM khi không có gì mới, lỗi không đánh dấu đã đọc, chạy bù, `[SILENT]`, job một lần, gom sự kiện), `tests/tools.test.ts` (`manage_jobs`).
- Smoke test Electron với trang feed cục bộ và LLM thật: tick chạy watch qua cửa sổ ẩn mà không đổi màn hình, chỉ báo bài đúng chủ đề, lần 2 `no_change`, lần 3 chỉ báo bài mới; job prompt chạy bù gộp 6 lần; trang đăng nhập báo lỗi; job sự kiện chạy khi có thông báo khớp từ khoá.
- Chưa thử trên group Facebook thật.

## Điều kiện hoàn thành

Chạy theo lịch, lần 2 chỉ báo bài mới; chạy bù khi app mở lại; job sự kiện xử lý tin mới; báo cáo và lỗi xem được trong màn hình Tự động. Chưa làm: báo số reaction/comment tăng thêm của một bài.
