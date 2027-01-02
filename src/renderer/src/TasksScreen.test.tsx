// The list of the tasks, as text without a window: its rows and where they lead, its views, and
// what it says when it is empty.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Checks, Forged, Task } from '../../shared/board';
import type { Screen } from './desk';
import { filterTasks, steady, TasksScreen } from './TasksScreen';

// There is no window here to press in, so a screen can begin with what a press left: the state that
// begins with the first value begins with the second.
const { left } = vi.hoisted(() => ({ left: new Map<unknown, unknown>() }));
vi.mock('react', async (real) => {
  const react = await real<typeof import('react')>();
  const useState = (first: unknown) => react.useState(left.has(first) ? left.get(first) : first);
  return { ...react, useState };
});
beforeEach(() => left.clear());

const at = '2026-12-20T08:00:00.000Z';
const ran = { ok: true, at, by: 'claude', added: 1, summary: '' };
const task = (id: number, more: Partial<Task> = {}) =>
  ({
    id,
    title: `Title ${id}`,
    priority: 'p2',
    todo: `Do ${id}.`,
    why: '',
    by: 'claude',
    ...more,
  }) as Task;
const forged = {
  ok: true,
  at,
  by: 'claude',
  branch: '',
  folder: '',
  files: [],
  more: 0,
} satisfies Forged;
const tasks = [
  task(1, { priority: 'p1' }),
  task(2, { forged }),
  task(3, { by: 'you', todo: '', why: 'It is slow.\nVery.' }),
  task(4, { agent: 'growth', added: at }),
  task(5, { agent: { id: 1, name: 'Issue reader' } }),
  task(6, { closed: { at: '2026-12-21T08:00:00.000Z', as: 'done' } }),
  task(7, { closed: { at: '2026-12-22T08:00:00.000Z', as: 'unwanted' }, priority: 'p3' }),
  task(8, { priority: 'p3' }),
];
const board = (all: Task[] | null) =>
  all && { tasks: all, last: null, limits: { open: 40, run: 5 } };

const drawn = (tab: 'open' | 'waiting' | 'closed', all: Task[] | null = tasks, said: object = {}) =>
  renderToStaticMarkup(
    <TasksScreen
      {...({
        desk: { project: { name: 'thing' } },
        state: {
          facts: {
            board: board(all),
            helm: { waits: [3] },
            forge: { task: 5, step: 'code' },
            beacon: { last: ran },
            agents: { agents: [] },
          },
          doing: {},
          said,
        },
      } as unknown as Screen)}
      tab={tab}
    />,
  );
/** The rows of the list, each as its address and its words. */
const rows = (html: string) =>
  [...html.matchAll(/<a class="line" href="([^"]*)".*?<\/a>/g)].map(([row = '', to]) => [
    to,
    ...row
      .replace(/<span class="go".*?<\/span>/, '')
      .split(/<[^>]*>/)
      .filter(Boolean),
  ]);

