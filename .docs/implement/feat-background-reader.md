# feat/background-reader

- **Branch:** `feat/background-reader`
- **Bước trong bảng tổng:** 12
- **Mốc thời gian:** lên kế hoạch 2026-11-08 · bắt đầu 2026-11-17

## Mục tiêu

Đọc trang của một dịch vụ trong nền, dùng chung phiên đăng nhập, không chuyển màn hình của người dùng.

## Thiết kế

- `Webviews.readerWindow`: `BrowserWindow` ẩn cùng partition với dịch vụ, sandbox, tắt `backgroundThrottling`, tắt tiếng, chặn popup; không được phát thông báo.
- `readPage`: tải URL, phát hiện trang đăng nhập/xác minh thì báo lỗi (không tự vượt), cuộn 5 lần và thu từng mục của feed (mẫu ARIA feed), trang không có feed trả về văn bản chính. Chỉ đọc, không bấm, không gõ.
- `itemKey`: định danh ổn định của một bài qua các lần đọc, bỏ dòng ngắn (thời gian, số reaction) và chữ số.

## Kiểm thử

Unit test `tests/reader.test.ts`; smoke test Electron đọc trang feed cục bộ qua cửa sổ ẩn. Chưa thử trên group Facebook thật.

## Điều kiện hoàn thành

Đọc đúng các bài mới nhất của một group thật mà không chuyển màn hình.
