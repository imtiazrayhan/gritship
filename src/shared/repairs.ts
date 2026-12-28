import type { Checks, Step, Task } from './board';
import { verified } from './initiative';

/** A closed card alone cannot prove that the failing script passed and the fix landed. */
export function repairedAt(task: Task, target?: string) {
  const change = task.forged;
  if (!task.repairs || !change?.ok || !change.checks?.ran || !verified(task)) return;
  if (target && (!change.pushed?.ok || change.pushed.base !== target)) return;
  if (!change.checks.steps.some((s) => s.name === task.repairs?.script && s.ok)) return;
  if (change.released?.ok) return change.released.at;
  if (change.opened?.ok) return change.opened.end?.at;
}

/** Both the proposed merge and a subsequent branch update must pass every original check. */
export function passedAgain(
  before: Checks | undefined,
  after: Checks | null | undefined,
): after is Extract<Checks, { ran: true }> {
  return !!(
    before?.ran &&
    before.steps.length &&
    passedScripts(
      after,
      before.steps.map((step) => step.name),
    )
  );
}

/** An absent earlier result still requires a non-empty, complete check run. */
export function passedScripts(
  after: Checks | null | undefined,
  required: readonly string[],
): after is Extract<Checks, { ran: true }> {
  return !!(
    after?.ran &&
    after.steps.length &&
    !after.left.length &&
    !after.marks &&
    !after.workflow &&
    after.steps.every((s) => s.ok && !s.empty) &&
    required.every((name) => after.steps.some((s) => s.name === name))
  );
}

/** Count tasks, not failed runs. Only a failure reproduced on the base belongs here. */
export function affectedByCheck(tasks: readonly Task[]) {
  const affected = new Map<string, Task[]>();
  for (const task of tasks) {
    const made = task.forged;
    if (
      task.closed ||
      !made?.ok ||
      made.cleared ||
      made.released ||
      (made.opened?.ok && made.opened.end)
    )
      continue;
    const checks = made.checks;
    if (!checks?.ran) continue;
    const failed = new Set(checks.steps.filter((s) => !s.ok && s.alone).map((s) => s.name));
    for (const name of failed) {
      const group = affected.get(name) ?? [];
      group.push(task);
      affected.set(name, group);
    }
  }
  return affected;
}

/** Names a few things in a sentence, and counts the rest. */
export function few(names: readonly string[]): string {
  const some = [...new Set(names)];
  const shown = some.slice(0, 3);
  if (some.length > 3) return `${shown.join(', ')} and ${some.length - 3} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown.join('');
}

/** What the checks that fail without a change too say about it. Empty when there is none. */
export function apart(steps: readonly Step[]): string {
  const names = steps.filter(({ ok }) => !ok).map(({ name }) => name);
  if (!names.length) return '';
  return names.length > 1
    ? `The checks ${few(names)} fail without this change too, so they say nothing about it.`
    : `The check ${names[0]} fails without this change too, so it says nothing about it.`;
}
