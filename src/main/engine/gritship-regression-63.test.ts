import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import type { Checks } from '../../shared/board';
import { known as boardOf } from './board';
import { work } from './forge';

it('does not report test as flaky when lint stops the retry before test runs', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-forge-')));
  try {
    const folder = path.join(root, 'thing');
    const cwd = path.join(folder, 'repo');
    fs.mkdirSync(cwd, { recursive: true });
    vi.stubEnv('GIT_CONFIG_GLOBAL', os.devNull);
    execFileSync('git', ['init', '--quiet', '--template='], { cwd });
    const user = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com'];
    execFileSync('git', [...user, 'commit', '--allow-empty', '-qm', 'first'], { cwd });
    const project = { repo: 'https://github.com/owner/thing', site: null };
    const at = '2026-12-25T10:05:00.000Z';
    const task = {
      id: 1,
      key: 'add-link',
      title: 'Add a link',
      priority: 'p2',
      auto: true,
      why: 'Visitors need the docs.',
      evidence: 'The link is missing.',
      todo: 'Link to /docs.',
      done: 'The link opens the docs.',
      added: at,
      by: 'claude',
    };
    fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify(project));
    const board = { tasks: [task], last: null };
    fs.writeFileSync(path.join(folder, 'board.json'), JSON.stringify(board));

    const first: Checks = {
      ran: true,
      at,
      steps: [
        { name: 'lint', ok: true, secs: 1, out: null },
        { name: 'test', ok: false, secs: 1, out: 'FAIL link.test.ts' },
      ],
      left: [],
    };
    const retry: Checks = {
      ran: true,
      at,
      steps: [{ name: 'lint', ok: false, secs: 1, out: 'Unused variable' }],
      left: ['test'],
    };
    let runs = 0;
    await work('thing', 1, {
      root,
      full: async () => false,
      newest: async () => ({ ok: true as const, commit: 'HEAD' }),
      models: async () => ({ coder: ['claude-opus-5-6'], reviewer: [] }),
      ask: async ({ cwd }) => {
        const by = 'claude' as const;
        if (runs) return { by, value: { summary: '', verify: '', blocked: 'Not mine.' } };
        fs.writeFileSync(path.join(cwd!, 'README.md'), 'See /docs.\n');
        const value = { summary: 'Added the link.', verify: 'Read the README.', blocked: '' };
        return { by, value };
      },
      check: async () => (runs++ ? retry : first),
    });

    const change = boardOf('thing', root).tasks[0]?.forged;
    expect(change?.ok && change.fixes).toEqual({ made: 0, stop: 'blocked', detail: null });
  } finally {
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
