import { describe, expect, it } from 'vitest';
import type { Limits, Unkept } from '../../shared/agents';
import type { AiState } from '../../shared/ai';
import type { Board, Ran, Task, Unrun } from '../../shared/board';
import type { Project } from '../../shared/project';
import {
  full,
  halt,
  halted,
  hints,
  intro,
  outcome,
  paced,
  pledge,
  reason,
  refusal,
  rule,
  stands,
  told,
  tasked,
  type Now,
} from './owning';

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
const limits: Limits = {
  agents: 5,
  name: { least: 2, most: 40 },
  assignment: { least: 20, most: 2000 },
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
const good: Ran = { ok: true, at, by: 'claude', added: 2, summary: 'Two prices are old.' };
const bad: Ran = { ok: false, at, why: 'later', detail: 'out of quota' };

/** The screen at rest: an AI is ready, the board has room, and nothing goes on. */
const now = (more: Partial<Now> = {}): Now => ({
  project: code,
  ai: ai(true, true),
  board: board([], 5),
  other: null,
  own: null,
  reading: false,
  ...more,
});

describe('intro', () => {
  it('says what such an agent can do and what it cannot, before the first one is added', () => {
    expect(intro(code)).toEqual([
      'An agent of your own has a name and an assignment, and you write both. In a run, an AI reads what Beacon reads: the newest state of the repo. It does what the assignment asks for, and adds what it finds to the list of tasks, under the name of the agent.',
      'That is all that it can do, whatever the assignment says. It changes nothing and it sends nothing. It looks nothing up outside the product. Where GitHub is switched on, you can have GritShip give it what gh reads there about the repo. Where Gmail is switched on, you can have GritShip give it the newest mails that name the product. It cannot open your mail itself, and it does not get your visitor numbers.',
      'Each run works on your AI plan and can take a few minutes.',
    ]);
  });

  it('says of a website that only its own pages are read, by Claude Code', () => {
    const [reads, does, plan] = intro(site);

    expect(reads).toContain(
      'reads what Beacon reads: pages of this website, and of no other site.',
    );
    // Only a project with a repo has something on GitHub.
    expect(does).not.toContain('GitHub');
    expect(does).toContain('Where Gmail is switched on');
    expect(plan).toBe('Each run works on your Claude plan and can take a few minutes.');
  });
});

describe('rule', () => {
  it('says when Helm starts these agents', () => {
    expect(rule(false, false)).toBe(
      'For each agent you choose whether Helm starts it. Helm does that only while it is on. A run is due one day or one week after the last one, and when the agent never ran. When a run that Helm started fails, Helm starts it again a few times before the run counts.',
    );
  });

  // Helm gives each of the two its tasks behind a switch of its own.
  it('says who can get a task that nobody read, where Helm gives tasks', () => {
    const none = rule(false, false);
    expect(rule(true, false)).toBe(
      `${none} Helm gives Forge tasks too, so Forge can begin on a task of such an agent before you read it.`,
    );
    expect(rule(false, true)).toBe(
      `${none} Helm gives Beacon tasks too, so Beacon can begin on a task of such an agent before you read it.`,
    );
    expect(rule(true, true)).toContain('so Forge or Beacon can begin on a task of such an agent');
  });
});

describe('hints', () => {
  it('says what a name and an assignment take, with the numbers of the app', () => {
    expect(hints(limits)).toEqual({
      name: '2 to 40 letters. The tasks of the agent are shown under this name.',
      assignment: '20 to 2000 letters. Say what to read, and what is worth a task.',
    });
    expect(hints({ ...limits, name: { least: 3, most: 9 } }).name).toContain('3 to 9 letters');
    expect(full(limits)).toBe(
      'A project has at most 5 agents of your own. Remove one, and you can add another.',
    );
  });
});

describe('refusal', () => {
  it('says in plain words what is wrong with a name', () => {
    expect(refusal('name', null, limits)).toBe(
      'A name has 2 to 40 letters, on one line. Write another name.',
    );
    expect(refusal('ours', 'Radar', limits)).toBe(
      'Radar is the name of an agent of GritShip. Give yours another name.',
    );
    expect(refusal('taken', 'Price watch', limits)).toBe(
      'You have an agent with the name "Price watch" already. Write another name.',
    );
  });

  it('says in plain words what is wrong with an assignment', () => {
    expect(refusal('assignment', '5', limits)).toBe(
      'An assignment has 20 to 2000 letters, and this one has 5. Say what the agent is to read, and what is worth a task.',
    );
    expect(refusal('assignment', null, limits)).toBe(
      'The assignment holds a hidden character that GritShip does not keep. Write it as plain text.',
    );
  });

  it('has a sentence for every other reason', () => {
    const others: Unkept[] = ['unknown', 'unreadable', 'gone', 'busy', 'many', 'failed'];
    const said = others.map((why) => refusal(why, null, limits));

    expect(new Set(said).size).toBe(others.length);
    for (const text of said) expect(text).toMatch(/^[A-Z].*\.$/);
    expect(refusal('busy', null, limits)).toBe(
      'This agent is at work. You can change it or remove it when its run is over.',
    );
    expect(refusal('unreadable', null, limits)).toContain('the file agents.json');
    expect(refusal('failed', 'disk full', limits)).toContain('"disk full"');
  });
});

describe('halt', () => {
  it('holds nothing back when an AI is ready, the board has room and nothing goes on', () => {
    expect(halt(now())).toBeNull();
    expect(halt(now({ project: site, ai: ai(true, false) }))).toBeNull();
  });

  it('has them wait for a run of any other agent, and for each other', () => {
    expect(halt(now({ other: 'Radar' }))).toBe(
      'Your agents wait while Radar is at work: one run at a time spares your AI plan.',
    );
    expect(halt(now({ own: 'Price watch' }))).toBe(
      'Your other agents wait while "Price watch" is at work: one run at a time spares your AI plan.',
    );
    expect(halt(now({ reading: true }))).toBe('Your agents wait while GritShip reads the project.');
  });

  it('names first what does not pass by itself', () => {
    const busy = { other: 'Radar', own: 'Price watch', reading: true };

    expect(halt(now({ ...busy, ai: ai(false, false) }))).toContain('No AI tool is ready.');
    expect(halt(now({ ...busy, project: site, ai: ai(false, true) }))).toContain(
      'Only Claude Code can read a website',
    );
    const closed = { closed: { at, as: 'done' as const } };
    expect(halt(now({ ...busy, board: board([task(1), task(2), task(3, closed)], 0) }))).toBe(
      'The board is full: it holds 2 open tasks. Close some, and your agents can add more.',
    );
  });
});

describe('pledge', () => {
  it('says what a run does and how much it may add', () => {
    expect(pledge(code, 5)).toBe(
      'A run fetches the newest state of the repo, has an AI read it, and adds at most 5 tasks to the list. It changes no file and runs no command of the repo. It works on your AI plan and can take a few minutes.',
    );
    expect(pledge(site, 1)).toBe(
      'A run has Claude Code read pages of this website, and of no other site, and adds at most one task to the list. It works on your Claude plan and can take a few minutes.',
    );
  });
});

describe('stands', () => {
  it('says that an agent never ran, that it is at work, or how its last run ended', () => {
    expect(stands({ last: null }, false)).toEqual({
      text: 'This agent has not run yet.',
      problem: false,
    });
    expect(stands({ last: good }, true)).toEqual({
      text: 'This agent is at work. This can take a few minutes. You can leave this screen, and the run goes on.',
      problem: false,
    });
    expect(stands({ last: good }, false, 'UTC')).toEqual({
      text: 'Claude Code did the last run, on 25 December 2026 at 10:02, and added 2 tasks. It said: "Two prices are old."',
      problem: false,
    });
    expect(stands({ last: bad }, false, 'UTC')).toEqual({
      text: 'The run of 25 December 2026 at 10:02 added no task. No AI could do the run now: "out of quota". Try again later.',
      problem: true,
    });
    expect(outcome(good, 'Asia/Dhaka')).toContain('25 December 2026 at 16:02');
  });
});

describe('reason', () => {
  it('has a sentence for every way to fail, and names Radar in none', () => {
    const all: Unrun[] = ['unknown', 'ai', 'web', 'unread', 'full', 'fetch', 'later', 'failed'];
    const said = all.flatMap((why) => [reason(why, null), reason(why, '40')]);

    for (const text of said) {
      expect(text).toMatch(/^[A-Z].*\.$/);
      expect(text).not.toMatch(/Radar|Beacon/);
    }
    expect(reason('full', '40')).toBe(
      'The board is full with 40 open tasks. Close some, and your agents can add more.',
    );
    expect(reason('unread', null)).toContain('your agents work from what GritShip understood');
  });
});

describe('halted', () => {
  const other = now({ other: 'Radar' });

  it('says what stops a run, and before that what went wrong', () => {
    expect(halted({ now: now(), atWork: false, fault: null })).toEqual([]);
    expect(halted({ now: other, atWork: false, fault: 'It broke.' })).toEqual([
      { text: 'It broke.', problem: true },
      {
        text: 'Your agents wait while Radar is at work: one run at a time spares your AI plan.',
        problem: false,
      },
    ]);
  });

  it('says nothing of a wait to the agent that is at work, or before the board is known', () => {
    const own = now({ own: 'Price watch' });
    expect(halted({ now: own, atWork: true, fault: null })).toEqual([]);
    expect(halted({ now: own, atWork: false, fault: null })).toHaveLength(1);
    expect(halted({ now: null, atWork: false, fault: null })).toEqual([]);
  });
});

describe('told', () => {
  const agent = { last: good };
  const texts = (more: object = {}) =>
    told({ agent, now: now(), atWork: false, fault: null, ...more }, 'UTC').map(({ text }) => text);
  const issues = 'This agent got 6 open issues from GitHub.';
  const looked = { last: { ...good, issues: { ok: true, got: 6, more: 0 } } };

  it('says how the last run ended, what was looked up for it, and what the next one does', () => {
    expect(texts({ agent: looked })).toEqual([
      outcome(good, 'UTC'),
      issues,
      pledge(now().project, now().board.room),
    ]);
    // Nobody can say what a run does before the board is known.
    expect(texts({ now: null })).toEqual([outcome(good, 'UTC')]);
  });

  it('says what went wrong, and in place of what a run does why none can begin', () => {
    const other = now({ other: 'Radar' });
    expect(texts({ now: other, fault: 'It broke.' })).toEqual([
      outcome(good, 'UTC'),
      'It broke.',
      halt(other),
    ]);
    expect(told({ agent: { last: bad }, now: other, atWork: false, fault: 'It broke.' })).toEqual([
      { text: outcome(bad), problem: true },
      { text: 'It broke.', problem: true },
      { text: halt(other), problem: false },
    ]);
  });

  it('says of an agent that is at work nothing else', () => {
    expect(texts({ agent: looked, atWork: true })).toEqual([stands({ last: good }, true).text]);
  });
});

describe('paced', () => {
  it('says who starts the runs, and that Helm starts none while it is off', () => {
    expect(paced('day', true)).toBe('Helm starts it once a day');
    expect(paced('week', true)).toBe('Helm starts it once a week');
    expect(paced('week', false)).toBe('Helm is off, so only you start it');
    expect(paced('never', true)).toBe('Only you start it');
    expect(paced('never', false)).toBe('Only you start it');
  });
});

describe('tasked', () => {
  it('names the tasks by their numbers, and counts those that do not fit', () => {
    expect(tasked([])).toBe('No open task');
    expect(tasked([17])).toBe('Task 17');
    expect(tasked([16, 17])).toBe('Tasks 16 and 17');
    expect(tasked([3, 16, 17])).toBe('Tasks 3, 16 and 17');
    expect(tasked([3, 16, 17, 18, 20])).toBe('Tasks 3, 16 and 3 more');
  });
});
