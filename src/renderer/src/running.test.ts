import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Board, Checks, Ran, Task } from '../../shared/board';
import type { Helm } from '../../shared/helm';
import type { Project } from '../../shared/project';
import { halt, listed, nextOf, parted, passed, starts, stopped, told, type Now } from './running';

const ai = { models: {}, claude: { ready: true } } as unknown as AiState;
const project: Project = {
  name: 'thing',
  folder: '~/.gritship/projects/thing',
  repo: 'https://github.com/owner/thing',
  site: null,
};
const at = '2026-12-25T12:00:00.000Z';
const last: Ran = {
  ok: true,
  at,
  by: 'claude',
  added: 2,
  summary: 'Two faults.',
  advisories: { ok: true, got: 1, more: 0 },
};
const board = (more: Partial<Board> = {}): Board => ({
  tasks: [],
  last,
  running: false,
  room: 5,
  limits: { open: 40, run: 5 },
  ...more,
});
const now = (more: Partial<Now> = {}): Now => ({
  project,
  ai,
  board: board(),
  atWork: false,
  beacon: false,
  signal: false,
  own: null,
  reading: false,
  fault: null,
  github: false,
  speed: false,
  ...more,
});
const texts = (more: Partial<Now> = {}) => told(now(more)).map(({ text }) => text);

describe('what is said of Radar', () => {
  it('tells of the last run, of what was looked up for it, and of what a run does', () => {
    const [run, faults, does, ...rest] = texts();

    expect(run).toContain('and added 2 tasks. It said: "Two faults."');
    expect(faults).toBe('Radar got one security advisory about the packages of the lockfile.');
    expect(does).toMatch(/^Radar fetches the latest code for AI review and adds at most 5 tasks/);
    expect(rest).toEqual([]);
  });

  it('names in the words about a run the services that are on', () => {
    expect(texts({ github: true }).at(-1)).toContain('gh reads the failed runs');
    expect(texts({ speed: true }).at(-1)).toContain('GritShip also loads the live page once');
    expect(texts().at(-1)).not.toMatch(/gh reads|loads the live page/);
  });

  it('says that it never ran', () => {
    expect(texts({ board: board({ last: null }) })[0]).toBe(
      'Radar has not run for this project yet.',
    );
  });

  it('marks a run that failed, and a fault of the app', () => {
    const failed: Ran = { ok: false, at, why: 'later', detail: null };
    const said = told(now({ board: board({ last: failed }), fault: 'It broke.' }));

    expect(said.map(({ problem }) => problem)).toEqual([true, true, false]);
    expect(said[0]?.text).toContain('added no task. No AI could do the run now.');
    expect(said[1]?.text).toBe('It broke.');
  });

  it('says only that it is at work while it is', () => {
    expect(texts({ atWork: true })).toEqual([
      'Radar is at work. This can take a few minutes. You can leave this screen, and the run goes on.',
    ]);
  });
});

describe('halt', () => {
  it('names what is in the way of a run of Radar, and first what does not pass by itself', () => {
    expect(halt(now())).toBeNull();
    expect(halt(now({ beacon: true }))).toContain('Radar waits while Beacon is at work');
    expect(halt(now({ signal: true }))).toContain('Radar waits while Signal is at work');
    expect(halt(now({ own: 'Rivals' }))).toContain('Radar waits while "Rivals" is at work');
    expect(halt(now({ reading: true }))).toBe('Radar waits while GritShip reads the project.');
    expect(halt(now({ beacon: true, board: board({ room: 0 }) }))).toContain('The board is full');
    expect(halt(now({ ai: { ...ai, models: null } }))).toContain('No AI tool is ready');
  });
});

describe('parted', () => {
  const lines = [
    { text: 'It ran.', problem: false },
    { text: 'It broke.', problem: true },
    { text: 'It waits.', problem: false },
  ];
  const parts = (more: object = {}) => {
    const { open, more: shut } = parted(lines, { ran: true, atWork: false, stop: null, ...more });
    return [open.map(({ text }) => text), shut.map(({ text }) => text)];
  };

  it('keeps in the open what failed and what is in the way, and folds the rest away', () => {
    expect(parts()).toEqual([['It broke.'], ['It ran.', 'It waits.']]);
    expect(parts({ stop: 'It waits.' })).toEqual([['It broke.', 'It waits.'], ['It ran.']]);
  });

  it('keeps all in the open during a run and before the first one', () => {
    expect(parts({ atWork: true })[1]).toEqual([]);
    expect(parts({ ran: false })[1]).toEqual([]);
  });
});

describe('listed', () => {
  it('names tasks by their numbers, and counts the rest of many', () => {
    expect(listed([])).toBe('No task');
    expect(listed([17])).toBe('Task 17');
    expect(listed([16, 15])).toBe('Tasks 15 and 16');
    expect(listed([1, 2, 3])).toBe('Tasks 1, 2 and 3');
    expect(listed([1, 2, 3, 4, 5])).toBe('Tasks 1, 2 and 3 more');
  });
});

