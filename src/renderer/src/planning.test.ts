import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Board, Ran, Task, Unrun } from '../../shared/board';
import type { Project } from '../../shared/project';
import { doer, fresh, held, ordered, outcome, paragraphs, pledge, rank } from './planning';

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
});

describe('held', () => {
  it('holds nothing back when an AI is ready and the board has room', () => {
    expect(held(code, ai(false, true), board([], 5))).toBeNull();
    expect(held(site, ai(true, false), board([task(1)], 5))).toBeNull();
  });

  it('says that no AI tool is ready', () => {
    expect(held(code, ai(false, false), board([], 5))).toBe(
      'No AI tool is ready. Go back to the AI tools and connect one.',
    );
  });

  it('says that the Board agent of a website needs Claude Code', () => {
    expect(held(site, ai(false, true), board([], 5))).toMatch(
      /^Only Claude Code can read a website/,
    );
  });

  it('says that the board is full, and why it stays so', () => {
    const tasks = Array.from({ length: 40 }, (_, n) => task(n + 1));

    expect(held(code, ai(true, true), board(tasks, 0))).toBe(
      'The board is full: it holds 40 tasks, and a task cannot be closed yet. The Board agent adds no more.',
    );
  });
});

describe('pledge', () => {
  it('says what a run does with a repo, and how much it may add', () => {
    expect(pledge(code, 5)).toBe(
      'The Board agent fetches the newest state of the repo, has an AI read it, and adds at most 5 tasks to the list. It changes no file and runs no command of the repo. A run works on your AI plan and can take a few minutes.',
    );
    expect(pledge(code, 1)).toContain('adds at most one task to the list');
  });

  it('says that a website is read by Claude Code, and no other site with it', () => {
    expect(pledge(site, 3)).toBe(
      'The Board agent has Claude Code read pages of this website, and of no other site, and adds at most 3 tasks to the list. A run works on your Claude plan and can take a few minutes.',
    );
  });
});

describe('outcome', () => {
  const at = '2026-12-24T21:05:00.000Z';

  it('says which tool did the run, when, and what it added', () => {
    const ran = (more: Partial<Extract<Ran, { ok: true }>>): Ran => ({
      ok: true,
      at,
      by: 'claude',
      added: 3,
      summary: 'One broken link and two unclear pages.',
      ...more,
    });

    expect(outcome(ran({}), 'UTC')).toBe(
      'Claude Code did the last run, on 24 December 2026 at 21:05, and added 3 tasks. It said: "One broken link and two unclear pages."',
    );
    expect(outcome(ran({ by: 'agy', added: 1, summary: '' }), 'UTC')).toBe(
      'Gemini, through agy, did the last run, on 24 December 2026 at 21:05, and added one task.',
    );
    expect(outcome(ran({ added: 0, summary: '' }), 'UTC')).toBe(
      'Claude Code did the last run, on 24 December 2026 at 21:05, and added no task.',
    );
  });

  it('shows the moment in the time zone of the Mac', () => {
    const ran: Ran = { ok: true, at, by: 'claude', added: 0, summary: '' };

    expect(outcome(ran, 'Asia/Dhaka')).toContain('on 25 December 2026 at 03:05,');
    expect(outcome(ran, 'America/Los_Angeles')).toContain('on 24 December 2026 at 13:05,');
  });

  it('says for every way to fail why the run added nothing', () => {
    const said = (why: Unrun, detail: string | null = null) =>
      outcome({ ok: false, at, why, detail }, 'UTC');
    const start = 'The run of 24 December 2026 at 21:05 added no task. ';

    expect(said('unknown')).toBe(
      start + 'This project is not in the folder of GritShip any more. Go back to the projects.',
    );
    expect(said('ai')).toBe(
      start + 'No AI tool is ready. Go back to the AI tools and connect one.',
    );
    expect(said('web')).toBe(
      start + 'Only Claude Code can read a website, and Claude Code is not ready.',
    );
    expect(said('unread')).toBe(
      start +
        'GritShip has not read this project yet. Have it read first: the Board agent works from what GritShip understood.',
    );
    expect(said('full', '40')).toBe(
      start + 'The board is full with 40 tasks, and a task cannot be closed yet.',
    );
    expect(said('full')).toBe(start + 'The board is full, and a task cannot be closed yet.');
    expect(said('fetch', 'fatal: no route')).toBe(
      start +
        'The newest state of the repo could not be fetched: "fatal: no route". Check your internet connection and this Mac\'s sign-in to GitHub, then try again.',
    );
    expect(said('fetch')).toBe(
      start +
        "The newest state of the repo could not be fetched. Check your internet connection and this Mac's sign-in to GitHub, then try again.",
    );
    expect(said('later', 'out of quota')).toBe(
      start + 'No AI could do the run now: "out of quota". Try again later.',
    );
    expect(said('later')).toBe(start + 'No AI could do the run now. Try again later.');
    expect(said('failed', 'boom')).toBe(start + 'That did not work: "boom". Try again.');
  });
});

describe('rank', () => {
  it('says a priority in words', () => {
    expect(rank('p1')).toBe('Broken or unsafe');
    expect(rank('p2')).toBe('Improvement');
    expect(rank('p3')).toBe('Nice to have');
  });
});

describe('doer', () => {
  it('says who a task waits for', () => {
    expect(doer({ auto: true })).toBe('A coder agent could do this alone.');
    expect(doer({ auto: false })).toBe('This one needs you.');
  });
});

describe('fresh', () => {
  it('knows the tasks of the last run, and no others', () => {
    const at = '2026-12-24T21:05:00.000Z';
    const good: Ran = { ok: true, at, by: 'claude', added: 1, summary: '' };

    expect(fresh({ added: at }, good)).toBe(true);
    expect(fresh({ added: '2026-12-20T08:00:00.000Z' }, good)).toBe(false);
    expect(fresh({ added: at }, { ok: false, at, why: 'later', detail: null })).toBe(false);
    expect(fresh({ added: at }, null)).toBe(false);
  });
});

describe('ordered', () => {
  it('puts the most important first, and the newest first among equals', () => {
    const tasks = [
      task(1, { priority: 'p2' }),
      task(2, { priority: 'p3' }),
      task(3, { priority: 'p1' }),
      task(4, { priority: 'p2' }),
      task(5, { priority: 'p1' }),
    ];

    expect(ordered(tasks).map(({ id }) => id)).toEqual([5, 3, 4, 1, 2]);
    // The list of the board stays as it is.
    expect(tasks.map(({ id }) => id)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('paragraphs', () => {
  it('shows a text of a task as the paragraphs that it has', () => {
    expect(paragraphs('First.\n\nSecond.\n  Third.  ')).toEqual(['First.', 'Second.', 'Third.']);
    expect(paragraphs('')).toEqual([]);
  });
});
