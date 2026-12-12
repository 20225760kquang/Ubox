import js from '@eslint/js'
import { defineConfig } from 'eslint/config'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'

const hooks = reactHooks.configs.flat.recommended
// React Compiler rules start as warnings: the code predates them and fixing them all is out of scope
const compilerAsWarn = Object.fromEntries(
  Object.keys(hooks.rules)
    .filter((r) => r !== 'react-hooks/rules-of-hooks' && r !== 'react-hooks/exhaustive-deps')
    .map((r) => [r, 'warn'])
)

export default defineConfig(
  { ignores: ['out/', 'dist/', 'node_modules/', 'report/', 'langfuse/', 'tests/eval/', 'build/'] },
  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      // Tool and IPC handlers are async by contract even when one branch needs no await
      '@typescript-eslint/require-await': 'off',
      // String(unknown) is how untrusted IPC/page input is coerced on purpose
      '@typescript-eslint/no-base-to-string': 'off'
    }
  },
  {
    files: ['tests/**'],
    rules: {
      // Tests poke at mocks and evaluate page scripts as text
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-implied-eval': 'off',
      '@typescript-eslint/unbound-method': 'off'
    }
  },
  {
    // Skill actions are page scripts: a bare arrow function evaluated inside the service's page
    files: ['src/main/agent/skills/bundled/**/*.js'],
    languageOptions: {
      globals: { document: 'readonly', window: 'readonly', location: 'readonly', innerHeight: 'readonly', scrollBy: 'readonly', setTimeout: 'readonly', getComputedStyle: 'readonly' }
    },
    rules: { 'no-unused-expressions': 'off', '@typescript-eslint/no-unused-expressions': 'off' }
  },
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    ...hooks,
    rules: { ...hooks.rules, ...compilerAsWarn, 'react-hooks/exhaustive-deps': 'error' }
  },
  {
    // Runs in the browser too: only type imports may reach into main, nothing Node or Electron at runtime
    files: ['src/renderer/**/*.{ts,tsx}', 'src/shared/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'electron', allowTypeImports: true, message: 'Renderer and shared code run in the browser.' }],
          patterns: [
            { group: ['node:*'], message: 'Renderer and shared code run in the browser.' },
            { group: ['**/main/**', '**/main'], allowTypeImports: true, message: 'Only `import type` from main; move runtime code to src/shared.' }
          ]
        }
      ]
    }
  },
  { files: ['**/*.js', '**/*.mjs'], extends: [tseslint.configs.disableTypeChecked] }
)
