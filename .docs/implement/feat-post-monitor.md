# feat/post-monitor

- **Branch:** `feat/post-monitor`
- **Bước trong bảng tổng:** 13b (bổ sung bước 13)
- **Mốc thời gian:** lên kế hoạch 2026-11-08 · bắt đầu 2026-11-17

## Mục tiêu

Theo dõi bình luận và cảm xúc của một bài viết trong khoảng thời gian ngắn, báo phần thay đổi; tạo bằng chat hoặc một nút khi đang xem bài.

## Thiết kế

- Job loại `post`; mặc định 15 phút/lần trong 6 giờ (lựa chọn của người dùng), sửa được lịch và thời hạn. Mọi loại job có thêm thời hạn tự dừng (`expires_at`).
- `readPost` (cửa sổ ẩn): mở "Xem thêm bình luận" (chỉ các nút khớp toàn bộ nhãn kiểu "xem thêm/xem tất cả … bình luận", không bao giờ bấm Thích, Bình luận, Chia sẻ), đọc tổng cảm xúc từ nhãn "Tất cả cảm xúc"/"All reactions", số bình luận, và từng bình luận (phần tử bài viết lồng trong bài).
- Lần đầu ghi mốc; các lần sau chỉ báo khi có bình luận mới hoặc cảm xúc thay đổi rõ (từ 5 và từ 10% trở lên), bình luận mới được LLM không có tool tóm tắt (ý chính, thái độ, bình luận cần chú ý); lần cuối tổng kết so với mốc rồi tự tắt. Lượt đến hạn sau thời điểm kết thúc (app tắt) không chạy; độ giãn ngẫu nhiên không đẩy lượt cuối qua thời điểm kết thúc.
- Playbook và phản hồi 👍/👎 áp dụng cho job `post` như watch.
- Nút 👁 trên thanh trên: theo dõi bài đang xem với mặc định, chạy ngay để ghi mốc. Tool `manage_jobs` nhận `kind: "post"` và `duration`.

## Kiểm thử

- Unit test: `parseCount` (số đếm dạng 1,2K / 2,5 N / 1.234), job `post` (mốc, ngưỡng cảm xúc, chỉ tóm tắt bình luận mới, tổng kết khi hết hạn, bỏ lượt sau hạn, lỗi rõ khi không nhận ra bài).
- Smoke test Electron với trang mô phỏng DOM bài viết Facebook và LLM thật: mốc 1.200 cảm xúc / 3 bình luận (đã mở "Xem thêm bình luận"), không bấm Thích hay Viết bình luận, lần sau "+100 cảm xúc, +1 bình luận" kèm tóm tắt chỉ bình luận mới, không đổi thì im lặng, màn hình người dùng không đổi.
- Chưa thử trên bài Facebook thật: nhãn và cấu trúc DOM thật có thể khác.

## Điều kiện hoàn thành

Báo đúng cảm xúc và bình luận tăng thêm của một bài trong thời gian theo dõi, tự dừng và tổng kết.
