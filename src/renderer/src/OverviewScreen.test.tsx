// The overview as text without a window, by the clock of a Friday.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Desk, State } from './desk';
import { OverviewScreen } from './OverviewScreen';
import type { Who } from './route';

/** A moment by the clock of this Mac, in December 2026. The 25th is a Friday. */
const at = (day: number, clock = '12:00') =>
  new Date(2026, 11, day, ...(clock.split(':').map(Number) as [number, number])).toISOString();
beforeEach(() => vi.useFakeTimers({ now: new Date(at(25, '13:41')) }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const task = (id: number, more: object = {}) => ({
  id,
  title: `Title ${id}`,
  priority: 'p2',
  by: 'claude',
  added: at(1),
  ...more,
});
const made = (more: object = {}) => ({
  forged: { ok: true, at: at(25), files: [], more: 0, ...more },
});
const failed = { ran: true, steps: [{ name: 'test', ok: false }] };
const ended = (day: number, id: number, pull: number | null) => ({
  did: 'ended',
  who: 'forge',
  at: at(day),
  task: id,
  end: 'pushed',
  failed: null,
  pull,
});
const tasks = [
  task(7, { priority: 'p3', ...made({ checks: failed }) }),
  task(9, { priority: 'p1', ...made({ opened: { ok: true, number: 12 } }) }),
  task(12, { notes: [{ at: at(24), text: 'Which?', by: 'helm', asks: true }] }),
  task(14, { added: at(25), ...made() }),
  task(3, { closed: { at: at(24), as: 'done' } }),
];
const facts = {
  profile: { found: { about: '' } },
  board: { tasks, limits: { open: 40, run: 5 } },
  helm: {
    on: true,
    busy: false,
    looks: at(25, '13:47'),
    waits: [],
    pace: { tries: 3 },
    forge: { on: true, next: 15, today: 2, again: null },
  },
  forge: { task: 14, step: 'code' },
  beacon: null,
  signal: { drafts: [] },
  agents: { agents: [{ id: 2, name: 'Issue <reader>' }] },
  log: [
    { did: 'began', who: 'forge', at: at(25, '13:40'), task: 14 },
    ended(25, 9, 12),
    { did: 'ran', who: 'radar', at: at(24), ran: { ok: false, why: 'later', detail: null } },
    ended(23, 3, 11),
    ended(16, 3, 10),
  ],
};
const repo = { name: 'thing', folder: '~/thing', repo: 'https://github.com/o/thing', site: null };

const drawn = (
  known: object = {},
  more: object = {},
  project: object = repo,
  ai: object = {},
  card: { chat?: number; agent?: Who } = {},
  acts: object = {},
) =>
  renderToStaticMarkup(
    <OverviewScreen
      desk={{ project, acts } as Desk}
      state={
        {
          facts: { ...facts, ...known },
          doing: {},
          said: {},
          posted: {},
          ...more,
        } as unknown as State
      }
      ai={{ models: {}, claude: { ready: true }, ...ai } as unknown as AiState}
      {...card}
    />,
  );
/** The card of the chat. */
const card = (html: string) => /<section class="ask".*?<\/section>/.exec(html)?.[0] ?? '';
const limits = { message: 2000, messages: 100 };
const chats = (list: object[] = [], more: object = {}) => ({
  chats: { chats: list, directions: [], readable: true, limits, ...more },
});
const talk = (id: number, who: unknown, messages: object[], answering = false) => ({
  id,
  who,
  answering,
  messages,
});
const words = (html: string) => html.split(/<[^>]*>/).filter(Boolean);
it('shows a live Sentinel operation even when no other agent is working', () => {
  const html = drawn({
    forge: { task: null, step: null },
    helm: { ...facts.helm, sentinel: { busy: 'Rechecking #12' } },
  }).split('<summary>Team map')[0]!;
  expect(html).toContain('>In progress<');
  expect(html).toContain('href="#/p/thing/pulls"');
  expect(html).toContain('Rechecking #12');
});

it('leads with inspecting a local fix and separates retries and ongoing work', () => {
  const one = {
    goal: 'Complete checkout',
    limit: 6,
    used: 4,
    phase: 'review',
    task: 7,
    detail: 'Checks passed.',
  };
  const html = drawn({
    board: { ...facts.board, tasks: [task(7, { defect: true, ...made() })] },
    helm: { ...facts.helm, on: false, one },
  });
  const visible = html.replace(/<details.*?<\/details>/g, '');
  expect(visible).toContain(
    '<li class="done">Read project</li><li class="done">Check action</li><li class="done">Prepare fix</li><li aria-current="step">Review results</li>',
  );
  expect(visible).toContain('href="#/p/thing/studio/task/7">Inspect fix and checks');
  expect(visible).toContain('Open PR');
  expect(visible).not.toContain('Review again');
  expect(visible).not.toContain('Enable ongoing maintenance');
  expect(html).toContain('Review again · 2 starts left');
  expect(html).toContain('Enable ongoing maintenance');
});

it('offers a way to reconnect instead of leaving a disabled Resume button unexplained', () => {
  const one = {
    goal: 'Complete checkout',
    limit: 6,
    used: 0,
    phase: 'stopped',
    detail: 'The run was interrupted.',
  };
  const html = drawn({ helm: { ...facts.helm, on: false, one } }, {}, repo, { models: null });
  expect(html).toContain('href="#/tools">Reconnect an AI tool</a>');
  expect(html).toContain('Resume · 6 starts left');
});

it('links directly to the task while a working fix is outside the review queue', () => {
  const one = {
    goal: 'Complete checkout',
    task: 14,
    phase: 'preparing',
    used: 3,
    limit: 6,
    detail: 'Preparing a fix.',
  };
  const html = drawn({ helm: { ...facts.helm, on: false, one } });
  expect(html).toContain('href="#/p/thing/tasks/14">View task');
  expect(html).not.toContain('studio/task/14');
});

it('names the current investigation step and tells the owner when a decision is needed', () => {
  for (const [phase, step] of [
    ['reading', 'Read project'],
    ['scanning', 'Check action'],
    ['preparing', 'Prepare fix'],
  ]) {
    const one = { phase, goal: 'Complete checkout', limit: 6, used: 1, detail: 'Working.' };
    const html = drawn({ helm: { ...facts.helm, on: false, one } });
    expect(html).toContain(`aria-current="step">${step}`);
    expect(html).toContain('You can leave this screen');
    expect(html).not.toContain('Enable ongoing maintenance');
  }
});

it('reports a clean single run and a stopped preflight without starting autopilot', () => {
  const one = {
    goal: 'Complete checkout',
    limit: 6,
    used: 2,
    phase: 'clean',
    detail: 'No new defect.',
  };
  const clean = drawn({ helm: { ...facts.helm, on: false, one } });
  expect(clean).toContain('Complete checkout');
  expect(clean).toContain('This result covers only the action you described');
  expect(clean).toContain('2 of 6 AI tool starts');
  expect(clean).toContain('Enable ongoing maintenance');
  expect(clean).toContain('Run again');
  expect(clean).toContain('Check another action');
  expect(clean).toContain('Start check · up to 6 AI tool starts');
  expect(clean).toContain('href="#/p/thing/tasks"');
  expect(clean).toContain('href="#/projects">Done</a>');
  expect(clean).not.toMatch(/class="button primary"[^>]*>Run again/);
  const review = drawn({
    board: {
      ...facts.board,
      tasks: [
        task(7, {
          why: 'A reader gets a 404.',
          ...made({ regression: { file: 'links.test.js' } }),
        }),
      ],
    },
    helm: {
      ...facts.helm,
      on: false,
      one: { ...one, task: 7, phase: 'review', detail: 'Reviewed the change.' },
    },
  });
  expect(review).toContain('A reader gets a 404.');
  expect(review).toContain('links.test.js');
  const stalled = drawn({
    board: { ...facts.board, tasks: [task(7, { ...made({ checks: failed }) })] },
    helm: {
      ...facts.helm,
      on: false,
      one: { ...one, task: 7, phase: 'stopped', detail: 'Review incomplete.' },
    },
  });
  expect(stalled).toContain('Resume · 4 starts left');
  expect(stalled).not.toContain('Enable ongoing maintenance');
  const missing = drawn({
    profile: { found: null },
    helm: {
      ...facts.helm,
      on: false,
      one: { ...one, used: 0, phase: 'stopped', detail: 'No test command' },
    },
  });
  expect(missing).toContain('No test command');
  expect(missing).toContain('Example only');
  expect(missing).not.toContain('Enable ongoing maintenance');
});
it('shows each Git setup command on its own line above Resume', () => {
  const name = 'git config --global user.name "Your Name"';
  const email = 'git config --global user.email "you@example.com"';
  for (const commands of [[email], [name, email]]) {
    const one = {
      goal: 'Complete checkout',
      limit: 6,
      used: 0,
      phase: 'stopped',
      detail: ['Put your own in the place of the example.', ...commands].join('\n'),
    };
    const html = drawn({
      profile: { found: null },
      helm: { ...facts.helm, on: false, one },
    }).replaceAll('&quot;', '"');
    expect(html).toContain('Investigation paused');
    expect(html).toContain(`<p role="status" style="white-space:pre-wrap">${one.detail}</p>`);
    expect(html).toContain('href="#/tools">Check setup on this Mac</a>');
    expect(html).toContain('Resume · 6 starts left');
  }
});

/** The part of the page under one title. */
const part = (html: string, title: string) =>
  html.split('<section').find((one) => one.includes(`>${title}</h2>`)) ?? '';
const rows = (html: string) =>
  [...html.matchAll(/<li>(.*?)<\/li>/g)].map(([, row = '']) => [
    /href="([^"]*)"/.exec(row)?.[1] ?? null,
    ...words(row).filter((text) => text !== '›'),
  ]);

