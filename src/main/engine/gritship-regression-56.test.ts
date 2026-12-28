import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { check } from './check';

it('keeps cart.test.ts incomplete when only old-cart.test.ts passed', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-test-'));
  try {
    const name = 'npm test -- cart.test.ts';
    const result = await check(
      async (to) => {
        const scripts = { test: 'vitest run' };
        fs.writeFileSync(path.join(to, 'package.json'), JSON.stringify({ scripts }));
        fs.writeFileSync(path.join(to, 'package-lock.json'), '{}');
      },
      {
        temp,
        caches: temp,
        tools: () => ({ bin: '/bin', node: '/bin/node', npm: '/lib/npm-cli.js' }),
        full: async () => false,
        gate: async () => ({ port: 50123, close: () => {} }),
        launchd: async () => 'disabled services = {\n}\n',
        shut: async ({ phase }) => ({
          code: 0,
          out: phase === 'check' ? ' ✓ old-cart.test.ts (1 test) 2ms\n Tests  1 passed (1)' : '',
          err: '',
        }),
      },
      undefined,
      { report: true, focused: true, verify: name },
    );

    expect(result).toMatchObject({ ran: true, steps: [{ name, ok: true, empty: true }] });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
