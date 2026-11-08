# feat/multi-account

- **Branch:** `feat/multi-account`
- **Bước trong bảng tổng:** 1
- **Mốc thời gian:** lên kế hoạch 2026-11-08 · bắt đầu 2026-11-08

## Mục tiêu

Mỗi dịch vụ một phiên riêng, dùng 2 tài khoản thật song song; popup đăng nhập mở được.

## Thiết kế

- Hạ tầng đã có: `persist:service-<id>`, thông báo tách theo service id.
- Sửa cảnh báo React của `allowpopups` (phải truyền chuỗi `"true"`).

## Kiểm thử

Kịch bản demo (cần tài khoản thật, chạy thủ công):
1. Dịch vụ & Workspace → thêm Facebook hai lần, đặt tên "FB cá nhân" và "FB CLB".
2. Đăng nhập mỗi dịch vụ một tài khoản; tải lại cả hai, kiểm tra không lẫn phiên.
3. Gửi tin tới từng tài khoản, kiểm tra thông báo trong Hộp thư đúng tên dịch vụ.
4. Chat với trợ lý: "đọc FB CLB", kiểm tra agent mở đúng dịch vụ.

## Điều kiện hoàn thành

2 tài khoản thật chạy song song, không lẫn phiên.
