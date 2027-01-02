// A fixed set of GitHub requests through the owner's gh. No branch, title or model
// output is ever used as a command, URL, GraphQL selection or merge argument.
import type { FailedCheck, PullRequest, Revision } from '../../shared/sentinel';
import { isRecord } from './ask';
import { json } from './audit';
import { isDate, printed, PRINTED } from './board';
import { KNOWN } from './check';
import { prose } from './diffGate';
import { exec, halted, LEFT_OUT } from './exec';
import { visible } from './fence';
import { line } from './profile';
import { repoAddress, target } from './project';
import { find, START } from './pull';
import { READ } from './reading';
import { redact } from './redact';
import { keepsAssertions } from './sentinelSettings';

const LONG = 10_000_000;
/** The end of the log of a job that is kept: the failed step, and the little that comes after it. */
const LOG = 300_000;
const invalid = () =>
  new Error('GitHub returned incomplete pull request data. Refresh to try again.');
/** GitHub answered with the same repository at another address. `ours` says whether the signed-in
 * account administers it there. */
export class Moved extends Error {
  constructor(
    readonly from: string,
    readonly to: string,
    readonly ours: boolean,
  ) {
    super('The repository moved to ' + to);
  }
}
const count = (x: unknown): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
export const oid = (x: unknown): x is string => typeof x === 'string' && /^[a-f0-9]{40}$/.test(x);
export const numbered = (x: unknown): x is number => count(x) && x > 0 && x <= 2147483647;
const clean = (value: unknown, max: number) => line(redact(visible(value)), max);

export interface Remote extends PullRequest {
  /** Present only for a single commit directly on the live base. */
  tree?: string;
  /** A single commit on another parent can be verified locally for merging only. */
  earlier?: { base: string; tree: string };
  body: string;
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  mergedAt?: string;
  mergeCommit?: string;
}

/** What a request asks about one pull request beyond the fields of a plain list. */
interface Detail {
  number: number;
  /** The evidence that billing stopped a job. */
  billing: boolean;
  /** The steps of each job, which say what GitHub ran. */
  steps: boolean;
}

// GraphQL refuses one field with two arguments, so the steps with names have an alias.
const fields = (more?: Detail) => `
  number state mergedAt mergeCommit { oid } title body author { login } headRefName headRefOid
  baseRefName baseRefOid baseRef { name target { oid } }
  headRef { target { ... on Commit { oid tree { oid } parents(first: 1) { totalCount nodes { oid } } } } }
  isCrossRepository isDraft changedFiles additions deletions mergeStateStatus mergeable
  statusCheckRollup { state commit { oid } ${
    more
      ? `
    contexts(first: 10) {
      totalCount nodes {
        __typename
        ... on StatusContext { state }
        ... on CheckRun {
          status conclusion${more.billing ? ` isRequired(pullRequestNumber: ${more.number})` : ''}
          checkSuite { app { databaseId slug } commit { oid }${
            more.steps ? ' workflowRun { event file { path } }' : ''
          } }${
            more.billing
              ? `
          steps(first: 1) { totalCount }
          annotations(first: 1) { totalCount nodes { annotationLevel message } }`
              : ''
          }${
            more.steps
              ? `
          named: steps(first: 50) { nodes { name status conclusion } }`
              : ''
          }
        }
      }
    }`
      : 'contexts { totalCount }'
  } }
  reviewDecision latestOpinionatedReviews(first: 50) { totalCount nodes { state } }
`;

