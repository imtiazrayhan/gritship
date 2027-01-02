import fs from 'node:fs';
import path from 'node:path';
import type { Forged, Task } from '../../shared/board';
import { waitingForStep } from '../../shared/initiative';
import { passedScripts, publication } from '../../shared/repairs';
import type { Decision } from '../../shared/sentinel';
import { foreign, strangersIn } from '../../shared/strangers';
import { isRecord } from './ask';
import { isDate } from './board';
import { supported } from './criteria';
import { stillHeld } from './diffGate';
import { halted } from './exec';
import {
  atWork,
  baseOf,
  beside,
  filed,
  lastReading,
  PLAIN,
  refused,
  sentOf,
  testAddition,
  unchangedMerge,
  workOf,
} from './forge';
import { inClone, withCloneLock } from './git';
import { load as activity } from './log';
import { shown } from './project';
import { redact } from './redact';
import { regressionId } from './regression';
import { approvedBlobs } from './resources';
import { leaksIn } from './secrets';
import { oid, type Remote } from './sentinelGit';
import { policy, useLocalChecks } from './sentinelPolicy';
import { preservesChecks, settingsRepair } from './sentinelSettings';
import { confirmedCorrection, type RecordOfPull } from './sentinelState';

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
    !foreign(task) &&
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

/**
 * The record that a task should have of the open PR on its branch, in a project with full autonomy.
 * Only a push of GritShip writes the ref of the task. So a PR whose head is exactly that commit is
 * GritShip's own, also when the record lost it. What the record lacks comes from Git and from
 * GitHub. It gets no checks and no review that way, so the gate asks for new ones before a merge.
 * Undefined when nothing is missing, and when anything speaks against the proof.
 */
