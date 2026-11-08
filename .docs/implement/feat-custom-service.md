# feat/custom-service

- **Branch:** `feat/custom-service`
- **Bước trong bảng tổng:** 2
- **Mốc thời gian:** lên kế hoạch 2026-11-08 · bắt đầu 2026-11-08

## Mục tiêu

Thêm web app bất kỳ bằng URL `https://`, có logo thay thế; agent không điều hướng ra ngoài tên miền của dịch vụ.

## Thiết kế

- Recipe `custom`, địa chỉ lưu trên service; logo thay thế là chữ cái đầu của tên.
- `sameSite` so tên miền đăng ký; `BrowserControl` từ chối điều hướng, đọc và thao tác khi trang ở ngoài tên miền, chỉ cho `browser_back`.

## Kiểm thử

Unit test `tests/recipes.test.ts` (URL hợp lệ, so tên miền, tên miền giả mạo).

## Điều kiện hoàn thành

Thêm được URL `https://` tuỳ ý, có logo thay thế; agent không điều hướng ra ngoài tên miền.
