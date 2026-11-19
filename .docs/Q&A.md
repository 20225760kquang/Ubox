# Q&A — Giải đáp thắc mắc trong quá trình làm đồ án

Mục mới thêm lên đầu. Tổng quan dự án xem [OVERVIEW.md](OVERVIEW.md), kế hoạch kỹ thuật xem [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Vì sao Ubox không bắt được thông báo của Facebook, Instagram, Threads, Gmail nhúng trong app? (2026-11-19)

**Cách đang làm:** Ubox, giống Ferdium và Rambox, bọc `window.Notification` và `ServiceWorkerRegistration.showNotification` trong trang. Hook này chạy đúng khi trang tự gọi `new Notification(...)`.

**Vì sao không có thông báo:**
- Facebook, Instagram, Threads gửi thông báo qua **Web Push**: máy chủ đẩy tới service worker thông qua dịch vụ push của Chrome (FCM). Electron không có dịch vụ này (`push service not available`), nên các trang chỉ cập nhật số chưa đọc trên tiêu đề tab và không bao giờ gọi `Notification`.
- Gmail chỉ gọi `Notification` khi bật "Desktop notifications" trong cài đặt của Gmail.

**Các hướng đã cân nhắc:**

| Hướng | Cách làm | Nội dung | Độ tin cậy |
|---|---|---|---|
| A | Số chưa đọc trên tiêu đề tab tăng thì tạo mục "N thông báo mới" | Chỉ số lượng | Cao |
| B | Mở trang thông báo của dịch vụ bằng cửa sổ ẩn (đã có cho việc theo dõi) để đọc nội dung | Người gửi, nội dung | Trung bình, cần bộ đọc riêng cho từng nền tảng |
| C | Preload cho service worker (`registerPreloadScript`) | Ít, vì không có push nào tới | Thấp |
| D | Giả lập đăng ký Web Push với FCM | Đầy đủ | Rất thấp, API không chính thức |

**Quyết định:** người dùng chọn tạm bỏ tính năng này. Hộp thư và các phần đi kèm đã được gỡ ở `refactor/remove-inbox`. Khi làm lại, đề xuất đi theo A rồi B.

## Claude Code và Hermes Agent chạy 24/7 thế nào, Ubox cần gì để làm trợ lý chạy liên tục? (2026-11-17)

Đối chiếu mã nguồn và tài liệu Hermes Agent `48c7a09` (`cron/`, `gateway/`, `website/docs`) với tài liệu chính thức của Claude Code.

**Hai harness giữ agent chạy liên tục bằng cách nào**

| Cơ chế | Hermes Agent | Claude Code |
|---|---|---|
| Tiến trình luôn chạy | `hermes gateway` cài thành dịch vụ systemd/launchd, có `enable-linger` để sống sau khi đăng xuất | Không có daemon cục bộ; bản bền là routine trên cloud, Desktop task cần máy bật |
| Lịch | Mỗi 60 giây tick đọc `jobs.json`, có khoá chống chạy chồng; hỗ trợ một lần, `every 2h`, cron, ISO | `/loop` và cron chỉ sống trong phiên, hết hạn sau 7 ngày; `/schedule` tạo routine cron trên cloud |
| Lần chạy lỡ | Mỗi lần đến hạn chạy nhiều nhất một lần; lỡ thì chạy bù trong cửa sổ ân hạn, nhiều lần lỡ gộp làm một, lần bỏ qua có ghi lý do | Routine trên cloud không phụ thuộc máy |
| Theo dõi thay đổi | `monitor_script`/`monitor_url`: băm đầu ra, không đổi thì không gọi LLM; script-only job không tốn token; trả `[SILENT]` thì không gửi gì | Công cụ Monitor đẩy từng dòng output của lệnh nền về cho agent; hook theo sự kiện |
| Ngữ cảnh mỗi lần chạy | Job chạy phiên mới, prompt phải tự đủ; `/heartbeat` chạy lại trong cùng phiên khi rảnh | `/loop` chạy trong phiên hiện tại; `claude -p` chạy headless một lượt |
| Hành động nguy hiểm khi không có người | `approvals.cron_mode: deny` mặc định | Chế độ không tương tác dừng lệnh nền khi hết giờ; quyền theo cấu hình |
| Giám sát | Trạng thái từng job (`ok`, `error`, `delivery_failed`), `hermes cron status/doctor`, heartbeat của scheduler, OTLP | Danh sách tác vụ trong phiên, lịch sử routine |

**Kết luận cho Ubox**

1. Chạy 24/7 không nằm ở vòng lặp chat mà ở một tiến trình chủ luôn chạy, giữ lịch bền trong cơ sở dữ liệu. Với Ubox, tiến trình đó là main process Electron: đã có khay, chạy nền và tự khởi động (bước 3).
2. Ubox là app desktop nên chỉ chạy khi máy bật và không ngủ. Phải chạy bù khi app mở lại hoặc khi máy thức dậy (`powerMonitor` `resume`), và báo rõ khoảng thời gian đã lỡ. Chạy trên server thì 24/7 thật, nhưng phiên đăng nhập mạng xã hội phải rời máy người dùng, nên để sau đồ án.
3. Hai loại kích hoạt: theo **lịch** (đọc group, bài viết, trang thông báo) và theo **sự kiện** (tin mới từ Telegram MTProto hoặc thông báo webview đi qua `Registry`). Loại sự kiện phản hồi gần như tức thời và đã có sẵn đường dẫn.
4. Trước khi gọi LLM phải có cổng rẻ: trích xuất bằng script cố định, so với lần trước, không có gì mới thì im lặng. Lấy ý tưởng `monitor_script` và `[SILENT]` của Hermes.
5. Job chạy nền chỉ có quyền đọc. Nhắn tin thay người dùng chia ba mức: chỉ báo; soạn nháp và chờ duyệt (đã có `PendingStore`); tự gửi theo quy tắc người dùng đặt trước cho từng người hoặc từng nhóm, kèm audit log và thời gian huỷ. Mức ba thuộc bước 15 (guardrail), mặc định tắt, giống `cron_mode: deny`.
6. Cần màn hình giám sát: heartbeat của scheduler, lần chạy gần nhất, lỗi và lần lỡ của từng job.

Nguồn: [Claude Code: Run prompts on a schedule](https://code.claude.com/docs/en/scheduled-tasks),
[Claude Code: Routines](https://code.claude.com/docs/en/routines),
[Claude Code: Run programmatically](https://code.claude.com/docs/en/headless),
[Claude Code: Tools reference](https://code.claude.com/docs/en/tools-reference),
Hermes Agent `website/docs/developer-guide/cron-internals.md`, `guides/cron-script-only.md`, `user-guide/features/cron.md`, `heartbeat.md`, `loops.md`, `user-guide/security.md`, `cron/monitor.py`.

## Có tài liệu học Electron bằng tiếng Việt không? (2026-11-08)

Rất ít: tìm kiếm không thấy khoá học dạy hoàn toàn bằng tiếng Việt hay chuỗi bài về IPC và bảo mật. Có bài nhập môn
[Xây dựng Desktop app đơn giản với thư viện Electron](https://viblo.asia/p/xay-dung-desktop-app-don-gian-voi-thu-vien-electron-naQZRAwGKvx) trên Viblo.
Phần chuyên sâu nên đọc tài liệu chính thức tiếng Anh, có thể dùng công cụ dịch.

## Cần nắm kiến thức Desktop App nào và nên học khoá gì? (2026-11-08)

| Mức | Đơn vị kiến thức | Áp dụng trong Ubox |
|---|---|---|
| Bắt buộc | Mô hình tiến trình Electron: main, renderer, preload, utility | `src/main`, `src/renderer`, `src/preload` |
| Bắt buộc | IPC: `invoke`/`handle`, sự kiện, kiểm tra người gửi và dữ liệu | Các handler trong `src/main/index.ts` |
| Bắt buộc | Bảo mật: context isolation, sandbox, CSP, chặn điều hướng và popup | `Webviews.guard`, CSP trong `index.html` |
| Bắt buộc | Nhúng web: `<webview>`, `WebContentsView`, partition, session, cookie | `SocialView.tsx`, `connectors/social.ts` |
| Bắt buộc | Vòng đời app: cửa sổ, khay, một tiến trình, tự khởi động | `feat/background-app` |
| Bắt buộc | Tích hợp hệ điều hành: thông báo, menu, phím tắt, tải xuống | Bước 4, 6, 7 của plan |
| Bắt buộc | Lưu trữ cục bộ: SQLite, migration, `safeStorage` cho khoá bí mật | `src/main/db.ts`, `settings.ts` |
| Nên biết | Hiệu năng: bộ nhớ từng tiến trình, ngủ đông, throttling | `feat/service-hibernation` |
| Nên biết | Điều khiển trang: `webContents`, isolated world, input event, CDP | `src/main/browser.ts` |
| Nên biết | Đóng gói và phát hành: electron-builder, ký mã, auto-update, native module | `electron-builder.yml`, CI |
| Nên biết | Kiểm thử: unit, E2E Electron | `tests/` |
| Biết sau | Crash report, log, đa nền tảng | Khi chuẩn bị phát hành |

Lộ trình học: tài liệu Electron về process model và security, một khoá ngắn để nắm toàn cảnh, rồi đọc Ferdium theo từng tính năng sắp làm.

- [Electron: Process Model](https://www.electronjs.org/docs/latest/tutorial/process-model)
- [Electron: Security](https://www.electronjs.org/docs/latest/tutorial/security)
- [Electron: Context Isolation](https://www.electronjs.org/docs/latest/tutorial/context-isolation)
- [freeCodeCamp: Electron với React và TypeScript](https://www.freecodecamp.org/news/create-desktop-apps-with-electron-react-and-typescript/)
- [Frontend Masters: Electron v3](https://frontendmasters.com/courses/electron-v3/)

## So với Ferdium và Rambox, phần gom web app của Ubox còn thiếu gì? (2026-11-08)

Đối chiếu Ferdium `764f82f8` (mã nguồn), Rambox 3.1.2 (chuỗi giao diện trong bản cài, có thể gồm tính năng trả phí) và code nhánh `dev`.
Ký hiệu: ✅ có, ⚠️ một phần, ❌ chưa có, ? chưa xác minh.

| Ưu tiên | Tính năng | Ferdium | Rambox | Ubox |
|---|---|---|---|---|
| Đã đủ | Sidebar logo, badge, thanh điều hướng | ✅ | ✅ | ✅ |
| Đã đủ | Nhiều tài khoản, phiên riêng | ✅ | ✅ | ✅ |
| Đã đủ | Workspace | ✅ | ✅ | ✅ |
| Đã đủ | Bật/tắt dịch vụ | ✅ | ? | ✅ |
| Cao | Thêm web app tuỳ chỉnh bằng URL | ✅ | ✅ | ⚠️ chỉ đổi URL của 12 nền tảng |
| Cao | Khay hệ thống, chạy nền khi đóng cửa sổ | ✅ | ✅ | ❌ |
| Cao | Tắt thông báo/âm thanh theo dịch vụ và toàn app | ✅ | ✅ | ❌ |
| Cao | Ngủ đông dịch vụ để tiết kiệm RAM | ✅ | ✅ | ❌ mọi dịch vụ đang bật đều chạy |
| Cao | Phím tắt chuyển dịch vụ, workspace | ✅ | ✅ | ❌ |
| Cao | Menu chuột phải (sao chép, mở link, lưu ảnh) | ✅ | ? | ❌ |
| Cao | Tìm trong trang, thu phóng | ✅ | ✅ | ❌ |
| Cao | Quản lý tải xuống, chọn thư mục | ✅ | ✅ | ❌ |
| Cao | Màn hình lỗi và tải lại khi dịch vụ crash | ✅ | ? | ❌ |
| Cao | Tự khởi động, chỉ cho một tiến trình app | ✅ | ⚠️ tự khởi động có, còn lại ? | ❌ |
| Trung bình | Chế độ tối giao diện và trang web | ✅ | ✅ | ❌ |
| Trung bình | Khoá app bằng mật khẩu | ✅ | ✅ | ❌ |
| Trung bình | Kiểm tra chính tả | ✅ | ✅ | ❌ |
| Trung bình | Proxy theo dịch vụ | ✅ | ✅ | ⚠️ chỉ proxy chung cho AI và Telegram |
| Trung bình | User agent theo dịch vụ | ✅ | ✅ | ⚠️ cố định, có xử lý riêng Google |
| Trung bình | Quick switcher | ✅ | ✅ | ❌ |
| Trung bình | Icon tuỳ chỉnh | ✅ | ? | ❌ |
| Trung bình | Kéo thả sắp xếp | ✅ | ? | ⚠️ nút lên/xuống trong màn hình Dịch vụ |
| Thấp | Lịch không làm phiền | ✅ | ? | ❌ |
| Thấp | Chia đôi màn hình | ✅ | ✅ | ❌ |
| Thấp | Tiêm CSS/JS theo dịch vụ | ✅ | ✅ | ❌ |
| Thấp | Dịch trang | ✅ | ✅ | ❌ |
| Thấp | Đồng bộ, nhập cấu hình giữa các máy | ✅ | ✅ | ❌ |
| Thấp | Công việc (todo) | ✅ | ? | ❌ |
| Thấp | Nhiều tab trong một dịch vụ, tab tạm | ? | ✅ | ❌ |
| Thấp | Extension, chế độ tập trung, command palette | ? | ✅ | ❌ |

## Self-improvement của Hermes Agent nên áp dụng vào Ubox thế nào? (2026-11-08)

Đọc từ commit `48c7a09fd8` của `reference-repo/hermes-agent`. **Nên giữ vòng học của Hermes nhưng đổi nguồn học, thời điểm kích hoạt và cách ghi.**
Câu trả lời này thay cho ý "hoãn tự tạo skill" ở mục bên dưới: skill được làm dưới dạng playbook của từng watch.

Cách Hermes làm:

1. Sau lượt chat, cứ 10 lượt người dùng (memory) hoặc 10 vòng gọi tool (skill) thì sinh một agent nền phát lại hội thoại và hỏi có gì đáng lưu
   (`agent/background_review.py`, `agent/turn_context.py`, `agent/turn_finalizer.py`).
2. Agent nền chỉ được gọi tool memory, skill và đọc file (`_review_tool_whitelist`).
3. Memory gồm `MEMORY.md` (2.200 ký tự) và `USER.md` (1.375 ký tự), đưa vào prompt dạng ảnh chụp cố định đầu phiên (`tools/memory_tool.py`).
4. Skill là quy trình theo từng loại việc, được ưu tiên vá skill có sẵn và phải đọc trước khi ghi (`tools/skill_manager_tool.py`).
5. Curator lưu trữ skill lâu không dùng (`agent/curator.py`).

| Cơ chế Hermes | Ubox | Quyết định |
|---|---|---|
| Hai kho memory, giới hạn độ dài, ảnh chụp cố định | Bảng `memory_entries`: hồ sơ người dùng và ghi chú theo watch | Làm theo |
| Skill | Playbook từng watch: tiêu chí đúng chủ đề, cách trình bày báo cáo | Làm theo, đổi đơn vị |
| Quy tắc chỉ lưu điều có căn cứ, danh sách không lưu | Đưa vào prompt review | Làm theo |
| Danh sách tool cho agent nền | Review chỉ được đề xuất thay đổi memory | Làm theo |
| Kích hoạt theo số lượt chat | Kích hoạt khi đủ N phản hồi 👍/👎 hoặc người dùng sửa báo cáo | Đổi |
| Agent nền phát lại toàn bộ hội thoại, gồm kết quả tool | Chỉ đưa phản hồi và lời người dùng; không đưa nội dung trang | Đổi |
| `write_approval` mặc định tắt | Mặc định bật: thay đổi vào hàng chờ cho người dùng duyệt | Đổi |
| Cron `no_agent`, `wakeAgent: false` | Không có bài mới thì không gọi LLM | Làm theo |
| Tối ưu prompt cache, huỷ fork, Curator, plugin memory | Không cần ở quy mô đồ án | Bỏ |

Lý do đổi nguồn học: prompt review của Hermes cho phép lưu điều có căn cứ từ tool result, còn bộ quét chỉ là mẫu regex. Với Ubox, tool result là bài đăng của người lạ.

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
