import { confirmed } from '../../shared/deployment';
import type { Task } from '../../shared/board';
import type { Finding, Metric, Outcomes } from '../../shared/outcomes';
import { managedKey } from '../../shared/outcomes';
import { assess, opportunities } from './experiment';
import { loadOutcomes, percent, stale, values, type Connection, type State } from './outcomeState';

const DAY = 86400000;
const titles: Record<Metric, string> = {
  conversion: 'Visitor to signup',
  activation: 'First successful use',
  retention: 'Week two return',
  errors: 'Sentry errors',
  net: 'Net collections',
  mrr: 'Monthly recurring revenue',
  churn: 'Subscription churn',
};
const guidance: Record<Metric, string> = {
  conversion:
    'Inspect signup forms, validation, accessibility and the path from the landing page to a completed signup.',
  activation:
    'Inspect onboarding defaults, integration setup and the first successful use after signup.',
  retention:
    'Inspect returning-user flows, saved state, repeated errors and the ability to repeat the core action.',
  errors:
    'Inspect production failure paths, rejected requests, crashes and missing recovery. Never infer the source of an error from a count.',
  net: 'Inspect the path to checkout for reproducible failures.',
  mrr: 'Check whether customers can reach paid features and complete onboarding.',
  churn: 'Inspect recurring product friction and loss of saved work. Keep cancellation easy.',
};
const lower = (metric: Metric) => metric === 'churn' || metric === 'errors';
const rounded = (n: number) => Math.round(n * 100) / 100;

function signal(c: Connection, m: Metric): { prior?: number; enough: boolean; drop: boolean } {
  const d = c.data;
  if (d.source === 'posthog' && (m === 'conversion' || m === 'activation' || m === 'retention')) {
    const a = d.current[m],
      b = d.previous[m],
      prior = percent(b);
    return {
      prior,
      enough: a.total >= 30,
      drop: b.total >= 30 && prior !== undefined && prior - (percent(a) ?? prior) >= 3,
    };
  }
  if (d.source === 'sentry')
    return {
      prior: d.previous,
      enough: true,
      drop: d.current >= 5 && d.current >= 1.5 * d.previous && d.current - d.previous >= 5,
    };
  if (d.source === 'stripe') {
    if (m === 'net')
      return {
        prior: d.previousNet,
        enough: true,
        drop: d.previousNet > 0 && d.net < d.previousNet * 0.9,
      };
    const previous = c.history.findLast(
      (row) => Date.parse(row.at) <= Date.parse(c.checked) - 7 * DAY,
    );
    const prior = previous?.values[m];
    const enough = m !== 'churn' || d.churn.total >= 30;
    return {
      prior,
      enough,
      drop:
        prior !== undefined &&
        (m === 'mrr'
          ? prior > 0 && d.mrr < prior * 0.95
          : (percent(d.churn) ?? prior) - prior >= 3),
    };
  }
  return { enough: false, drop: false };
}

function eventOf(task: Task) {
  const work = task.forged;
  if (!work?.ok) return;
  const release = work.released;
  if (release?.ok) {
    if (
      (release.deployment && !confirmed(release)) ||
      release.test !== 'held' ||
      release.undo ||
      (release.trial && (!release.trial.end?.ran || release.trial.end.steps.some((s) => !s.ok)))
    )
      return;
    return release.deployment?.at ?? release.at;
  }
  if (work.opened?.ok && work.opened.end?.as === 'merged') return work.opened.end.at;
}

// The first complete window after a merge is observational. Allow for cohort maturity and skip the merge day.
const daysAfter: Record<Metric, number> = {
  conversion: 9,
  activation: 9,
  retention: 22,
  net: 31,
  churn: 31,
  mrr: 2,
  errors: 1,
};
function outcome(c: Connection, m: Metric, task: Task): Finding | undefined {
  const event = eventOf(task);
  if (!event) return;
  const baseline = c.history.findLast((row) => row.at <= event && row.values[m] !== undefined)
    ?.values[m];
  if (baseline === undefined) return;
  const ready = Date.parse(event) + daysAfter[m] * DAY;
  const after = c.history.find((row) => Date.parse(row.at) >= ready && row.values[m] !== undefined)
    ?.values[m];
  return {
    metric: m,
    key: task.key,
    priority: 'p2',
    task: task.id,
    title: titles[m],
    baseline,
    event,
    after,
    detail:
      after === undefined
        ? 'Waiting for a complete observation window after the merge or release.'
        : 'Observed after the merge or release. Deployment timing and other changes can affect the result.',
  };
}