describe('OverviewScreen', () => {
  const resting = (change = {}, ai = {}) =>
    part(
      drawn(
        {
          forge: { task: null, step: null },
          helm: {
            ...facts.helm,
            radar: { on: true, next: { ok: true, at: at(25, '14:19') } },
            forge: { ...facts.helm.forge, next: null },
            content: { on: false, next: 18, again: null },
            discovery: { area: 'Product', code: 0, content: 5, hours: 1, misses: 1 },
            ...change,
          },
        },
        {},
        repo,
        ai,
      ),
      'What’s next',
    );

  it('shows the queue threshold instead of promising a time while assignments are paused', () => {
    const html = resting({ discovery: { pullsPaused: 26, area: 'Product' } });
    expect(html).toContain('26 open pull requests');
    expect(html).toContain('It resumes when fewer than ten remain.');
    expect(html).not.toContain('Forge has no ready code tasks.');
  });

  it('explains idle workers, disabled content, the next investigation and open PRs', () => {
    const html = resting();
    expect(html).toContain('Forge has no ready code tasks.');
    expect(html).toContain('5 content tasks are ready, but automatic writing is off.');
    expect(html).toContain('Radar’s next Product scan is due in 38 minutes.');
    expect(html).toContain('1 open pull request');
    expect(resting({ sentinel: { mode: 'off' } })).toContain('Sentinel is off');
    expect(
      resting({ sentinel: { mode: 'autonomous', github: true, requirePull: true } }),
    ).toContain('1 needs manual review');
    expect(html).toContain('1 failed check');
    expect(html).toContain('1 question');
    for (const path of ['agents/beacon', 'agents/radar', 'pulls', 'tasks/7', 'tasks/12'])
      expect(html).toContain('href="#/p/thing/' + path + '"');
    expect(part(drawn({ helm: { ...facts.helm, radar: { on: true } } }), 'What’s next')).toBe('');
  });

  it('explains pauses, failures and capacity instead of promising work during a hold', () => {
    for (const [change, reason] of [
      [{ on: false }, 'Autopilot is paused'],
      [{ quiet: { from: '12:00', to: '14:00' }, rests: true }, 'Quiet hours until 14:00'],
      [{ strain: 'battery' }, 'plugged in'],
      [{ saves: { until: null } }, 'weekly limit'],
      [{ radar: { on: false } }, 'Automatic Radar scans are off'],
      [{ radar: { on: true, next: { ok: false, why: 'full' } } }, 'board is full'],
      [{ radar: { on: true, next: { ok: false, why: 'stopped' } } }, 'failed'],
      [{ radar: { on: true, next: { ok: true, saves: { until: null } } } }, 'weekly limit'],
    ] as const) {
      const html = resting(change);
      expect(html).toContain(reason);
      expect(html).not.toContain('due in 38 minutes');
    }
    expect(resting({}, { models: null })).not.toContain('due in 38 minutes');
    expect(resting({ discovery: { area: 'Growth', hours: 6, misses: 3 } })).toContain('3 scans');
    expect(resting({ forge: { ...facts.helm.forge, again: at(25, '14:00') } })).toContain('14:00');
  });

  it('links a shared base failure to the repair that can unblock it', () => {
    const checks = { ran: true, steps: [{ name: 'build', ok: false, alone: true }] };
    const html = drawn({
      board: {
        ...facts.board,
        tasks: [
          task(1, made({ checks })),
          task(2, made({ checks })),
          task(3, {
            repairs: { script: 'build', out: null },
            ...made({ opened: { ok: true, number: 46 } }),
          }),
        ],
      },
      helm: { ...facts.helm, radar: { on: false } },
      forge: { task: null },
    });
    expect(part(html, 'What’s next')).toContain(
      'href="#/p/thing/tasks/3">The build check fails on the base branch for 2 tasks. Repair #3 is in PR #46.',
    );
  });

  it('counts each task once for a shared workspace failure and links the direct repair', () => {
    const base = { at: at(24), commit: 'a'.repeat(40), passed: false };
    const out =
      '@app/web:build: Failed to fetch Example from Google Fonts.\nFailed: @app/web#build';
    const fails = (...names: string[]) =>
      made({
        checks: { ran: true, steps: names.map((name) => ({ name, ok: false, alone: true })) },
      });
    const html = drawn({
      board: {
        ...facts.board,
        tasks: [
          task(1, fails('test', 'build')),
          task(2, fails('test')),
          task(3, fails('build')),
          task(4, { auto: true, repairs: { base, script: 'test', out } }),
          task(5, { auto: true, repairs: { base, script: 'build', out } }),
        ],
      },
      helm: { ...facts.helm, radar: { on: false } },
      forge: { task: null },
    });
    const next = part(html, 'What’s next');
    expect(next).toContain(
      'href="#/p/thing/tasks/5">The build and test checks share one failure on the base branch for 3 tasks. Repair #5',
    );
    expect(next).not.toContain('Repair #4');
  });

  it('links preview failures to the same repair as locally observed failures', () => {
    const head = 'a'.repeat(40);
    const work = [
      { id: 1, number: 14, head, added: at(1), at: at(25), action: 'shared', checks: ['build'] },
    ];
    const html = drawn({
      board: {
        ...facts.board,
        tasks: [
          task(1, {
            auto: true,
            ...made({
              pushed: { ok: true, commit: head, base: 'main' },
              opened: { ok: true, number: 14 },
              checks: { ran: true, steps: [{ name: 'build', ok: true }] },
            }),
          }),
          task(
            2,
            made({ checks: { ran: true, steps: [{ name: 'build', ok: false, alone: true }] } }),
          ),
          task(3, { repairs: { script: 'build', out: null } }),
        ],
      },
      helm: { ...facts.helm, radar: { on: false }, sentinel: { mode: 'autonomous', work } },
      forge: { task: null },
    });
    expect(part(html, 'What’s next')).toContain(
      'href="#/p/thing/tasks/3">The build check fails on the base branch for 2 tasks.',
    );
  });

  it('groups affected PRs with the repair and leaves independent decisions visible', () => {
    const checks = { ran: true, at: at(24), steps: [{ name: 'test', ok: false, alone: true }] };
    const affected = (id: number, extra = {}) =>
      task(id, made({ checks, opened: { ok: true, number: id }, ...extra }));
    const html = drawn({
      board: {
        ...facts.board,
        tasks: [
          affected(1),
          affected(2),
          affected(4, { held: [{ stops: 'release', said: 'Sensitive file.' }] }),
          affected(5, { opened: { ok: true, number: 5, end: { as: 'closed', at: at(25) } } }),
          task(3, {
            repairs: { script: 'test', out: null },
            ...made({ opened: { ok: true, number: 46 } }),
          }),
        ],
      },
    });
    const waiting = part(html, 'Waiting for you');
    expect(waiting).toContain('Task 3, pull request 46 · 3 tasks depend on this repair');
    expect(waiting).not.toContain('Title 1');
    expect(waiting).not.toContain('Title 2');
    expect(waiting).toContain('Title 4');
    expect(waiting).toContain('Title 5');
    const idle = resting({ discovery: { repairUntil: at(25, '15:30'), area: 'Product' } });
    expect(idle).toContain('Helm paused routine code and content');
    expect(idle).not.toContain('Forge has no ready code tasks.');
  });

  it('distinguishes a verified repair from a check that still fails on the base', () => {
    const checks = { ran: true, at: at(24), steps: [{ name: 'build', ok: false, alone: true }] };
    const html = drawn({
      board: {
        ...facts.board,
        tasks: [
          task(1, made({ checks, opened: { ok: true, number: 41 } })),
          task(2, made({ checks, opened: { ok: true, number: 42 } })),
          task(3, {
            repairs: { script: 'build', out: null },
            closed: { as: 'done', at: at(25) },
            ...made({
              checks: { ran: true, steps: [{ name: 'build', ok: true }], left: [] },
              pushed: { ok: true, base: 'main' },
              opened: { ok: true, number: 46, end: { as: 'merged', at: at(25) } },
            }),
          }),
        ],
      },
      helm: { ...facts.helm, radar: { on: false } },
      forge: { task: null },
    });
    const next = part(html, 'What’s next');
    expect(next).toContain(
      'href="#/p/thing/pulls">Repair #3 passed the build check. 2 PRs still need rechecking.',
    );
    expect(next).not.toContain('fails on the base');
  });

  it('shows recovery on the default branch without claiming the outstanding PRs passed', () => {
    const checks = { ran: true, at: at(24), steps: [{ name: 'build', ok: false, alone: true }] };
    const html = drawn({
      board: {
        ...facts.board,
        tasks: [
          task(1, made({ checks, opened: { ok: true, number: 41 } })),
          task(2, made({ checks, opened: { ok: true, number: 42 } })),
          task(3, {
            repairs: {
              script: 'build',
              out: null,
              base: { commit: 'a'.repeat(40), passed: true, at: at(25) },
            },
          }),
        ],
      },
      helm: { ...facts.helm, radar: { on: false } },
      forge: { task: null },
    });
    const next = part(html, 'What’s next');
    expect(next).toContain(
      'The build check passed on the default branch. 2 PRs still need rechecking.',
    );
    expect(next).not.toContain('fails on the base');
  });

  it('points to the repair question when an automatic attempt has already failed twice', () => {
    const checks = { ran: true, at: at(24), steps: [{ name: 'build', ok: false, alone: true }] };
    const html = drawn({
      board: {
        ...facts.board,
        tasks: [
          task(1, made({ checks })),
          task(2, made({ checks })),
          task(3, {
            repairs: { script: 'build', out: null },
            notes: [{ by: 'helm', asks: true, at: at(25), text: 'Which font?' }],
          }),
        ],
      },
      helm: { ...facts.helm, radar: { on: false } },
      forge: { task: null },
    });
    expect(part(html, 'What’s next')).toContain('Repair #3 needs your answer.');
  });

  it('shows the latest Sentinel decision alongside the next eligible task', () => {
    const html = resting({
      sentinel: {
        mode: 'autonomous',
        requirePull: true,
        github: true,
        latest: { number: 60, at: at(25, '13:36'), what: 'Owner review needed.' },
      },
    });
    expect(html).toContain('Sentinel');
    expect(html).toContain('PR #60');
    expect(html).toContain('Owner review needed.');
  });

  it('links a waiting initiative to the step that needs verification', () => {
    const html = drawn({
      board: {
        ...facts.board,
        tasks: [
          task(1, {
            initiative: { title: 'Docs', steps: [1, 2], acceptance: 'Readers can start' },
          }),
          task(2, { auto: true, kind: 'content' }),
        ],
      },
      helm: { ...facts.helm, radar: { on: false } },
      forge: { task: null },
    });
    expect(part(html, 'What’s next')).toContain(
      'href="#/p/thing/tasks/1">Task #2 needs verification of #1.',
    );
  });

  it('has the button that stops jobs only while the app says that one runs', () => {
    const acts = { stop: () => {} };
    const calm = { forge: { task: null, step: null } };
    const stops = (known: object, doing: object = {}) =>
      drawn({ ...calm, ...known }, { doing }, repo, {}, {}, acts).includes(
        'Stop jobs in this project',
      );
    // Nobody knows anything of the project yet.
    expect(stops({ profile: null })).toBe(false);
    expect(stops({}, { read: 'save' })).toBe(false);
    expect(stops({}, { read: 'read' })).toBe(true);
    expect(stops({ forge: { task: 14, step: 'code' } })).toBe(true);
  });

  it('gives the times of today a narrow column, and a wider one where they have AM or PM', () => {
    const today = { log: [ended(25, 9, 12)] };
    const width = () => /--cols:(\d+)px 84px/.exec(part(drawn(today), 'Latest activity'))?.[1];
    expect(width()).toBe('44');
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', { language: 'en-US' });
    expect(drawn(today)).toMatch(/12:00\sPM/);
    expect(width()).toBe('88');
  });

  it('says why Helm or an agent was not switched, and no other word of Helm', () => {
    const helm = (problem: boolean) => ({ said: { helm: { text: 'It was not done.', problem } } });
    expect(drawn({}, helm(true))).toContain('<p class="note problem">It was not done.</p>');
    expect(drawn({}, helm(false))).not.toContain('It was not done.');
  });

  it('has the day under its title, and the button that sends a message as its one filled button', () => {
    const html = drawn();
    expect(html).toContain('<p>Friday, 25 December</p>');
    expect(html.match(/button primary/g)).toHaveLength(1);
    expect(html).toContain(
      '<button type="submit" class="button primary" disabled="">Send</button>',
    );
    expect(html).toContain('<a class="button" href="#/p/thing/tasks/new">Add task</a>');
  });

  describe('the chat', () => {
    it('starts in Team Chat and still has direct chats with Helm', () => {
      const html = drawn(chats());
      expect(html).toMatch(/<\/header><section class="ask" aria-label="Chat">/);
      expect(card(html)).toContain(
        '<textarea rows="3" aria-label="Message to Team Chat" placeholder="Ask your team or @mention an agent" maxLength="2000"></textarea>',
      );
      expect(card(html)).toContain('Plan a feature');
      expect(card(drawn(chats(), {}, repo, {}, { agent: 'helm' }))).toContain(
        '<textarea rows="3" aria-label="Message to Helm" placeholder="Ask Helm, or tell it what to do" maxLength="2000"></textarea>',
      );
      expect(card(html)).not.toContain('class="talk"');
    });

    it('names every agent of the project as an address, and marks the one that is chosen', () => {
      const picker = (html: string) =>
        [...card(html).matchAll(/<a href="([^"]*)"( aria-current="true")?>.*?<\/a>/g)].map(
          ([link, href, on]) => [words(link).join(''), href, Boolean(on)],
        );
      expect(picker(drawn(chats()))).toEqual([
        ['Team Chat', '#/p/thing', true],
        ['Helm', '#/p/thing?agent=helm', false],
        ['Radar', '#/p/thing?agent=radar', false],
        ['Forge', '#/p/thing?agent=forge', false],
        ['Beacon', '#/p/thing?agent=beacon', false],
        ['Signal', '#/p/thing?agent=signal', false],
        ['Issue &lt;reader&gt;', '#/p/thing?agent=2', false],
      ]);
      const own = drawn(chats(), {}, repo, {}, { agent: 2 });
      expect(card(own)).toContain('aria-label="The message goes to: Issue &lt;reader&gt;"');
      expect(card(own)).toContain('aria-label="Message to Issue &lt;reader&gt;"');
      expect(picker(own).filter(([, , on]) => on)).toEqual([
        ['Issue &lt;reader&gt;', '#/p/thing?agent=2', true],
      ]);
      // An agent that is gone gets no new chat.
      expect(card(drawn(chats(), {}, repo, {}, { agent: 9 }))).toContain(
        'aria-label="The message goes to: Team Chat"',
      );
    });

    it('shows replies as they arrive and names the next speaker while sending is locked', () => {
      const open = talk(
        4,
        'team',
        [
          { by: 'you', at: at(25, '13:02'), text: 'New landing page?' },
          { by: 'agent', who: 'beacon', at: at(25, '13:03'), text: 'Check the title.' },
        ],
        true,
      );
      const html = card(drawn(chats([{ ...open, speaking: 'forge' }]), {}, repo, {}, { chat: 4 }));
      expect(words(/<ol class="talk">.*?<\/ol>/.exec(html)?.[0] ?? '')).toEqual([
        'You',
        '13:02',
        'New landing page?',
        'Beacon',
        '13:03',
        'Check the title.',
        'Forge',
        'Answers…',
      ]);
      expect(html).toContain('disabled="">Send</button>');
      expect(html).toContain('aria-label="Message to Team Chat"');
      expect(html).toContain('>New chat</a>');
    });

    it('keeps the chat that is open above the field, with its agent and the way to a new chat', () => {
      const open = talk(4, 'radar', [
        { by: 'you', at: at(25, '13:02'), text: 'How is the login made?' },
        { by: 'agent', at: at(25, '13:03'), text: 'With a link by mail.\n\nNo password.' },
      ]);
      const html = card(drawn(chats([open]), {}, repo, {}, { chat: 4 }));
      expect(html.indexOf('class="past"')).toBeLessThan(html.indexOf('<textarea'));
      expect(words(/<ol class="talk">.*?<\/ol>/.exec(html)?.[0] ?? '')).toEqual([
        ...['You', '13:02', 'How is the login made?'],
        ...['Radar', '13:03', 'With a link by mail.', 'No password.'],
      ]);
      expect(html).toContain('aria-label="Message to Radar"');
      // The agent of a chat stays, so there is no list to choose from.
      expect(html).not.toContain('<details');
      expect(html).toContain('<a href="#/p/thing">New chat</a>');
    });

    it('says that the agent answers, and takes no message meanwhile', () => {
      const open = talk(4, 'radar', [{ by: 'you', at: at(25), text: 'How?' }], true);
      const html = card(drawn(chats([open]), {}, repo, {}, { chat: 4 }));
      expect(html).toContain('<p class="hint">Answers…</p>');
      expect(html).toContain('disabled="">Send</button>');
    });

    it('says under the field why a message was not taken, in the chat that it was written in', () => {
      const open = talk(4, 'radar', [{ by: 'you', at: at(25), text: 'How?' }]);
      const said = { said: { chat: { at: 4, text: 'It did not go.' } } };
      expect(card(drawn(chats([open]), said, repo, {}, { chat: 4 }))).toContain(
        '<p class="note problem" role="alert">It did not go.</p>',
      );
      expect(card(drawn(chats([open]), said))).not.toContain('It did not go.');
    });

    it('says so when the chats cannot be read, and when a chat is full', () => {
      expect(card(drawn(chats([], { readable: false })))).toContain(
        'The file chat.json in the folder of this project cannot be read',
      );
      const full = talk(
        4,
        'radar',
        Array.from({ length: 100 }, (_, n) => ({
          by: 'you',
          at: at(1, `10:${10 + (n % 50)}`),
          text: `${n}`,
        })),
      );
      expect(card(drawn(chats([full]), {}, repo, {}, { chat: 4 }))).toContain(
        'This chat has 100 messages, and it takes no more. Start a new chat.',
      );
    });

    it('is not there before the project was read', () => {
      expect(drawn({ profile: null, ...chats() })).not.toContain('class="ask"');
    });
  });

  it('says nothing of a task that is set aside where it says what waits', () => {
    const stuck = { at: at(25), said: 'The test check failed.', aside: true };
    const more = task(20, { ...made({ checks: failed }), stuck });
    const html = drawn({ board: { ...facts.board, tasks: [...tasks, more] } });
    expect(html).toContain('A change, a question and a failed check');
    expect(part(html, 'Waiting for you')).not.toContain('Title 20');
  });

  it('counts what waits, what is open, what was pushed and what Forge got', () => {
    const numbers = [...drawn().matchAll(/<dt>(.*?)<\/dt>(.*?)<\/div>/g)].map(
      ([, name, rest = '']) => [name, ...words(rest)],
    );
    expect(numbers).toEqual([
      ['Waiting for you', '3', 'A change, a question and a failed check'],
      ['Open tasks', '4', ' of 40', '1 added today'],
      ['Changes this week', '2', 'Each with a pull request'],
      ['Tasks for Forge today', '2', 'Task 15 is next'],
    ]);
  });

  it('lists what waits, the most important first, each row with its way to the task', () => {
    expect(rows(part(drawn(), 'Waiting for you'))).toEqual([
      ['#/p/thing/tasks/9', 'Title 9', 'Task 9, pull request 12', 'Change to review', 'Forge'],
      ['#/p/thing/tasks/12', 'Title 12', 'Task 12', 'Question for you', 'Helm'],
      [
        '#/p/thing/tasks/7',
        'Title 7',
        'Task 7, the check &quot;test&quot;',
        'Check failed',
        'Forge',
      ],
    ]);
  });

  it('keeps the daily recap with activity, after the decisions and agent controls', () => {
    const html = drawn();
    const activity = part(html, 'Latest activity');
    expect(activity).toContain('Last 24 hours: 1 pull request opened.');
    expect(html.indexOf(activity)).toBeGreaterThan(html.indexOf(part(html, 'Waiting for you')));
    expect(html.indexOf(activity)).toBeGreaterThan(html.indexOf(part(html, 'Agents')));
    expect(drawn({ log: [] })).not.toContain('Last 24 hours');
  });

  it('names a single draft recipient just once in the review queue', () => {
    const html = drawn({ signal: { drafts: [{ id: 1, name: 'Maya', site: 'maya.example' }] } });
    const waiting = part(html, 'Outreach');
    expect(part(html, 'Waiting for you')).not.toContain('Maya');
    expect(waiting).toContain('href="#/p/thing/drafts"');
    expect(waiting.match(/Maya/g)).toHaveLength(1);
  });

  it('includes waiting Signal drafts, proposals, and the 24-hour digest on Overview', () => {
    const html = drawn({
      board: {
        tasks: [
          task(20, { agent: 'growth', auto: false, outside: { able: true } }),
          task(21, { priority: 'p1', auto: false }),
        ],
        limits: { open: 40, run: 5 },
      },
      signal: {
        drafts: [
          { id: 1, name: 'Maya', site: 'maya.example' },
          { id: 2, name: '', site: 'blog.example' },
        ],
      },
    });
    expect(part(html, 'Waiting for you')).toContain('Needs approval');
    expect(part(html, 'Waiting for you')).toContain('Task 20 · Review to approve');
    expect(part(html, 'Waiting for you')).toContain('href="#/p/thing/tasks/20"');
    expect(part(html, 'Waiting for you')).toContain('Needs you');
    expect(part(html, 'Outreach')).toContain('2 outreach drafts ready to review');
    expect(part(html, 'Outreach')).toContain('href="#/p/thing/drafts"');
    expect(html).toContain('Last 24 hours: 1 pull request opened.');
  });

  it('has a row for each of the five and for each agent of the user, with role subtitles', () => {
    expect(rows(part(drawn(), 'Agents'))).toEqual([
      ['#/p/thing/agents/helm', 'Helm', 'Team lead', 'Looks again in 6 minutes'],
      ['#/p/thing/agents/radar', 'Radar', 'QA &amp; security', 'Failed yesterday'],
      ['#/p/thing/agents/forge', 'Forge', 'Code &amp; PRs', 'Task 14', 'Working'],
      ['#/p/thing/agents/beacon', 'Beacon', 'SEO &amp; content', 'Did not run yet'],
      ['#/p/thing/agents/signal', 'Signal', 'Outreach', 'Did not run yet'],
      ['#/p/thing/agents/2', 'Issue &lt;reader&gt;', 'Did not run yet'],
    ]);
  });

  it('shows inline autopilot switches and a Pause autopilot button in the Agents panel', () => {
    const html = renderToStaticMarkup(
      <OverviewScreen
        desk={{ project: repo, acts: { turn: () => {} } } as unknown as Desk}
        state={
          {
            facts: {
              ...facts,
              helm: {
                ...facts.helm,
                radar: { on: true },
                beacon: { on: false },
                signal: { on: false },
              },
            },
            doing: {},
            said: {},
            posted: {},
          } as unknown as State
        }
        ai={{ models: {}, claude: { ready: true } } as unknown as AiState}
      />,
    );
    const panel = part(html, 'Agents');
    expect(panel).toContain('Pause autopilot');
    expect(panel).toContain('aria-label="Autopilot for Helm"');
    expect(panel).toContain('aria-label="Autopilot for Radar"');
    expect(panel).toContain('aria-label="Autopilot for Forge"');
    expect(panel).toContain('aria-label="Autopilot for Beacon"');
    expect(panel).toContain('aria-label="Autopilot for Signal"');
  });

  it('shows the three newest lines of the log, and the way to all of them', () => {
    const html = part(drawn(), 'Latest activity');
    expect(rows(html)).toEqual([
      ['#/p/thing/tasks/14', '13:40', 'Forge', 'Started task 14.'],
      ['#/p/thing/tasks/9', '12:00', 'Forge', 'Opened pull request 12.'],
      [null, 'Yesterday', 'Radar', 'The run failed.'],
    ]);
    expect(html).toContain('<a class="foot" href="#/p/thing/activity">Show all activity</a>');
  });

  it('draws the pushes of the last 14 days', () => {
    const html = part(drawn(), 'Changes pushed');
    expect(html).toContain('12 to 25 December');
    expect(html).toContain(
      '3 changes pushed from 12 to 25 December: 1 on 16 December, 1 on 23 December, 1 on 25 December',
    );
  });

  it('says in one line of each list that it is empty', () => {
    const html = drawn({ board: { tasks: [], limits: { open: 40, run: 5 } }, log: [] });
    expect(part(html, 'Waiting for you')).toContain(
      'No tasks or drafts to review. Pull request status is unknown.',
    );
    expect(part(html, 'Changes pushed')).toContain('No change was pushed in the last 14 days.');
    expect(part(html, 'Latest activity')).toContain('The agents did nothing in this project yet.');
    expect(html).not.toContain('Show all activity');
  });

  it('shows nothing of the changes of a website without a repo', () => {
    const html = drawn({}, {}, { ...repo, repo: null, site: 'https://thing.example/' });
    expect(html).not.toContain('Changes this week');
    expect(html).not.toContain('Tasks for Forge today');
    expect(html).not.toContain('Changes pushed');
    expect(html).toContain('No repo to work on');
  });

  it('claims nothing before the app answered, and says why it did not', () => {
    const unknown = { board: null, helm: null, log: null, profile: null };
    const html = drawn(unknown);
    expect(html).toContain('Today</h1>');
    expect(html).not.toContain('Nothing waits');
    expect(html).not.toContain('did nothing');
    expect(html).not.toContain('Read the project');
    expect(html).not.toContain('Did not run yet');
    expect(drawn({ board: null, helm: null }, { said: { radar: 'It broke.' } })).toContain(
      '<p class="note problem">It broke.</p>',
    );
  });
});

