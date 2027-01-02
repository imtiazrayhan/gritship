// The screen of Helm, as text without a window. What the sentences say is tested in steering.test.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry } from '../../shared/activity';
import type { Round, Saving } from '../../shared/helm';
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
import { HelmScreen } from './HelmScreen';
import { duty, NO_ROUND, queue, rhythm } from './steering';

beforeEach(() => vi.useFakeTimers({ now: NOW }));
afterEach(() => vi.useRealTimers());

const drawn = (...what: Parameters<typeof screen>) =>
  renderToStaticMarkup(<HelmScreen {...screen(...what)} />);

const round = (when: string, more: Partial<Round> = {}): Round => ({
  at: when,
  heard: null,
  radar: null,
  beacon: null,
  signal: null,
  agents: [],
  forge: null,
  ...more,
});
const answer = (id: number, when: string): Entry => ({
  did: 'answered',
  who: 'helm',
  at: when,
  task: id,
  asks: false,
  changed: true,
});
const board = { ...screen().state.facts.board!, tasks: [task(9), task(12), task(14)] };

describe('the screen of Helm', () => {
  it('links a one-time investigation to the overview', () => {
    const one = {
      goal: 'Open docs',
      task: 9,
      phase: 'review' as const,
      used: 5,
      limit: 6,
      detail: '',
    };
    expect(drawn({ helm: { ...helm, one, on: false } })).toContain(
      'href="#/p/thing">View result in Today',
    );
  });

  it('shows the drain and permits an explicit choice of one, two or three changes', () => {
    const html = drawn({ helm: { ...helm, capacity: { used: 9, limit: 1 } } });
    expect(html).toContain('9 unfinished changes');
    expect(html).toContain('Discovery and new assignments are paused');
    expect(html).toContain('Unfinished change limit');
    expect(html).toContain('<option value="3">3</option>');
  });
  it('keeps the reasons for a feature decision with links to its discussion and tasks', () => {
    const feature = {
      title: 'Team invitations',
      id: 'a',
      chat: 7,
      at: at('13:03'),
      tasks: [9, 12],
      scope: 'One invite at a time.',
      why: 'Teams need to share access.',
      acceptance: 'An invite can be accepted once.',
    };
    const html = drawn({
      board: {
        ...board,
        features: [feature, { ...feature, id: 'b', tasks: [], title: 'Bulk invitations' }],
      },
      chats: {
        ...screen().state.facts.chats!,
        chats: [
          {
            id: 7,
            who: 'helm',
            answering: false,
            messages: [
              {
                by: 'agent',
                at: at('13:02'),
                text: 'Review it.',
                proposal: { ...feature, tasks: [] },
              },
            ],
          },
        ],
      },
    });
    expect(html).toContain('Feature decisions');
    expect(html).toContain('Approved');
    expect(html).toContain('Declined');
    expect(html).toContain(feature.why);
    expect(html).toContain('href="#/p/thing/chats/7"');
    expect(html).toContain('href="#/p/thing/tasks/12"');
    expect(html.indexOf('Bulk invitations')).toBeLessThan(html.indexOf('Team invitations'));
  });

  it('has the three numbers of Helm', () => {
    expect(numbers(drawn({ helm: { ...helm, waits: [12, 9] } }))).toEqual([
      ['Next look', 'In 4 minutes', 'Every 5 minutes'],
      ['Tasks for Forge today', '2', 'Task 3 is next'],
      ['Comments to answer', '2', 'On tasks 9 and 12'],
    ]);
  });

  it('names no time for the next look while the Mac holds it back, and says what Helm waits for', () => {
    const html = drawn({ helm: { ...helm, strain: 'battery' } });

    expect(numbers(html)[0]).toEqual([
      'Next look',
      'Later',
      'Helm waits until the Mac is plugged in',
    ]);
  });

  it('says until when Helm rests in the quiet hours, also while the Mac holds it back', () => {
    const quiet = { from: '22:00', to: '07:00' };
    const html = drawn({ helm: { ...helm, quiet, rests: true, strain: 'battery' } });

    expect(numbers(html)[0]).toEqual(['Next look', 'At 07:00', 'Quiet hours']);
  });

  it('says when Helm goes on after a weekly limit, or which part of its work waits for one', () => {
    const now = new Date();
    const later = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2, 9);
    const day = later.toLocaleDateString('en-GB', { weekday: 'long' });
    const saves: Saving = {
      plans: [{ tool: 'claude', used: 87 }],
      until: later.toISOString(),
    };
    const used = "Claude's weekly limit is 87% used";
    const forge = { ...helm.forge, saves };

    const all = drawn({ helm: { ...helm, forge, saves } });
    expect(numbers(all).slice(0, 2)).toEqual([
      ['Next look', day, used],
      ['Tasks for Forge today', '2', 'Helm waits for the weekly limit'],
    ]);
    // Once is enough.
    expect(whole(all).split(used)).toHaveLength(2);
    const open = drawn({ helm: { ...helm, saves: { ...saves, until: null } } });
    expect(numbers(open)[0]?.[1]).toBe('Later');

    const some = drawn({ helm: { ...helm, forge } });
    expect(numbers(some)[0]).toEqual(['Next look', 'In 4 minutes', 'Every 5 minutes']);
    expect(seen(some)).toContain(`${used}. Helm gives Forge no task before ${day} at 09:00.`);
  });

  it('counts no task for Forge where there is no repo, and no next look while Helm is off', () => {
    const off = { helm: { ...helm, on: false, looks: null } };

    expect(numbers(drawn(off, { project: website }))).toEqual([
      ['Next look', 'Off', 'Only when you have it look'],
      ['Comments to answer', '0', 'No task waits for Helm'],
    ]);
  });

  it('has the switch of Helm, with one line in the open and the long words folded away', () => {
    const html = drawn();

    expect(switches(html)).toEqual([
      ['Helm works by itself for this project', true],
      ['Helm has quiet hours for this project', false],
    ]);
    expect(seen(html)).toContain('Helm looks at the project every 5 minutes while GritShip runs.');
    for (const text of [
      duty(helm.pace),
      rhythm(true, helm.pace, true, ['Beacon']),
      queue(0, helm.pace),
    ]) {
      expect(whole(html)).toContain(text);
      expect(seen(html)).not.toContain(text);
    }
  });

  it('has the two times of the quiet hours, which can be changed while the switch is on', () => {
    const fields = (html: string) => html.match(/<input[^>]*type="time"[^>]*>/g) ?? [];
    const off = fields(drawn());
    const on = fields(drawn({ helm: { ...helm, quiet: { from: '23:30', to: '06:15' } } }));

    expect(off.map((one) => one.includes('disabled'))).toEqual([true, true]);
    expect(on.map((one) => /value="([^"]*)"/.exec(one)?.[1])).toEqual(['23:30', '06:15']);
    expect(on.some((one) => one.includes('disabled'))).toBe(false);
  });

  it('has each round in one line that opens to the whole of it and to its tasks', () => {
    const rounds = [
      round(at('13:40'), { forge: { ok: true, task: 14, end: 'later' } }),
      round(at('13:21', 24), { heard: { ok: true, by: 'claude', settled: 2, added: 0 } }),
    ];
    const log = [answer(9, at('13:20', 24)), answer(12, at('13:19', 24))];
    const html = drawn({ helm: { ...helm, rounds }, board, log });
    const [first = '', second = ''] = html.split('<li ').slice(1);

    expect(seen(first)).toMatch(/13:40\s+Gave Forge task 14\.\s+Something failed/);
    expect(whole(first)).toContain('Helm gave Forge the task "The title of 14".');
    expect(first).toContain('href="#/p/thing/tasks/14"');
    expect(seen(second)).toMatch(/Yesterday\s+Answered you on tasks 9 and 12\./);
    expect(seen(second)).not.toContain('Something failed');
    expect(second).toContain('href="#/p/thing/tasks/9"');
    expect(second).toContain('href="#/p/thing/tasks/12"');
    expect(html).not.toContain(NO_ROUND);
  });

  it('shows five rounds and counts the rest, and says in a line that there is none', () => {
    const rounds = Array.from({ length: 7 }, (_, n) =>
      round(at(`12:0${7 - n}`), { forge: { ok: true, task: 9, end: 'pushed' } }),
    );
    const html = drawn({ helm: { ...helm, rounds }, board });

    expect(html.split('<li ')).toHaveLength(6);
    expect(html).toContain('>Show 2 more</button>');
    expect(seen(drawn())).toContain(NO_ROUND);
  });

  it('has a filled button that is off while something is in its way, and says what', () => {
    expect(filled(drawn())).toEqual([['Run Helm check-in', true]]);
    expect(filled(drawn({}, { doing: { read: 'read' } }))).toEqual([['Run Helm check-in', false]]);

    const none = drawn({}, { ai: { models: null } });
    expect(filled(none)).toEqual([['Run Helm check-in', false]]);
    expect(seen(none)).toContain('No AI tool is ready.');

    const busy = drawn({}, { doing: { helm: 'look' } });
    expect(filled(busy)).toEqual([['Helm is at work…', false]]);
    expect(seen(busy)).toContain('Helm is at work. This can take a few minutes');
  });

  it('says what a look came to, and why nothing is known', () => {
    const helms = { text: 'Helm looked.', problem: false };
    expect(drawn({}, { said: { helm: helms } })).toContain('<p class="note">Helm looked.</p>');

    const html = drawn(unknown, { said: { radar: 'That did not work.' } });
    expect(html).toContain('<p class="note problem">That did not work.</p>');
    expect(html).toContain('Helm</h1>');
  });
});

