// The screen of Forge, as text without a window. What the sentences say is tested in
// steering.test.ts, forging.test.ts and running.test.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry } from '../../shared/activity';
import type { Checks, Forged } from '../../shared/board';
import {
  at,
  filled,
  helm,
  NOW,
  numbers,
  screen,
  seen,
  switches,
  task,
  unknown,
  website,
  whole,
} from './agentsFixture';
import { ChangesScreen } from './ChangesScreen';
import { ForgeScreen } from './ForgeScreen';
import { refusal, unturned } from './forging';
import { caution } from './steering';

beforeEach(() => vi.useFakeTimers({ now: NOW }));
afterEach(() => vi.useRealTimers());

const drawn = (...what: Parameters<typeof screen>) =>
  renderToStaticMarkup(<ForgeScreen {...screen(...what)} />);

const checks = (...ends: [string, boolean][]): Checks => ({
  ran: true,
  at: at('12:00'),
  steps: ends.map(([name, ok]) => ({ name, ok, secs: 1, out: null })),
  left: [],
});
const change = (clock: string, more: object = {}) =>
  ({
    ok: true,
    at: at(clock),
    by: 'claude',
    branch: 'b',
    folder: 'f',
    files: [],
    more: 0,
    checks: checks(['lint', true], ['test', true]),
    ...more,
  }) as Forged;
const pushed = { ok: true, at: at('12:30'), commit: 'c', base: 'main' };
const tasks = [
  task(7, { forged: change('11:00', { checks: checks(['lint', true], ['test', false]) }) }),
  task(8, { forged: { ok: false, at: at('10:00'), why: 'blocked', detail: null } }),
  task(9, {
    forged: change('12:00', { pushed, opened: { ok: true, at: at('12:31'), number: 12 } }),
  }),
  task(14),
];
const board = { ...screen().state.facts.board!, tasks };
const log: Entry[] = [
  {
    did: 'ended',
    who: 'forge',
    at: at('12:00', 22),
    task: 3,
    end: 'pushed',
    failed: null,
    pull: 11,
  },
  {
    did: 'ended',
    who: 'forge',
    at: at('12:00', 18),
    task: 2,
    end: 'pushed',
    failed: null,
    pull: 10,
  },
];
const known = { board, log };
/** The rows of the list, each as its address and its text. */
const rows = (html: string) =>
  [...html.matchAll(/<a class="line" href="([^"]*)".*?<\/a>/g)].map(([row, to]) => [
    to,
    seen(row).replace(/\s+/g, ' ').trim(),
  ]);

