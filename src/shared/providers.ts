/** LLM providers the agent can use. No Node imports: the renderer uses this too. */
export interface Provider {
  id: string
  name: string
  baseUrl: string
  /** Picked when the user switches to this provider; model ids differ between providers */
  defaultModel: string
  /** A self-hosted endpoint: the user gives the base URL (settings.llmBaseUrl), the key is optional, no cost is counted */
  custom?: boolean
}

export const PROVIDERS: Provider[] = [
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', defaultModel: 'openai/gpt-4o-mini' },
  { id: 'together', name: 'Together AI', baseUrl: 'https://api.together.xyz/v1', defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo' },
  { id: 'openai-compatible', name: 'OpenAI-compatible (self-hosted)', baseUrl: '', defaultModel: '', custom: true }
]
