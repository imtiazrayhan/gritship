// What the screen of one project says about Beacon, the agent that finds search improvements
// for pages that exist. Words only, so they can be tested without a window.
import type { AiState } from '../../shared/ai';
import type { Board, Ran, Task, Unrun } from '../../shared/board';
import type { Project } from '../../shared/project';
import { called } from './owning';
import { count, moment, reason as radars } from './planning';
import { blocked } from './reading';

/** What the screen knows at the moment when it speaks of Beacon. */
export interface Now {
  project: Project;
  ai: AiState;
  board: Board;
  /** How the last run of Beacon ended, or why it did not start. Null when Beacon never ran. */
  last: Ran | null;
  /** True while Beacon runs. */
  atWork: boolean;
  /** True while Radar runs. */
  radar: boolean;
  /** True while Signal runs. */
  signal: boolean;
  /** The agent of the user's own that runs, by its name, or null. */
  own: string | null;
  /** True while GritShip reads the project. */
  reading: boolean;
  /** What went wrong when the screen asked the app for a run, if anything did. */
  fault: string | null;
}

/** One line of what the screen says. `problem` is true for a line that tells of a fault. */
export interface Line {
  text: string;
  problem: boolean;
}

/** What the button of Beacon says. */
export function offer(atWork: boolean): string {
  return atWork ? 'Beacon is at work…' : 'Run Beacon now';
}

/**
 * What the pill says on a task that Beacon or an agent of the user's own filed: the name that the
 * agent had then. Null for a task of Radar, of Helm or of the user.
 */
export function mark({ agent }: Pick<Task, 'agent'>): string | null {
  if (!agent) return null;
  return agent === 'growth' ? 'Beacon' : agent.name;
}

/**
 * Why one of these agents waits for another. The screen starts one run at a time: two at once
 * would draw on the AI plan of the user in the same minutes.
 */
export function turns(waits: 'Radar' | 'Beacon' | 'Signal', works: string): string {
  return `${waits} waits while ${works} is at work: one run at a time spares your AI plan.`;
}

/** Why Beacon cannot run now, or null when it can. What does not pass by itself is named first. */
export function halt({
  project,
  ai,
  board,
  radar,
  signal,
  own,
  reading,
}: Pick<Now, 'project' | 'ai' | 'board' | 'radar' | 'signal' | 'own' | 'reading'>): string | null {
  // Beacon reads the project as Radar does, so the same things stand in its way.
  const unread = blocked(project, ai);
  if (unread) return unread;
  if (board.room === 0) {
    const open = board.tasks.filter((task) => !task.closed).length;
    return `The board is full: it holds ${open} open tasks. Close some, and Beacon can add more.`;
  }
  if (radar) return turns('Beacon', 'Radar');
  if (signal) return turns('Beacon', 'Signal');
  if (own) return turns('Beacon', called(own));
  // A reading replaces what the agents work from, so Beacon waits for it like Radar and Forge.
  return reading ? 'Beacon waits while GritShip reads the project.' : null;
}

/** What a run does, said before the user starts one. `room` is the number of tasks that it may add. */
export function pledge(project: Project, room: number): string {
  const most = `at most ${count(room)}`;
  const kind =
    room === 1
      ? 'a search improvement to a page that exists'
      : 'search improvements to pages that exist';
  return project.repo
    ? `Beacon fetches the newest state of the repo, has an AI read its pages, and adds ${most} to the list: ${kind}. It changes no file and runs no command of the repo, and it looks nothing up on the web. A run works on your AI plan and can take a few minutes.`
    : `Beacon has Claude Code read pages of this website, and of no other site, and adds ${most} to the list: ${kind}. A run works on your Claude plan and can take a few minutes.`;
}

/** Why a run of Beacon added nothing. */
export function reason(why: Unrun, detail: string | null): string {
  if (why === 'unread') {
    return 'GritShip has not read this project yet. Have it read first: Beacon works from what GritShip understood.';
  }
  if (why === 'full') {
    return detail
      ? `The board is full with ${detail} open tasks. Close some, and Beacon can add more.`
      : 'The board is full. Close some tasks, and Beacon can add more.';
  }
  // A run of Radar fails in the same ways, and its other sentences do not name it.
  return radars(why, detail);
}

/** How the last run of Beacon ended. */
export function outcome(last: Ran, zone?: string): string {
  const when = moment(last.at, zone);
  if (!last.ok) {
    return `The run of Beacon of ${when} added no task. ${reason(last.why, last.detail)}`;
  }
  const tool = last.by === 'agy' ? 'Gemini, through agy,' : 'Claude Code';
  // The summary is the AI's own sentence, so it is shown as a quote.
  const words = last.summary ? ` It said: "${last.summary}"` : '';
  return `${tool} did the last run of Beacon, on ${when}, and added ${count(last.added)}.${words}`;
}

/**
 * What the screen says of Beacon, line by line: where Beacon stands, what went wrong when it
 * was asked to run, and then what a run would do or why none can begin now.
 */
export function told(now: Now, zone?: string): Line[] {
  const said: Line[] = [];
  if (now.atWork) {
    said.push({
      text: 'Beacon is at work. This can take a few minutes. You can leave this screen, and the run goes on.',
      problem: false,
    });
  } else if (now.last) {
    said.push({ text: outcome(now.last, zone), problem: !now.last.ok });
  } else {
    said.push({ text: 'Beacon has not run for this project yet.', problem: false });
  }
  if (now.fault) said.push({ text: now.fault, problem: true });
  if (!now.atWork) {
    said.push({ text: halt(now) ?? pledge(now.project, now.board.room), problem: false });
  }
  return said;
}
