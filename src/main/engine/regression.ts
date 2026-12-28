import type { Checks, Step } from '../../shared/board';
import { regressionId } from '../../shared/regression';

export { protectedTests, regressionId } from '../../shared/regression';

// Test runners color the status and the file separately.
// eslint-disable-next-line no-control-regex
const plain = (text: string) => text.replace(/\u001b\[[0-9;]*m/g, '');

// Only a successful test reporter line counts. A filename in a warning or a skipped suite does not.
export function passedFiles(output: string): string[] {
  const files = new Set<string>();
  for (const line of plain(output).split('\n')) {
    const match = /^\s*(?:PASS|✓|✔)\s+(?:\.\/)?(\S+)(?:\s|$)/.exec(line);
    if (match?.[1] && regressionId(match[1]) && !/\b(?:skip(?:ped)?|todo|pending)\b/i.test(line))
      files.add(match[1]);
    if (files.size >= 500) break;
  }
  return [...files];
}

export function passing(checks: Checks | undefined): Step | undefined {
  return checks?.ran && !checks.marks && !checks.left.length && checks.steps.every((s) => s.ok)
    ? checks.steps.find((s) => s.name === 'test' && !s.empty)
    : undefined;
}

export function reproduced(checks: Checks, file: string): boolean {
  if (!checks.ran || checks.marks || checks.steps.length !== 1) return false;
  const step = checks.steps[0];
  if (!step || step.name !== 'test' || step.ok || step.alone || !step.out) return false;
  const text = plain(step.out);
  if (
    /timed? out|was stopped|cannot find|module not found|syntaxerror|referenceerror|typeerror|failed to (?:load|resolve|import)|unhandled|no tests? (?:found|ran)/i.test(
      text,
    )
  )
    return false;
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