it('distinguishes local delivery, measured usage and unknown first checks', () => {
  const performance = {
    accepted: 3,
    decided: 4,
    attempts: 5,
    passedFirst: 0,
    firstChecks: 0,
    repeated: 1,
    landed: 3,
    deployed: 1,
    demonstrated: 1,
    rollbacks: 1,
    releases: 2,
    comments: 4,
    weekly: { landed: 2, runs: 6, tokens: 4500 },
    models: [{ worker: 'forge' as const, model: 'codex', clean: 5, total: 7 }],
  };
  const html = drawn({ helm: { ...helm, performance } });
  expect(html).toContain('Agent performance');
  expect(html).toContain('3 verified');
  expect(html).toContain('First checks passed</dt><dd>—');
  expect(html).toContain('2,250 reported tokens per verified completion');
  expect(html).toContain('Forge · codex');
  expect(html).toContain('5 of 7 · 71%');
  const delivery = { merged: 2, direct: 2, demonstrated: 3 };
  const current = drawn({ helm: { ...helm, performance: { ...performance, delivery } } });
  expect(current).toContain('4 reached the default branch');
  expect(current).toContain('2 merged PRs · 2 direct pushes');
  expect(current).toContain('Behavior checks passed</dt><dd>3 of 4 · 75%');
  expect(current).toContain('No product follow-ups recorded');
  expect(current).toContain('href="#/p/thing/settings?tab=metrics"');
  expect(
    drawn({ helm: { ...helm, performance: { ...performance, weekly: { landed: 0 } } } }),
  ).toContain('estimate needs both');
});

