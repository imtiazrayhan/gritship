import { confirmed } from '../../shared/deployment';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { managedKey, type Metric } from '../../shared/outcomes';
import type { Task } from '../../shared/board';
import type { Lesson, Objective } from '../../shared/strategy';
import { write } from './atomic';
import { isRecord } from './ask';

export const objectives: Objective[] = ['Build', 'Acquire', 'Activate', 'Retain'];

export const byMetric: Record<Metric, Objective> = {
  activation: 'Activate',
  conversion: 'Acquire',
  retention: 'Retain',
  mrr: 'Activate',
  churn: 'Retain',
  net: 'Activate',
  errors: 'Build',
};

// Measurement keys survive edits to the task and identify the metric that earned a win.
export function measuredObjective(task: Task): Objective | undefined {
  if (task.repairs || task.agent || task.outside || task.by === 'you') return;
  const match = managedKey.exec(task.key);
  if (match) return byMetric[match[1] === 'signup' ? 'conversion' : 'activation'];
  const metric = /^outcome-([a-z]+)-\d{8}$/.exec(task.key)?.[1];
  if (metric && Object.hasOwn(byMetric, metric)) return byMetric[metric as Metric];
}

export function objective(task: Task): Objective {
  const measured = measuredObjective(task);
  if (measured) return measured;
  if (task.repairs) return 'Build';
  const words = (task.key + ' ' + task.title).replaceAll('_', ' ');
  if (
    /\b(retention|retain|churn|renewal|subscription|returning|saved work|cancel(?:lation)?|re-engage|reminders?)\b/i.test(
      words,
    )
  )
    return 'Retain';
  if (
    /\b(activation|activate|onboarding|signup|sign[ -]up|conversion|register|registration|first[ -]use|checkout|payment|trial|welcome|mrr|outcome-net)\b/i.test(
      words,
    )
  )
    return 'Activate';
  if (
    task.kind === 'content' ||
    task.agent === 'growth' ||
    /\b(seo|sitemap|indexing|acquisition|landing|discoverability|search engine|canonical|pulse|organic|traffic|metadata)\b/i.test(
      words,
    )
  )
    return 'Acquire';
  return 'Build';
}

const notes = {
  declined: 'The owner declined this work. Respect that choice unless they reopen it.',
  failed: 'A check failed. Reproduce the failure and verify the recovery before trying again.',
  released: 'The live check passed. Verify user impact separately.',
  merged: 'The change merged. Confirm deployment before attributing any result.',
  done: 'The task was closed as done. Check for a concrete regression before revisiting it.',
};
interface Event {
  task: number;
  at: string;
  objective: Objective;
  result: keyof typeof notes;
  identity: string;
}
const identity = (task: Task) =>
  createHash('sha256')
    .update(JSON.stringify([task.id, task.added, task.key]))
    .digest('hex');
const file = (folder: string) => path.join(folder, 'memory.json');

function history(folder: string): Event[] {
  const name = file(folder);
  if (!fs.existsSync(name)) return [];
  const stat = fs.lstatSync(name);
  if (!stat.isFile() || stat.size > 128000) throw new Error();
  const rows: unknown = JSON.parse(fs.readFileSync(name, 'utf8'));
  if (!Array.isArray(rows) || rows.length > 200) throw new Error();
  return rows.map((r: unknown) => {
    if (
      !isRecord(r) ||
      typeof r.task !== 'number' ||
      !Number.isSafeInteger(r.task) ||
      r.task < 1 ||
      typeof r.at !== 'string' ||
      new Date(r.at).toISOString() !== r.at ||
      typeof r.identity !== 'string' ||
      !/^[a-f0-9]{64}$/.test(r.identity) ||
      typeof r.result !== 'string' ||
      !Object.hasOwn(notes, r.result) ||
      !objectives.some((o) => o === r.objective)
    )
      throw new Error();
    return {
      task: r.task,
      at: r.at,
      identity: r.identity,
      result: r.result as Event['result'],
      objective: r.objective as Objective,
    };
  });
}

// A later retry replaces the check on the board. Keep its outcome, never its output,
// private instructions, issue text or mail. Reused task numbers cannot inherit it.
function collect(old: Event[], tasks: readonly Task[]): Event[] {
  const rows = new Map<string, Event>();
  const add = (e: Event) => rows.set(e.identity + e.result + e.at, e);
  old.forEach(add);
  for (const task of tasks) {
    if (task.outside) continue;
    const f = task.forged;
    if (!task.closed && !f?.ok) continue;
    const base = { identity: identity(task), task: task.id, objective: objective(task) };
    if (task.closed)
      add({
        ...base,
        at: task.closed.at,
        result: task.closed.as === 'unwanted' ? 'declined' : 'done',
      });
    if (!f?.ok) continue;
    const check = f.checks;
    if (check?.ran && check.steps.some((s) => !s.ok && !s.alone))
      add({ ...base, result: 'failed', at: check.at });
    const r = f.released;
    if (r?.ok) {
      if (
        r.undo ||
        r.test === 'broke' ||
        (r.trial?.end?.ran && r.trial.end.steps.some((s) => !s.ok))
      )
        add({ ...base, result: 'failed', at: r.at });
      else if (
        (!r.deployment || confirmed(r)) &&
        r.test === 'held' &&
        (!r.trial ||
          (r.trial.end?.ran &&
            r.trial.end.steps.length &&
            !r.trial.end.left.length &&
            r.trial.end.steps.every((s) => s.ok && !s.empty)))
      )
        add({ ...base, result: 'released', at: r.at });
    } else if (f.opened?.ok && f.opened.end?.as === 'merged')
      add({ ...base, result: 'merged', at: f.opened.end.at });
  }
  return [...rows.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200);
}

export function remember(folder: string, tasks: readonly Task[]) {
  try {
    const old = history(folder);
    const next = collect(old, tasks);
    if (!isDeepStrictEqual(old, next)) write(file(folder), next);
  } catch {
    /* Memory must never interrupt a board update or overwrite an unreadable file. */
  }
}

export function recall(folder: string, tasks: readonly Task[]) {
  let old: Event[] = [];
  let unavailable = false;
  try {
    old = history(folder);
  } catch {
    unavailable = true;
  }
  const current = new Map(tasks.filter((t) => !t.outside).map((t) => [t.id, t]));
  const lessons: Lesson[] = [];
  const failures = new Map<number, number>();
  for (const e of collect(old, tasks)) {
    const t = current.get(e.task);
    if (!t || identity(t) !== e.identity) continue;
    if (e.result === 'declined' && t.closed?.as !== 'unwanted') continue;
    if (e.result === 'done' && t.closed?.as !== 'done') continue;
    if (e.result === 'failed') failures.set(t.id, (failures.get(t.id) ?? 0) + 1);
    lessons.push({
      task: e.task,
      result: e.result,
      objective: measuredObjective(t) ?? e.objective,
      at: e.at,
      detail: t.title + ' — ' + notes[e.result],
    });
  }
  return { lessons, failures, unavailable };
}
