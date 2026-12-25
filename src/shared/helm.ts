// What the app's main process and its page tell each other about Helm, the agent that leads
// the others. Types only: the page gets no code from here.
import type { Ran } from './board';

/** Why Helm could not deal with what the owner wrote. */
export type Unheard =
  /** No model did the job now. `detail` holds what the tools said. */
  | 'later'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

/** What Helm did in one round with the tasks that waited for it. */
export type Heard =
  | {
      ok: true;
      /** The tool that did the job. */
      by: 'agy' | 'claude';
      /** The tasks that Helm answered under. */
      settled: number;
      /** The tasks that it added by splitting one. */
      added: number;
    }
  | { ok: false; why: Unheard; detail: string | null };

/** One round of Helm in which it did something. */
export interface Round {
  /** When the round ended, as an ISO date. */
  at: string;
  /** Null when no task waited for Helm. */
  heard: Heard | null;
  /** How the run of Radar ended that Helm started. Null when it started none. */
  radar: Ran | null;
}

/** The numbers that Helm works by, so that the screen can say them. */
export interface Pace {
  /** Minutes between two looks at the boards. */
  every: number;
  /** Radar runs when its last run is this many hours old. */
  stale: number;
  /** Radar also runs when its last run is this many hours old and fewer than `few` tasks are open. */
  quiet: number;
  few: number;
  /** Minutes that Helm waits after a job that failed, before it asks an AI again by itself. */
  retry: number;
  /** The tasks that Helm deals with in one round. The others wait for the next. */
  once: number;
}

/** What is known of Helm for one project. */
export interface Helm {
  /** True when Helm works by itself, a round every few minutes while the app is open. */
  on: boolean;
  /** True while a round goes on. */
  busy: boolean;
  /** The numbers of the tasks that wait for Helm now: the owner wrote under them, or added them. */
  waits: number[];
  /** The last rounds in which Helm did something, the newest first. */
  rounds: Round[];
  pace: Pace;
}
