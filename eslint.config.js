import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import importPlugin from 'eslint-plugin-import'

export default tseslint.config(
  {
    ignores: [
      '**/.tmp/**',
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      // Build output collected into the publishable package by scripts/collect.mjs. It lands beside
      // the package source rather than under a `dist/` directory, so the pattern above does not
      // cover it, and linting minified vendor bundles reports thousands of irrelevant errors. This
      // matters now that `prepack` runs the collection, which leaves the files present routinely.
      'packages/facet-dist/assets/**',
      'packages/facet-dist/index.html'
    ]
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname }
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-explicit-any': 'error'
    }
  },
  {
    files: ['apps/**/*.{ts,tsx}', 'packages/**/*.{ts,tsx}', 'scripts/.cycle-fixture-*/**/*.ts'],
    plugins: { import: importPlugin },
    settings: {
      'import/extensions': ['.js', '.mjs', '.ts', '.tsx'],
      'import/parsers': { '@typescript-eslint/parser': ['.ts', '.tsx'] },
      'import/resolver': { typescript: { project: './tsconfig.json' } },
      'import/internal-regex': '^@lens/'
    },
    rules: {
      'import/no-unresolved': 'error',
      'import/no-cycle': ['error', { ignoreExternal: true }]
    }
  },
  {
    files: ['scripts/.cycle-fixture-*/**/*.ts'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { parserOptions: { projectService: false } }
  },
  {
    files: ['apps/webui/**/*.{ts,tsx}', 'packages/ui-core/**/*.{ts,tsx}', 'packages/domain/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-globals': ['error', { name: 'fetch', message: 'HTTP and SSE access belongs in packages/api-client.' }]
    }
  },
  {
    // Node build scripts, not browser code: they legitimately use `process`.
    files: ['**/scripts/**/*.mjs'],
    languageOptions: { globals: { console: 'readonly', process: 'readonly' } }
  }
)
