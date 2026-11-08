# feat/service-options

- **Branch:** `feat/service-options`
- **Bước trong bảng tổng:** 11
- **Mốc thời gian:** lên kế hoạch 2026-11-08 · bắt đầu 2026-11-08

## Mục tiêu

Kiểm tra chính tả, proxy và user agent riêng cho từng dịch vụ.

## Thiết kế

- Cả ba áp dụng trên session `persist:service-<id>` nên không ảnh hưởng dịch vụ khác.
- Proxy được áp dụng xong rồi webview mới tải; proxy có mật khẩu chưa hỗ trợ.
- Từ sai chính tả có gợi ý và "Thêm vào từ điển" trong menu chuột phải.

## Kiểm thử

Unit test `checkOptions`; smoke test UA và proxy trên hai dịch vụ cùng lúc.

## Điều kiện hoàn thành

Cấu hình của dịch vụ này không ảnh hưởng dịch vụ khác.
