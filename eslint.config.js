import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

// Safari before 16.4 (iPadOS 15) rejects a whole module over one regex
// lookbehind, so the page it belongs to cannot open.
const LOOKBEHIND = {
  selector: 'Literal[regex.pattern=/\\(\\?<[=!]/]',
  message: 'Safari before 16.4 has no regex lookbehind; match the character instead.',
}

export default defineConfig([
  globalIgnores(['dist', 'dev-dist', 'test-results', 'playwright-report', '.cache']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },
  // The web client: React in the browser.
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: { globals: globals.browser },
    rules: { 'react-refresh/only-export-components': 'off' },
  },
  // The server (the request PDF is React too), scripts, tests and configs
  // run in Node.
  {
    files: ['server/**/*.{ts,tsx}', 'scripts/**/*.ts', 'tests/**/*.ts', '*.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['scripts/*.mjs'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
    rules: {
      'no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },
  // Classic scripts served straight from public/: browser or service worker.
  {
    files: ['public/*.js'],
    ignores: ['public/*-sw.js'],
    extends: [js.configs.recommended],
    languageOptions: { sourceType: 'script', globals: globals.browser },
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-restricted-syntax': ['error', LOOKBEHIND],
    },
  },
  {
    files: ['public/*-sw.js'],
    extends: [js.configs.recommended],
    languageOptions: { sourceType: 'script', globals: globals.serviceworker },
    rules: {
      'no-useless-assignment': 'off',
      'no-restricted-syntax': ['error', LOOKBEHIND],
    },
  },
  {
    files: ['server/**/*.tsx'],
    extends: [reactHooks.configs.flat.recommended],
  },
  // Used on both sides.
  {
    files: ['shared/**/*.ts'],
    languageOptions: { globals: globals['shared-node-browser'] },
  },
  {
    files: ['shared/**/*.ts'],
    rules: { 'no-restricted-syntax': ['error', LOOKBEHIND] },
  },
  // Toasts go through @/lib/toast, which keeps a message from stacking and
  // gives each kind its duration.
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/lib/toast.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'sonner',
              importNames: ['toast'],
              message: 'Import toast from @/lib/toast.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      // Ids may hold `/`, `?` or `#` (an imported ledger keeps its own).
      // Covers template literals that start with the path; build no URL
      // by concatenation.
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'TemplateLiteral[expressions.length>0][quasis.0.value.raw=/^\\/(api|print)\\//]:not(TaggedTemplateExpression > TemplateLiteral)',
          message: 'Build these URLs with urlPath`…`, which percent-encodes ids.',
        },
        LOOKBEHIND,
      ],
    },
  },
])
