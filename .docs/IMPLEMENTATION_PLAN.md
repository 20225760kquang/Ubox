# IMPLEMENTATION PLAN — Ubox Desktop App

Cập nhật ngày : 19/11/2026

Kế hoạch sau phản hồi của giảng viên hướng dẫn cho bản MVP. Bối cảnh chung xem [OVERVIEW.md](OVERVIEW.md),
tài liệu giai đoạn MVP nằm trong [archive/](archive/), nhật ký triển khai ghi ở [CHANGE_LOG.md](CHANGE_LOG.md).

## 1. Phản hồi của giảng viên

1. Truy cập **nhiều hơn một tài khoản** trên cùng một ứng dụng.
2. AI hiện chỉ hoạt động khi người dùng chat. Nghiệp vụ chính mong muốn: agent **tự động đọc** thông báo và nội dung
   trên các nền tảng người dùng quan tâm, rồi **nhắc nhở và báo lại**.

**Case study:** người dùng quan tâm một group public trên Facebook và muốn theo dõi các bài về một chủ đề. Mỗi ngày agent
đọc group n lần và báo cáo. Với bài viết người dùng chỉ định, agent theo dõi cách các thành viên react và comment.

**Thứ tự ưu tiên:** hoàn thiện tính năng gom web app trước (quyết định 2026-11-08), rồi mới bổ sung tính năng AI. Trong nhóm AI,
monitor là nghiệp vụ chính nên làm trước; memory giúp báo cáo sát nhu cầu hơn, làm sau và giữ phạm vi nhỏ.

## 2. Nhiều tài khoản

Code đã có: mỗi dịch vụ dùng một phiên riêng (`persist:service-<id>`), thông báo tách theo service id. Mới kiểm thử agent
chọn đúng dịch vụ với 2 trang Wikipedia, **chưa kiểm thử với 2 tài khoản thật**.

Việc cần làm:

- [x] Sửa cảnh báo `allowpopups` trong `SocialView.tsx` (đổi thành `allowpopups="true"`); kiểm tra popup đăng nhập mở được.
- [ ] Đăng nhập 2 tài khoản Facebook hoặc Gmail thật, đặt tên phân biệt (vd. "FB cá nhân", "FB CLB").
- [ ] Kiểm tra: phiên không lẫn nhau, thông báo đúng tài khoản, agent chọn đúng tài khoản theo tên.
- [x] Chuẩn bị kịch bản demo cho giảng viên.

## 3. Monitor tự động

### 3.1. Vì sao không dùng lại vòng lặp chat

- `BrowserControl.open` luôn chuyển màn hình sang dịch vụ đang thao tác, sẽ làm gián đoạn người dùng khi chạy nền.
- Đọc Facebook bằng agent mất 33–260 giây mỗi lần và từng chệch hướng (gõ nhầm trên Messenger).
- Nội dung group public do người lạ viết (rủi ro prompt injection), nên luồng đọc nền **không được có công cụ gửi hay đăng**.

### 3.2. Pipeline

```
Lịch n lần/ngày → cửa sổ ẩn dùng chung phiên đăng nhập → script trích xuất cố định
→ so với SQLite → LLM lọc theo chủ đề và tóm tắt phần MỚI → báo cáo + thông báo
```

LLM chỉ tham gia ở bước cuối, chỉ nhận văn bản đã trích xuất và không có tool.

### 3.3. Thành phần

| Thành phần | Cách làm | Tận dụng |
|---|---|---|
| Lịch chạy | Timer kiểm tra mỗi phút, chạy bù lần lỡ khi mở lại app, giãn ngẫu nhiên vài phút | Mẫu của `reminders.ts` |
| Đọc nền | `BrowserWindow` ẩn cùng partition với dịch vụ, tải URL của watch rồi đóng | `partitionFor` |
| Chạy khi đóng cửa sổ | Khay hệ thống, chạy nền, tự khởi động (đã có từ bước 3); người dùng để máy và Ubox chạy liên tục | `feat/background-app` |
| Trích xuất | Script theo loại watch: cuộn, mở "Xem thêm", lấy bài/comment; không gõ và không bấm nút tương tác | `READER` trong `browser.ts` |
| Báo cáo | Lưu lịch sử lần chạy của từng job, hiện thông báo hệ thống; `[SILENT]` thì không báo | Mẫu `[SILENT]` của Hermes |
| Tạo watch | Tool chat `manage_jobs` (một tool nhiều action như `cronjob_manage` của Hermes); màn hình Tự động | `tools.ts` |
| Quản lý | Màn hình danh sách watch: bật/tắt, sửa chủ đề và lịch, xem lần chạy gần nhất và lỗi | |

