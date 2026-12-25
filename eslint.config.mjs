import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  // `out` and `dist` are build output. `site` is the hand-written landing page, with no scripts
  // to lint.
  globalIgnores(['out/', 'dist/', 'site/']),
  js.configs.recommended,
  tseslint.configs.recommended,
);
