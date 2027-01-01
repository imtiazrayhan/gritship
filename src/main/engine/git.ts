// How GritShip starts git, and who works on a clone. Nothing else in the app starts git. A commit and a push are the owner's own:
// git makes them with their name, their hooks and their signature. All else that git does here is
// work of GritShip on folders of its own, and no hook of the owner runs for it.
import os from 'node:os';
import path from 'node:path';
import { exec, type ExecResult } from './exec';

/** SSH may not ask a question either, when a program here goes to GitHub through it. */
export const SSH = { GIT_SSH_COMMAND: 'ssh -o BatchMode=yes' };

/** The commands that act for the owner. */
const OWN = ['commit', 'push'];

/**
 * How a git that starts a program, such as a hook, tells it which repo it is at work on. An app
 * that was started from there would do its work in that repo. These are the names that
 * `git rev-parse --local-env-vars` prints, without the ones that hold settings.
 */
const ELSEWHERE = [
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_COMMON_DIR',
  'GIT_DIR',
  'GIT_GRAFT_FILE',
  'GIT_IMPLICIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_NO_REPLACE_OBJECTS',
  'GIT_OBJECT_DIRECTORY',
  'GIT_PREFIX',
  'GIT_REPLACE_REF_BASE',
  'GIT_SHALLOW_FILE',
  'GIT_WORK_TREE',
];

/** The names that hold settings of git. */
const SETTINGS = ['GIT_CONFIG', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS'];

export interface How {
  /**
   * The folder of hooks of the clone. git-lfs puts its own there while git checks files out, and
   * a later push runs them. Without a folder there are no hooks.
   */
  hooks?: string;
  /** Takes no settings of the owner, so git starts no program that they name for a file. */
  plain?: boolean;
  cwd?: string;
  env?: Record<string, string>;
  input?: string;
}

/** Runs git, and returns also a failure as a result. git never asks a question here. */
export function git(
  args: readonly string[],
  timeout: number,
  // Outside any repo, so that no repo's own settings change where git goes.
  { hooks = os.devNull, plain = false, cwd = os.tmpdir(), env = {}, input }: How = {},
): Promise<ExecResult> {
  const own = OWN.includes(args.find((arg) => !arg.startsWith('-')) ?? '');
  const set = [
    // With this setting of the owner, git leaves a program running that watches the folder.
    ...['-c', 'core.fsmonitor=false'],
    // The setting can name a folder in each repo. Its hooks are then code of the repo, and git
    // would run it outside the sandbox. And a hook that fails makes a clone look failed.
    ...(own ? [] : ['-c', `core.hooksPath=${hooks}`]),
  ];
  return exec('git', [...set, ...args], {
    cwd,
    env: {
      ...SSH,
      // What git says is read here, and only in English. This name changes the words alone:
      // a hook of the owner keeps the letters and the dates of their Mac.
      LANGUAGE: 'en',
      // The helper that keeps the sign-in would open a window that nobody waits for.
      GCM_INTERACTIVE: 'never',
      // `git status` writes the list of files anew by itself, and locks it for that.
      ...(own ? {} : { GIT_OPTIONAL_LOCKS: '0' }),
      ...(plain ? { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } : {}),
      ...env,
    },
    unset: [...ELSEWHERE, ...(plain ? SETTINGS : [])].filter((name) => !(name in env)),
    input,
    soft: true,
    timeout,
  });
}

/** Where a clone keeps its hooks. */
export const hooksOf = (clone: string) => path.join(clone, '.git', 'hooks');

/**
 * git on a clone. It is told where the repo is. Left to look for it, git would take the first repo
 * above the folder when the clone is gone, and that could be the user's own work.
 */
export const inClone = (
  clone: string,
  args: readonly string[],
  timeout = 60_000,
  how: How = {},
): Promise<ExecResult> =>
  git([`--git-dir=${path.join(clone, '.git')}`, `--work-tree=${clone}`, ...args], timeout, {
    hooks: hooksOf(clone),
    ...how,
  });

/**
 * git on a work folder. It is told where its record of the folder is. Left to look for it, git
 * would read the `.git` in the folder, and an AI wrote in that folder. A path is taken letter
 * for letter, so a file with a star in its name names only itself.
 */
export const inWork = (
  admin: string,
  work: string,
  args: string[],
  timeout = 120_000,
  how: How = {},
) =>
  git(
    ['--literal-pathspecs', `--git-dir=${admin}`, `--work-tree=${work}`, ...args],
    timeout,
    // The record is in `.git/worktrees` of the clone, and the hooks are the ones of the clone.
    { hooks: path.join(admin, '..', '..', 'hooks'), ...how },
  );

/** The end of the last piece of work on each clone. */
const cloneLocks = new Map<string, Promise<unknown>>();

/**
 * Does a piece of work on a clone after all the ones that were asked for before it. The agents read
 * one clone, and the work folders of Forge and Beacon share its `.git`. A second fetch there empties
 * the file that says what the first one fetched, and a git that finds a lock of another one fails.
 *
 * The work must not ask for the same clone again: it would wait for its own end.
 */
export async function withCloneLock<T>(clone: string, fn: () => Promise<T>): Promise<T> {
  const mine = (cloneLocks.get(clone) ?? Promise.resolve()).then(fn);
  // Work that fails does not hold up the next one.
  const tail = mine.catch(() => {});
  cloneLocks.set(clone, tail);
  try {
    return await mine;
  } finally {
    if (cloneLocks.get(clone) === tail) cloneLocks.delete(clone);
  }
}