export async function ownPull(
  folder: string,
  repo: string,
  pr: Remote,
  task: Task,
): Promise<Forged | undefined> {
  const made = task.forged;
  // Without a record the owner can have discarded the change, and the ref is still there then.
  if (
    !made ||
    pr.fork ||
    !pr.main ||
    !oid(pr.head) ||
    !oid(pr.base) ||
    !task.auto ||
    foreign(task) ||
    task.approval ||
    task.closed ||
    atWork(folder, task.id)
  )
    return;
  const { number, head, target } = pr;
  const at = new Date().toISOString();
  const sent = async (read: (...args: string[]) => Promise<string>) =>
    (await read('rev-parse', '--verify', sentOf(task.id))) === head;
  // An older version of GritShip pushed a correction and did not note that it went out.
  if (made.ok && made.repair && made.pushed?.ok && made.pushed.commit === head) {
    const { repair, pushed, ...change } = made;
    const { opened } = repair.published;
    if (
      (pushed.base ?? target) !== target ||
      change.cleared ||
      change.released ||
      !opened?.ok ||
      opened.end ||
      opened.number !== number ||
      !(await inspect(folder, repo, sent))
    )
      return;
    return {
      ...change,
      pushed: { ...pushed, base: target },
      opened: { ok: true, at: pushed.at, number, existing: head },
    };
  }
  const known = publication(task);
  if (known?.pushed?.ok) {
    const { opened, pushed, released } = known;
    if (
      pushed.commit !== head ||
      (pushed.base ?? target) !== target ||
      known.cleared ||
      (opened?.ok && (opened.end || opened.number !== number)) ||
      (released && !refused(released))
    )
      return;
    const granted = opened?.ok && (opened.routed === head || opened.existing === head);
    if ((granted && !released) || !(await inspect(folder, repo, sent))) return;
    const back = {
      ...known,
      pushed: { ...pushed, base: target },
      opened: granted
        ? opened
        : { ok: true as const, at: opened?.ok ? opened.at : at, number, existing: head },
    };
    // The direct push did not happen, and the PR took its place.
    delete back.released;
    return made.ok && made.repair
      ? { ...made, repair: { ...made.repair, published: back, existing: true } }
      : back;
  }
  const { by, worker } = made;
  if (!by || (made.ok && made.branch !== pr.branch)) return;
  const found = await inspect(folder, repo, async (read) => {
    if (!(await sent(read))) return;
    const from = await read('merge-base', pr.base, head);
    return {
      from,
      at: new Date(await read('show', '-s', '--format=%cI', head)).toISOString(),
      ...filed(await read('diff', '--numstat', '-z', ...PLAIN, from, head)),
    };
  });
  // A new board counts its tasks from 1 again, and the refs of the old one are still there.
  if (!found || found.at < task.added) return;
  const local = await beside(folder, task, head, found.from);
  if (local === undefined) return;
  const published = {
    ok: true as const,
    at: found.at,
    by,
    ...(worker && { worker }),
    branch: pr.branch,
    folder: made.ok ? made.folder : shown(workOf(folder, task.id)),
    files: found.files,
    more: found.more,
    pushed: { ok: true as const, at: found.at, commit: head, base: target },
    opened: { ok: true as const, at, number, existing: head },
  };
  return made.ok && local
    ? { ...made, repair: { repo, added: task.added, published, ...local, existing: true } }
    : published;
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
  const endings = lines.filter(
    (line) => isRecord(line) && line.did === 'ended' && line.task === task.id,
  );
  const worker = made.worker ?? 'forge';
  // A failed scratch edit leaves the published commit untouched. Only look
  // past failures accounted for by this worker's saved correction attempt.
  let index = 0;
  const stop = made.unrevised;
  if (item.ownerMerge && item.attempts && stop?.stop === 'failed' && stop.at >= made.opened.at) {
    for (const line of endings) {
      if (
        !isRecord(line) ||
        line.end !== 'failed' ||
        line.who !== worker ||
        (line.pull != null && line.pull !== pr.number) ||
        !isDate(line.at) ||
        line.at < (index ? made.opened.at : stop.at)
      )
        break;
      index++;
    }
  }
  const end = endings[index],
    previous = endings[index + 1];
  if (index && (!isRecord(end) || (end.pull !== pr.number && end.pull !== null))) return;
  // Older corrections logged a push before GitHub confirmed its PR. Require
  // both the prior publication and confirmation of this exact replacement.
  const pushedAt = made.pushed.at;
  const confirmedBase =
    history.find(
      (d) =>
        d.what === confirmedCorrection &&
        d.at >= pushedAt &&
        d.number === pr.number &&
        d.head === pr.head &&
        d.target === pr.target,
    )?.base ?? item.confirmedBase;
  const corrected =
    item.ownerMerge &&
    item.attempts > 0 &&
    isRecord(previous) &&
    previous.who === worker &&
    previous.end === 'pushed' &&
    previous.pull === pr.number &&
    typeof previous.at === 'string' &&
    previous.at >= task.added &&
    previous.at <= made.at &&
    passedScripts(made.checks, repairs ? [repairs.script] : []) &&
    made.checks.against?.head === pr.head &&
    confirmedBase &&
    (made.checks.against.base === confirmedBase || made.checks.against.base === pr.base);
  if (
    isRecord(end) &&
    (end.who !== worker ||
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
      (isRecord(end) && end.pull === null && base !== confirmedBase) ||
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
    return {
      id: task.id,
      added: task.added,
      at: made.at,
      tree,
      ...(isRecord(end) && end.pull === null && { confirmedBase: base }),
    };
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
export function matchingRepair(pr: Remote, tasks: Task[], includeText = false) {
  const tree = pr.tree ?? (includeText ? pr.earlier?.tree : undefined);
  if (pr.fork || pr.draft || !pr.main || !oid(tree) || !oid(pr.base)) return;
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
      review.tree === tree &&
      (includeText || made.files.some((f) => f.added === null && f.removed === null))
    );
  });
  return matches.length === 1 ? matches[0] : undefined;
}

async function assets(folder: string, repo: string, pr: Remote, task: Task) {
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
    return { blobs, pins: new Map(binaries.map((file) => [file, blobs.get(file)!])) };
  });
}

export async function verifyAssets(folder: string, repo: string, pr: Remote, task: Task) {
  return (await assets(folder, repo, pr, task))?.pins;
}

/** Only for the task of an exact publication matched by linked(). Nobody can read these
 * files, so all of them have to be in the record of the site's commands and in the tree. */
