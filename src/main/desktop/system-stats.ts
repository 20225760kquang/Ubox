import { readFileSync, statfsSync } from 'node:fs'
import os from 'node:os'
import { app } from 'electron'

type CpuTimes = os.CpuInfo['times']

/** Share of CPU time spent busy between two `os.cpus()` samples, over all cores, 0–100. */
export function cpuPercent(prev: CpuTimes[], next: CpuTimes[]): number {
  let busy = 0
  let total = 0
  next.forEach((n, i) => {
    const p = prev[i]
    if (!p) return
    const all = (t: CpuTimes): number => t.user + t.nice + t.sys + t.idle + t.irq
    const d = all(n) - all(p)
    total += d
    busy += d - (n.idle - p.idle)
  })
  return total > 0 ? Math.round((busy / total) * 1000) / 10 : 0
}

export interface SystemSample {
  app: { cpu: number; memory: number; processes: number }
  system: { cpu: number; cores: number; memoryUsed: number; memoryTotal: number; load: number[]; diskUsed: number | null; diskTotal: number | null; uptime: number }
  host: { os: string; arch: string; hostname: string; appVersion: string; electron: string }
}

/** Memory programs can still get: Linux's MemAvailable counts reclaimable page cache, which `os.freemem()` does not. */
function availableMemory(): number {
  try {
    const kb = Number(readFileSync('/proc/meminfo', 'utf8').match(/^MemAvailable:\s+(\d+)/m)?.[1])
    if (kb > 0) return kb * 1024
  } catch {
    // not Linux
  }
  return os.freemem()
}

let last = os.cpus().map((c) => c.times)

/**
 * What Ubox uses (all its processes: main, windows, every service's webview) next to the whole machine, as in the
 * Host panel of Hermes Agent. CPU is measured since the previous call, so the Dashboard polls it every few seconds.
 * App CPU is shown as a share of the whole machine (Electron reports it per core).
 */
export function sample(): SystemSample {
  const cpus = os.cpus()
  const now = cpus.map((c) => c.times)
  const systemCpu = cpuPercent(last, now)
  last = now
  const metrics = app.getAppMetrics()
  const appCpu = metrics.reduce((n, m) => n + m.cpu.percentCPUUsage, 0) / Math.max(1, cpus.length)
  let disk: { used: number; total: number } | null = null
  try {
    const fs = statfsSync(app.getPath('userData'))
    disk = { total: fs.blocks * fs.bsize, used: (fs.blocks - fs.bfree) * fs.bsize }
  } catch {
    // no disk figure on this platform
  }
  return {
    app: {
      cpu: Math.round(appCpu * 10) / 10,
      memory: metrics.reduce((n, m) => n + m.memory.workingSetSize, 0) * 1024, // KB → bytes
      processes: metrics.length
    },
    system: {
      cpu: systemCpu,
      cores: cpus.length,
      memoryUsed: os.totalmem() - availableMemory(),
      memoryTotal: os.totalmem(),
      load: os.loadavg(),
      diskUsed: disk?.used ?? null,
      diskTotal: disk?.total ?? null,
      uptime: os.uptime()
    },
    host: { os: `${os.type()} ${os.release()}`, arch: os.arch(), hostname: os.hostname(), appVersion: app.getVersion(), electron: process.versions.electron }
  }
}
