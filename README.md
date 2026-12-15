# Ubox

Ubox gom mạng xã hội, email và ứng dụng nhắn tin vào một cửa sổ desktop, kèm trợ lý AI làm việc ngay trên các tài khoản bạn đã đăng nhập.

## Tính năng

**Gom ứng dụng**
- 12 nền tảng có sẵn: Facebook, Messenger, Instagram, Threads, LinkedIn, Gmail, Outlook, Zalo, Telegram, Discord, Teams, Slack. Thêm được web app bất kỳ bằng URL.
- Mỗi tài khoản một phiên riêng, nên dùng được nhiều tài khoản trên cùng nền tảng.
- Workspace để nhóm dịch vụ theo ngữ cảnh (công việc, cá nhân…).
- Số tin chưa đọc trên thanh bên. Thông báo của trang hiện bằng thông báo hệ điều hành; bấm vào mở đúng dịch vụ.
- Ngủ đông dịch vụ để tiết kiệm RAM. Tắt tiếng và tắt thông báo theo từng dịch vụ. Proxy và user agent riêng cho từng dịch vụ.
- Chạy nền ở khay hệ thống, tự mở khi bật máy, giao diện tiếng Anh và tiếng Việt.

**Trợ lý AI**
- Chat với agent để đọc, tìm và thao tác trên các web app đã đăng nhập. Agent chạy trong cửa sổ ẩn, không chiếm màn hình của bạn.
- Mọi thao tác thay đổi tài khoản (gửi tin, đăng bài, bình luận, xoá…) đều chờ bạn duyệt. Guardrail chặn các yêu cầu lạm dụng như cào dữ liệu, spam hay mạo danh.
- Câu trả lời kèm link nguồn và ảnh chụp trang làm bằng chứng.
- Cronjob: theo dõi group, trang hay email theo lịch rồi báo cáo vào app, kèm bản gửi qua Telegram nếu bạn chọn. Có sẵn template để tạo nhanh, hướng dẫn viết prompt, và trang chi tiết với lịch sử chạy của từng job.
- Chat với trợ lý qua bot Telegram khi không ngồi ở máy.
- Bộ nhớ và skill: agent tự ghi nhớ sở thích của bạn và cách thao tác trên từng trang.
- Dùng được OpenRouter, Together AI, hoặc endpoint tự triển khai tương thích OpenAI (vLLM, Ollama, LM Studio).
- Dashboard theo dõi token, chi phí, các phiên của agent và tài nguyên máy.

Dữ liệu nằm trên máy bạn, trong SQLite. Chỉ nội dung agent cần xử lý mới được gửi tới nhà cung cấp AI bạn chọn.

## Tải về

Bản mới nhất: [Releases](https://github.com/20225760kquang/Ubox/releases/latest)

| Hệ điều hành | Bộ cài |
|---|---|
| Windows 10/11 (x64) | [ubox-win-x64.exe](https://github.com/20225760kquang/Ubox/releases/latest/download/ubox-win-x64.exe) |
| macOS (Apple Silicon) | [ubox-mac-arm64.dmg](https://github.com/20225760kquang/Ubox/releases/latest/download/ubox-mac-arm64.dmg) |
| Linux (x86_64) | [ubox-linux-x86_64.AppImage](https://github.com/20225760kquang/Ubox/releases/latest/download/ubox-linux-x86_64.AppImage) |

Bản cài chưa được ký số bằng chứng chỉ trả phí, nên hệ điều hành sẽ cảnh báo ở lần mở đầu tiên. Trên Windows và Linux, app tự tải bản mới và cài khi bạn thoát app. Trên macOS, bạn cần tải bản mới và cài lại.

**Windows** (PowerShell)

```powershell
curl.exe -L -o ubox-setup.exe https://github.com/20225760kquang/Ubox/releases/latest/download/ubox-win-x64.exe
.\ubox-setup.exe
```

Nếu SmartScreen chặn, chọn **More info → Run anyway**.

**macOS**

```bash
curl -L -o ubox.dmg https://github.com/20225760kquang/Ubox/releases/latest/download/ubox-mac-arm64.dmg
open ubox.dmg   # kéo Ubox vào Applications
xattr -dr com.apple.quarantine /Applications/Ubox.app
```

Lệnh `xattr` bỏ cờ cách ly của macOS. Thiếu bước này, macOS sẽ báo app "bị hỏng" vì bản cài chưa được Apple công chứng.

**Linux**

```bash
curl -L -o ubox.AppImage https://github.com/20225760kquang/Ubox/releases/latest/download/ubox-linux-x86_64.AppImage
chmod +x ubox.AppImage
./ubox.AppImage
```

AppImage cần FUSE 2. Nếu báo lỗi `libfuse.so.2`, cài `sudo apt install libfuse2t64` (Ubuntu 24.04 trở lên; bản cũ hơn là `libfuse2`), hoặc chạy `./ubox.AppImage --appimage-extract-and-run`.

## Phát triển

Yêu cầu: Node 24, pnpm.

```bash
pnpm install
pnpm dev          # chạy chế độ phát triển
pnpm lint         # ESLint
pnpm typecheck
pnpm test         # unit test, chạy trong Node của Electron (better-sqlite3 là module native)
pnpm build && pnpm smoke   # mở bản build với profile tạm và kiểm tra cửa sổ (Linux)
pnpm package      # đóng gói cho hệ điều hành đang dùng, kết quả trong dist/
```

Công nghệ: Electron, React, Tailwind, SQLite (Drizzle ORM, FTS5), OpenAI Agents SDK, IPC có kiểu bằng electron-trpc và zod.

```
src/main/desktop/   phần không liên quan AI: dịch vụ, webview, DB, cài đặt, tải xuống
src/main/agent/     trợ lý AI: vòng lặp agent, tool, điều khiển trình duyệt, skill, cron, Telegram, guardrail
src/main/ipc/       router tRPC và sự kiện gửi lên giao diện
src/preload/        cầu nối IPC; hook thông báo cho webview
src/renderer/       giao diện React
src/shared/         code chạy được ở cả main lẫn giao diện: i18n, danh mục nền tảng, nhà cung cấp LLM, lịch và template cron
```

### Phát hành

GitHub Actions (`.github/workflows/ci.yml`):

| Sự kiện | Việc chạy |
|---|---|
| Push hoặc PR vào `main`/`dev` | typecheck, lint, test, build, smoke test |
| Push tag `v*` | Như trên, rồi đóng gói cho Windows, macOS, Linux; smoke bản Linux đã đóng gói; tạo GitHub Release |

Để phát hành bản mới: tăng `version` trong `package.json`, sau đó chạy `git tag vX.Y.Z && git push origin vX.Y.Z`.

Ký số chỉ bật khi có secret của repo:
- macOS: `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`; để công chứng thêm `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`.
- Windows: `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`.

Không có chứng chỉ thì bản macOS được ký ad-hoc. Khi đó tự cập nhật trên macOS không chạy, vì Squirrel.Mac cần chữ ký thật.
