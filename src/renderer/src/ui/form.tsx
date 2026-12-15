import { t } from '../../../shared/i18n'
import { useEffect, useRef, useState } from 'react'
import * as RSwitch from '@radix-ui/react-switch'
import * as ToggleGroup from '@radix-ui/react-toggle-group'
import type { LucideIcon } from 'lucide-react'
import type { AppSettings } from '../../../main/desktop/settings'
import { Button } from './index'
import { api } from '../api'

export function Field({ label, children }: { label: string; children: React.ReactNode }): React.ReactNode {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      {children}
    </label>
  )
}

/** A titled block; `icon` and `description` give it a clear way in, `flat` drops the padding for a list of rows. */
export const Card = ({
  title,
  description,
  icon: IconC,
  tone = 'bg-indigo-50 text-indigo-700',
  aside,
  flat = false,
  children
}: {
  title?: React.ReactNode
  description?: React.ReactNode
  icon?: LucideIcon
  /** Classes of the icon tile */
  tone?: string
  aside?: React.ReactNode
  flat?: boolean
  children?: React.ReactNode
}): React.ReactNode => (
  <section className={`rounded-xl bg-white ring-1 ring-slate-200 ${flat ? 'divide-y divide-slate-200' : 'space-y-4 p-5'}`}>
    {(title || aside) && (
      <div className={`flex items-center gap-3 ${flat ? 'px-5 py-4' : ''}`}>
        {IconC && (
          <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${tone}`}>
            <IconC className="size-[18px]" aria-hidden />
          </span>
        )}
        <div className="min-w-0 flex-1">
          {title && <h2 className="font-semibold">{title}</h2>}
          {description && <p className="text-sm text-slate-500">{description}</p>}
        </div>
        {aside && <div className="flex shrink-0 flex-wrap items-center gap-2">{aside}</div>}
      </div>
    )}
    {children}
  </section>
)

/** `wide` for pages of tables and grids (Dashboard, Service, Workspace); forms keep the narrower column. */
export const Page = ({
  crumb,
  title,
  description,
  actions,
  children,
  wide = false
}: {
  /** The way back to the page this one was opened from, above the title */
  crumb?: React.ReactNode
  title: React.ReactNode
  description?: string
  actions?: React.ReactNode
  children: React.ReactNode
  wide?: boolean
}): React.ReactNode => (
  <div className="h-full overflow-y-auto px-6 py-8">
    <div className={`mx-auto ${wide ? 'max-w-5xl' : 'max-w-3xl'} space-y-5`}>
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-0">
          {crumb}
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
        </div>
        {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  </div>
)

/** One setting in a flat Card: what it is, an optional hint, and its control on the right. */
export const Row = ({ title, hint, children }: { title: React.ReactNode; hint?: React.ReactNode; children?: React.ReactNode }): React.ReactNode => (
  <div className="flex flex-wrap items-center gap-3 px-5 py-3.5">
    <div className="min-w-48 flex-1">
      <div className="text-sm font-medium">{title}</div>
      {hint && <div className="text-sm text-slate-500">{hint}</div>}
    </div>
    {children}
  </div>
)

/** An on/off switch (Radix), labelled for screen readers. */
export const Toggle = ({ checked, onChange, label }: { checked: boolean; onChange: (on: boolean) => void; label: string }): React.ReactNode => (
  <RSwitch.Root
    checked={checked}
    onCheckedChange={onChange}
    aria-label={label}
    className="relative h-6 w-10 shrink-0 rounded-full bg-slate-300 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 data-[state=checked]:bg-indigo-600"
  >
    <RSwitch.Thumb className="block size-5 translate-x-0.5 rounded-full bg-white shadow-sm transition-transform data-[state=checked]:translate-x-[18px]" />
  </RSwitch.Root>
)

/** Pick one of a few values (Radix toggle group): theme, effort, dashboard tabs. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label
}: {
  value: T
  options: { value: T; label: React.ReactNode }[]
  onChange: (v: T) => void
  label: string
}): React.ReactNode {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      onValueChange={(v) => v && onChange(v as T)}
      aria-label={label}
      className="inline-flex flex-wrap gap-0.5 rounded-lg bg-slate-100 p-0.5"
    >
      {options.map((o) => (
        <ToggleGroup.Item
          key={o.value}
          value={o.value}
          className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-600 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 data-[state=on]:bg-white data-[state=on]:text-slate-900 data-[state=on]:shadow-sm"
        >
          {o.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  )
}

const PILL = {
  ok: 'bg-green-100 text-green-700',
  warn: 'bg-amber-100 text-amber-800',
  bad: 'bg-red-100 text-red-700',
  info: 'bg-indigo-50 text-indigo-700',
  mute: 'bg-slate-100 text-slate-600'
}
export type Tone = keyof typeof PILL

/** A state as colour and a dot, not only words; `live` pulses the dot for something running now. */
export const StatusPill = ({ tone = 'mute', live = false, dot = true, children }: { tone?: Tone; live?: boolean; dot?: boolean; children: React.ReactNode }): React.ReactNode => (
  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${PILL[tone]}`}>
    {dot && <span className={`size-1.5 rounded-full bg-current ${live ? 'animate-pulse motion-reduce:animate-none' : ''}`} />}
    {children}
  </span>
)

/** A key figure: label, value, one line of context. */
export const Stat = ({ label, value, sub, subTone = 'text-slate-500' }: { label: string; value: React.ReactNode; sub?: React.ReactNode; subTone?: string }): React.ReactNode => (
  <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
    <div className="text-xs text-slate-500">{label}</div>
    <div className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">{value}</div>
    {sub && <div className={`text-xs tabular-nums ${subTone}`}>{sub}</div>}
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
    if (!Object.keys(patch).length && !Object.keys(given).length) return true // nothing changed: no round trip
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
