import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Board, Ran, Task, Unrun } from '../../shared/board';
import type { Project } from '../../shared/project';
import { halt, mark, offer, outcome, pledge, reason, told, turns, type Now } from './beaconing';

const ai = (claudeReady: boolean, agyReady: boolean): AiState => ({
  claude: {
    version: '2.1.358',
    current: true,
    signedIn: claudeReady,
    plan: null,
    said: null,
    ready: claudeReady,
  },
  agy: {
    version: '1.6.4',
    signedIn: agyReady,
    said: null,
    limits: agyReady,
    limitsWhy: null,
    ready: agyReady,
  },
  models:
    claudeReady || agyReady
      ? { board: ['a-model'], coder: ['a-model'], reviewer: ['a-model'] }
      : null,
});

const code: Project = {
  name: 'thing',
  folder: '~/.gritship/projects/thing',
  repo: 'https://github.com/owner/thing',
  site: null,
};
const site: Project = {
  name: 'example.com',
  folder: '~/.gritship/projects/example.com',
  repo: null,
  site: 'https://www.example.com/shop',
};

const task = (id: number, more: Partial<Task> = {}): Task => ({
  id,
  key: `task-${id}`,
  title: `Task ${id}`,
  priority: 'p2',
  auto: false,
  why: 'Why.',
  evidence: 'Seen.',
  todo: 'Do.',
  done: 'Done.',
  added: '2026-12-20T08:00:00.000Z',
  by: 'claude',
  ...more,
});

const board = (tasks: Task[], room: number): Board => ({
  tasks,
  last: null,
  running: false,
  room,
  limits: { open: 40, run: 5 },
});

const at = '2026-12-25T10:02:00.000Z';
const good: Ran = {
  ok: true,
  at,
  by: 'claude',
  added: 2,
  summary: 'Two pages have no description.',
};
const bad: Ran = { ok: false, at, why: 'later', detail: 'out of quota' };

/** The screen at rest: an AI is ready, the board has room, and nothing else goes on. */
const now = (more: Partial<Now> = {}): Now => ({
  project: code,
  ai: ai(true, true),
  board: board([], 5),
  last: null,
  atWork: false,
  radar: false,
  signal: false,
  own: null,
  reading: false,
  fault: null,
  ...more,
});

const AT_WORK =
  'Beacon is at work. This can take a few minutes. You can leave this screen, and the run goes on.';
const NEVER = 'Beacon has not run for this project yet.';
const FOR_RADAR = 'Beacon waits while Radar is at work: one run at a time spares your AI plan.';
const FOR_SIGNAL = 'Beacon waits while Signal is at work: one run at a time spares your AI plan.';

describe('offer', () => {
  it('says what the button of Beacon does, and that Beacon is at work', () => {
    expect(offer(false)).toBe('Run Beacon now');
    expect(offer(true)).toBe('Beacon is at work…');
  });
});

describe('mark', () => {
  it('names Beacon on a task that Beacon filed, and on no other', () => {
    expect(mark(task(1, { agent: 'growth' }))).toBe('Beacon');
    expect(mark(task(2))).toBeNull();
    expect(mark(task(3, { by: 'you' }))).toBeNull();
  });

  it('names an agent of the user as the task does, by the name that it had then', () => {
    expect(mark(task(1, { agent: { id: 2, name: 'Price watch' } }))).toBe('Price watch');
  });
});

describe('turns', () => {
  it('says in one sentence why one agent waits for the other', () => {
    expect(turns('Beacon', 'Radar')).toBe(FOR_RADAR);
    expect(turns('Radar', 'Beacon')).toBe(
      'Radar waits while Beacon is at work: one run at a time spares your AI plan.',
    );
    expect(turns('Radar', 'Signal')).toBe(
      'Radar waits while Signal is at work: one run at a time spares your AI plan.',
    );
    expect(turns('Beacon', 'Signal')).toBe(FOR_SIGNAL);
    expect(turns('Signal', 'Radar')).toBe(
      'Signal waits while Radar is at work: one run at a time spares your AI plan.',
    );
  });
});

