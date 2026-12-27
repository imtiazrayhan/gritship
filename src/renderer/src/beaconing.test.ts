import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Board, Listed, Ran, Task, Unrun } from '../../shared/board';
import type { Project } from '../../shared/project';
import {
  halt,
  mark,
  offer,
  outcome,
  pledge,
  reason,
  seeks,
  sought,
  told,
  turns,
  type Now,
} from './beaconing';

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
  topics: null,
  limits: { run: 3, waiting: 3 },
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
/** What the second part of a run does, where nothing is in its way. */
const SEEKS =
  'After that check Beacon looks for pages that the product lacks. GritShip asks the autocomplete of Google, or of DuckDuckGo, what people type after a few words about the product. Then Claude Code searches the web, on your Claude plan, and adds at most 3 pages to the list. Each one is a task that waits for you: Beacon writes a page only when you press its button. That job sees the web and what GritShip understood of the product, and no file of it. Nothing here says how many people search for a phrase, so no task names such a number.';
/** A page that Beacon proposed: its task waits for the user. */
const proposal = (id: number, more: Partial<Task> = {}) =>
  task(id, { agent: 'growth', outside: { able: true }, ...more });
/** How a look for new pages ended. */
const looked: Ran = {
  ok: true,
  at: '2026-12-25T10:09:00.000Z',
  by: 'claude',
  added: 2,
  summary: 'People ask how to split rent.',
  phrases: { ok: true, got: 37, more: 0 },
};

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
      'Beacon fetches the newest state of the repo, has an AI read its pages, and adds at most 5 tasks to the list: search improvements to pages that exist. This check changes no file and runs no command of the repo, and it searches nothing on the web. If you set a live website URL, GritShip first looks for faults in its robots file, its sitemap and a few of its pages, without an AI. A run works on your AI plan and can take a few minutes.',
    );
    expect(pledge(code, 1)).toContain(
      'adds at most one task to the list: a search improvement to a page that exists. This check changes',
    );
  });

  it('says that a website is read by Claude Code, and no other site with it', () => {
    expect(pledge(site, 3)).toBe(
      'Beacon has Claude Code read pages of this website, and of no other site, and adds at most 3 tasks to the list: search improvements to pages that exist. GritShip first looks for faults in the robots file, the sitemap and a few of the pages, without an AI. A run works on your Claude plan and can take a few minutes.',
    );
    expect(pledge(site, 1)).toContain(
      'adds at most one task to the list: a search improvement to a page that exists. GritShip first',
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
    const after = (site: Listed) => outcome({ ...good, summary: '', site }, 'UTC').split('. ')[1];
    expect(after({ ok: true, got: 0, more: 0 })).toBe(
      'GritShip found no fault on the live site before that.',
    );
    expect(after({ ok: true, got: 1, more: 0 })).toBe(
      'GritShip found one fault on the live site before that, and gave it to Beacon.',
    );
    expect(after({ ok: true, got: 12, more: 2 })).toBe(
      'GritShip found 14 faults on the live site before that, and gave 12 of them to Beacon.',
    );
    expect(after({ ok: false, why: 'offline', tool: null })).toBe(
      'GritShip could not look at the live site, so Beacon worked without that.',
    );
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
    expect(told(now(), 'UTC')).toEqual([line(NEVER), line(pledge(code, 5)), line(SEEKS)]);
    expect(told(now({ project: site, board: board([task(1)], 3) }), 'UTC')).toEqual([
      line(NEVER),
      line(pledge(site, 3)),
      line(SEEKS),
    ]);
  });

  it('says how the last run ended, as a fault when it added nothing', () => {
    expect(told(now({ last: good }), 'UTC')).toEqual([
      line(outcome(good, 'UTC')),
      line(pledge(code, 5)),
      line(SEEKS),
    ]);
    expect(told(now({ last: bad }), 'UTC')).toEqual([
      line(outcome(bad, 'UTC'), true),
      line(pledge(code, 5)),
      line(SEEKS),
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
      line(SEEKS),
    ]);
  });
});

describe('seeks', () => {
  const closed = { at: '2026-12-22T09:00:00.000Z', as: 'done' } as const;

  it('says what the look for new pages does, what goes to a search engine, and that each page waits', () => {
    expect(seeks(now())).toBe(SEEKS);
    expect(seeks(now({ limits: { run: 1, waiting: 3 } }))).toContain(
      'adds at most one page to the list',
    );
  });

  it('says that only Claude Code can search the web, and that a run is the check alone then', () => {
    expect(seeks(now({ ai: ai(false, true) }))).toBe(
      'After that check Beacon looks for pages that the product lacks, but not now. Only Claude Code can search the web, and Claude Code is not ready. A run is the check alone.',
    );
  });

  it('says that it waits while as many of its pages are open as it takes', () => {
    const waits = board([proposal(1), proposal(2), proposal(3)], 5);

    expect(seeks(now({ board: waits }))).toBe(
      'After that check Beacon looks for pages that the product lacks, but not now. 3 pages that it proposed are open on the list. It looks again when fewer than 3 are open.',
    );
    expect(
      seeks(now({ board: board([proposal(1)], 5), limits: { run: 3, waiting: 1 } })),
    ).toContain(
      'one page that it proposed is open on the list. It looks again when fewer than 1 are open.',
    );
  });

  it('counts only the pages of Beacon that are open', () => {
    const others = board(
      [
        proposal(1),
        proposal(2),
        // Closed, a search improvement of Beacon, and a task of another agent that waits too.
        proposal(3, { closed }),
        task(4, { agent: 'growth' }),
        task(5, { agent: { id: 2, name: 'Triage' }, outside: { able: true } }),
        task(6, { outside: { able: true } }),
      ],
      5,
    );

    expect(seeks(now({ board: others }))).toBe(SEEKS);
  });
});

