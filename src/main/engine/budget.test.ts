import { expect, it } from 'vitest';
import type { Task } from '../../shared/board';
import type { Strategy } from '../../shared/strategy';
import { allocate, allocationFor, allocationOf, monday, type Usage } from './budget';

const now = new Date('2027-01-03T23:59:59Z');
const at = now.toISOString();
const strategy: Pick<Strategy, 'focus' | 'lead' | 'lessons'> = {
  focus: 'Build',
  lead: 'Beacon',
  lessons: [],
};
const task = (id: number, title: string, priority = 'p2') =>
  ({ id, title, key: 'job', priority, added: '2026-12-30T00:00:00Z' }) as Task;
const tasks = [task(1, 'Fix parser'), task(2, 'Resume saved work'), task(3, 'Signup')];

it('resets on Monday UTC and counts starts from both workers without assigning recycled IDs', () => {
  const usage: Usage = {
    starts: [
      { task: 1, at },
      { task: 90, area: 'Build', at },
      { task: 2, at: '2026-12-28T10:00:00Z' },
      { task: 1, at: '2027-02-04T10:00:00Z' },
    ],
    contentStarts: [{ task: 99, area: 'Acquire', at }],
    runs: { start: monday(now), beacon: 3, signal: 0, radar: 1 },
  };
  const ordered = [...tasks];
  const current = allocate(strategy, tasks, ordered, now, usage);
  expect(current.start).toBe('2026-12-28');
  expect(
    current.tasks
      .filter((row) => row.used)
      .map((row) => row.name)
      .sort(),
  ).toEqual(['Acquire', 'Build']);
  expect(current.discovery[0]!.name).toBe('Signal');
  expect(ordered[0]!.id).not.toBe(1);
  const reset = allocate(strategy, tasks, [...tasks], new Date('2027-01-04T00:00:00Z'), usage);
  expect([...reset.tasks, ...reset.discovery].every((row) => row.used === 0)).toBe(true);
  expect(reset.discovery[0]!.name).toBe('Beacon');
});
it('shares capacity with a recent experiment winner without taking away the other floors', () => {
  const winner = { at, task: 2, objective: 'Retain', result: 'winner', detail: '' } as const;
  const result = allocate({ ...strategy, lessons: [winner] }, tasks, [...tasks], now, {
    starts: [],
  });
  expect(allocationFor(result).targets).toEqual({
    Build: 45,
    Acquire: 20,
    Activate: 15,
    Retain: 20,
  });
  expect(result.discovery.map((row) => row.target)).toEqual([60, 20, 20]);
  const old = allocate(
    { ...strategy, lessons: [{ ...winner, at: '2026-11-01T00:00:00Z' }] },
    tasks,
    [...tasks],
    now,
    { starts: [] },
  );
  expect(allocationFor(old).targets).toEqual({ Build: 45, Acquire: 25, Activate: 15, Retain: 15 });
});
it('gives an exploration turn to the oldest other objective while preserving urgency', () => {
  const ordered = [task(4, 'Urgent', 'p1'), ...tasks];
  const starts = Array.from({ length: 9 }, () => ({ task: 2, at }));
  expect(allocate(strategy, tasks, ordered, now, { starts }).explore).toBe(true);
  expect(ordered.map((t) => t.id)).toEqual([4, 2, 3, 1]);
  const fixed = [...tasks];
  allocate(strategy, tasks, fixed, now, { starts, budget: false });
  expect(fixed).toEqual(tasks);
});

it.each([
  ['unknown', 40, 30, 15, 15],
  ['development', 70, 10, 15, 5],
  ['launch', 35, 40, 20, 5],
  ['growth', 25, 30, 25, 20],
  ['maturity', 25, 20, 15, 40],
] as const)(
  'starts %s projects at their stage allocation without measurements',
  (stage, Build, Acquire, Activate, Retain) => {
    const result = allocate({ ...strategy, lead: undefined, stage }, tasks, [...tasks], now, {
      starts: [],
    });
    expect(allocationFor(result).targets).toEqual({ Build, Acquire, Activate, Retain });
    expect(result.moved).toBe(0);
  },
);

it('caps all movement across repeated decisions, with one new allowance on Monday', () => {
  const first = allocate(strategy, tasks, [...tasks], now, { starts: [] });
  expect(first.moved).toBe(5);
  const change = {
    ...strategy,
    stage: 'maturity' as const,
    focus: 'Retain' as const,
    lead: undefined,
  };
  const second = allocate(change, tasks, [...tasks], now, {
    starts: [],
    allocation: allocationFor(first),
  });
  expect(second.moved).toBe(10);
  expect(second.limited).toBe(true);
  expect(allocationFor(second).targets).toEqual({
    Build: 40,
    Acquire: 25,
    Activate: 15,
    Retain: 20,
  });
  const save = allocationOf(JSON.parse(JSON.stringify(allocationFor(second))))!;
  expect(save).toEqual(allocationFor(second));
  const again = allocate(strategy, tasks, [...tasks], now, { starts: [], allocation: save });
  expect(allocationFor(again)).toEqual(save);
  const next = allocate(change, tasks, [...tasks], new Date('2027-01-04'), {
    starts: [],
    allocation: save,
  });
  expect(allocationFor(next).targets).toEqual({ Build: 30, Acquire: 25, Activate: 15, Retain: 30 });
  expect(next.moved).toBe(10);
  expect(allocationOf({ ...save, moved: -1 })).toBeUndefined();
  expect(allocationOf({ ...save, start: '2027-01-03' })).toBeUndefined();
  expect(allocationOf({ ...save, targets: { ...save.targets, Build: 52 } })).toBeUndefined();
});

it('gives a recent tested winner more weight than a reading and keeps every area above its floor', () => {
  const winner = { at, task: 2, objective: 'Retain', result: 'winner', detail: '' } as const;
  const result = allocate(
    { ...strategy, stage: 'development', lead: undefined, lessons: [winner] },
    tasks,
    [...tasks],
    now,
    { starts: [] },
  );
  expect(allocationFor(result).targets).toEqual({
    Build: 60,
    Acquire: 10,
    Activate: 15,
    Retain: 15,
  });
  expect(result.moved).toBe(10);
});

it('protects small areas and gives tested evidence precedence when only five points are available', () => {
  const result = allocate(
    {
      ...strategy,
      lead: 'Radar',
      stage: 'development',
      lessons: [{ at, task: 3, objective: 'Activate', result: 'winner', detail: '' }],
    },
    tasks,
    [...tasks],
    now,
    { starts: [] },
  );
  expect(allocationFor(result).targets).toEqual({ Build: 70, Acquire: 5, Activate: 20, Retain: 5 });
  expect(result.moved).toBe(5);
});
