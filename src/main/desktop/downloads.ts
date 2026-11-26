import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { join, parse } from 'node:path'
import type { DownloadItem } from 'electron'

export interface Download {
  id: string
  service: string
  filename: string
  savePath: string
  received: number
  total: number
  state: 'progressing' | 'interrupted' | 'completed' | 'cancelled'
}

/** Server-supplied names may carry path separators; neither may leave the chosen folder. */
export function safeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop()?.trim() ?? ''
  return base === '.' || base === '..' || !base ? 'download' : base
}

/** Never overwrites: report.pdf, report (1).pdf, report (2).pdf… */
export function uniquePath(dir: string, filename: string, exists: (p: string) => boolean = existsSync): string {
  const { name, ext } = parse(filename)
  let candidate = join(dir, filename)
  for (let i = 1; exists(candidate); i++) candidate = join(dir, `${name} (${i})${ext}`)
  return candidate
}

const KEEP = 100

/** Tracks files saved from any service for this run of the app. */
export class Downloads {
  private list: Download[] = []
  private live = new Map<string, DownloadItem>()

  constructor(
    /** Target folder, or null to let Chromium show its Save dialog */
    private target: () => string | null,
    private changed: (list: Download[]) => void
  ) {}

  all(): Download[] {
    return this.list
  }

  find(id: string): Download | undefined {
    return this.list.find((d) => d.id === id)
  }

  cancel(id: string): void {
    this.live.get(id)?.cancel()
  }

  clearFinished(): void {
    this.list = this.list.filter((d) => this.live.has(d.id))
    this.changed(this.list)
  }

  track(item: DownloadItem, service: string): void {
    const dir = this.target()
    if (dir) {
      mkdirSync(dir, { recursive: true })
      item.setSavePath(uniquePath(dir, safeFilename(item.getFilename())))
    }
    const d: Download = {
      id: randomUUID(),
      service,
      filename: item.getFilename(),
      savePath: item.getSavePath(),
      received: 0,
      total: item.getTotalBytes(),
      state: 'progressing'
    }
    const sync = (): void => {
      d.savePath = item.getSavePath()
      d.received = item.getReceivedBytes()
      d.total = item.getTotalBytes()
      this.changed(this.list)
    }
    this.live.set(d.id, item)
    this.list = [d, ...this.list].slice(0, KEEP)
    item.on('updated', (_e, state) => {
      d.state = state
      sync()
    })
    item.once('done', (_e, state) => {
      d.state = state
      this.live.delete(d.id)
      sync()
    })
    this.changed(this.list)
  }
}
