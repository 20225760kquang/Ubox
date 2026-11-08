# feat/download-manager

- **Branch:** `feat/download-manager`
- **Bước trong bảng tổng:** 7
- **Mốc thời gian:** lên kế hoạch 2026-11-08 · bắt đầu 2026-11-08

## Mục tiêu

Tải file từ dịch vụ, xem tiến độ và vị trí lưu, chọn thư mục lưu.

## Thiết kế

- `will-download` trên từng session dẫn vào lớp `Downloads`; danh sách giữ trong bộ nhớ của lần chạy.
- Tên file được làm sạch và không ghi đè; có tuỳ chọn hỏi nơi lưu mỗi lần.
- Giao diện chỉ mở thư mục chứa file, không chạy file đã tải.

## Kiểm thử

Unit test `tests/downloads.test.ts`; smoke test tải file thật từ webview.

## Điều kiện hoàn thành

Tải file từ dịch vụ, xem được tiến độ và vị trí lưu.
