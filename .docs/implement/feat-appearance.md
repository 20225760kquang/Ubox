# feat/appearance

- **Branch:** `feat/appearance`
- **Bước trong bảng tổng:** 9
- **Mốc thời gian:** lên kế hoạch 2026-11-08 · bắt đầu 2026-11-08

## Mục tiêu

Chế độ tối, icon tuỳ chỉnh, kéo thả sắp xếp, quick switcher; lưu qua lần mở sau.

## Thiết kế

- `nativeTheme.themeSource` điều khiển `prefers-color-scheme`; CSS đổi bảng màu Tailwind ở một chỗ.
- Icon lưu dạng data URL trong `services.options`, chỉ nhận ảnh raster dưới 200 KB.
- Kéo thả HTML5 trên thanh bên ghi lại `position`; Ctrl+K mở quick switcher, tìm không phân biệt dấu.

## Kiểm thử

Unit test `moveTo`, `checkOptions`; smoke test đổi theme và kiểm tra lưu qua lần mở sau.

## Điều kiện hoàn thành

Các tính năng hoạt động và được lưu qua lần mở sau.
