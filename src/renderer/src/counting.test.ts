import { describe, expect, it } from 'vitest';
import type { Ended, Entry, Ranged } from '../../shared/activity';
import type { Checks, Forged, Ran, Released, Review, Task } from '../../shared/board';
import {
  changes,
  chart,
  filed,
  pushes,
  runsOf,
  standing,
  steps,
  totalWaiting,
  waitingDecisions,
  waitingDrafts,
  waitsForYou,
  week,
  written,
} from './counting';
import type { Facts } from './desk';
import { stopped as stoppedSummary } from './running';

/** A moment by the clock of this Mac, in December 2026. The 25th is a Friday. */
const at = (day: number, clock = '12:00') =>
  new Date(2026, 11, day, ...(clock.split(':').map(Number) as [number, number])).toISOString();
const now = new Date(at(25, '13:41'));

const task = (id: number, more: Partial<Task> = {}) =>
  ({ id, title: `Task ${id}`, priority: 'p2', by: 'claude', added: at(1), ...more }) as Task;
const passed = { ran: true, at: at(20), steps: [{ name: 'test', ok: true }], left: [] } as never;
const broken = { ran: true, at: at(20), steps: [{ name: 'test', ok: false }], left: [] } as never;
/** The test fails on the repo without the change too. */
const aside = {
  ran: true,
  at: at(20),
  steps: [
    { name: 'lint', ok: true },
    { name: 'test', ok: false, alone: true },
  ],
  left: [],
} as never;
const made = (more: Partial<Extract<Forged, { ok: true }>> = {}): Forged => ({
  ok: true,
  at: at(20),
  by: 'claude',
  branch: 'b',
  folder: 'f',
  files: [{ path: 'a.ts', added: 1, removed: 0 }],
  more: 0,
  checks: passed,
  ...more,
});
const stopped = (why: 'later' | 'blocked'): Forged => ({
  ok: false,
  at: at(20),
  why,
  detail: null,
});
const live = (more: Partial<Extract<Released, { ok: true }>> = {}): Released => ({
  ok: true,
  at: at(20),
  commit: 'c',
  base: 'main',
  url: 'https://thing.example/',
  test: 'held',
  ...more,
});
const facts = (tasks: Task[], more: Partial<Facts> = {}) =>
  ({
    board: { tasks },
    helm: { waits: [] },
    forge: { task: null, step: null },
    log: [],
    ...more,
  }) as unknown as Facts;

