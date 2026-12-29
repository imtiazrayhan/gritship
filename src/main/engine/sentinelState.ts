import fs from 'node:fs';
import path from 'node:path';
import type { Decision, PullRequest, Revision, Verdict } from '../../shared/sentinel';
import { isEngine, isRecord } from './ask';
import { write } from './atomic';
import { isDate } from './board';
import { savedCriteria } from './criteria';
import { line } from './profile';
import { redact } from './redact';
import { numbered, oid } from './sentinelGit';

export interface RecordOfPull {
  pr: PullRequest;
  context: string;
  held: boolean;
  attempts: number;
  retried?: string;
  retryAfter?: string;
  baseChanged?: true;
  /** The base moved and neither the diff checks nor the reader found any other reason to stop. */
  behindOnly?: true;
  sensitive?: true;
  reviewedChecks?: string;
  focused?: 'attempted' | 'passed' | 'reviewed';
  review?: Verdict;
  problem?: string;
}

export interface Snapshot {
  repo: string;
  at: string | null;
  error: string | null;
  pulls: RecordOfPull[];
  // Retain holds and the correction count when a PR temporarily leaves the open list.
  absent?: { number: number; held: boolean; attempts: number; closed?: true }[];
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
  if (
    !isRecord(v) ||
    typeof v.context !== 'string' ||
    !/^[a-f0-9]{64}$/.test(v.context) ||
    typeof v.held !== 'boolean' ||
    typeof v.attempts !== 'number' ||
    !Number.isSafeInteger(v.attempts) ||
    v.attempts < 0 ||
    (v.retryAfter !== undefined && !isDate(v.retryAfter)) ||
    (v.retried !== undefined && !isDate(v.retried)) ||
    (v.baseChanged !== undefined && v.baseChanged !== true) ||
    (v.behindOnly !== undefined && (v.behindOnly !== true || !verdict(v.review))) ||
    (v.sensitive !== undefined && v.sensitive !== true) ||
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
      state.repo === repo &&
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
              typeof item.attempts === 'number' &&
              Number.isSafeInteger(item.attempts) &&
              item.attempts >= 0 &&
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
