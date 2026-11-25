import { z } from 'zod'
import { runSkill, STEP_EXAMPLE } from '../skills'
import { service, tool } from './define'

export const SKILL_TOOLS = {
  skill_view: tool({
    description: 'Đọc một skill: quy tắc trong SKILL.md và các action (danh sách bước) của nó. Gọi trước khi skill_run hoặc sửa skill.',
    schema: z.object({ name: z.string() }),
    run: (a, { skills, viewedSkills }) => {
      const text = skills.view(a.name)
      viewedSkills?.add(a.name)
      return text
    }
  }),

  skill_run: tool({
    description:
      'Chạy một action của skill trên dịch vụ, không cần snapshot từng bước. ' +
      'Trả về kết quả gọn; nếu một bước không khớp, trả snapshot trang tại đó để làm tiếp bằng các tool browser_*.',
    schema: z.object({
      service,
      skill: z.string(),
      action: z.string(),
      args: z.record(z.string(), z.union([z.string(), z.number()])).optional().describe('tham số của action')
    }),
    run: (a, { skills, browser }) => runSkill(skills, browser, a.service, a.skill, a.action, a.args ?? {})
  }),

  // Hermes' skill_manage, narrowed: the agent writes rules (SKILL.md) and step lists, never code
  skill_manage: tool({
    description:
      'Tạo hoặc sửa skill để lần sau làm nhanh và đúng hơn. action: create (name, recipe = id nền tảng vd. "gmail", ' +
      'description một dòng, content = thân SKILL.md: quy trình, quy tắc, tham số các action) | patch (name, old_text, new_text: ' +
      'thay đúng một đoạn của SKILL.md) | write_action (name, action_name, steps: mảng bước, mỗi bước một object có đúng một khoá ' +
      `navigate/click/type/press/wait/waitGone, phần tử tìm theo {role, name} như nhãn trong snapshot, không dùng số ref; vd. ${STEP_EXAMPLE}) | ` +
      'delete (name; chuyển vào lưu trữ). ' +
      'patch, delete và ghi đè action có sẵn cần skill_view skill đó trước trong cùng lượt.',
    schema: z.object({
      action: z.enum(['create', 'patch', 'write_action', 'delete']),
      name: z.string(),
      recipe: z.string().optional(),
      description: z.string().optional(),
      content: z.string().optional(),
      old_text: z.string().optional(),
      new_text: z.string().optional(),
      action_name: z.string().optional(),
      steps: z.array(z.record(z.string(), z.unknown())).optional()
    }),
    run: (a, { skills, viewedSkills }) => {
      const existing = skills.get(a.name)
      const overwrites = a.action === 'write_action' && existing?.files[`actions/${a.action_name}.json`] !== undefined
      if ((a.action === 'patch' || a.action === 'delete' || overwrites) && !viewedSkills?.has(a.name))
        return `Chưa đọc skill "${a.name}" trong lượt này: gọi skill_view("${a.name}") rồi sửa dựa trên nội dung vừa nhận.`
      if (a.action === 'create') return skills.create(a.name, a.recipe ?? '', a.description ?? '', a.content ?? '')
      if (a.action === 'patch') return skills.patch(a.name, a.old_text ?? '', a.new_text ?? '')
      if (a.action === 'write_action') return skills.writeAction(a.name, a.action_name ?? '', a.steps)
      return skills.remove(a.name)
    }
  })
}
