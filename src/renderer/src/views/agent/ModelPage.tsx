import { t } from '../../../../shared/i18n'
import { useEffect, useState } from 'react'
import { PROVIDERS } from '../../../../shared/providers'
import type { AppSettings } from '../../../../main/desktop/settings'
import { inputClass } from '../../ui'
import { ModelSelect } from './ModelSelect'
import { Card, Field, Page, SaveBar, useSettingsForm } from '../../ui/form'
import { api } from '../../api'

const EFFORTS: { value: AppSettings['llmEffort']; label: string }[] = [
  { value: '', label: 'Mặc định của model' },
  { value: 'low', label: 'Thấp' },
  { value: 'medium', label: 'Trung bình' },
  { value: 'high', label: 'Cao' }
]

/** Provider, base URL, key, model and effort the agent uses everywhere, in Cline's order. */
export default function ModelPage(): React.ReactNode {
  const { s, set, save, hasSecret, status } = useSettingsForm()
  const [apiKey, setApiKey] = useState('')
  const [models, setModels] = useState<string[]>([])
  const provider = s?.llmProvider
  const providerHasKey = provider ? hasSecret.llmApiKeys[provider] : false

  const custom = PROVIDERS.find((p) => p.id === provider)?.custom
  const baseUrl = custom ? s?.llmBaseUrl : undefined
  useEffect(() => {
    if (!provider) return
    // Only for the dropdown; typing a model id still works when the list cannot load. Waits for the base URL to settle.
    const timer = setTimeout(() => void api.ai.models.query({ providerId: provider, baseUrl }).then(setModels, () => setModels([])), baseUrl === undefined ? 0 : 500)
    return () => clearTimeout(timer)
  }, [provider, providerHasKey, baseUrl])

  if (!s) return null
  const current = PROVIDERS.find((p) => p.id === s.llmProvider) ?? PROVIDERS[0]

  return (
    <Page title="Model" description={t('Nhà cung cấp và model trợ lý dùng ở mọi nơi: chat, Telegram, cron, đặt tên cuộc trò chuyện.')}>
      <Card>
        <Field label={t('Nhà cung cấp')}>
          <select
            id="llm-provider"
            className={inputClass}
            value={current.id}
            onChange={(e) => {
              const p = PROVIDERS.find((x) => x.id === e.target.value)!
              set('llmProvider', p.id)
              set('llmModel', p.defaultModel)
              setApiKey('')
            }}
          >
            {PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        {current.custom && (
          <Field label="Base URL">
            <input id="llm-base-url" className={inputClass} placeholder="http://localhost:11434/v1" value={s.llmBaseUrl} onChange={(e) => set('llmBaseUrl', e.target.value)} />
          </Field>
        )}
        <Field label={`${current.name} API key${current.custom ? ` ${t('(không bắt buộc)')}` : ''}`}>
          <input
            id="llm-api-key"
            className={inputClass}
            type="password"
            autoComplete="off"
            placeholder={providerHasKey ? t('•••••• (đã lưu, nhập để thay)') : ''}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
        </Field>
        <Field label="Model ID">
          <ModelSelect value={s.llmModel} models={models} onChange={(m) => set('llmModel', m)} />
        </Field>
        <Field label="Reasoning effort">
          <select id="llm-effort" className={inputClass} value={s.llmEffort} onChange={(e) => set('llmEffort', e.target.value as AppSettings['llmEffort'])}>
            {EFFORTS.map((x) => (
              <option key={x.value} value={x.value}>
                {t(x.label)}
              </option>
            ))}
          </select>
        </Field>
      </Card>
      <SaveBar status={status} onSave={() => void save({ llmApiKey: apiKey }).then((ok) => ok && setApiKey(''))} />
    </Page>
  )
}
