import { useEffect, useState } from 'react'
import { PROVIDERS } from '../../../../main/recipes'
import type { AppSettings } from '../../../../main/settings'
import { inputClass } from '../../ui'
import { ModelSelect } from '../ModelSelect'
import { Card, Field, Page, SaveBar, useSettingsForm } from '../form'

const KEY_PAGE: Record<string, string> = {
  openrouter: 'openrouter.ai/keys',
  together: 'api.together.ai/settings/api-keys'
}

const EFFORTS: { value: AppSettings['llmEffort']; label: string }[] = [
  { value: '', label: 'Mặc định của model' },
  { value: 'low', label: 'Thấp' },
  { value: 'medium', label: 'Trung bình' },
  { value: 'high', label: 'Cao' }
]

/** Provider, model, key and proxy the agent uses everywhere: chat, Telegram, background jobs, titles. */
export default function ModelPage(): React.ReactNode {
  const { s, set, save, hasSecret, status } = useSettingsForm()
  const [apiKey, setApiKey] = useState('')
  const [models, setModels] = useState<string[]>([])
  const provider = s?.llmProvider
  const providerHasKey = provider ? hasSecret.llmApiKeys[provider] : false

  useEffect(() => {
    if (!provider) return
    // Only for the dropdown; typing a model id still works when the list cannot load
    window.api.ai.models(provider).then(setModels, () => setModels([]))
  }, [provider, providerHasKey])

  if (!s) return null
  const current = PROVIDERS.find((p) => p.id === s.llmProvider) ?? PROVIDERS[0]

  return (
    <Page title="Model" intro="Mô hình AI mà trợ lý dùng ở mọi nơi: chat trên máy, Telegram, việc tự động và đặt tên cuộc trò chuyện.">
      <Card title="Nhà cung cấp và model">
        <Field label="Nhà cung cấp" hint="Hiện hỗ trợ OpenRouter và Together AI">
          <select
            className={inputClass}
            value={s.llmProvider}
            onChange={(e) => {
              const p = PROVIDERS.find((x) => x.id === e.target.value)!
              set('llmProvider', p.id)
              set('llmModel', p.defaultModel)
              setApiKey('')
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
          }`}
        >
          <ModelSelect value={s.llmModel} models={models} onChange={(m) => set('llmModel', m)} />
        </Field>
        <Field label="Mức suy luận mặc định" hint="Đổi nhanh được ở ô nhập của chat; chỉ áp cho chat, không áp cho việc tự động">
          <select className={inputClass} value={s.llmEffort} onChange={(e) => set('llmEffort', e.target.value as AppSettings['llmEffort'])}>
            {EFFORTS.map((x) => (
              <option key={x.value} value={x.value}>
                {x.label}
              </option>
            ))}
          </select>
        </Field>
      </Card>
      <Card title="Kết nối">
        <Field
          label={`API key ${current.name}`}
          hint={`Tạo tại ${KEY_PAGE[current.id] ?? current.baseUrl} · mỗi nhà cung cấp một key riêng, lưu mã hoá bằng keyring của hệ điều hành`}
        >
          <input
            className={inputClass}
            type="password"
            autoComplete="off"
            placeholder={providerHasKey ? '•••••• (đã lưu, nhập để thay)' : ''}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
        </Field>
        <Field label="Proxy HTTP" hint='Cho các lệnh gọi AI và bot Telegram · trống = dùng biến môi trường HTTPS_PROXY; "direct" = không dùng proxy'>
          <input className={inputClass} value={s.httpProxy} onChange={(e) => set('httpProxy', e.target.value)} />
        </Field>
      </Card>
      <SaveBar status={status} onSave={() => void save({ llmApiKey: apiKey }).then((ok) => ok && setApiKey(''))} />
    </Page>
  )
}
