// What the Terminal of the user has and the app has not. The Finder starts an app with four folders
// on its PATH. The shell of the user adds more when a Terminal opens: the folder of a Node.js from
// nvm, for one. Without those the app does not find the tools that the user has. Beside the PATH it
// is the program that holds the SSH keys, such as the one of 1Password, and the certificates of a
// company network. So the app asks the shell once, at its start. Nothing of this is kept for the
// next start: the place of a program that holds keys is another one after each start of the Mac.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exec } from './engine/exec';

/** Names that lead to a file or a folder with certificates. */
const CERTIFICATES = ['SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_EXTRA_CA_CERTS'] as const;
/** The name that leads to the program which holds the SSH keys. git asks it when it reaches GitHub by SSH. */
const KEYS = 'SSH_AUTH_SOCK';

const open = (name: string) => `<gritship-${name}>`;
const shut = (name: string) => `</gritship-${name}>`;

/**
 * Prints each value between two marks, for what a startup file prints does not count. sh prints
 * it: each shell writes a command in its own way, and all of them can start sh with one quoted
 * text.
 */
const COMMAND = `/bin/sh -c 'printf "%s%s%s" ${[
  ['path', 'PATH'],
  ...[KEYS, ...CERTIFICATES].map((name) => [name, name]),
]
  .map(([mark = '', name]) => `"${open(mark)}" "$${name}" "${shut(mark)}"`)
  .join(' ')}'`;

/** How long the shell may take. The first look for an AI tool waits for it. */
const LIMIT = 5_000;

/** What stands between the marks of a name, or null. */
function between(printed: string, name: string): string | null {
  // The last marks count: a shell can be set to print each command before it runs it.
  const end = printed.lastIndexOf(shut(name));
  const start = printed.lastIndexOf(open(name), end);
  return end < 0 || start < 0 || start > end ? null : printed.slice(start + open(name).length, end);
}

const whole = (place: string) => path.isAbsolute(place) && !/\p{Cc}/u.test(place);

/**
 * The folders that stand between the marks. This is text from outside, and only a full path
 * counts: any other name means another folder in each place where a program runs. In the clone
 * of a repo, a file of that repo would then run in place of a tool.
 */
export const foldersIn = (printed: string): string[] =>
  (between(printed, 'path') ?? '').split(':').filter(whole);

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

/** True when a program listens at a place, as far as the disk can say. */
function listens(place: string | null | undefined): place is string {
  try {
    return !!place && whole(place) && fs.statSync(place).isSocket();
  } catch {
    return false;
  }
}

/** Asks the shell for its values. Empty when it fails, is slow, or prints nothing. */
function ask(shell: string, flags: string, limit: number): Promise<string> {
  const asked = exec(shell, [flags, COMMAND], {
    // A Terminal opens there too.
    cwd: os.homedir(),
    // Oh My Zsh looks for a newer version of itself as it starts, and puts it in place. That is not
    // for GritShip to begin, and at the limit it would be broken off.
    env: { DISABLE_AUTO_UPDATE: 'true' },
    soft: true,
    timeout: limit,
    // A startup file can leave a program behind, which would hold the output of the shell open.
    sweep: true,
    last: 100_000,
  }).then(({ out }) => out);
  // Such a program can also be out of reach. Nobody waits for it either.
  const late = new Promise<string>((done) => setTimeout(done, limit + 500, ''));
  return Promise.race([asked, late]);
}

/**
 * Takes over what a Terminal has: its folders come before those of the app. A shell that fails,
 * that is slow or that prints nothing usable changes nothing.
 */
export async function takeShell(
  shell: string | null = os.userInfo().shell,
  limit = LIMIT,
): Promise<void> {
  let said = shell ? await ask(shell, '-ilc', limit) : '';
  // A startup file can go on to another program, such as tmux, which ends where there is no
  // Terminal. Without `-i` the shell reads only the files for a login, and most PATHs are there.
  if (shell && !foldersIn(said).length) said = await ask(shell, '-lc', limit / 2);

  const found = foldersIn(said);
  if (found.length) {
    const own = (process.env['PATH'] ?? '/usr/bin:/bin').split(':');
    process.env['PATH'] = [...new Set([...found.flatMap(behind), ...own])].join(':');
  }
  for (const name of CERTIFICATES) {
    const place = between(said, name);
    if (place && whole(place) && fs.existsSync(place)) process.env[name] = place;
  }
  // ssh asks the program at this place and nowhere else, so a place at which nobody listens is
  // worse than none: without the name ssh takes the keys in the folder of the user.
  const keys = [between(said, KEYS), process.env[KEYS]].find(listens);
  if (keys) process.env[KEYS] = keys;
  else delete process.env[KEYS];
}
