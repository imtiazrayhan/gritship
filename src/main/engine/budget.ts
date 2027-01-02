import type { Task } from '../../shared/board';
import type { Objective, Scout, Share, Strategy, WeeklyBudget } from '../../shared/strategy';
import { isRecord } from './ask';
import { measuredObjective, objective, objectives } from './memory';

export function monday(now: Date) {
  const date = new Date(now);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

export interface Runs {
  start: string;
  radar: number;
  beacon: number;
  signal: number;
}

/** A task that Helm gave Forge or Beacon, as helm.json holds it. */
export interface Start {
  area?: Objective;
  task: number;
  /** When, as an ISO date. */
  at: string;
  /**
   * Set when the work ended and the task is used up. Not there while Forge works, after the
   * app was closed before the work ended, and when no AI could do the work.
   */
  ended?: true;
  /** There when the task makes a new page of the site. */
  page?: true;
}

function startOf(value: unknown): Start | null {
  if (!isRecord(value)) return null;
  const { task, at } = value;
  if (typeof task !== 'number' || !Number.isInteger(task) || task < 0) return null;
  if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null;
  const area = objectives.find((o) => o === value.area);
  return {
    task,
    at,
    ...(area ? { area } : {}),
    ...(value.ended === true ? { ended: true } : {}),
    ...(value.page === true ? { page: true } : {}),
  };
}

/** The starts of helm.json, which can be changed by hand. What does not show is left out. */
export const startsOf = (value: unknown): Start[] =>
  (Array.isArray(value) ? (value as unknown[]) : []).map(startOf).filter((one) => one !== null);

/** The new pages that Helm begins in one week at most, in full autonomy. It is no target. */
export const PAGES = 3;

/**
 * The new pages that Helm began in the week of `now`. A later attempt at one of them is no other
 * page, and neither is one at a page that was begun in an earlier week.
 */
export function pagesOf(starts: readonly Start[], now: Date): number[] {
  const week = Date.parse(monday(now));
  const pages = starts.filter((one) => one.page);
  const before = pages.filter((one) => Date.parse(one.at) < week).map((one) => one.task);
  return [...new Set(pages.map((one) => one.task).filter((task) => !before.includes(task)))];
}

// Compare the shortfall after the next turn, so an empty week starts with the focus.
function owed<T extends string>(rows: Share<T>[]) {
  const next = 1 + rows.reduce((sum, row) => sum + row.used, 0);
  const gap = (row: Share<T>) => row.target * next - row.used * 100;
  return rows.sort((a, b) => gap(b) - gap(a));
}

type Targets = Record<Objective, number>;
const baselines: Record<WeeklyBudget['stage'], Targets> = {
  unknown: { Build: 40, Acquire: 30, Activate: 15, Retain: 15 },
  development: { Build: 70, Acquire: 10, Activate: 15, Retain: 5 },
  launch: { Build: 35, Acquire: 40, Activate: 20, Retain: 5 },
  growth: { Build: 25, Acquire: 30, Activate: 25, Retain: 20 },
  maturity: { Build: 25, Acquire: 20, Activate: 15, Retain: 40 },
};

export interface Allocation {
  start: string;
  moved: number;
  targets: Targets;
}

export function allocationOf(value: unknown): Allocation | undefined {
  if (
    !isRecord(value) ||
    !isRecord(value.targets) ||
    typeof value.start !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value.start) ||
    !Number.isFinite(Date.parse(value.start)) ||
    monday(new Date(value.start)) !== value.start ||
    typeof value.moved !== 'number' ||
    !Number.isInteger(value.moved) ||
    value.moved < 0 ||
    value.moved > 10
  )
    return;
  const targets = { ...baselines.unknown };
  for (const name of objectives) {
    const n = value.targets[name];
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 5 || n > 85) return;
    targets[name] = n;
  }
  if (Object.values(targets).reduce((sum, n) => sum + n, 0) !== 100) return;
  return { start: value.start, moved: value.moved, targets };
}

export function allocationFor(budget: WeeklyBudget): Allocation {
  const targets = { ...baselines.unknown };
  for (const row of budget.tasks) targets[row.name] = row.target;
  return { start: budget.start, moved: budget.moved, targets };
}

