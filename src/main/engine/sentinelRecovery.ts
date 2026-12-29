import fs from 'node:fs';
import path from 'node:path';
import type { Task } from '../../shared/board';
import { passedScripts } from '../../shared/repairs';
import type { Decision } from '../../shared/sentinel';
import { isRecord } from './ask';
import { supported } from './criteria';
import { halted } from './exec';
import { atWork, baseOf, lastReading, sentOf, testAddition, workOf } from './forge';
import { inClone, withCloneLock } from './git';
import { load as activity } from './log';
import { redact } from './redact';
import { approvedBlobs } from './resources';
import { leaksIn } from './secrets';
import { oid, type Remote } from './sentinelGit';
import { confirmedCorrection, matches, type RecordOfPull } from './sentinelState';

// Read only immutable objects and app-owned refs. Missing objects never trigger a fetch.
async function inspect<T>(
  folder: string,
  repo: string,
  verify: (read: (...args: string[]) => Promise<string>) => Promise<T>,
) {
  const clone = path.join(folder, 'repo');
  return withCloneLock(clone, async () => {
    const read = async (...args: string[]) => {
      if (halted()) throw new Error();
      const result = await inClone(clone, args, 5000, {
        plain: true,
        env: { GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_LITERAL_PATHSPECS: '1' },
      });
      if (result.code !== 0) throw new Error();
      return result.out.trimEnd();
    };
    try {
      if (
        !fs.lstatSync(clone).isDirectory() ||
        !fs.lstatSync(path.join(clone, '.git')).isDirectory()
      )
        return;
      const origin = await read('config', '--local', '--get-all', 'remote.origin.url');
      if (origin !== repo && origin !== repo + '.git') return;
      return await verify(read);
    } catch {
      // A missing clone, stale ref or unreadable file gives no authority.
      return;
    }
  });
}

function eligible(task: Task) {
  const made = task.forged;
  return (
    task.auto &&
    !task.outside &&
    !task.approval &&
    !task.closed &&
    !task.repairs?.replacedBy &&
    !task.notes?.findLast((n) => n.by === 'helm')?.asks &&
    made?.ok &&
    !made.cleared &&
    !made.repair &&
    !made.checks?.marks &&
    !made.held?.some((h) => h.stops === 'push')
  );
}