describe('sought', () => {
  it('says when Claude Code looked for new pages, what it proposed, and what GritShip gave it', () => {
    expect(sought(looked, 'UTC')).toBe(
      'Claude Code last looked for new pages on 25 December 2026 at 10:09, and proposed 2 pages. It said: "People ask how to split rent." GritShip gave it 37 phrases that people type, from the autocomplete of a search engine.',
    );
    expect(
      sought({ ...looked, added: 1, summary: '', phrases: { ok: true, got: 1, more: 12 } }, 'UTC'),
    ).toBe(
      'Claude Code last looked for new pages on 25 December 2026 at 10:09, and proposed one page. GritShip gave it one phrase that people type, from the autocomplete of a search engine, and left out 12 more.',
    );
    expect(sought({ ...looked, added: 0, summary: '', phrases: undefined }, 'UTC')).toBe(
      'Claude Code last looked for new pages on 25 December 2026 at 10:09, and proposed no page.',
    );
  });

  it('says that it searched without phrases, and why GritShip had none', () => {
    const without = (phrases: Listed) =>
      sought({ ...looked, summary: '', phrases }, 'UTC').replace(/^.*proposed 2 pages\. /, '');
    const none =
      'GritShip gave it no phrases from the autocomplete of a search engine, so it searched without them.';

    expect(without({ ok: true, got: 0, more: 0 })).toBe(
      'The autocomplete of the search engine completed nothing for this product, so it searched without phrases.',
    );
    expect(without({ ok: false, why: 'offline', tool: null })).toBe(
      `${none} No search engine could be reached.`,
    );
    expect(without({ ok: false, why: 'late', tool: null })).toBe(
      `${none} No search engine answered in time.`,
    );
    expect(without({ ok: false, why: 'unreadable', tool: null })).toBe(
      `${none} What the search engines answered was no list of phrases.`,
    );
    expect(without({ ok: false, why: 'failed', tool: null })).toBe(
      `${none} GritShip could not look them up, and cannot tell why.`,
    );
  });

  it('says why a look proposed no page', () => {
    expect(sought({ ok: false, at, why: 'later', detail: 'out of quota' }, 'UTC')).toBe(
      'The look of Beacon for new pages of 25 December 2026 at 10:02 proposed none. No AI could do the run now: "out of quota". Try again later.',
    );
    // Only Claude Code searches the web. The sentence of a website that cannot be read is not this one.
    expect(sought({ ok: false, at, why: 'web', detail: null }, 'UTC')).toBe(
      'The look of Beacon for new pages of 25 December 2026 at 10:02 proposed none. Only Claude Code can search the web, and Claude Code is not ready.',
    );
    expect(sought({ ok: false, at, why: 'full', detail: '40' }, 'UTC')).toBe(
      'The look of Beacon for new pages of 25 December 2026 at 10:02 proposed none. The board is full with 40 open tasks. Close some, and Beacon can add more.',
    );
  });
});

describe('told, of the look for new pages', () => {
  const line = (text: string, problem = false) => ({ text, problem });

  it('says how the last look ended after how the check ended, as a fault when it failed', () => {
    const failed: Ran = { ok: false, at, why: 'later', detail: null };

    expect(told(now({ last: good, topics: looked }), 'UTC')).toEqual([
      line(outcome(good, 'UTC')),
      line(sought(looked, 'UTC')),
      line(pledge(code, 5)),
      line(SEEKS),
    ]);
    expect(told(now({ last: good, topics: failed }), 'UTC')).toEqual([
      line(outcome(good, 'UTC')),
      line(sought(failed, 'UTC'), true),
      line(pledge(code, 5)),
      line(SEEKS),
    ]);
  });

  it('says nothing of the look while Beacon is at work, or while no run can begin', () => {
    expect(told(now({ atWork: true, last: good, topics: looked }), 'UTC')).toEqual([line(AT_WORK)]);
    // What stops a run stops both of its parts.
    expect(told(now({ radar: true }), 'UTC')).toEqual([line(NEVER), line(FOR_RADAR)]);
  });

  it('says in place of what the look would do why it does not begin', () => {
    const waits = board([proposal(1), proposal(2), proposal(3)], 5);

    expect(told(now({ board: waits }), 'UTC')).toEqual([
      line(NEVER),
      line(pledge(code, 5)),
      line(seeks(now({ board: waits }))),
    ]);
    expect(told(now({ board: waits }), 'UTC')[2]?.text).toContain('but not now');
  });
});