export async function verifyWritten(folder: string, repo: string, pr: Remote, task: Task) {
  const made = publication(task);
  const end = made?.commands?.end;
  const { tree } = pr;
  if (!made || !end?.ok || !oid(tree) || atWork(folder, task.id)) return;
  const blobs = new Map(end.files.map((f) => [f.path, f.blob]));
  const pins = new Map<string, string>();
  for (const file of made.files) {
    if (file.added !== null || file.removed !== null) continue;
    const blob = blobs.get(file.path);
    if (!blob) return;
    pins.set(file.path, blob);
  }
  if (!pins.size) return;
  return inspect(folder, repo, async (read) => {
    if ((await read('rev-parse', '--verify', baseOf(task.id))) !== pr.base) return;
    const entries = new Set((await read('ls-tree', '-z', tree, '--', ...pins.keys())).split('\0'));
    for (const [name, blob] of pins) if (!entries.has('100644 blob ' + blob + '\t' + name)) return;
    return pins;
  });
}

/** The remote only supplies a tree for a single-commit PR. Recover the original
 * one from Git and prove that just the test addition separates it from the tip. */
async function publishedRepair(
  folder: string,
  repo: string,
  pr: Remote,
  tasks: Task[],
  { parent, base }: NonNullable<RecordOfPull['publishedFix']>,
) {
  if (pr.fork || pr.draft || !pr.main || !oid(pr.head) || !oid(parent) || !oid(base)) return;
  const tree = await inspect(folder, repo, async (read) => {
    if (
      (await read('rev-list', '--parents', '-1', pr.head)) !== pr.head + ' ' + parent ||
      (await read('rev-list', '--parents', '-1', parent)) !== parent + ' ' + base
    )
      return;
    return read('rev-parse', parent + '^{tree}');
  });
  if (!oid(tree)) return;
  const original = { ...pr, head: parent, tree, base };
  const task = matchingRepair(original, tasks);
  if (!task) return;
  const addition = await testAddition(folder, task, tree, pr.head);
  if (addition && addsAssertions(addition.patch)) return { original, task };
}

export async function publishedAssets(...args: Parameters<typeof publishedRepair>) {
  const proof = await publishedRepair(...args);
  if (proof) return verifyAssets(args[0], args[1], proof.original, proof.task);
}

/** Only a complete diff, pinned assets, a new verdict or a proven settings
 * change can resolve these holds. They remain in force for ordinary merges.
 * `alone` is as `unattended` of the gate has it. */
export function verifiableHolds(task: Task, base: string | undefined, alone: boolean) {
  const made = task.forged;
  if (!made?.ok || !made.held?.length || !eligible(task)) return false;
  if (base && settingsRepair(task, base)) return true;
  const binary = made.files.some((f) => f.added === null);
  return stillHeld(made.held, alone && !strangersIn(task)).every(
    (h) =>
      h.stops === 'release' &&
      (h.said === 'It is too long for the second reader, who was given a part of it.' ||
        h.said ===
          'The reader could not verify every current acceptance criterion. Review the evidence before release.' ||
        (binary &&
          /^It changes .+, which (?:is|are) no text\. The second reader was not shown (?:it|them)\.$/.test(
            h.said,
          ))),
  );
}

/** Prove the entire change. A separately opened branch gets no ongoing
 * authority, even if Sentinel itself added tests to the previous commit. */