export function analyze(state: State, tasks: readonly Task[], now: Date): Outcomes {
  const { goal, connections } = state;
  const findings: Finding[] = [];
  const manager = connections.find((c) => c.manager)?.manager;
  const automation = manager
    ? {
        flag: manager.flag,
        ...(manager.growth && { growth: true as const }),
        ...(manager.target && { target: manager.target }),
        phase: manager.phase,
        history: manager.history,
        ...(manager.error ? { error: manager.error } : {}),
      }
    : undefined;
  const readings = connections.map((c) => ({
    data: c.data,
    config: c.config,
    failed: c.failed,
    checked: c.checked,
    stale: stale(c, now),
  }));
  let experiment: Outcomes['experiment'];
  let ranked: Outcomes['opportunities'];
  for (const c of connections) {
    if (c.failed || stale(c, now)) continue;
    const d = c.data;
    if (d.source === 'posthog') ranked = opportunities(d, goal, now);
    const plan = c.config.source === 'posthog' ? c.config.experiment : null;
    if (plan && d.source === 'posthog' && d.experiment) experiment = assess(d.experiment, plan);
    const current = values(d);
    for (const m of Object.keys(current) as Metric[]) {
      const value = current[m];
      const prefix = 'outcome-' + m + '-';
      const linked = tasks.filter(
        (t) =>
          !t.agent &&
          !t.outside &&
          t.by !== 'you' &&
          t.key.startsWith(prefix) &&
          /^\d{8}$/.test(t.key.slice(prefix.length)),
      );
      const previous = linked.findLast((t) => !!eventOf(t));
      if (previous) {
        const measured = outcome(c, m, previous);
        if (measured) {
          findings.push(measured);
          if (measured.after === undefined) continue;
        }
      }
      if (value === undefined) continue;
      const check = signal(c, m);
      const aim =
        goal?.metric === m && goal.deadline >= now.toISOString().slice(0, 10) ? goal : null;
      const behind = aim && (lower(m) ? value > aim.target : value < aim.target);
      if (!check.enough || (!check.drop && !behind)) continue;
      const declinePoints =
        d.source === 'posthog' && check.drop && check.prior !== undefined
          ? rounded(check.prior - value)
          : undefined;
      // Do not direct simultaneous funnel edits while a comparison is running or held for review.
      if (plan && (!experiment || experiment.decision === 'wait' || experiment.decision === 'hold'))
        continue;
      if (
        automation &&
        c.config.source === 'posthog' &&
        (!automation.growth || automation.target || automation.phase !== 'design')
      ) {
        if (
          m !== (automation.target?.metric ?? 'activation') ||
          automation.phase !== 'design' ||
          automation.error
        )
          continue;
        const task = tasks.find((t) => t.key === automation.flag);
        if (task?.closed || task?.agent || task?.outside || task?.by === 'you') continue;
        const past = automation.history
          .slice(-3)
          .map((h) => h.flag + ' ' + h.decision)
          .join(', ');
        findings.push({
          metric: m,
          key: automation.flag,
          ...(declinePoints !== undefined ? { declinePoints } : {}),
          title: m === 'conversion' ? 'Test a signup improvement' : 'Test a first-use improvement',
          priority: 'p2',
          ...(task ? { task: task.id } : {}),
          detail:
            (m === 'conversion'
              ? 'Trace one obstacle between arrival and signup. Test a presentation change before signup. Success means a signup'
              : 'Investigate one reproducible onboarding obstacle. Test a presentation change after signup. Success means first successful use') +
            ' within 24 hours of first exposure. Use existing PostHog flags and exception reporting only. Skip if either is missing. State an audience, friction, proposed variant and falsifiable hypothesis in why, cite the source in evidence, include the exact key in todo, and require tests for control, variant and missing flags in done. ' +
            (past
              ? 'Previous experiments: ' +
                past +
                '. Inspect prior branches in source, preserve winning behavior and avoid repeating failed ideas.'
              : ''),
        });
        continue;
      }
      const existing = linked.find((t) => !t.closed && !eventOf(t));
      if (!existing && linked.some((t) => t.closed?.as === 'unwanted')) continue;
      const prior = check.prior === undefined ? '' : ' Previous ' + rounded(check.prior) + '.';
      const target = aim ? ' Target ' + aim.target + ' by ' + aim.deadline + '.' : '';
      const lesson =
        m !== (plan?.metric ?? 'activation')
          ? ''
          : experiment?.decision === 'winner'
            ? ' The tested variant performed better. Preserve the winning behavior when investigating.'
            : experiment?.decision === 'loser'
              ? ' The tested variant performed worse. Look for friction introduced by the variant.'
              : '';
      findings.push({
        metric: m,
        key: existing?.key ?? prefix + c.checked.slice(0, 10).replaceAll('-', ''),
        title: titles[m],
        ...(declinePoints !== undefined ? { declinePoints } : {}),
        detail: 'Current ' + rounded(value) + '.' + prior + target + ' ' + guidance[m] + lesson,
        priority: m === 'errors' ? 'p1' : 'p2',
        ...(existing ? { task: existing.id } : {}),
      });
    }
  }
  const activeGoal = goal && goal.deadline >= now.toISOString().slice(0, 10) ? goal.metric : null;
  const rank = (f: Finding) =>
    f.event ? 3 : f.priority === 'p1' ? 0 : f.metric === activeGoal ? 1 : 2;
  // Compare rates only with each other. Preserve the positions of currency and error findings.
  const rates = findings
    .filter((f) => f.declinePoints !== undefined)
    .sort((a, b) => (b.declinePoints ?? 0) - (a.declinePoints ?? 0));
  let i = 0;
  for (const [index, f] of findings.entries())
    if (f.declinePoints !== undefined) findings[index] = rates[i++]!;
  findings.sort((a, b) => rank(a) - rank(b));
  return {
    readings,
    goal,
    findings,
    ...(ranked?.length && { opportunities: ranked }),
    experiment,
    ...(automation ? { automation } : {}),
    error: null,
  };
}

