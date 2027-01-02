import fs from 'node:fs';
import path from 'node:path';
import type { Decision, PullRequest, Revision, Verdict } from '../../shared/sentinel';
import { isEngine, isRecord } from './ask';
import { write } from './atomic';
import { isDate } from './board';
import { checkNames, KNOWN } from './check';
import { savedCriteria } from './criteria';
import { line } from './profile';
import { redact } from './redact';
import { numbered, oid } from './sentinelGit';

export const confirmedCorrection = 'Confirmed the corrected branch on GitHub.';
export const publishedTest = ' published the tested fix. Checking the new revision.';

export interface RecordOfPull {
  pr: PullRequest;
  context: string;
  held: boolean;
  attempts: number;
  /** One retry after the cause of a stalled correction has been repaired. */
  resumedBase?: string;
  /** A local stop yields the next turn to another eligible PR. */
  stopped?: string;
  /** Still needs owner approval unless a separately permitted repair verifies. */
  ownerMerge?: true;
  unverifiedRepair?: true;
  /** Avoid repeating a declined verification when upgrading older saved holds. */
  revalidated?: true | 'regression';
  /** Valid only for this exact PR and the original reviewed publication. */
  recovered?: { id: number; added: string; at: string; tree: string };
  /** Original base of a verified legacy correction, even after history rotates. */
  confirmedBase?: string;
  verifiedRepair?: number;
  /** A possible tree match only. Always repeat the full proof before a merge. */
  matchingTree?: number;
  /** Reverify the assets after our test commit. This never grants write access. */
  publishedFix?: { parent: string; base: string };
  proposal?: { tree: string; file: string; manual?: 'review' | 'attempted' };
  /** A failed merge check compared with the same script on this exact base. */
  failure?: { script: string; shared: boolean };
  /** A new base invalidates the diagnosis, but the same PR head still owes these checks. */
  pendingChecks?: string[];
  retried?: string;
  retryAfter?: string;
  /** Transient failures of a read or preview never spend a correction. */
  interruptions?: number;
  baseChanged?: true;
  /** The base moved and neither the diff checks nor the reader found any other reason to stop. */
  behindOnly?: true;
  /** The branch does not have the whole default branch, whatever else the review says. */
  behind?: true;
  /** The head with failed CI for which the worker found nothing to correct. */
  nothingToFix?: string;
  sensitive?: true;
  /** The PR has the comment that says why Sentinel closes it. A later try does not repeat it. */
  told?: true;
  reviewedChecks?: string;
  focused?: 'attempted' | 'passed' | 'reviewed';
  review?: Verdict;
  problem?: string;
}

export interface Snapshot {
  repo: string;
  /** The address before the repository moved. project.json has it until the move is complete. */
  was?: string;
  at: string | null;
  error: string | null;
  pulls: RecordOfPull[];
  // Retain holds and the correction count when a PR temporarily leaves the open list.
  absent?: {
    number: number;
    held: boolean;
    attempts: number;
    ownerMerge?: true;
    resumedBase?: string;
    told?: true;
    closed?: true;
  }[];
  history: Decision[];
}

export function revision({ number, head, base, target }: Revision): Revision {
  return { number, head, base, target };
}

export function matches(a: Revision, b: Revision) {
  return a.number === b.number && a.head === b.head && a.base === b.base && a.target === b.target;
}

export function valid(value: unknown): value is Revision {
  return (
    isRecord(value) &&
    numbered(value.number) &&
    oid(value.head) &&
    oid(value.base) &&
    typeof value.target === 'string' &&
    !!value.target
  );
}

