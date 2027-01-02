// The changes as text without a window, by the clock of a Friday.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiState } from '../../shared/ai';
import { numbers } from './agentsFixture';
import { ChangesScreen } from './ChangesScreen';
import type { Desk, State } from './desk';

/** A moment by the clock of this Mac, in December 2026. The 25th is a Friday. */
const at = (day: number, clock = '12:00') =>
  new Date(2026, 11, day, ...(clock.split(':').map(Number) as [number, number])).toISOString();
beforeEach(() => vi.useFakeTimers({ now: new Date(at(25, '13:41')) }));
afterEach(() => vi.useRealTimers());

const checks = (...ends: boolean[]) => ({
  ran: true,
  steps: ends.map((ok, n) => ({ name: ['lint', 'test'][n], ok })),
});
const task = (id: number, when: string, forged: object, more: object = {}) => ({
  id,
  title: `Title ${id}`,
  priority: 'p2',
  forged: { ok: true, at: when, files: [{ path: 'a.ts' }], more: 0, ...forged },
  ...more,
});
const read = { read: true, found: [], then: null };
const live = (test: string, more: object = {}) => ({ released: { ok: true, test, ...more } });
const tasks = [
  task(
    3,
    at(16),
    { checks: checks(true), review: read, ...live('held') },
    { closed: { as: 'done' } },
  ),
  task(4, at(21), { checks: checks(true), ...live('broke') }),
  task(7, at(25, '11:20'), { files: [1, 2, 3], checks: checks(true, false) }),
  task(8, at(23), {
    checks: checks(true, true),
    review: { read: true, found: ['One'], then: 'fixed' },
    pushed: { ok: true, at: at(23) },
    opened: { ok: true, number: 11 },
  }),
  task(14, at(25, '13:20'), {}),
  { id: 11, title: 'Title 11', priority: 'p2', forged: { ok: false, at: at(25), why: 'blocked' } },
  { id: 15, title: 'Title 15', priority: 'p2' },
];
const facts = {
  board: { tasks },
  helm: { waits: [] },
  forge: { task: 14, step: 'checks' },
  log: [],
  release: { on: true },
};
const repo = { name: 'thing', folder: '~/thing', repo: 'https://github.com/o/thing', site: null };
const pull = () => {};
const drawn = (known: object = {}, more: object = {}, project: object = repo) =>
  renderToStaticMarkup(
    <ChangesScreen
      desk={{ project, acts: { pull } } as unknown as Desk}
      state={
        {
          facts: { ...facts, ...known },
          doing: {},
          said: {},
          posted: {},
          ...more,
        } as unknown as State
      }
      ai={{} as AiState}
    />,
  );
const words = (html: string) => html.split(/<[^>]*>/).filter(Boolean);
/** The rows, each as its address and the text of its cells. */
const rows = (html: string) =>
  [...html.matchAll(/<li>(.*?)<\/li>/g)].map(([, row = '']) => [
    /href="([^"]*)"/.exec(row)?.[1] ?? null,
    ...words(row).filter((text) => text !== '›'),
  ]);

