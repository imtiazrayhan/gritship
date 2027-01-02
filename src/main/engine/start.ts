// An ongoing project starts Helm after its first successful reading. Keep the pending start
// on disk so a failed or interrupted reading can still start the project on the next try.
import path from 'node:path';
import type { Known, Read } from '../../shared/profile';
import type { Added, LiveIssue, Project } from '../../shared/project';
import { begin, finish, inTurn, mark, owe, owes, round, type Io as HelmIo } from './helm';
import { beforeOne } from '../doctor';
import { oneOf, prepareOne, statusOf, updateOne, withAllowance } from './one';
import { halted, withScope } from './exec';
import { isRecord } from './ask';
import { run as scanBoard, known as boardOf } from './board';
import { atWork, work, readyForPull, mend, type Io as ForgeIo } from './forge';
import {
  find,
  known as readingOf,
  read as readProject,
  readers,
  type Io as ReadIo,
} from './profile';
import { add as addProject, projectsRoot, target, type Io as AddIo } from './project';
import { routeDelivery } from './sentinelPolicy';
import { requestedAutonomy, saveAutonomy, sameSender } from './autonomy';
import { automatic } from '../../shared/autonomy';
import { known as senders, prepareSender } from './mail';
import { prepareRelease } from './release';
import { prepareServices } from './services';

