import os from 'node:os';
import { configDefaults, defineConfig } from 'vitest/config';

// Vitest starts a worker for each core but one. More than one session runs the tests on the
// same Mac at the same moment, and each of them starts that many. With 29 Vitest processes on
// 10 cores, tests failed by their timeout that pass alone. Most of a test's time here is a wait
// for a program that it started, so half the workers cost a run little time. CI has its machine
// alone, and names its own number on the command line. GritShip also sets CI for its isolated
// checks, but those share the Mac with other runs.
const dedicated = process.env['CI'] && process.env['GRITSHIP_ISOLATED_CHECK'] !== '1';
const workers = dedicated ? undefined : Math.max(1, Math.floor(os.availableParallelism() / 2));

export default defineConfig({
  test: {
    // `.claude` can hold git worktrees, and `reference` can hold other repositories that were
    // cloned to read. Each is a folder of test files that are not the tests of this tree. The
    // script `test` leaves out `.claude` with a flag, but a run that is typed by hand does not
    // pass through the script: `npx vitest run forge` ran the copy of that file in every
    // worktree too. Here the rule holds for every run.
    exclude: [...configDefaults.exclude, '.claude/**', 'reference/**'],
    maxWorkers: workers,
  },
});
