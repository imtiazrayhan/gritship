import { expect, it } from 'vitest';
import type { Task } from '../../shared/board';
import { standing, waitsForYou } from './counting';

it('keeps a confirmed deployment waiting when the required live script could not run', () => {
  const at = '2026-12-20T12:00:00.000Z';
  const commit = 'a'.repeat(40);
  const task: Task = {
    id: 1,
    key: 'contact-link',
    title: 'Fix the contact link',
    priority: 'p2',
    auto: true,
    why: 'Visitors cannot reach support.',
    evidence: 'The contact link is broken.',
    todo: 'Update the link.',
    done: 'The contact page opens.',
    added: at,
    by: 'claude',
    forged: {
      ok: true,
      at,
      by: 'claude',
      branch: 'contact-link',
      folder: 'site',
      files: [{ path: 'index.html', added: 1, removed: 1 }],
      more: 0,
      released: {
        ok: true,
        at,
        commit,
        base: 'main',
        url: 'https://thing.example/',
        test: 'held',
        deployment: { at, revision: commit },
        expectsTrial: true,
        trial: {
          script: 'test:live',
          end: { ran: false, at, why: 'install', detail: null },
        },
      },
    },
  };
  const board = { tasks: [task], last: null, running: false, room: 2, limits: { open: 3, run: 3 } };

  const facts = { board, helm: null, forge: { task: null, step: null } };
  const waiting = waitsForYou(facts).map((one) => ({ task: one, status: standing(one, facts) }));
  expect(waiting).toMatchObject([{ task, status: { kind: 'trial', text: 'Live check not run' } }]);
});
