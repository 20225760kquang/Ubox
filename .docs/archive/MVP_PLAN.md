# MVP_PLAN — Báo cáo đợt 1

Nhánh: `mvp` · Cập nhật: 2026-10-29
Bối cảnh chung: [OVERVIEW.md](../OVERVIEW.md) · Tiến độ: [MVP_CHANGE_LOG.md](MVP_CHANGE_LOG.md)

## 1. Mục tiêu

- Hoàn thiện **phần A (tổng hợp web app) cho đủ 12 nền tảng**: thêm dịch vụ qua UI, đa tài khoản, workspace,
  sidebar có logo.
- **AI Chatbox**: mục cố định trên sidebar, giao diện chatbot, lưu lịch sử hội thoại.
- **Cài đặt chung**: chọn nhà cung cấp AI, nhập API key, model. MVP tích hợp **OpenRouter** và **Together AI**.
- **Guardrail: bỏ qua ở MVP** (quyết định 2026-10-29). Quota, audit, kiểm duyệt nội dung chuyển sang giai đoạn 2.
  Cơ chế đã có từ trước vẫn giữ: tool chỉ đọc DB cục bộ ≤ 100 dòng, tin gửi đi qua thẻ "Duyệt & gửi".
- **Agent thao tác trình duyệt (bản demo, #11)**: người dùng ra lệnh trong chatbox, agent thao tác trên webview của
  bất kỳ dịch vụ đã thêm. Harness tối giản bằng OpenAI Agents SDK; model Together AI. Bản sản phẩm sẽ làm lại.

## 2. Điểm xuất phát (commit `b04f665`)

| Thành phần | Trạng thái |
|---|---|
| Telegram | MTProto (`teleproto`), đọc tin mới + backfill tin chưa đọc, gửi sau khi duyệt |
| Facebook, Instagram, Threads, LinkedIn | `<webview>` partition `persist:<source>`; preload `webview-notify.ts` hook `Notification`/`showNotification`; badge từ tiêu đề tab |
| Hộp thư | Bảng `items` + FTS5 không dấu |
| AI | Base URL OpenAI-compatible tự nhập; phân loại theo lô, soạn nháp, trợ lý chat với 5 tool; `send_message` → pending action |
| Nhắc việc | Thông báo HĐH cho tin `urgent`/`needs_reply` quá N phút |

Khoảng trống: danh sách dịch vụ cố định trong code, thiếu 8/12 nền tảng, một partition cho mỗi nền tảng
(không đa tài khoản), không có logo, không có Workspace, lịch sử chat mất khi chuyển màn hình.

## 3. Hạng mục

### P0 — bắt buộc

| # | Hạng mục | Tóm tắt |
|---|---|---|
| 1 | Catalog 12 nền tảng | `src/main/recipes.ts` dùng chung cho main và renderer |
| 2 | Thêm/sửa/xoá/sắp xếp dịch vụ qua UI | Bảng `services`, màn "Dịch vụ & Workspace" |
| 3 | Đa tài khoản | Partition theo instance `persist:service-<id>` |
| 4 | Sidebar có logo + badge | Logo gốc 12 nền tảng đóng gói sẵn (PNG 128px) |
| 5 | Workspace | Bảng `workspaces`, bộ chọn trên sidebar |
| 6 | AI Chatbox | Hội thoại lưu trong SQLite, danh sách hội thoại, tạo/xoá |
| 7 | Cài đặt chung + OpenRouter, Together AI | Chọn nhà cung cấp, API key riêng từng nhà cung cấp, model có gợi ý |

### P1 — nếu kịp

| # | Hạng mục | Tóm tắt |
|---|---|---|
| 8 | Gmail API connector | OAuth loopback + PKCE, đọc Inbox chưa đọc, trả lời qua pending action |
| 9 | DND theo workspace | Tắt nhắc việc/thông báo của dịch vụ ngoài workspace đang mở |
| 10 | Streaming câu trả lời + hiển thị Markdown trong chatbox | Hiện câu trả lời hiển thị cả khối, Markdown ở dạng thô |

### Demo bổ sung (yêu cầu 2026-10-29)

| # | Hạng mục | Tóm tắt |
|---|---|---|
| 11 | Agent thao tác trình duyệt | Harness OpenAI Agents SDK; tool snapshot/click/gõ/phím/cuộn/điều hướng/đọc trên webview; hiện bước trực tiếp, nút Dừng |

### Chuyển khỏi MVP

- Guardrail cứng (quota gửi, bảng `audit`) và kiểm duyệt nội dung bằng LLM → giai đoạn 2 (xem OVERVIEW §3.4).
- Nhà cung cấp AI khác (OpenAI, Anthropic, Gemini): đã có trong danh sách, hiển thị "sắp có".

## 4. Chi tiết kỹ thuật

### 4.1. Catalog (#1)

`src/main/recipes.ts` — không import module Node nên renderer dùng trực tiếp:

```ts
interface Recipe { id: Source; name: string; url: string; category: 'social' | 'email' | 'message'; color: string }
```

| id | Tên | URL mặc định | Nhóm |
|---|---|---|---|
| `facebook` | Facebook | https://www.facebook.com/ | social |
| `instagram` | Instagram | https://www.instagram.com/ | social |
| `threads` | Threads | https://www.threads.com/ | social |
| `linkedin` | LinkedIn | https://www.linkedin.com/ | social |
| `gmail` | Gmail | https://mail.google.com/ | email |
| `outlook` | Outlook | https://outlook.live.com/mail/ | email |
| `zalo` | Zalo | https://chat.zalo.me/ | message |
| `messenger` | Messenger | https://www.facebook.com/messages/ | message |
| `telegram` | Telegram | https://web.telegram.org/a/ | message |
| `discord` | Discord | https://discord.com/app | message |
| `teams` | Teams | https://teams.microsoft.com/ | message |
| `slack` | Slack | https://app.slack.com/client | message |

- `Source` trong `connectors/types.ts` = `typeof SOURCES[number]` (12 id); tool `list_unread` của AI dùng chung `SOURCES`.
- Mỗi dịch vụ có thể đổi URL (vd. Outlook công ty/trường `https://outlook.office.com/mail/`); main process chỉ
  nhận URL `https://`.
- Telegram: webview để xem/nhắn tay; MTProto vẫn là nguồn dữ liệu cho AI. Thông báo từ webview Telegram **bị bỏ
  qua** khi MTProto đang kết nối để tránh trùng mục.

### 4.2. Dịch vụ, đa tài khoản, workspace (#2, #3, #5)

```sql
CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, position INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS services (
  id TEXT PRIMARY KEY,            -- uuid; partition = persist:service-<id>
  recipe TEXT NOT NULL,
  name TEXT NOT NULL,             -- "Gmail công ty"
  url TEXT,                       -- NULL = URL của recipe
  workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,  -- NULL = mọi workspace
  position INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1
);
```

- `PRAGMA foreign_keys = ON` để xoá workspace thì dịch vụ của nó về "mọi workspace".
- **`Webviews`** (`connectors/social.ts`, thay `SocialConnector`): `configure(service)` tạo session cho partition
  của dịch vụ (UA Chrome, chỉ cho quyền `notifications`), `remove(id)` xoá cookie/storage (= đăng xuất),
  `guard(webContents)` chỉ cho attach webview có partition đã cấu hình.
- Thông báo webview: `items.account_id` = `threadId` = id dịch vụ, `threadTitle` = tên dịch vụ → hai tài khoản
  Gmail tách biệt trong hộp thư. Dịch vụ webview không đăng ký connector nên `canSend` = false (giữ nguyên hành vi
  "AI soạn, người dùng tự gửi").
- **IPC**: `services:list|add|update|remove|reorder`, `workspaces:list|add|rename|remove`.
- **Chuyển dữ liệu cũ**: lần chạy đầu (khoá `servicesSeeded` chưa có) tạo dịch vụ từ `enabledSocial` cũ (mặc định
  4 mạng xã hội). Partition đổi tên nên phải đăng nhập lại.
- **Renderer**: webview của mọi dịch vụ đang bật luôn mounted, kể cả ngoài workspace đang chọn, để không bỏ lỡ
  thông báo. Workspace đang chọn lưu ở `localStorage` (tiện ích theo máy).
- Màn **Dịch vụ & Workspace** (`views/Services.tsx`): lưới 12 nền tảng theo nhóm để thêm; danh sách dịch vụ với đổi
  tên, URL, workspace, bật/tắt, ↑/↓, xoá; thêm/đổi tên/xoá workspace.

### 4.3. Bố cục kiểu Rambox/Ferdium: navbar + sidebar logo (#4)

- **Ô đầu tiên của sidebar là Trợ lý Ubox** (logo app): có sẵn ngay khi cài, không xoá được, mở khung chat; chấm
  vàng nhấp nháy khi agent đang thao tác trên một dịch vụ khác. Ngăn với các dịch vụ bằng một vạch kẻ.
- **Sidebar trái (64px) chỉ có logo dịch vụ** của workspace đang chọn: ô bo góc, viền chàm khi đang mở, badge số
  hoặc chấm đỏ góc trên phải, tooltip = tên dịch vụ; cuối danh sách là ô "+" (thêm dịch vụ).
- **Navbar trên cùng chứa mọi chức năng**: tên app · quay lại/tiến tới/tải lại/trang chủ của dịch vụ đang mở (gọi
  thẳng `<webview>`; mờ đi khi không mở dịch vụ) · ô tìm kiếm (mở Hộp thư với từ khoá) · chọn workspace ·
  Trợ lý AI · Hộp thư (badge chưa đọc) · Dịch vụ & Workspace · Tài khoản · Cài đặt.
- Icon: SVG nội tuyến (`Icon` trong `ui.tsx`), không thêm thư viện.
- **Tên và logo**: app tạm đặt tên **Ubox**. Logo `src/renderer/src/assets/ubox.svg` (chữ U dáng chiếc hộp trên nền
  gradient chàm–tím, ngôi sao nhỏ cho AI); `build/icon.png` 512px render từ SVG đó, electron-builder tự dùng làm icon
  bộ cài. `productName: Ubox`, `appId: vn.edu.capstone.ubox`, file cài `ubox-<version>-<os>-<arch>`.
  Thư mục dữ liệu được ghim ở `<appData>/unify-inbox` để đổi tên không làm mất dịch vụ/lịch sử chat/phiên đăng nhập.
- Webview chiếm toàn bộ vùng nội dung (bỏ thanh tiêu đề riêng của từng dịch vụ).
- Logo: logo gốc của 12 nền tảng, PNG 128px trong `src/renderer/src/assets/logos/<recipe>.png`, nạp bằng
  `import.meta.glob` trong `ServiceIcon` (`ui.tsx`). Nguồn: biểu tượng chính thức của từng trang (lấy qua dịch vụ
  favicon của Google; Gmail lấy từ `gstatic.com`). Đóng gói sẵn nên hiển thị cả khi offline, không gửi request
  ra ngoài, CSP giữ `img-src 'self' data:`. Logo là nhãn hiệu của chủ sở hữu, chỉ dùng để nhận diện dịch vụ
  (giống Ferdium/Rambox).
- Badge: số từ tiêu đề trang (`badgeFromTitle`); trang không đưa số vào tiêu đề → chấm đỏ khi có thông báo mới
  kể từ lần mở dịch vụ gần nhất.

### 4.4. AI Chatbox (#6)

```sql
CREATE TABLE IF NOT EXISTS conversations (id TEXT PRIMARY KEY, title TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL, content TEXT NOT NULL, ts INTEGER NOT NULL
);
```

- `ai/assistant.ts › chat(conversationId | null, text, ctx)`: tạo hội thoại nếu chưa có (tiêu đề = 60 ký tự đầu),
  lưu tin người dùng, gửi 20 tin gần nhất vào `runAssistant` (vòng lặp tool-calling sẵn có), lưu câu trả lời.
- IPC `chat:list|get|send|delete`. Lịch sử nằm ở main process nên không mất khi chuyển màn hình.
- UI (`views/Assistant.tsx`): cột hội thoại (mới/chọn/xoá), khung chat, gợi ý câu hỏi, cột "Chờ bạn duyệt" cho
  tin agent đề xuất gửi. Lỗi thiếu key/model có liên kết "Mở Cài đặt".

### 4.5. Cài đặt chung + OpenRouter, Together AI (#7)

- `AppSettings.llmBaseUrl` → `llmProvider` (mặc định `openrouter`), `llmModel` mặc định `openai/gpt-4o-mini`.
- `PROVIDERS` trong `recipes.ts` (`id`, `name`, `baseUrl`, `available`, `defaultModel`):

| Provider | Base URL | Model mặc định | Trạng thái |
|---|---|---|---|
| OpenRouter | `https://openrouter.ai/api/v1` | `openai/gpt-4o-mini` | Dùng được |
| Together AI | `https://api.together.xyz/v1` | `meta-llama/Llama-3.3-70B-Instruct-Turbo` | Dùng được |
| OpenAI, Anthropic, Gemini | — | — | "(sắp có)", không chọn được |

- Cả hai đều tương thích OpenAI Chat Completions + tool calling → dùng chung SDK `openai` và vòng lặp `runAssistant`.
- **Key riêng từng provider**: secret `llmApiKey:<provider>`; key lưu cùng lần Lưu thuộc về provider đang chọn.
  Đổi provider không bao giờ gửi key của provider này sang provider khác. Key `llmApiKey` cũ không còn dùng.
- Đổi provider trong UI → model chuyển về `defaultModel` của provider đó.
- `ai:models(providerId)` gọi `GET {baseUrl}/models` để gợi ý model qua `<datalist>`. OpenRouter công khai;
  Together cần key và trả về mảng thay cho `{ data: [...] }`. Vẫn gõ tay được nếu không tải được danh sách.
- `createLlm` chỉ dựng client cho provider `available`, bắt buộc có API key và model.

### 4.6. Gmail API (#8, P1)

- OAuth 2.0 desktop: trình duyệt hệ thống, redirect `http://127.0.0.1:<port>`, PKCE. Không đăng nhập Google trong
  webview.
- Scope `gmail.readonly` + `gmail.send`; app ở chế độ Testing (refresh token 7 ngày).
- Đồng bộ: `messages.list?q=is:unread in:inbox` lúc khởi động + `history.list` mỗi 60 giây; mỗi mail → `Item`
  (`threadId` = Gmail thread id, `text` = snippet).
- Gửi: MIME reply (`In-Reply-To`, `References`), chỉ qua pending action. Gọi REST bằng `fetch` từ `net.ts`,
  không thêm `googleapis`.

### 4.7. Agent thao tác trình duyệt (#11, demo)

**Harness** — `src/main/ai/assistant.ts`, `@openai/agents@0.21.0` (cần `openai ^7`, `zod ^4`, khớp dự án):
- `Agent` + `OpenAIChatCompletionsModel(llm.client, llm.model)` vì Together chỉ có Chat Completions; client lấy từ
  `createLlm` (đi qua proxy). `run(agent, input, { maxTurns: 30, signal })`; `setTracingDisabled(true)`.
- Tools: toàn bộ `TOOLS` trong `ai/tools.ts` (hộp thư + trình duyệt) qua adapter `sdkTools()`: JSON schema từ
  `toolSpecs()`, `strict: false` (schema dùng trường optional thường, strict mode không nhận), `execute` gọi
  `runTool()` → zod vẫn kiểm tra tham số, lỗi trả về dạng text cho model.
- `chat()`/IPC `chat:send` giữ nguyên chữ ký; thêm `chat:stop` (AbortController) và sự kiện `agent:step`.

**Điều khiển trình duyệt** — `src/main/browser.ts › BrowserControl`:
- `Webviews.guard` ghi lại webContents của từng webview khi attach → `Webviews.guest(serviceId)`.
- Mỗi thao tác: đưa webview của dịch vụ lên màn hình (webview ẩn không có layout để click), chạy script trong
  isolated world 999 (trang không đọc/sửa được script).
- Snapshot: duyệt DOM (kể cả open shadow root), lấy phần tử tương tác **đang hiển thị trong viewport**, tối đa 150,
  dạng `[ref] role "tên"` (+ value/checked) và 3.000 ký tự nội dung chính. Ref lưu ở isolated world.
- Click: cuộn phần tử vào giữa → `sendInputEvent` mouseMove/Down/Up tại tâm (sự kiện thật).
  Gõ: click → Ctrl/Cmd+A → `insertText` (chạy với cả ô contenteditable) → Enter nếu `submit`.
  Cuộn: mouseWheel giữa webview (cuộn đúng khung danh sách/feed). Điều hướng chỉ `https://`.
- Sau mỗi thao tác chờ 800 ms (+ `did-stop-loading` nếu đang tải) rồi trả snapshot mới.
- Tool: `browser_list_services`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_press`,
  `browser_scroll`, `browser_navigate`, `browser_back`, `browser_read_text` (12.000 ký tự).
- Nhận `service` là id hoặc tên dịch vụ → chọn đúng tài khoản khi có nhiều tài khoản cùng nền tảng.

**UI** — Assistant luôn mounted (lượt chạy không mất khi agent chuyển sang webview); trong khung chat hiện danh sách
bước + nút Dừng; trên webview hiện thanh "🤖 Agent: <bước> · Dừng"; xong lượt app quay về khung chat.

**`.env`** — `src/main/env.ts` gọi `process.loadEnvFile()` trước mọi module; mặc định provider `together`, model
`TOGETHER_DEFAULT_MODEL`; key `<PROVIDER>_API_KEY` dùng khi chưa nhập key trong Cài đặt (`SettingsStore.llmKey`).

**Giới hạn đã biết**: không vào iframe khác origin; snapshot chỉ phần đang thấy (cần cuộn); không có guardrail —
agent có thể gửi/đăng thật khi được yêu cầu, nội dung trang có thể chứa prompt injection (instructions chỉ nhắc
model coi nội dung trang là dữ liệu).

## 5. Rủi ro

| Rủi ro | Ảnh hưởng | Cách xử lý |
|---|---|---|
| Google chặn đăng nhập trong webview Gmail ("This browser or app may not be secure") | Không dùng được Gmail web | **Đã xử lý** theo Ferdium: khi webview tới `accounts.google.com` (sau `did-navigate`) đổi UA thành Chrome không số phiên bản. Đã qua bước nhập email; bước mật khẩu cần tài khoản thật để xác nhận. Dự phòng: Gmail API (#8) |
| Teams/Slack/Discord yêu cầu tính năng trình duyệt mà Electron thiếu | Trang báo trình duyệt không hỗ trợ | Kiểm tra đăng nhập thật trên cả 3 |
| Đổi partition làm mất phiên đăng nhập cũ | Người dùng phải đăng nhập lại | Chấp nhận ở MVP |
| Nhiều webview chạy nền tốn RAM | Máy yếu chậm | Cho phép tắt dịch vụ; tạm ngưng webview ẩn để sau MVP |
| Không có guardrail | Agent trình duyệt có thể gửi/đăng thật, bị prompt injection từ nội dung trang | Chỉ dùng cho demo; người dùng theo dõi trực tiếp và có nút Dừng; guardrail ở giai đoạn 2 |
| Trang lớn (Gmail, Teams) / iframe khác origin | Snapshot thiếu phần tử | Cuộn, dùng ô tìm kiếm của trang; CDP/accessibility tree ở bản sản phẩm |

## 6. Tiêu chí hoàn thành đợt 1

- Thêm được cả 12 nền tảng qua UI, có ≥ 2 tài khoản cùng nền tảng chạy song song.
- Tạo ≥ 2 workspace và chuyển qua lại; sidebar có logo và badge.
- Thông báo từ webview vào hộp thư, phân biệt theo dịch vụ.
- Nhập key OpenRouter hoặc Together AI trong Cài đặt → chat với trợ lý, hội thoại còn sau khi chuyển màn/khởi động lại;
  soạn nháp; gửi Telegram qua duyệt.
- Demo agent trình duyệt: yêu cầu trong chatbox → agent tìm kiếm, click, điền form trên một dịch vụ đã thêm và trả lời đúng.
- `pnpm typecheck && pnpm test` xanh trên CI.

## 7. Câu hỏi còn mở

1. Email trong MVP: Gmail API (#8) có cần cho đợt 1, hay webview + thông báo là đủ?
2. Model mặc định cho demo: Together `zai-org/GLM-5.3-Flash` (từ `.env`) đã chạy tốt với tool calling trong test.
