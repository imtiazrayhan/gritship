import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { screen, task } from './agentsFixture';
import { TaskScreen } from './TaskScreen';

it('enables Re-run Beacon for a saved Forge change while Forge works elsewhere', () => {
  const content = task(9, {
    kind: 'content',
    forged: {
      ok: true,
      at: '2026-12-25T09:45:00.000Z',
      by: 'claude',
      branch: 'gritship/task-9',
      folder: '~/work/task-9',
      files: [{ path: 'index.html', added: 1, removed: 1 }],
      more: 0,
    },
  });
  const view = screen({
    board: {
      tasks: [task(7), content],
      last: null,
      running: false,
      room: 5,
      limits: { open: 40, run: 5 },
    },
    forge: { task: 7, step: 'code' },
  });

  const html = renderToStaticMarkup(createElement(TaskScreen, { ...view, id: content.id }));
  const rerun = html.match(/<button\b[^>]*>Re-run Beacon<\/button>/)?.[0];
  expect(rerun?.includes('disabled')).toBe(false);
});
