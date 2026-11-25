/**
 * A time limit for a cron run that does not count the time spent waiting for the user to approve a write:
 * `pause()` while a request is open, `resume()` once it is answered. Aborts `signal` when the working time is used up.
 */
export function pausableDeadline(ms: number, now: () => number = Date.now): { signal: AbortSignal; pause: () => void; resume: () => void; clear: () => void } {
  const ac = new AbortController()
  let left = ms
  let since = now()
  let timer: NodeJS.Timeout | undefined
  const arm = (): void => {
    since = now()
    timer = setTimeout(() => ac.abort(new Error(`Hết thời gian chạy (${Math.round(ms / 60_000)} phút)`)), left)
  }
  arm()
  let paused = 0 // nested requests (parallel tool calls) pause once
  return {
    signal: ac.signal,
    pause: () => {
      if (paused++ === 0) {
        clearTimeout(timer)
        left = Math.max(0, left - (now() - since))
      }
    },
    resume: () => {
      if (--paused === 0 && !ac.signal.aborted) arm()
    },
    clear: () => clearTimeout(timer)
  }
}