describe('standing', () => {
  const none = facts([]);

  it('is nothing for a task on which nothing is out of the usual', () => {
    expect(standing(task(1), none)).toBeNull();
    // No AI was there for it, and Helm gives it again.
    expect(standing(task(1, { forged: stopped('later') }), none)).toBeNull();
    expect(standing(task(1, { forged: made({ released: live() }) }), none)).toBeNull();
  });

  it('counts the exact PR that Sentinel can advance as work until a real owner decision is needed', () => {
    const head = 'a'.repeat(40);
    const one = task(1, {
      auto: true,
      forged: made({
        opened: { ok: true, at: at(20), number: 12 },
        pushed: { ok: true, at: at(20), commit: head, base: 'main' },
      }),
    });
    const work = [{ id: 1, added: one.added, at: at(20), number: 12, head, action: 'fix' }];
    const now = facts([one], { helm: { waits: [], sentinel: { work } } as never });
    expect(standing(one, now)).toMatchObject({ kind: 'works', text: 'PR repair queued' });
    work[0]!.action = 'review';
    expect(standing(one, now)).toMatchObject({ kind: 'works', text: 'Sentinel review queued' });
    expect(waitsForYou(now)).toEqual([]);
    work[0]!.action = 'retry';
    expect(standing(one, now)).toMatchObject({ kind: 'works', text: 'Sentinel will retry' });
    work[0]!.action = 'close';
    expect(standing(one, now)).toMatchObject({ kind: 'works', text: 'PR closing queued' });
    work[0]!.action = 'fix';
    expect(totalWaiting(now)).toBe(0);
    expect(
      standing({ ...one, notes: [{ at: at(21), by: 'helm', text: 'Which?', asks: true }] }, now)
        ?.kind,
    ).toBe('question');
    expect(standing({ ...one, approval: true }, now)?.kind).not.toBe('works');
    // In full autonomy Sentinel works on the PR of a page that Beacon found by a search, and on no
    // other one that strangers had a part in.
    const page = { ...one, agent: 'growth', kind: 'content', outside: { able: true } } as const;
    expect(standing(page, now)).toMatchObject({ kind: 'works', text: 'PR repair queued' });
    for (const more of [
      { agent: undefined },
      { kind: 'code' },
      { outside: { able: false } },
    ] as const)
      expect(standing({ ...page, ...more }, now)?.kind).not.toBe('works');
    work[0]!.head = 'b'.repeat(40);
    expect(totalWaiting(now)).toBe(1);
    expect(standing(one, none)?.kind).toBe('change');
  });

  it('waits for the owner with an open PR that changes the database', () => {
    const head = 'a'.repeat(40);
    const one = task(1, {
      auto: true,
      forged: made({
        held: [
          {
            stops: 'release',
            said: 'It changes the database, in schema.sql. An undo of the release does not undo that.',
          },
        ],
        opened: { ok: true, at: at(20), number: 12 },
        pushed: { ok: true, at: at(20), commit: head, base: 'main' },
      }),
    });
    // Sentinel leaves a PR for the owner out of its work.
    const now = facts([one], { helm: { waits: [], sentinel: { work: [] } } as never });
    expect(standing(one, now)).toEqual({ kind: 'change', text: 'Change to review', tone: 'blue' });
    expect(waitsForYou(now)).toEqual([one]);
    expect(totalWaiting(now)).toBe(1);
  });

  it('keeps repairs on the board without counting them as owner approvals', () => {
    const one = task(1, { forged: made({ checks: broken }) });
    const two = task(2, { auto: true, approval: true });
    const now = facts([one, two], { helm: { waits: [], retries: [1] } as never });
    expect(standing(one, now)?.text).toBe('Retry scheduled');
    expect(waitsForYou(now)).toEqual([two]);
    expect(standing(two, now)?.kind).toBe('approval');
  });

  it('says what a task waits for, or what failed', () => {
    const asks = [{ at: at(20), text: 'Which?', by: 'helm' as const, asks: true as const }];
    const of = (more: Partial<Task>) => standing(task(1, more), none);

    expect(of({ notes: asks })).toEqual({
      kind: 'question',
      text: 'Question for you',
      tone: 'blue',
    });
    expect(of({ forged: made({ checks: broken }) })).toEqual({
      kind: 'check',
      text: 'Check failed',
      tone: 'amber',
    });
    const undone = { kind: 'release', text: 'Release failed', tone: 'amber' };
    expect(of({ forged: made({ released: live({ test: 'broke' }) }) })).toEqual(undone);
    const unrun = {
      script: 'smoke',
      end: { ran: false, why: 'none', at: at(21), detail: null },
    } as const;
    expect(
      of({ forged: made({ released: live({ expectsTrial: true, trial: unrun }) }) })?.text,
    ).toBe('Live check did not run');
    expect(
      of({ forged: made({ released: live({ test: null, seen: { up: false, at: at(21) } }) }) })
        ?.text,
    ).toBe('Site unavailable');
    const trial = { script: 'test:live', end: broken as Checks };
    expect(of({ forged: made({ released: live({ trial }) }) })).toEqual(undone);
    expect(of({ forged: made() })).toEqual({
      kind: 'change',
      text: 'Change to review',
      tone: 'blue',
    });
    const pull = { ok: true, at: at(20), number: 7 } as const;
    expect(of({ forged: made({ opened: pull }) })?.text).toBe('Change to review');
    const shut = { ...pull, end: { as: 'closed', at: at(21) } } as const;
    expect(of({ forged: made({ opened: shut }) })).toEqual({
      kind: 'change',
      text: 'Pull request closed',
      tone: 'blue',
    });
    // A check that fails on the repo without the change too is no failed check of the change.
    expect(of({ forged: made({ checks: aside }) })).toEqual({
      kind: 'change',
      text: 'Change to review',
      tone: 'blue',
    });
    expect(of({ forged: stopped('blocked') })).toEqual({
      kind: 'stopped',
      text: 'Forge stopped',
      tone: 'amber',
    });
    // Helm never takes such a task, so a try for which no AI was there leaves it with the user.
    expect(of({ outside: { able: true }, auto: false, forged: stopped('later') })?.kind).toBe(
      'approval',
    );
    expect(of({ outside: { able: true }, auto: false })).toEqual({
      kind: 'approval',
      text: 'Needs approval',
      tone: 'blue',
    });
    // In full autonomy Helm begins on a page that Beacon found by a search.
    const page = { agent: 'growth', outside: { able: true }, auto: true } as const;
    expect(of(page)).toBeNull();
    expect(of({ ...page, forged: stopped('later') })).toBeNull();
    expect(of({ priority: 'p1', auto: false })).toEqual({
      kind: 'owner',
      text: 'Needs you',
      tone: 'blue',
    });
    // User-added tasks wait for Helm, not the "Needs you" agent badge.
    expect(of({ priority: 'p1', auto: false, by: 'you' })).toBeNull();
  });

  it('says that a task is set aside, and that nothing waits for the user, until the user writes under it', () => {
    const stuck = { at: at(20), said: 'The test check failed.', aside: true as const };
    const held = [{ stops: 'release' as const, said: 'It needs a test.' }];
    for (const forged of [stopped('blocked'), made({ checks: broken }), made({ held })]) {
      const one = task(1, { priority: 'p1', auto: true, forged, stuck });
      const earlier = { at: at(19), text: 'Use the local font.' };
      const now = facts([one]);

      expect(standing(one, now)).toEqual({ kind: 'aside', text: 'Set aside', tone: 'grey' });
      expect(standing({ ...one, notes: [earlier] }, now)?.kind).toBe('aside');
      expect(waitsForYou(now)).toEqual([]);
      expect(waitingDecisions(now)).toEqual([]);
      expect(totalWaiting(now)).toBe(0);
      expect(standing(one, facts([one], { forge: { task: 1, step: 'code' } }))?.kind).toBe('works');

      // A comment after the mark, or work that somebody began after it, ends that.
      const usual = standing({ ...one, stuck: undefined }, now);
      expect(usual?.tone).not.toBe('grey');
      const notes = [{ at: at(21), text: 'Use the local font.' }];
      expect(standing({ ...one, notes }, now)).toEqual(usual);
      expect(standing({ ...one, forged: { ...forged, at: at(21) } }, now)).toEqual(usual);
      // So does a mark after which one more attempt follows.
      expect(standing({ ...one, stuck: { ...stuck, aside: undefined } }, now)).toEqual(usual);
    }
  });

  it('keeps a release waiting when its required live script could not run', () => {
    const commit = 'a'.repeat(40);
    const tried = (end: Checks | null, revision: string | null = commit) => {
      const released = live({
        commit,
        deployment: { at: at(20), revision },
        expectsTrial: true,
        trial: { script: 'test:live', end },
      });
      return task(1, { forged: made({ released }) });
    };
    const install: Checks = { ran: false, at: at(20), why: 'install', detail: null };
    for (const revision of [commit, null, 'b'.repeat(40)]) {
      const unrun = tried(install, revision);
      expect(waitsForYou(facts([unrun]))).toEqual([unrun]);
      expect(standing(unrun, none)).toEqual({
        kind: 'trial',
        text: 'Live check not run',
        tone: 'amber',
      });
      expect(steps(unrun, none.forge, null)[4]).toMatchObject({
        text: 'Live check not run',
        state: 'bad',
      });
      expect(stoppedSummary([unrun])).toBe('The live check did not run on task 1');
    }

    const different = tried(null, 'b'.repeat(40));
    expect(standing(different, none)?.text).toBe('Check deployment');
    expect(steps(different, none.forge, null)[4]?.text).toBe('Different build');
    const unknown = tried(passed, null);
    expect(standing(unknown, none)).toBeNull();
    expect(steps(unknown, none.forge, null)[4]?.text).toBe('Unconfirmed');

    expect(standing(tried(passed), none)).toBeNull();
    expect(waitsForYou(facts([tried(passed)]))).toEqual([]);
    expect(standing(tried(broken), none)?.text).toBe('Release failed');

    const active = facts([], { forge: { task: 1, step: 'trial' } });
    expect(standing(tried(null), active)?.kind).toBe('works');
    expect(steps(tried(null), active.forge, null)[4]?.text).toBe('Running');
  });

  it('names what goes on before all that was, and a question before a change', () => {
    const one = task(1, {
      forged: made(),
      notes: [{ at: at(20), text: 'Which?', by: 'helm', asks: true }],
    });

    expect(standing(one, facts([], { forge: { task: 1, step: 'code' } }))).toEqual({
      kind: 'works',
      text: 'Forge is working',
      tone: 'violet',
    });
    expect(standing(one, facts([], { forge: { task: 2, step: 'code' } }))?.kind).toBe('question');
    // The user answered, and Helm did not read it yet.
    expect(standing(one, facts([], { helm: { waits: [1] } as never }))?.kind).toBe('change');
  });

  it('is nothing for a closed task', () => {
    const closed = { at: at(21), as: 'done' } as const;
    expect(standing(task(1, { forged: made(), closed }), none)).toBeNull();
  });
});

