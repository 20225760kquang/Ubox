Đồ án tốt nghiệp
20225760 - Nguyễn Khắc Quang

# Unify Inbox (MVP)

Ứng dụng desktop gom tin nhắn và thông báo từ nhiều nền tảng vào một hộp thư, kèm trợ lý AI:
phân loại mức ưu tiên, nhắc tin chưa trả lời, soạn nháp, tìm kiếm và trả lời theo yêu cầu.

| Nền tảng | Cách kết nối | Đọc | Ghi |
|---|---|---|---|
| Telegram | API chính thức MTProto (`teleproto`) | Tin mới + tin chưa đọc lúc khởi động | Gửi tin sau khi người dùng duyệt |
| Facebook, Instagram, Threads, LinkedIn | Webview đăng nhập trên máy người dùng | Thông báo mà trang tự hiển thị (Web Notifications) | Không tự động: AI soạn nháp, người dùng tự gửi trên trang |

## Kiến trúc

```
src/main/            tiến trình chính (Electron)
  connectors/        Telegram, mạng xã hội (webview), registry, kiểu Item chung
  ai/                client OpenAI-compatible, phân loại, soạn nháp, trợ lý + tools
  db.ts              SQLite + FTS5 (tìm kiếm không dấu)
  settings.ts        cài đặt; secret mã hoá bằng keyring hệ điều hành
  reminders.ts       nhắc tin cần trả lời
src/preload/         cầu nối IPC cho UI; hook thông báo cho webview
src/renderer/        giao diện React + Tailwind
```

Nguyên tắc an toàn:
- AI chỉ đọc dữ liệu đã có trong app, mỗi lần tối đa 100 mục; không có chức năng thu thập hàng loạt.
- Mọi thao tác gửi đều cần người dùng bấm duyệt; với mạng xã hội app không bao giờ tự gửi.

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
| push lên `main`/`mvp`, PR vào `main` | `check`: typecheck, test, build | Dấu ✓/✗ trên commit hoặc PR |
| Chạy tay (Actions → CI → Run workflow) | `check` + `package` (Linux, Windows, macOS) | Bộ cài trong mục Artifacts của lượt chạy |
| push tag `v*` (ví dụ `git tag v0.1.0 && git push origin v0.1.0`) | `check` + `package` + `release` | GitHub Release kèm `.AppImage`, `.exe`, `.dmg` |

Đóng gói tại máy: `pnpm package` (kết quả trong `dist/`). Bản cài chưa được ký nên Windows/macOS sẽ cảnh báo.
AppImage do electron-builder tạo cần `libfuse2`; nếu máy không có, chạy với `--appimage-extract-and-run`.

### Cấu hình trong app (mục Cài đặt)

- **Mô hình AI**: base URL tương thích OpenAI (OpenAI, LiteLLM/aigw, Ollama…), model, API key.
  Proxy để trống thì dùng `HTTPS_PROXY`; với localhost không bao giờ đi proxy.
- **Telegram**: `api_id`/`api_hash` tạo tại <https://my.telegram.org>. Mạng chặn Telegram thì đặt
  proxy dạng `http://host:port` (HTTP CONNECT) hoặc `socks5://host:port`. Sau đó đăng nhập ở mục Tài khoản.
- **Mạng xã hội**: mở từng mạng ở thanh bên, đăng nhập và bật thông báo trình duyệt trong cài đặt của trang.
