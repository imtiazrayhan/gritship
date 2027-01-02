import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Board, Listed, Ran, Task, Unrun } from '../../shared/board';
import type { Project } from '../../shared/project';
import { halt, outcome, pledge, reason, seeks, sought, told, type Now } from './beaconing';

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

it('explains the active research permission independently of automatic SEO', () => {
  expect(seeks(now({ automaticSEO: true }))).toContain('skips the web search');
  expect(seeks(now({ automaticSEO: true, research: true }))).toContain('approved topic');
  expect(seeks(now({ ai: ai(false, true), research: true }))).toContain('needs Claude Code');
});
it('tells that a project in full autonomy gets new pages without an approval', () => {
  const full = { automaticSEO: true, full: true };
  const alone =
    'Helm has Beacon write them without your approval, and begins at most three new pages in one week.';
  for (const research of [false, true]) {
    const said = seeks(now({ ...full, research }));
    expect(said).toContain('proposes up to 3 pages, and fewer when others wait');
    expect(said).toContain(alone);
    expect(said).not.toMatch(/You (?:approve|review)|skips the web search/);
  }
  expect(seeks(now({ ...full, research: true }))).toContain('approved topic');

  // Pages that Helm begins are no reason to stop. Pages that need the owner are.
  const open = (auto: boolean) =>
    board(
      [1, 2, 3].map((id) => proposal(id, { auto })),
      5,
    );
  expect(seeks(now({ ...full, board: open(true) }))).toContain(alone);
  expect(seeks(now({ ...full, board: open(false) }))).toContain('3 pages awaiting review');
});
const NEVER = 'Beacon has not run for this project yet.';
const FOR_RADAR = 'Beacon waits while Radar is at work: one run at a time spares your AI plan.';
const FOR_SIGNAL = 'Beacon waits while Signal is at work: one run at a time spares your AI plan.';
/** What the second part of a run does, where nothing is in its way. */
const SEEKS =
  'For new pages, GritShip sends product keywords to Google or DuckDuckGo for suggestions. Claude Code searches the web on your Claude plan using the project description, without accessing files. It proposes up to 3 pages. Search volume is unknown. You approve each page before Beacon writes it.';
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

describe('halt', () => {
  it('holds nothing back when an AI is ready, the board has room and nothing else goes on', () => {
    expect(halt(now())).toBeNull();
    expect(
      halt(now({ project: site, ai: ai(true, false), board: board([task(1)], 5) })),
    ).toBeNull();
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

  it('has Beacon wait while an agent of the user is at work', () => {
    expect(halt(now({ own: 'Price watch' }))).toBe(
      'Beacon waits while "Price watch" is at work: one run at a time spares your AI plan.',
    );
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
      'Beacon reviews the latest code and adds up to 5 tasks to improve existing pages in search results. This step edits no files, runs no repo commands and skips web searches. With a live URL, GritShip first checks robots.txt, the sitemap and sample pages without AI. Allow a few minutes on your AI plan.',
    );
    expect(pledge(code, 1)).toContain(
      'adds up to one task to improve existing pages in search results. This step edits no files',
    );
  });

  it('says that a website is read by Claude Code, and no other site with it', () => {
    expect(pledge(site, 3)).toBe(
      'Claude Code reads only this website. Beacon adds up to 3 tasks to improve existing pages in search results. GritShip first checks robots.txt, the sitemap and sample pages without AI. Allow a few minutes on your Claude plan.',
    );
    expect(pledge(site, 1)).toContain(
      'adds up to one task to improve existing pages in search results. GritShip first',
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
    expect(seeks(now({ limits: { run: 1, waiting: 3 } }))).toContain('proposes up to one page.');
  });

  it('says that only Claude Code can search the web, and that a run is the check alone then', () => {
    expect(seeks(now({ ai: ai(false, true) }))).toBe(
      'Beacon will only check existing pages. Only Claude Code can search the web, and Claude Code is not ready.',
    );
  });

  it('says that it waits while as many of its pages are open as it takes', () => {
    const waits = board([proposal(1), proposal(2), proposal(3)], 5);

    expect(seeks(now({ board: waits }))).toBe(
      'Beacon has 3 pages awaiting review. It proposes more when fewer than 3 are open.',
    );
    expect(
      seeks(now({ board: board([proposal(1)], 5), limits: { run: 3, waiting: 1 } })),
    ).toContain(
      'Beacon has one page awaiting review. It proposes more when fewer than 1 are open.',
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
    expect(told(now({ board: waits }), 'UTC')[2]?.text).toContain(
      '3 pages awaiting review. It proposes more when fewer than 3 are open.',
    );
  });
});
