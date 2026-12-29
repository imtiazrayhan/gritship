import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { check } from './check';

it('records a focused npm test when Vitest already uses the verbose reporter', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-check-'));
  const file = 'test/site.test.ts';
  const verify = 'npm test -- ' + file;
  const commands: string[][] = [];
  try {
    const result = await check(
      async (repo) => {
        const scripts = { test: 'vitest run --reporter=verbose' };
        fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ scripts }));
        fs.writeFileSync(path.join(repo, 'package-lock.json'), '{}');
      },
      {
        temp,
        caches: temp,
        tools: () => ({ bin: '/bin', node: '/bin/node', npm: '/lib/npm-cli.js' }),
        full: async () => false,
        gate: async () => ({ port: 50123, close: () => undefined }),
        shut: async ({ phase, cmd }) => {
          if (phase === 'check') {
            commands.push(cmd.slice(2));
            if (cmd.at(-1) !== file) return { code: 1, out: '', err: 'Unexpected test file' };
          }
          return { code: 0, out: '', err: '' };
        },
        launchd: async () => null,
      },
      undefined,
      { report: true, focused: true, verify },
    );

    const empty = result.ran && result.steps.some((step) => step.empty);
    expect({ commands, result, empty }).toMatchObject({
      commands: [['run', 'test', '--', file]],
      result: { ran: true, steps: [{ name: verify, ok: true, out: null }], left: [] },
      empty: false,
    });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
