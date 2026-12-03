// ESLint for Shelf (flat config). Run from SHELF/ with `npm run lint`; see tools/lint/package.json for why this lives
// in its own package. Correctness rules only: formatting is not linted.
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'

export default tseslint.config(
  {
    ignores: ['node_modules/', 'out/', 'dist/', 'release/', 'build/', 'docs/', 'tools/lint/node_modules/', 'src/public/', '.e2e-*/', 'coverage/']
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,mts}'],
    languageOptions: { globals: { ...globals.node } }
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn'
    }
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } }
  },
  {
    rules: {
      // Underscore-prefixed parameters are intentionally unused (IPC handler signatures).
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      // Text cleaning removes control characters and uses / as search-highlight markers on purpose.
      'no-control-regex': 'off',
      // No-break spaces and the BOM appear deliberately in text-normalizing regular expressions.
      'no-irregular-whitespace': ['error', { skipRegExps: true }]
    }
  }
)