describe('waitsForYou', () => {
  it('has the open tasks that wait for the user, the most important first', () => {
    const tasks = [
      task(1, { forged: made() }),
      task(2, { forged: made(), priority: 'p1' }),
      task(3),
      task(4, { forged: made() }),
      task(5, { forged: made(), closed: { at: at(21), as: 'done' } }),
    ];
    const known = facts(tasks, { forge: { task: 4, step: 'push' } });

    expect(waitsForYou(known).map(({ id }) => id)).toEqual([2, 1]);
    expect(waitsForYou({ ...known, board: null })).toEqual([]);
  });

  it('stops grouping stale failures under a repair once the default branch passes', () => {
    const pr = (number: number, checks: Checks) =>
      made({ checks, opened: { ok: true, at: at(20), number } });
    const tasks = [
      task(1, { forged: pr(12, aside) }),
      task(2, { forged: pr(13, aside) }),
      task(3, {
        repairs: {
          script: 'test',
          out: null,
          base: { at: at(21), commit: 'a'.repeat(40), passed: true },
        },
        forged: pr(14, passed),
      }),
    ];
    const decisions = waitingDecisions(facts(tasks));
    expect(decisions).toHaveLength(3);
    expect(decisions.every((d) => d.count === 0)).toBe(true);
    expect(decisions.find((d) => d.task.id === 3)?.stands.text).toContain('Default branch passed');
  });

  it('counts one shared repair decision while keeping each PR accessible in Tasks', () => {
    const pr = (number: number, checks: Checks) =>
      made({ checks, opened: { ok: true, at: at(20), number } });
    const tasks = [
      task(1, { forged: pr(12, aside) }),
      task(2, { forged: pr(13, aside) }),
      task(3, { repairs: { script: 'test', out: null }, forged: pr(14, passed) }),
    ];
    expect(waitsForYou(facts(tasks))).toHaveLength(3);
    expect(totalWaiting(facts(tasks))).toBe(1);
    expect(totalWaiting(facts(tasks.slice(0, 2)))).toBe(2);
    expect(
      totalWaiting(
        facts([
          ...tasks,
          task(4, {
            forged: pr(15, aside),
            notes: [{ at: at(21), by: 'helm', asks: true, text: 'Which link?' }],
          }),
        ]),
      ),
    ).toBe(2);
  });

  it('groups a multi-check wait only under a visible repair and keeps independent decisions', () => {
    const head = 'a'.repeat(40);
    const pr = (id: number) =>
      task(id, {
        auto: true,
        forged: made({
          pushed: { ok: true, at: at(20), commit: head, base: 'main' },
          opened: { ok: true, at: at(20), number: id },
          checks: {
            ran: true,
            at: at(20),
            steps: ['build', 'test'].map((name) => ({
              name,
              ok: false,
              alone: true as const,
              out: null,
              secs: 1,
            })),
            left: [],
          },
        }),
      });
    const first = pr(1),
      held = pr(2),
      parent = task(3, { repairs: { script: 'test', out: null }, forged: made() });
    const now = (tasks: Task[]) =>
      facts(tasks, {
        helm: {
          waits: [],
          sentinel: {
            mode: 'autonomous',
            work: [{ id: 1, number: 1, head, at: at(20), added: at(1), action: 'shared' }],
          },
        } as never,
      });
    expect(totalWaiting(now([first, held, parent]))).toBe(2);
    expect(totalWaiting(now([first, held]))).toBe(2);
    expect(
      totalWaiting(
        now([
          { ...first, notes: [{ at: at(21), by: 'helm', text: 'Choose?', asks: true }] },
          held,
          parent,
        ]),
      ),
    ).toBe(3);
  });

  it('counts one decision for shared preview failures only while both published revisions match', () => {
    const head = 'a'.repeat(40);
    const work = [1, 2].map((id) => ({
      id,
      number: id,
      head,
      at: at(20),
      added: at(id),
      action: 'shared',
      checks: ['build'],
    }));
    const tasks = work.map(({ id, added }) =>
      task(id, {
        auto: true,
        added,
        forged: made({
          checks: passed,
          pushed: { ok: true, at: at(20), commit: head, base: 'main' },
          opened: { ok: true, at: at(20), number: id },
        }),
      }),
    );
    const parent = task(3, { repairs: { script: 'build', out: null }, forged: made() });
    const now = facts([...tasks, parent], {
      helm: { waits: [], sentinel: { mode: 'autonomous', work } } as never,
    });
    expect(totalWaiting(now)).toBe(1);
    work[1]!.head = 'b'.repeat(40);
    expect(totalWaiting(now)).toBe(3);
  });

  it('counts uncertain delivery and pending Forge setup separately from routine outreach', () => {
    const known = facts([task(1, { outside: { able: true }, auto: false })], {
      helm: { waits: [], asks: true } as never,
      signal: {
        drafts: [
          { id: 1, name: 'Maya', site: 'a.example' },
          { id: 2, name: 'Bob', site: 'b.example', closed: { at: at(24), as: 'sent' } },
        ],
      } as never,
    });
    expect(waitingDrafts(known)).toHaveLength(1);
    expect(totalWaiting(known)).toBe(2);
    known.signal!.drafts[0]!.tried = { at: at(22) } as never;
    expect(totalWaiting(known)).toBe(3);
  });
});

