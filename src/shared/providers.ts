/** LLM providers the agent can use. No Node imports: the renderer uses this too. */
export interface Provider {
  id: string
  name: string
  baseUrl: string
  /** Shown but not selectable until integrated */
  available: boolean
  /** Picked when the user switches to this provider; model ids differ between providers */
  defaultModel: string
  /** A self-hosted endpoint: the user gives the base URL (settings.llmBaseUrl), the key is optional, no cost is counted */
  custom?: boolean
}

export const PROVIDERS: Provider[] = [
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', available: true, defaultModel: 'openai/gpt-4o-mini' },
  {
    id: 'together',
    name: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    available: true,
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo'
  },
  { id: 'openai-compatible', name: 'OpenAI-compatible (self-hosted)', baseUrl: '', available: true, defaultModel: '', custom: true },
  { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', available: false, defaultModel: 'gpt-4o-mini' },
  { id: 'anthropic', name: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', available: false, defaultModel: 'claude-sonnet-4-5' },
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    available: false,
    defaultModel: 'gemini-2.5-flash'
  }
]