describe('OverviewScreen in the first run of a new project', () => {
  const run = (first: object) => ({ helm: { ...facts.helm, first } });
  const owed = { profile: { found: null, starts: true } };
  const titles = (html: string) =>
    [...html.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map(([, one]) => one);

  it('shows the steps and nothing else while the project is read', () => {
    const html = drawn(
      { ...owed, ...run({ now: 'reading', read: false }), forge: { task: null, step: null } },
      { doing: { read: 'read' } },
    );
    expect(titles(html)).toEqual(['First run']);
    expect(html).toContain('Your repository and AI tool are enough');
    expect(rows(html)).toEqual([
      [null, 'Reading', 'An AI reads the files of the repo.', 'Working'],
      [null, 'Radar', 'Looks at the product and adds what is worth doing as tasks.', 'Next'],
      [
        null,
        'Beacon',
        'Finds search improvements and pages that are missing, and adds them as tasks.',
        'Next',
      ],
      [
        ...[null, 'Signal', 'Finds people who are worth an email and writes a draft for each.'],
        'Next',
      ],
      [...[null, 'Forge', 'Changes the code for one task on a branch of its own.'], 'Next'],
    ]);
    expect(html).not.toContain('<button');
    // Also in the moment before the app was asked again.
    expect(titles(drawn(owed, { doing: { read: 'read' } }))).toEqual(['First run']);
  });

  it('shows what each came to above the overview, in place of the list of the agents', () => {
    const html = drawn(
      run({
        ...{ now: 'signal', read: true },
        radar: { ok: true, at: at(25, '13:30'), by: 'claude', added: 1, summary: '' },
        beacon: { ok: false, at: at(25, '13:35'), why: 'later', detail: 'out of <quota>' },
      }),
    );
    expect(titles(html)).toEqual([
      'First run',
      'Waiting for you',
      'Changes pushed',
      'Latest activity',
    ]);
    expect(rows(part(html, 'First run')).map(([, ...cells]) => cells)).toEqual([
      ['Reading', 'An AI reads the files of the repo.', 'Done'],
      ['Radar', 'Added 1 task.', 'Done'],
      ['Beacon', expect.stringContaining('out of &lt;quota&gt;'), 'Failed'],
      ['Signal', 'Finds people who are worth an email and writes a draft for each.', 'Working'],
      ['Forge', 'Works on task 14. An AI changes the code.', 'Working'],
    ]);
    // The words about all of them come before the first step, or they would seem to be of the last.
    expect(html.indexOf('Each step can take')).toBeLessThan(html.indexOf('>Reading<'));
    expect(html).toContain('class="badge violet">Working<');
    expect(html).toContain('class="badge amber">');
  });

  it('shows auto-deploy and the pause control during the first round', () => {
    const html = drawn(
      { ...run({ now: 'radar', read: true }), release: { on: true, url: 'https://example.com/' } },
      {},
      repo,
      {},
      {},
      { turn: () => {} },
    );
    expect(html).toContain('Pause autopilot');
    expect(html).toContain('Auto-deploy is on');
    expect(html).toContain('main branch');
    expect(html).not.toContain('waits for your answer');
    expect(html).not.toContain('You decide whether Forge');
    expect(drawn(run({ now: 'radar', read: true }))).not.toContain('Auto-deploy is on');
  });

  it('says under those words that an agent was left out, and shows no step for it', () => {
    const agents = [
      { id: 'board', name: 'Radar', fits: true },
      { id: 'outreach', name: 'Signal', fits: false },
    ];
    const { helm } = run({ now: 'radar', read: true });
    const switches = { radar: { on: true }, signal: { on: false } };
    const html = drawn({
      profile: { found: { about: '', agents } },
      helm: { ...helm, ...switches },
    });

    const panel = part(html, 'First run');
    expect(panel).toContain('This round skips Signal.');
    expect(rows(panel).map(([, who]) => who)).toEqual(['Reading', 'Radar', 'Beacon', 'Forge']);
    expect(panel).not.toContain('does not suggest');
    expect(drawn(run({ now: 'radar', read: true }))).not.toContain('This round skips');
  });

  it('stays while the owner is asked about Forge, with what each came to', () => {
    const { helm } = run({
      ...{ now: null, read: true, over: true, beacon: null, signal: null },
      radar: { ok: true, at: at(25, '13:30'), by: 'claude', added: 1, summary: '' },
    });
    const html = drawn({
      forge: { task: null, step: null },
      helm: { ...helm, asks: true, forge: { ...helm.forge, on: false } },
    });

    const panel = part(html, 'First run');
    expect(panel).toContain('The agents that find work are done. Forge waits for your answer.');
    expect(panel).toContain('class="badge blue">Waits for you<');
    expect(rows(panel).map(([, who, , state]) => [who, state])).toEqual([
      ['Reading', 'Done'],
      ['Radar', 'Done'],
      ['Beacon', 'Skipped'],
      ['Signal', 'Skipped'],
      ['Forge', 'Waits for you'],
    ]);
  });

  it('gives way to the reason when the reading failed, with the button for the next one', () => {
    const html = drawn(
      { ...owed, ...run({ now: 'reading', read: false }) },
      { said: { read: 'GitHub said no.' } },
    );
    expect(titles(html)).toEqual(['GritShip has not read this project yet']);
    expect(html).toContain('<p class="note problem">GitHub said no.</p>');
    expect(html).toContain('>Read the project<');
    expect(html).toContain('Helm starts the agents automatically');
  });
});

describe('OverviewScreen of a project that was not read', () => {
  const unread = { profile: { found: null } };
  const button = (html: string) =>
    /<button[^>]*class="button primary".*?<\/button>/.exec(html)?.[0];

  it('says what a reading does and what is read, and has the button that starts it', () => {
    const html = drawn(unread);
    expect(html).toContain('>GritShip has not read this project yet</h2>');
    expect(html).toContain('an AI reads its files');
    expect(html.replace(/<wbr\/?>/g, '')).toContain('<dd>o/thing</dd>');
    expect(button(html)).toContain('>Read the project<');
    expect(button(html)).not.toContain('disabled');
    expect(html).not.toContain('Add task');
    expect(html).not.toContain('Latest activity');
  });

  it('locks the button while the project is read, and while no AI could read it', () => {
    const reads = drawn(unread, { doing: { read: 'read' } });
    expect(reads).toContain('Reading the project.');
    expect(button(reads)).toContain('disabled=""');
    expect(button(reads)).toContain('>Reading…<');

    const none = drawn(unread, {}, repo, { models: null });
    expect(none).toContain('No AI tool is ready.');
    expect(button(none)).toContain('disabled=""');
  });

  it('links to the missing tool when a saved website cannot start its first scan', () => {
    const html = drawn(
      unread,
      {},
      { ...repo, repo: null, site: 'https://example.com' },
      { claude: { ready: false } },
    );
    expect(html).toContain('href="#/tools">Connect Claude Code</a>');
    expect(button(html)).toContain('disabled=""');
  });

  it('says why a reading failed, and lets the user try again', () => {
    const html = drawn(unread, { said: { read: 'GitHub said no.' } });
    expect(html).toContain('<p class="note problem">GitHub said no.</p>');
    expect(button(html)).not.toContain('disabled');
    // Also when the app could not even say whether it was read.
    const blind = drawn({ profile: null }, { said: { read: 'No.' } });
    expect(button(blind)).not.toContain('disabled');
    expect(blind).not.toContain('has not read');
  });
});
