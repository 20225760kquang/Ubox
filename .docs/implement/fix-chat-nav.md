# fix/chat-nav

- **Branch:** `fix/chat-nav`
- **Bước trong bảng tổng:** 30
- **Mốc thời gian:** lên kế hoạch 2026-11-19 · bắt đầu 2026-11-19

## Mục tiêu

Bỏ nút "+ Cuộc trò chuyện mới" trong khu Trợ lý Ubox, vì mục **Chat** đã làm được việc này.

## Thiết kế

- Bấm **Chat** mở một cuộc trò chuyện mới, như "New chat" của Claude. Các phiên cũ mở từ danh sách "Gần đây".
- Khi một câu trả lời đang chạy, bấm Chat chỉ quay về phiên đó, để không mất phần đang stream.

## Kiểm thử

Smoke test trên Electron thật, đạt 3/3:
- Sidebar không còn nút.
- Bấm Chat sau khi đã chat thì mở phiên trống, phiên cũ vẫn nằm trong "Gần đây".
- Bấm Chat từ trang Model thì sang phiên trống.

## Điều kiện hoàn thành

Mở cuộc trò chuyện mới bằng mục Chat; không còn nút trùng chức năng.
