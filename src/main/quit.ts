// The question before GritShip quits, and before a project is removed. Most work can be begun again
// after either, and nobody is asked for that. Two things cannot: a push that breaks off is not
// taken up again by Forge, and a release that broke is undone only by the watch that saw it.
import type { Forge } from '../shared/forge';
import { knownFor } from './engine/forge';
import { list } from './engine/project';

/** Work that is lost when GritShip quits now. */
export interface Risk {
  project: string;
  who: 'Forge' | 'Beacon';
  task: number;
  what: 'push' | 'release';
}

/** What is lost of the work of an agent on a task, or null when it can be begun again. */
export function riskOf(project: string, who: Risk['who'], work: Forge): Risk | null {
  if (work.task === null) return null;
  // The script of the owner tests a release too, and one that fails has the release undone.
  const release = work.step === 'release' || work.step === 'trial';
  if (!release && work.step !== 'push') return null;
  return { project, who, task: work.task, what: release ? 'release' : 'push' };
}

/**
 * Ends the questions that stand open. macOS lets no app quit while one of its questions does, so
 * at a logout each ends, as if it was answered with its last button. Another app can call the
 * logout off, and GritShip goes on: so what is asked after it gets a signal of its own. With the
 * one that ended, a question would be answered before anybody sees it.
 */
export function endings() {
  let ending = new AbortController();
  return {
    /** What a question that is asked now ends with. */
    signal: () => ending.signal,
    now() {
      ending.abort();
      ending = new AbortController();
    },
  };
}

/** All that is lost when GritShip quits now, or when one project is removed: the releases first. */
export function risks(only?: string): Risk[] {
  return list()
    .filter(({ name }) => only === undefined || name === only)
    .flatMap(({ name }) => [
      riskOf(name, 'Forge', knownFor('forge', name)),
      riskOf(name, 'Beacon', knownFor('beacon', name)),
    ])
    .filter((one) => one !== null)
    .sort((a, b) => Number(b.what === 'release') - Number(a.what === 'release'));
}

const doing = ({ who, task, project, what }: Risk) =>
  what === 'release'
    ? `${who} is releasing the change of task ${task} in ${project}.`
    : `${who} is pushing the change of task ${task} in ${project} to GitHub.`;

const lost = ({ what }: Risk) =>
  what === 'release'
    ? 'If you quit now and the live site fails, GritShip does not undo the release.'
    : 'If you quit now, the push ends, and you have to start it again.';

/**
 * What the owner is asked before GritShip quits, or null when nothing is lost. Escape and the
 * return key keep GritShip open.
 */
export function question(all: readonly Risk[]) {
  const [first, ...rest] = all;
  if (!first) return null;
  return {
    type: 'warning' as const,
    message: [doing(first), ...rest.map(doing)].join('\n'),
    detail: [...new Set(all.map(lost))].join('\n'),
    buttons: ['Quit GritShip', 'Keep GritShip open'],
    defaultId: 1,
    cancelId: 1,
  };
}

/** Why a project is not removed now, or null when it can be. */
export function kept([first]: readonly Risk[]): string | null {
  return first ? `${doing(first)} Remove the project when that is done.` : null;
}
