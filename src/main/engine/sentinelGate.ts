import path from 'node:path';
import type { Step, Task } from '../../shared/board';
import { waitingForStep } from '../../shared/initiative';
import {
  affectedByCheck,
  apart,
  judgedByGitHub,
  publication,
  repairCauses,
  repairedAt,
  repairsCheck,
} from '../../shared/repairs';
import type { Entry, Policy, PullRequest } from '../../shared/sentinel';
import { foreign, strangersIn } from '../../shared/strangers';
import { isRecord } from './ask';
import { focusedSteps, KNOWN } from './check';
import { judged, supported } from './criteria';
import { stillHeld } from './diffGate';
import { atWork, branchOf, incompleteCorrection, lastReading, repairableHolds } from './forge';
import { load as activity } from './log';
import { find } from './profile';
import { missingRegression, passing, regressionHold, regressionId } from './regression';
import { effective as releaseOf } from './release';
import { routineRepair, verifiableHolds } from './sentinelRecovery';
import type { RecordOfPull } from './sentinelState';
import { autonomyOf } from './autonomy';
import { fallback, policy as policyOf, useLocalChecks } from './sentinelPolicy';
import { workflowHold } from './workflow';

export function linked(pr: PullRequest, tasks: readonly Task[]) {
  if (pr.fork) return;
  return tasks.find((task) => {
    const f = publication(task);
    return (
      f?.ok &&
      f.pushed?.ok &&
      f.opened?.ok &&
      f.opened.number === pr.number &&
      f.branch === branchOf(task.id) &&
      pr.branch === f.branch &&
      f.pushed.commit === pr.head &&
      f.pushed.base === pr.target
    );
  });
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

/** In a project with full autonomy nobody looks at GritShip's own PR before it merges. The
 * marks that ask for the owner stay saved, for a project that leaves full autonomy. */
export function unattended(folder: string, policy: Policy, managed: Entry['managed']) {
  return !!managed && policy.mode === 'autonomous' && autonomyOf(folder)?.mode === 'full';
}

/** Permission to ask the worker for a repair of a PR that needs a look. Without an owner who
 * looks, full autonomy has to include it. */
export function mayRepair(folder: string, policy: Policy, managed: Entry['managed']) {
  return (
    !!managed &&
    policy.mode === 'autonomous' &&
    (policy.repairForReview === true || unattended(folder, policy, managed))
  );
}

/** The checks for which GitHub's own run on the exact head of a PR counts. Green CI also means
 * that no checks of this Mac stand in for it. A repair has to pass its check on this Mac. */
export function fromGitHub(pr: PullRequest, task: Task, tasks: readonly Task[]) {
  return pr.ci === 'passed'
    ? (pr.ran ?? []).filter((name) => !repairsCheck(task, name, pr.base, tasks))
    : [];
}

/** The checks that do not keep a correction on this Mac, because GitHub judges the new commit. After
 * failed CI it is enough that GitHub judges them on this head. That is never a reason to merge. */
export function leftToGitHub(pr: PullRequest, task: Task, tasks: readonly Task[]) {
  return pr.ci === 'failed' && !pr.ciUnavailable
    ? (pr.runs ?? []).filter((name) => !repairsCheck(task, name, pr.base, tasks))
    : fromGitHub(pr, task, tasks);
}

function missingEvidence(
  saved: RecordOfPull,
  task: Task,
  managed: Entry['managed'],
  alone: boolean,
  insteadOfCi: boolean,
  taken: readonly string[],
) {
  if (!managed || !task.forged?.ok) return false;
  const checks = publication(task)?.checks;
  if (!checks?.ran || checks.left.length) return true;
  const { pr, review } = saved;
  const current = checks.against?.head === pr.head && checks.against.base === pr.base;
  return (
    // One that fails without the change too waits for its repair, and not for another run.
    (insteadOfCi &&
      (!current ||
        !checks.steps.some((s) => s.name === 'test') ||
        checks.steps.some((s) => s.empty || (!s.ok && !s.alone)))) ||
    // A repair stays unverified also when its checks failed. Full autonomy needs a new pass. So
    // does a repair of a check that passes on the default branch by now.
    (!current &&
      (managed === 'existing' ||
        !!review?.owner ||
        (alone && (!!saved.unverifiedRepair || !!task.repairs?.base?.passed)))) ||
    focusedSteps(task.done).some(
      (name) =>
        !current ||
        !checks.steps.some(
          (s) => s.name === name && ((s.ok && !s.empty) || judgedByGitHub(s, taken)),
        ),
    )
  );
}

/** A verified repair or a newer pass on this base can trigger a fresh preview. */
export function repairKey(
  pr: PullRequest,
  failed: Pick<Step, 'name'>[],
  at: string,
  tasks: readonly Task[],
) {
  let key = at;
  const fixed = new Set<string>();
  for (const repair of tasks) {
    if (repair.repairs?.replacedBy) continue;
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

export function sharedChecks({ failure, pendingChecks = [] }: RecordOfPull) {
  return failure?.shared && !pendingChecks.includes(failure.script)
    ? [...pendingChecks, failure.script]
    : pendingChecks;
}

/** A preview may fail even when the worker's original checks were green. Keep
 * that evidence separate from the worker's results and count each task once. */
export function blockedByCheck(
  folder: string,
  tasks: readonly Task[],
  pulls: readonly RecordOfPull[],
) {
  const previews = new Map<number, string[]>();
  for (const item of pulls) {
    const scripts = sharedChecks(item);
    if (!scripts.length || item.held || item.pr.draft || !item.pr.main) continue;
    const task = linked(item.pr, tasks);
    if (!task || !manages(folder, task, item)) continue;
    previews.set(
      task.id,
      scripts.filter((script) => task.repairs?.script !== script),
    );
  }
  return affectedByCheck(tasks, previews);
}

function baseline(
  saved: RecordOfPull,
  failed: Step[],
  tasks: readonly Task[],
  task: Task,
  taken: readonly string[],
) {
  const { pr } = saved;
  const shared = sharedChecks(saved).filter((name) => !taken.includes(name));
  const affected = [...failed, ...shared.map((name) => ({ name }))];
  if (!affected.length || !task.forged?.ok) return;
  const broken = tasks.some(
    ({ repairs, closed }) =>
      !closed &&
      !repairs?.replacedBy &&
      repairs?.base?.commit === pr.base &&
      !repairs.base.passed &&
      affected.some((s) => s.name === repairs.script) &&
      !repairsCheck(task, repairs.script, pr.base, tasks),
  );
  const at = task.forged.checks?.at ?? task.forged.at;
  return { affected, broken, repaired: repairKey(pr, affected, at, tasks) };
}

export function preview(
  folder: string,
  saved: RecordOfPull,
  tasks: readonly Task[],
  reviewing = false,
  task = linked(saved.pr, tasks),
  release = releaseOf(folder),
  managed = task && manages(folder, task, saved),
  repairForReview = mayRepair(folder, policyOf(folder), managed),
) {
  const { pr, held, review, problem } = saved;
  const made = task?.forged;
  if (
    held ||
    problem ||
    review?.decision ||
    (!review && !reviewing) ||
    pr.draft ||
    !pr.main ||
    ((pr.merge !== 'clean' || pr.ci !== 'passed') &&
      !outdated(saved) &&
      !useLocalChecks(pr, policyOf(folder))) ||
    release.workflow ||
    !task?.auto ||
    task.approval ||
    foreign(task) ||
    task.closed ||
    !made?.ok ||
    made.repair ||
    made.cleared ||
    made.released ||
    task.repairs?.replacedBy ||
    !made.opened?.ok ||
    made.opened.end ||
    atWork(folder, task.id) ||
    waitingForStep(tasks, task.id)
  )
    return;
  const checks = made.checks;
  if (checks?.marks || (checks?.ran && checks.workflow)) return;
  const alone = unattended(folder, policyOf(folder), managed);
  const insteadOfCi = alone && useLocalChecks(pr, policyOf(folder));
  const taken = managed ? fromGitHub(pr, task, tasks) : [];
  const missing = missingEvidence(saved, task, managed, alone, insteadOfCi, taken);
  const steps = checks?.ran ? checks.steps : [];
  if (!insteadOfCi && steps.some((s) => s.empty || (!s.ok && !s.alone))) return;
  const judged = steps.filter((s) => judgedByGitHub(s, taken));
  const failed = steps.filter((s) => !s.ok && s.alone && !judged.includes(s));
  const extra = focusedSteps(task.done);
  let focused = false;
  const base = baseline(saved, failed, tasks, task, taken);
  if (base) {
    const { broken, repaired } = base;
    // Don't spend a sandbox run per PR rediscovering a known failure on this exact base.
    if (broken || (!saved.baseChanged && !repaired)) {
      focused =
        !!missing &&
        !saved.sensitive &&
        extra.length > 0 &&
        (!saved.focused || saved.focused === 'attempted');
      if (!focused && !saved.baseChanged && !repaired && !saved.failure?.shared) return;
    }
  }
  const against = checks?.ran && checks.against;
  const stale = against && (against.head !== pr.head || against.base !== pr.base);
  // A new base invalidates the old pass, but cannot lift an independent release hold.
  const said = apart(judged);
  const holds = stillHeld(made.held, alone && !strangersIn(task)).filter(
    (h) => !said || h.stops !== 'release' || h.said !== said,
  );
  const recoverable = missingRegression(task) && holds.every(regressionHold);
  if (
    !failed.length &&
    ((!stale && !missing && !recoverable && !reviewing && !saved.failure && !saved.pendingChecks) ||
      (saved.sensitive && !repairForReview) ||
      (holds.length && !recoverable))
  )
    return;
  const required = focused
    ? extra
    : [
        ...steps.map((step) => step.name),
        ...(checks?.ran ? checks.left : []),
        ...extra,
        ...sharedChecks(saved),
        ...(insteadOfCi ? ['test'] : []),
      ].filter((name) => !judged.some((s) => s.name === name));
  return {
    id: task.id,
    at: made.at,
    worker: made.worker ?? 'forge',
    steps,
    broken: !!base?.broken && !focused,
    required,
    taken: focused ? [] : taken,
    focused,
    previous: checks?.at,
    key: base?.repaired ?? checks?.at ?? made.at,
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

// A reconstructed Activity row is never permission. Recovery needs the original
// assignment, the private push ref and the independently reviewed Git tree.
function manages(folder: string, task: Task, { pr, recovered }: RecordOfPull): Entry['managed'] {
  const made = publication(task);
  const pending = task.forged?.ok && task.forged.repair;
  if (
    pending &&
    (pending.added !== task.added ||
      pending.repo !== find(path.basename(folder), path.dirname(folder))?.repo)
  )
    return;
  if (
    !task.auto ||
    task.approval ||
    foreign(task) ||
    task.closed ||
    task.repairs?.replacedBy ||
    !made?.ok ||
    !made.opened?.ok ||
    made.opened.end ||
    !made.pushed?.ok ||
    made.cleared ||
    made.released
  )
    return;
  const { routed, existing, at } = made.opened;
  if (routed) return routed === pr.head ? 'routed' : undefined;
  if (existing) return existing === pr.head ? 'existing' : undefined;
  if (pending) return pending.existing ? 'existing' : undefined;
  if (
    Date.parse(made.pushed.at) < Date.parse(made.at) ||
    Date.parse(at) < Date.parse(made.pushed.at)
  )
    return;
  if (recovered) {
    const read = lastReading(made.review);
    if (
      policyOf(folder).repairForReview &&
      recovered.id === task.id &&
      recovered.added === task.added &&
      recovered.at === made.at &&
      read?.read &&
      !read.found.length &&
      read.tree === recovered.tree &&
      supported(task, read.criteria)
    )
      return 'existing';
    return;
  }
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

/**
 * Why nobody needs a PR of GritShip any more, or undefined. In a project with full autonomy Sentinel
 * closes such a PR. There are two reasons: the check that it repairs passes on the present commit of
 * the default branch, or a newer repair replaces it, and that one has landed or has a PR of its own.
 */
export function unneeded(
  folder: string,
  saved: RecordOfPull,
  policy: Policy,
  tasks: readonly Task[],
  task = linked(saved.pr, tasks),
) {
  const { pr, held } = saved;
  if (
    policy.mode !== 'autonomous' ||
    autonomyOf(folder)?.mode !== 'full' ||
    held ||
    pr.draft ||
    !pr.main ||
    !task?.repairs ||
    atWork(folder, task.id)
  )
    return;
  const { replacedBy, ...repairs } = task.repairs;
  // A task that another one replaces has no automatic work left. Its PR is still GritShip's own.
  if (!manages(folder, { ...task, repairs }, saved)) return;
  const { script, base } = repairs;
  if (base?.passed && base.commit === pr.base)
    return {
      why:
        (KNOWN.some((name) => name === script)
          ? 'The ' + script + ' check'
          : 'The check that this PR repairs') +
        ' passes on the default branch now, so nobody needs this repair any more.',
    };
  const next = replacedBy && tasks.find((t) => t.id === replacedBy);
  const made = next && next.closed?.as !== 'unwanted' && publication(next);
  if (!made || !made.pushed?.ok) return;
  if (
    (made.released?.ok && !made.released.undo) ||
    (made.opened?.ok && made.opened.end?.as === 'merged')
  )
    return {
      why: 'A newer change replaces this one. It is on the default branch already.',
    };
  if (made.opened?.ok && !made.opened.end)
    return {
      why: 'A newer change replaces this one: #' + made.opened.number + '.',
      // The list of GitHub knows whether that PR is still open.
      by: made.opened.number,
    };
}

/** True when a local reading found nothing wrong and knows each present criterion of the task. */
const readLocally = (task: Task, read = lastReading(publication(task)?.review)) =>
  !!read?.read && !read.found.length && !!read.tree && supported(task, read.criteria);

/**
 * True when the review of Sentinel has to take the place of the local reading. Nobody looks at a PR
 * in full autonomy, so a reading that is missing or does not know the present criteria waits for
 * nobody. One that found a defect still counts.
 */
export function unread(task: Task, alone: boolean) {
  const read = lastReading(publication(task)?.review);
  return alone && !(read?.read && read.found.length) && !readLocally(task, read);
}

/** Count only PRs whose branch the team can still work on. A name alone is never proof. */
export function inBacklog(folder: string, item: RecordOfPull, tasks: readonly Task[]) {
  const { pr } = item;
  if (item.held || pr.draft || !pr.main) return false;
  const task = linked(pr, tasks);
  return !!task && !task.repairs?.base?.passed && !!manages(folder, task, item);
}

/** Blockers prevent even an owner click in the app. Manual reasons require that click. */
export function entry(
  folder: string,
  saved: RecordOfPull,
  policy: Policy,
  tasks: readonly Task[],
): Entry {
  const { pr, held, problem, attempts } = saved;
  const localChecks = useLocalChecks(pr, policy);
  const readyForChecks = localChecks || (pr.merge === 'clean' && pr.ci === 'passed');
  const task = linked(pr, tasks);
  const made = task && publication(task);
  const local = task?.forged?.ok && task.forged.repair ? task.forged : undefined;
  const pending = local?.repair;
  const resolved = task?.repairs?.base?.passed && !pending && task.repairs.base.commit;
  const cause =
    !pending &&
    task?.repairs?.base?.commit === pr.base &&
    repairCauses(tasks).get(task.repairs.script);
  const managed = task && manages(folder, task, saved);
  const taken = managed ? fromGitHub(pr, task, tasks) : [];
  const left = managed ? leftToGitHub(pr, task, tasks) : [];
  const failedLocally = local?.checks?.ran
    ? local.checks.steps.filter(
        (s) => !s.ok && s.alone && !repairsCheck(task, s.name, pr.base, tasks),
      )
    : [];
  // A shared failure must not use up every retry while the base is unchanged. One that GitHub
  // judges needs no repair of the base.
  const restored = !!(
    local &&
    failedLocally.length &&
    repairKey(
      pr,
      failedLocally.filter((s) => !judgedByGitHub(s, left)),
      local.checks?.at ?? local.at,
      tasks,
    )
  );
  const waitingForBase = !!(
    pending &&
    failedLocally.length &&
    !restored &&
    ((pending.tested ?? pending.base) === pr.base || attempts >= 2)
  );
  const blockers: string[] = [],
    manual: string[] = [];
  const release = releaseOf(folder);
  const against = made?.ok && made.checks?.ran && made.checks.against;
  const rechecked = against && against.head === pr.head && against.base === pr.base;
  // Reviews made before setup repairs were supported have no coverage verdict.
  const reassess =
    saved.ownerMerge &&
    saved.review &&
    saved.review.coveragePreserved === undefined &&
    policy.mode === 'autonomous' &&
    policy.repairForReview &&
    policy.finishRepairs &&
    task?.repairs?.script === 'test' &&
    pr.files === 1 &&
    pr.deletions > 0 &&
    pr.additions + pr.deletions <= 80;
  const reread = rechecked && (reassess || saved.reviewedChecks !== made.checks?.at);
  const affected =
    against || (made?.ok && made.checks?.ran && made.checks.steps.some((s) => !s.ok && s.alone));
  const alone = unattended(folder, policy, managed);
  // Nobody looks at such a PR, so the checks of this Mac and the review do the work of CI.
  const insteadOfCi = alone && localChecks;
  const holds = stillHeld(made?.ok ? made.held : undefined, alone && !strangersIn(task));
  const needsChecks = task && missingEvidence(saved, task, managed, alone, insteadOfCi, taken);
  const repairForReview = mayRepair(folder, policy, managed);
  const retry =
    task && preview(folder, saved, tasks, false, task, release, managed, repairForReview);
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
    readyForChecks &&
    pr.method === 'merge';
  const review = independent && saved.review ? { ...saved.review, owner: false } : saved.review;
  // Only one of the two requests leaves a doubt to the owner. An answer to the other one cannot
  // decide on a merge. Both ask for a product choice in the same way.
  const insteadOfReading = !!task && unread(task, alone);
  const reask =
    !!review &&
    !review.decision &&
    ((!!review.unattended !== alone && (!alone || (review.owner && !review.findings.length))) ||
      (insteadOfReading && !judged(task, review.criteria)));
  const uncertain = review?.criteria?.some((row) => row.status === 'uncertain');
  // Full autonomy sets no limit on corrections, and a reviewer can stay uncertain for ever. That
  // is enough only for a criterion that the local reading supports.
  const needsEvidence =
    repairForReview && rechecked && (!alone || attempts < 2 || insteadOfReading) && uncertain;
  const fixRegression =
    task?.defect &&
    made?.ok &&
    made.held?.some(regressionHold) &&
    (!missingRegression(task) || (rechecked && saved.retried === made.checks?.at));
  // When the repair itself still fails its assigned check, waiting for that
  // same repair would strand every dependent PR.
  const failedRepair =
    saved.failure?.shared && repairsCheck(task, saved.failure.script, pr.base, tasks);
  const failedOnMerge = saved.failure && (!saved.failure.shared || failedRepair);
  const needsEdits = fixRegression || needsEvidence || failedOnMerge || !!pending;
  const ciOnly =
    pr.ci === 'failed' &&
    !pr.ciUnavailable &&
    review &&
    !review.findings.length &&
    pr.merge !== 'conflicts' &&
    !needsEdits;
  // The worker saw what failed on this head, so only another head or base can change its answer.
  const unchanged = alone && ciOnly && saved.nothingToFix === pr.head;
  // What GitHub failed can be the check that this Mac cannot judge. An update has nobody look for it.
  const unseen =
    pr.ci === 'failed' &&
    made?.ok &&
    made.checks?.ran &&
    made.checks.steps.some((s) => judgedByGitHub(s, left));
  const update = unchanged
    ? saved.behind || saved.behindOnly || pr.merge === 'behind'
    : rechecked &&
      !independent &&
      !needsEdits &&
      !unseen &&
      (insteadOfCi ? saved.behindOnly && !holds.length : outdated(saved)) &&
      review &&
      !review.findings.length &&
      (!review.owner || saved.behindOnly || repairForReview);
  let mayCorrect = false;
  let repairable = false;
  let owner = false;
  let sharedWait = false;
  let notYet = false;
  const closes = unneeded(folder, saved, policy, tasks, task);
  if (held) blockers.push('On hold until you resume this PR.');
  if (closes) manual.push(closes.why + ' Sentinel closes this PR.');
  if (resolved && !alone)
    manual.push(
      resolved === pr.base
        ? 'The check already passes on the default branch. Review whether this PR is still needed.'
        : 'The check passed on ' +
            resolved.slice(0, 8) +
            '. The default branch has moved. Review whether this PR is still needed.',
    );
  if (cause) blockers.push('Waiting for the same failure to be fixed on task #' + cause.id + '.');
  if (pr.draft) blockers.push('Waiting for the author to mark this PR ready.');
  if (!pr.main) blockers.push('Review this target branch on GitHub.');
  if (!review) blockers.push(problem || 'Waiting for Sentinel to review this revision.');
  const repairableLag = saved.behindOnly && (pr.merge === 'conflicts' || review?.findings.length);
  if (review?.decision) manual.push('Your decision is needed before work can continue.');
  else if (review?.owner && !alone && !update && !repairableLag)
    manual.push('Sensitive change or uncertain review. Check the diff before merging.');
  if (saved.verifiedRepair)
    manual.push(
      'Matches the reviewed files of task #' +
        saved.verifiedRepair +
        '. Approved assets and license verified. Your merge decision is still required.',
    );
  const finish =
    alone ||
    (repairForReview &&
      policy.requirePull &&
      policy.finishRepairs &&
      release.on &&
      release.url &&
      !release.script &&
      task &&
      routineRepair(saved, task));
  if (saved.unverifiedRepair && !alone)
    manual.push(
      'Sentinel could not verify this repair for automatic merging. Review it before merging.',
    );
  else if (saved.recovered && !finish)
    manual.push('Recovered from the original worker push. Only you can merge this PR.');
  else if (saved.ownerMerge && !saved.verifiedRepair && !finish)
    manual.push('This PR needs your approval to merge after a repair request.');
  if (pr.fork) manual.push('This PR comes from a fork.');
  if (!task || !made?.ok || !made.opened?.ok) {
    if (!saved.verifiedRepair)
      manual.push('Only changes routed by GritShip qualify for automation.');
  } else {
    if (task.repairs?.replacedBy)
      blockers.push('A new failure is being handled on task #' + task.repairs.replacedBy + '.');
    if (task.closed || made.opened.end || made.released)
      blockers.push('This task or release has already ended.');
    if (atWork(folder, task.id)) blockers.push('The task is still running.');
    const wait = waitingForStep(tasks, task.id);
    if (wait) blockers.push(wait);
    const available = !blockers.length;
    if (pending)
      blockers.push(
        waitingForBase
          ? 'The local correction is waiting for a shared check to pass on the default branch.'
          : 'A local correction is still pending. The published revision cannot be merged.',
      );
    const checks = made.checks;
    const steps = checks?.ran ? checks.steps : [];
    const failed = steps.filter((s) => !s.ok && !judgedByGitHub(s, taken));
    const shared = steps.some((s) => !s.ok && s.alone) && apart(steps);
    for (const hold of holds)
      if (failed.length || hold.stops !== 'release' || hold.said !== shared)
        blockers.push(hold.said);
    if (saved.failure)
      blockers.push(
        failedRepair
          ? 'This repair still fails the ' + saved.failure.script + ' check on the proposed merge.'
          : 'The ' +
              saved.failure.script +
              (saved.failure.shared
                ? ' check also failed on the default branch. Recheck after the shared repair.'
                : ' check fails on the proposed merge but passes on the default branch.'),
      );
    else if (saved.pendingChecks)
      blockers.push('The shared checks need to pass on this proposed merge.');
    else if (retry && saved.retried === retry.key && !saved.interruptions)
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
      failed.length ||
      checks.steps.some((s) => s.empty) ||
      (checks.workflow && checks.workflow.status !== 'passed')
    )
      blockers.push('Local checks are incomplete or failing.');
    const reviewed = insteadOfReading || readLocally(task);
    if (!reviewed) manual.push('Local review is incomplete.');
    if (insteadOfReading && uncertain) blockers.push('A criterion of the task has no proof yet.');
    // Stale checks cannot be refreshed until a conflict is resolved. Keep the
    // merge blocked, but let the original worker regenerate that evidence.
    mayCorrect =
      !!managed && reviewed && !reread && (repairForReview || (!manual.length && !saved.sensitive));
    // A correction waits for no check that GitHub judges. The blockers above are about a merge.
    const open = failed.filter((s) => !judgedByGitHub(s, left));
    const base = baseline(saved, open, tasks, task, left);
    sharedWait = !!(
      policy.mode === 'autonomous' &&
      managed &&
      available &&
      !pending &&
      !task.repairs &&
      (!saved.ownerMerge || repairForReview) &&
      !problem &&
      (!review?.findings.length || repairForReview) &&
      (!review?.owner || repairForReview) &&
      (readyForChecks || (repairForReview && (pr.merge === 'conflicts' || pr.ci === 'failed'))) &&
      pr.method &&
      (pr.approval === 'approved' || pr.approval === 'none') &&
      !browser &&
      !checks?.marks &&
      checks?.ran &&
      !checks.left.length &&
      !checks.workflow &&
      base?.broken &&
      failed.every((step) => step.alone && !step.empty) &&
      base.affected.every((step) =>
        tasks.some(
          (t) =>
            (!t.closed || (t.closed.as === 'done' && t.repairs?.base?.passed)) &&
            !t.approval &&
            !t.outside &&
            t.auto &&
            t.repairs?.script === step.name &&
            !t.repairs.replacedBy &&
            t.repairs.base?.commit === pr.base,
        ),
      ) &&
      !holds.some((h) => !regressionHold(h) && (h.stops !== 'release' || h.said !== shared))
    );
    const baselineReady =
      !base ||
      (!base.broken &&
        failed.every((s) => s.alone) &&
        (base.repaired || failedOnMerge || (saved.baseChanged && !saved.failure?.shared)));
    // Work on another task ends these. A correction now could not be checked, or has to wait.
    notYet =
      !available ||
      (!baselineReady &&
        failed.every((s) => s.alone && !s.empty && !repairsCheck(task, s.name, pr.base, tasks)));
    repairable = !!(
      available &&
      !waitingForBase &&
      (!pending ||
        (managed && !local?.held?.some((h) => h.stops === 'push') && !local?.checks?.marks)) &&
      (managed || !blockers.length) &&
      task.auto &&
      !task.approval &&
      !foreign(task) &&
      !made.cleared &&
      !browser &&
      repairableHolds(task, alone) &&
      baselineReady &&
      !checks?.marks &&
      !(
        checks?.ran &&
        ((checks.workflow && checks.workflow.status !== 'passed') ||
          checks.steps.some((s) => s.empty))
      )
    );
    owner =
      !!manual.length ||
      !managed ||
      holds.some((hold) => hold.stops !== 'release' || hold.said !== shared);
    if (!managed) manual.push('This task was not cleared for automatic release.');
    else if (needsChecks || reread || reask)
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
    review &&
    (review.findings.length ||
      (pr.ci === 'failed' && !pr.ciUnavailable) ||
      pr.merge === 'conflicts' ||
      needsEdits);
  const full = autonomyOf(folder)?.mode === 'full';
  const temporary = !!(
    saved.interruptions &&
    repairForReview &&
    (pr.approval === 'none' || pr.approval === 'approved') &&
    !task?.notes?.findLast((n) => n.by === 'helm')?.asks
  );
  const additional = !!(
    !full &&
    repairForReview &&
    attempts === 2 &&
    saved.stopped &&
    made?.unrevised?.stop === 'failed' &&
    made.unrevised.detail === incompleteCorrection
  );
  const resume =
    !full &&
    repairForReview &&
    restored &&
    saved.resumedBase !== pr.base &&
    attempts >= 2 &&
    attempts <= 3;
  const exhausted = attempts >= 2 && !full && !additional && !resume;
  const editable = !!(
    repairable &&
    !problem &&
    !review?.decision &&
    !exhausted &&
    pr.approval !== 'changes' &&
    pr.approval !== 'unknown'
  );
  const canUpdate = update && editable && (unchanged || !blockers.length);
  const canFix = !!(correction && editable && !update && !reread);
  if (unchanged)
    blockers.push(
      'The worker found nothing to correct. ' +
        (update
          ? 'Update the branch from the default branch.'
          : 'Sentinel waits until the branch or the default branch changes.'),
    );
  else if (update) blockers.push('Update the branch with the repaired base before merging.');
  if ((correction || update) && exhausted && !waitingForBase)
    blockers.push(
      attempts > 2
        ? 'The alternate repair also stopped. Review the remaining findings.'
        : 'Two corrections attempted. Review the remaining findings.',
    );
  else if (review?.findings.length) blockers.push('Resolve the review findings before merging.');
  if (!localChecks && pr.ci !== 'passed')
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
  if (!localChecks && pr.merge !== 'clean' && !(update && pr.merge === 'behind'))
    blockers.push(
      {
        conflicts: 'Resolve merge conflicts.',
        behind: 'Update the branch on GitHub.',
        blocked: 'GitHub is blocking this merge.',
        unknown: 'GitHub is calculating mergeability.',
      }[pr.merge],
    );
  if (!pr.method) blockers.push('No supported merge method is enabled.');
  const correctable = mayCorrect && (canFix || canUpdate);
  const automaticFix = correctable && (!unchanged || canUpdate);
  const changeStrategy =
    !resume && additional && automaticFix && Date.parse(saved.stopped!) + 30 * 60_000 > Date.now();
  const delayed = changeStrategy || (temporary && waiting(saved, true));
  if (delayed)
    blockers.push(
      changeStrategy
        ? 'Sentinel will retry the incomplete correction with a fresh approach.'
        : 'Sentinel will retry this interruption automatically.',
    );
  const separate =
    !task &&
    !!saved.verifiedRepair &&
    policy.mode === 'autonomous' &&
    policy.repairForReview &&
    !held &&
    !pr.draft &&
    pr.main &&
    !pr.fork &&
    pr.branch !== pr.target &&
    (pr.approval === 'approved' || pr.approval === 'none') &&
    !review?.decision &&
    review?.findings.length;
  // Use one decision for the queue, the scheduler and the next pass. A recheck button
  // can still be available when the automatic attempt has already been spent.
  function next(): Entry['next'] {
    if (held || pr.draft || policy.mode === 'off') return 'wait';
    if (closes) return waiting(saved, true) ? 'wait' : 'close';
    if (resolved && !alone) return 'owner';
    if (review?.decision) return 'owner';
    if (cause)
      return owner ||
        manual.length ||
        (review?.findings.length && !alone) ||
        pr.approval === 'changes'
        ? 'owner'
        : 'wait';
    if (delayed) return 'wait';
    if (!review || reread || saved.focused === 'passed') {
      if (!problem || temporary || (full && made && !waiting(saved, full))) return 'review';
      return full && made ? 'wait' : 'owner';
    }
    if (separate && !attempts && !saved.proposal) return 'prepare';
    if (
      separate &&
      saved.proposal &&
      !saved.proposal.manual &&
      policy.requirePull &&
      policy.finishRepairs &&
      pr.ci === 'passed' &&
      pr.merge === 'clean'
    )
      return 'publish';
    if (policy.mode === 'autonomous' && task) {
      if (
        waitingForBase &&
        managed &&
        mayCorrect &&
        (!exhausted || (repairForReview && attempts <= 3 && saved.resumedBase !== pr.base)) &&
        pr.approval !== 'changes' &&
        pr.approval !== 'unknown'
      )
        return 'wait';
      if (automaticFix) return waiting(saved, full) ? 'wait' : canUpdate ? 'update' : 'fix';
      if (correctable) return 'wait';
      if (retry && due(saved, retry, full || temporary)) return 'recheck';
      if (sharedWait && !exhausted) return 'wait';
      if (!manual.length && !blockers.length) return 'merge';
      if (retry && (full || retry.broken) && !owner) return 'wait';
      if (
        alone &&
        notYet &&
        !owner &&
        pr.main &&
        pr.method &&
        (pr.approval === 'approved' || pr.approval === 'none')
      )
        return 'wait';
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
      (pr.ci === 'failed' && !insteadOfCi) ||
      pr.merge === 'conflicts' ||
      !pr.main ||
      (retry && !full)
    )
      return 'owner';
    return 'wait';
  }
  const pendingAction = next();
  // The next step is a merge only when nothing above is open. So these checks are complete, of
  // exactly this head and base, and the review knew them.
  const proven = insteadOfCi && pendingAction === 'merge';
  // Every hold is listed in blockers. Any independent blocker still wins.
  const evidenceOnly =
    task && !pending && holds.length === blockers.length && verifiableHolds(task, pr.base, alone);
  // Older builds stopped even after proving the patch was unchanged. Give
  // that revision one chance to pass the complete check under the new rules.
  const retryVerification =
    saved.unverifiedRepair &&
    rechecked &&
    saved.reviewedChecks === made.checks?.at &&
    (!saved.revalidated
      ? independent ||
        (saved.sensitive && made.files.some((f) => /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(f.path)))
      : saved.revalidated === true &&
        independent &&
        saved.review?.owner &&
        saved.review.coveragePreserved &&
        task?.defect &&
        made.regression &&
        regressionId(made.regression.file) === task.id &&
        passing(made.checks)?.regressions?.includes(made.regression.file));
  const verify =
    policy.finishVerified &&
    !proven &&
    !resolved &&
    (pendingAction === 'owner' || pendingAction === 'merge') &&
    (!blockers.length || evidenceOnly) &&
    !problem &&
    (!saved.unverifiedRepair || retryVerification) &&
    !saved.proposal &&
    !saved.failure &&
    !saved.pendingChecks &&
    !held &&
    !pr.draft &&
    pr.main &&
    !pr.fork &&
    pr.branch !== pr.target &&
    review &&
    !review.decision &&
    !review.findings.length &&
    readyForChecks &&
    release.on &&
    release.url &&
    !release.workflow &&
    !release.script &&
    (task
      ? managed && (task.repairs || attempts || (localChecks && pendingAction === 'merge'))
      : saved.matchingTree || saved.publishedFix || saved.verifiedRepair);
  // Outside full autonomy only finishVerified can substitute local evidence. Keep the
  // normal and manual merge paths blocked there until GitHub reports a pass.
  if (localChecks && !proven)
    blockers.push(
      'CI is unavailable. Sentinel must run local tests and independently verify this PR before merging.',
    );
  const action = verify
    ? 'verify'
    : reask && pendingAction === 'owner'
      ? 'review'
      : localChecks && !proven && pendingAction === 'merge'
        ? 'owner'
        : pendingAction;
  return {
    ...pr,
    next: action,
    ...(separate && saved.proposal && { proposal: saved.proposal }),
    ...(!held &&
      !pr.draft &&
      (delayed || (closes && action === 'wait') || (temporary && action === 'review')) && {
        retrying: true as const,
      }),
    ...(action === 'wait' &&
      !held &&
      !pr.draft &&
      ((sharedWait && !exhausted) ||
        (managed && waitingForBase && mayCorrect && policy.mode === 'autonomous')) && {
        shared: true as const,
      }),
    held,
    review,
    problem,
    blockers,
    manual: verify
      ? [
          'Sentinel requires fresh checks and an independent review of the complete repair before merging.',
        ]
      : manual,
    canFix,
    ...(canUpdate && { canUpdate: true }),
    ...(affected && { rechecked: !!rechecked }),
    ...(retry && { canRecheck: true }),
    ...(managed && { managed }),
    ...(managed && saved.recovered && { recovered: true as const }),
    ...(automaticFix && { automaticFix: true }),
    ...(ciOnly && { ciOnly: true as const }),
    ...(resume && automaticFix && { resuming: true as const }),
    ...(needsChecks && retry && { needsChecks: true }),
    ...(retry?.focused
      ? { focused: saved.focused === 'attempted' ? ('failed' as const) : ('ready' as const) }
      : saved.focused === 'passed' || saved.focused === 'reviewed'
        ? { focused: 'passed' as const }
        : {}),
    ...(task && made?.ok ? { task: { id: task.id, worker: made.worker ?? 'forge' } } : {}),
  };
}
