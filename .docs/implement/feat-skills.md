# feat/skills

- **Branch:** `feat/skills`
- **Bước trong bảng tổng:** 41
- **Mốc thời gian:** lên kế hoạch 2026-11-20 · bắt đầu 2026-11-20

## Mục tiêu

Đóng gói cách thao tác trên từng web app thành skill chạy được (không chỉ là markdown), để những lần sau agent không
phải dò trang từng bước; đo được token usage để so sánh có/không skill.

## Thiết kế

- Skill nằm trong `src/main/skills/<tên>/`, đóng gói cùng app, chỉ đọc: `SKILL.md` (front matter `name`, `recipe`,
  `description`; thân là danh sách action và tham số, đưa vào system prompt), `actions/<action>.json` (danh sách bước),
  `actions/*.js` (script chỉ đọc `async (args) => result`).
- Bước: `navigate`, `click` (tuỳ chọn `until`: bấm lại tối đa 3 lần nếu phần tử mong đợi chưa hiện, vì trang bỏ qua
  click khi đang tải code), `type`, `press`, `wait`, `waitGone`, `read` (chạy script, kết quả kết thúc action).
  Locator theo role + tên giống snapshot, nhiều mẫu (VI/EN), `*` là wildcard, ưu tiên tìm trong dialog trên cùng,
  `optional` cho hộp thoại có thể có hoặc không. Tham số `$tên` thay trong URL, text và tên locator.
- Click/gõ dùng sự kiện input thật như tool ref. Bước không khớp → dừng, trả snapshot để model làm tiếp bằng `browser_*`.
- Tool `skill_run(service, skill, action, args)`; kiểm tra recipe của dịch vụ khớp skill; URL chỉ trong tên miền dịch vụ.
- Agent không ghi được skill; JS chỉ do lập trình viên viết. Tự cập nhật skill khi DOM đổi để giai đoạn sau.
- `facebook-use`: `read_notifications` (script đọc `[role=listitem]` của trang thông báo), `create_post` (mở composer,
  chọn quyền riêng tư, chỉ đăng khi nút quyền riêng tư đã hiện đúng lựa chọn).
- Token usage: `RunOptions.onUsage` nhận `RunStats` (requests, input/output/total tokens từ `runContext.usage` của
  Agents SDK, số tool call, số ký tự tool trả về, thời gian), kể cả khi run lỗi hoặc dừng.
- Tracing: `UBOX_TRACE_DIR=<thư mục>` bật tracing của Agents SDK với exporter cục bộ (JSONL, mỗi span một dòng: từng
  lần gọi model kèm usage, từng tool call kèm input/output). Mặc định tắt vì chứa nội dung trang.
- Benchmark: `UBOX_BENCH=<config.json>` chạy từng task ở hai chế độ xen kẽ (không có `skill_run` và không có mục Skill
  trong prompt / đầy đủ), mỗi lần chạy có bước `reset` dọn trang (không tính), ghi `<config>.result.json` rồi thoát.

## Kiểm thử

- Unit test: nạp skill, JSON hợp lệ, script `read` tồn tại; từ chối skill sai tên thư mục.
- Locator của `create_post` kiểm trên trang thật qua CDP (đến trước bước Đăng): khớp hết, quyền "Chỉ mình tôi" được chọn.
- Benchmark 2026-11-20 trên tài khoản phụ (dịch vụ "Facebook 2"), model `zai-org/GLM-5.3-Flash`, 3 lần lặp, bản sao
  dữ liệu app (tắt Telegram bot và job):

| Task | Chế độ | Tokens TB | Requests | Tool calls | Ký tự tool | Thời gian TB | Đúng |
|---|---|---|---|---|---|---|---|
| read_notifications | no-skill | 12.662 (11.384–15.152) | 4,3 | 3,3 | 2.189 | 10,6 s | 3/3 |
| read_notifications | skill | 9.504 (9.424–9.610) | 3 | 2 | 1.726 | 9,5 s | 3/3 |
| create_post | no-skill | 83.508 | 15,7 | 14,7 | 11.948 | 54,9 s | 0/3 (không đăng) |
| create_post | skill | 203.169 | 24 | 23 | 20.230 | 203,8 s | 0/3 (không đăng) |

  - `read_notifications`: skill giảm ~25% token, ~31% request, chi phí ổn định hơn. Vòng 1 (trang chưa được dọn giữa
    các lần) no-skill có lần tốn 23,4k token và một lần hết 30 bước.
  - `create_post`: chưa đo được. Sau vòng 1, composer của tài khoản không mở được nữa (cả khi bấm tay qua CDP), nên
    cả hai chế độ đều không đăng (đúng điều kiện "không đặt được Chỉ mình tôi thì không đăng"). Chế độ skill tốn hơn vì
    model gọi lại skill đã dừng nhiều lần; đã thêm chỉ dẫn không gọi lại action đã dừng.

## Điều kiện hoàn thành

Cùng tác vụ Facebook, dùng skill tốn ít token và bước hơn rõ rệt mà vẫn đúng kết quả; có số liệu cho cả đọc và ghi.
