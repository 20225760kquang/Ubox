import { Agent, fetch as undiciFetch, ProxyAgent, type Dispatcher } from 'undici'

// Loopback, private LAN ranges and mDNS names: where a self-hosted model server usually runs
const LOCAL_HOSTS = /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[\w-]+\.local)$/

/**
 * Picks the proxy for a target URL: an explicit setting wins, "direct" disables,
 * otherwise fall back to HTTPS_PROXY. Local targets never use a proxy.
 */
export function resolveProxy(target: string, setting: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const host = new URL(target).hostname
  if (LOCAL_HOSTS.test(host)) return null
  if (setting === 'direct') return null
  if (setting) return setting
  return env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy || null
}

const agents = new Map<string, Dispatcher>()
let direct: Dispatcher | undefined

/**
 * A fetch that routes through the configured proxy, for SDKs that accept a custom fetch.
 * The dispatcher is always explicit: with NODE_USE_ENV_PROXY=1 the global one would apply
 * http_proxy itself and misread CIDR entries in no_proxy, sending localhost through the proxy.
 */
export function makeFetch(proxySetting: string): typeof fetch {
  return ((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const proxy = resolveProxy(url, proxySetting)
    let dispatcher: Dispatcher
    if (proxy) {
      dispatcher = agents.get(proxy) ?? new ProxyAgent(proxy)
      agents.set(proxy, dispatcher)
    } else {
      // Happy eyeballs off: Node abandons each address after 250 ms, so a far server (Telegram, ~300 ms to connect
      // from Vietnam) behind a DNS answer with an unroutable IPv6 address never connects. The resolver already
      // lists the reachable family first, and the first address then gets the full connect timeout.
      dispatcher = direct ??= new Agent({ connect: { autoSelectFamily: false } })
    }
    // undici's fetch accepts the same shapes as the global one plus `dispatcher`
    return undiciFetch(input as never, { ...(init as object), dispatcher })
  }) as unknown as typeof fetch
}