function failingTest(out: string | null) {
  return /^\s*FAIL\s+((?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.(?:test|spec)\.[cm]?[jt]sx?)(?:\s|$)/m.exec(
    out ?? '',
  )?.[1];
}

/** Only for exact publications matched by linked(). A job start on its own
 * cannot distinguish a manual push from the original worker's publication. */
export async function recover(
  folder: string,
  repo: string,
  item: RecordOfPull,
  task: Task,
  history: readonly Decision[],
) {
  const { pr } = item;
  const made = task.forged;
  if (
    !eligible(task) ||
    !made?.ok ||
    !made.pushed?.ok ||
    !made.opened?.ok ||
    made.opened.end ||
    made.at < task.added ||
    made.pushed.at < made.at ||
    made.opened.at < made.pushed.at ||
    item.held ||
    pr.fork ||
    !pr.main ||
    pr.draft ||
    pr.approval === 'changes' ||
    pr.approval === 'unknown' ||
    !oid(pr.head) ||
    !oid(pr.base) ||
    atWork(folder, task.id)
  )
    return;
  const last = lastReading(made.review);
  if (!last?.read || last.found.length || !oid(last.tree) || !supported(task, last.criteria))
    return;
  const tree = last.tree;
  const granted = made.opened.existing || made.opened.routed;
  const { repairs } = task;
  const failure =
    repairs &&
    !repairs.base?.passed &&
    repairs.base?.commit === pr.base &&
    repairs.base.at >= made.opened.at &&
    !made.held?.length &&
    passedScripts(made.checks, [repairs.script]) &&
    failingTest(repairs.out);
  if (made.released && (made.released.ok || made.released.why !== 'moved' || !failure)) return;
  if (!failure && (made.opened.existing || made.opened.routed)) return;
  const lines: readonly unknown[] = activity(folder);
  const [end, previous] = lines.filter(
    (line) => isRecord(line) && line.did === 'ended' && line.task === task.id,
  );
  // Older corrections logged a push before GitHub confirmed its PR. Require
  // both the prior publication and confirmation of this exact replacement.
  const pushedAt = made.pushed.at;
  const corrected =
    item.ownerMerge &&
    item.attempts > 0 &&
    isRecord(previous) &&
    previous.who === (made.worker ?? 'forge') &&
    previous.end === 'pushed' &&
    previous.pull === pr.number &&
    typeof previous.at === 'string' &&
    previous.at >= task.added &&
    previous.at <= made.at &&
    passedScripts(made.checks, repairs ? [repairs.script] : []) &&
    made.checks.against?.head === pr.head &&
    made.checks.against.base === pr.base &&
    history.some((d) => d.what === confirmedCorrection && d.at >= pushedAt && matches(d, pr));
  if (
    isRecord(end) &&
    (end.who !== (made.worker ?? 'forge') ||
      end.end !== 'pushed' ||
      (end.pull !== undefined && end.pull !== pr.number && !(end.pull === null && corrected)) ||
      typeof end.at !== 'string' ||
      end.at < made.pushed.at)
  )
    return;
  return inspect(folder, repo, async (read) => {
    const [branch, sent, base, reviewed] = (
      await read(
        'rev-parse',
        'refs/heads/' + made.branch,
        sentOf(task.id),
        baseOf(task.id),
        pr.head + '^{tree}',
      )
    ).split('\n');
    if (
      branch !== pr.head ||
      sent !== pr.head ||
      !oid(base) ||
      reviewed !== tree ||
      (await read('rev-list', '--parents', '-1', pr.head)) !== pr.head + ' ' + base
    )
      return;
    // A newly introduced failing test could not have run on this repair.
    // A generic red check or a changed line number is insufficient evidence.
    if (
      failure &&
      failure.length <= 240 &&
      base !== pr.base &&
      !made.files.some((f) => f.path === failure) &&
      (await read('merge-base', base, pr.base)) === base &&
      (await read(
        'diff-tree',
        '--no-renames',
        '--diff-filter=A',
        '--name-only',
        '-r',
        base,
        pr.base,
        '--',
        failure,
      )) === failure &&
      !(await read('ls-tree', tree, '--', failure)) &&
      /^100644 blob /.test(await read('ls-tree', pr.base, '--', failure))
    )
      return 'obsolete' as const;
    if (made.released || granted) return;
    return { id: task.id, added: task.added, at: made.at, tree };
  });
}

/** Only consider the entire PR, never just the worker's last commit. */
export function routineRepair(item: RecordOfPull, task: Task) {
  const { pr, review } = item;
  const made = task.forged;
  if (
    !item.ownerMerge ||
    item.verifiedRepair ||
    item.unverifiedRepair ||
    item.sensitive ||
    !review ||
    review.owner ||
    review.decision ||
    review.findings.length ||
    !supported(task, review.criteria) ||
    !eligible(task) ||
    !made?.ok ||
    !made.opened?.ok ||
    made.more ||
    made.held?.length ||
    !(item.recovered || made.opened.existing === pr.head || made.opened.routed === pr.head) ||
    (!task.repairs && !item.attempts) ||
    !passedScripts(made.checks, task.repairs ? ['test', task.repairs.script] : ['test']) ||
    made.checks.against?.head !== pr.head ||
    made.checks.against.base !== pr.base ||
    item.reviewedChecks !== made.checks.at ||
    pr.files !== 1 ||
    made.files.length !== 1 ||
    !pr.additions ||
    pr.additions + pr.deletions > 80
  )
    return;
  const file = made.files[0]!;
  if (file.added !== pr.additions || file.removed !== pr.deletions) return;
  if (!pr.deletions && /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file.path)) return 'test';
  const repair = task.repairs;
  if (
    review.coveragePreserved &&
    repair?.script === 'test' &&
    repair.base?.commit === pr.base &&
    repair.base.passed === false &&
    failingTest(repair.out) === file.path
  )
    return 'setup';
  if (
    /^(?:README|docs\/(?:[\w-]+\/)*[\w-]+)\.md$/.test(file.path) &&
    !/\/(?:AGENTS|CLAUDE|SKILL)\.md$/i.test(file.path)
  )
    return 'docs';
}

/** Before an unattended merge, check the publication and independently
 * reviewed tree again. A board summary cannot prove file mode or contents. */