describe('halt', () => {
  it('holds nothing back when an AI is ready, the board has room and nothing else goes on', () => {
    expect(halt(now())).toBeNull();
    expect(
      halt(now({ project: site, ai: ai(true, false), board: board([task(1)], 5) })),
    ).toBeNull();
  });

  it('says that no AI tool is ready', () => {
    expect(halt(now({ ai: ai(false, false) }))).toBe(
      'No AI tool is ready. Open the AI tools in Settings and connect one.',
    );
  });

  it('says that Beacon needs Claude Code for a website', () => {
    expect(halt(now({ project: site, ai: ai(false, true) }))).toMatch(
      /^Only Claude Code can read a website/,
    );
  });

  it('says that the board is full, and what makes room', () => {
    const tasks = Array.from({ length: 43 }, (_, n) =>
      // Three are closed, and those do not count.
      task(n + 1, n < 3 ? { closed: { at: '2026-12-22T09:00:00.000Z', as: 'done' } } : {}),
    );

    expect(halt(now({ board: board(tasks, 0) }))).toBe(
      'The board is full: it holds 40 open tasks. Close some, and Beacon can add more.',
    );
  });

  it('has Beacon wait while Radar or Signal is at work', () => {
    expect(halt(now({ radar: true }))).toBe(FOR_RADAR);
    expect(halt(now({ signal: true }))).toBe(FOR_SIGNAL);
    expect(halt(now({ radar: true, signal: true }))).toBe(FOR_RADAR);
  });

  it('has Beacon wait while an agent of the user is at work', () => {
    expect(halt(now({ own: 'Price watch' }))).toBe(
      'Beacon waits while "Price watch" is at work: one run at a time spares your AI plan.',
    );
  });

  it('has Beacon wait while GritShip reads the project', () => {
    expect(halt(now({ reading: true }))).toBe('Beacon waits while GritShip reads the project.');
  });

  it('names first what does not pass by itself', () => {
    const busy = { radar: true, signal: true, reading: true };

    expect(halt(now({ ...busy, ai: ai(false, false) }))).toMatch(/^No AI tool is ready/);
    expect(halt(now({ ...busy, board: board([], 0) }))).toMatch(/^The board is full/);
    expect(halt(now(busy))).toBe(FOR_RADAR);
    expect(halt(now({ signal: true, reading: true }))).toBe(FOR_SIGNAL);
  });
});

describe('pledge', () => {
  it('says what a run does with a repo, and how much it may add', () => {
    expect(pledge(code, 5)).toBe(
      'Beacon fetches the newest state of the repo, has an AI read its pages, and adds at most 5 tasks to the list: search improvements to pages that exist. It changes no file and runs no command of the repo, and it looks nothing up on the web. A run works on your AI plan and can take a few minutes.',
    );
    expect(pledge(code, 1)).toContain(
      'adds at most one task to the list: a search improvement to a page that exists. It changes',
    );
  });

  it('says that a website is read by Claude Code, and no other site with it', () => {
    expect(pledge(site, 3)).toBe(
      'Beacon has Claude Code read pages of this website, and of no other site, and adds at most 3 tasks to the list: search improvements to pages that exist. A run works on your Claude plan and can take a few minutes.',
    );
    expect(pledge(site, 1)).toContain(
      'adds at most one task to the list: a search improvement to a page that exists. A run',
    );
  });
});

describe('reason', () => {
  it('says for every way to fail why a run of Beacon added nothing', () => {
    const all: Record<Unrun, [string | null, string]> = {
      unknown: [
        null,
        'This project is not in the folder of GritShip any more. Go back to the projects.',
      ],
      ai: [null, 'No AI tool is ready. Open the AI tools in Settings and connect one.'],
      web: [null, 'Only Claude Code can read a website, and Claude Code is not ready.'],
      unread: [
        null,
        'GritShip has not read this project yet. Have it read first: Beacon works from what GritShip understood.',
      ],
      full: ['40', 'The board is full with 40 open tasks. Close some, and Beacon can add more.'],
      fetch: [
        'fatal: no route',
        'The newest state of the repo could not be fetched: "fatal: no route". Check your internet connection and this Mac\'s sign-in to GitHub, then try again.',
      ],
      later: ['out of quota', 'No AI could do the run now: "out of quota". Try again later.'],
      failed: ['boom', 'That did not work: "boom". Try again.'],
    };

    for (const [why, [detail, words]] of Object.entries(all)) {
      expect(reason(why as Unrun, detail), why).toBe(words);
    }
    expect(reason('full', null)).toBe(
      'The board is full. Close some tasks, and Beacon can add more.',
    );
    expect(reason('later', null)).toBe('No AI could do the run now. Try again later.');
  });

  it('names Radar in no sentence', () => {
    const ways: Unrun[] = ['unknown', 'ai', 'web', 'unread', 'full', 'fetch', 'later', 'failed'];

    for (const why of ways) {
      expect(reason(why, null), why).not.toContain('Radar');
      expect(reason(why, '40'), why).not.toContain('Radar');
    }
  });
});

