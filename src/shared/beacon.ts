// What the app's main process and its page tell each other about Beacon, the agent that helps
// the product to be found through search engines. The tasks that it files are on the board, in
// src/shared/board.ts. Types only: the page gets no code from here.
import type { Ran } from './board';

/** What is known of Beacon for one project. */
export interface Beacon {
  /**
   * How its last run ended, or why it did not start. Null when Beacon never ran. A run of
   * Beacon ends in the ways that a run of Radar ends, and for the same reasons.
   */
  last: Ran | null;
  /** True while Beacon runs. */
  running: boolean;
}
