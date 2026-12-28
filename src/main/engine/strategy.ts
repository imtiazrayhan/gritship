import { guide, lower, verificationPlan } from '../../shared/purpose';
import { affectedByCheck } from '../../shared/repairs';
import { initiativeOf, prerequisite } from '../../shared/initiative';
import type { Task } from '../../shared/board';
import type { Finding, Metric, Outcomes } from '../../shared/outcomes';
import type { Profile } from '../../shared/profile';
import { projectType } from '../../shared/product';
import type { Lesson, Strategy } from '../../shared/strategy';
import type { Draft } from '../../shared/signal';
import { allocate, type Usage } from './budget';
import { skippedResources } from './backlinks';
import { searchPriority } from './pulse';
import { analyze } from './impact';
import { byMetric, objective, objectives, recall } from './memory';
import { alignment, historyBrief, workHistory } from './knowledge';
import { placesOf } from './places';
import { loadOutcomes } from './outcomeState';

const byStage = {
  development: 'Build',
  launch: 'Acquire',
  growth: 'Activate',
  maturity: 'Retain',
} as const;
const publishing: typeof guide = {
  Build: {
    action: 'Repair a broken page, template or link in the reading path.',
    measure: 'Check the rendered page and the affected links.',
  },
  Acquire: {
    action: 'Help readers find an existing answer before proposing a new article.',
    measure: 'Check incoming links and compare search clicks when available.',
  },
  Activate: {
    action: 'Help a reader complete the next step in a guide.',
    measure: 'Follow the instructions from start to finish.',
  },
  Retain: {
    action: 'Check a returning reader can still rely on the answer.',
    measure: 'Verify time-sensitive facts against current sources.',
  },
};
type PlanningProfile = Pick<Profile, 'intelligence' | 'brief' | 'typeOverride' | 'classification'>;
const resultNotes = {
  winner: 'Preserve the winning activation behavior in future changes.',
  loser: 'The variant reduced activation. Investigate friction before proposing another version.',
  hold: 'Review measurement and error signals before another rollout.',
  inconclusive:
    'The comparison did not establish a winner. Recheck sample size and the hypothesis.',
  stopped: 'The owner stopped the comparison.',
};

function experiments(report: Outcomes | undefined, tasks: readonly Task[]): Lesson[] {
  return (report?.automation?.history ?? []).map((h) => {
    const task = tasks.find((t) => t.key === h.flag && !t.agent && !t.outside && t.by !== 'you');
    const signup = h.target?.metric === 'conversion';
    return {
      task: task?.id ?? 0,
      at: h.at,
      objective: byMetric[h.target?.metric ?? 'activation'],
      result: h.decision,
      detail:
        (task ? task.title + ' — ' : '') +
        (signup
          ? resultNotes[h.decision].replace('activation', 'signup')
          : resultNotes[h.decision]),
    };
  });
}

function observed(report: Outcomes | undefined): Lesson[] {
  return (report?.findings ?? []).flatMap((f) => {
    if (!f.event || !f.task || f.after === undefined || f.baseline === undefined) return [];
    const direction =
      f.after > f.baseline ? 'rose' : f.after < f.baseline ? 'fell' : 'was unchanged';
    return [
      {
        task: f.task,
        objective: byMetric[f.metric],
        at: f.event,
        result: 'observed' as const,
        trend:
          f.after === f.baseline
            ? 'unchanged'
            : lower(f.metric) === f.after < f.baseline
              ? 'improved'
              : 'worsened',
        detail:
          f.title + ' ' + direction + ' after this change. Other factors may have contributed.',
      },
    ];
  });
}

function choose(
  open: readonly Task[],
  findings: Finding[],
  profile: PlanningProfile,
  failed: Map<number, number>,
  goal?: Metric,
  search?: ReturnType<typeof searchPriority>,
): Pick<Strategy, 'focus' | 'reason' | 'lead'> {
  const urgent = open.find((t) => t.priority === 'p1');
  if (urgent)
    return {
      focus: objective(urgent),
      reason:
        'Task #' + urgent.id + ' has the highest urgency. Resolve it before lower-priority work.',
    };
  const first = findings[0];
  if (search?.behind && first?.priority !== 'p1' && (!first || first.metric !== goal))
    return { focus: 'Acquire', reason: search.reason, lead: search.lead };
  if (first)
    return {
      lead: 'Radar',
      focus: byMetric[first.metric],
      reason:
        first.title +
        (goal === first.metric
          ? ' needs attention against your current goal.'
          : first.declinePoints !== undefined
            ? ' fell by ' +
              first.declinePoints +
              ' percentage points. Investigate where users drop out.'
            : ' needs investigation based on a recent reading.'),
    };
  const repeat = open.find((t) => (failed.get(t.id) ?? 0) >= 2);
  if (repeat)
    return {
      focus: objective(repeat),
      reason:
        'Checks failed repeatedly on task #' +
        repeat.id +
        '. Isolate the cause before another attempt.',
    };
  if (search) return { focus: 'Acquire', reason: search.reason, lead: search.lead };
  if (projectType(profile) === 'publishing')
    return {
      focus: 'Acquire',
      lead: 'Beacon',
      reason: 'Review the archive for useful answers that readers may have trouble finding.',
    };
  const stage = profile.intelligence?.stage;
  if (stage && stage !== 'unknown')
    return {
      focus: byStage[stage],
      reason: 'The project reading suggests ' + stage + '. ' + guide[byStage[stage]].action,
    };
  const firstTask = open[0];
  return firstTask
    ? {
        focus: objective(firstTask),
        reason: 'Task #' + firstTask.id + ' leads the open board by priority and age.',
      }
    : {
        focus: 'Build',
        reason:
          'Start by verifying the core user journey. No open task establishes a higher priority.',
      };
}

