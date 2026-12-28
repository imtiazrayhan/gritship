import type { Task } from './board';
import { verified } from './initiative';

const filename = /^gritship-regression-([1-9]\d{0,14})\.(?:test|spec)\.[cm]?[jt]sx?$/;

export function regressionId(file: string): number | null {
  if (file.length > 500 || !/^([a-zA-Z0-9_@-][a-zA-Z0-9_.@-]*\/)*[\w.-]+$/.test(file)) return null;
  const match = filename.exec(file.split('/').at(-1) ?? '');
  return match ? Number(match[1]) : null;
}

export function protectedTests(tasks: readonly Task[]) {
  return tasks.flatMap((task) => {
    const made = task.forged;
    if (!made?.ok || !made.regression) return [];
    if (made.released?.ok) return made.released.undo?.ok ? [] : [made.regression];
    // A merged PR has no release record. Keep the proof on the board even when
    // the owner clears the checkout, but never borrow another task's test or head.
    if (
      verified(task) !== 'merged' ||
      regressionId(made.regression.file) !== task.id ||
      !made.pushed?.ok ||
      (made.checks?.ran && made.checks.against && made.checks.against.head !== made.pushed.commit)
    )
      return [];
    return [made.regression];
  });
}