describe('when Helm starts a run', () => {
  const helm = (more: object = {}) =>
    ({
      on: true,
      radar: { on: true, next: { ok: true, at: null } },
      pace: { stale: 24, tries: 3 },
      ...more,
    }) as unknown as Helm;

  it('is once a day for Radar, and never while Helm or its switch is off', () => {
    expect(starts(helm({ discovery: { hours: 1, area: 'Growth' } }))).toBe('Growth · Every hour');
    expect(starts(helm({ discovery: { hours: 3, area: 'Engineering' } }))).toBe(
      'Engineering · Every 3 hours',
    );
    expect(starts(helm())).toBe('Helm starts it at least once a day');
    expect(starts(helm({ pace: { stale: 48 } }))).toBe('Helm starts it at least every 48 hours');
    expect(starts(helm({ on: false }))).toBe('Helm is off, so only you start it');
    for (const on of [true, false]) {
      expect(starts(helm({ on, radar: { on: false } }))).toBe('Only you start it');
    }
  });

  it('is said for Beacon in days', () => {
    const today = new Date(2026, 11, 25, 12);
    const on = (day: number | null, hour = 18) =>
      nextOf(
        helm({
          beacon: {
            on: true,
            next: { ok: true, at: day && new Date(2026, 11, day, hour).toISOString() },
          },
        }),
        today,
      );

    expect(on(30)).toBe('The next one is in 5 days');
    expect(on(26, 1)).toBe('The next one is tomorrow');
    expect(on(25)).toBe('The next one is today');
    expect(on(25, 11)).toBe('Helm starts it at its next look');
    expect(on(null)).toBe('Helm starts it at its next look');
  });

  it('is not said for Beacon while nothing starts it', () => {
    const next = { ok: true, at: null };
    const full = { ok: false, why: 'full' };

    expect(nextOf(helm({ beacon: { on: false, next } }))).toBe('Only you start it');
    expect(nextOf(helm({ on: false, beacon: { on: true, next } }))).toBe(
      'Helm is off, so only you start it',
    );
    expect(nextOf(helm({ beacon: { on: true, next: full } }))).toBe('No run is due now');
  });

  it('is not said while Helm leaves a weekly limit to the user', () => {
    const saves = { plans: [{ tool: 'claude', used: 90 }], until: null };
    const next = { ok: true, at: null, saves };

    expect(starts(helm({ radar: { on: true, next } }))).toBe('Helm waits for the weekly limit');
    expect(nextOf(helm({ beacon: { on: true, next } }))).toBe('Helm waits for the weekly limit');
  });

  it('is not said of an agent that failed again and again', () => {
    const next = { ok: false, why: 'stopped', detail: 'EACCES' };

    expect(starts(helm({ radar: { on: true, next } }))).toBe('Helm stopped after 3 failures');
    expect(nextOf(helm({ beacon: { on: true, next } }))).toBe('Helm stopped after 3 failures');
  });
});

describe('the changes of Forge', () => {
  const step = (name: string, ok: boolean) => ({ name, ok, secs: 1, out: null });
  const checks = (...steps: ReturnType<typeof step>[]): Checks => ({
    ran: true,
    at,
    steps,
    left: [],
  });

  it('say how the checks ended, and mark only what needs a look', () => {
    expect(passed(checks(step('lint', true), step('test', true)))).toEqual(['2 passed', false]);
    expect(passed(checks(step('lint', true), step('test', false)))).toEqual(['Test failed', true]);
    // A check that fails on the repo without the change too is no fault of the change.
    const alone = { ...step('test', false), alone: true as const };
    expect(passed(checks(step('lint', true), alone))).toEqual(['1 of 2 passed', false]);
    expect(passed(checks(alone, step('build', false)))).toEqual(['Build failed', true]);
    expect(passed({ ran: false, at, why: 'none', detail: null })).toEqual(['None', false]);
    expect(passed({ ran: false, at, why: 'install', detail: null })).toEqual(['Not run', true]);
    expect(passed(undefined)).toEqual(['Not run', false]);
  });

  it('name the one that stopped, or all of them', () => {
    const task = (id: number, forged: object) => ({ id, forged }) as unknown as Task;
    const failed = task(7, { ok: true, checks: checks(step('test', false)) });
    const gave = task(9, { ok: false, why: 'blocked' });

    expect(stopped([])).toBe('No work of Forge stopped');
    expect(stopped([failed])).toBe('A check failed on task 7');
    expect(stopped([gave])).toBe('Forge left no change for task 9');
    expect(stopped([gave, failed])).toBe('Tasks 7 and 9, one without a change');
    expect(stopped([gave, task(11, gave.forged!)])).toBe('Tasks 9 and 11, each without a change');
    expect(stopped([gave, task(11, gave.forged!), failed])).toBe(
      'Tasks 7, 9 and 11, 2 without a change',
    );
    expect(stopped([failed, task(8, failed.forged!)])).toBe('Tasks 7 and 8');
    const broke = task(4, { ok: true, released: { ok: true, test: 'broke' } });
    expect(stopped([broke])).toBe('The release failed on task 4');
  });
});

it('keeps empty, incomplete and failed workflow results visible in the changes list', () => {
  const ran = {
    ran: true as const,
    at,
    left: [],
    steps: [{ name: 'test', ok: true, secs: 1, out: null, empty: true as const }],
  };
  expect(passed(ran)).toEqual(['No tests ran', true]);
  expect(passed({ ...ran, steps: [], left: ['build'] })).toEqual(['Incomplete', true]);
  expect(passed({ ...ran, steps: [], workflow: { fingerprint: 'w', status: 'failed' } })).toEqual([
    'Workflow failed',
    true,
  ]);
});
