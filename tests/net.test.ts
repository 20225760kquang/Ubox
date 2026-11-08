import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { makeFetch } from '../src/main/net'

let server: http.Server
let url = ''
const saved = { ...process.env }

beforeAll(async () => {
  server = http.createServer((_req, res) => res.end('pong'))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  // An unreachable proxy plus a CIDR-only no_proxy, like the office network setup
  Object.assign(process.env, { HTTP_PROXY: 'http://10.255.255.1:9', http_proxy: 'http://10.255.255.1:9', no_proxy: '127.0.0.0/8' })
})

afterAll(() => {
  server.close()
  process.env = saved
})

describe('makeFetch', () => {
  it('reaches localhost directly even when env proxies are set', async () => {
    const res = await makeFetch('')(url)
    expect(await res.text()).toBe('pong')
  })
})