describe('changes', () => {
  it('has each task with a change, the newest change first, also of a closed task', () => {
    const tasks = [
      task(1, { forged: made({ at: at(20) }), closed: { at: at(21), as: 'done' } }),
      task(2, { forged: made({ at: at(22) }) }),
      task(3, { forged: stopped('blocked') }),
      task(4),
    ];
    expect(changes(tasks).map(({ id }) => id)).toEqual([2, 1]);
  });
});

describe('the pushes', () => {
  const ended = (id: number, end: Ended['end'], when: string): Ended => ({
    did: 'ended',
    who: 'forge',
    at: when,
    task: id,
    end,
    failed: null,
    pull: null,
  });
  const push = (when: string) =>
    made({ pushed: { ok: true, at: when, commit: 'c', base: 'main' } });
  const midnight = (day: number) => new Date(2026, 11, day).getTime();

  it('are the ends of Forge that left a branch on GitHub', () => {
    const log = [
      ended(1, 'pushed', at(20)),
      ended(2, 'unreleased', at(20)),
      ended(3, 'released', at(20)),
      ended(4, 'broke', at(20)),
      ended(5, 'failing', at(20)),
      ended(6, 'waits', at(20)),
      ended(7, 'blocked', at(20)),
    ];
    expect(pushes([], log)).toEqual([1, 2, 3, 4, 5].map((id) => ({ task: id, day: midnight(20) })));
  });

  it('count one push once, also when its release ended after midnight', () => {
    const tasks = [task(1, { forged: push(at(20, '23:55')) }), task(2, { forged: push(at(21)) })];
    const log = [
      ended(1, 'released', at(21, '00:06')),
      ended(3, 'pushed', at(22, '09:00')),
      ended(3, 'pushed', at(22, '18:00')),
      // The user pushed this one with the button, after the work had ended.
      ended(2, 'waits', at(20)),
    ];
    expect(pushes(tasks, log)).toEqual([
      { task: 1, day: midnight(21) },
      { task: 3, day: midnight(22) },
      { task: 2, day: midnight(21) },
    ]);
  });

  it('are counted since Monday, and by the day for two weeks', () => {
    const all = [11, 12, 20, 21, 25, 25].map((day, n) => ({ task: n, day: midnight(day) }));

    expect(week(all, now)).toHaveLength(3);
    // A Sunday is the last day of its week.
    expect(week(all, new Date(at(20, '23:59')))).toHaveLength(1);

    const days = chart(all, now);
    expect(days).toHaveLength(14);
    expect(days[0]).toEqual({ day: midnight(12), count: 1 });
    expect(days.at(-1)).toEqual({ day: midnight(25), count: 2 });
    expect(days.reduce((sum, { count }) => sum + count, 0)).toBe(5);
  });
});