Ba loại watch:

- `notifications`: đọc trang thông báo của dịch vụ, bổ sung cho việc chỉ bắt thông báo do trang tự phát.
- `group`: đọc bài mới theo thứ tự thời gian, lọc theo chủ đề.
- `post`: đọc reaction và toàn bộ comment của một bài, báo phần thay đổi.

### 3.4. Dữ liệu

```sql
watches(id, service_id, kind, url, topic, times_per_day, enabled, last_run_at, last_error)
observed_posts(watch_id, post_key, author, text, url, reactions, comments, first_seen, last_seen)
observed_comments(post_key, comment_key, author, text, first_seen)
```

`post_key` lấy từ permalink, nếu không có thì băm tác giả + nội dung. Xoá service thì xoá watch và dữ liệu liên quan.

### 3.5. Luồng case study

1. Người dùng chat: "Theo dõi group X, chủ đề học bổng, 3 lần/ngày".
2. Mỗi lần chạy, app đọc bài mới; chỉ bài đúng chủ đề mới vào báo cáo.
3. Người dùng bấm "Theo dõi bài này", hệ thống tạo watch loại `post`.
4. Các lần sau báo phần thay đổi, vd. "+12 reaction, +5 comment, đa số hỏi về hạn nộp, 1 comment phản đối".

## 4. Memory (lấy ý tưởng từ Hermes Agent, thu hẹp)

| Hermes Agent | Ubox | Quyết định |
|---|---|---|
| Hồ sơ người dùng | Bảng ngắn về sở thích, đưa vào prompt; người dùng xem và sửa được | Làm |
| Nhớ theo phiên (FTS5) | Thêm báo cáo và chat vào tìm kiếm FTS5 | Làm |
| Tự cải thiện | 👍/👎 kèm lý do trên báo cáo; đủ 5 phản hồi thì LLM đề xuất tiêu chí (playbook) của từng job, người dùng duyệt | Đã làm, điểm nhấn của đồ án |
| Tự tạo skill | Agent tự viết quy trình | Hoãn |
| Học từ hành vi (bổ sung 2026-11-17) | Ghi metadata trang hay xem, cuộc trò chuyện hay mở/trả lời; LLM rút sở thích, tự áp dụng, xem/sửa/xoá được | Đã làm |

**Quy tắc bắt buộc:** memory chỉ được ghi từ lời người dùng và phản hồi của họ, không bao giờ từ nội dung trang, để một bài
đăng độc hại không thể cài chỉ dẫn lâu dài. Tiêu chí do LLM gộp phải hiển thị và sửa được.

**Đánh giá:** so độ chính xác của bộ lọc chủ đề trước và sau khi có phản hồi, trên cùng một tập bài đã gán nhãn.

## 5. Thứ tự triển khai

Kế hoạch lập ngày 2026-11-08. Mỗi việc làm trên branch riêng tách từ `dev`. Điền ngày bắt đầu và hoàn thành khi thực hiện, thêm link
tới `implement/<branch>.md` khi tạo branch; hạn chót chưa chốt.

