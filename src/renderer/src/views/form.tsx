import { t } from '../../../main/desktop/i18n'
import { useEffect, useRef, useState } from 'react'
import type { AppSettings } from '../../../main/desktop/settings'
import { Button } from '../ui'
import { api } from '../api'

export function Field({ label, children }: { label: string; children: React.ReactNode }): React.ReactNode {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      {children}
    </label>
  )
}

export const Card = ({ title, aside, children }: { title: string; aside?: React.ReactNode; children?: React.ReactNode }): React.ReactNode => (
  <section className="space-y-4 rounded-lg bg-white p-5 ring-1 ring-slate-200">
    <div className="flex items-center gap-3">
      <h2 className="flex-1 font-medium">{title}</h2>
      {aside}
    </div>
    {children}
  </section>
)

/** `wide` for pages of tables (Dashboard); forms keep the narrow column. */
export const Page = ({ title, children, wide = false }: { title: string; children: React.ReactNode; wide?: boolean }): React.ReactNode => (
  <div className="h-full overflow-y-auto p-8">
    <div className={`mx-auto ${wide ? 'max-w-5xl' : 'max-w-2xl'} space-y-6`}>
      <div>
        <h1 className="text-xl font-semibold">{title}</h1>
      </div>
      {children}
    </div>
  </div>
)

type Secrets = { llmApiKey?: string; telegramBotToken?: string }
type HasSecret = { llmApiKeys: Record<string, boolean>; telegramBotToken: boolean }

/** The message main threw, for showing to the user */
export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/**
 * The settings a page edits, saved with its own button. Only fields changed on this page are sent, since the top
 * bar and other pages can change other settings meanwhile.
 */
export function useSettingsForm() {
  const [s, setS] = useState<AppSettings | null>(null)
  const [hasSecret, setHasSecret] = useState<HasSecret>({ llmApiKeys: {}, telegramBotToken: false })
  const [status, setStatus] = useState<{ saved: boolean; error: string }>({ saved: false, error: '' })
  const loaded = useRef<AppSettings | null>(null)

  useEffect(() => {
    void api.settings.get.query().then((r) => {
      setS(r.settings)
      loaded.current = r.settings
      setHasSecret(r.secrets)
    })
  }, [])

  const set = <K extends keyof AppSettings>(k: K, v: AppSettings[K]): void => setS((cur) => (cur ? { ...cur, [k]: v } : cur))

  /** Marks a value as already stored (e.g. written by the main process), so saving does not send it back */
  const settle = (patch: Partial<AppSettings>): void => {
    setS((cur) => (cur ? { ...cur, ...patch } : cur))
    if (loaded.current) loaded.current = { ...loaded.current, ...patch }
  }

  const save = async (secrets: Secrets = {}): Promise<boolean> => {
    if (!s) return false
    const patch = Object.fromEntries(Object.entries(s).filter(([k, v]) => v !== loaded.current?.[k as keyof AppSettings]))
    const given = Object.fromEntries(Object.entries(secrets).filter(([, v]) => v)) as Secrets
    try {
      await api.settings.update.mutate({ patch, secrets: given })
    } catch (e) {
      setStatus({ saved: false, error: errorText(e) })
      return false
    }
    loaded.current = s
    setHasSecret((await api.settings.get.query()).secrets)
    setStatus({ saved: true, error: '' })
    setTimeout(() => setStatus((st) => ({ ...st, saved: false })), 2000)
    return true
  }

  return { s, set, settle, save, hasSecret, status }
}

export function SaveBar({ onSave, status, label = t('Lưu') }: { onSave: () => void; status: { saved: boolean; error: string }; label?: string }): React.ReactNode {
  return (
    <div className="flex items-center justify-end gap-3">
      {status.error && (
        <span role="alert" className="text-sm text-red-600">
          {status.error}
        </span>
      )}
      {status.saved && <span className="text-sm text-green-600">{t('Đã lưu')}</span>}
      <Button onClick={onSave}>{label}</Button>
    </div>
  )
}
