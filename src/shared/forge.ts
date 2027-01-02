// What the app's main process and its page tell each other about Forge, the agent that changes
// code. What Forge did for a task is on the task itself, in src/shared/board.ts. Types only:
// the page gets no code from here.
import type { Board } from './board';

/** Why Forge did not begin its work on a task. Nothing of this is kept. */
export type Unstarted =
  /** No project has this name. */
  | 'unknown'
  /** No task has this number. */
  | 'gone'
  /** The project has no repo, so there is no code to change. */
  | 'repo'
  /** The task is closed. */
  | 'closed'
  /** The task is not marked as one that the agent could do alone. */
  | 'owner'
  /** The task is not the right kind for this agent (content task on Forge, or code task on Beacon). */
  | 'kind'
  /** The agent works on another task of this project. `detail` is the number of that task. */
  | 'busy'
  /** No AI tool is ready. */
  | 'ai'
  /** The newest state of the repo could not be fetched. `detail` holds what git said. */
  | 'fetch'
  /** Too little is free on the disk of this Mac for a folder of the task and for its checks. */
  | 'space'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

/**
 * What a request to Forge did: the board after its work, or why it did not begin. How the work
 * ended is on the task.
 */
export type Forging =
  { ok: true; board: Board } | { ok: false; why: Unstarted; detail: string | null };

/** What Forge does for a project now. */
export interface Forge {
  /** The number of the task that it works on, or null. */
  task: number | null;
  /**
   * What goes on for that task: an AI looks for sources of a new page on the web, an AI changes
   * the code, the checks of the project run, an AI corrects the change, a second model reads it,
   * its branch is pushed to GitHub, it is released and the live page is watched, the script of the
   * owner tests the live site, gh makes its pull request, or GritShip takes the pictures of the
   * website before and after it.
   */
  step:
    | 'sources'
    | 'code'
    | 'checks'
    | 'fix'
    | 'read'
    | 'push'
    | 'release'
    | 'trial'
    | 'open'
    | 'pictures'
    | null;
}

/** The two pictures of a page, each as an address that holds the picture itself. */
export interface Pair {
  /** null for a page that the change adds. */
  before: string | null;
  after: string;
}

/**
 * The preview of a pushed change: the website as its host, such as Vercel, built it from that
 * branch. `build` when GitHub knows only the page of Vercel for that build, which leads to the
 * website. null when GitHub knows of none.
 */
export type Preview = 'ready' | 'build' | 'building' | null;

/** What Forge changed in one file, as text. */
export type Patch =
  | {
      ok: true;
      text: string;
      /** True when the text is longer than what is shown. */
      cut: boolean;
    }
  /** gone: the change, or its folder, is not there anymore. failed: `detail` holds the reason. */
  | { ok: false; why: 'gone' | 'failed'; detail: string | null };
