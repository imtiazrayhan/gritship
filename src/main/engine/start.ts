// A new project's first successful reading starts Helm and its agents. Keep the pending start
// on disk so a failed or interrupted reading can still start the project on the next try.
import path from 'node:path';
import type { Known, Read } from '../../shared/profile';
import type { Added, LiveIssue, Project } from '../../shared/project';
import { begin, finish, inTurn, mark, owe, owes, round, type Io as HelmIo } from './helm';
import { find, known as readingOf, read as readProject, type Io as ReadIo } from './profile';
import { add as addProject, projectsRoot, type Io as AddIo } from './project';
import { parseAutonomy, saveAutonomy, sameSender } from './autonomy';
import { automatic } from '../../shared/autonomy';
import { known as senders, prepareSender } from './mail';
import { prepareRelease } from './release';
import { prepareServices } from './services';

export interface Io {
  /** The folder that holds the projects. */
  root: string;
  /** Checks the live page before enabling automatic releases. */
  look: (url: string) => Promise<boolean>;
  /** What each of the three parts gets beside that folder. */
  add: Partial<AddIo>;
  read: Partial<ReadIo>;
  helm: Partial<HelmIo>;
}

/** The readings after which a project starts, by its folder. One that waits for its turn is here too. */
const starting = new Map<string, Promise<Read>>();

/** Switches Helm on for a project that was read, and has it do the first round. Nobody waits for the round. */
function goOn(added: Project, folder: string, root: string, io: Partial<Io>): void {
  const { name } = added;
  try {
    if (!begin(added, folder)) return mark(folder, null);
  } catch (error) {
    // The project was read, and that is what was asked for. Its start is still owed.
    console.error(`start: ${name}: ${String(error)}`);
    return mark(folder, null);
  }
  mark(folder, { now: null, read: true });
  void round(name, { ...io.helm, root }, false)
    .finally(() => finish(added, folder, root))
    .catch((error: unknown) => console.error(`start: ${name}: ${String(error)}`));
}

/** Reads a project whose start is owed, when `turn` lets it, and starts it when that ended well. */
function start(
  project: Project,
  root: string,
  io: Partial<Io>,
  turn: (job: () => Promise<Read>) => Promise<Read>,
): Promise<Read> {
  const folder = path.join(root, project.name);
  mark(folder, {});
  const reading = turn(() => {
    // Removed while it waited, and added again: the new one has a reading of its own.
    const there = find(project.name, root);
    if (there && there.added !== project.added) {
      return Promise.resolve({ ok: false, why: 'unknown', detail: null });
    }
    mark(folder, { now: 'reading' });
    return readProject(project.name, { ...io.read, root });
  })
    .then((did) => {
      if (!own()) return did;
      if (did.ok) goOn(project, folder, root, io);
      else mark(folder, null);
      return did;
    })
    .finally(() => {
      if (own()) starting.delete(folder);
    });
  /** False once a later start of the same folder took the place of this one. */
  const own = () => starting.get(folder) === reading;
  starting.set(folder, reading);
  return reading;
}

/**
 * Makes a project from a link, as `add` in project.ts does, and has it start by itself. The answer
 * does not wait for that, and the reading waits for its turn among the jobs that GritShip began by
 * itself.
 */
export async function add(
  link: unknown,
  io: Partial<Io> = {},
  liveUrl?: unknown,
  options?: unknown,
): Promise<Added> {
  const { root = projectsRoot } = io;
  const choice = parseAutonomy(options);
  if (options !== undefined && !choice)
    return { ok: false, why: 'failed', detail: 'Choose valid automation settings.' };
  if (choice?.sender && !senders(path.dirname(root)).some((s) => sameSender(choice.sender, s)))
    return { ok: false, why: 'failed', detail: 'Choose a connected sender.' };
  let liveIssue: LiveIssue | undefined;
  const added = await addProject(link, {
    ...io.add,
    root,
    // The project must not be visible to the first round with only some of its settings.
    prepare: async (folder, project) => {
      if (choice) saveAutonomy(folder, choice);
      if (project.repo) liveIssue = await prepareRelease(folder, liveUrl, io.look);
      if (liveIssue === 'link' && choice && automatic(choice, 'releases'))
        throw new Error(
          'Enter a valid public website or leave the URL blank to release without a live check.',
        );
      if (choice?.sender) prepareSender(path.dirname(root), folder, choice.sender);
      prepareServices(folder, project);
      owe(folder);
    },
  });
  if (!added.ok) return added;
  const folder = path.join(root, added.project.name);
  void start(added.project, root, io, (job) => inTurn(folder, job));
  return liveIssue ? { ...added, liveIssue } : added;
}

/**
 * Has an AI read a project, as `read` in profile.ts does, and starts it when that is owed. A second
 * request gets the reading that goes on or waits for its turn. With `going` that is all, and no
 * reading begins: the page asks so to hear how one ended, and it can have ended in between.
 */
export function read(name: unknown, io: Partial<Io> = {}, going = false): Promise<Read> {
  const { root = projectsRoot } = io;
  const project = find(name, root);
  const first = project && starting.get(path.join(root, project.name));
  if (first) return first;
  const { profile, reading, failed } = readingOf(name, root);
  if (project && going && !reading) {
    return Promise.resolve(
      profile
        ? { ok: true, profile }
        : { ok: false, ...(failed ?? { why: 'failed', detail: null }) },
    );
  }
  return project && owes(path.join(root, project.name))
    ? start(project, root, io, (job) => job())
    : readProject(name, { ...io.read, root });
}

/** What is known of a project now. It asks no AI. */
export function known(name: unknown, root = projectsRoot): Known {
  const now = readingOf(name, root);
  const project = find(name, root);
  if (!project) return now;
  const folder = path.join(root, project.name);
  return {
    ...now,
    reading: now.reading || starting.has(folder),
    ...(owes(folder) ? { starts: true } : {}),
  };
}