it('counts all Signal drafts and recorded outcomes and flags unavailable outreach data', () => {
  const draft = {
    kind: 'partner' as const,
    site: 'example.org',
    name: '',
    email: 'info@example.org',
    page: 'https://example.org',
    why: '',
    subject: '',
    body: '',
    added: at('10:00'),
    by: 'claude' as const,
  };
  const closed = { at: at('12:00'), as: 'sent' as const };
  const signal = {
    running: false,
    last: null,
    room: 2,
    limits: { day: 4, waiting: 3 },
    readable: true,
    drafts: [
      { ...draft, id: 1, closed },
      { ...draft, id: 2, closed },
      { ...draft, id: 3 },
      { ...draft, id: 4, closed: { ...closed, as: 'dismissed' as const } },
    ],
    outreach: {
      days: 7,
      blocked: [],
      contacts: {
        1: { replied: true as const, outcome: 'successful' as const },
        2: { bounced: true as const },
      },
    },
  };
  const html = drawn({ signal });
  expect(html).toContain('2 of 4 drafts marked sent · 1 pending · 1 dismissed');
  expect(html).toContain('Replies</dt><dd>1 of 2 · 50%');
  expect(html).toContain('Positive replies</dt><dd>1');
  expect(html).toContain('Partnerships</dt><dd>1');
  expect(html).toContain('Bounces</dt><dd>1');
  const unknown = drawn({
    signal: { ...signal, outreach: { ...signal.outreach, unreadable: true } },
  });
  expect(unknown).toContain('Outreach results unavailable');
  expect(unknown).not.toContain('Positive replies');
});
