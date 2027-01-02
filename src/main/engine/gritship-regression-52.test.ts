import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { work, type Io } from './forge';

it('keeps an untracked file when Forge is asked to start the task over', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-forge-')));
  try {
    const folder = path.join(root, 'thing');
    const repo = path.join(folder, 'repo');
    fs.mkdirSync(repo, { recursive: true });
    const project = { repo: 'https://github.com/owner/thing', site: null };
    fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify(project));
    const task = {
      id: 1,
      key: 'link',
      title: 'Fix the link',
      priority: 'p2',
      auto: true,
      why: 'The link is broken.',
      evidence: 'README.md links to /doc.',
      todo: 'Change the link to /docs.',
      done: 'The link opens the docs.',
      added: '2026-12-20T08:00:00.000Z',
      by: 'claude',
    };
    const board = { tasks: [task], last: null };
    fs.writeFileSync(path.join(folder, 'board.json'), JSON.stringify(board));
    const options = { cwd: repo, encoding: 'utf8' as const };
    execFileSync('git', ['init', '--quiet', '--template='], options);
    fs.writeFileSync(path.join(repo, 'README.md'), 'See /doc.\n');
    execFileSync('git', ['add', 'README.md'], options);
    execFileSync(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'first'],
      { ...options, env: { ...process.env, GIT_CONFIG_GLOBAL: os.devNull } },
    );
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], options).trim();
    const io: Partial<Io> = {
      root,
      full: async () => false,
      newest: async () => ({ ok: true as const, commit }),
      models: async () => ({ coder: ['claude-opus-5-6'], reviewer: [] }),
      ask: async (job) => {
        fs.writeFileSync(path.join(job.cwd!, 'README.md'), 'See /docs.\n');
        return {
          by: 'claude' as const,
          value: { summary: 'Fixed the link.', verify: 'Read README.md.', blocked: '' },
        };
      },
    };
    await work('thing', 1, io);
    const file = path.join(folder, 'work', 'task-1', 'notes.txt');
    fs.writeFileSync(file, 'my notes');
    await work('thing', 1, io);

    expect(fs.existsSync(file) && fs.readFileSync(file, 'utf8')).toBe('my notes');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
