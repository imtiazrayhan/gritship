// What the screen of one project says about Helm, the agent that leads the others. Words only,
// so they can be tested without a window.
import type { Task } from '../../shared/board';
import type { Pace, Round } from '../../shared/helm';
import { count, reason } from './planning';

/** What Helm does, said under its name. */
export function duty(pace: Pace): string {
  return `Helm leads the other agents. It reads what you write under a task and the tasks that you add, does on the board what you ask for, and answers under the task. It has Radar run when the last run is ${pace.stale} hours old, or ${pace.quiet} hours old while fewer than ${pace.few} tasks are open. Helm changes only the board, and nothing of your product.`;
}

/** Whether Helm works by itself, and what that costs. */
export function rhythm(on: boolean, pace: Pace): string {
  return on
    ? `Helm is on. While GritShip is open, it looks at this project every ${pace.every} minutes. It asks an AI, on your AI plan, only when a task waits for it or a run of Radar is due.`
    : 'Helm is off. It looks at this project only when you have it look.';
}

/** How many tasks wait for Helm. */
export function queue(waits: number, pace: Pace): string {
  if (waits === 0) return 'No task waits for Helm.';
  if (waits === 1) return 'One task waits for Helm.';
  const all = `${waits} tasks wait for Helm.`;
  return waits > pace.once ? `${all} It deals with ${pace.once} of them in a round.` : all;
}

const quoted = (detail: string | null) => (detail ? `: "${detail}"` : '');

/** What Helm did in one round. */
export function told({ heard, radar }: Round): string {
  const said: string[] = [];
  if (heard?.ok) {
    const split = heard.added ? ` and added ${count(heard.added)} by a split` : '';
    const tool = heard.by === 'agy' ? 'Gemini, through agy' : 'Claude Code';
    said.push(`Helm answered under ${count(heard.settled)}${split}, with ${tool}.`);
  } else if (heard) {
    said.push(
      heard.why === 'later'
        ? `No AI could do the work of Helm now${quoted(heard.detail)}. The tasks wait on.`
        : `Helm could not deal with what you wrote${quoted(heard.detail)}. The tasks wait on.`,
    );
  }
  if (radar) {
    said.push(`${heard ? 'It' : 'Helm'} had Radar run.`);
    said.push(
      radar.ok
        ? `Radar added ${count(radar.added)}.`
        : `The run added no task. ${reason(radar.why, radar.detail)}`,
    );
  }
  return said.join(' ');
}

/** Said after a look that the user asked for, and in which Helm did nothing. */
export function idle(waits: number): string {
  return waits === 0
    ? 'Helm looked. No task waits for it, and it started no run of Radar.'
    : 'Helm looked and answered nothing this time. The tasks wait on.';
}

/** Said where a comment is written: who reads it, and when. */
export function hint(on: boolean): string {
  const reads = on
    ? 'Helm reads your comment in its next round, does on the board what it asks for, and answers here.'
    : 'Helm is off for this project. It reads your comment when you switch it on or have it look.';
  return `${reads} Forge reads it when you have it work on the task.`;
}

/**
 * What a task waits for: a look of Helm, or the user's answer to a question of Helm. Null when
 * it waits for neither. `waits` are the numbers of the tasks that Helm says wait for it.
 */
export function wait(
  task: Pick<Task, 'id' | 'notes'>,
  waits: readonly number[],
): 'helm' | 'you' | null {
  if (waits.includes(task.id)) return 'helm';
  // Only words of Helm have the mark: the app drops it from any other when it reads the board.
  return task.notes?.findLast((note) => note.by !== 'forge')?.asks ? 'you' : null;
}