// These are tie breakers within the same priority and strategic rank. Count
// concrete signals once so verbose tasks cannot win by repeating claims.
function assess(task: Task, failed: number, downstream: number, brief?: Profile['brief']) {
  if (task.outside) return { score: 0 };
  const { core, pain } = alignment(task, brief);
  const citations = placesOf(task.evidence ?? '').length;
  const risk =
    /\b(database|migration|billing|payments?|checkout|secrets?|credentials?|authentication|permissions?|delete|destructive)\b/i.test(
      task.title + ' ' + task.todo,
    );
  const benefit = task.repairs
    ? 'restores a check'
    : task.defect
      ? 'reported defect'
      : task.why
        ? 'benefit stated'
        : 'benefit unclear';
  const support = citations ? 2 : task.evidence ? 1 : 0;
  const effort = Math.min(3, Math.max(0, citations - 1));
  const score =
    (task.defect || task.repairs ? 2 : task.why ? 1 : 0) +
    support +
    Number(core) +
    Number(downstream > 0) +
    Number(pain) +
    Number(!!task.done) -
    effort -
    (risk ? 2 : 0) -
    Math.min(3, failed);
  const assessment = [
    benefit,
    core ? 'core workflow' : '',
    downstream ? 'affects ' + downstream + (downstream === 1 ? ' other task' : ' other tasks') : '',
    pain ? 'customer pain point' : '',
    citations
      ? citations + (citations === 1 ? ' file cited' : ' files cited')
      : task.evidence
        ? 'evidence supplied'
        : 'no evidence cited',
    task.done ? 'acceptance criteria supplied' : 'no acceptance criteria',
    risk ? 'sensitive change' : '',
    failed ? failed + (failed === 1 ? ' failed check' : ' failed checks') : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return { score, assessment };
}

export function plan(
  folder: string,
  tasks: readonly Task[],
  profile: PlanningProfile,
  now: Date,
  drafts?: readonly Draft[],
  usage?: Usage,
) {
  const { lessons, failures, unavailable } = recall(folder, tasks);
  const aimsFor = projectType(profile) === 'publishing' ? publishing : guide;
  const warnings: string[] = [];
  if (unavailable)
    warnings.push('Saved memory could not be read. Only current board records are available.');
  let report: Outcomes | undefined;
  try {
    report = analyze(loadOutcomes(folder), tasks, now);
  } catch {
    warnings.push('Product measurements could not be read.');
  }
  const findings = report?.findings.filter((f) => !f.event) ?? [];
  const start = now.toISOString().slice(0, 10);
  const goal = report?.goal;
  const open = tasks
    .filter((t) => !t.closed && !t.forged?.ok && prerequisite(tasks, t.id) === null)
    .sort((a, b) => a.priority.localeCompare(b.priority) || a.id - b.id);
  const search = searchPriority(folder, now, drafts && skippedResources(drafts, now));
  const { focus, reason, lead } = choose(
    open,
    findings,
    profile,
    failures,
    goal && goal.deadline >= start ? goal.metric : undefined,
    search,
  );
  const linked = findings.flatMap((f) => (f.task ? [f.task] : []));
  const match =
    search?.key &&
    open.find(
      (t) => t.key === search.key && t.kind === 'content' && t.agent === 'growth' && !t.outside,
    );
  if (match && focus === 'Acquire') {
    if (search.behind) linked.unshift(match.id);
    else linked.push(match.id);
  }
  const rank = (task: Task) => {
    const index = linked.indexOf(task.id);
    return index >= 0 ? index : linked.length + Number(objective(task) !== focus);
  };
  // Use known dependants as evidence of reach. User counts cannot be inferred from a task description.
  const affected = affectedByCheck(tasks);
  const assessments = new Map(
    open.map((t) => {
      const steps = initiativeOf(tasks, t.id)?.steps;
      const downstream = t.repairs
        ? (affected.get(t.repairs.script)?.length ?? 0)
        : steps
          ? steps.length - steps.indexOf(t.id) - 1
          : 0;
      return [t.id, assess(t, failures.get(t.id) ?? 0, downstream, profile.brief)];
    }),
  );
  const merit = (t: Task) => assessments.get(t.id)?.score ?? 0;
  // Owner permissions, prior attempts and urgency are still applied by pick().
  const ordered = open.sort(
    (a, b) =>
      a.priority.localeCompare(b.priority) ||
      rank(a) - rank(b) ||
      (a.priority === 'p1' ? 0 : merit(b) - merit(a)) ||
      a.id - b.id,
  );
  const recent = [...experiments(report, tasks), ...observed(report), ...lessons].sort((a, b) =>
    b.at.localeCompare(a.at),
  );
  const budget = usage
    ? allocate(
        { focus, lead, lessons: recent, stage: profile.intelligence?.stage },
        tasks,
        ordered,
        now,
        usage,
        open[0]?.priority === 'p1' || findings[0]?.priority === 'p1',
      )
    : undefined;
  const preferred = ordered.map((task) => task.id);
  const buckets = objectives
    .map((o) => {
      const matching = ordered.filter((t) => objective(t) === o);
      const finding = findings.find((f) => byMetric[f.metric] === o);
      const target =
        goal && finding?.metric === goal.metric && goal.deadline >= start ? goal : null;
      const currency = report?.readings.find((r) => r.config.source === 'stripe')?.config;
      const unit =
        target?.metric === 'errors'
          ? ' errors'
          : (target?.metric === 'net' || target?.metric === 'mrr') && currency?.source === 'stripe'
            ? ' ' + currency.currency.toUpperCase()
            : '%';
      const measure =
        target && finding
          ? finding.title +
            ' · ' +
            target.baseline.toFixed(2).replace(/\.00$/, '') +
            unit +
            ' baseline, target ' +
            target.target +
            unit +
            ' by ' +
            target.deadline +
            '.'
          : aimsFor[o].measure;
      return { objective: o, count: matching.length, ...aimsFor[o], measure };
    })
    .sort(
      (a, b) => Number(b.objective === focus) - Number(a.objective === focus) || b.count - a.count,
    );
  const date = (offset: number) =>
    new Date(Date.parse(start) + offset * 86400000).toISOString().slice(0, 10);
  const aims = [
    aimsFor[focus].action,
    'Test the smallest change and check for regressions.',
    'Verify shipped work and inspect the next obstacle.',
    'Compare results with the baseline and revise priorities.',
  ];
  const weeks = aims.map((aim, i) => ({
    start: date(i * 7),
    end: date(i === 3 ? 29 : i * 7 + 6),
    aim,
    tasks: ordered.slice(i * 3, i * 3 + 3).map((t) => ({
      id: t.id,
      objective: objective(t),
      assessment: assessments.get(t.id)?.assessment,
      why: !t.auto
        ? 'Needs owner input.'
        : failures.has(t.id)
          ? 'Reproduce the earlier failure first.'
          : linked.includes(t.id)
            ? 'Linked to a current measurement.'
            : t.priority === 'p1'
              ? 'High urgency.'
              : budget?.on && budget.explore && objective(t) !== focus
                ? 'Exploration outside the current focus.'
                : budget?.on && budget.tasks[0]?.name === objective(t)
                  ? 'Highest remaining weekly share.'
                  : objective(t) === focus
                    ? 'Supports the current focus.'
                    : 'Next by priority.',
    })),
  }));
  const strategy: Strategy = {
    start,
    end: date(29),
    weeks,
    objectives: buckets,
    focus,
    reason,
    ...(lead ? { lead } : {}),
    ...(budget ? { budget } : {}),
    history: workHistory(tasks, recent),
    observations: report?.findings.flatMap(({ task, metric, title, event, baseline, after }) =>
      task && event && baseline !== undefined
        ? [{ task, metric, title, event, baseline, after }]
        : [],
    ),
    lessons: recent.slice(0, 12),
    ...(warnings.length ? { warning: warnings.join(' ') } : {}),
  };
  return { strategy, preferred, failures };
}

// Keep the brief stable across calendar days. Never send saved task text, provider
// readings or the owner's private notes to a different job through the plan.
export function guidance(strategy: Strategy, repository = false) {
  const counts = strategy.lessons.slice(0, 6).map((x) => x.objective + ' ' + x.result);
  return [
    '30-day focus: ' +
      strategy.focus +
      '. ' +
      (strategy.objectives.find((o) => o.objective === strategy.focus)?.action ??
        guide[strategy.focus].action),
    counts.length
      ? 'Recent outcomes, newest first: ' +
        counts.join(', ') +
        '. Investigate failures before retrying. Preserve proven wins. A release alone does not prove business impact.'
      : '',
    repository ? historyBrief(strategy.history) : '',
    'This is planning context only. Respect the owner’s directions, task scope and approval rules.',
  ]
    .filter(Boolean)
    .join('\n');
}
export function assignment(folder: string, task: Task, tasks: readonly Task[] = []) {
  const o = objective(task);
  const related =
    task.outside || (task.agent && task.agent !== 'growth')
      ? []
      : tasks.filter((t) => t.id !== task.id);
  const { failures, lessons } = recall(folder, [...related, task]);
  return [
    'Objective: ' + o + '. ' + verificationPlan(task),
    historyBrief(workHistory(related, lessons, task)),
    'Stay within this task. Do not expand the change to achieve the broader objective.',
    failures.has(task.id)
      ? 'A previous check failed on this task. Reproduce the failure and add a regression check before retrying.'
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}
