import { t } from './i18n'
import { Notification } from 'electron'
import type { Db } from './db'
import type { SettingsStore } from './settings'
import type { Item } from './connectors/types'

const CHECK_EVERY_MS = 60_000

/** Periodically nudges the user about unread items the classifier marked as urgent or awaiting a reply. */
export function startReminders(db: Db, settings: SettingsStore, onOpen: (item: Item) => void): () => void {
  const tick = (): void => {
    const minutes = settings.get().reminderMinutes
    if (minutes <= 0 || settings.get().notificationsMuted) return
    const due = db.dueReminders(Date.now() - minutes * 60_000)
    if (!due.length) return
    db.markReminded(due.map((it) => it.id))
    if (!Notification.isSupported()) return

    const first = due[0]
    const n = new Notification({
      silent: settings.get().soundMuted,
      title: due.length === 1 ? t('Chưa trả lời: {name}', { name: first.threadTitle }) : t('{n} tin đang chờ bạn trả lời', { n: due.length }),
      body:
        due.length === 1
          ? `${first.sender}: ${first.text.slice(0, 140)}`
          : due
              .slice(0, 3)
              .map((it) => `• ${it.threadTitle}: ${it.text.slice(0, 60)}`)
              .join('\n')
    })
    n.on('click', () => onOpen(first))
    n.show()
  }
  const timer = setInterval(tick, CHECK_EVERY_MS)
  return () => clearInterval(timer)
}
