// What the app's main process and its page tell each other about the release switch of a
// project. With the switch on, Forge puts a change that it pushed by itself on the main branch
// too. How a release ended is on the task, in src/shared/board.ts. Types only: the page gets
// no code from here.

/** The release switch of a project. */
export interface Release {
  /** Off until the owner switches it on. */
  on: boolean;
  /** The live page that is looked at before and after a release. Null when none was named yet. */
  url: string | null;
}

/** Why the switch was not turned. */
export type Unturned =
  /** No project has this name. */
  | 'unknown'
  /** The project has no repo, so Forge has nothing to release. */
  | 'repo'
  /** What was typed is not the address of a page on the web. */
  | 'link'
  /** The page did not answer. A release could not be tested on it. */
  | 'down';

/** What a turn of the switch did. `release` is the switch as it is after it. */
export type Turned =
  { ok: true; release: Release } | { ok: false; why: Unturned; release: Release };