describe('the screen of Forge', () => {
  it('counts nothing that Beacon pushed', () => {
    const [page, post] = [
      { did: 'ended', who: 'beacon', at: at('12:00', 23), task: 5, end: 'pushed' },
      task(6, { kind: 'content', forged: change('12:00', { pushed, worker: 'beacon' }) }),
    ];
    const more = {
      board: { ...board, tasks: [...tasks, post] },
      log: [{ ...page, failed: null, pull: 14 } as Entry, ...log],
    };
    expect(numbers(drawn(more))[2]).toEqual(['Pushed this week', '2', 'Since Monday']);
  });

  it('has the four numbers of Forge', () => {
    expect(numbers(drawn(known))).toEqual([
      ['Working on', 'Nothing', 'Forge is at rest'],
      ['Tasks from Helm today', '2', 'Task 3 is next'],
      // Task 9 today and task 3 on Tuesday. The one of last week does not count.
      ['Pushed this week', '2', 'Since Monday'],
      ['Stopped', '2', 'Tasks 7 and 8, one without a change'],
    ]);
    expect(numbers(drawn({ ...known, forge: { task: 14, step: 'checks' } }))[0]).toEqual([
      'Working on',
      'Task 14',
      'The checks of the project run on the change',
    ]);
  });

  it('counts all that the screen of the changes counts as stopped, and says what is more here', () => {
    const released = {
      ok: true,
      at: at('12:30'),
      commit: 'c',
      base: 'main',
      url: '',
      test: 'broke',
    };
    const broke = task(4, { forged: change('12:00', { released }) });
    const props = screen({ ...known, board: { ...board, tasks: [broke, ...tasks] } });

    expect(numbers(renderToStaticMarkup(<ChangesScreen {...props} />))).toContainEqual([
      'Stopped',
      '2',
      'Tasks 4 and 7',
    ]);
    expect(numbers(renderToStaticMarkup(<ForgeScreen {...props} />))).toContainEqual([
      'Stopped',
      '3',
      'Tasks 4, 7 and 8, one without a change',
    ]);
  });

  it('says on both screens when the required live check did not run', () => {
    const when = at('12:30');
    const commit = 'a'.repeat(40);
    const released = {
      ok: true,
      at: when,
      commit,
      base: 'main',
      url: 'https://thing.example/',
      test: 'held',
      deployment: { at: when, revision: commit },
      expectsTrial: true,
      trial: {
        script: 'test:live',
        end: { ran: false, at: when, why: 'install', detail: null },
      },
    };
    const one = task(4, { forged: change('12:00', { released }) });
    const props = screen({ board: { ...board, tasks: [one] } });
    const summary = ['Stopped', '1', 'The live check did not run on task 4'];

    expect(numbers(renderToStaticMarkup(<ChangesScreen {...props} />))).toContainEqual(summary);
    expect(numbers(renderToStaticMarkup(<ForgeScreen {...props} />))).toContainEqual(summary);
  });

  it('lists the latest changes with the one that it works on first, and links each to its task', () => {
    expect(rows(drawn({ ...known, forge: { task: 14, step: 'code' } }))).toEqual([
      ['#/p/thing/tasks/14', 'The title of 14 Task 14 Running ›'],
      ['#/p/thing/tasks/9', 'The title of 9 Task 9 2 passed 12 ›'],
      ['#/p/thing/tasks/7', 'The title of 7 Task 7 Test failed ›'],
    ]);
    expect(drawn(known)).toContain('href="#/p/thing/changes"');
  });

  it('says in a line that there is no change', () => {
    expect(seen(drawn())).toContain('Forge has changed nothing in this project yet.');
    expect(drawn()).not.toContain('href="#/p/thing/changes"');
  });

  it('has the switch for tasks of Helm and the one for the release, and no filled button', () => {
    const html = drawn(known);

    expect(switches(html)).toEqual([
      ['Helm gives Forge tasks of this project by itself', true],
      ['Forge and Beacon release by themselves for this project', false],
    ]);
    expect(seen(html)).toContain(
      'Each round, Helm picks the most important task Forge can do alone.',
    );
    expect(seen(html)).toContain(
      'Eligible changes can reach the main branch automatically. Require pull requests prevents direct releases.',
    );
    expect(html).toContain('id="live"');
    expect(html).toContain('id="proof"');
    expect(html).toContain('href="#/p/thing/settings"');
    expect(html).toContain('href="#/p/thing/pulls"');
    expect(filled(html)).toEqual([]);
  });

  it('says that GritShip looks at the page for a turn of the switch, and not for the script', () => {
    const looks = 'GritShip looks at the page';
    expect(drawn(known, { doing: { release: true } })).toContain(looks);
    expect(drawn(known, { doing: { script: true } })).not.toContain(looks);
  });

  it('keeps the warning in the open while a change can go live by itself', () => {
    const url = 'https://thing.example/';

    expect(seen(drawn({ release: { on: true, url } }))).toContain(caution(url).text);
    expect(seen(drawn())).not.toContain(caution(null).text);
    expect(whole(drawn())).toContain(caution(null).text);
  });

  it('says in the open why Forge gets no task while its switch is on', () => {
    expect(seen(drawn())).not.toContain('Next, Helm gives Forge');
    const none = drawn({ helm: { ...helm, forge: { ...helm.forge, next: null } } });
    expect(seen(none)).toContain('No open task fits now. Helm gives Forge only');
  });

  it('has no switch and no number for a project without a repo, and says why', () => {
    const html = drawn(known, { project: website });

    expect(seen(html)).toContain(refusal('repo', null));
    expect(switches(html)).toEqual([]);
    expect(numbers(html)).toEqual([]);
  });

  it('says why a switch was not turned, and why nothing is known', () => {
    const said = {
      helm: { text: 'It broke.', problem: true },
      release: unturned('down'),
      script: unturned('script'),
    };
    for (const text of ['It broke.', said.release, said.script]) {
      expect(whole(drawn({}, { said }))).toContain(`<p class="note problem">${text}</p>`);
    }
    const html = drawn(unknown, { said: { radar: 'No board.', log: 'No log.' } });
    expect(seen(html)).toContain('No board.');
    expect(seen(html)).toContain('No log.');
  });

  it('excludes Beacon content changes from Forge latest changes and stopped counts', () => {
    const beaconContent = task(20, {
      kind: 'content',
      forged: change('12:15', { worker: 'beacon' }),
    });
    const beaconStopped = task(21, {
      kind: 'content',
      forged: { ok: false, worker: 'beacon', at: at('11:30'), why: 'blocked', detail: null },
    });
    const html = drawn({
      ...known,
      board: { ...board, tasks: [...tasks, beaconContent, beaconStopped] },
    });

    expect(html).not.toContain('Task 20');
    expect(html).not.toContain('Task 21');
    expect(numbers(html)[3]).toEqual(['Stopped', '2', 'Tasks 7 and 8, one without a change']);
  });
});
