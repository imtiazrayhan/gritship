import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Board, Ran, Task, Unchanged, Unlisted, Unrun } from '../../shared/board';
import type { Project } from '../../shared/project';
import {
  advised,
  aside,
  bare,
  doer,
  ending,
  filer,
  fresh,
  headed,
  held,
  load,
  ordered,
  outcome,
  paragraphs,
  pledge,
  rank,
  refusal,
  refused,
  signed,
  split,
  tally,
  verdict,
} from './planning';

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

describe('held', () => {
  it('holds nothing back when an AI is ready and the board has room', () => {
    expect(held(code, ai(false, true), board([], 5))).toBeNull();
    expect(held(site, ai(true, false), board([task(1)], 5))).toBeNull();
  });

  it('says that no AI tool is ready', () => {
    expect(held(code, ai(false, false), board([], 5))).toBe(
      'No AI tool is ready. Open the AI tools in Settings and connect one.',
    );
  });

  it('says that Radar needs Claude Code for a website', () => {
    expect(held(site, ai(false, true), board([], 5))).toMatch(
      /^Only Claude Code can read a website/,
    );
  });

  it('says that the board is full, and what makes room', () => {
    const tasks = Array.from({ length: 43 }, (_, n) =>
      // Three are closed, and those do not count.
      task(n + 1, n < 3 ? { closed: { at: '2026-12-22T09:00:00.000Z', as: 'done' } } : {}),
    );

    expect(held(code, ai(true, true), board(tasks, 0))).toBe(
      'The board is full: it holds 40 open tasks. Close some, and Radar can add more.',
    );
  });
});

describe('pledge', () => {
  it('says what a run does with a repo, and how much it may add', () => {
    expect(pledge(code, 5)).toBe(
      'Radar fetches the newest state of the repo, has an AI read it, and adds at most 5 tasks to the list. It changes no file and runs no command of the repo. Before the AI starts, GritShip asks the package registry which packages of the lockfile have a known security fault, and Radar gets the list. A run works on your AI plan and can take a few minutes.',
    );
    expect(pledge(code, 1)).toContain('adds at most one task to the list');
  });

  it('says what gh reads for the run where GitHub is switched on', () => {
    expect(pledge(code, 5, true)).toContain(
      'and Radar gets the list. gh reads the failed runs and the open Dependabot alerts of the repo on GitHub for it too. A run works on your AI plan',
    );
  });

  it('says that the live page is measured, for a repo and for a website, where that is on', () => {
    const page =
      ' GritShip also loads the live page once, measures it, and Radar gets the numbers. A run works on your';

    expect(pledge(code, 5, true, true)).toContain(
      `alerts of the repo on GitHub for it too.${page} AI plan`,
    );
    expect(pledge(site, 5, false, true)).toContain(
      `adds at most 5 tasks to the list.${page} Claude plan`,
    );
    expect(pledge(site, 5, false, false)).not.toContain('live page');
  });

  it('says that a website is read by Claude Code, and no other site with it', () => {
    expect(pledge(site, 3)).toBe(
      'Radar has Claude Code read pages of this website, and of no other site, and adds at most 3 tasks to the list. A run works on your Claude plan and can take a few minutes.',
    );
  });
});

