import type { Checks, Task, Worker } from '../../shared/board';
import type { Performance } from '../../shared/helm';
import type { UsageBucket } from '../../shared/usage';
import { passed, verified } from '../../shared/initiative';
import { deliveryOf, demonstrated } from '../../shared/verification';
import { CODEX, modelsFor } from './models';

// Ignore interrupted runs, empty suites and existing failures on the base.
// A missing first result is unknown, even when the corrected change passes.
const available = modelsFor(true, true, true, { available: Object.values(CODEX) })!;
const names = new Set([...available.coder, ...available.board, ...(available.draft ?? [])]);

export function firstResult(
  checks: Checks,
  worker: Worker,
  model?: string,
  draftAt = checks.at,
): Task['firstCheck'] {
  if (
    !model ||
    !names.has(model) ||
    !checks.ran ||
    checks.marks ||
    !checks.steps.length ||
    checks.steps.some((s) => s.alone || s.empty) ||
    checks.workflow?.status === 'unavailable'
  )
    return;
  const ok = passed(checks);
  if (!ok && checks.steps.every((s) => s.ok) && checks.workflow?.status !== 'failed') return;
  return { at: draftAt, model, worker, passed: ok };
}

export function readFirst(value: unknown): Task['firstCheck'] {
  if (!value || typeof value !== 'object') return;
  const { at, model, worker, passed } = value as Partial<NonNullable<Task['firstCheck']>>;
  if (
    typeof at === 'string' &&
    Number.isFinite(Date.parse(at)) &&
    model &&
    names.has(model) &&
    (worker === 'forge' || worker === 'beacon') &&
    typeof passed === 'boolean'
  )
    return { at, model, worker, passed };
}

// Only compare the same job, within this project. A task earns credit once
// its first draft passed checks and landed without repairs or a rollback.
export function results(tasks: readonly Task[], now: Date) {
  const rows: Performance['models'] = [];
  const start = now.getTime() - 90 * 86400000;
  const samples = tasks
    .filter(
      (t) =>
        !t.outside &&
        t.firstCheck &&
        Date.parse(t.firstCheck.at) >= start &&
        Date.parse(t.firstCheck.at) <= now.getTime(),
    )
    .sort((a, b) => b.firstCheck!.at.localeCompare(a.firstCheck!.at));
  for (const t of samples) {
    const { model, worker, passed } = t.firstCheck!;
    const f = t.forged;
    const rejected =
      !passed ||
      !!t.rolledBack?.length ||
      (f?.ok &&
        (f.at !== t.firstCheck!.at ||
          f.fixes?.made ||
          (f.review?.read && f.review.found.length) ||
          (f.released?.ok && (f.released.undo || f.released.test === 'broke'))));
    if (!rejected && !verified(t)) continue;
    let row = rows.find((r) => r.worker === worker && r.model === model);
    if (!row) {
      row = { worker, model, total: 0, clean: 0 };
      rows.push(row);
    }
    if (row.total >= 30) continue;
    row.total++;
    if (!rejected) row.clean++;
  }
  return rows;
}

export function prefer(
  models: readonly string[],
  worker: Worker,
  rows: Performance['models'],
  limited: (model: string) => boolean,
) {
  const rate = (model: string) => {
    if (limited(model)) return;
    const row = rows.find((r) => r.worker === worker && r.model === model);
    return row && row.total >= 5 ? row.clean / row.total : undefined;
  };
  const first = models[0];
  if (!first) return models;
  const base = rate(first);
  if (base === undefined) return models;
  let best = base,
    pick = first;
  for (const model of models.slice(1)) {
    const score = rate(model);
    if (score !== undefined && score > best && score >= base + 0.25) {
      best = score;
      pick = model;
    }
  }
  return pick === first ? models : [pick, ...models.filter((m) => m !== pick)];
}

export function performance(
  tasks: readonly Task[],
  failures: Map<number, number>,
  now: Date,
  week?: UsageBucket,
): Performance {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime();
  const delivery = { direct: 0, merged: 0, demonstrated: 0 };
  const summary: Performance = {
    delivery,
    accepted: 0,
    decided: 0,
    attempts: 0,
    passedFirst: 0,
    firstChecks: 0,
    repeated: 0,
    landed: 0,
    deployed: 0,
    demonstrated: 0,
    rollbacks: 0,
    releases: 0,
    comments: 0,
    weekly: { landed: 0 },
    models: results(tasks, now),
  };
  if (week) {
    summary.weekly.runs = week.runs;
    const tokens = week.input + week.cached + week.output;
    if (tokens) summary.weekly.tokens = tokens;
  }
  for (const task of tasks) {
    if (
      task.closed &&
      !task.outside &&
      task.by !== 'you' &&
      !task.repairs &&
      (!task.agent || task.agent === 'growth')
    ) {
      summary.decided++;
      if (task.closed.as === 'done') summary.accepted++;
    }
    const f = task.forged;
    if ((!f || (!f.ok && f.why === 'later')) && !task.firstCheck && !task.rolledBack?.length)
      continue;
    summary.attempts++;
    if (task.firstCheck) {
      summary.firstChecks++;
      if (task.firstCheck.passed) summary.passedFirst++;
    }
    if ((failures.get(task.id) ?? 0) >= 2 || (f?.ok && (f.fixes?.made ?? 0) >= 2))
      summary.repeated++;
    if (!f?.ok && !task.rolledBack?.length) continue;
    const release = f?.ok && f.released?.ok ? f.released : undefined;
    if (release || task.rolledBack?.length) summary.releases++;
    if (release?.undo?.ok || task.rolledBack?.length) summary.rollbacks++;
    const route = deliveryOf(task);
    const proof = demonstrated(task);
    if (route) {
      delivery[route]++;
      if (proof) delivery.demonstrated++;
    }
    const end = verified(task);
    if (!end || !f?.ok) continue;
    summary.landed++;
    if (end === 'deployed') summary.deployed++;
    if (proof) summary.demonstrated++;
    summary.comments += task.notes?.filter((note) => !note.by).length ?? 0;
    const at =
      release?.trial?.end?.at ??
      release?.deployment?.at ??
      release?.at ??
      (f.opened?.ok ? f.opened.end?.at : undefined);
    if (at && Date.parse(at) >= start && Date.parse(at) <= now.getTime()) summary.weekly.landed++;
  }
  return summary;
}
