// Radar as the app has it run: with everything that GritShip looks up for it before a run. The
// page asks for a run, and so does Helm. And whether a run would get anything that the last one did
// not get: Helm leaves such a run out.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Board } from '../../shared/board';
import type { Project } from '../../shared/project';
import { isRecord } from './ask';
import { write } from './atomic';
import { advisories } from './audit';
import { known, request, run, type Look, type Looked } from './board';
import { inClone, withCloneLock } from './git';
import { alerts, runs } from './github';
import type { Investigation } from './investigation';
import { speed, type Measure } from './pagespeed';
import { find, live, load as profileOf, type Io } from './profile';
import { newest, projectsRoot } from './project';
import { stateOf } from './services';
import { skill } from './skill';

/**
 * What Radar gets from the tools on this Mac, in the order of its request. Nothing in it can be
 * written by a stranger: the tasks of Radar must stay able to be `auto`. So the issues of a repo and
 * the mail of the owner are not here. The speed of the live page comes after these.
 */
export const LOOKS: readonly Look[] = [advisories(), runs(), alerts()];

/**
 * After so many days a run is not left out any more, also when nothing changed: an AI does not find
 * everything in one reading.
 */
export const AGAIN = 3;

/** What a run of Radar can get beside what every run gets. */
interface Given {
  investigation?: Investigation;
  /**
   * What measures the live page. The app hands it in: it takes a window, and only the app can open
   * one. Without it no page is measured.
   */
  measure: Measure;
  journey: (name: unknown) => Promise<unknown>;
  looks: readonly Look[];
}

/** What the last run of Radar got. Each part is a name that is the same for the same words. */
interface Read {
  /** The commit of the repo that it read. */
  commit: string;
  /** What it was asked, with the tasks of the board, and without the parts that follow. */
  asked: string;
  /** What was looked up for it. */
  found: string;
}

const fileOf = (folder: string) => path.join(folder, 'radar.json');

/** What the run at `at` got, as it was saved. Null when it does not show, or is of another run. */
function load(folder: string, at: string): Read | null {
  try {
    const saved: unknown = JSON.parse(fs.readFileSync(fileOf(folder), 'utf8'));
    if (!isRecord(saved) || saved['at'] !== at) return null;
    const { commit, asked, found } = saved;
    return typeof commit === 'string' && typeof asked === 'string' && typeof found === 'string'
      ? { commit, asked, found }
      : null;
  } catch {
    return null;
  }
}

const nameOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

const foundOf = (found: readonly (Looked | null)[]) =>
  nameOf(found.map((one) => one && [one.name, one.text, one.record.ok]));

function askedOf(
  project: Project,
  folder: string,
  root: string,
  investigation?: Investigation,
): string {
  const profile = profileOf(folder);
  if (!profile) throw new Error('GritShip has not read this project yet.');
  // The date is in the request. A new day alone is nothing new to find.
  const { prompt, queue } = request(
    project,
    folder,
    profile,
    known(project.name, root).tasks,
    [],
    new Date(0),
    undefined,
    investigation,
  );
  // The guide that goes with the request is a new one after an update of the app.
  // An incomplete review needs another look even when its question is unchanged.
  return nameOf([prompt, skill('radar'), queue.map(({ revision, retry }) => [revision, retry])]);
}

/** True where Radar reads the repo alone, and what GritShip looks up for it. */
const readsRepo = (project: Project | null, folder: string): project is Project =>
  // A live page changes without a commit: that of a website, and that whose speed is measured.
  project !== null && project.repo !== null && !stateOf(folder).speed;

/** Has Radar run once for a project. */
export async function radar(name: unknown, io: Partial<Io & Given> = {}): Promise<Board> {
  const {
    journey,
    measure = () => Promise.reject(new Error('Nothing here can open a window.')),
    looks = LOOKS,
    ask = live('board'),
    root = projectsRoot,
    ...rest
  } = io;
  const project = find(name, root);
  const folder = path.join(root, project?.name ?? '');
  const found: (Looked | null)[] = looks.map(() => null);
  let read: Read | null = null;
  const board = await run(name, {
    ...rest,
    root,
    looks: [
      ...looks.map(
        (one, n): Look =>
          async (...of) =>
            (found[n] = await one(...of)),
      ),
      speed(measure),
      async () => {
        await journey?.(name);
        return null;
      },
    ],
    ask: async (job) => {
      const clone = path.join(folder, 'repo');
      const head = project?.repo ? await inClone(clone, ['rev-parse', 'HEAD']) : null;
      if (head?.code === 0 && readsRepo(project, folder)) {
        // In the same step as the request was made: the owner can close a task while the AI works.
        const asked = askedOf(project, folder, root, io.investigation);
        read = { commit: head.out.trim(), asked, found: foundOf(found) };
      }
      const answer = await ask(job);
      // Another worker may have refreshed the shared clone during the scan.
      if (head?.code === 0) {
        const now = await inClone(clone, ['rev-parse', 'HEAD']);
        if (now.code !== 0 || now.out !== head.out)
          throw new Error('The repository changed while Radar was reading it. Run Radar again.');
      }
      return answer;
    },
  });
  // Another run that went on already has none of this.
  if (read && board.last?.ok) {
    try {
      write(fileOf(folder), { at: board.last.at, ...(read as Read) });
    } catch (error) {
      // The run is over, and its tasks are on the board. Without the file no run is left out.
      console.error('radar:', error);
    }
  }
  return board;
}

/**
 * True when a run of Radar would get just what the last one got: the same commit, the same request
 * with the same tasks, and nothing else looked up. It asks no AI. Whatever cannot be told counts
 * as a change.
 */
export async function unchanged(
  name: unknown,
  {
    root = projectsRoot,
    now = new Date(),
    looks = LOOKS,
    pull = newest,
    investigation,
  }: {
    root?: string;
    now?: Date;
    looks?: readonly Look[];
    pull?: typeof newest;
    investigation?: Investigation;
  } = {},
): Promise<boolean> {
  const project = find(name, root);
  const folder = path.join(root, project?.name ?? '');
  if (!readsRepo(project, folder)) return false;
  try {
    const { last } = known(name, root);
    const read = last?.ok ? load(folder, last.at) : null;
    if (!last || !read) return false;
    if (now.getTime() - Date.parse(last.at) >= AGAIN * 86_400_000) return false;
    // What is on this Mac first. Only when that is the same, GitHub is asked.
    if (askedOf(project, folder, root, investigation) !== read.asked) return false;
    const clone = path.join(folder, 'repo');
    const at = await withCloneLock(clone, () => pull(clone));
    if (!at.ok || at.commit !== read.commit) return false;
    return foundOf(await Promise.all(looks.map((one) => one(project, folder)))) === read.found;
  } catch {
    return false;
  }
}