| # | Giai đoạn | Việc | Nhánh | Lên kế hoạch | Bắt đầu | Hoàn thành | Điều kiện hoàn thành |
|---|---|---|---|---|---|---|---|
| 1 | Web app: ưu tiên cao | Demo nhiều tài khoản (mục 2) | [`feat/multi-account`](implement/feat-multi-account.md) | 2026-11-08 | 2026-11-08 | Đã merge, chờ kiểm thử 2 tài khoản thật | 2 tài khoản thật chạy song song, không lẫn phiên |
| 2 | Web app: ưu tiên cao | Thêm web app bất kỳ bằng URL; giới hạn agent trong tên miền của dịch vụ | [`feat/custom-service`](implement/feat-custom-service.md) | 2026-11-08 | 2026-11-08 | 2026-11-08 | Thêm được URL `https://` tuỳ ý, có logo thay thế; agent không điều hướng ra ngoài tên miền |
| 3 | Web app: ưu tiên cao | Khay hệ thống, chạy nền, tự khởi động, một tiến trình | [`feat/background-app`](implement/feat-background-app.md) | 2026-11-08 | 2026-11-08 | 2026-11-08 | Đóng cửa sổ app vẫn chạy; mở lần hai chỉ hiện cửa sổ cũ |
| 4 | Web app: ưu tiên cao | Tắt thông báo và âm thanh theo dịch vụ và toàn app | [`feat/notification-controls`](implement/feat-notification-controls.md) | 2026-11-08 | 2026-11-08 | 2026-11-08 | Dịch vụ bị tắt không phát thông báo hay âm thanh |
| 5 | Web app: ưu tiên cao | Ngủ đông dịch vụ | [`feat/service-hibernation`](implement/feat-service-hibernation.md) | 2026-11-08 | 2026-11-08 | 2026-11-08 | RAM giảm khi ngủ đông, mở lại không mất đăng nhập, agent đánh thức được dịch vụ |
| 6 | Web app: ưu tiên cao | Phím tắt, menu chuột phải, tìm trong trang, thu phóng | [`feat/app-controls`](implement/feat-app-controls.md) | 2026-11-08 | 2026-11-08 | 2026-11-08 | Các thao tác hoạt động trên mọi webview |
| 7 | Web app: ưu tiên cao | Quản lý tải xuống, chọn thư mục lưu | [`feat/download-manager`](implement/feat-download-manager.md) | 2026-11-08 | 2026-11-08 | 2026-11-08 | Tải file từ dịch vụ, xem được tiến độ và vị trí lưu |
| 8 | Web app: ưu tiên cao | Màn hình lỗi và tải lại khi dịch vụ crash | [`feat/service-recovery`](implement/feat-service-recovery.md) | 2026-11-08 | 2026-11-08 | 2026-11-08 | Webview crash hiện lỗi và tải lại được |
| 9 | Web app: trung bình | Chế độ tối, icon tuỳ chỉnh, kéo thả, quick switcher | [`feat/appearance`](implement/feat-appearance.md) | 2026-11-08 | 2026-11-08 | 2026-11-08 | Các tính năng hoạt động và được lưu qua lần mở sau |
| 10 | Web app: trung bình | Khoá app bằng mật khẩu | [`feat/app-lock`](implement/feat-app-lock.md) | 2026-11-08 | 2026-11-08 | 2026-11-08 | App khoá giao diện và webview đến khi nhập đúng mật khẩu |
| 11 | Web app: trung bình | Kiểm tra chính tả, proxy và user agent theo dịch vụ | [`feat/service-options`](implement/feat-service-options.md) | 2026-11-08 | 2026-11-08 | 2026-11-08 | Cấu hình của dịch vụ này không ảnh hưởng dịch vụ khác |
| 12 | AI | Làm thử cửa sổ ẩn + trích xuất group | [`feat/background-reader`](implement/feat-background-reader.md) | 2026-11-08 | 2026-11-17 | Đã merge, chờ thử group Facebook thật | Đọc đúng các bài mới nhất của một group thật mà không chuyển màn hình |
| 13 | AI | Agent chạy nền kiểu Hermes: lịch, chạy bù, theo dõi trang, nhiệm vụ theo lịch, xử lý ngay khi có tin mới, báo cáo, giám sát | [`feat/monitor`](implement/feat-monitor.md) | 2026-11-08 | 2026-11-17 | 2026-11-17 (theo dõi bài ở bước 21) | Chạy theo lịch, lần 2 chỉ báo bài mới; chạy bù khi app mở lại; job sự kiện xử lý tin mới; báo đúng reaction/comment tăng thêm |
| 14 | AI | Memory và phản hồi | [`feat/agent-memory`](implement/feat-agent-memory.md) | 2026-11-08 | 2026-11-17 | 2026-11-17 | Có số liệu độ chính xác trước/sau |
| 15 | AI | Guardrail nhiều lớp, duyệt hành động trên trình duyệt; tự gửi tin theo quy tắc người dùng đặt trước (mặc định tắt) | `feat/guardrail` | 2026-11-08 | Chưa | Chưa | Hành động ghi của agent phải được duyệt; có audit log |
| 16 | AI | Thêm nhà cung cấp LLM bất kỳ bằng base URL và API key (chuẩn OpenAI-compatible) | `feat/custom-llm-provider` | 2026-11-08 | Chưa | Chưa | Thêm được nhà cung cấp mới, chat và tool calling chạy được; key lưu mã hoá và chỉ gửi tới URL của nhà cung cấp đó; URL phải là `https://`, trừ localhost |
| 17 | Web app: ưu tiên thấp | Lịch không làm phiền | `feat/scheduled-dnd` | 2026-11-08 | Chưa | Chưa | Thông báo tắt đúng khung giờ |
| 18 | Web app: ưu tiên thấp | Chia đôi màn hình, nhiều tab, command palette, chế độ tập trung | `feat/workspace-layout` | 2026-11-08 | Chưa | Chưa | Các chế độ hoạt động và thoát được về bố cục thường |
| 19 | Web app: ưu tiên thấp | Tiêm CSS/JS, extension, dịch trang | `feat/service-customization` | 2026-11-08 | Chưa | Chưa | Tuỳ biến chỉ áp dụng cho dịch vụ được chọn |
| 20 | Web app: ưu tiên thấp | Đồng bộ và nhập cấu hình, công việc (todo) | `feat/config-sync` | 2026-11-08 | Chưa | Chưa | Khôi phục được cấu hình trên máy khác, không chứa khoá bí mật |
| 21 | AI | Theo dõi bình luận và cảm xúc của một bài trong thời gian ngắn; nút "Theo dõi bài này" | [`feat/post-monitor`](implement/feat-post-monitor.md) | 2026-11-17 | 2026-11-17 | Đã merge, chờ thử bài Facebook thật | Báo đúng cảm xúc và bình luận tăng thêm trong thời gian theo dõi, tự dừng và tổng kết |
| 22 | AI | Tự cải thiện từ thói quen dùng app (chỉ metadata): sở thích tự áp dụng, gợi ý theo dõi | [`feat/behavior-learning`](implement/feat-behavior-learning.md) | 2026-11-17 | 2026-11-17 | 2026-11-17 | Sở thích học được xem, sửa, xoá được và được dùng khi phân loại, lọc, gợi ý |
| 23 | AI | Chatbox: trả lời hiện dần, hiển thị Markdown, bố cục kiểu Hermes WebUI | [`feat/chat-ui`](implement/feat-chat-ui.md) | 2026-11-18 | 2026-11-18 | 2026-11-18 | Câu trả lời hiện dần, Markdown hiển thị đúng ở chế độ sáng và tối, Dừng không lưu câu trả lời dở |
| 24 | AI | Sửa bảng Markdown bị vỡ khi ô có dấu gạch dưới | [`fix/chat-markdown`](implement/fix-chat-markdown.md) | 2026-11-18 | 2026-11-18 | 2026-11-18 | Bảng có chữ dạng `snake_case` hiển thị liền một bảng khi đang stream và sau khi xong |
| 25 | AI | Ô nhập kiểu Claude: dán ảnh, chọn model và mức suy luận | [`feat/chat-composer`](implement/feat-chat-composer.md) | 2026-11-18 | 2026-11-18 | 2026-11-18 | Dán ảnh hỏi được agent; đổi model, mức suy luận tại ô nhập và được lưu |
| 26 | AI | Quản lý phiên chat: tự đặt tên, đổi tên, 15 phiên gần nhất, "Xem tất cả" | [`feat/chat-sessions`](implement/feat-chat-sessions.md) | 2026-11-18 | 2026-11-18 | 2026-11-18 | Phiên mới tự có tên không làm chậm câu trả lời; đổi tên được; xem và tìm được mọi phiên cũ |
| 27 | AI | Chỉnh chatbox: thông báo dừng trong hội thoại, chọn model trong Cài đặt có tìm kiếm | [`fix/chat-ux`](implement/fix-chat-ux.md) | 2026-11-18 | 2026-11-18 | 2026-11-18 | Thông báo dừng được lưu trong hội thoại; ô nhập chỉ đổi mức suy luận; chọn được mọi model chat hoặc gõ tay |
| 28 | AI | Kênh Telegram: chat với agent qua bot, nhận báo cáo và duyệt tin gửi từ điện thoại | [`feat/telegram-bot`](implement/feat-telegram-bot.md) | 2026-11-19 | 2026-11-19 | Đã merge, chờ thử với bot thật | Nhập token và user ID thì chat được qua Telegram, nhận báo cáo, duyệt được tin gửi |
| 29 | AI | Khu Trợ lý Ubox: Chat, Kênh, Model, Bộ nhớ, Cron; báo kết quả Cron về phiên chat hoặc Telegram | [`feat/agent-hub`](implement/feat-agent-hub.md) | 2026-11-19 | 2026-11-19 | 2026-11-19 | Cấu hình trợ lý nằm trong khu Trợ lý, Cài đặt chỉ còn phần chung; báo cáo về đúng nơi đã chọn |
| 30 | AI | Mục Chat mở cuộc trò chuyện mới, bỏ nút trùng | [`fix/chat-nav`](implement/fix-chat-nav.md) | 2026-11-19 | 2026-11-19 | 2026-11-19 | Bấm Chat mở phiên mới, không còn nút "+ Cuộc trò chuyện mới" |
| 31 | Web app | Giao diện tiếng Anh làm mặc định, chọn ngôn ngữ trong Cài đặt | [`feat/i18n-en`](implement/feat-i18n-en.md) | 2026-11-19 | 2026-11-19 | 2026-11-19 | App mở bằng tiếng Anh, đổi được sang tiếng Việt ngay; báo cáo agent theo ngôn ngữ đã chọn |
| 32 | Web app | Gọn điều hướng kiểu Rambox: menu chuột phải cho dịch vụ, workspace trên thanh bên, thanh trên ít nút hơn, bỏ chú thích | [`feat/rail-ux`](implement/feat-rail-ux.md) | 2026-11-19 | 2026-11-19 | 2026-11-19 | Quản lý dịch vụ bằng chuột phải, chọn và tạo workspace trên thanh bên, thanh trên không còn nút trùng |
| 33 | Web app | Căn giữa thanh trên; thông báo tải xong thay cho màn Tải xuống | [`feat/download-toast`](implement/feat-download-toast.md) | 2026-11-19 | 2026-11-19 | 2026-11-19 | Thanh trên cân đối; tải xong có thông báo mở được tệp hoặc thư mục |
| 34 | Web app | Bỏ màn Accounts và đăng nhập Telegram MTProto; logo Google cho workspace | [`feat/accounts-cleanup`](implement/feat-accounts-cleanup.md) | 2026-11-19 | 2026-11-19 | 2026-11-19 | Không còn màn nhập thông tin đăng nhập; workspace Google có logo đúng |
| 35 | Web app | Tạm bỏ bắt thông báo: gỡ Hộp thư, phân loại, nhắc tin, MTProto, duyệt gửi, WhatsApp | [`refactor/remove-inbox`](implement/refactor-remove-inbox.md) | 2026-11-19 | 2026-11-19 | 2026-11-19 | Không còn phần nào phụ thuộc Hộp thư hay MTProto; chat trong app và qua bot Telegram vẫn chạy |
| 36 | Web app | Cụm điều hướng cạnh logo; bỏ gợi ý chat về tin chưa đọc | [`fix/topbar-nav`](implement/fix-topbar-nav.md) | 2026-11-19 | 2026-11-19 | 2026-11-19 | Cụm điều hướng cạnh logo; không còn gợi ý tính năng đã gỡ |
| 37 | Web app | Popup Workspace (gán dịch vụ) và popup Thêm dịch vụ kiểu Ferdium | [`feat/workspace-modal`](implement/feat-workspace-modal.md) | 2026-11-19 | 2026-11-19 | 2026-11-19 | Tạo workspace và gán dịch vụ ngay trong popup; thêm dịch vụ không rời màn hình |
| 38 | Web app | Mục Khác cho web app tự thêm (tên, logo, URL), thêm nhiều tài khoản | [`feat/custom-apps`](implement/feat-custom-apps.md) | 2026-11-19 | 2026-11-19 | 2026-11-19 | Web app tự thêm có logo riêng và thêm tài khoản tiếp theo bằng một lần bấm |
| 39 | Web app | Avatar tài khoản trên logo khi có nhiều tài khoản (tự lấy hoặc tự chọn) | [`feat/account-avatar`](implement/feat-account-avatar.md) | 2026-11-19 | 2026-11-19 | 2026-11-19 | Nhiều tài khoản một nền tảng phân biệt được bằng avatar |
| 40 | Web app | Tách trang Dịch vụ / Workspace, popup chi tiết dịch vụ | [`feat/split-services-page`](implement/feat-split-services-page.md) | 2026-11-19 | 2026-11-19 | 2026-11-19 | Hai trang riêng; chi tiết dịch vụ chỉ hiện khi được chọn |
| 41 | AI | Skill theo web app (SKILL.md + bước/script chạy không cần LLM), đo token usage và tracing của Agents SDK, benchmark có/không skill trên Facebook | [`feat/skills`](implement/feat-skills.md) | 2026-11-20 | 2026-11-20 | Đang làm | Cùng tác vụ Facebook, dùng skill tốn ít token và bước hơn rõ rệt mà vẫn đúng kết quả |
| 42 | AI | Observability để debug agent: tracing Agents SDK → Langfuse self-host (OpenInference + OpenTelemetry), bật bằng biến môi trường | [`feat/observability`](implement/feat-observability.md) | 2026-11-24 | 2026-11-24 | Đang làm | Thấy đầy đủ run của agent (model, token, tool) gom theo cuộc trò chuyện trên Langfuse local; tắt thì không gửi gì |

