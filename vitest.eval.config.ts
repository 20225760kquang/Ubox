import { defineConfig } from 'vitest/config'

// Separate from `pnpm test`: calls a real LLM and costs tokens
export default defineConfig({
  test: { include: ['tests/eval/**/*.eval.ts'], environment: 'node' }
})
