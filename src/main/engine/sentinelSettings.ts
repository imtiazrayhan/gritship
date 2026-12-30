import type { Task } from '../../shared/board';
import { isRecord } from './ask';
import { settingsHold } from './diffGate';

const vitest = /^vitest\.config\.[cm]?[jt]s$/;
const tests = /\.(?:test|spec)\.[cm]?[jt]sx?$/;

/** This only admits a repair to verification. No hold is removed from the task. */
export function settingsRepair(task: Task, base: string) {
  const made = task.forged;
  const repair = task.repairs;
  if (
    !made?.ok ||
    !repair ||
    repair.replacedBy ||
    repair.base?.commit !== base ||
    repair.base.passed ||
    !repair.out ||
    made.held?.length !== 1 ||
    made.held[0]?.stops !== 'release'
  )
    return;
  const files = made.files.filter((f) => !tests.test(f.path));
  const file = files[0]?.path;
  if (
    files.length === 1 &&
    file &&
    ((vitest.test(file) && repair.script === 'test') ||
      (file === 'turbo.json' && (repair.script === 'build' || repair.script === 'test'))) &&
    made.held[0].said === settingsHold(file)
  )
    return file;
}

// An override such as workspace#test can silently replace the inherited build.
// Accept only appended build prerequisites on an already defined task.
function prerequisites(text: string) {
  const value: unknown = JSON.parse(text);
  // Reject duplicate keys and ambiguous encodings before comparing the objects.
  if (
    !isRecord(value) ||
    !isRecord(value.tasks) ||
    JSON.stringify(value) !==
      text.replace(/"(?:[^"\\]|\\.)*"|\s+/g, (part) => (part.startsWith('"') ? part : ''))
  )
    return;
  return value as { tasks: Record<string, unknown> };
}

function addsBuild(before: string, after: string) {
  const old = prerequisites(before);
  const next = prerequisites(after);
  if (!old || !next) return false;
  let added = false;
  for (const [key, value] of Object.entries(next.tasks)) {
    const previous = old.tasks[key];
    if (!/(^|#)(test|build)$/.test(key) || !isRecord(previous) || !isRecord(value)) continue;
    const from = previous.dependsOn;
    const to = value.dependsOn;
    if (!Array.isArray(from) || !Array.isArray(to) || to.length <= from.length) continue;
    if (
      !from.every((name, index) => name === to[index]) ||
      !to
        .slice(from.length)
        .every(
          (name) =>
            typeof name === 'string' && /^(?:\^|@?[\w.-]+(?:\/[\w.-]+)?#)?build$/.test(name),
        )
    )
      return false;
    value.dependsOn = from;
    added = true;
  }
  return added && JSON.stringify(next) === JSON.stringify(old);
}

// Never import a project's executable config. Compare everything except a single
// worker limit and its private, side-effect-free scheduling constants.
function workerLimit(text: string) {
  if (/\r(?!\n)|[\u2028\u2029]|\/\/[^\n]*(?:@ts-|eslint-|@vitest|sourceMappingURL)/.test(text))
    return;
  text = text.replace(/^[ \t]*\/\/[^\n]*\n/gm, '');
  if (/\x60|\\\r?\n|\*\//.test(text)) return;
  const matches = [...text.matchAll(/([,{]\s*maxWorkers:\s*)(\w+)(?=\s*[,}])/g)];
  const match = matches[0];
  const name = match?.[2];
  if (!match || !name || matches.length !== 1) return;
  const start = match.index + match[1]!.length;
  const line = text.slice(text.lastIndexOf('\n', start) + 1, start);
  if (/['"/]/.test(line)) return;
  let rest = text.replace(match[0], match[1] + 'LIMIT');
  if (/^[1-9]\d{0,2}$/.test(name)) return rest;
  if (!/^[A-Za-z_]\w*$/.test(name)) return;
  const take = (id: string) => {
    if (id.length > 64) return;
    const declaration = new RegExp('^const ' + id + ' = ([^;]{1,300});\\r?\\n', 'm').exec(rest);
    if (!declaration) return;
    rest = rest.replace(declaration[0], '');
    if (new RegExp('\\b' + id + '\\b').test(rest)) return;
    return declaration[1]!.replace(/\s+/g, ' ');
  };
  const value = take(name);
  if (!value) return;
  const parts = value.split(/\s*\?\s*undefined\s*:\s*/);
  if (
    parts.length > 2 ||
    !/^(?:[1-9]\d{0,2}|Math\.max\(1, Math\.floor\(os\.availableParallelism\(\) \/ [1-9]\d?\)\))$/.test(
      parts.at(-1)!,
    )
  )
    return;
  if (parts.length === 2) {
    const condition = parts[0]!;
    const expression = /^[A-Za-z_]\w*$/.test(condition) ? take(condition) : condition;
    if (
      !expression ||
      !/^process\.env(?:\.CI|\[['"]CI['"]\])(?: && process\.env(?:\.GRITSHIP_ISOLATED_CHECK|\[['"]GRITSHIP_ISOLATED_CHECK['"]\]) !== ['"]1['"])?$/.test(
        expression,
      )
    )
      return;
  }
  return rest;
}

// A test may split into smaller cases. Keep every changed assertion (including
// duplicates) and leave semantic coverage of the cases to the independent reader.
export function keepsAssertions(edits: string) {
  let cases = 0;
  const assertions = new Map<string, number>();
  for (const line of edits.split('\n')) {
    const change = line.startsWith('+') ? 1 : -1;
    const text = line.slice(1).trim();
    if (/^(?:it|test)\s*[.(]/.test(text)) cases += change;
    if (/\b(?:expect|assert)\b/.test(text))
      assertions.set(text, (assertions.get(text) ?? 0) + change);
  }
  return cases >= 0 && [...assertions.values()].every((n) => n >= 0);
}

export function preservesChecks(file: string, before: string, after: string) {
  try {
    if (file === 'turbo.json') return addsBuild(before, after);
    if (!vitest.test(file)) return false;
    const original = workerLimit(before);
    return !!original && original === workerLimit(after);
  } catch {
    return false;
  }
}
