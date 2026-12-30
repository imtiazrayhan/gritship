import { passed, verified } from './initiative';
import type { Initiative, Task } from './board';

// Keep sentences, quoted commands and decimal numbers intact. An owner can put
// one requirement per line. A long list must never lose its final exclusions.
function requirements(text: string) {
  const lines = text.split(/\r?\n/).map((s) =>
    s
      .trim()
      .replace(/^(?:[-*•]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '')
      .trim(),
  );
  const unique = [...new Set(lines.filter(Boolean))];
  return unique.length > 8 ? [...unique.slice(0, 7), unique.slice(7).join('\n')] : unique;
}

export function criteriaOf(task: Pick<Task, 'done'>, initiative?: Initiative): string[] {
  return [
    ...requirements(task.done || ''),
    ...requirements(initiative?.acceptance || '').map((item) => 'Shared goal · ' + item),
  ];
}

// A push receipt tells us what reached the branch even when the site cannot
// identify its revision. It must never advance work that requires verified().
export function deliveryOf(task: Task) {
  const made = task.forged;
  if (!made?.ok || !made.pushed?.ok || task.closed?.as === 'unwanted') return;
  const release = made.released;
  if (!release?.ok) return verified(task) === 'merged' ? 'merged' : undefined;
  if (
    release.commit === made.pushed.commit &&
    release.base === made.pushed.base &&
    !release.undo &&
    release.test !== 'broke' &&
    passed(made.checks)
  )
    return 'direct';
}

// A review or an answering URL cannot demonstrate that the requested behavior
// ran. Keep the exact kind of evidence available for display on the task.
export function demonstrated(task: Task) {
  const made = task.forged;
  if (!made?.ok || !made.checks?.ran || !passed(made.checks)) return;
  if (made.released?.ok && verified(task) === 'deployed' && passed(made.released.trial?.end))
    return 'Live script passed';
  if (made.checks.workflow?.status === 'passed') return 'Browser workflow passed locally';
  const file = made.regression?.file;
  if (
    file &&
    made.checks.steps.some((step) => step.name === 'test' && step.regressions?.includes(file))
  )
    return 'Regression test reproduced the defect and passed with the fix';
}
