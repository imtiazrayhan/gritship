// What the app's main process and its page tell each other about the release switch of a
// project. With the switch on, Forge puts a change that it pushed by itself on the main branch
// too. How a release ended is on the task, in src/shared/board.ts. Types only: the page gets
// no code from here.

/** The release switch of a project. */
export interface Release {
  /** True only for an explicit release grant on the selected route. */
  on: boolean;
  /** Older Standard settings did not record whether a person enabled the switch. */
  confirm?: boolean;
  /**
   * The live page that is looked at before and after a release. Page speed measures the same one, and
   * its switch can name it too. Null when none was named yet.
   */
  url: string | null;
  /**
   * The test of the owner: a script of the package.json of the repo, which runs against the live
   * site after a release. Not there when the owner named none.
   */
  script?: string;
  /** Optional single-page browser check for the local build. */
  workflow?: string;
}

/** Why the switch was not turned, or the script not taken. */
export type Unturned =
  /** No project has this name. */
  | 'unknown'
  /** The project has no repo, so Forge has nothing to release. */
  | 'repo'
  /** What was typed is not the address of a page on the web. */
  | 'link'
  /** The page did not answer. A release could not be tested on it. */
  | 'down'
  | 'changed'
  /** What was typed cannot be the name of the script that tests a release. */
  | 'script'
  | 'workflow';

/**
 * What a turn of the switch did, or a change of the script. `release` is the switch as it is
 * after it.
 */
export type Turned =
  { ok: true; release: Release } | { ok: false; why: Unturned; release: Release };
