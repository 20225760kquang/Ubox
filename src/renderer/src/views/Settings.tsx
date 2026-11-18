import { useEffect, useState } from 'react'
import type { AppSettings } from '../../../main/settings'
import { RecoveryCode } from './LockScreen'
import { Button, inputClass } from '../ui'
import { Field, SaveBar, useSettingsForm } from './form'

function AppLockSection(): React.ReactNode {
  const [enabled, setEnabled] = useState(false)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [message, setMessage] = useState('')
  const [code, setCode] = useState<string | null>(null)

  useEffect(() => {
    void window.api.lock.status().then((s) => setEnabled(s.enabled))
  }, [])

  const apply = async (password: string): Promise<void> => {
    try {
      setCode(await window.api.lock.set(password, current))
      setEnabled(Boolean(password))
      setCurrent('')
      setNext('')
      setMessage(password ? 'Đã đặt mật khẩu. Nhấn Ctrl+Shift+L để khoá.' : 'Đã bỏ khoá ứng dụng.')
    } catch {
      setMessage('Mật khẩu hiện tại không đúng')
    }
  }

  return (
    <section className="space-y-3 rounded-lg bg-white p-5 ring-1 ring-slate-200">
      <h2 className="font-medium">Khoá ứng dụng</h2>
      <p className="text-xs text-slate-500">Khi đặt mật khẩu, app cấp một mã khôi phục để dùng nếu quên. Mất cả mật khẩu lẫn mã thì không mở khoá được, trừ khi xoá dữ liệu ứng dụng.</p>
      {code && <RecoveryCode code={code} onDone={() => setCode(null)} />}
      {enabled && <input aria-label="Mật khẩu hiện tại" className={inputClass} type="password" placeholder="Mật khẩu hiện tại" value={current} onChange={(e) => setCurrent(e.target.value)} />}
      <input aria-label="Mật khẩu mới" className={inputClass} type="password" placeholder="Mật khẩu mới" value={next} onChange={(e) => setNext(e.target.value)} />
      <div className="flex items-center gap-2">
        <Button type="button" disabled={!next} onClick={() => void apply(next)}>
          {enabled ? 'Đổi mật khẩu' : 'Đặt mật khẩu'}
        </Button>
        {enabled && (
          <Button type="button" variant="danger" onClick={() => void apply('')}>
            Bỏ khoá
          </Button>
        )}
        <span role="status" className="text-sm text-slate-500">{message}</span>
      </div>
    </section>
  )
}

export default function Settings(): React.ReactNode {
  const { s, set, save, hasSecret, status } = useSettingsForm()
  const [apiHash, setApiHash] = useState('')
  if (!s) return null

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <div>
          <h1 className="text-xl font-semibold">Cài đặt</h1>
          <p className="mt-1 text-sm text-slate-500">Cài đặt chung của ứng dụng. Model, kênh chat, bộ nhớ và việc tự động của trợ lý nằm trong khu Trợ lý Ubox (ô đầu sidebar).</p>
        </div>

        <section className="space-y-4 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">Tài khoản Telegram</h2>
          <p className="text-xs text-slate-500">
            Đăng nhập tài khoản Telegram của bạn (MTProto) để tin nhắn vào Hộp thư và trợ lý gửi trả lời sau khi bạn duyệt. Muốn chat với trợ lý qua bot Telegram, xem
            Trợ lý Ubox → Kênh.
          </p>
          <Field label="api_id" hint="Tạo tại my.telegram.org → API development tools">
            <input className={inputClass} value={s.telegramApiId} onChange={(e) => set('telegramApiId', e.target.value)} />
          </Field>
          <Field label="api_hash">
            <input
              className={inputClass}
              type="password"
              placeholder={hasSecret.telegramApiHash ? '•••••• (đã lưu, nhập để thay)' : ''}
              value={apiHash}
              onChange={(e) => setApiHash(e.target.value)}
            />
          </Field>
          <Field label="Proxy cho Telegram" hint="http://host:port hoặc socks5://host:port; trống = kết nối trực tiếp">
            <input className={inputClass} value={s.telegramProxy} onChange={(e) => set('telegramProxy', e.target.value)} />
          </Field>
        </section>

        <section className="space-y-4 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">Nhắc nhở</h2>
          <Field label="Nhắc tin cần trả lời sau (phút)" hint="0 = tắt nhắc nhở">
            <input
              className={inputClass}
              type="number"
              min={0}
              value={s.reminderMinutes}
              onChange={(e) => set('reminderMinutes', Number(e.target.value))}
            />
          </Field>
        </section>

        <section className="space-y-3 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">Ứng dụng</h2>
          <Field label="Giao diện">
            <select className={inputClass} value={s.theme} onChange={(e) => set('theme', e.target.value as AppSettings['theme'])}>
              <option value="system">Theo hệ thống</option>
              <option value="light">Sáng</option>
              <option value="dark">Tối</option>
            </select>
          </Field>
          <Field label="Tự ngủ đông dịch vụ không dùng sau (phút)" hint="0 = không tự ngủ đông. Dịch vụ ngủ đông giải phóng RAM, giữ đăng nhập, nhưng không nhận thông báo cho tới khi mở lại">
            <input className={inputClass} type="number" min={0} value={s.hibernateMinutes} onChange={(e) => set('hibernateMinutes', Number(e.target.value))} />
          </Field>
          <Field label="Thư mục tải xuống" hint="Trống = thư mục Tải xuống của hệ thống">
            <div className="flex gap-2">
              <input className={inputClass} value={s.downloadDir} onChange={(e) => set('downloadDir', e.target.value)} />
              <Button
                variant="secondary"
                type="button"
                onClick={(e) => {
                  e.preventDefault()
                  void window.api.downloads.chooseDir().then((dir) => dir && set('downloadDir', dir))
                }}
              >
                Chọn
              </Button>
            </div>
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={s.askDownloadPath} onChange={(e) => set('askDownloadPath', e.target.checked)} />
            Luôn hỏi nơi lưu khi tải tệp
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={s.closeToTray} onChange={(e) => set('closeToTray', e.target.checked)} />
            Đóng cửa sổ thì chạy nền trong khay hệ thống
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={s.autoStart} onChange={(e) => set('autoStart', e.target.checked)} />
            Tự khởi động cùng hệ thống (ẩn trong khay)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={s.soundMuted} onChange={(e) => set('soundMuted', e.target.checked)} />
            Tắt âm thanh toàn app
          </label>
        </section>

        <section className="space-y-3 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">Tự khoá</h2>
          <Field label="Khoá sau khi máy không dùng (phút)" hint="0 = không tự khoá; cần đặt mật khẩu ở mục dưới">
            <input className={inputClass} type="number" min={0} value={s.lockIdleMinutes} onChange={(e) => set('lockIdleMinutes', Number(e.target.value))} />
          </Field>
        </section>

        <SaveBar status={status} label="Lưu cài đặt" onSave={() => void save({ telegramApiHash: apiHash }).then((ok) => ok && setApiHash(''))} />

        <AppLockSection />
      </div>
    </div>
  )
}
