import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  // `out` and `dist` are build output. `site` is the hand-written landing page, with no scripts
  // to lint. `.claude` can hold a worktree: a second copy of the repo with a tsconfig of its own.
  // The parser then cannot tell which root is meant, and fails on every file. `reference` holds
  // external repositories cloned locally for reference.
  globalIgnores(['out/', 'dist/', 'site/', '.claude/', 'reference/']),
  js.configs.recommended,
  tseslint.configs.recommended,
);
