import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { Forged, Task } from '../../shared/board';
import type { Project } from '../../shared/project';
import { Work } from './Work';

it('hides local actions after cleanup even when the task is reopened', () => {
  const at = '2026-12-25T09:45:00.000Z';
  const forged: Forged = {
    ok: true,
    at,
    by: 'claude',
    branch: 'gritship/task-4',
    folder: '~/.gritship/projects/thing/work/task-4',
    files: [{ path: 'src/Footer.tsx', added: 1, removed: 1 }],
    more: 0,
    pushed: { ok: true, at, commit: 'a'.repeat(40), base: 'main' },
    checks: {
      ran: true,
      at,
      steps: [{ name: 'test', ok: false, secs: 1, out: 'Saved failure' }],
      left: [],
    },
  };
  const cleared = { ...forged, cleared: at };
  const states: Pick<Task, 'closed' | 'forged'>[] = [
    { closed: { at, as: 'done' }, forged: cleared },
    { forged: cleared },
    { forged },
  ];
  const screens = states.map((state) => {
    const html = renderToStaticMarkup(
      createElement(Work, {
        task: { id: 4, auto: true, ...state } as Task,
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
        patch: async () => ({ ok: true as const, text: '', cut: false }),
        reveal: () => {},
        openFolder: () => {},
      }),
    );

    return {
      buttons: [...html.matchAll(/<button[^>]*>([^<]*)</g)].map(([, label]) => label),
      // Static rendering does not fire the toggle that requests the only file's patch.
      diff: html.includes('<li><details'),
      listed: html.includes('src/Footer.tsx'),
      branch: html.includes('gritship/task-4'),
      result: html.includes('Saved failure'),
    };
  });

  const saved = { listed: true, branch: true, result: true };
  expect(screens).toEqual([
    { ...saved, buttons: ['Copy branch'], diff: false },
    { ...saved, buttons: ['Re-run Forge', 'Copy branch'], diff: false },
    {
      ...saved,
      buttons: [
        'Discard the change',
        'Re-run Forge',
        'Copy branch',
        'Reveal in Finder',
        'Open folder',
        'Run the checks again',
      ],
      diff: true,
    },
  ]);
});
