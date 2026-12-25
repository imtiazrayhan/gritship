// What the app's main process and its page tell each other about the board of a project: its
// tasks, and the run of the Board agent that adds them. Types only: the page gets no code from here.

/** p1: broken or unsafe now. p2: a clear improvement. p3: nice to have. */
export type Priority = 'p1' | 'p2' | 'p3';

/** One thing that is worth doing, in the words of the AI that found it. */
export interface Task {
  /** Counted up within the project, from 1. */
  id: number;
  /** A short name for this exact problem. No second task gets the same one. */
  key: string;
  title: string;
  priority: Priority;
  /** True when a coder agent could finish it alone in the repo. False: it is a note for the owner. */
  auto: boolean;
  /** Why it matters. */
  why: string;
  /** What the agent saw, and where. */
  evidence: string;
  /** What to do. */
  todo: string;
  /** How to tell that it is done. */
  done: string;
  /** When it was added, as an ISO date. The tasks of one run have the same one as that run. */
  added: string;
  /** The tool that wrote it. */
  by: 'agy' | 'claude';
}

/** Why the Board agent added nothing. */
export type Unrun =
  /** No project has this name. */
  | 'unknown'
  /** No AI tool is ready. */
  | 'ai'
  /** The project is a website, which only Claude Code can read, and Claude Code is not ready. */
  | 'web'
  /** The project was not read yet. The Board works from what GritShip understood of it. */
  | 'unread'
  /** The list holds as many tasks as it takes. `detail` is that number. */
  | 'full'
  /** The newest state of the repo could not be fetched. `detail` holds what git said. */
  | 'fetch'
  /** No model did the job now. `detail` holds what the tools said. */
  | 'later'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

/** How a run of the Board agent ended. `at` is when, as an ISO date. */
export type Ran =
  | { ok: true; at: string; by: 'agy' | 'claude'; added: number; summary: string }
  | { ok: false; at: string; why: Unrun; detail: string | null };

/** The board of a project as it is now. */
export interface Board {
  /** In the order added, the oldest first. */
  tasks: Task[];
  /** How the last run ended, or why it did not start. Null when the Board agent never ran. */
  last: Ran | null;
  /** True while the Board agent runs. */
  running: boolean;
  /** How many tasks the next run may add. 0 when the list is full. */
  room: number;
}
