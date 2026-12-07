import { describe, expect, it } from 'vitest'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Db } from '../src/main/desktop/db'
import { SettingsStore } from '../src/main/desktop/settings'
import { resolveProxy } from '../src/main/desktop/net'
import { createLlm, listModels, normalizeBaseUrl } from '../src/main/agent/core/llm'
import { parsePrices } from '../src/main/agent/core/pricing'

const codec = { encrypt: async (p: string) => p, decrypt: async (s: string) => s }

describe('OpenAI-compatible provider', () => {
  it('takes an http(s) base URL without the trailing slash and refuses anything else', () => {
    expect(normalizeBaseUrl(' http://localhost:11434/v1/ ')).toBe('http://localhost:11434/v1')
    expect(normalizeBaseUrl('https://llm.lab.vn/v1')).toBe('https://llm.lab.vn/v1')
    for (const bad of ['', 'localhost:8000', 'ftp://x/v1', 'file:///etc/passwd', 'http://u:p@x/v1', 'http://x/v1?a=1']) expect(normalizeBaseUrl(bad), bad).toBeNull()
  })

  it('builds a client on the user URL with no key needed, and asks for the URL when it is missing', () => {
    const settings = new SettingsStore(new Db(':memory:'), codec)
    settings.update({ llmProvider: 'openai-compatible', llmModel: 'qwen3:8b' })
    expect(() => createLlm(settings)).toThrow(/base URL/)
    settings.update({ llmBaseUrl: 'http://192.168.1.20:8000/v1' })
    const llm = createLlm(settings)
    expect(llm.client.baseURL).toBe('http://192.168.1.20:8000/v1')
    expect(llm.model).toBe('qwen3:8b')
  })

  it('lists the models of the endpoint typed in the form', async () => {
    const server = createServer((req, res) => {
      res.setHeader('content-type', 'application/json')
      res.end(req.url === '/v1/models' ? JSON.stringify({ data: [{ id: 'qwen3:8b' }, { id: 'llama3.1:8b' }] }) : '{}')
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const port = (server.address() as AddressInfo).port
    try {
      const settings = new SettingsStore(new Db(':memory:'), codec)
      expect(await listModels(settings, 'openai-compatible', `http://127.0.0.1:${port}/v1/`)).toEqual(['llama3.1:8b', 'qwen3:8b'])
      expect(await listModels(settings, 'openai-compatible')).toEqual([]) // no URL saved yet
    } finally {
      server.close()
    }
  })

  it('counts no cost even when the endpoint lists prices', () => {
    expect(parsePrices('openai-compatible', [{ id: 'm', pricing: { prompt: '0.000001', completion: '0.000002' } }]).size).toBe(0)
  })

  it('reaches a model server on the LAN without the proxy', () => {
    const env = { HTTPS_PROXY: 'http://proxy:3128' }
    for (const url of ['http://192.168.1.20:8000/v1', 'http://10.0.0.5/v1', 'http://172.20.0.2:11434', 'http://gpu-box.local:8000'])
      expect(resolveProxy(url, '', env), url).toBeNull()
    expect(resolveProxy('http://172.32.0.1/v1', '', env)).toBe('http://proxy:3128')
    expect(resolveProxy('https://openrouter.ai/api/v1', '', env)).toBe('http://proxy:3128')
  })
})
