import { t } from '../../../../main/desktop/i18n'
import { useEffect, useState } from 'react'
import { PROVIDERS } from '../../../../main/desktop/recipes'
import type { AppSettings } from '../../../../main/desktop/settings'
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
    <Page title="Model">
      <Card title={t('Nhà cung cấp và model')}>
        <Field label={t('Nhà cung cấp')}>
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
                {p.available ? '' : ` ${t('(sắp có)')}`}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Model">
          <ModelSelect value={s.llmModel} models={models} onChange={(m) => set('llmModel', m)} />
        </Field>
        <Field label={t('Mức suy luận mặc định')}>
          <select className={inputClass} value={s.llmEffort} onChange={(e) => set('llmEffort', e.target.value as AppSettings['llmEffort'])}>
            {EFFORTS.map((x) => (
              <option key={x.value} value={x.value}>
                {t(x.label)}
              </option>
            ))}
          </select>
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={s.llmVision} onChange={(e) => set('llmVision', e.target.checked)} />
          {t('Model đọc được ảnh: trợ lý nhìn ảnh trang khi thao tác trình duyệt (tắt với model chỉ nhận chữ)')}
        </label>
      </Card>
      <Card title={t('Kết nối')}>
        <Field
          label={`API key ${current.name}`}
        >
          <input
            className={inputClass}
            type="password"
            autoComplete="off"
            placeholder={providerHasKey ? t('•••••• (đã lưu, nhập để thay)') : ''}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
        </Field>
        <Field label="Proxy HTTP">
          <input className={inputClass} value={s.httpProxy} onChange={(e) => set('httpProxy', e.target.value)} />
        </Field>
      </Card>
      <SaveBar status={status} onSave={() => void save({ llmApiKey: apiKey }).then((ok) => ok && setApiKey(''))} />
    </Page>
  )
}
