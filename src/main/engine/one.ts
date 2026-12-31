import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import type { Task } from '../../shared/board';
import { ONE_LIMIT, type OneRun } from '../../shared/one';
import { write } from './atomic';

const file = (folder: string) => path.join(folder, 'one.json');
const allowance = new AsyncLocalStorage<string>();
const active = new Set<string>();

export function prepareOne(folder: string, goal: string, task?: number) {
  const state: OneRun = {
    goal,
    ...(task && { task }),
    limit: ONE_LIMIT,
    used: 0,
    phase: 'reading',
    detail: 'Checking your tools and repository.',
  };
  write(file(folder), state);
}

export function oneOf(folder: string): OneRun | undefined {
  try {
    const value: unknown = JSON.parse(fs.readFileSync(file(folder), 'utf8'));
    if (typeof value === 'object' && value) {
      const { goal, used, limit, phase, task, detail } = value as Partial<OneRun>;
      if (
        typeof goal === 'string' &&
        goal.trim() &&
        goal.length <= 300 &&
        typeof detail === 'string' &&
        detail.length <= 1000 &&
        limit === ONE_LIMIT &&
        typeof used === 'number' &&
        Number.isSafeInteger(used) &&
        used >= 0 &&
        used <= limit &&
        (task === undefined || (Number.isSafeInteger(task) && task > 0)) &&
        (phase === 'reading' ||
          phase === 'scanning' ||
          phase === 'preparing' ||
          phase === 'clean' ||
          phase === 'stopped' ||
          phase === 'review')
      ) {
        return { goal, used, limit, phase, detail, ...(task && { task }) };
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
  }
  // An unreadable allowance never becomes a new allowance or a publishing grant.
  return {
    goal: '',
    used: ONE_LIMIT,
    limit: ONE_LIMIT,
    phase: 'stopped',
    detail: 'GritShip could not read one.json. The investigation is paused.',
  };
}

export const discardedFix = { phase: 'stopped', detail: 'The local fix was discarded.' } as const;

export function statusOf(folder: string, tasks?: readonly Task[]) {
  const state = oneOf(folder);
  if (state?.phase === 'review' && tasks?.find((t) => t.id === state.task)?.discardedFix)
    return { ...state, ...discardedFix };
  if (!state || active.has(folder) || ['clean', 'review', 'stopped'].includes(state.phase))
    return state;
  return {
    ...state,
    phase: 'stopped' as const,
    detail: 'The run was interrupted. Your progress and remaining allowance are saved.',
  };
}

export function updateOne(folder: string, patch: Pick<OneRun, 'phase' | 'detail' | 'task'>) {
  const state = oneOf(folder);
  if (!state?.goal) throw new Error('The investigation settings are missing.');
  write(file(folder), { ...state, ...patch });
}

export async function withAllowance<T>(folder: string, job: () => Promise<T>) {
  if (active.has(folder)) throw new Error('An investigation is already running.');
  active.add(folder);
  try {
    return await allowance.run(folder, job);
  } finally {
    active.delete(folder);
  }
}

// A second entry point in the task inspector must not start an unmetered
// correction of the same patch while Harbor owns the investigation.
export function outsideInvestigation(folder: string, id: number) {
  return oneOf(folder)?.task === id && allowance.getStore() !== folder;
}

export class AllowanceEnded extends Error {}

// This reservation is synchronous and durable before every vendor invocation.
// Recording usage after a crash or a failed tool call would undercount attempts.
export function reserveAttempt() {
  const folder = allowance.getStore();
  if (!folder) return;
  const state = oneOf(folder);
  if (!state || state.used >= state.limit)
    throw new AllowanceEnded('The AI tool allowance is exhausted.');
  write(file(folder), { ...state, used: state.used + 1 });
}

export function finishOne(folder: string) {
  if (active.has(folder)) throw new Error('Stop the current investigation first.');
  fs.rmSync(file(folder), { force: true });
}
