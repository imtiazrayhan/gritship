// The PATH of the Terminal. The Finder starts an app with four folders on its PATH. The shell of
// the user adds more when a Terminal opens: the folder of a Node.js from nvm, for one. Without
// those the app does not find the tools that the user has. So it asks the shell once, at its start.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exec } from './engine/exec';

const OPEN = '<gritship-path>';
const SHUT = '</gritship-path>';

/**
 * Prints the PATH between two marks, for what a startup file prints does not count. sh prints it:
 * each shell writes a command in its own way, and all of them can start sh with one quoted text.
 */
const COMMAND = `/bin/sh -c 'printf "%s%s%s" "${OPEN}" "$PATH" "${SHUT}"'`;

/** How long the shell may take. The first look for an AI tool waits for it. */
const LIMIT = 5_000;

/**
 * The folders that stand between the marks. This is text from outside, and only a full path
 * counts: any other name means another folder in each place where a program runs. In the clone
 * of a repo, a file of that repo would then run in place of a tool.
 */
export function foldersIn(printed: string): string[] {
  // The last marks count: a shell can be set to print each command before it runs it.
  const end = printed.lastIndexOf(SHUT);
  const start = printed.lastIndexOf(OPEN, end);
  if (end < 0 || start < 0 || start > end) return [];
  return printed
    .slice(start + OPEN.length, end)
    .split(':')
    .filter((folder) => path.isAbsolute(folder) && !/\p{Cc}/u.test(folder));
}

/**
 * A folder, and before it the one that it leads to when it is a link. fnm puts a link into the
 * PATH of each Terminal. A check of a project can read the folder of node, and no link to it.
 */
function behind(folder: string): string[] {
  try {
    return [fs.realpathSync(folder), folder];
  } catch {
    // It is not there. A PATH can name such a folder, and that does no harm.
    return [folder];
  }
}

/**
 * Puts the folders that a Terminal has before those of the app. A shell that fails, that is slow
 * or that prints nothing usable changes nothing.
 */
export async function takePath(
  shell: string | null = os.userInfo().shell,
  limit = LIMIT,
): Promise<void> {
  if (!shell) return;
  const asked = exec(shell, ['-ilc', COMMAND], {
    // A Terminal opens there too.
    cwd: os.homedir(),
    soft: true,
    timeout: limit,
    // A startup file can leave a program behind, which would hold the output of the shell open.
    sweep: true,
    last: 100_000,
  }).then(({ out }) => out);
  // Such a program can also be out of reach. Nobody waits for it either.
  const late = new Promise<string>((done) => setTimeout(done, limit + 500, ''));
  const found = foldersIn(await Promise.race([asked, late]));
  if (!found.length) return;
  const own = (process.env['PATH'] ?? '/usr/bin:/bin').split(':');
  process.env['PATH'] = [...new Set([...found.flatMap(behind), ...own])].join(':');
}