export interface Io {
  preflight: (clone: string) => Promise<string | null>;
  scan: (name: string, goal: string) => ReturnType<typeof scanBoard>;
  /** The folder that holds the projects. */
  root: string;
  /** Checks whether the monitor answers at setup. */
  look: (url: string) => Promise<boolean>;
  /** What each of the three parts gets beside that folder. */
  add: Partial<AddIo>;
  read: Partial<ReadIo>;
  helm: Partial<HelmIo>;
  forge: Partial<ForgeIo>;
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
  websiteOnce = false,
): Promise<Read> {
  const folder = path.join(root, project.name);
  if (!websiteOnce) mark(folder, {});
  const reading = turn(async (): Promise<Read> => {
    // Removed while it waited, and added again: the new one has a reading of its own.
    const there = find(project.name, root);
    if (there && there.added !== project.added) {
      return Promise.resolve({ ok: false, why: 'unknown', detail: null });
    }
    if (!websiteOnce) mark(folder, { now: 'reading' });
    const did = await readProject(project.name, { ...io.read, root });
    if (websiteOnce && did.ok && own() && find(project.name, root)?.added === project.added) {
      // A public check has no first Helm round. Radar can write findings, but no
      // recurring job, mail draft or message is authorized by this button.
      await (io.helm?.radar?.(project.name) ?? scanBoard(project.name, { root }));
    }
    return did;
  })
    .then((did) => {
      if (websiteOnce || !own()) return did;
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

const reviewed = {
  phase: 'review',
  reviewAgain: undefined,
  detail:
    'Regression reproduced on the original code. The patch passed checks and review. Inspect the diff before opening a PR.',
} as const;

// This flow owns no recurring timers. An interrupted pass stays on disk until
// the owner resumes it, even when an AI tool becomes available again.
function investigate(project: Project, folder: string, io: Partial<Io>) {
  const { root = projectsRoot } = io;
  const { name } = project;
  const run = oneOf(folder);
  if (!run?.goal) return;
  void withScope(name, () =>
    withAllowance(folder, () =>
      inTurn(folder, async () => {
        const stopped = () => halted() || find(name, root)?.added !== project.added;
        const hold = (detail: string) => {
          if (find(name, root)?.added !== project.added) return;
          const state = oneOf(folder);
          updateOne(folder, {
            phase: 'stopped',
            detail:
              state && state.used >= state.limit
                ? 'The AI tool allowance ran out. ' + detail
                : detail,
          });
        };
        try {
          const issue = await (io.preflight ?? beforeOne)(path.join(folder, 'repo'));
          if (issue) return hold(issue);
          if (stopped()) return hold('Stopped before the project reading.');
          if (!(await (io.read?.models ?? readers)())?.length)
            return hold('Connect an AI tool before investigating.');
          if (stopped()) return hold('Stopped before the project reading.');
          if (!run.reviewAgain && !readingOf(name, root).profile) {
            updateOne(folder, { phase: 'reading', detail: 'Reading your project.' });
            const read = await readProject(name, { ...io.read, root });
            if (!read.ok || stopped()) return hold('The project reading did not finish.');
          }
          let task = boardOf(name, root).tasks.find((t) => t.id === run.task);
          if (run.reviewAgain && !task?.forged?.ok)
            return hold('The local fix is no longer available.');
          if (!task) {
            updateOne(folder, {
              phase: 'scanning',
              detail: 'Checking the user action against the code.',
            });
            const board = await (io.scan?.(name, run.goal) ??
              scanBoard(name, { root, goal: run.goal }));
            if (!board.last?.ok || stopped()) return hold('The investigation did not finish.');
            task = board.tasks.find(
              (t) => t.added === board.last?.at && t.auto && t.defect && !t.outside && !t.closed,
            );
            if (!task) {
              updateOne(folder, {
                phase: 'clean',
                detail: ('No new, reproducible defect was selected. ' + board.last.summary).slice(
                  0,
                  1000,
                ),
              });
              return;
            }
            updateOne(folder, {
              phase: 'preparing',
              task: task.id,
              detail: 'Preparing and reviewing a local fix.',
            });
          }
          if (stopped() || task.closed || (task.forged?.ok && task.forged.pushed?.ok))
            return hold('Review the saved task before continuing.');
          const result = task.forged?.ok
            ? await mend(name, task.id, { ...io.forge, root, reviewOnly: run.reviewAgain })
            : await (io.helm?.forge?.(name, task.id, false) ?? work(name, task.id, { root }));
          if (!result.ok || stopped()) return hold('The local fix did not finish.');
          const fixed = result.board.tasks.find((t) => t.id === task.id);
          if (!fixed || fixed.closed || !readyForPull(fixed))
            return hold(
              'The fix needs regression evidence, passing checks and a clean review. See the task for details.',
            );
          updateOne(folder, reviewed);
        } catch {
          hold('The investigation stopped. Review the available evidence before continuing.');
        }
      }),
    ),
  ).catch(() => console.error('Could not save the investigation status.'));
}

export function resumeOne(
  name: unknown,
  io: Partial<Io> = {},
  review?: unknown,
  another?: unknown,
) {
  const root = io.root ?? projectsRoot;
  const project = find(name, root);
  if (!project?.repo) return;
  const folder = path.join(root, project.name);
  const run = statusOf(folder);
  if (!run?.goal) return;
  if (another !== undefined) {
    if (
      review !== undefined ||
      run.phase !== 'clean' ||
      run.task ||
      !isRecord(another) ||
      another.previous !== run.goal ||
      typeof another.goal !== 'string'
    )
      return;
    const goal = another.goal.trim();
    if (!goal || goal.length > 300) return;
    prepareOne(folder, goal);
    return investigate(project, folder, io);
  }
  const task = run.task
    ? boardOf(project.name, root).tasks.find((t) => t.id === run.task)
    : undefined;
  if (review !== undefined) {
    // Only renew an exhausted allowance when Harbor offered that exact run to the owner.
    if (
      !isRecord(review) ||
      !task ||
      review.task !== task.id ||
      review.used !== run.used ||
      (run.phase !== 'review' && !(run.phase === 'stopped' && run.reviewAgain)) ||
      task.closed ||
      !task.defect ||
      !task.forged?.ok ||
      task.forged.cleared ||
      task.forged.repair ||
      task.forged.pushed?.ok ||
      atWork(folder, task.id)
    )
      return;
    if (run.used >= run.limit) prepareOne(folder, run.goal, task.id);
    updateOne(folder, {
      phase: 'preparing',
      reviewAgain: true,
      detail: 'Checking and reviewing the staged fix.',
    });
    return investigate(project, folder, io);
  }
  if (run.phase !== 'stopped' && run.phase !== 'clean' && !(run.phase === 'review' && task?.closed))
    return;
  if (task && !task.closed && task.forged?.ok) {
    if (task.forged.pushed?.ok || run.reviewAgain) return;
    if (readyForPull(task)) return updateOne(folder, reviewed);
  }
  if (run.used >= run.limit || run.phase === 'clean' || task?.closed) {
    prepareOne(folder, run.goal, task && !task.closed ? task.id : undefined);
  } else {
    updateOne(folder, {
      phase: 'reading',
      reviewAgain: undefined,
      detail: 'Resuming the investigation.',
    });
  }
  investigate(project, folder, io);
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
  const websiteOnce = options === 'website-once';
  if (websiteOnce && (target(link).kind !== 'site' || liveUrl !== undefined))
    return { ok: false, why: 'failed', detail: 'Enter a public website address.' };
  const once = isRecord(options) && options.mode === 'once';
  const goal = once && typeof options.goal === 'string' ? options.goal.trim() : '';
  if (
    once &&
    (!goal ||
      goal.length > 300 ||
      target(link).kind !== 'repo' ||
      Object.keys(options).some((k) => k !== 'mode' && k !== 'goal'))
  )
    return { ok: false, why: 'failed', detail: 'Name a user action and a GitHub repository.' };
  const choice = requestedAutonomy(options);
  if (!once && !websiteOnce && options !== 'maintenance' && options !== undefined && !choice)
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
      if (project.repo) {
        routeDelivery(folder, choice ?? undefined, true);
        liveIssue = await prepareRelease(folder, liveUrl, io.look);
      }
      if (liveIssue === 'link' && choice && automatic(choice, 'releases'))
        throw new Error(
          'Enter a valid public website or leave the URL blank to release without a live check.',
        );
      if (choice?.sender) prepareSender(path.dirname(root), folder, choice.sender);
      prepareServices(folder, project);
      if (once) prepareOne(folder, goal);
      else if (!websiteOnce) owe(folder, options === 'maintenance' || (!!choice && !choice.sender));
    },
  });
  if (!added.ok) return added;
  const folder = path.join(root, added.project.name);
  if (once) investigate(added.project, folder, io);
  else
    void start(added.project, root, io, (job) => inTurn(folder, job), websiteOnce).catch(
      (error: unknown) => console.error(`start: ${added.project.name}: ${String(error)}`),
    );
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
