# MVP_CHANGE_LOG — Nhật ký triển khai nhánh `mvp`

Theo dõi các thay đổi so với [MVP_PLAN.md](MVP_PLAN.md). Mục mới thêm lên đầu.

Quy ước mỗi mục: ngày · hạng mục trong plan (#n) · commit · thay đổi · kiểm thử · ghi chú/lệch so với plan.

## Trạng thái hạng mục

| # | Hạng mục | Trạng thái |
|---|---|---|
| 1 | Catalog 12 nền tảng | Xong (chưa thử đăng nhập thật từng nền tảng) |
| 2 | Thêm/sửa/xoá/sắp xếp dịch vụ qua UI | Xong |
| 3 | Đa tài khoản | Xong |
| 4 | Sidebar có logo + badge | Xong (logo gốc đóng gói sẵn) |
| 5 | Workspace | Xong |
| 6 | AI Chatbox | Xong (chưa streaming/Markdown — #10) |
| 7 | Cài đặt chung + OpenRouter, Together AI | Xong (chưa gọi thử với key thật) |
| 8 | Gmail API (P1) | Chưa bắt đầu |
| 9 | DND theo workspace (P1) | Chưa bắt đầu |
| 10 | Streaming + Markdown chatbox (P1) | Chưa bắt đầu |
| 11 | Agent thao tác trình duyệt (demo) | Xong (test E2E với model thật) |
| — | Guardrail (quota, audit, kiểm duyệt) | Chuyển khỏi MVP |

---

## 2026-10-30 · #4, #6 · Đổi tên Ubox, logo app, trợ lý là ô đầu sidebar · chưa commit

**Thay đổi**

- Tên app **Ubox** (tạm): tiêu đề cửa sổ/trang, navbar, trợ lý ("Trợ lý Ubox", instructions của agent),
  `electron-builder.yml` (`productName`, `appId: vn.edu.capstone.ubox`, `artifactName: ubox-…`), artifact CI, README.
- Logo `src/renderer/src/assets/ubox.svg` + `build/icon.png` (512px, render bằng Electron từ SVG) làm icon bộ cài.
- Sidebar: ô đầu tiên cố định là Trợ lý Ubox (logo app), luôn có, không xoá được; chấm vàng khi agent đang chạy trên
  dịch vụ khác. Bỏ nút Trợ lý AI khỏi navbar (navbar hiện logo + tên app).
- `index.ts`: ghim `userData` ở `<appData>/unify-inbox` (trừ khi chạy với `--user-data-dir`) để không mất dữ liệu khi
  đổi tên. `social.ts`: bỏ token `<tên app>/<phiên bản>` khỏi UA theo `app.getName()` thay cho chuỗi cố định.

**Kiểm thử**

- `pnpm typecheck` sạch; `pnpm test` 33/33; `pnpm build` sạch.
- Chạy app (profile tạm): tiêu đề "Ubox", ô Ubox đầu sidebar mở khung chat, dịch vụ/lịch sử chat/đăng nhập Facebook
  còn nguyên.

**Lưu ý**

- Đổi `appId` → trên Windows bản cài Ubox được coi là app mới (bản "Unify Inbox" cũ nếu đã cài cần gỡ tay).
- `package.json` giữ `name: unify-inbox` (tên gói nội bộ, không hiển thị).

## 2026-10-30 · #4, #11 · Giao diện kiểu Rambox, sửa đăng nhập Google, test đọc Facebook · chưa commit

**Thay đổi**

- Giao diện theo Rambox/Ferdium (`App.tsx`): navbar trên cùng chứa mọi chức năng (quay lại/tiến tới/tải lại/trang
  chủ của dịch vụ, ô tìm kiếm → Hộp thư, workspace, Trợ lý AI, Hộp thư, Dịch vụ, Tài khoản, Cài đặt); sidebar trái
  64px chỉ có logo dịch vụ + badge + ô "+". Icon SVG nội tuyến (`Icon` trong `ui.tsx`). Bỏ thanh tiêu đề trong
  `SocialView`; `Inbox` nhận `initialQuery`.
- Đăng nhập Google trong webview: khi tới `accounts.google.com` (sau `did-navigate`) đổi UA sang Chrome không số
  phiên bản (cách của Ferdium, `connectors/social.ts`).
- Đọc trang (`browser.ts`): hàm đọc dùng chung cho snapshot và `browser_read_text`; trang dạng feed
  (`article`/`[role=article]`/`[aria-posinset]`) trả về từng mục từ vị trí đang xem trở xuống; bỏ dòng trùng liên
  tiếp (Facebook chèn chữ "Facebook" lặp lại để chống scrape).
- `browser_scroll` nhận `ref` tuỳ chọn → cuộn đúng khung bật lên (danh sách chat, thông báo) thay vì trang phía sau.
- **An toàn**: `browser_type` kiểm tra con trỏ có nằm trong ô nhập sau khi click; nếu không thì không gõ
  (trước đó Ctrl+A/Enter rơi vào phần tử đang focus bất kỳ — xem sự cố bên dưới).
- Instructions: việc chỉ ĐỌC thì không tải lại/điều hướng trang; đọc trong khung bật lên và không bấm "Xem tất cả".

**Kiểm thử**

- `pnpm typecheck` sạch; `pnpm test` 33/33.
- Gmail (profile tạm, email giả): agent nhập email → Next → Google trả "Couldn't find this account", tức đã qua
  bước chặn "This browser or app may not be secure". Bước mật khẩu chưa thử (cần tài khoản thật).
- Đọc Facebook trên tài khoản người dùng đã đăng nhập (chỉ đọc; đối chiếu bằng CDP đọc trực tiếp DOM):

| # | Yêu cầu | Trước cải tiến | Sau cải tiến |
|---|---|---|---|
| 1 | 5 bài đầu Bảng tin: người đăng, thời gian, tóm tắt | 71 s / 15 bước, tự tải lại trang → bảng tin bị làm mới, không đối chiếu được | 36 s / 9 bước, 5/5 bài khớp đúng thứ tự, bỏ qua đúng khối "Những người bạn có thể biết" và Reels rỗng |
| 2 | 5 thông báo mới nhất (chuông) | 33 s / 7 bước, 4 mục đầu khớp đúng nội dung + thời gian, mục 5 lấy từ "Xem thông báo trước đó" | — |
| 3 | 5 cuộc trò chuyện gần nhất (khung Đoạn chat) | Cuộn nhầm bảng tin phía sau, mở trang `/messages/t`, loay hoay 23 bước, gõ vào phần tử không phải ô nhập → **đã dừng tay** | 33 s / 6 bước, cuộn trong khung bằng ref, 5/5 cuộc trò chuyện đúng tên + tin cuối; sai nhỏ: thiếu 1 mốc thời gian, tự suy diễn sai lý do "Không khôi phục được tin nhắn" |

**Sự cố trong lúc test (đã xử lý)**

- Ở lần 3 đầu tiên agent click [15] (không phải ô nhập) rồi gọi `browser_type("Động Quỷ")` + Enter. Đã dừng lượt chạy và
  kiểm tra: không có tin nào được gửi (không có ô soạn tin, ô tìm kiếm Messenger trống; Ctrl+A chỉ bôi đen chữ trên
  trang). Trang đang hiện hộp thoại khôi phục lịch sử chat mã hoá (PIN) → đưa Facebook về trang chủ để đóng hộp thoại
  mà không chọn gì. Nguyên nhân đã sửa ở `browser_type` (xem trên).

**Ghi chú**

- Mở khung thông báo/Đoạn chat có thể làm Facebook coi là "đã xem" (mất chấm đỏ) — tác dụng phụ của việc đọc.
- Messenger web yêu cầu PIN để xem lịch sử chat mã hoá đầu cuối: agent đọc được danh sách và tin cuối, chưa đọc được
  nội dung cuộc trò chuyện khi chưa nhập PIN.
- Đăng nhập Facebook dùng cho test nằm trong profile tạm của phiên làm việc này, không phải `~/.config/unify-inbox`.

## 2026-10-29 · #11 · Agent thao tác trình duyệt (demo) · chưa commit

**Thay đổi**

- Thêm `@openai/agents@0.21.0`.
- `src/main/env.ts` (mới): nạp `.env` khi phát triển. Mặc định provider Together, model `TOGETHER_DEFAULT_MODEL`;
  `SettingsStore.llmKey()` lấy key đã lưu, nếu không có thì lấy `<PROVIDER>_API_KEY` từ môi trường.
- `src/main/browser.ts` (mới): `BrowserControl` — snapshot có ref, click/gõ/phím/cuộn bằng `sendInputEvent`,
  điều hướng, quay lại, đọc text; script chạy trong isolated world.
- `connectors/social.ts`: `Webviews.guest(serviceId)` (ghi lại webContents khi webview attach).
- `ai/tools.ts`: 9 tool `browser_*`; `ToolContext.browser`.
- `ai/assistant.ts`: viết lại bằng Agents SDK (`Agent`, `OpenAIChatCompletionsModel`, `run`), adapter `sdkTools()`
  tái dùng `toolSpecs()`/`runTool()`; `onStep`, `signal`; tắt tracing.
- `index.ts`/`preload`: `chat:stop`, sự kiện `agent:step`; xong lượt có dùng trình duyệt thì quay về khung chat.
- Renderer: Assistant luôn mounted; danh sách bước + nút Dừng trong chat; thanh trạng thái agent trên webview.
- Sửa câu chữ không còn đúng ("app không tự gửi thay bạn") ở Assistant, Accounts, SocialView, README; thêm hướng
  dẫn `.env` vào README.

**Kiểm thử**

- `pnpm typecheck` sạch; `pnpm test` 33/33 (mới: model giả gọi tool `search_items` → tool chạy qua `runTool`,
  `onStep` được báo, kết quả tool đưa lại cho model; adapter có đủ tool hộp thư + trình duyệt).
- E2E với Together `zai-org/GLM-5.3-Flash` thật, profile tạm, không đăng nhập tài khoản nào:

| # | Yêu cầu trong chatbox | Kết quả |
|---|---|---|
| 1 | Dịch vụ "Wikipedia" (URL en.wikipedia.org): tìm "Hanoi" bằng ô tìm kiếm, mở bài, cho biết câu đầu | Đạt — list_services → snapshot → click ô tìm kiếm → gõ + Enter → trả đúng câu đầu bài |
| 2 | Facebook: điền `test@example.com` vào ô email, không bấm đăng nhập | Đạt — kiểm tra trực tiếp trên trang: `email=test@example.com`, `pass=` trống, vẫn ở form đăng nhập |
| 3 | Hai dịch vụ "Wiki EN"/"Wiki VI": trong Wiki VI tìm "Hồ Gươm", cho câu đầu | Đạt — dùng đúng id của Wiki VI, trả đúng câu đầu bài Hồ Hoàn Kiếm |
| 4 | Việc dài (mở trang, cuộn 8 lần) rồi bấm Dừng sau ~14 s | Đạt — đã cuộn 4 lần (`scrollY` 0 → 2400), Dừng huỷ lượt, không thêm bước, không lưu câu trả lời dở, UI báo "Đã dừng theo yêu cầu." và về khung chat |
| 5 | "Tin nào cần tôi trả lời sớm?" (không cần trình duyệt) | Đạt — gọi `list_unread` qua harness mới |
| 6 | Gmail chưa đăng nhập: trang đang hiển thị gì | Đạt — nhận ra màn hình đăng nhập Google, liệt kê ô/nút, dừng và hỏi người dùng |

**Chưa kiểm tra**

- Thao tác trên tài khoản đã đăng nhập (gửi tin Messenger/Zalo/Slack…): cần tài khoản thật của người dùng.
- Ứng dụng nặng dùng iframe/DOM ảo (Teams, Outlook).
- Hiển thị Markdown trong câu trả lời (#10, đang hiện dạng thô).


## 2026-10-29 · #4, #7 · Logo gốc, Together AI · chưa commit

**Thay đổi**

- Logo: `src/renderer/src/assets/logos/*.png` — logo gốc 12 nền tảng, PNG 128px. `ServiceIcon` dùng logo đóng
  gói thay cho favicon tải lúc chạy + chữ cái dự phòng; bỏ xử lý `page-favicon-updated` trong `SocialView`/`App`;
  CSP trả về `img-src 'self' data:`.
- Provider **Together AI** (`https://api.together.xyz/v1`, mặc định `meta-llama/Llama-3.3-70B-Instruct-Turbo`).
  `Provider.defaultModel`; đổi provider trong UI → đổi model mặc định.
- API key theo từng provider (`llmApiKey:<provider>`); `settings:get` trả `llmApiKeys` theo provider;
  `ai:models` nhận `providerId`, gửi key nếu có, đọc được cả dạng mảng (Together) lẫn `{ data }` (OpenRouter).

**Kiểm thử**

- `pnpm typecheck` sạch; `pnpm test` 31/31.
- Chạy app: 12 logo hiển thị ở lưới "Thêm dịch vụ" và sidebar; chọn Together AI → model đổi sang mặc định, nhãn
  key "API key Together AI"; lưu key giả → chỉ `together` có key; gọi chat → Together trả `401 Invalid API key`
  (request tới đúng endpoint, đúng key); danh sách model Together khi chưa có key → 401, UI báo cần lưu key.

**Lưu ý**

- Key nhập ở bản trước (`llmApiKey`) không được chuyển sang; cần nhập lại cho từng provider.
- Model mặc định của Together chưa gọi thử bằng key thật.

## 2026-10-29 · #1–#7 · chưa commit

**Thay đổi**

- `src/main/recipes.ts` (mới): catalog 12 nền tảng, kiểu `Service`/`Workspace`, `partitionFor`, `PROVIDERS`.
- `connectors/types.ts`: `Source` = 12 nền tảng (`SOURCES`); bỏ `SOCIAL_SOURCES`.
- `db.ts`: bảng `workspaces`, `services`, `conversations`, `chat_messages`; bật `foreign_keys`; CRUD tương ứng.
- `connectors/social.ts`: `SocialConnector` → `Webviews` (session theo dịch vụ, xoá storage khi xoá dịch vụ,
  bỏ thông báo Telegram web khi MTProto đang kết nối). `notificationToItem` nhận dịch vụ thay vì nền tảng.
- `settings.ts` / `ai/client.ts`: `llmBaseUrl` → `llmProvider` (OpenRouter); bắt buộc API key; `listModels()`.
- `ai/assistant.ts`: hàm `chat()` lưu hội thoại; system prompt liệt kê 12 nền tảng từ catalog.
- `index.ts` / `preload/index.ts`: IPC `services:*`, `workspaces:*`, `chat:*`, `ai:models`; bỏ `ai:chat`,
  `social:services`; seed dịch vụ từ cấu hình cũ một lần.
- Renderer: `App.tsx` (sidebar workspace/logo/badge/chấm thông báo, mở Trợ lý AI mặc định, banner lỗi AI không
  còn che nội dung và có nút "Mở Cài đặt"), `views/Services.tsx` (mới), `Assistant.tsx` (danh sách hội thoại),
  `Settings.tsx` (nhà cung cấp/model/key, bỏ checkbox mạng xã hội), `SocialView.tsx` (partition theo dịch vụ,
  favicon), `Inbox.tsx` / `Accounts.tsx` theo API mới, `ui.tsx` (nhãn/màu từ catalog, `ServiceIcon`).
- `index.html`: CSP `img-src` thêm `https:` cho favicon.
- README cập nhật bảng nền tảng và cấu hình.

**Sửa lỗi phát hiện khi chạy thử**

- Trang trắng khi rời màn Trợ lý AI: effect `() => el.scrollIntoView(...)` trả về Promise (Chromium của Electron 45),
  React gọi nó như hàm dọn dẹp → `destroy_ is not a function`. Lỗi có từ bản trước; đã sửa bằng thân hàm có ngoặc.

**Kiểm thử**

- `pnpm typecheck` sạch; `pnpm test` 31/31 (mới: dịch vụ/đa tài khoản, xoá workspace, lịch sử chat, `chat()` với
  LLM giả, thông báo hai tài khoản tách biệt).
- Chạy app với thư mục dữ liệu tạm: seed 4 dịch vụ cũ; thêm 2 Gmail + Zalo + 2 workspace; lọc theo workspace đúng;
  favicon hiển thị; chuyển qua tất cả màn không lỗi; tải 457 model OpenRouter (có `openai/gpt-4o-mini`); thiếu key
  → báo lỗi, không tạo hội thoại rỗng; thêm/xoá dịch vụ; URL không phải `https://` bị từ chối.

**Lệch so với plan trước**

- Guardrail bỏ khỏi MVP theo yêu cầu; thêm #6 Chatbox, #7 Cài đặt chung/OpenRouter.
- Logo dùng favicon trang thay cho SVG đóng gói; quản lý dịch vụ bằng màn riêng thay cho menu chuột phải.

**Chưa kiểm tra**

- Đăng nhập thật và nhận thông báo trên từng nền tảng (Gmail, Teams, Discord, Slack có thể chặn trình duyệt nhúng).
- Gọi OpenRouter với API key thật.
- Đóng gói bằng CI.

## 2026-10-29 · Tài liệu

- Thêm `.docs/OVERVIEW.md`, `.docs/MVP_PLAN.md`, `.docs/MVP_CHANGE_LOG.md`.
- Phạm vi chốt: 12 nền tảng (bổ sung LinkedIn vào danh sách ban đầu).

## 2026-10-23 · Mốc xuất phát

- `ce02f31` feat: MVP desktop app hợp nhất thông báo kèm trợ lý AI — Telegram (MTProto), webview
  Facebook/Instagram/Threads/LinkedIn kèm hook thông báo, hộp thư SQLite + FTS5, phân loại ưu tiên,
  soạn nháp, trợ lý chat có tool, pending action, nhắc việc.
- `b04f665` ci: GitHub Actions kiểm tra, đóng gói và phát hành.
