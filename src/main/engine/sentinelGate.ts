import type { Step, Task } from '../../shared/board';
import { waitingForStep } from '../../shared/initiative';
import { apart, repairedAt } from '../../shared/repairs';
import type { Entry, Policy, PullRequest } from '../../shared/sentinel';
import { isRecord } from './ask';
import { focusedSteps } from './check';
import { supported } from './criteria';
import { atWork, branchOf } from './forge';
import { load as activity } from './log';
import { missingRegression, regressionHold } from './regression';
import { stateOf } from './release';
import type { RecordOfPull } from './sentinelState';
import { autonomyOf } from './autonomy';
import { fallback } from './sentinelPolicy';
import { workflowHold } from './workflow';

export function linked(pr: PullRequest, tasks: readonly Task[]) {
  if (pr.fork) return;
  return tasks.find(
    ({ id, forged: f }) =>
      f?.ok &&
      f.pushed?.ok &&
      f.opened?.ok &&
      f.opened.number === pr.number &&
      f.branch === branchOf(id) &&
      pr.branch === f.branch &&
      f.pushed.commit === pr.head &&
      f.pushed.base === pr.target,
  );
}

/** A stale PR can have failing CI until the fixed base reaches its branch. */
function outdated({ pr, behindOnly }: RecordOfPull) {
  return (
    (behindOnly || pr.merge === 'behind') &&
    (pr.merge === 'clean' ||
      pr.merge === 'behind' ||
      (pr.merge === 'blocked' && pr.ci === 'failed')) &&
    (pr.ci === 'passed' || pr.ci === 'failed')
  );
}

function missingEvidence(saved: RecordOfPull, task: Task, managed: Entry['managed']) {
  if (!managed || !task.forged?.ok) return false;
  const checks = task.forged.checks;
  if (!checks?.ran || checks.left.length) return true;
  const { pr, review } = saved;
  const current = checks.against?.head === pr.head && checks.against.base === pr.base;
  return (
    (!current && (managed === 'existing' || !!review?.owner)) ||
    focusedSteps(task.done).some(
      (name) => !current || !checks.steps.some((s) => s.name === name && s.ok && !s.empty),
    )
  );
}

/** A verified repair or a newer pass on this base can trigger a fresh preview. */
export function repairKey(pr: PullRequest, failed: Step[], at: string, tasks: readonly Task[]) {
  let key = at;
  const fixed = new Set<string>();
  for (const repair of tasks) {
    const base = repair.repairs?.base;
    if (
      repair.repairs &&
      base?.passed &&
      base.commit === pr.base &&
      failed.some((s) => s.name === repair.repairs?.script) &&
      Date.parse(base.at) > Date.parse(at)
    ) {
      fixed.add(repair.repairs.script);
      if (Date.parse(base.at) > Date.parse(key)) key = base.at;
    }
    const landed = repairedAt(repair, pr.target);
    if (repair.repairs && landed && Date.parse(landed) > Date.parse(at))
      fixed.add(repair.repairs.script);
  }
  return failed.every((s) => fixed.has(s.name)) ? key : undefined;
}

