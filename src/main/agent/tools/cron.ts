import { z } from 'zod'
import { jobPrompt, readJobPrompt } from '../../../shared/cron-templates'
import { tool } from './define'

export const CRON_TOOLS = {
  // Modelled on Hermes Agent's single `cronjob_manage` tool with action-style operations
  manage_jobs: tool({
    description:
      'Quản lý cronjob của Ubox: việc agent tự làm theo lịch, với đủ tool (kể cả trình duyệt, chạy trong cửa sổ ẩn). ' +
      'action: create | list | update | pause | resume | run | remove. ' +
      'prompt: nhiệm vụ cho mỗi lần chạy, người dùng đọc được trên trang Scheduled nên viết 1-4 câu dễ hiểu, không có id; phải tự đủ vì mỗi lần là phiên mới không có lịch sử chat: dịch vụ nào (tên như browser_list_services), ' +
      'địa chỉ nếu có, làm gì, báo cáo gì (vd. "Mở Gmail 2, đọc mail chưa đọc trong hộp thư đến, tóm tắt mail quan trọng"). ' +
      'Prompt phải nêu khi nào dừng đọc, đo được trên trang (vd. "tối đa 10 bài mới nhất", "bài trong 24 giờ qua"), không dùng "kể từ lần trước". ' +
      'notes: chi tiết kỹ thuật chỉ agent cần (id dịch vụ, tham số url, dịch vụ dự phòng, chỉ đọc hay không), người dùng không thấy; update mà bỏ trống thì giữ như cũ. ' +
      'schedule: "every 2h", "30m" (lặp), "in 30m" (một lần), "every monday 9am", "weekdays at 9am", cron "0 9 * * *". ' +
      'duration: tự dừng sau khoảng này, vd. "6h", "2d". Chỉ tạo job khi người dùng yêu cầu.',
    schema: z.object({
      action: z.enum(['create', 'list', 'update', 'pause', 'resume', 'run', 'remove']),
      job: z.string().optional().describe('id hoặc tên job (update/pause/resume/run/remove)'),
      name: z.string().optional(),
      schedule: z.string().optional(),
      prompt: z.string().optional(),
      notes: z.string().optional(),
      duration: z.string().optional()
    }),
    run: async (a, ctx) => {
      const { jobs, db } = ctx
      if (!jobs) return 'Không khả dụng trong lần chạy cron.'
      const all = db.listJobs()
      if (a.action === 'list') return all.length ? all.map((j) => jobs.describe(j)).join('\n') : 'Chưa có job nào.'
      const fields = (prompt?: string): object =>
        Object.fromEntries(Object.entries({ name: a.name, schedule: a.schedule, prompt, duration: a.duration }).filter(([, v]) => v !== undefined))
      if (a.action === 'create') return `Đã tạo:\n${jobs.describe(jobs.create({ ...fields(a.prompt && jobPrompt(a.prompt, a.notes)), deliver: ctx.origin }))}`
      const q = (a.job ?? '').trim().toLowerCase()
      const job = all.find((j) => j.id === a.job) ?? all.find((j) => j.name.toLowerCase() === q)
      if (!job) return `Không tìm thấy job "${a.job ?? ''}". Gọi action=list để xem.`
      if (a.action === 'remove') {
        jobs.remove(job.id)
        return `Đã xoá job "${job.name}".`
      }
      if (a.action === 'run') {
        void jobs.runNow(job.id)
        return `Đã cho chạy "${job.name}"; kết quả sẽ có trong màn hình Cron và thông báo.`
      }
      const cur = readJobPrompt(job.prompt)
      // A new task says itself which service and link it is about, so what the form had chosen goes with the old one
      const prompt = a.prompt
        ? jobPrompt(a.prompt, a.notes ?? cur.notes)
        : a.notes !== undefined
          ? jobPrompt(cur.instruction, a.notes, cur.context)
          : undefined
      const patch = a.action === 'pause' ? { enabled: false } : a.action === 'resume' ? { enabled: true } : fields(prompt)
      return `Đã cập nhật:\n${jobs.describe(jobs.update(job.id, patch))}`
    }
  })
}
