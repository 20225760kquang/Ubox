# feat/download-toast

- **Branch:** `feat/download-toast`
- **Bước trong bảng tổng:** 33
- **Mốc thời gian:** lên kế hoạch 2026-11-19 · bắt đầu 2026-11-19

## Mục tiêu

Theo phản hồi của người dùng, học theo Rambox:

- Căn giữa cụm điều hướng và ô tìm kiếm trên thanh trên.
- Bỏ icon và màn Tải xuống. Thư mục lưu đặt trong Cài đặt; khi tải xong hiện thông báo kèm nút mở tệp và mở thư mục.

## Thiết kế

**Thanh trên**
- Lưới 3 cột `1fr | minmax(0, 40rem) | 1fr`: logo bên trái, cụm lùi/tiến/tải lại/trang chủ + ô tìm kiếm ở chính giữa, các icon bên phải sát mép.
- Không còn khoảng trống thừa bên phải như trước.

**Thông báo tải xuống** (`views/DownloadToasts.tsx`)
- Theo dõi sự kiện `downloads:changed`. Một tệp vừa chuyển sang **hoàn tất** hoặc **gián đoạn** thì hiện một thẻ ở góc trên bên phải, dưới thanh trên.
- Thẻ gồm tên tệp và dịch vụ, nút **Mở tệp**, **Mở thư mục** và **đóng**.
- Tự ẩn sau 10 giây; hiện tối đa 3 thẻ; có `aria-live` để trình đọc màn hình báo.
- Thêm icon `check` và `close` vào bộ icon SVG, không dùng ký tự thay icon.

**Main**
- Thêm IPC `downloads:open`, mở tệp bằng `shell.openPath`.
- Cả mở tệp và mở thư mục chỉ nhận **id** của tệp do chính trình quản lý tải xuống ghi lại, không nhận đường dẫn từ renderer.
- Bỏ các IPC chỉ màn Tải xuống cũ dùng: `downloads:list`, `downloads:cancel`, `downloads:clear`.

**Cài đặt**
- Giữ "Thư mục tải xuống" (nút Chọn) và "Luôn hỏi nơi lưu khi tải tệp", vốn đã có từ `feat/download-manager`.

## Kiểm thử

- **Unit test:** 113 test đạt. Bộ dò thiết kế trên các file đã đổi: không có phát hiện.
- **Smoke test** trên Electron thật, profile tạm, đạt 4/4:
  - Thanh trên có 3 cột, cụm giữa lệch tâm 0px, icon cách mép phải 12px, không còn nút Tải xuống.
  - Một dịch vụ tải `example-page.html`: tệp nằm đúng thư mục đặt trong Cài đặt, thẻ "Download complete" hiện tên tệp, dịch vụ, Open file, Open folder.
  - Thẻ đóng được.
  - Cài đặt vẫn có ô thư mục tải xuống.
- **Chưa kiểm:** bấm Mở tệp và Mở thư mục, vì sẽ mở ứng dụng thật trên máy.

## Điều kiện hoàn thành

Thanh trên cân đối, không còn màn Tải xuống; tải xong là thấy thông báo và mở được tệp hoặc thư mục ngay.
