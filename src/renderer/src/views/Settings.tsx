import { useEffect, useState } from 'react'
import type { AppSettings } from '../../../main/settings'
import { SOCIAL_SOURCES, type SocialSource } from '../../../main/connectors/types'
import { Button, inputClass, SOURCE_LABEL } from '../ui'

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }): React.ReactNode {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="block text-xs text-slate-500">{hint}</span>}
    </label>
  )
}

export default function Settings({ onSaved }: { onSaved: () => void }): React.ReactNode {
  const [s, setS] = useState<AppSettings | null>(null)
  const [hasSecret, setHasSecret] = useState({ llmApiKey: false, telegramApiHash: false })
  const [llmApiKey, setLlmApiKey] = useState('')
  const [apiHash, setApiHash] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    void window.api.settings.get().then((r) => {
      setS(r.settings)
      setHasSecret(r.secrets)
    })
  }, [])

  if (!s) return null
  const set = <K extends keyof AppSettings>(k: K, v: AppSettings[K]): void => setS({ ...s, [k]: v })

  const save = async (): Promise<void> => {
    await window.api.settings.update(s, {
      ...(llmApiKey ? { llmApiKey } : {}),
      ...(apiHash ? { telegramApiHash: apiHash } : {})
    })
    setHasSecret({ llmApiKey: hasSecret.llmApiKey || !!llmApiKey, telegramApiHash: hasSecret.telegramApiHash || !!apiHash })
    setLlmApiKey('')
    setApiHash('')
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
    onSaved()
  }

  const toggleSocial = (src: SocialSource, on: boolean): void =>
    set('enabledSocial', on ? [...s.enabledSocial, src] : s.enabledSocial.filter((x) => x !== src))

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <h1 className="text-xl font-semibold">Cài đặt</h1>

        <section className="space-y-4 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">Mô hình AI (tương thích OpenAI)</h2>
          <Field label="Base URL" hint="Ví dụ gateway LiteLLM/aigw, https://api.openai.com/v1, hoặc http://localhost:11434/v1">
            <input className={inputClass} value={s.llmBaseUrl} onChange={(e) => set('llmBaseUrl', e.target.value)} />
          </Field>
          <Field label="Model">
            <input className={inputClass} value={s.llmModel} onChange={(e) => set('llmModel', e.target.value)} />
          </Field>
          <Field label="API key" hint="Lưu mã hoá bằng keyring của hệ điều hành">
            <input
              className={inputClass}
              type="password"
              placeholder={hasSecret.llmApiKey ? '•••••• (đã lưu, nhập để thay)' : ''}
              value={llmApiKey}
              onChange={(e) => setLlmApiKey(e.target.value)}
            />
          </Field>
          <Field label="Proxy HTTP cho AI" hint='Trống = dùng biến môi trường HTTPS_PROXY; "direct" = không dùng proxy'>
            <input className={inputClass} value={s.httpProxy} onChange={(e) => set('httpProxy', e.target.value)} />
          </Field>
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
          <h2 className="font-medium">Nhắc nhở & mạng xã hội</h2>
          <Field label="Nhắc tin cần trả lời sau (phút)" hint="0 = tắt nhắc nhở">
            <input
              className={inputClass}
              type="number"
              min={0}
              value={s.reminderMinutes}
              onChange={(e) => set('reminderMinutes', Number(e.target.value))}
            />
          </Field>
          <div className="space-y-1">
            <span className="text-sm font-medium text-slate-700">Mạng xã hội hiển thị</span>
            {SOCIAL_SOURCES.map((src) => (
              <label key={src} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={s.enabledSocial.includes(src)}
                  onChange={(e) => toggleSocial(src, e.target.checked)}
                />
                {SOURCE_LABEL[src]}
              </label>
            ))}
          </div>
        </section>

        <div className="flex items-center justify-end gap-3">
          {saved && <span className="text-sm text-green-600">Đã lưu</span>}
          <Button onClick={() => void save()}>Lưu cài đặt</Button>
        </div>
      </div>
    </div>
  )
}
