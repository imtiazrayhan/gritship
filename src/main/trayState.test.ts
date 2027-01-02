import { describe, expect, it } from 'vitest';
import type { Checks, Forged, Note, Released, Task } from '../shared/board';
import { waits } from './trayState';

const at = '2026-12-25T12:00:00.000Z';
const task = (more: Partial<Task>): Task => ({
  id: 7,
  key: 'k',
  title: 't',
  priority: 'p2',
  auto: true,
  why: '',
  evidence: '',
  todo: '',
  done: '',
  added: at,
  by: 'agy',
  ...more,
});
type Made = Extract<Forged, { ok: true }>;
const made = (more: Partial<Made> = {}): Made => ({
  ok: true,
  at,
  by: 'agy',
  branch: 'gritship/task-7',
  folder: '~/x',
  files: [],
  more: 0,
  ...more,
});
type Out = Extract<Released, { ok: true }>;
const out = (more: Partial<Out> = {}): Out => ({
  ok: true,
  at,
  commit: 'a'.repeat(40),
  base: 'main',
  url: 'https://example.com/',
  test: 'held',
  ...more,
});
const ran = (ok: boolean, alone?: true): Checks =>
  ({ ran: true, at, steps: [{ name: 'test', ok, ...(alone ? { alone } : {}) }] }) as Checks;
/** A note without an agent is of the owner. */
const note = (by?: Note['by'], asks?: true): Note =>
  ({ by, at, text: 'x', ...(asks ? { asks } : {}) }) as Note;

// The same cases as those of `standing` in src/renderer/src/counting.ts.
describe('waits', () => {
  it('keeps a scheduled PR out of the menu count and keeps explicit decisions visible', () => {
    const head = 'a'.repeat(40);
    const work = [{ id: 7, added: at, at, number: 12, head, action: 'recheck' as const }];
    const pending = task({
      forged: made({
        opened: { ok: true, at, number: 12 },
        pushed: { ok: true, at, commit: head, base: 'main' },
      }),
    });
    expect(
      waits(pending, { sentinel: { mode: 'autonomous', requirePull: true, github: true, work } }),
    ).toBe(false);
    expect(
      waits(
        { ...pending, notes: [note('helm', true)] },
        { sentinel: { mode: 'autonomous', requirePull: true, github: true, work } },
      ),
    ).toBe(true);
    expect(waits(task({ approval: true }))).toBe(true);
    expect(waits(pending, { retries: [7] })).toBe(false);
  });
  it('does not count a change that was released and works', () => {
    expect(waits(task({ forged: made({ released: out() }) }))).toBe(false);
    // The watch goes on.
    expect(waits(task({ forged: made({ released: out({ test: null }) }) }))).toBe(false);
    const trial = { script: 'smoke', end: ran(true) };
    expect(waits(task({ forged: made({ released: out({ trial }) }) }))).toBe(false);
    // A check that fails without the change too says nothing of the change.
    const forged = made({ checks: ran(false, true), released: out() });
    expect(waits(task({ forged }))).toBe(false);
  });

  it('counts unavailable sites, mismatched revisions and unrun live scripts', () => {
    const trial = { script: 'smoke', end: { ran: false, why: 'none', at, detail: null } } as const;
    for (const released of [
      out({ expectsTrial: true, trial }),
      out({ test: null, seen: { up: false, at } }),
      out({ deployment: { at, revision: 'b'.repeat(40) } }),
    ])
      expect(waits(task({ forged: made({ released }) }))).toBe(true);
  });
  it('counts a release that failed, and a change that was not released', () => {
    expect(waits(task({ forged: made({ released: out({ test: 'broke' }) }) }))).toBe(true);
    const trial = { script: 'smoke', end: ran(false) };
    expect(waits(task({ forged: made({ released: out({ trial }) }) }))).toBe(true);
    expect(waits(task({ forged: made() }))).toBe(true);
    const released: Released = { ok: false, at, why: 'down', detail: null, url: 'https://e.com/' };
    expect(waits(task({ forged: made({ released }) }))).toBe(true);
    expect(waits(task({ forged: made({ checks: ran(false) }) }))).toBe(true);
  });

  it('counts work that stopped, unless Helm gives the task again', () => {
    const stopped = (why: 'later' | 'failed') => ({ ok: false as const, at, why, detail: null });

    expect(waits(task({ forged: stopped('failed') }))).toBe(true);
    expect(waits(task({ forged: stopped('later') }))).toBe(false);
    // Helm never takes a task that a stranger had a part in.
    const outside = { auto: false, outside: { able: true } } as const;
    expect(waits(task({ ...outside, forged: stopped('later') }))).toBe(true);
  });

  it('counts a question of Helm until the owner answered it', () => {
    expect(waits(task({ notes: [note('helm', true)] }))).toBe(true);
    expect(waits(task({ notes: [note('helm', true), note('forge')] }))).toBe(true);
    expect(waits(task({ notes: [note('helm', true), note()] }))).toBe(false);
    expect(waits(task({ notes: [note('helm', true)], forged: made({ released: out() }) }))).toBe(
      true,
    );
  });

  it('does not count a task that is set aside until the owner writes under it', () => {
    const stuck = { at, said: 'The test check failed.', aside: true as const };
    const forged = made({ checks: ran(false) });
    expect(waits(task({ forged, stuck }))).toBe(false);
    expect(waits(task({ forged, stuck, notes: [note('helm')] }))).toBe(false);
    expect(waits(task({ forged, stuck, notes: [note()] }))).toBe(true);
    expect(waits(task({ forged, stuck: { ...stuck, aside: undefined } }))).toBe(true);
  });

  it('counts a proposal, and an important task that no agent can do', () => {
    expect(waits(task({}))).toBe(false);
    expect(waits(task({ auto: false, outside: { able: true } }))).toBe(true);
    // In full autonomy Helm begins on a page that Beacon found by a search.
    const page = { agent: 'growth', auto: true, outside: { able: true } } as const;
    expect(waits(task(page))).toBe(false);
    const later = { ok: false as const, at, why: 'later' as const, detail: null };
    expect(waits(task({ ...page, forged: later }))).toBe(false);
    expect(waits(task({ auto: false, outside: { able: false } }))).toBe(false);
    expect(waits(task({ auto: false, priority: 'p1' }))).toBe(true);
    expect(waits(task({ auto: false, priority: 'p1', by: 'you' }))).toBe(false);
  });
});
