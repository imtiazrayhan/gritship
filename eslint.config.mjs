import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  // `out` is build output. `site` is the hand-written landing page, with no scripts to lint.
  globalIgnores(['out/', 'site/']),
  js.configs.recommended,
  tseslint.configs.recommended,
);