function approval(pr: Record<string, unknown>): PullRequest['approval'] {
  const r = pr.latestOpinionatedReviews;
  if (
    !isRecord(r) ||
    !Array.isArray(r.nodes) ||
    r.nodes.length !== r.totalCount ||
    r.nodes.some(
      (n: unknown) =>
        !isRecord(n) ||
        !['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].some((value) => value === n.state),
    )
  )
    return 'unknown';
  if (
    pr.reviewDecision === 'CHANGES_REQUESTED' ||
    r.nodes.some((n: unknown) => isRecord(n) && n.state === 'CHANGES_REQUESTED')
  )
    return 'changes';
  if (pr.reviewDecision === 'REVIEW_REQUIRED') return 'required';
  if (pr.reviewDecision === 'APPROVED') return 'approved';
  return pr.reviewDecision === null ? 'none' : 'unknown';
}

function checks(rollup: unknown): PullRequest['ci'] {
  if (
    !isRecord(rollup) ||
    !isRecord(rollup.contexts) ||
    !count(rollup.contexts.totalCount) ||
    !rollup.contexts.totalCount
  )
    return 'missing';
  if (rollup.state === 'SUCCESS') return 'passed';
  return rollup.state === 'FAILURE' || rollup.state === 'ERROR' ? 'failed' : 'pending';
}

/** Whether a check is a job of GitHub Actions on this exact commit. */
const ofActions = (suite: unknown, head: string) =>
  isRecord(suite) &&
  isRecord(suite.app) &&
  suite.app.slug === 'github-actions' &&
  suite.app.databaseId === 15368 &&
  isRecord(suite.commit) &&
  suite.commit.oid === head;

// GitHub names a step without a name of its own after its command. Only the whole name
// says what ran: a flag can leave out a part, and "Lint and build" can be any command.
const commands = (script: string) => [
  ...['npm run', 'pnpm run', 'pnpm', 'yarn run', 'yarn', 'bun run'].map((by) => `${by} ${script}`),
  ...(script === 'test' ? ['npm test'] : []),
];

/** A step with the command of a script, and the workflow file it ran from. */
interface Step {
  script: string;
  command: string;
  file: string;
}

// A step can have any name, and for a reusable workflow GitHub names the file of its caller. Such
// a step passes only beside the plain line in that file, and a change of it waits for the owner.
function workflowOf(suite: unknown) {
  const run = isRecord(suite) && suite.workflowRun;
  // Only these two check out the change by default, so a run for another event cannot vouch for it.
  if (!isRecord(run) || (run.event !== 'pull_request' && run.event !== 'push')) return undefined;
  const { file } = run;
  return isRecord(file) && typeof file.path === 'string'
    ? /^\.github\/workflows\/([^/]+\.ya?ml)$/.exec(file.path)?.[1]
    : undefined;
}

// A green result alone is never enough, since a deployment gives it without any script.
// Behind failed checks a step says only that GitHub judges its script, so a bad end counts too.
function stepsRun(row: unknown, { head, ci, ciUnavailable }: PullRequest): Step[] {
  const rollup = isRecord(row) && row.statusCheckRollup;
  const passed = ci === 'passed';
  if (
    (!passed && (ci !== 'failed' || ciUnavailable)) ||
    !isRecord(rollup) ||
    !isRecord(rollup.commit) ||
    rollup.commit.oid !== head ||
    !isRecord(rollup.contexts) ||
    !Array.isArray(rollup.contexts.nodes)
  )
    return [];
  const steps: Step[] = [];
  for (const check of rollup.contexts.nodes as unknown[]) {
    const file = isRecord(check) && workflowOf(check.checkSuite);
    if (
      !file ||
      check.__typename !== 'CheckRun' ||
      (passed && (check.status !== 'COMPLETED' || check.conclusion !== 'SUCCESS')) ||
      !ofActions(check.checkSuite, head) ||
      !isRecord(check.named) ||
      !Array.isArray(check.named.nodes)
    )
      continue;
    let broken = false;
    for (const step of check.named.nodes as unknown[]) {
      if (!isRecord(step) || step.status !== 'COMPLETED') continue;
      const { conclusion } = step;
      const failed = conclusion === 'FAILURE' || conclusion === 'TIMED_OUT';
      // Without a failure before it, a step was skipped by a condition of its own.
      const counts = failed || (conclusion === 'SKIPPED' && broken);
      broken ||= failed || conclusion === 'CANCELLED';
      if (conclusion !== 'SUCCESS' && (passed || !counts)) continue;
      for (const script of KNOWN) {
        const command = commands(script).find((one) => step.name === 'Run ' + one);
        if (command) steps.push({ script, command, file });
      }
    }
  }
  return steps;
}

// Read line by line and not as YAML, so that whatever is unusual does not count.
function runLines(text: string) {
  const lines = new Set<string>();
  // What stands deeper than a key with a block of text is that text, and no step.
  let block = Infinity;
  for (const row of text.split('\n')) {
    const line = row.trimEnd();
    if (!line || line.search(/[^ ]/) > block) continue;
    const [, before = '', key, value = ''] = /^( *(?:- +)?)(\S+): (.*)$/.exec(line) ?? [];
    block = /^ *[|>]/.test(value) ? before.length : Infinity;
    if (key === 'run') lines.add(value);
  }
  return lines;
}

// The name of a step does not say that its failure was ignored or that it ran in another
// folder, so its file must. One that says either, or that cannot be read, is left out.
function plainFiles(folder: unknown): Map<string, Set<string>> {
  const files = new Map<string, Set<string>>();
  if (!isRecord(folder) || !Array.isArray(folder.entries)) return files;
  for (const entry of folder.entries as unknown[]) {
    if (!isRecord(entry) || typeof entry.name !== 'string') return new Map();
    const file = entry.object;
    if (
      isRecord(file) &&
      file.isTruncated === false &&
      file.isBinary === false &&
      typeof file.text === 'string' &&
      !/continue-on-error|working-directory/.test(file.text)
    )
      files.set(entry.name, runLines(file.text));
  }
  return files;
}

// A failed check is never enough. GitHub Actions must confirm that every
// non-passing job was optional and never ran a step on this exact commit.
function billingOnly(rollup: unknown, head: string) {
  if (
    !isRecord(rollup) ||
    rollup.state !== 'FAILURE' ||
    !isRecord(rollup.commit) ||
    rollup.commit.oid !== head ||
    !isRecord(rollup.contexts) ||
    !Array.isArray(rollup.contexts.nodes) ||
    rollup.contexts.totalCount !== rollup.contexts.nodes.length
  )
    return false;
  let unavailable = false;
  for (const check of rollup.contexts.nodes as unknown[]) {
    if (!isRecord(check)) return false;
    if (check.__typename === 'StatusContext' && check.state === 'SUCCESS') continue;
    if (check.__typename !== 'CheckRun' || check.status !== 'COMPLETED') return false;
    if (check.conclusion === 'SUCCESS') continue;
    const { steps, annotations } = check;
    if (
      check.conclusion !== 'FAILURE' ||
      check.isRequired !== false ||
      !ofActions(check.checkSuite, head) ||
      !isRecord(steps) ||
      steps.totalCount !== 0 ||
      !isRecord(annotations) ||
      annotations.totalCount !== 1 ||
      !Array.isArray(annotations.nodes) ||
      annotations.nodes.length !== 1
    )
      return false;
    const note: unknown = annotations.nodes[0];
    if (
      !isRecord(note) ||
      note.annotationLevel !== 'FAILURE' ||
      typeof note.message !== 'string' ||
      !note.message.startsWith(
        'The job was not started because recent account payments have failed or your spending limit needs to be increased.',
      )
    )
      return false;
    unavailable = true;
  }
  return unavailable;
}

// A request of its own, since only a correction needs it and it would make each list longer.
const FAILED = `query($owner:String!,$name:String!,$number:Int!){
  repository(owner:$owner,name:$name){
    nameWithOwner
    pullRequest(number:$number){ statusCheckRollup { commit { oid } contexts(first: 100) { nodes {
      ... on StatusContext { context state description }
      ... on CheckRun {
        name databaseId conclusion title
        checkSuite { app { databaseId slug } commit { oid } }
        steps(first: 50) { nodes { name conclusion startedAt } }
        annotations(first: 10) { nodes { annotationLevel message } }
      }
    } } } }
  }
}`;

const nodesOf = (list: unknown) =>
  isRecord(list) && Array.isArray(list.nodes) ? (list.nodes as unknown[]).filter(isRecord) : [];

/** How a failed check ends. STALE is none: GitHub sets it when nobody reported for 14 days. */
const FAILS = /^(?:FAILURE|ERROR|TIMED_OUT|CANCELLED|ACTION_REQUIRED|STARTUP_FAILURE)$/;

/** The first checks that failed on a commit, each with the job whose log tells more. One with a
 * failed step goes first: GitHub can list the jobs of a matrix that it cancelled before it. */
function failures(row: unknown, head: string) {
  const rollup = isRecord(row) && row.statusCheckRollup;
  if (!isRecord(rollup) || !isRecord(rollup.commit) || rollup.commit.oid !== head) return [];
  return nodesOf(rollup.contexts)
    .filter((check) => FAILS.test(String(check.conclusion ?? check.state)))
    .map((check) => {
      const { databaseId: id } = check;
      const actions = ofActions(check.checkSuite, head);
      const step =
        actions &&
        nodesOf(check.steps).find(
          (s) => s.conclusion === 'FAILURE' || s.conclusion === 'TIMED_OUT',
        );
      // Only GitHub itself says why it did not start a job, or why it ended one.
      const ended =
        actions && nodesOf(check.annotations).find((a) => a.annotationLevel === 'FAILURE');
      const note = step
        ? ''
        : clean(ended ? ended.message : (check.title ?? check.description), 300);
      const failed: FailedCheck = {
        name: clean(check.name ?? check.context, 200),
        ...(step && { step: clean(step.name, 200) }),
        ...(note && { note }),
      };
      // The id of a check run of GitHub Actions is the one of its job.
      return { failed, job: step && count(id) && id, began: step && step.startedAt };
    })
    .sort((a, b) => Number('step' in b.failed) - Number('step' in a.failed))
    .slice(0, 3);
}

/** How the common tools mark a line that names a failure. The last line of every failed step of
 * GitHub Actions names only its exit code. */
const MARK =
  /\bFAIL(?:ED)?\b|^\s*[✗✘✕✖×] |\bnot ok\b|Error(?: \[\w{1,60}\])?:|\berror TS\d|^\s*\d+:\d+\s+error\b|##\[error](?!Process completed)|\bnpm (?:ERR!|error )/;

/** What a failed step printed, as `printed` cuts it. Of a longer text that names failures, the
 * first of them stay too, with the lines around: in a long run of tests a failure is seldom near
 * the beginning or the end. */
function aroundFailures(text: string): string {
  // Secrets go here, before any cut. A part of one has no form by which it is masked.
  const whole = printed(text, Infinity);
  const all = whole.split('\n');
  const marks = all.flatMap((row, i) => (MARK.test(row) ? [i] : []));
  if (whole.length <= PRINTED || !marks.length) return printed(whole, PRINTED);
  // One line alone must not take the room of all the others.
  const rows = all.map((row) => (row.length > 500 ? [...row].slice(0, 499).join('') + '…' : row));
  const kept = new Set<number>();
  const gap = LEFT_OUT.length + 1;
  let room = PRINTED - gap;
  /** Keeps these lines if that leaves at least `rest` letters. */
  const keep = (from: number, to: number, rest: number) => {
    const more: number[] = [];
    for (let i = Math.max(0, from); i < Math.min(to, rows.length); i++)
      if (!kept.has(i)) more.push(i);
    const size = more.reduce((sum, i) => sum + rows[i]!.length + 1, 0);
    if (room - size < rest) return false;
    for (const i of more) kept.add(i);
    room -= size;
    return true;
  };
  // The start says what ran. The failures get half of the room, and the end what is left.
  for (let i = 0; i < rows.length && keep(i, i + 1, (PRINTED * 7) / 8); i++);
  for (const i of marks) {
    const apart = !kept.has(Math.max(0, i - 3));
    if (!keep(i - 2, i + 6, (PRINTED * 3) / 8 + gap)) break;
    if (apart) room -= gap;
  }
  for (let i = rows.length; i > 0 && keep(i - 1, i, 0); i--);
  return rows
    .flatMap((row, i) => (kept.has(i) ? [row] : kept.has(i - 1) ? [LEFT_OUT] : []))
    .join('\n');
}

/** What the failed step of a job printed, out of the log of the job. `began` is when that step
 * began: one before it whose failure the workflow ignored ends in the log in the same way. */
export function failedStep(log: string, began: unknown): string {
  const since = typeof began === 'string' ? began.slice(0, 19) : '';
  const rows = log.split('\n');
  // A log that was cut begins with a part of a line, and a part of a secret has no form.
  let start = 1;
  let end = rows.length;
  let after = true;
  for (const [i, row] of rows.entries()) {
    const [stamp = '', time = ''] = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)\.\d+Z ?/.exec(row) ?? [];
    const text = row.slice(stamp.length);
    rows[i] = text;
    if (text.startsWith('##[group]Run ')) {
      start = i;
      after = time >= since;
    } else if (after && text.startsWith('##[error]Process completed with exit code')) {
      end = i + 1;
      break;
    }
  }
  return aroundFailures(rows.slice(start, end).join('\n'));
}

