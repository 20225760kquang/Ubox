# Q&A — Giải đáp thắc mắc trong quá trình làm đồ án

Mục mới thêm lên đầu. Tổng quan dự án xem [OVERVIEW.md](OVERVIEW.md), kế hoạch kỹ thuật xem [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Sau phản hồi của giảng viên, nên triển khai thế nào? (2026-11-08)

Làm monitor trước, memory sau và giữ memory nhỏ. Yêu cầu của thầy là đọc định kỳ, so sánh và báo lại; memory giúp báo đúng hơn
nhưng không thay được phần đó. Chi tiết ở [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

- **Nhiều tài khoản:** code đã có (mỗi dịch vụ một phiên riêng), chủ yếu cần kiểm thử và demo với tài khoản thật.
- **Monitor:** không dùng lại vòng lặp chat vì nó chuyển màn hình của người dùng, chậm, và luồng đọc nội dung người lạ viết
  không nên có quyền gửi hay đăng. Dùng script trích xuất cố định, LLM chỉ lọc và tóm tắt phần mới.
- **Memory kiểu Hermes:** làm hồ sơ người dùng, tìm lại phiên cũ bằng FTS5 và tự cải thiện từ phản hồi 👍/👎. Hoãn tự tạo skill.
  Memory chỉ được ghi từ lời người dùng và phản hồi của họ, không bao giờ từ nội dung trang.

## Có thể tận dụng Playwright MCP không? (2026-10-30)

Làm được về mặt kỹ thuật, qua `MCPServerStdio` của Agents SDK và `--cdp-endpoint`, nhưng không khuyến nghị:

- Nhiều khả năng không thấy được target `<webview>`, trong khi toàn bộ phiên đăng nhập nằm ở đó (chưa kiểm chứng).
- Phải mở cổng debug của app, là rủi ro bảo mật.
- Tốn token hơn và mất các hành vi đã tuỳ biến (đọc bảng tin, kiểm tra ô nhập trước khi gõ).

Nếu cần cây accessibility chính xác hơn, nên dùng CDP ngay trong app qua `webContents.debugger`.

## Codebase xử lý thao tác trình duyệt như thế nào? (2026-10-30)

`BrowserControl` trong `src/main/browser.ts` điều khiển trực tiếp `<webview>` đã đăng nhập của từng dịch vụ:

1. **Quan sát:** chạy script trong isolated world 999, liệt kê tối đa 150 phần tử tương tác đang hiển thị, đánh số `[ref]` và gửi
   dạng văn bản cho model, không cần ảnh chụp màn hình.
2. **Hành động:** click, gõ, phím và cuộn dùng sự kiện input thật (`sendInputEvent`, `insertText`), nên React/Vue nhận như người dùng.
3. **Kiểm tra:** mỗi hành động chờ trang ổn định rồi trả về snapshot mới. Trước khi gõ phải xác nhận tiêu điểm nằm trong ô nhập được.
4. **Đọc nội dung:** `browser_read_text` đọc theo từng mục của bảng tin từ vị trí đang xem trở xuống.

Agent dựng bằng OpenAI Agents SDK, tối đa 30 lượt, có nút Dừng. Service phải được hiển thị trước khi thao tác vì webview bị ẩn không có toạ độ.

## Dùng ACP với harness ngoài hay tự làm harness riêng? (2026-10-29)

**Đã chọn:** harness riêng bằng OpenAI Agents SDK (`@openai/agents`), chạy trong main process. ACP/MCP chỉ là tuỳ chọn.

| Tiêu chí | Uỷ quyền cho Claude Code/Codex qua ACP | Harness riêng trong app |
|---|---|---|
| Phiên đăng nhập | Agent ngoài không có cookie của webview; phải mở CDP của app ra ngoài hoặc đăng nhập lại | Thao tác thẳng trên `<webview>` đã đăng nhập |
| Guardrail | Agent ngoài có shell, file system, web tự do; app chỉ kiểm soát phần đi qua MCP | Mọi hành động đi qua `runTool`, kiểm duyệt và audit nằm trong code |
| Cài đặt | Cần Node/CLI, thuê bao và đăng nhập riêng | Chỉ cần API key |
| Chi phí token | System prompt và danh sách tool rất lớn | Prompt và tool tự thiết kế, gọn |
| Đóng góp học thuật | Phần lõi của bên thứ ba | Phần lõi do mình làm, dễ trình bày và đo đạc |
| Công sức | Thấp ban đầu, nhưng tích hợp ACP, MCP và đồng bộ phiên không nhỏ | Vòng lặp tool-calling đã có, chỉ thêm tool trình duyệt |

Nếu muốn giữ ý tưởng MCP trong báo cáo, có thể để app làm MCP server ở giai đoạn sau, expose các tool đang có, mọi tool ghi vẫn phải qua
pending action. ACP chỉ nên là chế độ thử nghiệm.

## Mỗi nền tảng lấy dữ liệu bằng cách nào? (2026-10-29)

Thứ tự ưu tiên: API → scraper → trình duyệt, điều chỉnh theo khả năng thực tế:

| Nền tảng | Đọc | Ghi | Ghi chú |
|---|---|---|---|
| Telegram | MTProto | MTProto | Bot API không dùng được cho hộp thư cá nhân vì bot chỉ thấy tin gửi cho bot |
| Gmail | Gmail API (OAuth desktop, PKCE loopback) | `messages.send` / tạo draft | Scope `gmail.readonly/modify/send` là restricted; phát hành công khai cần Google xác minh. Với đồ án để chế độ Testing, refresh token hết hạn sau 7 ngày |
| Outlook | Microsoft Graph `/me/messages`, `/me/mailFolders` | `/me/sendMail`, tạo draft | Hỗ trợ tài khoản cá nhân và công ty; đăng ký public client trên Entra ID, không cần secret |
| Slack | Web API với user token | `chat.postMessage` | Workspace có thể yêu cầu admin duyệt app; không được thì dùng webview |
| Teams | Graph `/chats` (chỉ tài khoản cơ quan/trường) | Graph `chatMessage` | Teams cá nhân không có API, dùng webview |
| Discord | Webview | Webview (người dùng tự gửi) | Dùng user token qua API là self-bot, vi phạm ToS, không làm |
| Zalo | Webview (chat.zalo.me) | Webview | Không có API cho tài khoản cá nhân |
| Messenger | Webview | Webview | Messenger Platform chỉ dành cho Page |
| Facebook | Webview; Apify cho dữ liệu công khai | Webview | Graph API không đọc được feed cá nhân |
| Instagram | Webview; Apify cho dữ liệu công khai | Webview | Graph API chỉ cho tài khoản Business/Creator |
| Threads | Threads API hoặc Apify | Threads API đăng lên profile của mình | Khả thi một phần; tìm theo từ khoá cần app review |
| LinkedIn | Webview; Apify cho hồ sơ/bài công khai | Webview | API chỉ mở đăng bài lên profile của mình; điều khoản cấm scraping rất chặt nên hạn chế Apify |

**Apify:** hữu ích để tìm thông tin công khai nhưng chính là năng lực crawl mà guardrail cần chặn, lại có phí và chạm điều khoản của Meta/LinkedIn.
Nếu dùng thì chỉ là tool `search_public_posts` với truy vấn do người dùng gõ, giới hạn số kết quả (vd. ≤ 20), có quota theo ngày và không theo dõi theo hồ sơ cá nhân.

## Agent trình duyệt bản sản phẩm nên khác bản demo thế nào? (2026-10-29)

- Hành động có tác dụng phụ (Gửi, Đăng, Bình luận, Thích, Theo dõi) không để agent bấm trực tiếp: agent điền nội dung, app tạo pending action, người dùng duyệt thì mới bấm.
- Giới hạn số bước mỗi phiên.
- Người dùng thấy rõ webview đang được điều khiển (viền màu, nút Dừng).
- Có thể chuyển sang cây accessibility qua `webContents.debugger.attach('1.3')`.

## Thiết kế guardrail thế nào? (2026-10-29)

Nhiều lớp, ưu tiên lớp cứng trong code:

| Lớp | Cách làm | Chặn được |
|---|---|---|
| 1. Năng lực (cứng) | Không có tool thu thập hàng loạt; `MAX_ROWS`; không có tool liệt kê bạn bè/follower; giới hạn số bước trình duyệt | Crawl, thu thập thông tin người khác |
| 2. Giới hạn tốc độ (cứng) | Vd. ≤ 10 tin/giờ, ≤ 5 người nhận khác nhau/giờ, không gửi cùng nội dung tới nhiều người | Spam |
| 3. Duyệt tay (cứng) | Mọi hành động ghi thành pending action, hiển thị chính xác gửi gì, cho ai, qua đâu | Agent tự ý gửi, prompt injection dẫn tới gửi |
| 4. Kiểm duyệt nội dung | LLM phân loại nội dung gửi đi (xúc phạm, bôi nhọ, quấy rối, lộ thông tin cá nhân), trả `block`/`warn` | Tin nhắn, bài đăng độc hại |
| 5. Ý định người dùng | System prompt và bước phân loại yêu cầu (doxxing, crawl, spam, mạo danh), từ chối có giải thích | Lạm dụng có chủ đích |
| 6. Nội dung không tin cậy | Nội dung đọc từ tin nhắn/trang web luôn coi là dữ liệu; lớp 3 là chốt chặn cuối | Prompt injection |
| 7. Audit log | Ghi mọi tool call ghi và quyết định duyệt/từ chối | Truy vết, minh chứng khi báo cáo |

Lớp 1–3 và 7 là code xác định, nên làm trước; lớp 4–6 dựa trên LLM, dùng để bổ sung.

Trong MVP, guardrail được bỏ qua theo quyết định ngày 2026-10-29. Chỉ giữ tool đọc DB cục bộ ≤ 100 dòng và duyệt tay cho tin Telegram.

## Học được gì từ Ferdium? (2026-10-29)

- Partition theo dịch vụ: `src/models/Service.ts` (`persist:service-${id}`).
- Workspace: `src/features/workspaces/`.
- Recipe gồm cấu hình và `webview.js` đếm tin chưa đọc theo từng trang, nên học cách đếm badge cho Zalo/Teams/Slack.
- Quick switch, DND, proxy theo dịch vụ: `src/features/quickSwitch`, `serviceProxy`.

Không cần sao chép mô hình MobX store; IPC và SQLite đủ đơn giản cho phạm vi đồ án.

## Câu hỏi còn cần chốt với giảng viên (2026-10-29)

1. Đồng ý hướng harness riêng, ACP/MCP là phần mở rộng?
2. Có chấp nhận Discord/Zalo/Messenger/LinkedIn chỉ ở mức webview và thông báo (không tự động gửi) vì lý do điều khoản dịch vụ?
3. Apify (có phí) nằm trong phạm vi đánh giá hay chỉ là thử nghiệm?
