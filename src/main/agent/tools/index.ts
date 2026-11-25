import { z } from 'zod'
import type OpenAI from 'openai'
import type { Db, Delivery } from '../../desktop/db'
import type { Llm } from '../core/llm'
import type { BrowserControl } from '../browser/control'
import type { Scheduler } from '../cron/scheduler'
import { runSkill } from '../skills'

export interface ToolContext {
  db: Db
  llm: Llm
  browser: BrowserControl
  /** Only in the user's chat: background runs never manage jobs */
  jobs?: Scheduler
  /** Where this chat happens; new jobs report back here (Hermes' "origin") */
  origin?: Delivery
}

interface ToolDef<S extends z.ZodType> {
  description: string
  schema: S
  run(args: z.infer<S>, ctx: ToolContext): Promise<string> | string
}

const tool = <S extends z.ZodType>(d: ToolDef<S>): ToolDef<S> => d

const service = z.string().describe('id của dịch vụ (từ browser_list_services) hoặc tên dịch vụ')
const ref = z.number().int().min(1).describe('số ref trong snapshot gần nhất')

/**
 * Browser tools drive the user's logged-in webviews; demo only, no guardrails yet (see MVP_PLAN).
 */
export const TOOLS = {
  search_memory: tool({
    description:
      'Tìm trong trí nhớ dài hạn: các báo cáo của việc tự động và các cuộc trò chuyện trước với người dùng (khớp từ, không phân biệt dấu).',
    schema: z.object({ query: z.string().min(1), limit: z.number().int().min(1).max(20).optional() }),
    run: (a, { db }) => {
      const hits = db.searchMemory(a.query, a.limit ?? 8)
      if (!hits.length) return 'Không có kết quả.'
      return hits
        .map((h) => `[${h.kind === 'report' ? 'báo cáo' : 'chat'}] ${new Date(h.ts).toLocaleString('vi-VN')} · ${h.title}: ${h.text.replace(/\s+/g, ' ').slice(0, 400)}`)
        .join('\n')
    }
  }),

  // Modelled on Hermes Agent's single `cronjob_manage` tool with action-style operations
  manage_jobs: tool({
    description:
      'Quản lý việc tự động chạy nền của Ubox. action: create | list | update | pause | resume | run | remove. ' +
      'kind: "watch" = định kỳ đọc một trang (group, bài viết, trang thông báo) của dịch vụ đã đăng nhập và báo bài MỚI theo topic; ' +
      '"post" = theo dõi bình luận và cảm xúc của MỘT bài viết (url của bài), mặc định 15 phút/lần trong 6 giờ; ' +
      '"prompt" = định kỳ giao một nhiệm vụ cho agent (vd. nhắc việc lúc 8h sáng). ' +
      'schedule: "every 2h", "30m" (lặp), "in 30m" (một lần), "every monday 9am", "weekdays at 9am", cron "0 9 * * *". ' +
      'duration: tự dừng sau khoảng này, vd. "3h", "2d". ' +
      'Viết prompt tự đủ ngữ cảnh vì mỗi lần chạy là phiên mới. Chỉ tạo job khi người dùng yêu cầu.',
    schema: z.object({
      action: z.enum(['create', 'list', 'update', 'pause', 'resume', 'run', 'remove']),
      job: z.string().optional().describe('id hoặc tên job (update/pause/resume/run/remove)'),
      kind: z.enum(['prompt', 'watch', 'post']).optional(),
      name: z.string().optional(),
      schedule: z.string().optional(),
      prompt: z.string().optional(),
      service: z.string().optional().describe('watch/post: id hoặc tên dịch vụ (browser_list_services)'),
      url: z.string().optional().describe('watch/post: địa chỉ https:// cần theo dõi trong dịch vụ đó (post: địa chỉ của bài)'),
      duration: z.string().optional(),
      topic: z.string().optional().describe('watch: chủ đề cần lọc')
    }),
    run: async (a, ctx) => {
      const { jobs, db } = ctx
      if (!jobs) return 'Không khả dụng trong lần chạy nền.'
      const all = db.listJobs()
      if (a.action === 'list') return all.length ? all.map((j) => jobs.describe(j)).join('\n') : 'Chưa có job nào.'
      const serviceId = a.service
        ? (db.listServices().find((s) => s.id === a.service || s.name.toLowerCase() === a.service!.trim().toLowerCase())?.id ?? a.service)
        : undefined
      const fields = { name: a.name, schedule: a.schedule, prompt: a.prompt, serviceId, url: a.url, topic: a.topic, duration: a.duration }
      const defined = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined))
      if (a.action === 'create') {
        if (!a.kind) return 'Cần kind: watch, post hoặc prompt.'
        const job = jobs.create({ kind: a.kind, ...defined, deliver: ctx.origin })
        // A post's first read records the baseline now
        if (job.kind === 'post') void jobs.runNow(job.id).catch(() => {})
        return `Đã tạo:\n${jobs.describe(job)}`
      }
      const q = (a.job ?? '').trim().toLowerCase()
      const job = all.find((j) => j.id === a.job) ?? all.find((j) => j.name.toLowerCase() === q)
      if (!job) return `Không tìm thấy job "${a.job ?? ''}". Gọi action=list để xem.`
      if (a.action === 'remove') {
        jobs.remove(job.id)
        return `Đã xoá job "${job.name}".`
      }
      if (a.action === 'run') {
        void jobs.runNow(job.id)
        return `Đã cho chạy "${job.name}"; kết quả sẽ có trong màn hình Tự động và thông báo.`
      }
      const patch = a.action === 'pause' ? { enabled: false } : a.action === 'resume' ? { enabled: true } : { ...defined, kind: a.kind ?? job.kind }
      return `Đã cập nhật:\n${jobs.describe(jobs.update(job.id, patch))}`
    }
  }),

  browser_list_services: tool({
    description: 'Liệt kê các dịch vụ web (Facebook, Gmail, Zalo…) người dùng đã thêm vào app, kèm id và URL hiện tại.',
    schema: z.object({}),
    run: (_a, { browser }) => browser.listServices()
  }),

  browser_snapshot: tool({
    description:
      'Mở dịch vụ trên màn hình và chụp snapshot dạng text: các phần tử tương tác được đánh số [ref] và nội dung rút gọn.',
    schema: z.object({ service }),
    run: (a, { browser }) => browser.snapshot(a.service)
  }),

  browser_click: tool({
    description: 'Click vào phần tử theo ref. Trả về snapshot mới sau khi click.',
    schema: z.object({ service, ref }),
    run: (a, { browser }) => browser.click(a.service, a.ref)
  }),

  browser_type: tool({
    description:
      'Gõ text vào ô nhập (input, ô tìm kiếm, ô soạn tin) theo ref, thay nội dung cũ. submit=true để nhấn Enter sau khi gõ.',
    schema: z.object({ service, ref, text: z.string(), submit: z.boolean().optional() }),
    run: (a, { browser }) => browser.type(a.service, a.ref, a.text, a.submit ?? false)
  }),

  browser_press: tool({
    description: 'Nhấn một phím: Enter, Escape, Tab, Backspace, ArrowDown, ArrowUp, PageDown…',
    schema: z.object({ service, key: z.string().min(1) }),
    run: (a, { browser }) => browser.press(a.service, a.key)
  }),

  browser_scroll: tool({
    description:
      'Cuộn lên/xuống. Truyền ref của một phần tử nằm trong khung cần cuộn (vd. một mục trong danh sách chat bật lên) để cuộn đúng khung đó thay vì trang phía sau.',
    schema: z.object({ service, direction: z.enum(['up', 'down']), ref: ref.optional() }),
    run: (a, { browser }) => browser.scroll(a.service, a.direction, a.ref)
  }),

  browser_navigate: tool({
    description: 'Mở một địa chỉ https:// trong dịch vụ (vd. trang tìm kiếm của nền tảng).',
    schema: z.object({ service, url: z.string() }),
    run: (a, { browser }) => browser.navigate(a.service, a.url)
  }),

  browser_back: tool({
    description: 'Quay lại trang trước trong dịch vụ.',
    schema: z.object({ service }),
    run: (a, { browser }) => browser.back(a.service)
  }),

  skill_run: tool({
    description:
      'Chạy một action đã đóng gói của skill (xem mục Skill trong hướng dẫn) trên dịch vụ, không cần snapshot từng bước. ' +
      'Trả về kết quả gọn; nếu một bước không khớp, trả snapshot trang tại đó để làm tiếp bằng các tool browser_*.',
    schema: z.object({
      service,
      skill: z.string(),
      action: z.string(),
      args: z.record(z.string(), z.union([z.string(), z.number()])).optional().describe('tham số của action')
    }),
    run: (a, { browser }) => runSkill(browser, a.service, a.skill, a.action, a.args ?? {})
  }),

  browser_read_text: tool({
    description: 'Đọc toàn bộ nội dung text chính của trang đang mở (tối đa 12.000 ký tự), dùng để tóm tắt hoặc trả lời câu hỏi.',
    schema: z.object({ service }),
    run: (a, { browser }) => browser.readText(a.service)
  })
}

export type ToolName = keyof typeof TOOLS

export function toolSpecs(): OpenAI.Chat.Completions.ChatCompletionTool[] {
  return Object.entries(TOOLS).map(([name, t]) => {
    const { $schema: _ignored, ...parameters } = z.toJSONSchema(t.schema) as Record<string, unknown>
    return { type: 'function', function: { name, description: t.description, parameters } }
  })
}

export async function runTool(name: string, rawArgs: string, ctx: ToolContext): Promise<string> {
  const t = TOOLS[name as ToolName] as ToolDef<z.ZodType> | undefined
  if (!t) return `Tool không tồn tại: ${name}`
  let parsed: unknown
  try {
    parsed = JSON.parse(rawArgs || '{}')
  } catch {
    return 'Tham số không phải JSON hợp lệ.'
  }
  const args = t.schema.safeParse(parsed)
  if (!args.success) return `Tham số không hợp lệ: ${args.error.message}`
  try {
    return await t.run(args.data, ctx)
  } catch (err) {
    return `Lỗi: ${err instanceof Error ? err.message : String(err)}`
  }
}
