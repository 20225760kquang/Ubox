import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Tests check the Vietnamese messages written in the code; tests/i18n.test.ts covers English
  test: { include: ['tests/**/*.test.ts'], environment: 'node', setupFiles: ['tests/setup.ts'] }
})