describe('the runs', () => {
  const ran = (who: Ranged['who'], when: string): Ranged => ({
    did: 'ran',
    who,
    at: when,
    ran: { ok: true, at: when, by: 'claude', added: 1, summary: '' } as Ran,
  });
  const log: Entry[] = [
    ran({ id: 2, name: 'New name' }, at(24)),
    ran('radar', at(23)),
    { did: 'sought', who: 'signal', at: at(22), ran: { ok: false } as never },
    ran({ id: 2, name: 'Old name' }, at(21)),
    ran({ id: 1, name: 'Other' }, at(20)),
    { did: 'began', who: 'forge', at: at(19), task: 1 },
  ];

  it('are found by the agent, one of the user by its number', () => {
    expect(runsOf(log, 'radar').map((one) => one.at)).toEqual([at(23)]);
    expect(runsOf(log, 'signal').map((one) => one.at)).toEqual([at(22)]);
    expect(runsOf(log, 2).map((one) => one.at)).toEqual([at(24), at(21)]);
    expect(runsOf(log, 'forge')).toEqual([]);
    expect(runsOf(null, 'radar')).toEqual([]);
  });

  it('know the tasks that they added, and no task of the user or of another agent', () => {
    const added = at(23);
    const tasks = [
      task(1, { added }),
      task(2, { added, by: 'you' }),
      task(3, { added, agent: 'growth' }),
      task(4, { added, agent: { id: 2, name: 'Old name' } }),
      task(5, { added: at(24) }),
    ];
    const of = (who: Ranged['who']) => filed(tasks, ran(who, added)).map(({ id }) => id);

    expect(of('radar')).toEqual([1]);
    expect(of('beacon')).toEqual([3]);
    expect(of({ id: 2, name: 'New name' })).toEqual([4]);
  });

  it('know the drafts that they wrote', () => {
    const drafts = [
      { id: 1, added: at(22) },
      { id: 2, added: at(21) },
    ] as never;
    expect(written(drafts, { did: 'sought', who: 'signal', at: at(22), ran: {} as never })).toEqual(
      [{ id: 1, added: at(22) }],
    );
  });
});

