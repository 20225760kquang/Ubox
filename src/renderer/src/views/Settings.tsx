import { useEffect, useRef, useState } from 'react'
import type { AppSettings } from '../../../main/settings'
import { MAX_INTEREST_CHARS, MAX_PROFILE_CHARS, PROVIDERS } from '../../../main/recipes'
import { RecoveryCode } from './LockScreen'
import { ModelSelect } from './ModelSelect'
import type { BotStatus } from '../../../main/channels/telegram-bot'
import { Button, inputClass } from '../ui'

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }): React.ReactNode {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="block text-xs text-slate-500">{hint}</span>}
    </label>
  )
}

const KEY_PAGE: Record<string, string> = {
  openrouter: 'openrouter.ai/keys',
  together: 'api.together.ai/settings/api-keys'
}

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
  const [s, setS] = useState<AppSettings | null>(null)
  const [hasSecret, setHasSecret] = useState<{ llmApiKeys: Record<string, boolean>; telegramApiHash: boolean; telegramBotToken: boolean }>({
    llmApiKeys: {},
    telegramApiHash: false,
    telegramBotToken: false
  })
  const [botToken, setBotToken] = useState('')
  const [bot, setBot] = useState<BotStatus>({ state: 'off' })
  const [error, setError] = useState('')
  const [llmApiKey, setLlmApiKey] = useState('')
  const [apiHash, setApiHash] = useState('')
  const [saved, setSaved] = useState(false)
  const [models, setModels] = useState<string[]>([])
  const [activity, setActivity] = useState<{ count: number; busy: boolean; error: string }>({ count: 0, busy: false, error: '' })
  const loaded = useRef<AppSettings | null>(null)
  useEffect(() => {
    void window.api.telegramBot.status().then(setBot)
    return window.api.telegramBot.onStatus(setBot)
  }, [])

  useEffect(() => {
    void window.api.settings.get().then((r) => {
      setS(r.settings)
      loaded.current = r.settings
      setHasSecret(r.secrets)
    })
    void window.api.activity.stats().then((st) => setActivity((a) => ({ ...a, count: st.count })))
  }, [])

  const provider = s?.llmProvider
  const providerHasKey = provider ? hasSecret.llmApiKeys[provider] : false
  useEffect(() => {
    if (!provider) return
    // Only for autocomplete; typing a model id still works when the list cannot load
    window.api.ai.models(provider).then(setModels, () => setModels([]))
  }, [provider, providerHasKey])

  if (!s) return null
  const current = PROVIDERS.find((p) => p.id === s.llmProvider) ?? PROVIDERS[0]
  const set = <K extends keyof AppSettings>(k: K, v: AppSettings[K]): void => setS({ ...s, [k]: v })

  const save = async (): Promise<void> => {
    // Only what changed here: the top bar can flip other settings while this page is open
    const patch = Object.fromEntries(Object.entries(s).filter(([k, v]) => v !== loaded.current?.[k as keyof AppSettings]))
    setError('')
    try {
      await window.api.settings.update(patch, {
        ...(llmApiKey ? { llmApiKey } : {}),
        ...(apiHash ? { telegramApiHash: apiHash } : {}),
        ...(botToken ? { telegramBotToken: botToken } : {})
      })
    } catch (e) {
      setError(String(e).replace(/^Error: (Error invoking remote method '[^']+': )?(Error: )?/, ''))
      return
    }
    loaded.current = s
    setHasSecret({
      llmApiKeys: { ...hasSecret.llmApiKeys, [s.llmProvider]: hasSecret.llmApiKeys[s.llmProvider] || !!llmApiKey },
      telegramApiHash: hasSecret.telegramApiHash || !!apiHash,
      telegramBotToken: hasSecret.telegramBotToken || !!botToken
    })
    setLlmApiKey('')
    setApiHash('')
    setBotToken('')
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <h1 className="text-xl font-semibold">Cài đặt</h1>

        <section className="space-y-4 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">Mô hình AI</h2>
          <Field label="Nhà cung cấp" hint="Bản MVP tích hợp OpenRouter và Together AI; các nhà cung cấp khác sẽ có sau">
            <select
              className={inputClass}
              value={s.llmProvider}
              onChange={(e) => {
                const p = PROVIDERS.find((x) => x.id === e.target.value)!
                setS({ ...s, llmProvider: p.id, llmModel: p.defaultModel })
                setLlmApiKey('')
              }}
            >
              {PROVIDERS.map((p) => (
                <option key={p.id} value={p.id} disabled={!p.available}>
                  {p.name}
                  {p.available ? '' : ' (sắp có)'}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Model"
            hint={`${models.length ? `${models.length} model chat từ API của ${current.name}` : `Mã model của ${current.name}, ví dụ ${current.defaultModel}`}${
              current.id === 'together' && !providerHasKey ? ' · lưu API key để tải danh sách' : ''
            } · model này cũng dùng để đặt tên cuộc trò chuyện`}
          >
            <ModelSelect value={s.llmModel} models={models} onChange={(m) => set('llmModel', m)} />
          </Field>
          <Field
            label={`API key ${current.name}`}
            hint={`Tạo tại ${KEY_PAGE[current.id] ?? current.baseUrl} · mỗi nhà cung cấp một key riêng, lưu mã hoá bằng keyring của hệ điều hành`}
          >
            <input
              className={inputClass}
              type="password"
              placeholder={providerHasKey ? '•••••• (đã lưu, nhập để thay)' : ''}
              value={llmApiKey}
              onChange={(e) => setLlmApiKey(e.target.value)}
            />
          </Field>
          <Field label="Proxy HTTP cho AI" hint='Trống = dùng biến môi trường HTTPS_PROXY; "direct" = không dùng proxy'>
            <input className={inputClass} value={s.httpProxy} onChange={(e) => set('httpProxy', e.target.value)} />
          </Field>
        </section>

        <section className="space-y-3 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">Hồ sơ của bạn</h2>
          <p className="text-xs text-slate-500">
            Trợ lý và các việc tự động dùng hồ sơ này để hiểu bạn cần gì. Chỉ bạn viết được; nội dung trang web không bao giờ được ghi vào đây.
          </p>
          <textarea
            aria-label="Hồ sơ của bạn"
            className={`${inputClass} min-h-24`}
            maxLength={MAX_PROFILE_CHARS}
            placeholder="Vd. Sinh viên năm 4 CNTT, quan tâm học bổng thạc sĩ ở châu Âu; không cần tin tuyển dụng; báo cáo ngắn gọn."
            value={s.userProfile}
            onChange={(e) => set('userProfile', e.target.value)}
          />
          <p className="text-right text-xs text-slate-400">
            {s.userProfile.length}/{MAX_PROFILE_CHARS}
          </p>
        </section>

        <section className="space-y-3 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">Học từ thói quen</h2>
          <p className="text-xs text-slate-500">
            Ubox ghi địa chỉ (không kèm tham số), tiêu đề và thời gian bạn xem từng trang, cùng cuộc trò chuyện bạn mở, rồi rút ra sở thích để
            xếp ưu tiên hộp thư, lọc báo cáo và gợi ý theo dõi. Chỉ lưu trên máy này 30 ngày; chỉ tiêu đề và địa chỉ được gửi tới AI, không
            gửi nội dung bài hay tin nhắn. Đã ghi {activity.count} lượt trong 30 ngày.
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={s.learnFromActivity} onChange={(e) => set('learnFromActivity', e.target.checked)} />
            Học từ thói quen dùng app
          </label>
          <textarea
            aria-label="Sở thích đã học"
            className={`${inputClass} min-h-24`}
            maxLength={MAX_INTEREST_CHARS}
            placeholder="Chưa có. Ubox tự cập nhật mỗi vài giờ khi bạn dùng app; bạn có thể sửa hoặc xoá dòng không đúng."
            value={s.interestProfile}
            onChange={(e) => set('interestProfile', e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={activity.busy}
              onClick={() => {
                setActivity({ ...activity, busy: true, error: '' })
                window.api.activity.learn().then(
                  (interestProfile) => {
                    setS({ ...s, interestProfile })
                    if (loaded.current) loaded.current = { ...loaded.current, interestProfile }
                    setActivity((a) => ({ ...a, busy: false }))
                  },
                  (e: unknown) => setActivity((a) => ({ ...a, busy: false, error: String(e).replace(/^Error: (Error invoking remote method '[^']+': )?(Error: )?/, '') }))
                )
              }}
            >
              {activity.busy ? 'Đang học…' : 'Cập nhật ngay'}
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => {
                if (!confirm('Xoá toàn bộ dữ liệu thói quen và sở thích đã học?')) return
                void window.api.activity.clear().then(() => {
                  setS({ ...s, interestProfile: '' })
                  if (loaded.current) loaded.current = { ...loaded.current, interestProfile: '' }
                  setActivity({ count: 0, busy: false, error: '' })
                })
              }}
            >
              Xoá dữ liệu thói quen
            </Button>
            {activity.error && <span role="alert" className="text-sm text-red-600">{activity.error}</span>}
          </div>
        </section>

        <section className="space-y-4 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">Telegram</h2>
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
          <div className="flex items-center gap-3">
            <h2 className="flex-1 font-medium">Kênh Telegram (bot)</h2>
            <span role="status" className={`text-xs ${bot.state === 'error' ? 'text-red-600' : bot.state === 'connected' && !bot.error ? 'text-green-700' : bot.state === 'connected' ? 'text-amber-800' : 'text-slate-400'}`}>
              {bot.state === 'connected' ? `Đang chạy · @${bot.username}${bot.error ? ` · ${bot.error}` : ''}` : bot.state === 'connecting' ? 'Đang kết nối…' : bot.state === 'error' ? bot.error : 'Đang tắt'}
            </span>
          </div>
          <p className="text-sm text-slate-500">
            Chat với trợ lý và nhận báo cáo, đề xuất gửi tin (có nút duyệt) qua Telegram khi không ngồi ở máy. Máy chạy Ubox cần đang bật. Chỉ user ID trong danh sách
            mới dùng được bot.
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={s.telegramBotEnabled} onChange={(e) => set('telegramBotEnabled', e.target.checked)} />
            Bật kênh Telegram
          </label>
          <Field label="Bot token" hint="Nhắn /newbot cho @BotFather trên Telegram để tạo bot và nhận token · lưu mã hoá bằng keyring của hệ điều hành">
            <input
              className={inputClass}
              type="password"
              autoComplete="off"
              placeholder={hasSecret.telegramBotToken ? '•••••• (đã lưu, nhập để thay)' : '123456789:ABC…'}
              value={botToken}
              onChange={(e) => setBotToken(e.target.value)}
            />
          </Field>
          <Field label="User ID được phép" hint="Số ID Telegram của bạn, nhiều ID cách nhau bằng dấu phẩy · chưa biết ID: bật kênh, lưu, rồi nhắn /start cho bot, bot sẽ trả lời ID của bạn">
            <input className={inputClass} inputMode="numeric" placeholder="123456789" value={s.telegramBotUsers} onChange={(e) => set('telegramBotUsers', e.target.value)} />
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

        <div className="flex items-center justify-end gap-3">
          {error && <span role="alert" className="text-sm text-red-600">{error}</span>}
          {saved && <span className="text-sm text-green-600">Đã lưu</span>}
          <Button onClick={() => void save()}>Lưu cài đặt</Button>
        </div>

        <AppLockSection />
      </div>
    </div>
  )
}