export async function verifyRoutine(folder: string, repo: string, item: RecordOfPull, task: Task) {
  const kind = routineRepair(item, task);
  const made = task.forged;
  const { pr } = item;
  if (!kind || !made?.ok || atWork(folder, task.id)) return false;
  const last = lastReading(made.review);
  if (!last?.read || !oid(last.tree) || last.found.length || !supported(task, last.criteria))
    return false;
  const file = made.files[0]!.path;
  const verified = await inspect(folder, repo, async (read) => {
    const refs = await read(
      'rev-parse',
      'refs/heads/' + made.branch,
      sentOf(task.id),
      baseOf(task.id),
      pr.head + '^{tree}',
    );
    if (refs !== [pr.head, pr.head, pr.base, last.tree].join('\n')) return false;
    const diff = [
      'diff',
      '--no-color',
      '--no-renames',
      '--no-ext-diff',
      '--no-textconv',
      pr.base,
      pr.head,
    ];
    if (
      (await read(...diff, '--numstat', '-z')) !==
      [pr.additions, pr.deletions, file].join('\t') + '\0'
    )
      return false;
    if (kind === 'test') return true;
    for (const ref of [pr.base, pr.head]) {
      if (!(await read('ls-tree', ref, '--', file)).startsWith('100644 blob ')) return false;
      const object = ref + ':' + file;
      if (Number(await read('cat-file', '-s', object)) > 100_000) return false;
      // Markdown front matter can change site configuration.
      if (
        kind === 'docs' &&
        /^\s*(?:---|\+\+\+)(?:\s|$)/.test(await read('cat-file', 'blob', object))
      )
        return false;
    }
    const patch = await read(...diff, '--unified=0');
    const hunk = patch.indexOf('\n@@');
    if (
      hunk < 0 ||
      patch.length > 20000 ||
      patch !== redact(patch) ||
      leaksIn(patch, kind === 'setup' ? 'code' : undefined).length
    )
      return false;
    const edits = patch.slice(hunk);
    if (kind === 'docs') return !/^[+-].*?(?:[<>\x60{}[\]]|:\/\/|---|\+\+\+|~~~)/m.test(edits);
    // A reviewer cannot waive lost assertions, fewer cases or disabled checks.
    const cases = (sign: string) =>
      edits
        .split('\n')
        .filter((line) => line.startsWith(sign) && /\b(?:it|test|describe)\s*[.(]/.test(line))
        .length;
    return (
      cases('+') >= cases('-') &&
      !/^-.*\b(?:expect|assert)\b/m.test(edits) &&
      strengthensTests(edits)
    );
  });
  if (!verified || kind !== 'test') return !!verified;
  const change = await testAddition(folder, task, pr.base, pr.head);
  return !!change && addsAssertions(change.patch);
}

function strengthensTests(patch: string) {
  return (
    /^\+[ \t]*(?:await )?(?:assert|expect)\s*[.(]/m.test(patch) &&
    // A star followed by a slash can also end a regular expression.
    !/^\+[ \t]*\*\//m.test(patch) &&
    !/^\+.*(?:\/\*|\.(?:skip|skipIf|runIf|only|todo|fails)\b|\b(?:xit|xtest|xdescribe|fit|fdescribe|eval|fetch)\s*\(|@ts-|eslint-disable|istanbul ignore|c8 ignore|v8 ignore)/m.test(
      patch,
    )
  );
}

export function addsAssertions(patch: string) {
  const hunk = patch.indexOf('\n@@');
  if (hunk < 0) return false;
  const edits = patch.slice(hunk);
  return (
    edits.split('\n').filter((line) => line.startsWith('+')).length <= 80 &&
    strengthensTests(edits) &&
    !/^\+.*\b(?:process|child_process|require|import|return|writeFileSync|writeFile|exec|spawn|unlink|rmSync)\b/m.test(
      edits,
    )
  );
}

/** An independently opened PR can prove what it contains, never who owns it. */
export function matchingRepair(pr: Remote, tasks: Task[]) {
  if (pr.fork || pr.draft || !pr.main || !oid(pr.tree) || !oid(pr.base)) return;
  const matches = tasks.filter((task) => {
    const made = task.forged;
    if (
      !eligible(task) ||
      !task.repairs ||
      !made?.ok ||
      made.pushed ||
      made.opened ||
      made.more ||
      made.files.length !== pr.files ||
      !passedScripts(made.checks, [task.repairs.script])
    )
      return false;
    const review = lastReading(made.review);
    return (
      review?.read &&
      !review.found.length &&
      review.tree === pr.tree &&
      made.files.some((f) => f.added === null && f.removed === null)
    );
  });
  return matches.length === 1 ? matches[0] : undefined;
}

export async function verifyAssets(folder: string, repo: string, pr: Remote, task: Task) {
  const made = task.forged;
  const tree = pr.tree;
  if (!made?.ok || !oid(tree) || atWork(folder, task.id)) return;
  const binaries = made.files
    .filter((f) => f.added === null && f.removed === null)
    .map((f) => f.path);
  const files = made.files.map((f) => f.path);
  return inspect(folder, repo, async (read) => {
    if ((await read('rev-parse', '--verify', baseOf(task.id))) !== pr.base) return;
    const blobs = approvedBlobs(folder, workOf(folder, task.id), files, binaries);
    if (!blobs?.size || binaries.some((file) => !blobs.has(file))) return;
    const entries = new Set((await read('ls-tree', '-z', tree, '--', ...blobs.keys())).split('\0'));
    for (const [name, blob] of blobs) if (!entries.has('100644 blob ' + blob + '\t' + name)) return;
    return new Map(binaries.map((file) => [file, blobs.get(file)!]));
  });
}