export function preview(
  folder: string,
  saved: RecordOfPull,
  tasks: readonly Task[],
  reviewing = false,
  task = linked(saved.pr, tasks),
  release = stateOf(folder),
  missing = task && missingEvidence(saved, task, manages(folder, task, saved.pr)),
) {
  const { pr, held, review, problem } = saved;
  const made = task?.forged;
  if (
    held ||
    problem ||
    (!review && !reviewing) ||
    pr.draft ||
    !pr.main ||
    ((pr.merge !== 'clean' || pr.ci !== 'passed') && !outdated(saved)) ||
    release.workflow ||
    !task?.auto ||
    task.approval ||
    task.outside ||
    task.closed ||
    !made?.ok ||
    made.cleared ||
    made.released ||
    !made.opened?.ok ||
    made.opened.end ||
    atWork(folder, task.id) ||
    waitingForStep(tasks, task.id)
  )
    return;
  const checks = made.checks;
  if (checks?.marks || (checks?.ran && checks.workflow)) return;
  const steps = checks?.ran ? checks.steps : [];
  if (steps.some((s) => s.empty || (!s.ok && !s.alone))) return;
  const failed = steps.filter((s) => !s.ok);
  const extra = focusedSteps(task.done);
  let focused = false;
  let broken = false;
  let key = checks?.at ?? made.at;
  if (failed.length && checks) {
    const repaired = repairKey(pr, failed, checks.at, tasks);
    if (repaired) key = repaired;
    // Don't spend a sandbox run per PR rediscovering a known failure on this exact base.
    broken = tasks.some(
      ({ repairs, closed }) =>
        !closed &&
        repairs?.base?.commit === pr.base &&
        !repairs.base.passed &&
        failed.some((s) => s.name === repairs.script),
    );
    if (broken || (!saved.baseChanged && !repaired)) {
      focused =
        !!missing &&
        !saved.sensitive &&
        extra.length > 0 &&
        (!saved.focused || saved.focused === 'attempted');
      if (!focused && !saved.baseChanged && !repaired) return;
    }
  }
  const against = checks?.ran && checks.against;
  const stale = against && (against.head !== pr.head || against.base !== pr.base);
  // A new base invalidates the old pass, but cannot lift an independent release hold.
  const recoverable = missingRegression(task) && made.held?.every(regressionHold);
  if (
    !failed.length &&
    ((!stale && !missing && !recoverable && !reviewing) ||
      saved.sensitive ||
      (made.held?.length && !recoverable))
  )
    return;
  const required = focused
    ? extra
    : [...steps.map((step) => step.name), ...(checks?.ran ? checks.left : []), ...extra];
  return {
    id: task.id,
    at: made.at,
    worker: made.worker ?? 'forge',
    steps,
    broken: broken && !focused,
    required,
    focused,
    previous: checks?.at,
    key,
  };
}

function waiting(item: RecordOfPull, full: boolean) {
  return full && !!item.retryAfter && Date.parse(item.retryAfter) > Date.now();
}

export function due(
  item: RecordOfPull,
  next: NonNullable<ReturnType<typeof preview>>,
  full: boolean,
) {
  if (next.broken) return false;
  const tried = next.focused ? item.focused : item.retried === next.key;
  return !tried || (full && !waiting(item, full));
}

// Older worker pushes and manual pushes look alike on the board. Only the
// actual job log can tell them apart. Never use reconstructed activity here.
function manages(folder: string, task: Task, pr: PullRequest): Entry['managed'] {
  const made = task.forged;
  if (
    !task.auto ||
    task.approval ||
    task.outside ||
    task.closed ||
    !made?.ok ||
    !made.opened?.ok ||
    made.opened.end ||
    !made.pushed?.ok ||
    made.cleared ||
    made.released
  )
    return;
  const { routed, at } = made.opened;
  if (routed) return routed === pr.head ? 'routed' : undefined;
  if (
    Date.parse(made.pushed.at) < Date.parse(made.at) ||
    Date.parse(at) < Date.parse(made.pushed.at)
  )
    return;
  const lines: readonly unknown[] = activity(folder);
  const end = lines.find((line) => isRecord(line) && line.did === 'ended' && line.task === task.id);
  if (
    isRecord(end) &&
    end.who === (made.worker ?? 'forge') &&
    end.end === 'pushed' &&
    end.pull === pr.number &&
    typeof end.at === 'string' &&
    Date.parse(end.at) >= Date.parse(at)
  )
    return 'existing';
}

