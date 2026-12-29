// What the app's main process and its page tell each other about what the agents did in a project.
// Types only: the page gets no code from here.
import type { Author, Ran, Worker } from './board';
import type { End } from './helm';
import type { Decision } from './sentinel';
import type { Sought } from './signal';

/** An agent that did something: one of GritShip's five, or one of the owner's own with the name that it had then. */
export type Doer = 'helm' | 'radar' | 'forge' | 'beacon' | 'signal' | Author;

/** The agents whose runs file tasks. */
export type Finder = 'radar' | 'beacon' | Author;

/**
 * A run of an agent that files tasks. Its tasks are the ones on the board with the mark of this
 * agent and `added` equal to `at`, so they are not named here. A run that never began, because the
 * board was full for example, is not kept.
 */
export interface Ranged {
  did: 'ran';
  who: Finder;
  /** When the run ended, as an ISO date. The same moment as `ran.at`. */
  at: string;
  ran: Ran;
}

/** A run of Signal. Its drafts are the ones with `added` equal to `at`. */
export interface Searched {
  did: 'sought';
  who: 'signal';
  /** When the run ended, as an ISO date. The same moment as `ran.at`. */
  at: string;
  ran: Sought;
}

/** Forge or Beacon began to change files for a task. Without an `Ended` after it, the app was closed meanwhile. */
export interface Began {
  did: 'began';
  who: Worker;
  at: string;
  task: number;
}

/**
 * How the work of Forge or Beacon on a task ended. The task holds the whole of it, but only of the
 * newest work: the next one replaces it there, and the owner can discard it. So what one line needs
 * is kept here as it was then.
 */
export interface Ended {
  did: 'ended';
  who: Worker;
  at: string;
  task: number;
  end: End;
  /** The name of the check that failed last, when one did. Such a change waits for the owner. */
  failed: string | null;
  /** The number of the pull request that was opened, when one was. */
  pull: number | null;
}

/** Helm answered the owner under a task. */
export interface Answered {
  did: 'answered';
  who: 'helm';
  at: string;
  task: number;
  /** True when the answer is a question that the task waits on. */
  asks: boolean;
  /** Whether Helm also changed the task, or split it. Null when the log has no line for the answer. */
  changed: boolean | null;
}

/** Helm gave Forge a code task or Beacon a content task by itself. */
export interface Gave {
  did: 'gave';
  who: 'helm';
  /** Which agent received the task. Omitted when Forge did. */
  to?: Worker;
  at: string;
  task: number;
  /** Which one of its day this was, counted from 1. */
  nth: number;
}

/** What activity.json holds. */
export type Logged = Ranged | Searched | Began | Ended | Answered;

/** One observation shared during ordinary work. Delivery updates the same Activity row. */
export interface AgentNote {
  did: 'note';
  id: string;
  who: Doer;
  to: Doer;
  at: string;
  text: string;
  status: 'pending' | 'delivered' | 'used' | 'skipped' | 'expired';
}

/** Sentinel keeps the review and revision details in Pull requests. */
export interface PullDecision extends Pick<Decision, 'number' | 'at' | 'what'> {
  did: 'decided';
  who: 'sentinel';
}

/** One thing that an agent did. `did` says which. */
export type Entry = Logged | Gave | AgentNote | PullDecision;
