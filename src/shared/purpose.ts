import type { Task } from './board';
import { managedKey, type Metric } from './outcomes';
import type { Objective } from './strategy';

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

export const guide: Record<Objective, { action: string; measure: string }> = {
  Build: {
    action: 'Repair a reproducible failure in the core workflow.',
    measure: 'A regression test fails before the fix and passes after it.',
  },
  Acquire: {
    action: 'Trace the path from a search result or landing page to the product.',
    measure: 'Check indexing, links and the next step on the page.',
  },
  Activate: {
    action: 'Remove an obstacle between signup and the first successful use.',
    measure: 'A new user can finish the core action from a clean start.',
  },
  Retain: {
    action: 'Check whether a returning user can resume and repeat their work.',
    measure: 'A saved session can be reopened without losing progress.',
  },
};

// The first complete window after a merge is observational. Allow for cohort maturity and skip the merge day.
export const daysAfter: Record<Metric, number> = {
  conversion: 9,
  activation: 9,
  retention: 22,
  net: 31,
  churn: 31,
  mrr: 2,
  errors: 1,
};

export function verificationPlan(task: Task) {
  if (task.repairs) return 'Reproduce the failing script and run it again after the repair.';
  if (task.defect) return guide.Build.measure;
  if (task.kind === 'content')
    return 'Check the rendered page, claims, links and the reader’s next step.';
  const aim = objective(task);
  return aim === 'Build'
    ? 'Exercise the changed path and check that a boundary case still works.'
    : guide[aim].measure;
}

export const lower = (metric: Metric) => metric === 'churn' || metric === 'errors';