describe('advised', () => {
  it('says how many advisories Radar got', () => {
    const got = (got: number, more = 0) => advised({ ok: true, got, more });

    expect(got(0)).toBe(
      'The package registry knows no security fault in the packages of the lockfile.',
    );
    expect(got(1)).toBe('Radar got one security advisory about the packages of the lockfile.');
    expect(got(11)).toBe('Radar got 11 security advisories about the packages of the lockfile.');
    expect(got(20, 7)).toBe(
      'Radar got 20 security advisories about the packages of the lockfile. The tool named 7 more, which Radar did not get.',
    );
  });

  it('says for every reason why there was no list', () => {
    const said = (why: Unlisted, tool: string | null = 'pnpm') => advised({ ok: false, why, tool });
    const start = 'Radar got no list of security advisories. ';

    expect(said('lockfile', null)).toBe(
      start + 'The repo has no lockfile of npm, pnpm, yarn or bun.',
    );
    expect(said('tools', null)).toBe(start + 'GritShip found no node and npm on this Mac.');
    expect(said('tools')).toBe(
      start +
        'The project installs its packages with pnpm, and GritShip found no pnpm on this Mac.',
    );
    expect(said('broken')).toBe(
      start +
        'pnpm stopped before it asked the package registry. The lockfile or a setting of the repo can be the reason.',
    );
    expect(said('offline')).toBe(start + 'pnpm could not reach the package registry.');
    expect(said('late')).toBe(start + 'pnpm did not finish within a minute.');
    expect(said('refused')).toBe(start + 'pnpm asked the package registry and got no list back.');
    expect(said('unreadable')).toBe(start + 'GritShip could not read a list in what pnpm printed.');
    expect(said('failed')).toBe(start + 'GritShip could not run the look-up.');
    // Only a file that was changed by hand has a reason of the mail here.
    expect(said('locked')).toBe(start + 'GritShip could not run the look-up.');
    // A board that was changed by hand can lack the name of the tool.
    expect(said('late', null)).toBe(
      start + 'The tool of the project did not finish within a minute.',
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
      start + 'No AI tool is ready. Open the AI tools in Settings and connect one.',
    );
    expect(said('web')).toBe(
      start + 'Only Claude Code can read a website, and Claude Code is not ready.',
    );
    expect(said('unread')).toBe(
      start +
        'GritShip has not read this project yet. Have it read first: Radar works from what GritShip understood.',
    );
    expect(said('full', '40')).toBe(
      start + 'The board is full with 40 open tasks. Close some, and Radar can add more.',
    );
    expect(said('full')).toBe(
      start + 'The board is full. Close some tasks, and Radar can add more.',
    );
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
    expect(doer({ auto: true, by: 'agy' })).toBe('Forge could do this alone.');
    expect(doer({ auto: false, by: 'claude' })).toBe('This one needs you.');
    // Nobody has judged a task of the owner until Helm looked.
    expect(doer({ auto: false, by: 'you' })).toBe('You added this task.');
    expect(doer({ auto: true, by: 'you' })).toBe('You added this task. Forge could do it alone.');
  });

  it('says of a task that strangers can have had a part in that Helm never gives it to Forge', () => {
    expect(doer({ auto: false, by: 'agy', outside: { able: true } })).toBe(
      'Forge could do this alone, but it waits for you. The agent that filed it had read texts that anybody can write, such as issues or mail. So Helm never gives this task to Forge. Read it first. Then have Forge do it with the button.',
    );
    expect(doer({ auto: false, by: 'agy', outside: { able: false } })).toBe(
      'This one needs you. The agent that filed it had read texts that anybody can write, such as issues or mail.',
    );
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

  it('measures a task of Beacon by the last run of Beacon, and any other by that of Radar', () => {
    const radar: Ran = {
      ok: true,
      at: '2026-12-24T21:05:00.000Z',
      by: 'claude',
      added: 1,
      summary: '',
    };
    const beacon: Ran = { ...radar, at: '2026-12-25T10:02:00.000Z' };

    expect(fresh({ added: beacon.at, agent: 'growth' }, radar, beacon)).toBe(true);
    expect(fresh({ added: radar.at }, radar, beacon)).toBe(true);
    // A run of the other agent makes no task new.
    expect(fresh({ added: radar.at, agent: 'growth' }, radar, beacon)).toBe(false);
    expect(fresh({ added: beacon.at }, radar, beacon)).toBe(false);
    expect(
      fresh({ added: beacon.at, agent: 'growth' }, radar, {
        ok: false,
        at: beacon.at,
        why: 'later',
        detail: null,
      }),
    ).toBe(false);
    expect(fresh({ added: radar.at, agent: 'growth' }, radar, null)).toBe(false);
    expect(fresh({ added: radar.at, agent: 'growth' }, radar)).toBe(false);
  });

  it('measures a task of an agent of the user by the last run of that agent', () => {
    const radar: Ran = {
      ok: true,
      at: '2026-12-24T21:05:00.000Z',
      by: 'claude',
      added: 1,
      summary: '',
    };
    const own: Ran = { ...radar, at: '2026-12-25T10:02:00.000Z' };
    const agents = [
      { id: 1, last: null },
      { id: 2, last: own },
    ];
    const agent = { id: 2, name: 'Price watch' };

    expect(fresh({ added: own.at, agent }, radar, null, agents)).toBe(true);
    // The name of the agent can have changed since: its number tells.
    expect(fresh({ added: own.at, agent: { id: 2, name: 'Old' } }, radar, null, agents)).toBe(true);
    // A run of another agent makes no task new, and an agent that is gone has no last run.
    expect(fresh({ added: radar.at, agent }, radar, radar, agents)).toBe(false);
    expect(fresh({ added: own.at, agent: { ...agent, id: 1 } }, own, own, agents)).toBe(false);
    expect(fresh({ added: own.at, agent }, own, own)).toBe(false);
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

describe('split', () => {
  it('shows the open tasks in their order, and the closed ones apart, the last closed first', () => {
    const shut = (day: number, as: 'done' | 'unwanted' = 'done') => ({
      closed: { at: `2026-12-${day}T09:00:00.000Z`, as },
    });
    const tasks = [
      task(1, { priority: 'p3' }),
      task(2, shut(21)),
      task(3, { priority: 'p1' }),
      task(4, { priority: 'p1', ...shut(23, 'unwanted') }),
      task(5, shut(22)),
      task(6),
    ];

    const { open, closed } = split(tasks);

    expect(open.map(({ id }) => id)).toEqual([3, 6, 1]);
    expect(closed.map(({ id }) => id)).toEqual([4, 5, 2]);
    expect(split([])).toEqual({ open: [], closed: [] });
  });
});

describe('ending', () => {
  it('says how a task was closed, and when', () => {
    const at = '2026-12-24T21:05:00.000Z';

    expect(ending({ at, as: 'done' }, 'UTC')).toBe('Closed as done on 24 December 2026 at 21:05.');
    expect(ending({ at, as: 'unwanted' }, 'UTC')).toBe(
      'Closed as not wanted on 24 December 2026 at 21:05. Radar, Beacon and your own agents do not file it again.',
    );
    expect(ending({ at, as: 'done' }, 'Asia/Dhaka')).toContain('25 December 2026 at 03:05');
  });
});

describe('verdict', () => {
  it('names the two ways to close a task', () => {
    expect(verdict('done')).toBe('Done');
    expect(verdict('unwanted')).toBe('Not wanted');
  });
});

describe('signed', () => {
  it('says who wrote a comment, and when', () => {
    const at = '2026-12-24T21:05:00.000Z';

    expect(signed({ at }, 'UTC')).toBe('You, on 24 December 2026 at 21:05');
    expect(signed({ at, by: 'helm' }, 'UTC')).toBe('Helm, on 24 December 2026 at 21:05');
    expect(signed({ at, by: 'forge' }, 'UTC')).toBe('Forge, on 24 December 2026 at 21:05');
  });
});

describe('tally', () => {
  it('counts the closed tasks in words', () => {
    expect(tally(1)).toBe('One closed task');
    expect(tally(12)).toBe('12 closed tasks');
  });
});

describe('refusal', () => {
  it('says for every reason why the board was not changed', () => {
    const all: Record<Unchanged, [string | null, string]> = {
      unknown: [
        null,
        'This project is not in the folder of GritShip any more. Go back to the projects.',
      ],
      unreadable: [
        null,
        'The file board.json in the folder of this project cannot be read, so nothing was changed. Correct the file or move it away, then try again.',
      ],
      gone: [null, 'This task is not on the board any more.'],
      empty: [null, 'Write a few words first.'],
      many: ['50', 'This task has 50 comments, and it takes no more.'],
      failed: ['boom', 'That did not work: "boom". Try again.'],
    };

    for (const [why, [detail, words]] of Object.entries(all)) {
      expect(refusal(why as Unchanged, detail), why).toBe(words);
    }
    expect(refusal('many', null)).toBe('This task takes no more comments.');
  });
});

describe('load', () => {
  it('counts the open tasks beside what the board takes', () => {
    expect(load(15, 40)).toBe('15 open tasks. The board takes 40.');
    expect(load(1, 40)).toBe('One open task. The board takes 40.');
    expect(load(0, 40)).toBe('No open task. The board takes 40.');
  });
});

describe('bare', () => {
  it('says of each view that it has no task', () => {
    expect(bare('open')).toBe('No task is open.');
    expect(bare('waiting')).toBe('No task waits for you.');
    expect(bare('closed')).toBe('No task is closed.');
  });
});

describe('filer', () => {
  const at = '2026-12-25T18:27:45.073Z';

  it('names who filed a task', () => {
    const own = { id: 1, name: 'Issue reader' };
    expect(filer(task(1, { by: 'you' }), [])).toBe('you');
    expect(filer(task(1), [])).toBe('radar');
    expect(filer(task(1, { agent: 'growth' }), [])).toBe('beacon');
    expect(filer(task(1, { agent: own }), [])).toEqual(own);
    // GritShip files the task about a check that fails without any change while Forge works.
    expect(filer(task(1, { repairs: { script: 'test', out: null } }), [])).toBe('forge');
  });

  it('knows a part of a task that Helm split by the answer that Helm wrote then', () => {
    const answered = task(20, { by: 'you', notes: [{ at, text: 'I split it.', by: 'helm' }] });
    const part = task(21, { added: at });

    expect(filer(part, [answered, part])).toBe('helm');
    // Words of the user or of Forge at that moment say nothing of Helm.
    const other = task(20, { notes: [{ at, text: 'Split it.' }] });
    expect(filer(part, [other, part])).toBe('radar');
  });
});

describe('headed', () => {
  it('says under the title which task it is, how it ranks and who it is from', () => {
    expect(headed(task(9, { priority: 'p1' }), 'Radar')).toBe(
      'Task 9. Broken or unsafe. From Radar.',
    );
    expect(headed(task(12, { priority: 'p2' }), 'you')).toBe('Task 12. Improvement. From you.');
  });
});

describe('aside', () => {
  it('says how a task was closed, and of an open one that it waits for Helm or is new', () => {
    const closed = { at: '2026-12-25T09:00:00.000Z', as: 'unwanted' } as const;
    expect(aside(task(1, { closed }), false, true)).toBe('Not wanted');
    expect(aside(task(1), true, true)).toBe('Waits for Helm');
    expect(aside(task(1), false, true)).toBe('New');
    expect(aside(task(1), false, false)).toBeNull();
  });
});

describe('refused', () => {
  it('names the task only where another one is on the screen', () => {
    const said = { at: 7, text: 'This task is closed.' };
    expect(refused(said, 7)).toBe('This task is closed.');
    expect(refused(said, 9)).toBe('Task 7. This task is closed.');
    expect(refused(said, null)).toBe('Task 7. This task is closed.');
    expect(refused({ at: null, text: 'Write a few words first.' }, null)).toBe(
      'Write a few words first.',
    );
  });
});
