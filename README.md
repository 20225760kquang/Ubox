Đồ án tốt nghiệp
20225760 - Nguyễn Khắc Quang

# Ubox (MVP)

Ứng dụng desktop gom 12 nền tảng mạng xã hội, email và nhắn tin vào một giao diện (kiểu Ferdium/Rambox),
kèm trợ lý AI: phân loại mức ưu tiên, nhắc tin chưa trả lời, soạn nháp, tìm kiếm và trả lời theo yêu cầu.
Tài liệu thiết kế: [`.docs/OVERVIEW.md`](.docs/OVERVIEW.md), [`.docs/IMPLEMENTATION_PLAN.md`](.docs/IMPLEMENTATION_PLAN.md).

| Nền tảng | Cách kết nối | Đọc | Ghi |
|---|---|---|---|
| Telegram | API chính thức MTProto (`teleproto`); có thể thêm web.telegram.org để xem | Tin mới + tin chưa đọc lúc khởi động | Gửi tin sau khi người dùng duyệt |
| Facebook, Instagram, Threads, LinkedIn, Gmail, Outlook, Zalo, Messenger, Discord, Teams, Slack | Webview đăng nhập trên máy người dùng, mỗi tài khoản một phiên riêng | Thông báo mà trang tự hiển thị (Web Notifications); agent đọc trang khi được yêu cầu | Agent thao tác trên trang (click, gõ, gửi) khi người dùng yêu cầu trong khung chat |

Dịch vụ được thêm qua UI (thêm cùng nền tảng nhiều lần = nhiều tài khoản) và nhóm theo Workspace.

## Kiến trúc

```
src/main/            tiến trình chính (Electron)
  index.ts           điểm vào: nối desktop + agent, IPC
  desktop/           phần không liên quan AI
    recipes.ts       catalog nền tảng, kiểu Service/Workspace, danh sách nhà cung cấp AI
    connectors/      webview (phiên theo dịch vụ, cửa sổ ẩn), avatar
    db.ts            SQLite + FTS5 (tìm kiếm không dấu); dịch vụ, workspace, lịch sử chat, job
    settings.ts      cài đặt; secret mã hoá bằng keyring hệ điều hành
  agent/             trợ lý AI (harness OpenAI Agents SDK)
    core/            vòng lặp agent, client LLM, tracing, đặt tiêu đề
    tools/           định nghĩa tool
    browser/         điều khiển <webview>: snapshot có ref, click/gõ bằng sự kiện input thật, chạy bước skill
    skills/          skill theo web app (bundled/)
    cron/            cronjob
    channels/        Telegram
    eval/            benchmark
src/preload/         cầu nối IPC cho UI; hook thông báo cho webview
src/renderer/        giao diện React + Tailwind
```

Nguyên tắc an toàn:
- Tool hộp thư chỉ đọc dữ liệu đã có trong app, mỗi lần tối đa 100 mục; không có chức năng thu thập hàng loạt.
- Gửi Telegram qua API cần người dùng bấm duyệt.
- **Bản demo**: agent thao tác trình duyệt chưa có guardrail; nó làm đúng yêu cầu trong khung chat, kể cả bấm gửi
  trên trang. Guardrail để giai đoạn 2 (xem `.docs/OVERVIEW.md` §3.4).

## Chạy thử

Yêu cầu: Node 24, pnpm.

```bash
pnpm install
pnpm dev        # chạy chế độ phát triển
pnpm test       # unit test (chạy trong Node của Electron vì better-sqlite3 là module native)
pnpm build && pnpm start
```

Script `dev` và `start` có `--noSandbox` vì Ubuntu 24.04+ chặn sandbox SUID của Electron trong thư mục
`node_modules`. Khi đóng gói phát hành cần bỏ cờ này.

### CI/CD (GitHub Actions)

Workflow `.github/workflows/ci.yml`:

| Sự kiện | Job chạy | Kết quả |
|---|---|---|
| push lên `main`/`dev`/`mvp`, PR vào `main`/`dev` | `check`: typecheck, lint, test, build, smoke test | Dấu ✓/✗ trên commit hoặc PR |
| Chạy tay (Actions → CI → Run workflow) | `check` + `package` (Linux, Windows, macOS) | Bộ cài trong mục Artifacts của lượt chạy |
| push tag `v*` (ví dụ `git tag v0.1.0 && git push origin v0.1.0`) | `check` + `package` + `release` | GitHub Release kèm `.AppImage`, `.exe`, `.dmg`, `.zip` và `latest*.yml` cho tự cập nhật |

- **Smoke test:** `pnpm smoke` mở bản build `out/` với profile tạm, cổng CDP 9461, rồi kiểm tra preload, UI, IPC và lỗi trang. `pnpm smoke dist/linux-unpacked/unify-inbox` kiểm tra bản đóng gói. Chỉ chạy trên Linux; CI dùng `xvfb-run`.
- **Ký số:** thêm secret của repo thì bản cài tự được ký. Thiếu secret thì vẫn build, nhưng ra bản chưa ký và Windows/macOS sẽ cảnh báo.
  - macOS: `MAC_CSC_LINK` (file .p12 dạng base64), `MAC_CSC_KEY_PASSWORD`. Để notarize, thêm `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`.
  - Windows: `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`.
- **Tự cập nhật:** bản cài kiểm tra GitHub Release khi mở, tải bản mới ngầm và cài khi thoát app. Có hai điều kiện:
  - Repo phải public.
  - Trên macOS, app phải được ký.

Đóng gói tại máy: `pnpm package` (kết quả trong `dist/`). AppImage do electron-builder tạo cần `libfuse2`; nếu máy không có, chạy với `--appimage-extract-and-run`.

### `.env` (chỉ khi phát triển)

Đặt ở thư mục gốc, đã có trong `.gitignore` và không được đóng gói:

```
TOGETHER_API_KEY=...
TOGETHER_DEFAULT_MODEL=zai-org/GLM-5.3-Flash
```

Key trong `.env` (`<PROVIDER>_API_KEY`) được dùng khi chưa nhập key trong Cài đặt; key nhập trong Cài đặt được ưu tiên.

### Cấu hình trong app (mục Cài đặt)

- **Mô hình AI**: nhà cung cấp (bản MVP: OpenRouter hoặc Together AI), model (gợi ý từ danh sách của nhà cung cấp)
  và API key riêng cho từng nhà cung cấp, tạo tại <https://openrouter.ai/keys> hoặc
  <https://api.together.ai/settings/api-keys>. Proxy để trống thì dùng `HTTPS_PROXY`.
- **Telegram**: `api_id`/`api_hash` tạo tại <https://my.telegram.org>. Mạng chặn Telegram thì đặt
  proxy dạng `http://host:port` (HTTP CONNECT) hoặc `socks5://host:port`. Sau đó đăng nhập ở mục Tài khoản.
- **Dịch vụ**: "Thêm / quản lý dịch vụ" ở thanh bên → chọn nền tảng, đặt tên, gán workspace; mở dịch vụ, đăng nhập
  và bật thông báo trình duyệt trong cài đặt của trang.
