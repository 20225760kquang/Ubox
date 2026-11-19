import { LANGUAGES, t } from '../../../main/i18n'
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
      setMessage(password ? t('Đã đặt mật khẩu. Nhấn Ctrl+Shift+L để khoá.') : t('Đã bỏ khoá ứng dụng.'))
    } catch {
      setMessage(t('Mật khẩu hiện tại không đúng'))
    }
  }

  return (
    <section className="space-y-3 rounded-lg bg-white p-5 ring-1 ring-slate-200">
      <h2 className="font-medium">{t('Khoá ứng dụng')}</h2>
      <p className="text-xs text-slate-500">{t('Khi đặt mật khẩu, app cấp một mã khôi phục để dùng nếu quên. Mất cả mật khẩu lẫn mã thì không mở khoá được, trừ khi xoá dữ liệu ứng dụng.')}</p>
      {code && <RecoveryCode code={code} onDone={() => setCode(null)} />}
      {enabled && <input aria-label={t('Mật khẩu hiện tại')} className={inputClass} type="password" placeholder={t('Mật khẩu hiện tại')} value={current} onChange={(e) => setCurrent(e.target.value)} />}
      <input aria-label={t('Mật khẩu mới')} className={inputClass} type="password" placeholder={t('Mật khẩu mới')} value={next} onChange={(e) => setNext(e.target.value)} />
      <div className="flex items-center gap-2">
        <Button type="button" disabled={!next} onClick={() => void apply(next)}>
          {enabled ? t('Đổi mật khẩu') : t('Đặt mật khẩu')}
        </Button>
        {enabled && (
          <Button type="button" variant="danger" onClick={() => void apply('')}>
            {t('Bỏ khoá')}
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
          <h1 className="text-xl font-semibold">{t('Cài đặt')}</h1>
          <p className="mt-1 text-sm text-slate-500">{t('Cài đặt chung của ứng dụng. Model, kênh chat, bộ nhớ và việc tự động của trợ lý nằm trong khu Trợ lý Ubox (ô đầu sidebar).')}</p>
        </div>

        <section className="space-y-4 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">{t('Tài khoản Telegram')}</h2>
          <p className="text-xs text-slate-500">
            {t('Đăng nhập tài khoản Telegram của bạn (MTProto) để tin nhắn vào Hộp thư và trợ lý gửi trả lời sau khi bạn duyệt. Muốn chat với trợ lý qua bot Telegram, xem Trợ lý Ubox → Kênh.')}
          </p>
          <Field label="api_id" hint={t('Tạo tại my.telegram.org → API development tools')}>
            <input className={inputClass} value={s.telegramApiId} onChange={(e) => set('telegramApiId', e.target.value)} />
          </Field>
          <Field label="api_hash">
            <input
              className={inputClass}
              type="password"
              placeholder={hasSecret.telegramApiHash ? t('•••••• (đã lưu, nhập để thay)') : ''}
              value={apiHash}
              onChange={(e) => setApiHash(e.target.value)}
            />
          </Field>
          <Field label={t('Proxy cho Telegram')} hint={t('http://host:port hoặc socks5://host:port; trống = kết nối trực tiếp')}>
            <input className={inputClass} value={s.telegramProxy} onChange={(e) => set('telegramProxy', e.target.value)} />
          </Field>
        </section>

        <section className="space-y-4 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">{t('Nhắc nhở')}</h2>
          <Field label={t('Nhắc tin cần trả lời sau (phút)')} hint={t('0 = tắt nhắc nhở')}>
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
          <h2 className="font-medium">{t('Ứng dụng')}</h2>
          <Field label="Language · Ngôn ngữ">
            <select className={inputClass} value={s.language} onChange={(e) => set('language', e.target.value as AppSettings['language'])}>
              {LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('Giao diện')}>
            <select className={inputClass} value={s.theme} onChange={(e) => set('theme', e.target.value as AppSettings['theme'])}>
              <option value="system">{t('Theo hệ thống')}</option>
              <option value="light">{t('Sáng')}</option>
              <option value="dark">{t('Tối')}</option>
            </select>
          </Field>
          <Field label={t('Tự ngủ đông dịch vụ không dùng sau (phút)')} hint={t('0 = không tự ngủ đông. Dịch vụ ngủ đông giải phóng RAM, giữ đăng nhập, nhưng không nhận thông báo cho tới khi mở lại')}>
            <input className={inputClass} type="number" min={0} value={s.hibernateMinutes} onChange={(e) => set('hibernateMinutes', Number(e.target.value))} />
          </Field>
          <Field label={t('Thư mục tải xuống')} hint={t('Trống = thư mục Tải xuống của hệ thống')}>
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
                {t('Chọn')}
              </Button>
            </div>
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={s.askDownloadPath} onChange={(e) => set('askDownloadPath', e.target.checked)} />
            {t('Luôn hỏi nơi lưu khi tải tệp')}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={s.closeToTray} onChange={(e) => set('closeToTray', e.target.checked)} />
            {t('Đóng cửa sổ thì chạy nền trong khay hệ thống')}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={s.autoStart} onChange={(e) => set('autoStart', e.target.checked)} />
            {t('Tự khởi động cùng hệ thống (ẩn trong khay)')}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={s.soundMuted} onChange={(e) => set('soundMuted', e.target.checked)} />
            {t('Tắt âm thanh toàn app')}
          </label>
        </section>

        <section className="space-y-3 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">{t('Tự khoá')}</h2>
          <Field label={t('Khoá sau khi máy không dùng (phút)')} hint={t('0 = không tự khoá; cần đặt mật khẩu ở mục dưới')}>
            <input className={inputClass} type="number" min={0} value={s.lockIdleMinutes} onChange={(e) => set('lockIdleMinutes', Number(e.target.value))} />
          </Field>
        </section>

        <SaveBar status={status} label={t('Lưu cài đặt')} onSave={() => void save({ telegramApiHash: apiHash }).then((ok) => ok && setApiHash(''))} />

        <AppLockSection />
      </div>
    </div>
  )
}