/** Blockers prevent even an owner click in the app. Manual reasons require that click. */
export function entry(
  folder: string,
  saved: RecordOfPull,
  policy: Policy,
  tasks: readonly Task[],
): Entry {
  const { pr, held, problem, attempts } = saved;
  const task = linked(pr, tasks);
  const made = task?.forged;
  const blockers: string[] = [],
    manual: string[] = [];
  const release = stateOf(folder);
  const against = made?.ok && made.checks?.ran && made.checks.against;
  const rechecked = against && against.head === pr.head && against.base === pr.base;
  const reread = rechecked && saved.reviewedChecks !== made.checks?.at;
  const affected =
    against || (made?.ok && made.checks?.ran && made.checks.steps.some((s) => !s.ok && s.alone));
  const managed = task && manages(folder, task, pr);
  const needsChecks = task && missingEvidence(saved, task, managed);
  const retry = task && preview(folder, saved, tasks, false, task, release, needsChecks);
  // Only the mechanical lag flag can clear. A reviewer concern, an overlapping
  // edit or GitHub requiring a branch update still needs its usual resolution.
  const independent =
    rechecked &&
    against.samePatch &&
    saved.behindOnly &&
    !saved.sensitive &&
    saved.review &&
    !saved.review.findings.length &&
    saved.reviewedChecks === made.checks?.at &&
    pr.merge === 'clean' &&
    pr.ci === 'passed' &&
    pr.method === 'merge';
  const review = independent && saved.review ? { ...saved.review, owner: false } : saved.review;
  const update =
    rechecked &&
    !independent &&
    outdated(saved) &&
    review &&
    !review.findings.length &&
    (!review.owner || saved.behindOnly);
  let mayCorrect = false;
  let owner = false;
  if (held) blockers.push('On hold until you resume this PR.');
  if (pr.draft) blockers.push('Waiting for the author to mark this PR ready.');
  if (!pr.main) blockers.push('Review this target branch on GitHub.');
  if (!review) blockers.push(problem || 'Waiting for Sentinel to review this revision.');
  const repairableLag = saved.behindOnly && (pr.merge === 'conflicts' || review?.findings.length);
  if (review?.owner && !update && !repairableLag)
    manual.push('Sensitive change or uncertain review. Check the diff before merging.');
  if (pr.fork) manual.push('This PR comes from a fork.');
  if (!task || !made?.ok || !made.opened?.ok) {
    manual.push('Only changes routed by GritShip qualify for automation.');
  } else {
    if (task.closed || made.opened.end || made.released)
      blockers.push('This task or release has already ended.');
    if (atWork(folder, task.id)) blockers.push('The task is still running.');
    const wait = waitingForStep(tasks, task.id);
    if (wait) blockers.push(wait);
    for (const hold of made.held ?? []) blockers.push(hold.said);
    const checks = made.checks;
    if (retry && saved.retried === retry.key)
      blockers.push('The last recheck did not pass. Review the task or try again.');
    if (against && !rechecked)
      blockers.push('Local checks passed on a different revision. Recheck this merge.');
    const browser = workflowHold(release.workflow, checks);
    if (browser && !blockers.includes(browser)) blockers.push(browser);
    if (
      !checks?.ran ||
      checks.marks ||
      checks.left.length ||
      !checks.steps.length ||
      checks.steps.some((s) => !s.ok || s.empty) ||
      (checks.workflow && checks.workflow.status !== 'passed')
    )
      blockers.push('Local checks are incomplete or failing.');
    const read =
      made.review?.read && made.review.then === 'fixed' ? made.review.again : made.review;
    if (!read?.read || read.found.length || !read.tree || !supported(task, read.criteria))
      manual.push('Local review is incomplete.');
    // Deployment settings apply only to the merge. An eligible branch correction
    // still requires a complete local reading and a non-sensitive Sentinel review.
    mayCorrect = !!managed && !manual.length && !saved.sensitive && !reread;
    const shared = checks?.ran && checks.steps.some((s) => !s.ok && s.alone) && apart(checks.steps);
    owner =
      !!manual.length ||
      !managed ||
      !!made.held?.some((hold) => hold.stops !== 'release' || hold.said !== shared);
    if (!managed) manual.push('This task was not cleared for automatic release.');
    else if (needsChecks || reread)
      manual.push('Automatic merging waits for checks and review on the proposed merge.');
    if (
      !release.on ||
      release.script ||
      ((!policy.requirePull || !release.url) && !fallback(folder))
    ) {
      owner = true;
      manual.push('Automatic merges require PR routing and auto-deploy without a live script.');
    }
  }
  const correction =
    review && (review.findings.length || pr.ci === 'failed' || pr.merge === 'conflicts');
  const full = autonomyOf(folder)?.mode === 'full';
  const exhausted = attempts >= 2 && !full;
  const editable = !!(
    task?.auto &&
    !task.outside &&
    made?.ok &&
    !made.cleared &&
    !blockers.length &&
    !exhausted &&
    pr.approval !== 'changes'
  );
  const canUpdate = update && editable && !review.findings.length && pr.approval !== 'unknown';
  const canFix = !!(correction && editable && !update);
  if (update) blockers.push('Update the branch with the repaired base before merging.');
  if ((correction || update) && exhausted)
    blockers.push('Two corrections attempted. Review the remaining findings.');
  else if (review?.findings.length) blockers.push('Resolve the review findings before merging.');
  if (pr.ci !== 'passed')
    blockers.push(
      { pending: 'Waiting for CI.', failed: 'CI failed.', missing: 'No CI checks reported.' }[
        pr.ci
      ],
    );
  if (pr.approval !== 'approved' && pr.approval !== 'none')
    blockers.push(
      {
        required: 'GitHub requires another approval.',
        changes: 'A reviewer requested changes.',
        unknown: 'GitHub review status is incomplete.',
      }[pr.approval],
    );
  if (pr.merge !== 'clean' && !(update && pr.merge === 'behind'))
    blockers.push(
      {
        conflicts: 'Resolve merge conflicts.',
        behind: 'Update the branch on GitHub.',
        blocked: 'GitHub is blocking this merge.',
        unknown: 'GitHub is calculating mergeability.',
      }[pr.merge],
    );
  if (!pr.method) blockers.push('No supported merge method is enabled.');
  const automaticFix = mayCorrect && (canFix || canUpdate);
  // Use one decision for the queue, the scheduler and the next pass. A recheck button
  // can still be available when the automatic attempt has already been spent.
  function next(): Entry['next'] {
    if (held || pr.draft || policy.mode === 'off') return 'wait';
    if (!review || reread || saved.focused === 'passed') {
      if (!problem || (full && made && !waiting(saved, full))) return 'review';
      return full && made ? 'wait' : 'owner';
    }
    if (policy.mode === 'autonomous' && task) {
      if (automaticFix) return waiting(saved, full) ? 'wait' : canUpdate ? 'update' : 'fix';
      if (retry && due(saved, retry, full)) return 'recheck';
      if (!manual.length && !blockers.length) return 'merge';
      if (retry && (full || retry.broken) && !owner) return 'wait';
    }
    if (
      owner ||
      !task ||
      !made?.ok ||
      !made.opened?.ok ||
      !pr.method ||
      !blockers.length ||
      canFix ||
      canUpdate ||
      review.findings.length ||
      pr.approval === 'changes' ||
      pr.ci === 'failed' ||
      pr.merge === 'conflicts' ||
      !pr.main ||
      (retry && !full)
    )
      return 'owner';
    return 'wait';
  }
  return {
    ...pr,
    next: next(),
    held,
    review,
    problem,
    blockers,
    manual,
    canFix,
    ...(canUpdate && { canUpdate: true }),
    ...(affected && { rechecked: !!rechecked }),
    ...(retry && { canRecheck: true }),
    ...(managed && { managed }),
    ...(automaticFix && { automaticFix: true }),
    ...(needsChecks && retry && { needsChecks: true }),
    ...(retry?.focused
      ? { focused: saved.focused === 'attempted' ? ('failed' as const) : ('ready' as const) }
      : saved.focused === 'passed' || saved.focused === 'reviewed'
        ? { focused: 'passed' as const }
        : {}),
    ...(task && made?.ok ? { task: { id: task.id, worker: made.worker ?? 'forge' } } : {}),
  };
}
