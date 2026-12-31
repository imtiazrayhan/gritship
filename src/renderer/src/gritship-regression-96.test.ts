import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { at, filled, helm, screen, task } from './agentsFixture';
import { OverviewScreen } from './OverviewScreen';

it('offers another review in Harbor for an open local fix within the remaining allowance', () => {
  const when = at('11:00');
  const file = 'gritship-regression-7.test.ts';
  const fix = task(7, {
    kind: 'code',
    defect: true,
    forged: {
      ok: true,
      at: when,
      by: 'claude',
      branch: 'gritship/task-7',
      folder: 'work/task-7',
      files: [
        { path: 'link.ts', added: 1, removed: 1 },
        { path: file, added: 1, removed: 0 },
      ],
      more: 0,
      regression: { file, blob: 'a'.repeat(40) },
      checks: {
        ran: true,
        at: when,
        steps: [{ name: 'test', ok: true, secs: 1, out: null, regressions: [file] }],
        left: [],
      },
      review: {
        read: true,
        at: when,
        by: 'agy',
        tree: 'b'.repeat(40),
        found: [],
        then: null,
        detail: null,
      },
    },
  });
  const view = screen({
    board: { ...screen().state.facts.board!, tasks: [fix] },
    helm: {
      ...helm,
      on: false,
      one: {
        goal: 'Follow a docs link',
        task: 7,
        phase: 'review',
        detail: 'Inspect the local fix.',
        used: 4,
        limit: 6,
      },
    },
  });
  const html = renderToStaticMarkup(createElement(OverviewScreen, view));
  expect(filled(html)).toContainEqual(['Review again · 2 starts left', true]);
});
