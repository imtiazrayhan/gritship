import type { Checks, Held, Step, Task } from '../../shared/board';
import { verified } from '../../shared/initiative';

const filename = /^gritship-regression-([1-9]\d{0,14})\.(?:test|spec)\.[cm]?[jt]sx?$/;

export const NEEDS_PASS =
  'The fix needs one new regression test with a passing result from the test reporter.';
export const NEEDS_FAILURE =
  'The new test did not demonstrate an isolated assertion failure on the original code.';
export const regressionHold = (hold: Held) =>
  hold.stops === 'release' && (hold.said === NEEDS_PASS || hold.said === NEEDS_FAILURE);

// Boards hold these texts, and a change that waits is recognized by them.
const NOT_KEPT = 'A previously released test is missing, changed or did not report a pass.';
const EDITED = 'An existing regression test changed.';
export const notKept = (file: string): Held => ({
  stops: 'release',
  said: NOT_KEPT + ' Review ' + file + '.',
});
export const releasedHold = (hold: Held) =>
  hold.stops === 'release' && hold.said.startsWith(NOT_KEPT);

export const editedTest = (file: string): Held => ({
  stops: 'release',
  said: EDITED + ' Review ' + file + ' before release.',
});
export const editedHold = (hold: Held) => hold.stops === 'release' && hold.said.startsWith(EDITED);

export function missingRegression(task?: Task) {
  const made = task?.forged;
  return (
    task?.defect &&
    made?.ok &&
    made.worker !== 'beacon' &&
    made.held?.some(regressionHold) &&
    made.files.some(({ path }) => regressionId(path) === task.id)
  );
}

export function regressionId(file: string): number | null {
  if (file.length > 500 || !/^([a-zA-Z0-9_@-][a-zA-Z0-9_.@-]*\/)*[\w.-]+$/.test(file)) return null;
  const match = filename.exec(file.split('/').at(-1) ?? '');
  return match ? Number(match[1]) : null;
}

// Test runners color the status and the file separately.
// eslint-disable-next-line no-control-regex
const plain = (text: string) => text.replace(/\u001b\[[0-9;]*m/g, '');

// Capture the file and the summary before the verbose test title starts with ">".
const reporter = /^\s*(?:PASS|✓|✔)\s+(?:\.\/)?(\S+)(?:\s|$)([^>]*)/;

// Only a successful test reporter line counts. A filename in a warning or a skipped suite does not.
export function passedFiles(output: string): string[] {
  const files = new Set<string>();
  for (const line of plain(output).split('\n')) {
    const [, file, summary = ''] = reporter.exec(line) ?? [];
    if (file && regressionId(file) && !/\b(?:skip(?:ped)?|todo|pending)\b/i.test(summary))
      files.add(file);
    if (files.size >= 500) break;
  }
  return [...files];
}

// Another check that fails without the change too says nothing about it, so the test still counts.
export function passing(checks: Checks | undefined): Step | undefined {
  return checks?.ran &&
    !checks.marks &&
    !checks.left.length &&
    checks.steps.every((s) => s.ok || s.alone)
    ? checks.steps.find((s) => s.name === 'test' && s.ok && !s.empty)
    : undefined;
}

export function reproduced(checks: Checks, file: string): boolean {
  if (!checks.ran || checks.marks || checks.steps.length !== 1) return false;
  const step = checks.steps[0];
  if (!step || step.name !== 'test' || step.ok || step.alone || step.empty) return false;
  if (!step.out) return false;
  const text = plain(step.out);
  if (
    /timed? out|was stopped|cannot find|module not found|syntaxerror|referenceerror|typeerror|failed to (?:load|resolve|import)|unhandled|no tests? (?:found|ran)/i.test(
      text,
    )
  )
    return false;
  if (step.assertion) return step.assertion === file && !!regressionId(file);
  const failures = text.split(/^\s*FAIL\s+/m).slice(1);
  return (
    failures.length === 1 &&
    failures.some((part) => {
      const at = part.trimStart().split(/\s/)[0]?.replace(/^\.\//, '');
      return (
        at === file &&
        /AssertionError|ERR_ASSERTION|expect\(.+?\)\.[a-z]+|Expected:.*\n\s*Received:/i.test(part)
      );
    })
  );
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
