import fs from 'node:fs';
import path from 'node:path';
import type { Acting, Action, Who } from '../../shared/acting';

/**
 * The agent that a job belongs to, by the skill of the job. A job without one of these skills
 * is no work of an agent that has a screen: the answer in a chat, and the first reading.
 */
const WHO: Record<string, Who> = {
  helm: 'helm',
  radar: 'radar',
  beacon: 'beacon',
  topics: 'beacon',
  content: 'beacon',
  forge: 'forge',
  review: 'forge',
  signal: 'signal',
  agents: 'own',
};

// Kept while the app runs and nowhere else: when a job has ended, what it did last says nothing.
const now = new Map<string, Acting>();
let tell: (project: string) => void = () => {};

/** Has the app hear of each project in which an agent does something else than before. */
export function onActing(listener: (project: string) => void): void {
  tell = listener;
}

/** What the agents of a project do at this moment. */
export function acting(name: unknown): Acting {
  return (typeof name === 'string' && now.get(name)) || {};
}

/**
 * Notes what the tool of a job does now, or with null that the job has ended. `skill` says
 * whose job it is.
 */
export function acts(
  project: string | undefined,
  skill: string | undefined,
  action: Action | null,
): void {
  // Asked as its own name: every object has a `constructor`, and that is no skill.
  const who = skill !== undefined && Object.hasOwn(WHO, skill) ? WHO[skill] : undefined;
  if (!project || !who) return;
  const known = now.get(project) ?? {};
  const before = known[who];
  if (action ? before?.does === action.does && before.on === action.on : !before) return;
  const next: Acting = { ...known };
  if (action) next[who] = action;
  else delete next[who];
  if (Object.keys(next).length) now.set(project, next);
  else now.delete(project);
  tell(project);
}

/**
 * Reads the lines that a tool prints while it works, and passes on what each one says that the
 * tool does. `read` is how the lines of that tool are read.
 */
export const heardBy =
  (
    acts: (action: Action) => void,
    cwd: string,
    read: (line: string, cwd: string) => Action | null,
  ) =>
  (line: string): void => {
    const action = read(line, cwd);
    if (action) acts(action);
  };

/** The longest name of a file or of a website that is shown. */
const SHOWN = 200;

/**
 * A name that a tool printed, as one line of text. The model chose it, so it is outside text:
 * it is shown as it is, and a line break in it would pass for more than a name.
 */
const plain = (name: string) =>
  // eslint-disable-next-line no-control-regex
  name.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').slice(0, SHOWN);

/**
 * The path of a file from the folder of a job, or null for a file that is not in it. A tool
 * names a file by its full path. A job can also read in other folders, such as the one with
 * the files of its skill, and what it reads there is no work on the product.
 */
export function inside(cwd: string, file: unknown): string | null {
  if (typeof file !== 'string' || !path.isAbsolute(file)) return null;
  let real = cwd;
  try {
    // A tool can name the folder by where a link leads, as /private/tmp for /tmp.
    real = fs.realpathSync(cwd);
  } catch {
    // The folder is gone. Then the path as given is all there is.
  }
  for (const folder of new Set([cwd, real])) {
    const from = path.relative(folder, file);
    if (from && !from.startsWith('..') && !path.isAbsolute(from)) return plain(from);
  }
  return null;
}

/** The host of a page that a tool fetches, or null when the address is none. */
export function hostOf(address: unknown): string | null {
  try {
    return typeof address === 'string' ? plain(new URL(address).host) || null : null;
  } catch {
    return null;
  }
}
