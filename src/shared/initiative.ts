import type { Checks, Task } from './board';
import { confirmed } from './deployment';

export const maxSteps = 10;

// Only an explicit click on a task the owner wrote can bypass scheduling eligibility.
// Imported work and proposals still go through their own approval rules.
export function canWorkOnce(task: Task) {
  return (
    task.by === 'you' &&
    !task.outside &&
    !task.auto &&
    !task.closed &&
    !task.approval &&
    !(task.forged?.ok && (task.forged.pushed?.ok || task.forged.cleared))
  );
}

export function initiativeOf(tasks: readonly Task[], id: number) {
  return tasks.find((one) => one.initiative?.steps.includes(id))?.initiative;
}

export function passed(checks: Checks | null | undefined): boolean {
  return (
    checks?.ran === true &&
    !checks.marks &&
    checks.left?.length === 0 &&
    checks.steps.length > 0 &&
    checks.steps.every((step) => step.ok && !step.empty) &&
    (!checks.workflow || checks.workflow.status === 'passed')
  );
}

/** A board status alone is never a handoff. A release that was undone cannot count as a merge. */
export function verified(task: Task) {
  const made = task.forged;
  if (task.closed?.as === 'unwanted' || !made?.ok || !made.pushed?.ok || !passed(made.checks))
    return null;
  const release = made.released;
  if (release?.ok) {
    if (made.pushed.commit !== release.commit) return null;
    if (release.test === 'unmonitored' && !release.url && !release.undo && !release.expectsTrial)
      return 'merged';
    if (!confirmed(release)) return null;
    if ((release.expectsTrial || release.trial) && !passed(release.trial?.end)) return null;
    return 'deployed';
  }
  return task.closed?.as === 'done' && made.opened?.ok && made.opened.end?.as === 'merged'
    ? 'merged'
    : null;
}

export function prerequisite(tasks: readonly Task[], id: number): number | null {
  const group = initiativeOf(tasks, id);
  if (!group) return null;
  for (const earlier of group.steps) {
    if (earlier === id) break;
    const step = tasks.find((t) => t.id === earlier);
    if (!step || !verified(step)) return earlier;
  }
  return null;
}

export function waitingForStep(tasks: readonly Task[], id: number) {
  const waiting = prerequisite(tasks, id);
  return waiting === null
    ? null
    : 'Waiting for passing checks and a confirmed deployment or merge on task #' + waiting + '.';
}
