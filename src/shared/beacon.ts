// What the app's main process and its page tell each other about Beacon, the agent that helps
// the product to be found through search engines and creates content for it. A scan run of Beacon
// has two parts: it checks the pages that the product has, and then it looks for pages that the
// product lacks. Beacon also writes and edits content for content tasks on its own, without
// waiting on Forge. The tasks that it files and works on are on the board, in src/shared/board.ts.
// Types only: the page gets no code from here.
import type { Ran } from './board';
import type { Forge } from './forge';
import type { PageChange } from './pulse';

export interface Article {
  file: string;
  route: string;
  title: string;
  date?: string;
  incoming: string[];
  outgoing: string[];
  ambiguous?: true;
}

export interface EditorialSearch {
  changes: PageChange[];
  results: (PageChange & { task: number; event: string })[];
}
export interface Editorial extends EditorialSearch {
  pages: Article[];
  partial: boolean;
  weeks: { start: string; title: string; why: string; file?: string; task?: number }[];
}

/** What is known of Beacon for one project. */
export interface Beacon {
  /**
   * How the check of the pages last ended, or why it did not start. Null when Beacon never ran.
   * It ends in the ways that a run of Radar ends, and for the same reasons.
   */
  last: Ran | null;
  /**
   * How the look for new pages last ended, or why it did not start. Null when it never began.
   * It follows a check of the pages that went well. Its record of `phrases` says what the
   * autocomplete of a search engine gave for it.
   */
  topics: Ran | null;
  /** True while Beacon runs its SEO scan or look for new pages. */
  running: boolean;
  /** When that began, as an ISO date. Not there while neither goes on. */
  since?: string;
  /** The content task that Beacon works on now, if any, and what goes on for it. Not there when at rest. */
  work?: Forge;
  limits: TopicLimits;
}

/** The numbers that hold for the look for new pages, so that the screen can say them. */
export interface TopicLimits {
  /** The pages that one run may propose at most. */
  run: number;
  /** The look does not begin while this many of its proposals are open on the board. */
  waiting: number;
}
