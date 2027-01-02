import type { EngineName } from './ai';
import type { CriterionReview, Task, Worker } from './board';
import { affectedByCheck, apart, publication, repairCauses } from './repairs';
import { foreign } from './strangers';

export type Mode = 'off' | 'review' | 'assisted' | 'autonomous';

export interface ScheduledPull {
  id: number;
  added: string;
  at: string;
  number: number;
  head: string;
  action: 'review' | 'fix' | 'update' | 'recheck' | 'merge' | 'close' | 'shared' | 'retry';
  /** Checks that failed on the proposed merge and on the default branch. */
  checks?: string[];
}

/** The board and Helm arrive separately. Never hide a later revision under an old plan. */
function scheduled(task: Task, work?: readonly ScheduledPull[]) {
  if (!work?.length || !task.auto || foreign(task) || task.approval || task.closed) return;
  const change = publication(task);
  if (!change?.pushed?.ok || !change.opened?.ok || change.opened.end || change.released) return;
  const { number } = change.opened;
  const { commit } = change.pushed;
  return work.find(
    (p) =>
      p.id === task.id &&
      p.added === task.added &&
      p.at === task.forged?.at &&
      p.number === number &&
      p.head === commit,
  );
}

export function scheduledPull(task: Task, work?: readonly ScheduledPull[]) {
  return scheduled(task, work)?.action;
}

export function repairDependencies(tasks: readonly Task[], work?: readonly ScheduledPull[]) {
  const shared = new Map<number, string[]>();
  for (const task of tasks) {
    const plan = scheduled(task, work);
    if (plan?.action === 'shared') shared.set(task.id, plan.checks ?? []);
  }
  return { shared, affected: affectedByCheck(tasks, shared), causes: repairCauses(tasks) };
}

/** Summaries may group a dependent only while a repair is itself visible.
 * The board and PR list still show each change and every individual hold. */
export function repairGroups(
  tasks: Task[],
  waiting: Task[],
  sentinel?: { work?: ScheduledPull[] },
) {
  const { shared, affected, causes } = repairDependencies(tasks, sentinel?.work);
  const repairs = new Map<number, number>(),
    folded = new Set<number>();
  for (const task of waiting) {
    if (
      !task.repairs ||
      task.repairs.replacedBy ||
      task.repairs.base?.passed ||
      causes.has(task.repairs.script)
    )
      continue;
    const group = affected.get(task.repairs.script);
    if (!group || group.length < 2) continue;
    repairs.set(task.id, group.length);
    for (const other of group) {
      const made = other.forged;
      if (
        other.repairs ||
        other.approval ||
        foreign(other) ||
        !made?.ok ||
        !made.opened?.ok ||
        !made.checks?.ran ||
        other.notes?.findLast((n) => n.by !== 'forge' && n.by !== 'beacon')?.asks
      )
        continue;
      if (sentinel) {
        if (shared.has(other.id)) folded.add(other.id);
        continue;
      }
      const failures = made.checks.steps.filter((s) => !s.ok);
      if (failures.length !== 1 || failures[0]?.name !== task.repairs.script) continue;
      const hold = apart(failures);
      if (!made.held?.some((h) => h.stops !== 'release' || h.said !== hold)) folded.add(other.id);
    }
  }
  return { repairs, folded };
}

export interface Policy {
  mode: Mode;
  requirePull: boolean;
  /** Permission to repair an agent branch that needs review. */
  repairForReview?: boolean;
  /** Separate grant for small verified repairs, only with PR routing. */
  finishRepairs?: boolean;
  /** Also finish larger and separately opened repairs after fresh verification. */
  finishVerified?: boolean;
  /** Allow fresh local verification when optional CI could not start. */
  localChecks?: boolean;
}

export interface Revision {
  number: number;
  head: string;
  base: string;
  target: string;
}

export interface PullRequest extends Revision {
  title: string;
  author: string;
  branch: string;
  fork: boolean;
  draft: boolean;
  main: boolean;
  files: number;
  additions: number;
  deletions: number;
  ci: 'passed' | 'failed' | 'pending' | 'missing';
  /** GitHub reported no checks or confirmed an optional job never started. */
  ciUnavailable?: 'absent' | 'billing';
  /** The checks of the project that GitHub Actions ran to a good end on this exact head.
   * Absent when none is known, also because nobody asked GitHub. */
  ran?: string[];
  /** The checks of the project that GitHub Actions judges on this exact head, whose checks failed
   * there. Each ran to an end or was left out after a failed step, so this is no word of a pass
   * and never a reason to merge. Absent when none is known, as with `ran`. */
  runs?: string[];
  approval: 'approved' | 'required' | 'changes' | 'none' | 'unknown';
  merge: 'clean' | 'conflicts' | 'behind' | 'blocked' | 'unknown';
  method: 'merge' | 'squash' | 'rebase' | null;
}

export interface Verdict {
  at: string;
  by: EngineName;
  summary: string;
  findings: string[];
  owner: boolean;
  /** A product choice or permission is needed before work can continue. */
  decision?: true;
  /** The reviewer knew that nobody reads this PR before it merges. */
  unattended?: true;
  /** A test setup change needs explicit evidence that the original cases still run. */
  coveragePreserved?: boolean;
  criteria?: CriterionReview[];
}

/** A check that failed on GitHub for the head of a pull request, as the worker that corrects it is
 * told. All of it is text from outside. */
export interface FailedCheck {
  name: string;
  /** The step of a job of GitHub Actions that failed. */
  step?: string;
  /** What GitHub says where no step tells it, such as why a job never started. */
  note?: string;
  /** What the step printed: all of it, or the beginning and the end. */
  out?: string;
}

export interface Entry extends PullRequest {
  /** Next step for an enabled scheduler, before worker and project pauses. */
  next?:
    | 'review'
    | 'prepare'
    | 'publish'
    | 'verify'
    | 'fix'
    | 'update'
    | 'merge'
    | 'close'
    | 'recheck'
    | 'owner'
    | 'wait';
  proposal?: { tree: string; file: string; manual?: 'review' | 'attempted' };
  review?: Verdict;
  problem?: string;
  held: boolean;
  task?: { id: number; worker: Worker };
  blockers: string[];
  manual: string[];
  canFix: boolean;
  canRecheck?: true;
  canUpdate?: true;
  /** Present on affected PRs, true once local checks pass on the current head and base. */
  rechecked?: boolean;
  /** The worker's own PR. Existing PRs require fresh evidence before an automatic merge. */
  managed?: 'routed' | 'existing';
  recovered?: true;
  automaticFix?: boolean;
  /** Failed CI on GitHub is the only reason for a correction. */
  ciOnly?: true;
  resuming?: true;
  shared?: true;
  retrying?: true;
  needsChecks?: boolean;
  focused?: 'ready' | 'passed' | 'failed';
}

export interface Decision extends Revision {
  at: string;
  what: string;
  review?: Verdict;
  commit?: string;
  confirmed?: true;
}

export interface Sentinel extends Policy {
  github: boolean;
  busy: string | null;
  at: string | null;
  error: string | null;
  pulls: Entry[];
  history: Decision[];
  /** Only returned to the owner who requested an exact patch. */
  previewFix?: { number: number; tree: string; patch: string };
}

export type Request = Revision & {
  action:
    | 'merge'
    | 'review'
    | 'fix'
    | 'hold'
    | 'resume'
    | 'recheck'
    | 'update'
    | 'inspectFix'
    | 'publishFix';
  tree?: string;
};