Bước 12 là rủi ro lớn nhất của nhóm AI, kết quả có thể làm thay đổi thiết kế các bước sau.

**Kiểm thử:** unit test cho so sánh thay đổi, tính lịch chạy và chạy bù, `post_key`; lưu HTML mẫu của group làm fixture cho
script trích xuất; E2E trên group thật bằng tài khoản phụ.

## 6. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| DOM Facebook bị làm rối, danh sách ảo hoá, comment mặc định lọc "phù hợp nhất" | Làm thử trước trong nhóm AI (bước 12); chuyển bộ lọc sang tất cả comment; báo lỗi rõ khi không trích xuất được |
| Cửa sổ ẩn có thể không render đủ hoặc bị giảm tốc | Kiểm chứng ở bước 12; tắt `backgroundThrottling` |
| Tự động đọc có thể vi phạm điều khoản, tài khoản bị hạn chế | Tần suất thấp, giãn ngẫu nhiên, demo bằng tài khoản phụ |
| Phiên hết hạn hoặc gặp captcha | Dừng watch, báo người dùng đăng nhập lại; không tự vượt |
| Máy tắt hoặc app không chạy | Chạy bù khi mở lại và nêu rõ khoảng thời gian đã lỡ |
| Comment của thành viên group là dữ liệu cá nhân | Chỉ lưu cục bộ, xoá theo watch, nêu rõ trong đồ án; chỉ gửi đoạn cần tóm tắt tới LLM và nói rõ với người dùng |
| Prompt injection trong bài đăng | Luồng nền không có tool; memory không ghi từ nội dung trang |

## 7. Tham khảo

- [Hermes Agent docs](https://hermes-agent.nousresearch.com/docs)
- [Inside Hermes Agent: How a Self-Improving AI Agent Actually Works](https://mranand.substack.com/p/inside-hermes-agent-how-a-self-improving)