function verdict(v: unknown) {
  if (!isRecord(v) || !Array.isArray(v.findings)) return false;
  if (v.decision !== undefined && (v.decision !== true || v.owner !== true)) return false;
  if (v.unattended !== undefined && v.unattended !== true) return false;
  if (v.coveragePreserved !== undefined && typeof v.coveragePreserved !== 'boolean') return false;
  if (v.criteria !== undefined) {
    const rows = savedCriteria(v.criteria);
    if (
      !rows ||
      (!v.owner && rows.some((row) => row.status === 'uncertain')) ||
      (!v.findings.length && rows.some((row) => row.status === 'failed'))
    )
      return false;
    v.criteria = rows;
  }
  return (
    isDate(v.at) &&
    isEngine(v.by) &&
    typeof v.summary === 'string' &&
    !!v.summary.trim() &&
    typeof v.owner === 'boolean' &&
    v.findings.length <= 8 &&
    v.findings.every((item: unknown) => typeof item === 'string' && !!item.trim())
  );
}

function record(v: unknown) {
  if (!isRecord(v)) return false;
  const { failure } = v;
  if (
    typeof v.context !== 'string' ||
    !/^[a-f0-9]{64}$/.test(v.context) ||
    typeof v.held !== 'boolean' ||
    typeof v.attempts !== 'number' ||
    !Number.isSafeInteger(v.attempts) ||
    v.attempts < 0 ||
    (v.resumedBase !== undefined && !oid(v.resumedBase)) ||
    (v.stopped !== undefined && !isDate(v.stopped)) ||
    (v.ownerMerge !== undefined && v.ownerMerge !== true) ||
    (v.confirmedBase !== undefined && (v.ownerMerge !== true || !oid(v.confirmedBase))) ||
    (v.unverifiedRepair !== undefined && (v.unverifiedRepair !== true || v.ownerMerge !== true)) ||
    (v.revalidated !== undefined &&
      ((v.revalidated !== true && v.revalidated !== 'regression') || !v.unverifiedRepair)) ||
    (v.recovered !== undefined &&
      (v.ownerMerge !== true ||
        !isRecord(v.recovered) ||
        !numbered(v.recovered.id) ||
        !isDate(v.recovered.added) ||
        !isDate(v.recovered.at) ||
        !oid(v.recovered.tree))) ||
    (v.verifiedRepair !== undefined && !numbered(v.verifiedRepair)) ||
    (v.matchingTree !== undefined && !numbered(v.matchingTree)) ||
    (v.publishedFix !== undefined &&
      (v.ownerMerge !== true ||
        !isRecord(v.publishedFix) ||
        !oid(v.publishedFix.parent) ||
        !oid(v.publishedFix.base))) ||
    (v.proposal !== undefined &&
      (!numbered(v.verifiedRepair) ||
        v.ownerMerge !== true ||
        !isRecord(v.proposal) ||
        (v.proposal.manual !== undefined &&
          v.proposal.manual !== 'review' &&
          v.proposal.manual !== 'attempted') ||
        !oid(v.proposal.tree) ||
        typeof v.proposal.file !== 'string' ||
        !v.proposal.file ||
        v.proposal.file.length > 1024)) ||
    (failure !== undefined &&
      (!isRecord(failure) ||
        typeof failure.shared !== 'boolean' ||
        !KNOWN.some((name) => name === failure.script))) ||
    (v.pendingChecks !== undefined &&
      (!Array.isArray(v.pendingChecks) ||
        !v.pendingChecks.length ||
        v.pendingChecks.length > KNOWN.length ||
        !v.pendingChecks.every((s: unknown) => KNOWN.some((name) => name === s)))) ||
    (v.retryAfter !== undefined && !isDate(v.retryAfter)) ||
    (v.interruptions !== undefined && (!numbered(v.interruptions) || !isDate(v.retryAfter))) ||
    (v.retried !== undefined && !isDate(v.retried)) ||
    (v.baseChanged !== undefined && v.baseChanged !== true) ||
    (v.behindOnly !== undefined && (v.behindOnly !== true || !verdict(v.review))) ||
    (v.behind !== undefined && v.behind !== true) ||
    (v.nothingToFix !== undefined && !oid(v.nothingToFix)) ||
    (v.sensitive !== undefined && v.sensitive !== true) ||
    (v.told !== undefined && v.told !== true) ||
    (v.reviewedChecks !== undefined && !isDate(v.reviewedChecks)) ||
    (v.focused !== undefined &&
      !['attempted', 'passed', 'reviewed'].some((s) => v.focused === s)) ||
    (v.problem !== undefined && typeof v.problem !== 'string') ||
    (v.review !== undefined && !verdict(v.review))
  )
    return false;
  const p = v.pr;
  return (
    isRecord(p) &&
    valid(p) &&
    typeof p.title === 'string' &&
    typeof p.author === 'string' &&
    typeof p.branch === 'string' &&
    [p.fork, p.draft, p.main].every((x) => typeof x === 'boolean') &&
    [p.files, p.additions, p.deletions].every(
      (x) => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0,
    ) &&
    ['passed', 'pending', 'failed', 'missing'].some((x) => x === p.ci) &&
    (p.ciUnavailable === undefined ||
      (p.ciUnavailable === 'billing' && p.ci === 'failed' && p.merge === 'blocked') ||
      (p.ciUnavailable === 'absent' && p.ci === 'missing' && p.merge === 'clean')) &&
    (p.ran === undefined || (p.ci === 'passed' && checkNames(p.ran))) &&
    (p.runs === undefined || (p.ci === 'failed' && checkNames(p.runs))) &&
    ['approved', 'required', 'changes', 'none', 'unknown'].some((x) => x === p.approval) &&
    ['clean', 'conflicts', 'behind', 'blocked', 'unknown'].some((x) => x === p.merge) &&
    ['merge', 'squash', 'rebase', null].some((x) => x === p.method)
  );
}

