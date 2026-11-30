// Minimal ESLint setup: recommended JS + TypeScript rules, nothing exotic.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { languageOptions: { globals: globals.node } },
  // The dashboard runs in the browser.
  { files: ['dashboard/**/*.js'], languageOptions: { globals: globals.browser } },
  {
    rules: {
      // Express identifies error handlers by arity, so `_next` must exist even when unused.
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  // The problem bank's solvers are deliberately compact one-liners that use comma sequences,
  // e.g. `(c++), (m = x)`; everything there is verified by npm run bank:verify instead.
  { files: ['src/bank/**/*.ts'], rules: { '@typescript-eslint/no-unused-expressions': 'off' } },
  { ignores: ['node_modules', 'attacks', 'reference', 'images'] },
);
