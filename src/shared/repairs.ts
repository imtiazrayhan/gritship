import type { Task } from './board';

/** Count tasks, not failed runs. Only a failure reproduced on the base belongs here. */
export function affectedByCheck(tasks: readonly Task[]) {
  const affected = new Map<string, Task[]>();
  for (const task of tasks) {
    const checks = task.forged?.ok && task.forged.checks;
    if (task.closed || !checks || !checks.ran) continue;
    const failed = new Set(checks.steps.filter((s) => !s.ok && s.alone).map((s) => s.name));
    for (const name of failed) {
      const group = affected.get(name) ?? [];
      group.push(task);
      affected.set(name, group);
    }
  }
  return affected;
}
