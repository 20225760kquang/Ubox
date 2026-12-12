import { t } from '../../../../shared/i18n'
import { useCallback, useEffect, useState } from 'react'
import { Button, inputClass } from '../../ui'
import { Card, errorText, Page } from '../../ui/form'
import { api, onEvent, type Outputs } from '../../api'

type Target = 'user' | 'memory'
type MemoryState = Outputs['memory']['get']

const STORES: { target: Target; title: string; hint: string }[] = [
  {
    target: 'user',
    title: 'USER.md: về bạn',
    hint: 'Vai trò, sở thích, cách bạn muốn được trả lời. Ubox tự ghi khi bạn dặn hoặc sửa cách nó làm; bạn sửa hoặc xoá dòng nào cũng được.'
  },
  {
    target: 'memory',
    title: 'MEMORY.md: về môi trường',
    hint: 'Dịch vụ, tài khoản nào dùng làm gì, đặc điểm của từng nền tảng. Mỗi mục cách nhau bằng một dòng chỉ có ký tự §.'
  }
]

/**
 * What the agent carries into every session (Hermes' memory files and skills): read and edit what it wrote, and see
 * what the last background review learned.
 */
export default function MemoryPage(): React.ReactNode {
  const [data, setData] = useState<MemoryState | null>(null)
  const [draft, setDraft] = useState<Record<Target, string>>({ user: '', memory: '' })
  const [status, setStatus] = useState<Partial<Record<Target, string>>>({})

  const load = useCallback(
    () =>
      void api.memory.get.query().then((d) => {
        setData(d)
        setDraft({ user: d.user, memory: d.memory })
      }),
    []
  )
  useEffect(() => {
    load()
    return onEvent('memory:changed', load)
  }, [load])

  if (!data) return null
  const save = (target: Target): void => {
    setStatus((s) => ({ ...s, [target]: '' }))
    api.memory.set.mutate({ target, text: draft[target] }).then(
      () => {
        setStatus((s) => ({ ...s, [target]: t('Đã lưu') }))
        load()
      },
      (e: unknown) => setStatus((s) => ({ ...s, [target]: errorText(e) }))
    )
  }

  return (
    <Page title={t('Bộ nhớ')}>
      {data.last && (
        <Card title={t('Lần học gần nhất')} aside={<span className="text-xs text-slate-400">{new Date(data.last.at).toLocaleString()}</span>}>
          <p className="text-sm whitespace-pre-wrap text-slate-600">{data.last.summary}</p>
        </Card>
      )}

      {STORES.map(({ target, title, hint }) => (
        <Card
          key={target}
          title={t(title)}
          aside={
            <span className={`text-xs ${draft[target].length > data.limits[target] ? 'text-red-600' : 'text-slate-400'}`}>
              {draft[target].length}/{data.limits[target]}
            </span>
          }
        >
          <p className="text-sm text-slate-500">{t(hint)}</p>
          <textarea
            id={`memory-${target}`}
            aria-label={t(title)}
            className={`${inputClass} min-h-32 font-mono text-xs`}
            value={draft[target]}
            onChange={(e) => setDraft((d) => ({ ...d, [target]: e.target.value }))}
          />
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" disabled={draft[target] === data[target]} onClick={() => save(target)}>
              {t('Lưu')}
            </Button>
            {status[target] && (
              <span role="status" className="text-sm text-slate-500">
                {status[target]}
              </span>
            )}
          </div>
        </Card>
      ))}

      <Card title={t('Skill')} aside={<span className="text-xs text-slate-400">{data.skills.length}</span>}>
        <ul className="space-y-2">
          {data.skills.map((s) => (
            <li key={s.name} className="text-sm">
              <span className="font-medium">{s.name}</span>
              <span className="text-slate-400"> · {s.recipe} · {s.origin === 'user' ? t('Ubox tự học') : t('có sẵn')}</span>
              <p className="text-slate-600">{s.description}</p>
            </li>
          ))}
        </ul>
      </Card>
    </Page>
  )
}