describe('ChangesScreen', () => {
  it('counts what runs, what waits, what stopped and what was pushed', () => {
    expect(numbers(drawn())).toEqual([
      ['Running', '1', 'Task 14'],
      ['Waiting for you', '1', 'Pull request 11'],
      ['Stopped', '2', 'Tasks 4 and 7'],
      ['Pushed this week', '1', 'With a pull request'],
    ]);
    expect(numbers(drawn({ board: { tasks: [] }, forge: { task: null, step: null } }))).toEqual([
      ['Running', '0', 'Nothing now'],
      ['Waiting for you', '0', 'Nothing now'],
      ['Stopped', '0', 'Nothing now'],
      ['Pushed this week', '0', 'None since Monday'],
    ]);
  });

  it('lists each task with a change, the newest first, and how far each one got', () => {
    expect(rows(drawn())).toEqual([
      ['#/p/thing/tasks/14', 'Title 14', 'Task 14', '1 file', 'Running', '13:20'],
      ['#/p/thing/tasks/7', 'Title 7', 'Task 7', '3 files', 'Test failed', '11:20'],
      [
        '#/p/thing/tasks/8',
        'Title 8',
        'Task 8',
        '1 file',
        '2 passed',
        '1 corrected',
        '11',
        'Wednesday',
        'PR #11\u00a0',
        '↗',
      ],
      ['#/p/thing/tasks/4', 'Title 4', 'Task 4', '1 file', '1 passed', 'Release failed', 'Monday'],
      [
        '#/p/thing/tasks/3',
        'Title 3',
        'Task 3',
        '1 file',
        '1 passed',
        'Nothing found',
        'Released',
        '16 December',
      ],
    ]);
  });

  it('distinguishes a live script that did not run from one that passed or failed', () => {
    const commit = 'a'.repeat(40);
    const status = (end: object, revision: string | null = commit) => {
      const one = task(4, at(21), {
        checks: checks(true),
        ...live('held', {
          at: at(21),
          url: 'https://thing.example/',
          commit,
          deployment: { at: at(21), revision },
          expectsTrial: true,
          trial: { script: 'test:live', end },
        }),
      });
      return rows(drawn({ board: { tasks: [one] } }))[0]?.[5];
    };

    const install = { ran: false, at: at(21), why: 'install', detail: null };
    expect(status(install)).toBe('Live check not run');
    expect(status(install, null)).toBe('Live check not run');
    expect(status(checks(true))).toBe('Released');
    expect(status(checks(false))).toBe('Release failed');
  });

  it('shows the eight newest changes, and then how many more there are', () => {
    const many = Array.from({ length: 10 }, (_, n) => task(n + 1, at(n + 1), {}));
    const html = drawn({ board: { tasks: many } });
    expect(rows(html).map(([, title]) => title)).toEqual(
      [10, 9, 8, 7, 6, 5, 4, 3].map((id) => `Title ${id}`),
    );
    expect(html).toContain('>Show 2 more</button>');
  });

  it('keeps the same room beside each row and the names while one of them has a button', () => {
    expect(drawn()).toMatch(/<div class="list acted" style="[^"]*--acts:/);
    expect(drawn({ board: { tasks: [task(7, at(25), {})] } })).toContain('<div class="list" ');
  });

  it('says nothing of the release while an agent works again on a task that was released', () => {
    const one = task(4, at(21), { checks: checks(true), ...live('broke') });
    const again = {
      ...{ board: { tasks: [one] }, forge: { task: 4, step: 'code' } },
      release: { on: false },
    };
    expect(rows(drawn(again))[0]?.slice(1)).toEqual(['Title 4', 'Task 4', 'Running', 'Monday']);
  });

  it('puts a badge only on what runs and on what failed', () => {
    const badges = [...drawn().matchAll(/class="badge (\w+)"[^>]*>(?:<svg.*?<\/svg>)?([^<]*)/g)];
    expect(badges.map(([, tone, text]) => [tone, text])).toEqual([
      ['violet', 'Running'],
      ['amber', 'Test failed'],
      ['amber', 'Release failed'],
    ]);
  });

  // A check that fails on the repo without the change too says nothing of the change.
  it('counts no check that fails without the change too as a failure of the change', () => {
    const step = (name: string, ok: boolean, more: object = {}) => ({ name, ok, secs: 1, ...more });
    const cell = (...steps: object[]) => {
      const one = task(7, at(25), { checks: { ran: true, steps } });
      return rows(drawn({ board: { tasks: [one] } }))[0]?.[4];
    };

    expect(cell(step('lint', true), step('test', false, { alone: true }))).toBe('1 of 2 passed');
    expect(cell(step('lint', false, { alone: true }), step('test', false))).toBe('Test failed');
  });

  it('has no filled button', () => {
    expect(drawn()).not.toContain('button primary');
  });

  it('says that there is no change, and not before the board is there', () => {
    expect(drawn({ board: { tasks: [] } })).toContain('No change has been made yet.');
    expect(drawn({ board: null })).not.toContain('No change has been made yet.');
    expect(drawn({ board: null })).toContain('Changes</h1>');
    expect(drawn({ board: null }, { said: { radar: 'It broke.' } })).toContain(
      '<p class="note problem">It broke.</p>',
    );
  });

  it('says of a website without a repo that there is no code to change', () => {
    const html = drawn({ board: { tasks: [] } }, {}, { ...repo, repo: null });
    expect(html).toContain(
      'This project has no repo, so there is no code that Forge could change.',
    );
    expect(numbers(html)).toEqual([]);
  });

  it('has a button for each pull request, beside the link of its row', () => {
    expect(drawn()).toMatch(
      /<\/a><button type="button"[^>]* aria-label="PR #11">.*?<\/button><\/li>/,
    );
    expect(drawn().match(/aria-label="PR #/g)).toHaveLength(1);
  });
});
