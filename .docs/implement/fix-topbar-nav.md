# fix/topbar-nav

- **Branch:** `fix/topbar-nav`
- **Bước trong bảng tổng:** 36
- **Mốc thời gian:** lên kế hoạch 2026-11-19 · bắt đầu 2026-11-19

## Mục tiêu

Theo phản hồi của người dùng: ô tìm kiếm đã bỏ nên cụm lùi/tiến/tải lại/trang chủ chuyển lên sát logo Ubox, không còn nằm giữa thanh trên.

Kèm theo, sửa phần sót từ `refactor/remove-inbox`: màn chat trống vẫn gợi ý hỏi về tin chưa đọc, mà agent không còn tool cho việc đó.

## Thiết kế

- Thanh trên chuyển từ lưới 3 cột sang flex:
  - logo;
  - cụm điều hướng (cách logo 12px);
  - các nút Services và Settings đẩy sang phải bằng `ml-auto`.
- Màn chat trống:
  - Lời giới thiệu nói về thao tác trên dịch vụ, theo dõi group hoặc bài viết, nhắc việc theo lịch.
  - Gợi ý mới: "Theo dõi group Facebook tôi hay xem", "Nhắc tôi nộp báo cáo lúc 9h sáng thứ Hai". Giữ gợi ý mở Facebook.

## Kiểm thử

- Unit test: 90 test đạt.
- Smoke test trên Electron thật, profile tạm: nút Back cách logo 12px, Settings cách mép phải 12px; đã xem ảnh chụp.

## Điều kiện hoàn thành

Cụm điều hướng nằm cạnh logo; màn chat trống không còn gợi ý tính năng đã gỡ.