describe('outcome', () => {
  it('says which tool did the run of Beacon, when, and what it added', () => {
    expect(outcome(good, 'UTC')).toBe(
      'Claude Code did the last run of Beacon, on 25 December 2026 at 10:02, and added 2 tasks. It said: "Two pages have no description."',
    );
    expect(outcome({ ...good, by: 'agy', added: 1, summary: '' }, 'UTC')).toBe(
      'Gemini, through agy, did the last run of Beacon, on 25 December 2026 at 10:02, and added one task.',
    );
    expect(outcome({ ...good, added: 0, summary: '' }, 'UTC')).toBe(
      'Claude Code did the last run of Beacon, on 25 December 2026 at 10:02, and added no task.',
    );
  });

  it('shows the moment in the time zone of the Mac', () => {
    expect(outcome(good, 'Asia/Dhaka')).toContain('on 25 December 2026 at 16:02,');
    expect(outcome(good, 'America/Los_Angeles')).toContain('on 25 December 2026 at 02:02,');
  });

  it('says why a run of Beacon added nothing', () => {
    expect(outcome(bad, 'UTC')).toBe(
      'The run of Beacon of 25 December 2026 at 10:02 added no task. No AI could do the run now: "out of quota". Try again later.',
    );
    expect(outcome({ ok: false, at, why: 'full', detail: '40' }, 'UTC')).toBe(
      'The run of Beacon of 25 December 2026 at 10:02 added no task. The board is full with 40 open tasks. Close some, and Beacon can add more.',
    );
  });
});

describe('told', () => {
  const line = (text: string, problem = false) => ({ text, problem });

  it('says that Beacon never ran, and what a run would do', () => {
    expect(told(now(), 'UTC')).toEqual([line(NEVER), line(pledge(code, 5))]);
    expect(told(now({ project: site, board: board([task(1)], 3) }), 'UTC')).toEqual([
      line(NEVER),
      line(pledge(site, 3)),
    ]);
  });

  it('says how the last run ended, as a fault when it added nothing', () => {
    expect(told(now({ last: good }), 'UTC')).toEqual([
      line(outcome(good, 'UTC')),
      line(pledge(code, 5)),
    ]);
    expect(told(now({ last: bad }), 'UTC')).toEqual([
      line(outcome(bad, 'UTC'), true),
      line(pledge(code, 5)),
    ]);
  });

  it('says only that Beacon is at work while it runs', () => {
    expect(told(now({ atWork: true }), 'UTC')).toEqual([line(AT_WORK)]);
    // What the run before came to is old news while a new one goes on.
    expect(told(now({ atWork: true, last: bad }), 'UTC')).toEqual([line(AT_WORK)]);
  });

  it('says in place of what a run would do why none can begin', () => {
    expect(told(now({ last: good, radar: true }), 'UTC')).toEqual([
      line(outcome(good, 'UTC')),
      line(FOR_RADAR),
    ]);
    expect(told(now({ reading: true }), 'UTC')).toEqual([
      line(NEVER),
      line('Beacon waits while GritShip reads the project.'),
    ]);
    expect(told(now({ ai: ai(false, false) }), 'UTC')).toEqual([
      line(NEVER),
      line('No AI tool is ready. Open the AI tools in Settings and connect one.'),
    ]);
  });

  it('says what went wrong when the app could not be asked for a run', () => {
    const fault = 'That did not work: "boom". Try again.';

    expect(told(now({ last: good, fault }), 'UTC')).toEqual([
      line(outcome(good, 'UTC')),
      line(fault, true),
      line(pledge(code, 5)),
    ]);
  });
});