describe('the tasks', () => {
  it('finds the owning task by pull request, branch and changed file', () => {
    const item = task(24, {
      forged: {
        ...forged,
        ok: true,
        branch: 'save-cart',
        files: [{ path: 'checkout.ts', added: 1, removed: 2 }],
        opened: { ok: true, at, number: 123 },
      } as Forged,
    });
    for (const q of ['#123', 'PR #123', 'save-cart', 'checkout.ts'])
      expect(filterTasks([item], [item], {} as Screen['state']['facts'], q, 'all')).toEqual([item]);
  });
  it('groups the same filtered tasks on the board and links each card to its task', () => {
    left.set('list', 'board');
    const cards = drawn('open');
    expect(cards).toMatch(/Up next.*Title 1.*In progress.*Title 5.*Needs review.*Title 2/s);
    expect(cards).toContain('href="#/p/thing/tasks/5"');
    expect(cards).not.toContain('Title 6');
    left.set('all', 'p1');
    expect(drawn('open')).not.toContain('Title 5');
    left.clear();
    left.set('list', 'board');
    expect(drawn('closed')).toMatch(/Done.*Title 6.*Dismissed.*Title 7/s);
  });
  it('lists the open ones: what waits for the user, what Forge works on, and then the rest', () => {
    expect(rows(drawn('open'))).toEqual([
      ['#/p/thing/tasks/2', '2', 'Title 2', 'Do 2.', 'Improvement', 'Radar', 'Change to review'],
      [
        '#/p/thing/tasks/5',
        '5',
        'Title 5',
        'Do 5.',
        'Improvement',
        'Issue reader',
        'Forge is working',
      ],
      ['#/p/thing/tasks/1', '1', 'Title 1', 'Do 1.', 'Broken or unsafe', 'Radar'],
      ['#/p/thing/tasks/4', '4', 'Title 4', 'Do 4.', 'Improvement', 'Beacon', 'New'],
      ['#/p/thing/tasks/3', '3', 'Title 3', 'It is slow.', 'Improvement', 'You', 'Waits for Helm'],
      ['#/p/thing/tasks/8', '8', 'Title 8', 'Do 8.', 'Nice to have', 'Radar'],
    ]);
    // Only what is out of the usual has a badge.
    expect(drawn('open').match(/class="badge/g)).toHaveLength(2);
  });

  it('has a view for what waits for the user, and one for the closed ones, the last closed first', () => {
    expect(rows(drawn('waiting')).map(([to]) => to)).toEqual(['#/p/thing/tasks/2']);
    expect(rows(drawn('closed'))).toEqual([
      ['#/p/thing/tasks/7', '7', 'Title 7', 'Do 7.', 'Nice to have', 'Radar', 'Not wanted'],
      ['#/p/thing/tasks/6', '6', 'Title 6', 'Do 6.', 'Improvement', 'Radar', 'Done'],
    ]);
    expect(drawn('closed')).toContain('2 closed tasks');
    expect(drawn('open')).not.toContain('closed tasks');
  });

  it('keeps an unrun live check in Waiting for you and distinguishes it from a failure', () => {
    const commit = 'a'.repeat(40);
    const waiting = (end: Checks) => {
      const one = task(2, {
        forged: {
          ...forged,
          released: {
            ok: true,
            at,
            commit,
            base: 'main',
            url: 'https://thing.example/',
            test: 'held',
            deployment: { at, revision: commit },
            expectsTrial: true,
            trial: { script: 'test:live', end },
          },
        },
      });
      return rows(drawn('waiting', [one])).map((row) => [row[0], row.at(-1)]);
    };
    const step = { name: 'test:live', secs: 1, out: null };
    expect(waiting({ ran: false, at, why: 'install', detail: null })).toEqual([
      ['#/p/thing/tasks/2', 'Live check not run'],
    ]);
    expect(waiting({ ran: true, at, steps: [{ ...step, ok: true }], left: [] })).toEqual([]);
    expect(waiting({ ran: true, at, steps: [{ ...step, ok: false }], left: [] })).toEqual([
      ['#/p/thing/tasks/2', 'Release failed'],
    ]);
  });

  it('has a link to each view and to the form for a new task', () => {
    const html = drawn('waiting');
    const link = (to: string, more: string, text: string) =>
      expect(html).toContain(`href="${to}"${more}>${text}</a>`);

    expect(html).toContain('data-count="6" href="#/p/thing/tasks"');
    expect(html).toContain('data-count="1" href="#/p/thing/tasks?tab=waiting"');
    link('#/p/thing/tasks', '', 'Open');
    link('#/p/thing/tasks?tab=waiting', ' aria-current="page"', 'Waiting for you');
    link('#/p/thing/tasks?tab=closed', '', 'Closed');
    link('#/p/thing/tasks/new', '', 'Add task');
    expect(html).toContain('6 of 40 tasks open');
  });

  it('shows twenty rows, and then how many more there are', () => {
    const many = Array.from({ length: 23 }, (_, n) => task(n + 1));
    expect(rows(drawn('open', many))).toHaveLength(20);
    expect(drawn('open', many)).toContain('Show 3 more');
  });

  it('shows all rows only in the view in which the user asked for them', () => {
    const shut = { closed: { at, as: 'done' } } as const;
    const many = Array.from({ length: 50 }, (_, n) => task(n + 1, n < 25 ? {} : shut));
    left.set(false, 'open');
    expect(rows(drawn('open', many))).toHaveLength(25);
    expect(rows(drawn('closed', many))).toHaveLength(20);
    expect(drawn('closed', many)).toContain('Show 5 more');
  });

  it('uses a quick filter only in a view that shows its button', () => {
    const lit = (html: string) =>
      [...html.matchAll(/aria-pressed="true"[^>]*>([^<]*)</g)].map(([, text]) => text);
    left.set('all', 'needs-you');
    expect(rows(drawn('open')).map(([, id]) => id)).toEqual(['2']);
    expect(lit(drawn('open'))).toEqual(['Needs you']);
    expect(rows(drawn('closed')).map(([, id]) => id)).toEqual(['7', '6']);
    expect(lit(drawn('closed'))).toEqual(['All']);
  });

  it('keeps search visible and names the active filter even when the choices are closed', () => {
    const html = drawn('open');
    expect(html).toContain('aria-expanded="false" aria-controls="task-filters"');
    expect(html).toMatch(/aria-label="Filter tasks".*id="task-filters"[^>]*hidden=""/);
    expect(html).not.toContain('Clear filters');
    left.set(false, true);
    const expanded = drawn('open');
    expect(expanded).toContain('aria-expanded="true" aria-controls="task-filters"');
    expect(expanded).toContain('role="group" aria-label="Quick filters"><button');
    left.clear();
    left.set('all', 'from:Radar');
    const byRadar = drawn('open');
    expect(byRadar).toMatch(/aria-controls="task-filters".*?From Radar<\/button>/);
    expect(rows(byRadar).map(([, id]) => id)).toEqual(['2', '1', '8']);
    left.set('', 'no results here');
    const empty = drawn('open');
    expect(empty).toContain('No tasks match this filter.');
    expect(empty).toContain('>Clear filters</button>');
    expect(drawn('open', [])).not.toContain('task-filters');
  });

  it('renders search box, filter chips, and inline Close task and Dismiss buttons on open tasks', () => {
    const html = renderToStaticMarkup(
      <TasksScreen
        {...({
          desk: {
            project: { name: 'thing', repo: 'https://github.com/o/thing' },
            acts: { close: () => {} },
          },
          state: {
            facts: {
              board: board([
                ...tasks,
                task(22, { agent: 'growth', auto: false, outside: { able: true } }),
              ]),
              helm: { waits: [3] },
              forge: { task: 5, step: 'code' },
              beacon: { last: ran },
              agents: { agents: [] },
            },
            doing: {},
            said: {},
          },
        } as unknown as Screen)}
        tab="open"
      />,
    );
    expect(html).toContain('aria-label="Filter tasks"');
    expect(html).toContain('>P1</button>');
    expect(html).toContain('>Forge-ready</button>');
    expect(html).toContain('>Needs you</button>');
    expect(html).toContain('Quick actions for task 2');
    expect(html).toContain('>Close task</button>');
    const local = html.split('Quick actions for task 2"')[1]?.split('</li>')[0];
    expect(local).toContain('>Review</a>');
    expect(local).not.toContain('>Dismiss</button>');
    expect(local).not.toContain('>Close task</button>');
    expect(html).toContain('>Dismiss</button>');
    const proposal = html.split('Quick actions for task 22')[1]?.split('</li>')[0];
    expect(proposal).toContain('href="#/p/thing/tasks/22"');
    expect(proposal).toContain('>Review</a>');
    expect(proposal).toContain('>Dismiss</button>');
    expect(proposal).not.toContain('>Done</button>');
    expect(proposal).not.toContain('>Close task</button>');
  });

  it('filters tasks by search query, priority, Forge-ready, needs-you, and agent', () => {
    const facts = {
      board: board(tasks),
      helm: { waits: [3] },
      forge: { task: 5, step: 'code' },
      beacon: { last: ran },
      agents: { agents: [] },
    } as unknown as Screen['state']['facts'];
    const open = tasks.filter((t) => !t.closed);
    expect(filterTasks(open, tasks, facts, 'Title 4', 'all').map((t) => t.id)).toEqual([4]);
    expect(filterTasks(open, tasks, facts, '', 'p1').map((t) => t.id)).toEqual([1]);
    expect(filterTasks(open, tasks, facts, '', 'needs-you').map((t) => t.id)).toEqual([2]);
    expect(filterTasks(open, tasks, facts, '', 'from:Beacon').map((t) => t.id)).toEqual([4]);
  });

  it('shows a task that is set aside last, and under nothing that waits for the user', () => {
    const stuck = { at, said: 'The test check failed.', aside: true as const };
    const all = [...tasks, task(9, { priority: 'p1', forged, stuck })];
    const order = (html: string) => rows(html).map(([, id]) => id);

    expect(rows(drawn('open', all)).at(-1)).toEqual([
      '#/p/thing/tasks/9',
      '9',
      'Title 9',
      'Do 9.',
      'Broken or unsafe',
      'Radar',
      'Set aside',
    ]);
    expect(order(drawn('waiting', all))).toEqual(['2']);
    left.set('all', 'needs-you');
    expect(order(drawn('open', all))).toEqual(['2']);
    left.clear();
    left.set('list', 'board');
    expect(drawn('open', all)).toMatch(/Needs review.*Title 2.*<h2>Set aside.*Title 9/s);
  });

  it('lists under Forge-ready only what Forge does: code tasks', () => {
    const all = [
      task(1, { auto: true }),
      task(2, { auto: true, kind: 'content' }),
      task(3, { auto: false }),
      task(4, { auto: true, kind: 'code' }),
    ];
    const facts = { board: board(all) } as unknown as Screen['state']['facts'];
    expect(filterTasks(all, all, facts, '', 'auto').map((t) => t.id)).toEqual([1, 4]);
  });

  it('keeps the place of each row, also of one that left the list, and puts a new one last', () => {
    const now = [9, 8, 4, 2, 1].map((id) => task(id));
    const gone = task(3, { closed: { at, as: 'done' } });
    const rows = steady(
      now,
      [1, 2, 3, 4, 5].map((id) => task(id)),
      [gone, ...now],
    );

    // Without the third row the fourth would come under the pointer that has just closed the third.
    expect(rows.map((t) => t.id)).toEqual([1, 2, 3, 4, 5, 9, 8]);
    // Each is as the board has it now. One that is not on the board any more is as it was.
    expect(rows[2]).toBe(gone);
    expect(rows[1]).toBe(now[3]);
    expect(rows[4]).toEqual(task(5));
    expect(steady(now, [], now)).toEqual(now);
  });

  it('says in one line that a view is empty, and not before the board is there', () => {
    expect(drawn('open', [])).toContain('No open tasks. Choose Add task to get started.');
    expect(drawn('waiting', [])).toContain('No tasks need your input.');
    expect(drawn('closed', [])).toContain('Closed tasks will appear here.');
    expect(drawn('closed', [])).not.toContain('0 closed');
    expect(drawn('open', null)).not.toContain('No task');
    expect(drawn('open', null)).toContain('Work</h1>');
  });

  it('says why the app gave no board, and what was refused on a task that the user left', () => {
    const said = { radar: 'It broke.', task: { at: 7, text: 'Try again.' } };
    expect(drawn('open', null, said)).toContain('<p class="note problem">It broke.</p>');
    expect(drawn('open', tasks, said)).toContain('<p class="note problem">Task 7. Try again.</p>');
    // How a run of Radar ended is on the screen of Radar.
    expect(drawn('open', tasks, said)).not.toContain('It broke.');
  });
});