export function priorities(folder: string, tasks: readonly Task[], now = new Date()): Finding[] {
  try {
    return analyze(loadOutcomes(folder), tasks, now).findings.filter((f) => !f.event);
  } catch {
    return [];
  }
}

export function investigations(folder: string, tasks: readonly Task[], now = new Date()): string {
  return research(folder, tasks, now).prompt;
}
export function research(folder: string, tasks: readonly Task[], now = new Date()) {
  const list = priorities(folder, tasks, now)
    .filter((f) => !f.task)
    .slice(0, 3);
  const flag = list.find((f) => managedKey.test(f.key))?.key;
  if (!list.length) return { prompt: '', flag };
  return {
    flag,
    prompt: [
      'Product observations in priority order. Keep the figures private. Do not include them in tasks, code, commits or pull requests. Rates are percentages. Counts and changes justify investigation only. They cannot establish a defect or cause.',
      'For each observation inspect the product for one specific reproducible problem. File nothing without independent evidence. Use the exact outcome key only for a matching task. Require a failing regression test for confirmed defects only. Never change billing, prices, consent, experiment assignment or tracking. Never send messages.',
      ...(flag
        ? [
            'The only authorized experiment is ' +
              flag +
              '. It is a hypothesis, with kind="code" and defect=false. Use exactly this key. Preserve control behavior by default. Do not add dependencies or instrumentation.',
          ]
        : []),
      ...list.map((f) => f.key + ' · ' + f.title + '. ' + f.detail),
    ].join('\n'),
  };
}