export async function verifyRepair(
  folder: string,
  repo: string,
  pr: Remote,
  item: RecordOfPull,
  tasks: Task[],
  linked: Task | undefined,
  alone: boolean,
) {
  if (!oid(pr.head) || !oid(pr.base) || pr.fork || !pr.main || pr.draft || item.held) return;
  const receipt = item.publishedFix;
  const published = receipt && !linked && (await publishedRepair(folder, repo, pr, tasks, receipt));
  if (receipt && !published) return;
  const task = linked ?? (published ? published.task : matchingRepair(pr, tasks, true));
  const localChecks = useLocalChecks(pr, policy(folder));
  const made = task?.forged;
  if (
    !task ||
    !eligible(task) ||
    !made?.ok ||
    made.more ||
    made.released ||
    atWork(folder, task.id) ||
    waitingForStep(tasks, task.id) ||
    !passedScripts(made.checks, task.repairs ? [task.repairs.script] : []) ||
    (linked &&
      ((!task.repairs && !item.attempts && !localChecks) ||
        !made.opened?.ok ||
        made.opened.end ||
        !(item.recovered || made.opened.existing === pr.head || made.opened.routed === pr.head)))
  )
    return;
  const review = lastReading(made.review);
  if (!review?.read || review.found.length || !oid(review.tree)) return;
  const original = review.tree;
  const steps = made.checks.steps.map((s) => s.name);
  const binary = made.files.some((f) => f.added === null);
  const file = linked && settingsRepair(linked, pr.base);
  if (made.held?.length && !verifiableHolds(task, linked && pr.base, alone)) return;
  const originalBase = linked
    ? await inspect(folder, repo, (read) => read('rev-parse', '--verify', baseOf(task.id)))
    : (receipt?.base ?? pr.earlier?.base ?? pr.base);
  if (!oid(originalBase)) return;
  const moved = originalBase !== pr.base;
  if (
    moved &&
    (pr.method !== 'merge' || (!localChecks && (pr.merge !== 'clean' || pr.ci !== 'passed')))
  )
    return;
  const source = { ...pr, base: originalBase, tree: original };
  const written = binary && linked ? await verifyWritten(folder, repo, source, linked) : undefined;
  const approved =
    binary && !written
      ? await assets(folder, repo, source, task)
      : { pins: undefined, blobs: new Map<string, string>() };
  if (!approved) return;
  return inspect(folder, repo, async (read) => {
    if ((await read('rev-parse', '--verify', baseOf(task.id))) !== originalBase) return;
    if (
      linked &&
      (await read('rev-parse', 'refs/heads/' + made.branch, sentOf(task.id))) !==
        pr.head + '\n' + pr.head
    )
      return;
    const tree =
      published || linked || moved ? await read('rev-parse', pr.head + '^{tree}') : pr.tree;
    if (
      !oid(tree) ||
      (!published && tree !== original) ||
      ((linked || (moved && !published)) &&
        (await read('rev-list', '--parents', '-1', pr.head)) !== pr.head + ' ' + originalBase)
    )
      return;
    const diff = [
      'diff',
      '--no-color',
      '--no-renames',
      '--no-ext-diff',
      '--no-textconv',
      originalBase,
    ];
    const raw = (await read(...diff, tree, '--raw', '--no-abbrev', '-z')).split('\0');
    if (
      raw.length !== 2 * pr.files + 1 ||
      raw.some(
        (row, i) => i % 2 === 0 && row && !/^:(?:100644|000000) 100644 \w+ \w+ [AM]$/.test(row),
      )
    )
      return;
    const stats = (await read(...diff, original, '--numstat', '-z')).split('\0');
    if (
      stats.length !== pr.files + 1 ||
      made.files.length !== pr.files ||
      !made.files.every((f) =>
        stats.includes([f.added ?? '-', f.removed ?? '-', f.path].join('\t')),
      )
    )
      return;
    const current = published ? (await read(...diff, tree, '--numstat', '-z')).split('\0') : stats;
    const count = (index: number) =>
      current.reduce((n, row) => n + (Number(row.split('\t')[index]) || 0), 0);
    if (count(0) !== pr.additions || count(1) !== pr.deletions) return;
    let settings: string | undefined;
    if (file) {
      const contents = async (ref: string) => {
        const blob = ref + ':' + file;
        if (Number(await read('cat-file', '-s', blob)) > 60_000) return '';
        return read('cat-file', 'blob', blob);
      };
      const before = await contents(originalBase);
      const after = await contents(tree);
      // Without this proof, a PR of a project with full autonomy goes on as any other change.
      if (before && after && preservesChecks(file, before, after)) {
        settings = file;
        approved.blobs.set(file, await read('rev-parse', tree + ':' + file));
      } else if (!alone) return;
    }
    // Keep the original publication intact. Check and review the actual merge
    // tree only if every before and after blob, file mode and path still matches.
    const proposed = moved
      ? await unchangedMerge(path.join(folder, 'repo'), pr.head, pr.base, originalBase)
      : tree;
    if (!proposed) return;
    // A saved reproduction belongs to the exact test added by this task.
    const test = made.regression;
    const regression =
      task.defect &&
      test &&
      regressionId(test.file) === task.id &&
      oid(test.blob) &&
      raw.some(
        (row, i) => i % 2 === 0 && row.endsWith(' ' + test.blob + ' A') && raw[i + 1] === test.file,
      )
        ? test.file
        : undefined;
    return {
      task,
      tree: proposed,
      moved,
      regression,
      ...approved,
      written,
      settings,
      coverage: !!settings || made.files.some((f) => /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(f.path)),
      steps,
    };
  });
}
