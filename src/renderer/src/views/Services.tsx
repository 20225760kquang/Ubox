import { t } from '../../../main/i18n'
import { useState } from 'react'
import { CATEGORY_LABEL, MAX_ICON_CHARS, RECIPES, recipeOf, type Recipe, type Service, type Workspace } from '../../../main/recipes'
import { Button, inputClass, ServiceIcon } from '../ui'

const CATEGORIES = (Object.keys(CATEGORY_LABEL) as Recipe['category'][]).filter((c) => c !== 'custom')

export default function Services({
  services,
  workspaces,
  onChanged
}: {
  services: Service[]
  workspaces: Workspace[]
  onChanged: () => Promise<void>
}): React.ReactNode {
  const [error, setError] = useState<string | null>(null)
  const [newWorkspace, setNewWorkspace] = useState('')
  const [customName, setCustomName] = useState('')
  const [customUrl, setCustomUrl] = useState('')

  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    setError(null)
    try {
      await fn()
      await onChanged()
    } catch (e) {
      setError(String(e))
    }
  }

  const add = (r: Recipe): Promise<void> => {
    const n = services.filter((s) => s.recipe === r.id).length
    return run(() => window.api.services.add(r.id, n ? `${r.name} ${n + 1}` : r.name))
  }

  const move = (i: number, by: -1 | 1): Promise<void> => {
    const ids = services.map((s) => s.id)
    ;[ids[i], ids[i + by]] = [ids[i + by], ids[i]]
    return run(() => window.api.services.reorder(ids))
  }

  const chooseIcon = (s: Service, file: File | undefined): void => {
    if (!file) return
    if (file.size * 1.4 > MAX_ICON_CHARS) return setError(t('Icon phải nhỏ hơn 200 KB'))
    const reader = new FileReader()
    reader.onload = () => void run(() => window.api.services.update(s.id, { options: { icon: String(reader.result) } }))
    reader.readAsDataURL(file)
  }

  const remove = (s: Service): Promise<void> | undefined => {
    if (!confirm(t('Xoá "{name}"? Phiên đăng nhập của dịch vụ này cũng bị xoá.', { name: s.name }))) return
    return run(() => window.api.services.remove(s.id))
  }

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <h1 className="text-xl font-semibold">{t('Dịch vụ & Workspace')}</h1>
        {error && <div className="text-sm text-red-600">{error}</div>}

        <section className="space-y-4 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">{t('Thêm dịch vụ')}</h2>
          <p className="text-sm text-slate-500">
            {t('Thêm cùng một nền tảng nhiều lần để dùng nhiều tài khoản; mỗi lần thêm có phiên đăng nhập riêng.')}
          </p>
          {CATEGORIES.map((c) => (
            <div key={c}>
              <div className="mb-2 text-xs font-medium tracking-wide text-slate-400 uppercase">{t(CATEGORY_LABEL[c])}</div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                {RECIPES.filter((r) => r.category === c).map((r) => (
                  <button
                    key={r.id}
                    onClick={() => void add(r)}
                    className="flex flex-col items-center gap-1 rounded-md p-2 text-xs ring-1 ring-slate-200 hover:bg-slate-50"
                  >
                    <ServiceIcon source={r.id} size="size-8" />
                    {r.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void run(() => window.api.services.add('custom', customName, null, customUrl.trim())).then(() => {
                setCustomName('')
                setCustomUrl('')
              })
            }}
          >
            <input aria-label={t('Tên web app')} className={`${inputClass} w-40 flex-1`} placeholder={t('Tên (tuỳ chọn)')} value={customName} onChange={(e) => setCustomName(e.target.value)} />
            <input aria-label="URL web app" className={`${inputClass} w-64 flex-[2]`} placeholder="https://..." value={customUrl} onChange={(e) => setCustomUrl(e.target.value)} />
            <Button type="submit" disabled={!customUrl.trim()}>
              {t('Thêm web app')}
            </Button>
          </form>
        </section>

        <section className="space-y-3 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">{t('Dịch vụ của bạn')}</h2>
          {services.length === 0 && <p className="text-sm text-slate-400">{t('Chưa có dịch vụ nào.')}</p>}
          {services.map((s, i) => (
            <div key={s.id} className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-3 last:border-0">
              <ServiceIcon source={s.recipe} name={s.name} icon={s.options.icon} />
              <input
                aria-label={t('Tên dịch vụ')}
                className={`${inputClass} w-40 flex-1`}
                defaultValue={s.name}
                onBlur={(e) => e.target.value.trim() !== s.name && void run(() => window.api.services.update(s.id, { name: e.target.value.trim() }))}
              />
              <input
                aria-label="URL"
                className={`${inputClass} w-56 flex-1`}
                placeholder={recipeOf(s.recipe).url}
                defaultValue={s.url ?? ''}
                onBlur={(e) => e.target.value.trim() !== (s.url ?? '') && void run(() => window.api.services.update(s.id, { url: e.target.value.trim() || null }))}
              />
              <select
                aria-label="Workspace"
                className={`${inputClass} w-36`}
                value={s.workspaceId ?? ''}
                onChange={(e) => void run(() => window.api.services.update(s.id, { workspaceId: e.target.value || null }))}
              >
                <option value="">{t('Mọi workspace')}</option>
                {workspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1 text-sm">
                <input
                  type="checkbox"
                  checked={s.enabled}
                  onChange={(e) => void run(() => window.api.services.update(s.id, { enabled: e.target.checked }))}
                />
                {t('Bật')}
              </label>
              <Button variant="secondary" aria-label={t('Lên')} disabled={i === 0} onClick={() => void move(i, -1)}>
                ↑
              </Button>
              <Button variant="secondary" aria-label={t('Xuống')} disabled={i === services.length - 1} onClick={() => void move(i, 1)}>
                ↓
              </Button>
              <Button variant="danger" onClick={() => void remove(s)}>
                {t('Xoá')}
              </Button>
              <div className="flex w-full flex-wrap gap-x-4 gap-y-1 text-sm">
                {(
                  [
                    ['notifications', 'Thông báo'],
                    ['sound', 'Âm thanh'],
                    ['autoHibernate', 'Tự ngủ đông'],
                    ['spellcheck', 'Kiểm tra chính tả']
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={s.options[key]}
                      onChange={(e) => void run(() => window.api.services.update(s.id, { options: { [key]: e.target.checked } }))}
                    />
                    {t(label)}
                  </label>
                ))}
                <label className="flex cursor-pointer items-center gap-1 text-indigo-600">
                  {t('Đổi icon')}
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => chooseIcon(s, e.target.files?.[0])} />
                </label>
                {s.options.icon && (
                  <button className="text-slate-500" onClick={() => void run(() => window.api.services.update(s.id, { options: { icon: '' } }))}>
                    {t('Bỏ icon')}
                  </button>
                )}
              </div>
              <input
                aria-label="Proxy"
                className={`${inputClass} w-56 flex-1`}
                placeholder={t('Proxy: socks5://host:port (trống = hệ thống)')}
                defaultValue={s.options.proxy}
                onBlur={(e) => e.target.value.trim() !== s.options.proxy && void run(() => window.api.services.update(s.id, { options: { proxy: e.target.value.trim() } }))}
              />
              <input
                aria-label="User agent"
                className={`${inputClass} w-56 flex-1`}
                placeholder={t('User agent (trống = mặc định)')}
                defaultValue={s.options.userAgent}
                onBlur={(e) => e.target.value.trim() !== s.options.userAgent && void run(() => window.api.services.update(s.id, { options: { userAgent: e.target.value.trim() } }))}
              />
            </div>
          ))}
          <p className="text-xs text-slate-500">
            {t('URL để trống = địa chỉ mặc định của nền tảng. Ví dụ Outlook công ty/trường: https://outlook.office.com/mail/')}
          </p>
        </section>

        <section className="space-y-3 rounded-lg bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-medium">Workspace</h2>
          <p className="text-sm text-slate-500">{t('Nhóm dịch vụ theo ngữ cảnh, ví dụ Công việc · Bạn bè · Game. Chọn workspace ở đầu thanh bên.')}</p>
          {workspaces.map((w) => (
            <div key={w.id} className="flex gap-2">
              <input
                aria-label={t('Tên workspace')}
                className={inputClass}
                defaultValue={w.name}
                onBlur={(e) => e.target.value.trim() && e.target.value !== w.name && void run(() => window.api.workspaces.rename(w.id, e.target.value.trim()))}
              />
              <Button variant="danger" onClick={() => void run(() => window.api.workspaces.remove(w.id))}>
                {t('Xoá')}
              </Button>
            </div>
          ))}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void run(() => window.api.workspaces.add(newWorkspace)).then(() => setNewWorkspace(''))
            }}
          >
            <input className={inputClass} placeholder={t('Tên workspace mới')} value={newWorkspace} onChange={(e) => setNewWorkspace(e.target.value)} />
            <Button type="submit" disabled={!newWorkspace.trim()}>
              {t('Thêm')}
            </Button>
          </form>
        </section>
      </div>
    </div>
  )
}