const file = (folder: string) => path.join(folder, 'sentinel.json');

export function load(folder: string, repo: string): Snapshot {
  try {
    const state: unknown = JSON.parse(fs.readFileSync(file(folder), 'utf8'));
    if (
      isRecord(state) &&
      (state.repo === repo || state.was === repo) &&
      (state.at === null || isDate(state.at)) &&
      (state.error === null || typeof state.error === 'string') &&
      Array.isArray(state.pulls) &&
      state.pulls.every(record) &&
      (state.absent === undefined ||
        (Array.isArray(state.absent) &&
          state.absent.every(
            (item: unknown) =>
              isRecord(item) &&
              numbered(item.number) &&
              typeof item.held === 'boolean' &&
              (item.ownerMerge === undefined || item.ownerMerge === true) &&
              (item.resumedBase === undefined || oid(item.resumedBase)) &&
              typeof item.attempts === 'number' &&
              Number.isSafeInteger(item.attempts) &&
              item.attempts >= 0 &&
              (item.told === undefined || item.told === true) &&
              (item.closed === undefined || item.closed === true),
          ))) &&
      Array.isArray(state.history) &&
      state.history.every(
        (d: unknown) =>
          isRecord(d) &&
          valid(d) &&
          isDate(d.at) &&
          typeof d.what === 'string' &&
          (d.review === undefined || verdict(d.review)) &&
          (d.commit === undefined || oid(d.commit)) &&
          (d.confirmed === undefined || d.confirmed === true),
      )
    )
      return state as unknown as Snapshot;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return { repo, at: null, error: null, pulls: [], history: [] };
  }
  // Never erase a hold or retry an interrupted write because a file is unreadable.
  throw new Error(
    'Cannot read sentinel.json. Restore the project’s Sentinel history before continuing.',
  );
}

/** Overview and Activity need only the short decision, never the diff or reviewer notes. */
export function decisions(folder: string, repo: string | null, limit: number) {
  if (!repo) return [];
  try {
    return load(folder, repo)
      .history.slice(0, limit)
      .map(({ number, at, what }) => ({
        number,
        at,
        what: line(redact(what), 180),
      }));
  } catch {
    // Pull requests reports unreadable history. Keep the other agents visible.
    return [];
  }
}

export function save(folder: string, state: Snapshot) {
  write(file(folder), state);
}

export function log(
  state: Snapshot,
  pr: Revision,
  what: string,
  commit?: string,
  review?: Verdict,
) {
  state.history.unshift({
    ...revision(pr),
    at: new Date().toISOString(),
    what,
    ...(review ? { review } : {}),
    ...(commit ? { commit } : {}),
  });
  state.history.length = Math.min(state.history.length, 100);
}