// Moving whole points keeps the total at 100 and makes the weekly limit cumulative.
function adjust(
  stage: WeeklyBudget['stage'],
  start: string,
  previous: Allocation | undefined,
  measured?: Objective,
  proven?: Objective,
) {
  const desired = { ...baselines[stage] };
  const strongest = (score: (o: Objective) => number) =>
    objectives.reduce((best, o) => (score(o) > score(best) ? o : best));
  const boost = (area: Objective, points: number) => {
    for (let i = 0; i < points; i++) {
      const from = strongest((o) => (o === measured || o === proven ? 0 : desired[o]));
      if (desired[from] <= 5) break;
      desired[from]--;
      desired[area]++;
    }
  };
  // A small donor pool may reach the floor before both signals are funded.
  if (proven) boost(proven, measured ? 5 : 10);
  if (measured) boost(measured, 5);
  const targets = { ...(previous?.targets ?? baselines[stage]) };
  let moved = previous && previous.start >= start ? previous.moved : 0;
  while (moved < 10) {
    const from = strongest((o) => targets[o] - desired[o]);
    if (targets[from] === desired[from]) break;
    const to = strongest((o) => desired[o] - targets[o]);
    targets[from]--;
    targets[to]++;
    moved++;
  }
  return { targets, moved, limited: objectives.some((o) => targets[o] !== desired[o]) };
}

export interface Usage {
  allocation?: Allocation;
  starts: Start[];
  contentStarts?: Start[];
  runs?: Runs;
  budget?: boolean;
}
export function allocate(
  strategy: Pick<Strategy, 'lead' | 'focus' | 'lessons'> & { stage?: WeeklyBudget['stage'] },
  tasks: readonly Task[],
  ordered: Task[],
  now: Date,
  saved: Usage,
  urgent = false,
): WeeklyBudget {
  const start = monday(now);
  const week = Date.parse(start);
  const on = saved.budget !== false;
  const board = new Map(tasks.map((t) => [t.id, t]));
  const used: Record<Objective, number> = { Build: 0, Acquire: 0, Activate: 0, Retain: 0 };
  for (const entry of [...saved.starts, ...(saved.contentStarts ?? [])]) {
    const at = Date.parse(entry.at);
    if (at < week || at > now.getTime()) continue;
    const task = board.get(entry.task);
    const area =
      task && Date.parse(task.added) <= at
        ? (measuredObjective(task) ?? entry.area ?? objective(task))
        : entry.area;
    if (area) used[area]++;
  }
  const proven = strategy.lessons.find(
    (l) =>
      l.result === 'winner' &&
      Date.parse(l.at) <= now.getTime() &&
      Date.parse(l.at) >= now.getTime() - 30 * 86400000,
  )?.objective;
  const stage = strategy.stage ?? 'unknown';
  const measured = strategy.lead ? strategy.focus : undefined;
  const { targets, moved, limited } = adjust(stage, start, saved.allocation, measured, proven);
  const shares = owed(
    objectives
      .map((name) => ({
        name,
        used: used[name],
        target: targets[name],
        baseline: baselines[stage][name],
      }))
      .sort((a, b) => Number(b.name === strategy.focus) - Number(a.name === strategy.focus)),
  );
  const total = shares.reduce((sum, row) => sum + row.used, 0);
  const explore = (total + 1) % 10 === 0;
  const runs = saved.runs?.start === start ? saved.runs : undefined;
  const scouts: Scout[] = ['Radar', 'Beacon', 'Signal'];
  const discovery = owed(
    scouts.map((name) => ({
      name,
      target: name === (strategy.lead ?? 'Radar') ? 60 : 20,
      used: (name === 'Radar' ? runs?.radar : name === 'Beacon' ? runs?.beacon : runs?.signal) ?? 0,
    })),
  );
  if (urgent) discovery.sort((a, b) => scouts.indexOf(a.name) - scouts.indexOf(b.name));
  const budget: WeeklyBudget = {
    on,
    start,
    tasks: shares,
    stage,
    moved,
    limited,
    ...(measured ? { measured } : {}),
    discovery,
    explore,
    ...(proven ? { proven } : {}),
  };
  if (!on) return budget;
  const rank = (t: Task) => shares.findIndex((s) => s.name === objective(t));
  ordered.sort((a, b) => {
    const priority = a.priority.localeCompare(b.priority);
    if (priority || a.priority === 'p1') return priority;
    // Leave approval and retry eligibility to Helm. Unavailable work consumes no turn.
    if (explore)
      return (
        Number(objective(a) === strategy.focus) - Number(objective(b) === strategy.focus) ||
        a.id - b.id
      );
    return rank(a) - rank(b);
  });
  return budget;
}