function status(pr: Record<string, unknown>): PullRequest['merge'] {
  if (pr.mergeable === 'CONFLICTING' || pr.mergeStateStatus === 'DIRTY') return 'conflicts';
  if (pr.mergeStateStatus === 'BEHIND') return 'behind';
  if (pr.mergeable !== 'MERGEABLE' || pr.mergeStateStatus === 'UNKNOWN') return 'unknown';
  return pr.mergeStateStatus === 'CLEAN' ? 'clean' : 'blocked';
}

function parse(row: unknown, repo: Record<string, unknown>): Remote {
  if (!isRecord(row)) throw invalid();
  const {
    number,
    headRefOid: head,
    baseRefOid,
    baseRef,
    headRefName: branch,
    baseRefName: to,
    isCrossRepository: fork,
    isDraft: draft,
    changedFiles: files,
    additions,
    deletions,
    state,
  } = row;
  if (
    !numbered(number) ||
    !oid(head) ||
    !oid(baseRefOid) ||
    typeof fork !== 'boolean' ||
    typeof draft !== 'boolean' ||
    !count(files) ||
    !count(additions) ||
    !count(deletions) ||
    typeof branch !== 'string' ||
    !branch ||
    typeof to !== 'string' ||
    !to ||
    typeof row.title !== 'string' ||
    typeof row.body !== 'string' ||
    (state !== 'OPEN' && state !== 'MERGED' && state !== 'CLOSED')
  )
    throw invalid();
  // The recorded baseRefOid can predate later pushes to the target branch.
  // Only a closed PR may outlive its target and use the historical commit.
  let base = baseRefOid;
  if (state === 'OPEN') {
    if (
      !isRecord(baseRef) ||
      baseRef.name !== to ||
      !isRecord(baseRef.target) ||
      !oid(baseRef.target.oid)
    )
      throw invalid();
    base = baseRef.target.oid;
  }
  const primary = repo.defaultBranchRef;
  const tip = isRecord(row.headRef) && row.headRef.target;
  const direct = clean(branch, 255) === branch &&
    isRecord(tip) &&
    tip.oid === head &&
    isRecord(tip.tree) &&
    oid(tip.tree.oid) &&
    isRecord(tip.parents) &&
    tip.parents.totalCount === 1 &&
    Array.isArray(tip.parents.nodes) &&
    tip.parents.nodes.length === 1 &&
    isRecord(tip.parents.nodes[0]) &&
    oid(tip.parents.nodes[0].oid) &&
    tip.parents.nodes[0].oid !== head && { base: tip.parents.nodes[0].oid, tree: tip.tree.oid };
  const merge = status(row);
  const rollup = row.statusCheckRollup;
  return {
    number,
    ...(direct && (direct.base === base ? { tree: direct.tree } : { earlier: direct })),
    head,
    base,
    branch: clean(branch, 255),
    target: clean(to, 255),
    fork,
    draft,
    files,
    additions,
    deletions,
    state,
    ...(state === 'MERGED' && isDate(row.mergedAt)
      ? { mergedAt: new Date(row.mergedAt).toISOString() }
      : {}),
    ...(state === 'MERGED' && isRecord(row.mergeCommit) && oid(row.mergeCommit.oid)
      ? { mergeCommit: row.mergeCommit.oid }
      : {}),
    main: isRecord(primary) && primary.name === to && clean(to, 255) === to,
    title: clean(row.title, 256),
    body: clean(row.body, 4000),
    author: isRecord(row.author) ? clean(row.author.login, 100) || 'unknown' : 'unknown',
    ci: checks(rollup),
    ...(merge === 'clean' && rollup === null && { ciUnavailable: 'absent' as const }),
    ...(row.mergeable === 'MERGEABLE' &&
      row.mergeStateStatus === 'UNSTABLE' &&
      billingOnly(rollup, head) && { ciUnavailable: 'billing' as const }),
    approval: approval(row),
    merge,
    method:
      repo.mergeCommitAllowed === true
        ? 'merge'
        : repo.squashMergeAllowed === true
          ? 'squash'
          : repo.rebaseMergeAllowed === true
            ? 'rebase'
            : null,
  };
}

