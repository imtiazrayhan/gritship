import type { Checks, Step, Task } from './board';
import { verified } from './initiative';

/** Checks on an unpublished correction say nothing about the open PR. */
export function publication(task: Task) {
  const made = task.forged;
  return made?.ok ? (made.repair?.published ?? made) : undefined;
}

/** A closed card alone cannot prove that the failing script passed and the fix landed. */
export function repairedAt(task: Task, target?: string) {
  const change = task.forged;
  if (!task.repairs || !change?.ok || !change.checks?.ran || !verified(task)) return;
  if (target && (!change.pushed?.ok || change.pushed.base !== target)) return;
  if (!change.checks.steps.some((s) => s.name === task.repairs?.script && s.ok)) return;
  if (change.released?.ok) return change.released.at;
  if (change.opened?.ok) return change.opened.end?.at;
}

/** This Mac cannot judge a check that fails without the change too. GitHub's own run of it can.
 * `taken` names the checks for which that run counts. */
export function judgedByGitHub(step: Step, taken: readonly string[]) {
  return !step.ok && !!step.alone && !step.empty && taken.includes(step.name);
}

/** Both the proposed merge and a subsequent branch update must pass every original check. */
export function passedAgain(
  before: Checks | undefined,
  after: Checks | null | undefined,
  taken: readonly string[] = [],
): after is Extract<Checks, { ran: true }> {
  return !!(
    before?.ran &&
    before.steps.length &&
    passedScripts(
      after,
      before.steps.map((step) => step.name),
      taken,
    )
  );
}

/** An absent earlier result still requires a non-empty, complete check run. */
export function passedScripts(
  after: Checks | null | undefined,
  required: readonly string[],
  taken: readonly string[] = [],
): after is Extract<Checks, { ran: true }> {
  return !!(
    after?.ran &&
    after.steps.length &&
    !after.left.length &&
    !after.marks &&
    !after.workflow &&
    after.steps.every((s) => (s.ok && !s.empty) || judgedByGitHub(s, taken)) &&
    required.every((name) => after.steps.some((s) => s.name === name))
  );
}

/** A workspace may run the same prerequisite for several scripts. Only the
 * direct repair gets the turn. Each script still needs its own passing run. */
export function repairCauses(tasks: readonly Task[]) {
  const groups = new Map<string, { script: string; tasks: Task[] }>();
  for (const task of tasks) {
    const repair = task.repairs;
    const base = repair?.base;
    const change = repair && publication(task);
    if (
      !repair?.out ||
      repair.replacedBy ||
      !task.auto ||
      task.closed ||
      task.approval ||
      task.outside ||
      change?.cleared ||
      change?.released?.ok ||
      (change?.opened?.ok && change.opened.end) ||
      base?.passed ||
      !base?.commit ||
      !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(base.commit)
    )
      continue;
    // A task runner's exit status or package name alone is not a diagnosis.
    const lines = repair.out.split('\n').map((line) => line.trim());
    const failures = lines.filter((line) => line.startsWith('Failed:'));
    if (failures.length !== 1) continue;
    const match = /^Failed:\s+((?:@[\w.-]+\/)?[\w.-]+)#([\w.-]+)$/.exec(failures[0]!);
    if (!match) continue;
    const prefix = match[1] + ':' + match[2] + ':';
    const errors = lines
      .filter((line) => line.startsWith(prefix))
      .map((line) => line.slice(prefix.length).trim())
      .filter((line) =>
        /^(?:Error: )?(?:Failed to (?:fetch|load|resolve|download|import) |Cannot find module |Module not found: |error TS\d+: ).+/.test(
          line,
        ),
      );
    if (errors.length !== 1) continue;
    const key = [base.commit, prefix, errors[0]].join('\n');
    const group = groups.get(key) ?? { script: match[2]!, tasks: [] };
    group.tasks.push(task);
    groups.set(key, group);
  }
  const causes = new Map<string, Task>();
  for (const { script, tasks: group } of groups.values()) {
    if (group.length < 2) continue;
    const direct = group.filter((t) => t.repairs?.script === script);
    if (direct.length !== 1) continue;
    for (const t of group) if (t !== direct[0]) causes.set(t.repairs!.script, direct[0]!);
  }
  return causes;
}

export function repairsCheck(
  task: Task | undefined,
  script: string,
  base: string,
  tasks: readonly Task[],
) {
  return (
    task?.repairs?.script === script ||
    (task?.repairs?.base?.commit === base && repairCauses(tasks).get(script)?.id === task.id)
  );
}

/** Count tasks, not failed runs. Only a failure reproduced on the base belongs here. */
export function affectedByCheck(
  tasks: readonly Task[],
  previews?: ReadonlyMap<number, readonly string[]>,
) {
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
    const failed = new Set(previews?.get(task.id));
    if (checks?.ran)
      for (const step of checks.steps) if (!step.ok && step.alone) failed.add(step.name);
    for (const name of failed) {
      const group = affected.get(name) ?? [];
      group.push(task);
      affected.set(name, group);
    }
  }
  // Union the queue for prioritization without discarding the dependent
  // script. Helm must recheck both when the default branch moves.
  for (const [script, repair] of repairCauses(tasks)) {
    const direct = repair.repairs!.script;
    const queue = new Set(affected.get(direct));
    for (const t of affected.get(script) ?? []) if (t.id !== repair.id) queue.add(t);
    if (queue.size) affected.set(direct, [...queue]);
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
