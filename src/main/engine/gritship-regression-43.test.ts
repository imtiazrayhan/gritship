import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { follow } from './forge';

it('checks all 21 open pull requests over two looks at the project', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-follow-'));
  try {
    const folder = path.join(root, 'thing');
    fs.mkdirSync(folder);
    const project = { repo: 'https://github.com/owner/thing', site: null };
    fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify(project));
    const at = '2026-12-20T08:00:00.000Z';
    const tasks = Array.from({ length: 21 }, (_, index) => {
      const id = index + 1;
      return {
        id,
        key: `old-${id}`,
        title: `Fix the link number ${id}`,
        priority: 'p2',
        auto: true,
        why: 'A visitor gets an error page.',
        evidence: 'README.md links to /doc.',
        todo: 'Change the link to /docs.',
        done: 'The link opens the docs.',
        added: at,
        by: 'claude',
        forged: {
          ok: true,
          at,
          by: 'claude',
          branch: `gritship/task-${id}`,
          folder: path.join(folder, 'work', `task-${id}`),
          files: [{ path: 'README.md', added: 1, removed: 1 }],
          more: 0,
          pushed: { ok: true, at, commit: 'a'.repeat(40), base: 'main' },
          opened: { ok: true, at, number: id },
        },
      };
    });
    fs.writeFileSync(path.join(folder, 'board.json'), JSON.stringify({ tasks, last: null }));

    const asked = new Set<number | string>();
    for (let look = 0; look < 2; look++) {
      await follow('thing', root, (_, which) => {
        asked.add(which);
        return Promise.resolve(null);
      });
    }
    expect(asked.size).toBe(21);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
