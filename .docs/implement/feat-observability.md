# feat/observability

- **Branch:** `feat/observability` (tách từ `feat/skills`, vì nhánh đó chưa merge)
- **Bước trong bảng tổng:** 42
- **Mốc thời gian:** lên kế hoạch 2026-11-24 · bắt đầu 2026-11-24

## Mục tiêu

Debug agent khi phát triển bằng Langfuse self-host: xem từng run gồm các lần gọi model (token, model, input/output),
từng tool call, thời gian, gom theo cuộc trò chuyện. Không phải tính năng cho người dùng cuối.

## Quyết định

- Giữ kiến trúc TypeScript. Đã cân nhắc chuyển agent sang Python và bỏ vì browser (WebContents), DB và scheduler phải
  ở lại TS; Python chỉ còn vòng lặp và tool proxy qua RPC, đổi lại phải đóng gói Python runtime.
- Langfuse self-host bằng Docker, chỉ mở cổng trên `127.0.0.1`: trace chứa tin nhắn và nội dung trang Facebook/Gmail.
- Bật bằng biến môi trường, không có UI.

## Thiết kế

- `src/main/ai/trace.ts` `enableTracing()`:
  - Có đủ `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL` → `NodeTracerProvider` +
    `LangfuseSpanProcessor`; `OpenAIAgentsInstrumentation` (OpenInference) đăng ký processor cho SDK ở chế độ exclusive,
    nên exporter mặc định của OpenAI không bao giờ chạy.
  - `shouldExportSpan` nhận thêm scope `@arizeai/openinference-*`: bộ lọc mặc định của Langfuse chỉ nhận scope bắt đầu
    bằng `openinference` nên bỏ hết span của gói này mà không báo lỗi.
  - `UBOX_TRACE_DIR` vẫn ghi JSONL cục bộ, chạy được cùng Langfuse.
- `traced()` đặt `session.id`, tag, metadata vào OpenTelemetry context quanh mỗi run; `OITracer` gắn vào mọi span.
  Tên trace, `groupId`, metadata của SDK đặt trên `new Runner({ workflowName, groupId, traceMetadata })`
  (không phải option của `run()`).
- Gắn ở: chat (`Ubox chat`, session = id cuộc trò chuyện, tag `chat`/`telegram`), job nền (`Ubox background`),
  benchmark (`Ubox bench`, một session mỗi lần benchmark, tag và metadata chế độ/task).
- Flush khi thoát (`before-quit`, cuối benchmark).
- Phụ thuộc: `@arizeai/openinference-instrumentation-openai-agents`, `@arizeai/openinference-core`, `@langfuse/otel`,
  `@opentelemetry/*` (ghim bản Langfuse hỗ trợ); `pnpm-workspace.yaml` override một bản `@opentelemetry/api` duy nhất.

## Chạy Langfuse local

```bash
# Trong repo: thư mục langfuse/ (đã gitignore) là bản clone này
git clone --depth 1 https://github.com/langfuse/langfuse.git langfuse && cd langfuse
# .env: đổi mọi giá trị "# CHANGEME" (openssl rand -hex 32) và đặt LANGFUSE_INIT_* để tạo sẵn org, project, key, user
# COMPOSE_PROJECT_NAME=langfuse-src trong .env để dùng lại volume đã tạo trước đó
# docker-compose.override.yml: đổi mọi cổng sang 127.0.0.1 (dùng `ports: !override`); máy này đổi Postgres sang 5433
docker compose up -d
```

Chạy app có tracing:

```bash
LANGFUSE_PUBLIC_KEY=pk-lf-... LANGFUSE_SECRET_KEY=sk-lf-... LANGFUSE_BASE_URL=http://127.0.0.1:3000 pnpm dev
```

Mở http://127.0.0.1:3000 → Tracing / Sessions. Muốn hiện chi phí thì thêm định nghĩa model `zai-org/GLM-5.3-Flash`.

## Kiểm thử

- Unit test: tắt khi thiếu biến môi trường hoặc thiếu một key; `traced()` không đổi kết quả khi tracing tắt.
- 2026-11-24, Langfuse v4 local, benchmark `read_notifications` trên "Facebook 2": mỗi run thành một trace
  (AGENT → turn → GENERATION + TOOL `browser_list_services`/`skill_run`), model `zai-org/GLM-5.3-Flash`, tổng token trong
  Langfuse khớp đúng `RunStats` (25.217 và 9.491), hai run cùng một session, tag `bench`/`skill`/`no-skill`, tên trace
  `Ubox bench`.
- Chưa thử qua giao diện chat và job nền (cùng code path, chỉ khác tên và tag).

## Điều kiện hoàn thành

Mở Langfuse local thấy đầy đủ một run của agent (model, token, tool), gom theo cuộc trò chuyện; không đặt biến môi
trường thì không gửi gì đi.