export const incompleteDiff =
  'GitHub did not provide a complete text diff. Review this PR on GitHub.';

// Only ignore the manifest name in test data. Keep paths, script contents,
// real manifest edits and writes outside the temporary check callback visible.
function testManifests(patch: string) {
  // Match contiguous added lines before discarding context and hunk boundaries.
  const rows = patch.split('\n');
  const added = rows.map((line) => (line.startsWith('+') ? line.slice(1).trim() : ''));
  for (const [i, line] of added.entries()) {
    if (/^const \w+ = repoOf\(\{/.test(line)) {
      const end = line.endsWith('});') ? i : i + 3;
      if (end !== i && (added[end] !== '});' || !added[i + 1] || !added[i + 2])) continue;
      for (let j = i; j <= end; j++) {
        rows[j] = rows[j]!.replace(
          /(['"])package(?:-lock)?\.json\1(?=: (?:pack\(\{ test\b|lock\b))/g,
          'fixture',
        );
      }
    }
    if (
      /^const \w+ = await check\($/.test(line) &&
      added[i + 1] === 'async (repo) => {' &&
      /^const scripts = \{ test: '[^']+' \};$/.test(added[i + 2] ?? '') &&
      added[i + 3] ===
        "fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ scripts }));" &&
      added[i + 4] === "fs.writeFileSync(path.join(repo, 'package-lock.json'), '{}');"
    ) {
      rows[i + 3] = rows[i + 3]!.replace('package.json', 'fixture');
      rows[i + 4] = rows[i + 4]!.replace('package-lock.json', 'fixture');
    }
  }
  return rows.join('\n');
}

// Reindenting a literal on a reserved example domain does not introduce a
// credential. Mask both copies, and leave any added or altered value for review.
function movedExamples(patch: string) {
  const example = /^[+-][ \t]*(['"])https?:\/\/[a-z]+:[a-z]+@[\w.-]+\.example\/\1,?$/;
  const lines = patch.split('\n');
  const removed = new Map<string, number>();
  for (const [i, line] of lines.entries()) {
    if (!example.test(line)) continue;
    const literal = line.slice(1).trim();
    if (line.startsWith('-')) removed.set(literal, i);
    else {
      const index = removed.get(literal);
      if (index === undefined) continue;
      lines[index] = redact(lines[index]!);
      lines[i] = redact(line);
      removed.delete(literal);
    }
  }
  return lines.join('\n');
}

/** Use immutable commits even if the branch changes between the list and the review.
 * A missing file, a binary, or a patch truncated by GitHub is never a clean review. */
function comparison(
  result: unknown,
  pr: PullRequest,
  pins?: ReadonlyMap<string, string>,
  verified?: ReadonlyMap<string, string>,
  written?: ReadonlyMap<string, string>,
) {
  const partial = () => new Error(incompleteDiff);
  if (
    !isRecord(result) ||
    !isRecord(result.base_commit) ||
    result.base_commit.sha !== pr.base ||
    !Array.isArray(result.files) ||
    !pr.files ||
    pr.files !== result.files.length
  )
    throw partial();
  let plus = 0,
    minus = 0;
  const parts: string[] = [];
  const changes: string[] = [];
  const paths: string[] = [];
  const settings =
    verified &&
    [...verified.keys()].some((path) => path === 'turbo.json' || /^vitest\.config\./.test(path));
  let disabled = false;
  const remaining = new Map(pins);
  const commanded = new Map(written);
  for (const file of result.files as unknown[]) {
    if (
      isRecord(file) &&
      typeof file.filename === 'string' &&
      oid(file.sha) &&
      remaining.get(file.filename) === file.sha &&
      file.status === 'added' &&
      file.additions === 0 &&
      file.deletions === 0 &&
      file.patch === undefined
    ) {
      remaining.delete(file.filename);
      changes.push(file.filename);
      parts.push(JSON.stringify(['added', file.filename, 'Verified binary and license']));
      continue;
    }
    // A command of the site also writes the picture of an earlier page anew.
    if (
      isRecord(file) &&
      typeof file.filename === 'string' &&
      oid(file.sha) &&
      commanded.get(file.filename) === file.sha &&
      (file.status === 'added' || file.status === 'modified') &&
      file.additions === 0 &&
      file.deletions === 0 &&
      file.patch === undefined
    ) {
      commanded.delete(file.filename);
      paths.push(file.filename);
      changes.push(file.filename);
      parts.push(
        JSON.stringify([
          file.status,
          file.filename,
          'Written by a command of the site that GritShip ran',
        ]),
      );
      continue;
    }
    if (
      !isRecord(file) ||
      typeof file.filename !== 'string' ||
      !file.filename ||
      typeof file.patch !== 'string' ||
      !file.patch ||
      !count(file.additions) ||
      !count(file.deletions) ||
      !['added', 'modified', 'removed', 'renamed', 'copied', 'changed'].includes(
        String(file.status),
      ) ||
      (file.status === 'renamed' && typeof file.previous_filename !== 'string') ||
      (file.patch.match(/^\+/gm)?.length ?? 0) !== file.additions ||
      (file.patch.match(/^-/gm)?.length ?? 0) !== file.deletions
    )
      throw partial();
    plus += file.additions;
    minus += file.deletions;
    paths.push(file.filename);
    if (typeof file.previous_filename === 'string') paths.push(file.previous_filename);
    let patch = file.patch;
    if (verified) {
      // Scan paths and changed lines, while still showing the reader the entire diff.
      changes.push(JSON.stringify([file.previous_filename, file.filename]));
      if (!(file.status === 'added' && oid(file.sha) && verified.get(file.filename) === file.sha)) {
        const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file.filename);
        let edits = (testFile ? testManifests(file.patch) : file.patch)
          .split('\n')
          .filter((line) => /^[+-]/.test(line))
          .join('\n');
        if (
          oid(file.sha) &&
          verified.get(file.filename) === file.sha &&
          /^vitest\.config\./.test(file.filename)
        )
          edits = edits.replace(
            /process\.env(?=\.GRITSHIP_ISOLATED_CHECK|\[['"]GRITSHIP_ISOLATED_CHECK['"]\])/g,
            'process',
          );
        if (testFile) {
          patch = movedExamples(patch);
          edits = edits.replace(
            /^([+-][ \t]*const \w+ = path\.dirname\((?:load|require)\.resolve\(['"][\w@.-]+(?:\/[\w.-]+)*\/)package\.json(['"]\)\);)$/gm,
            '$1metadata$2',
          );
          // A platform-specific case can keep its guard. The independent reader
          // must still confirm the behaviour is tested on every supported path.
          const guards = (sign: string, kind: string) =>
            edits.split('\n').filter((line) => line.startsWith(sign) && line.includes('.' + kind))
              .length;
          if (
            (settings && !keepsAssertions(edits)) ||
            ['skipIf', 'runIf'].some((kind) => guards('+', kind) > guards('-', kind)) ||
            /^\+.*\.(?:skipIf|runIf)\s*\(\s*(?:true|false|[01])\s*\)/m.test(edits) ||
            /^\+.*(?:\.(?:skip|only|todo|fails)\b|\b(?:xit|xtest|xdescribe|fit|fdescribe)\s*\(|istanbul ignore|c8 ignore|v8 ignore)/m.test(
              edits,
            )
          )
            disabled = true;
        }
        changes.push(
          edits.replace(
            /^([+-][ \t]*const \w+ = )process\.env(?=(?:\.[A-Z_][A-Z0-9_]*|\[['"][A-Z_][A-Z0-9_]*['"]\])[ \t]*[!=]==)/gm,
            '$1process',
          ),
        );
      }
    }
    parts.push(JSON.stringify([file.status, file.previous_filename, file.filename]) + '\n' + patch);
  }
  if (remaining.size || commanded.size || plus !== pr.additions || minus !== pr.deletions)
    throw partial();
  const patch = parts.join('\n\n');
  if (patch.length > READ)
    throw new Error(
      `This diff exceeds the ${READ.toLocaleString('en-US')} character review limit. Review it on GitHub.`,
    );
  const safe = redact(patch);
  // An ordinary review tests only the paths of the changed files. Words such as
  // token or session stand in unrelated code, and testing the diff held most PRs.
  const sensitive =
    /auth|password|session|sign[-_ ]?(?:up|in)|log[-_ ]?in|oauth|permission|credential|secret|token|api[-_ ]?key|payment|checkout|billing|stripe|refund|paypal|charge|subscription|migrat|schema|database|\.sql\b|prisma|supabase|terraform|infra|docker|\.github|workflow|\.env\b|deploy|vercel\.json|netlify|kubernetes|package(?:-lock)?\.json|\.lock\b|\.ya?ml\b|\.tf\b|\.sh\b/i;
  // An ordinary property read is not a dotenv file. Keep the variable name
  // in the scan, and never exempt filenames, computed keys or assignments.
  const scan = changes
    .join('\n')
    .replace(
      /^([+ -](?:.*(?:[=(,:?]|\breturn\b))?[ \t]*)process\.env(?=(?:\.[A-Z_][A-Z0-9_]*|\[['"][A-Z_][A-Z0-9_]*['"]\])[ \t]*(?:[;),}\]]|(?:\|\||&&|\?\?)(?!=)|$))/gm,
      '$1process',
    );
  const inspect =
    (!verified && !!pins?.size) ||
    disabled ||
    safe !== patch ||
    (verified ? sensitive.test(scan) : paths.some((name) => !prose(name) && sensitive.test(name)));
  return {
    patch: safe,
    owner: result.behind_by !== 0 || inspect,
    ...(count(result.behind_by) && result.behind_by > 0 && { behind: true as const }),
    ...(!inspect &&
      count(result.behind_by) &&
      result.behind_by > 0 && { behindOnly: true as const }),
  };
}

export function github(repo: string, bin = find(), localChecks = false) {
  const to = target(repo);
  if (to.kind !== 'repo') throw invalid();
  const { owner, repo: name } = to;
  async function text(args: string[], last: number, input?: string) {
    if (!bin) throw new Error('Install the GitHub CLI (gh) and sign in to review pull requests.');
    if (halted()) throw new Error('Sentinel was stopped.');
    const did = await exec(bin, args, { ...START, last, input });
    if (did.code !== 0)
      throw new Error(
        did.code === 4
          ? 'Sign in with gh auth login first.'
          : 'GitHub could not confirm the request. Check access, repository rules and network, then refresh.',
      );
    return did.out;
  }
  async function api(args: string[], input?: string) {
    const out = await text(args, LONG, input);
    if (out.length >= LONG) throw invalid();
    return json(out);
  }
  async function query(which: Detail | Detail[] | null, after: string | null = null) {
    if (
      which !== null &&
      !(Array.isArray(which)
        ? which.length && which.every((pr) => numbered(pr.number))
        : numbered(which.number))
    )
      throw invalid();
    const many = which === null;
    const batch = Array.isArray(which);
    const query = `query($owner:String!,$name:String!${many ? ',$after:String' : batch ? '' : ',$number:Int!'}){
      repository(owner:$owner,name:$name){
        nameWithOwner viewerCanAdminister
        defaultBranchRef { name } mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed
        ${
          many
            ? `pullRequests(first:50,after:$after,states:[OPEN],orderBy:{field:CREATED_AT,direction:ASC}){
          pageInfo { hasNextPage endCursor } nodes { ${fields()} }
        }`
            : batch
              ? which
                  .map((pr) => `pr${pr.number}:pullRequest(number:${pr.number}){ ${fields(pr)} }`)
                  .join('\n')
              : `pullRequest(number:$number){ ${fields(which)} }`
        }
      }
    }`;
    const variables = {
      owner,
      name,
      ...(many ? { after } : batch ? {} : { number: which.number }),
    };
    return ask(query, variables);
  }
  async function ask(query: string, variables: object) {
    const result = await api(
      ['api', 'graphql', '--input', '-'],
      JSON.stringify({ query, variables }),
    );
    if (
      !isRecord(result) ||
      result.errors ||
      !isRecord(result.data) ||
      !isRecord(result.data.repository)
    )
      throw invalid();
    const project = result.data.repository;
    const { nameWithOwner: now, viewerCanAdminister: ours } = project;
    if (typeof now !== 'string') throw invalid();
    if (now.toLowerCase() !== `${owner}/${name}`.toLowerCase()) {
      // For an old name GitHub answers with the new one. Any other form is a broken answer.
      const to = 'https://github.com/' + now;
      if (repoAddress(target(to)) !== to || typeof ours !== 'boolean') throw invalid();
      throw new Moved(repo, to, ours);
    }
    return project;
  }
  /** Names in `ran` the scripts with a step that its own file confirms at the head and the base.
   * With failed checks it names them in `runs`. */
  async function confirm(rows: Remote[], steps: Map<number, Step[]>): Promise<Remote[]> {
    const named = rows.filter((pr) => steps.get(pr.number)?.length);
    const commits = [...new Set(named.flatMap((pr) => [pr.head, pr.base]))];
    const plain = new Map<string, Map<string, Set<string>>>();
    try {
      // In small groups, since the files of many commits would be too long an answer.
      while (commits.length) {
        const some = commits.splice(0, 10);
        const folders = some.map(
          (commit) => `c${commit}:object(expression:"${commit}:.github/workflows"){
          ... on Tree { entries { name object { ... on Blob { isTruncated isBinary text } } } }
        }`,
        );
        const query = `query($owner:String!,$name:String!){
      repository(owner:$owner,name:$name){
        nameWithOwner
        ${folders.join('\n')}
      }
    }`;
        const project = await ask(query, { owner, name });
        for (const commit of some) plain.set(commit, plainFiles(project['c' + commit]));
      }
    } catch (error) {
      // The pull requests are known without the files. Only a stop has to end the work.
      if (halted()) throw error;
    }
    return rows.map((pr) => {
      const sure = steps
        .get(pr.number)
        ?.filter(({ file, command }) =>
          [pr.head, pr.base].every((commit) => plain.get(commit)?.get(file)?.has(command)),
        );
      const ran = KNOWN.filter((script) => sure?.some((step) => step.script === script));
      return { ...pr, ...(ran.length && (pr.ci === 'passed' ? { ran } : { runs: ran })) };
    });
  }
  return {
    /** Says which scripts GitHub ran only for the wanted numbers, since each costs a longer answer. */
    async list(wanted?: ReadonlySet<number>): Promise<Remote[]> {
      const rows = new Map<number, Remote>();
      const found = new Map<number, Step[]>();
      const seen = new Set<string>();
      let cursor: string | null = null;
      for (;;) {
        const project = await query(null, cursor);
        const page = project.pullRequests;
        if (!isRecord(page) || !Array.isArray(page.nodes) || !isRecord(page.pageInfo))
          throw invalid();
        const candidates: Detail[] = [];
        for (const node of page.nodes as unknown[]) {
          const pr = parse(node, project);
          if (pr.state !== 'OPEN') throw invalid();
          rows.set(pr.number, pr);
          const billing =
            localChecks &&
            pr.ci === 'failed' &&
            pr.main &&
            !pr.fork &&
            !pr.draft &&
            isRecord(node) &&
            node.mergeable === 'MERGEABLE' &&
            node.mergeStateStatus === 'UNSTABLE';
          const steps = !!wanted?.has(pr.number);
          if (billing || steps) candidates.push({ number: pr.number, billing, steps });
        }
        // isRequired needs the individual PR number, and the steps of a full page would be
        // too long an answer. Fetch only the candidates in small groups, then read all of
        // the evidence again before merging.
        while (candidates.length) {
          const batch = candidates.splice(0, 10);
          const details = await query(batch);
          for (const { number: n } of batch) {
            const pr = parse(details['pr' + n], details);
            if (pr.number !== n || pr.state !== 'OPEN') throw invalid();
            rows.set(n, pr);
            found.set(n, stepsRun(details['pr' + n], pr));
          }
        }
        const { hasNextPage, endCursor } = page.pageInfo;
        if (hasNextPage === false) return confirm([...rows.values()], found);
        if (
          hasNextPage !== true ||
          typeof endCursor !== 'string' ||
          !endCursor ||
          seen.has(endCursor)
        )
          throw invalid();
        cursor = endCursor;
        seen.add(cursor);
      }
    },
    async view(number: number) {
      const project = await query({ number, billing: localChecks, steps: true });
      const pr = parse(project.pullRequest, project);
      if (pr.number !== number) throw invalid();
      const steps = stepsRun(project.pullRequest, pr);
      return (await confirm([pr], new Map([[number, steps]])))[0]!;
    },
    async diff(
      pr: PullRequest,
      pins?: ReadonlyMap<string, string>,
      verified?: ReadonlyMap<string, string>,
      written?: ReadonlyMap<string, string>,
    ) {
      if (!oid(pr.head) || !oid(pr.base)) throw invalid();
      const result = await api([
        'api',
        '--method',
        'GET',
        `repos/${owner}/${name}/compare/${pr.base}...${pr.head}?per_page=1`,
      ]);
      return comparison(result, pr, pins, verified, written);
    },
    /** The checks that failed on the head of a pull request, for the worker that corrects it: it has
     * no way to ask GitHub. Without an answer there is none, and the worker goes on without it. */
    async failed({ number, head }: Revision): Promise<FailedCheck[]> {
      const unlessHalted = (error: unknown) => {
        if (halted()) throw error;
      };
      const found: FailedCheck[] = [];
      try {
        const project = await ask(FAILED, { owner, name, number });
        let logs = 0;
        for (const { failed, job, began } of failures(project.pullRequest, head)) {
          const path = job && logs++ < 2 && `repos/${owner}/${name}/actions/jobs/${job}/logs`;
          const log =
            path && (await text(['api', '--method', 'GET', path], LOG).catch(unlessHalted));
          const out = log && failedStep(log, began);
          found.push({ ...failed, ...(out && { out }) });
        }
      } catch (error) {
        unlessHalted(error);
      }
      return found;
    },
    async merge(pr: Revision, method: PullRequest['method']) {
      if (
        !numbered(pr.number) ||
        !oid(pr.head) ||
        (method !== 'merge' && method !== 'squash' && method !== 'rebase')
      )
        throw invalid();
      // No queue, auto-merge or admin override. GitHub rejects a different head at write time.
      const result = await api([
        'api',
        '--method',
        'PUT',
        `repos/${owner}/${name}/pulls/${pr.number}/merge`,
        '-f',
        `sha=${pr.head}`,
        '-f',
        `merge_method=${method}`,
      ]);
      if (!isRecord(result) || result.merged !== true || !oid(result.sha))
        throw new Error('Merge unconfirmed. Check GitHub before trying again.');
      return result.sha;
    },
    async comment(pr: Revision, body: string) {
      if (!numbered(pr.number)) throw invalid();
      const result = await api(
        [
          'api',
          '--method',
          'POST',
          `repos/${owner}/${name}/issues/${pr.number}/comments`,
          '--input',
          '-',
        ],
        JSON.stringify({ body }),
      );
      if (!isRecord(result) || !count(result.id))
        throw new Error('Comment unconfirmed. Check GitHub before trying again.');
    },
    /** The branch stays on GitHub, so somebody can open the PR again. */
    async close(pr: Revision) {
      if (!numbered(pr.number)) throw invalid();
      const result = await api([
        'api',
        '--method',
        'PATCH',
        `repos/${owner}/${name}/pulls/${pr.number}`,
        '-f',
        'state=closed',
      ]);
      if (!isRecord(result) || result.state !== 'closed')
        throw new Error('Close unconfirmed. Check GitHub before trying again.');
    },
  };
}
