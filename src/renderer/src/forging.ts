// What the screen of one project says about Forge, the agent that changes code. Words only, so
// they can be tested without a window.
import type { Filed, Forged, Task } from '../../shared/board';
import type { Patch, Unstarted } from '../../shared/forge';
import type { Project } from '../../shared/project';
import { moment } from './planning';
import { trouble } from './reading';

/** True for a task that Forge can be asked to do. */
export function able(task: Pick<Task, 'auto' | 'closed'>, project: Pick<Project, 'repo'>): boolean {
  return task.auto && !task.closed && project.repo !== null;
}

/** What the button of Forge says. `at` is the number of the task that Forge works on, or null. */
export function offer(task: Pick<Task, 'id' | 'forged'>, at: number | null): string {
  if (at === task.id) return 'Forge is at work…';
  return task.forged?.ok ? 'Have Forge start again' : 'Have Forge do this';
}

/** What Forge does, said before the user starts it. `again` is true when the task has a change. */
export function pledge(again: boolean): string {
  const what =
    'Forge fetches the newest state of the repo and has an AI change the code for this task, in a folder and on a branch of its own. The AI reads the task and what is written under it. It runs no command of the repo, and nothing is committed or pushed. The work is on your AI plan and can take a few minutes.';
  return again ? `${what} The change that is there now is replaced.` : what;
}

/** Why Forge did not begin. */
export function refusal(why: Unstarted, detail: string | null): string {
  switch (why) {
    case 'unknown':
    case 'ai':
    case 'fetch':
    case 'failed':
      // A reading fails in the same ways, and says so in the same words.
      return trouble(why, detail);
    case 'gone':
      return 'This task is not on the board any more.';
    case 'repo':
      return 'This project has no repo, so there is no code that Forge could change.';
    case 'closed':
      return 'This task is closed. Open it again, and Forge can work on it.';
    case 'owner':
      return 'This task is not marked as one that Forge could do alone.';
    case 'busy':
      return `Forge works on ${detail ? `task ${detail}` : 'another task'} of this project now. It does one task at a time.`;
  }
}

const quoted = (detail: string | null) => (detail ? `: "${detail}"` : '');

/** How the work of Forge on a task ended. `zone` is the time zone of the date: the Mac's own without it. */
export function outcome(did: Forged, zone?: string): string {
  const when = moment(did.at, zone);
  if (did.ok) {
    const all = did.files.length + did.more;
    const tool = did.by === 'agy' ? 'Gemini, through agy' : 'Claude Code';
    return `Forge changed ${all === 1 ? 'one file' : `${all} files`} on ${when}, with ${tool}. The change is on the branch ${did.branch}, in the folder ${did.folder}. It is not committed and not pushed.`;
  }
  switch (did.why) {
    case 'blocked':
      return `Forge left the code as it is, on ${when}. Its reason is under this task.`;
    case 'empty':
      return `Forge worked on this task on ${when}, and no file of the repo was changed.`;
    case 'unsafe':
      return `Forge worked on this task on ${when}. Its AI left "${did.detail ?? '.git'}" in the folder, which can make git run a program. GritShip removed the change.`;
    case 'later':
      return `No AI could do the work of Forge on ${when}${quoted(did.detail)}. Try again later.`;
    case 'failed':
      return `Forge could not finish its work on ${when}${quoted(did.detail)}. Try again.`;
  }
}

/** The lines that were added to a file and taken out of it, as its row says. */
export function tally(file: Filed): string {
  return file.added === null || file.removed === null
    ? 'not text'
    : `+${file.added} −${file.removed}`;
}

/** The changed files that the list does not name. */
export function rest(more: number): string {
  return more === 1
    ? 'One more file was changed. The list does not name it.'
    : `${more} more files were changed. The list does not name them.`;
}

const seen = (letter: string) => `\\u{${(letter.codePointAt(0) ?? 0).toString(16)}}`;

/**
 * The path of a file with every letter in sight. A name comes from the AI, and a letter that
 * cannot be seen can turn the others around, so that one name reads as another.
 */
export function named(path: string): string {
  return path.replace(/[\p{Cc}\p{Cf}]/gu, seen);
}

/** The text of a change with every letter in sight. Its tabs and its line ends stay. */
export function plain(text: string): string {
  return text.replace(/(?![\n\t]|\r\n)[\p{Cc}\p{Cf}]/gu, seen);
}

/** What is said under the changes to a file, or null when they are shown whole. */
export function shown(patch: Patch): string | null {
  if (!patch.ok) {
    return patch.why === 'gone'
      ? 'This change is not in its folder any more. Discard it, or have Forge start again.'
      : `git could not show this change${quoted(patch.detail)}.`;
  }
  if (patch.cut) return 'This is the start of the change. The file in the folder holds all of it.';
  return patch.text ? null : 'git shows no change to this file now.';
}
