import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { edit, known, workerOf } from './board';
import { brief } from './forge';
import { assignment } from './strategy';

it('keeps a Radar defect across type changes and asks only Forge for its regression test', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-board-'));
  try {
    const folder = path.join(root, 'thing');
    const links = { repo: 'https://github.com/owner/thing', site: null };
    const project = { name: 'thing', folder, ...links };
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify(links));
    const task = {
      id: 1,
      key: 'footer-docs-link',
      title: 'Fix the link to the docs in the footer',
      priority: 'p2',
      kind: 'code',
      defect: true,
      auto: true,
      why: 'Visitors get an error page.',
      evidence: 'src/Footer.tsx:12 links to /doc instead of /docs.',
      todo: 'Change the link to /docs.',
      done: 'The footer link opens the docs.',
      added: '2026-12-20T08:00:00.000Z',
      by: 'claude',
    };
    const board = { tasks: [task], last: null };
    fs.writeFileSync(path.join(folder, 'board.json'), JSON.stringify(board));

    edit('thing', 1, { kind: 'content' }, root);
    const content = known('thing', root).tasks[0];
    edit('thing', 1, { kind: 'code' }, root);
    const code = known('thing', root).tasks[0];

    const prompts = [content, code].map((saved) => {
      if (!saved) return null;
      const worker = workerOf(saved);
      const prompt = brief(project, saved, undefined, worker);
      const asks = prompt.includes('gritship-regression-1.test.ts');
      return { worker, defect: saved.defect, asks, plan: assignment(folder, saved) };
    });
    expect(prompts).toEqual([
      {
        worker: 'beacon',
        defect: true,
        asks: false,
        plan: expect.stringContaining('Check the rendered page, claims, links'),
      },
      {
        worker: 'forge',
        defect: true,
        asks: true,
        plan: expect.stringContaining('A regression test fails before the fix'),
      },
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
