import type { Task } from '../../shared/board';
import { waitingForStep } from '../../shared/initiative';
import type { Entry, Policy, PullRequest } from '../../shared/sentinel';
import { atWork, branchOf } from './forge';
import { stateOf } from './release';
import type { RecordOfPull } from './sentinelState';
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

/** Blockers prevent even an owner click in the app. Manual reasons require that click. */
export function entry(
  folder: string,
  saved: RecordOfPull,
  policy: Policy,
  tasks: readonly Task[],
): Entry {
  const { pr, review, held, problem, attempts } = saved;
  const task = linked(pr, tasks);
  const made = task?.forged;
  const blockers: string[] = [],
    manual: string[] = [];
  const release = stateOf(folder);
  if (held) blockers.push('On hold until you resume this PR.');
  if (pr.draft) blockers.push('Waiting for the author to mark this PR ready.');
  if (!pr.main) blockers.push('Review this target branch on GitHub.');
  if (!review) blockers.push(problem || 'Waiting for Sentinel to review this revision.');
  if (review?.owner)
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
    if (
      checks?.ran &&
      checks.against &&
      (checks.against.head !== pr.head || checks.against.base !== pr.base)
    )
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
    if (!read?.read || read.found.length || !read.tree) manual.push('Local review is incomplete.');
    if (task.outside || !task.auto || pr.head !== made.opened.routed)
      manual.push('This task was not cleared for automatic release.');
    if (!policy.requirePull || !release.on || !release.url || release.script)
      manual.push('Automatic merges require PR routing and auto-deploy without a live script.');
  }
  const correction =
    review && (review.findings.length || pr.ci === 'failed' || pr.merge === 'conflicts');
  const canFix = !!(
    correction &&
    task?.auto &&
    !task.outside &&
    made?.ok &&
    !made.cleared &&
    !blockers.length &&
    attempts < 2 &&
    pr.approval !== 'changes'
  );
  if (correction && attempts >= 2)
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
  if (pr.merge !== 'clean')
    blockers.push(
      {
        conflicts: 'Resolve merge conflicts.',
        behind: 'Update the branch on GitHub.',
        blocked: 'GitHub is blocking this merge.',
        unknown: 'GitHub is calculating mergeability.',
      }[pr.merge],
    );
  if (!pr.method) blockers.push('No supported merge method is enabled.');
  return {
    ...pr,
    held,
    review,
    problem,
    blockers,
    manual,
    canFix,
    ...(task && made?.ok ? { task: { id: task.id, worker: made.worker ?? 'forge' } } : {}),
  };
}
