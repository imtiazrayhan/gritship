import { createElement } from 'react';
import { expect, it, vi } from 'vitest';
import type { Task } from '../../shared/board';
import type { Patch } from '../../shared/forge';
import type { Project } from '../../shared/project';
import * as page from './pressFixture';
import { Work } from './Work';

vi.mock('react', async (real) => (await import('./pressFixture')).holding(await real()));
vi.mock('react/jsx-dev-runtime', async (real) =>
  (await import('./pressFixture')).keeping(await real()),
);

it('shows the diff when a file is reopened after a temporary git failure', async () => {
  const task = {
    id: 4,
    auto: true,
    forged: {
      ok: true,
      at: '2026-12-25T09:45:00.000Z',
      by: 'claude',
      branch: 'gritship/task-4',
      folder: '~/work/task-4',
      files: [{ path: 'src/footer.txt', added: 1, removed: 1 }],
      more: 0,
    },
  } as Task;
  let attempts = 0;
  const work = createElement(Work, {
    task,
    project: { name: 'thing', repo: 'https://github.com/owner/thing' } as Project,
    at: null,
    step: null,
    stop: null,
    live: null,
    script: undefined,
    locked: false,
    start: () => {},
    check: () => {},
    discard: () => {},
    patch: async (): Promise<Patch> =>
      ++attempts === 1
        ? { ok: false, why: 'failed', detail: 'busy' }
        : { ok: true, text: '@@ -1 +1 @@\n-old footer\n+new footer\n', cut: false },
  });

  page.reset();
  page.drawn(work);
  const states = [];
  for (const open of [true, false, true]) {
    const row = page.part('details', (props) => !!props.onToggle);
    const toggle = row.onToggle as (event: { currentTarget: { open: boolean } }) => void;
    toggle({ currentTarget: { open } });
    await Promise.resolve();
    const html = page.drawn(work);
    if (open) {
      states.push({
        attempts,
        failed: html.includes('git could not show this change'),
        showsDiff: html.includes('+new footer'),
      });
    } else {
      states.push({ attempts });
    }
  }
  expect(states).toEqual([
    { attempts: 1, failed: true, showsDiff: false },
    { attempts: 1 },
    { attempts: 2, failed: false, showsDiff: true },
  ]);
});
