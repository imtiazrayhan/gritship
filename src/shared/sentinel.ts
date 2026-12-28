import type { EngineName } from './ai';
import type { CriterionReview, Worker } from './board';

export type Mode = 'off' | 'review' | 'assisted' | 'autonomous';

export interface Policy {
  mode: Mode;
  requirePull: boolean;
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
  criteria?: CriterionReview[];
}

export interface Entry extends PullRequest {
  /** Next step for an enabled scheduler, before worker and project pauses. */
  next?: 'review' | 'fix' | 'update' | 'merge' | 'recheck' | 'owner' | 'wait';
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
  automaticFix?: boolean;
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
}

export type Request = Revision & {
  action: 'merge' | 'review' | 'fix' | 'hold' | 'resume' | 'recheck' | 'update';
};
