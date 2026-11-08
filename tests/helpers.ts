import type { NewItem } from '../src/main/connectors/types'

let n = 0
export function newItem(over: Partial<NewItem> = {}): NewItem {
  n++
  return {
    id: `telegram:me:chat1:${n}`,
    source: 'telegram',
    accountId: 'me',
    kind: 'message',
    threadId: 'chat1',
    threadTitle: 'Nhóm dự án',
    sender: 'Lan',
    fromMe: false,
    text: `tin ${n}`,
    ts: 1_700_000_000_000 + n * 1000,
    unread: true,
    ...over
  }
}
