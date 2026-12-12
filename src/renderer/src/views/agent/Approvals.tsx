import { t } from '../../../../main/desktop/i18n'
import { useEffect, useState } from 'react'
import type { PendingApproval } from '../../../../main/agent/permissions/approvals'
import { Button, inputClass } from '../../ui'
import { api, onEvent } from '../../api'

/** One write the agent wants to make, waiting for the user. The choices stay English on purpose (the user's call). */
function ApprovalCard({ p }: { p: PendingApproval }): React.ReactNode {
  const [note, setNote] = useState('')
  const decide = (allow: boolean, session = false): void => void api.approvals.decide.mutate({ id: p.id, decision: { allow, session, note: allow ? undefined : note } })
  return (
    <div role="alertdialog" aria-label={t('Cần duyệt')} className="space-y-2 rounded-lg bg-amber-50 p-3 text-sm ring-1 ring-amber-300">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-medium">🔐 {p.request.label}</span>
        <span className="text-slate-600">· {p.request.service}</span>
        <span className="text-xs text-slate-500">· {p.origin.kind === 'cron' ? `cron "${p.origin.label}"` : p.origin.label}</span>
      </div>
      {p.request.detail && <pre className="max-h-40 overflow-auto rounded bg-white p-2 text-xs whitespace-pre-wrap ring-1 ring-amber-200">{p.request.detail}</pre>}
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => decide(true)}>Allow</Button>
        {p.origin.kind === 'chat' && (
          <Button variant="secondary" onClick={() => decide(true, true)}>
            Allow for this session
          </Button>
        )}
        <input
          id={`approval-note-${p.id}`}
          aria-label="Reason"
          className={`${inputClass} min-w-40 flex-1 py-1 text-xs`}
          placeholder="Reason (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <Button variant="danger" onClick={() => decide(false)}>
          Deny
        </Button>
      </div>
    </div>
  )
}

/** Every write still waiting, from this chat, the Telegram bot or a cron job. */
export default function Approvals(): React.ReactNode {
  const [list, setList] = useState<PendingApproval[]>([])
  useEffect(() => {
    const load = (): void => void api.approvals.list.query().then(setList)
    load()
    return onEvent('approvals:changed', load)
  }, [])
  if (!list.length) return null
  return (
    // Same width as the composer below it (its form pads px-4, then centres max-w-3xl)
    <div className="px-4">
      <div className="mx-auto max-w-3xl space-y-2">
        {list.map((p) => (
          <ApprovalCard key={p.id} p={p} />
        ))}
      </div>
    </div>
  )
}