describe('steps', () => {
  const rest = { task: null, step: null };
  const on = { on: true, url: 'https://thing.example/' };
  const off = { on: false, url: null };
  const of = (
    forged: Forged | undefined,
    forge: Facts['forge'] = rest,
    release: Facts['release'] = off,
  ) => steps(task(1, { forged }), forge, release).map(({ text, state }) => `${text}: ${state}`);

  it('has the five of the way of a change, always in the same order', () => {
    expect(steps(task(1), rest, null).map(({ name }) => name)).toEqual([
      'Change',
      'Checks',
      'Code review',
      'Pull request',
      'Release',
    ]);
  });

  it('says how far a change got', () => {
    const review: Review = {
      read: true,
      at: at(20),
      by: 'agy',
      found: [],
      then: null,
      detail: null,
    };
    const pushed = { ok: true, at: at(20), commit: 'c', base: 'main' } as const;
    const opened = { ok: true, at: at(20), number: 12 } as const;

    expect(of(made({ review, pushed, opened }))).toEqual([
      '1 file: done',
      'Passed: done',
      'Nothing found: done',
      'Opened: done',
      'Off: open',
    ]);
    const end = (as: 'merged' | 'closed') =>
      of(made({ review, pushed, opened: { ...opened, end: { as, at: at(21) } } }))[3];
    expect(end('merged')).toBe('Merged: done');
    expect(end('closed')).toBe('Closed: bad');
    expect(of(made({ checks: aside, review, pushed, opened }))).toEqual([
      '1 file: done',
      'Passed in part: done',
      'Nothing found: done',
      'Opened: done',
      'Off: open',
    ]);
    expect(of(made({ checks: broken, more: 2 }), rest, on)).toEqual([
      '3 files: done',
      'Failed: bad',
      'Not yet: open',
      'Not yet: open',
      'Not yet: open',
    ]);
    expect(of(made({ review: { ...review, found: ['x'], then: 'fixed' }, pushed }))).toEqual([
      '1 file: done',
      'Passed: done',
      '1 corrected: done',
      'Not made: open',
      'Off: open',
    ]);
    expect(of(made({ review: { ...review, found: ['x', 'y'], then: 'same' } }))[2]).toBe(
      '2 found: bad',
    );
    // What still stands after the correction counts, and not what the first reading found.
    const fixed = { ...review, found: ['x', 'y'], then: 'fixed' as const };
    const again = { read: true as const, at: at(20), by: 'agy' as const, found: ['z'] };
    expect(of(made({ review: { ...fixed, again } }))[2]).toBe('1 found: bad');
    expect(of(made({ review: { ...fixed, left: [2] } }))[2]).toBe('1 found: bad');
    expect(of(made({ review: { ...fixed, again: { ...again, found: [] } } }))[2]).toBe(
      '2 corrected: done',
    );
  });

  it('says how a release ended', () => {
    const pushed = { ok: true, at: at(20), commit: 'c', base: 'main' } as const;
    const end = (released: Released) => of(made({ pushed, released }), rest, on).slice(3);

    expect(end(live())).toEqual(['Not needed: open', 'Released: done']);
    expect(end(live({ test: 'broke' }))[1]).toBe('Failed: bad');
    expect(end(live({ test: 'broke', undo: { ok: true, at: at(20), commit: 'd' } }))[1]).toBe(
      'Undone: bad',
    );
    const no = { ok: false, at: at(20), why: 'down', detail: null, url: on.url } as const;
    expect(end(no)).toEqual(['Not made: open', 'Not released: bad']);
  });

  it('shows what Forge does now, and nothing of the change that new work replaces', () => {
    const old = made({ pushed: { ok: true, at: at(20), commit: 'c', base: 'main' } });

    expect(of(old, { task: 1, step: 'code' })).toEqual([
      'Running: now',
      'Not yet: open',
      'Not yet: open',
      'Not yet: open',
      'Off: open',
    ]);
    expect(of(made({ checks: undefined }), { task: 1, step: 'checks' })[1]).toBe('Running: now');
    expect(of(made(), { task: 1, step: 'read' })[2]).toBe('Running: now');
    expect(of(made(), { task: 1, step: 'open' })[3]).toBe('Running: now');
    expect(of(made(), { task: 1, step: 'trial' }, on)[4]).toBe('Running: now');
    // Forge corrects the change: the check that failed is why.
    expect(of(made({ checks: broken }), { task: 1, step: 'fix' }).slice(0, 2)).toEqual([
      'Running: now',
      'Failed: bad',
    ]);
    // It works on another task.
    expect(of(made(), { task: 2, step: 'code' })[0]).toBe('1 file: done');
    // The look for sources is the start of new writing too.
    expect(of(old, { task: 1, step: 'sources' }).slice(0, 2)).toEqual([
      'Running: now',
      'Not yet: open',
    ]);
  });

  it('says that there is no change when Forge left none', () => {
    expect(of(stopped('blocked')).slice(0, 2)).toEqual(['Stopped: bad', 'Not yet: open']);
  });

  it('tracks Beacon working state and Beacon stopped badges alongside Forge', () => {
    const content = task(2, { kind: 'content' });
    expect(
      standing(content, {
        helm: null,
        forge: { task: 1, step: 'code' },
        beacon: {
          last: null,
          topics: null,
          running: false,
          limits: { run: 3, waiting: 3 },
          work: { task: 2, step: 'code' },
        },
      }),
    ).toEqual({ kind: 'works', text: 'Beacon is working', tone: 'violet' });

    expect(
      standing(
        task(2, {
          kind: 'content',
          forged: { ok: false, worker: 'beacon', at: at(20), why: 'blocked', detail: null },
        }),
        { helm: null, forge: { task: null, step: null } },
      ),
    ).toEqual({ kind: 'stopped', text: 'Beacon stopped', tone: 'amber' });

    expect(steps(content, { task: 1, step: 'code' }, null, { task: 2, step: 'checks' })[1]).toEqual(
      { name: 'Checks', text: 'Running', state: 'now' },
    );
  });
});

it('never labels incomplete or empty checks as passed, or a push with no monitor as a confirmed release', () => {
  const rest = { task: null, step: null };
  const status = (checks: Checks) => steps(task(1, { forged: made({ checks }) }), rest, null)[1];
  const empty = {
    ran: true,
    at: at(20),
    left: [],
    steps: [{ name: 'test', secs: 1, out: null, ok: true, empty: true }],
  } as const;
  expect(status({ ...empty, left: [], steps: [...empty.steps] })?.text).toBe('No tests ran');
  expect(status({ ...empty, left: ['test'], steps: [] })?.text).toBe('Incomplete');
  expect(
    status({ ...empty, left: [], steps: [], workflow: { fingerprint: 'f', status: 'failed' } })
      ?.text,
  ).toBe('Failed');
  expect(
    steps(
      task(1, { forged: made({ released: live({ test: 'unmonitored', url: '' }) }) }),
      rest,
      null,
    )[4]?.text,
  ).toBe('On main');
});
