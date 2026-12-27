import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // `.claude` can hold git worktrees, and `reference` can hold other repositories that were
    // cloned to read. Each is a folder of test files that are not the tests of this tree. The
    // script `test` leaves out `.claude` with a flag, but a run that is typed by hand does not
    // pass through the script: `npx vitest run forge` ran the copy of that file in every
    // worktree too. Here the rule holds for every run.
    exclude: [...configDefaults.exclude, '.claude/**', 'reference/**'],
  },
});
