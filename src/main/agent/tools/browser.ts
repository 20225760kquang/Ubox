import { z } from 'zod'
import { ref, service, tool } from './define'

/** Drive the pages of the user's logged-in services: the visible webview in chat, hidden windows in cron runs. */
export const BROWSER_TOOLS = {
  browser_list_services: tool({
    description: 'Liệt kê các dịch vụ web (Facebook, Gmail, Zalo…) người dùng đã thêm vào app, kèm id và URL hiện tại.',
    schema: z.object({}),
    run: (_a, { browser }) => browser.listServices()
  }),

  browser_snapshot: tool({
    description:
      'Mở trang của dịch vụ và chụp snapshot dạng text theo cây trợ năng của trình duyệt: mỗi dòng [id] là một phần tử hoặc đoạn chữ theo thứ tự trang, link kèm → url.',
    schema: z.object({ service }),
    run: (a, { browser }) => browser.snapshot(a.service)
  }),

  browser_click: tool({
    description:
      'Click vào phần tử hoặc dòng chữ theo id. Không bấm nếu nó bị che hoặc disabled (báo lý do). Trả về trang có thay đổi không, kèm snapshot mới.',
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

  browser_screenshot: tool({
    description:
      'Chụp ảnh trang đang mở làm bằng chứng cho người dùng kiểm chứng; truyền ref của một mục (bài viết, tin nhắn, mail) để ' +
      'chụp đúng mục đó. Ảnh hiện dưới câu trả lời kèm link nguồn, không gửi lại cho bạn. Chỉ chụp kết quả chính, ít ảnh.',
    schema: z.object({ service, ref: ref.optional() }),
    run: async (a, { browser, attach }) => {
      if (!attach) return 'Lần chạy này không đính kèm được ảnh; dẫn link nguồn trong câu trả lời.'
      const { text, ...shot } = await browser.screenshot(a.service, a.ref)
      const n = attach(shot)
      return n
        ? `Đã đính kèm ảnh ${n}: ${shot.url}\nẢnh chụp vùng bắt đầu bằng: "${text}". Sai mục thì chụp lại đúng ref. ` +
            `Ảnh tự hiện dưới câu trả lời; ghi "(ảnh ${n})" cạnh ý nó chứng minh.`
        : 'Đã đủ số ảnh cho lượt này, không đính kèm thêm; dẫn link nguồn trong câu trả lời.'
    }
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

  browser_read_text: tool({
    description: 'Đọc toàn bộ nội dung text chính của trang đang mở (tối đa 12.000 ký tự), dùng để tóm tắt hoặc trả lời câu hỏi.',
    schema: z.object({ service }),
    run: (a, { browser }) => browser.readText(a.service)
  })
}
