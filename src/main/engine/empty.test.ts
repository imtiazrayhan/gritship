import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { hasTests, ranNone } from './empty';

// What each tool printed on 27 December 2026, in a script that ended well: Vitest 5.1.2,
// Jest 30.5.2, Mocha 12.0.3, Node.js 26.14, Playwright 1.66.1, AVA 8.6.1, tape 5.11, uvu 0.5.6 and
// Bun 1.5. The lines of Turborepo, and of a test that Playwright tried twice, are written by hand.
const lines = (...all: string[]) => all.join('\n');

describe('ranNone', () => {
  it('sees that no test ran, in the words of each tool', () => {
    for (const [tool, text] of Object.entries({
      'Vitest, all skipped': lines(
        ' Test Files  1 skipped (1)',
        '      Tests  1 skipped | 1 todo (2)',
        '   Start at  00:00:23',
      ),
      'Vitest, no file': 'No test files found, exiting with code 0\n',
      'Vitest, no test': '      Tests  no tests',
      'Jest, all skipped': lines(
        'Test Suites: 1 passed, 1 total',
        'Tests:       1 skipped, 1 todo, 2 total',
        'Snapshots:   0 total',
      ),
      'Jest, a filter': lines(
        'Test Suites: 1 skipped, 0 of 1 total',
        'Tests:       2 skipped, 2 total',
      ),
      'Jest, no file': 'No tests found, exiting with code 0',
      Mocha: lines('', '', '  0 passing (2ms)', '  2 pending', ''),
      'Node.js': lines('ℹ tests 1', 'ℹ suites 0', 'ℹ pass 0', 'ℹ fail 0', 'ℹ skipped 1'),
      'Node.js, as TAP': lines('1..1', '# tests 1', '# pass 0', '# fail 0', '# skipped 1'),
      Playwright: lines('', 'Running 1 test using 1 worker', '°', '  1 skipped'),
      AVA: lines('  - [skip] b', '  ─', '', '  1 test skipped'),
      tape: lines('TAP version 13', '# SKIP a', '', '1..0', '# tests 0', '# pass  0', '', '# ok'),
      uvu: lines('  (0 / 0)', '', '  Total:     0', '  Passed:    0', '  Skipped:   1'),
      Bun: lines('', ' 0 pass', ' 1 skip', ' 1 todo', ' 0 fail'),
      'with colors': '\u001B[2m      Tests \u001B[22m \u001B[33m2 skipped\u001B[39m (2)',
      'one package of many, in Turborepo': 'web:test:       Tests  2 skipped (2)',
      'one package of many, in pnpm': 'packages/web test:       Tests  2 skipped (2)',
    })) {
      expect(ranNone(text), tool).toBe(true);
    }
  });

  it('sees that a test ran, also beside others that did not', () => {
    for (const [tool, text] of Object.entries({
      Vitest: lines(' Test Files  1 passed (1)', '      Tests  1 passed | 1 skipped (2)'),
      Jest: lines(
        'Test Suites: 1 passed, 1 total',
        'Tests:       1 skipped, 1 passed, 2 total',
        'Snapshots:   0 total',
      ),
      Mocha: lines('  12 passing (1s)', '  1 pending'),
      'Node.js': lines('ℹ tests 2', 'ℹ pass 1', 'ℹ fail 0', 'ℹ skipped 1'),
      Playwright: lines(
        'Running 2 tests using 1 worker',
        '·°',
        '  1 skipped',
        '  1 passed (252ms)',
      ),
      'Playwright, at the second try': lines('Running 1 test using 1 worker', '  1 flaky'),
      AVA: lines('  1 test passed', '  1 test skipped'),
      tape: lines('# tests 1', '# pass  1', '', '# ok'),
      uvu: lines('  Total:     1', '  Passed:    1', '  Skipped:   1'),
      Bun: lines(' 1 pass', ' 1 skip', ' 0 fail'),
      'one package of two': lines(
        'web:test: No test files found, exiting with code 0',
        'api:test:       Tests  3 passed (3)',
      ),
      'two tools': lines('      Tests  3 passed (3)', '', '  0 passing (0ms)'),
    })) {
      expect(ranNone(text), tool).toBe(false);
    }
  });

  it('says nothing of a script that is no tool for tests', () => {
    for (const text of [
      '',
      'ok',
      'All matched files use Prettier code style!',
      '✖ 0 problems (0 errors, 0 warnings)',
      'Found 0 errors.',
      'vite v8.0.0 building for production...\n✓ 12 modules transformed.',
      'Error: no test specified',
      'Tests are not written yet',
      'We passed 0 files',
      '3 skipped',
      // Vitest and Jest fail with these words, and then the script does not end well.
      'No test files found, exiting with code 1',
      'No tests found, exiting with code 1',
    ]) {
      expect(ranNone(text), text).toBe(false);
    }
  });

  it('takes no time for a long line', () => {
    const began = Date.now();
    expect(ranNone(`Tests ${'1 passed '.repeat(20_000)}`)).toBe(false);
    expect(ranNone(`${`Tests ${'1 '.repeat(140)}\n`.repeat(700)}`)).toBe(false);
    expect(ranNone(`Tests${' '.repeat(140)}${'9'.repeat(140)}x\n`.repeat(700))).toBe(false);
    expect(Date.now() - began).toBeLessThan(2_000);
  });
});

describe('hasTests', () => {
  const made: string[] = [];
  afterEach(() => {
    for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });
  function repoWith(...files: string[]): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-empty-'));
    made.push(dir);
    for (const file of files) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), '');
    }
    return dir;
  }

  it('finds a file by the names that the tools look for', async () => {
    for (const file of [
      'a.test.ts',
      'src/deep/a.spec.mjs',
      'src/a_test.js',
      'checkout.e2e.ts',
      'checkout.cy.ts',
      'src/checkout-e2e.mjs',
      'src/checkout_cy.js',
      'src/__tests__/a.tsx',
      'test/index.js',
      'packages/web/tests/a.cjs',
    ]) {
      expect(await hasTests(repoWith('package.json', file)), file).toBe(true);
    }
  });

  it('finds none in a repo without tests', async () => {
    const none = repoWith(
      'package.json',
      'src/index.ts',
      'src/latest.ts',
      'src/contest/a.ts',
      'test/data.json',
      // The packages have tests of their own.
      'node_modules/thing/test/a.js',
      '.cache/a.test.js',
    );
    // A link can lead out of the repo.
    fs.symlinkSync(repoWith('a.test.ts'), path.join(none, 'elsewhere'));

    expect(await hasTests(none)).toBe(false);
    expect(await hasTests(path.join(none, 'gone'))).toBe(false);
  });
});
