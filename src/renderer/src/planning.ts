// What the screen of one project says about its tasks and about a run of the Board agent.
// Words only, so they can be tested without a window.
import type { AiState } from '../../shared/ai';
import type { Board, Priority, Ran, Task, Unrun } from '../../shared/board';
import type { Project } from '../../shared/project';
import { blocked, trouble } from './reading';

const count = (tasks: number) =>
  tasks === 0 ? 'no task' : tasks === 1 ? 'one task' : `${tasks} tasks`;

/** Why the Board agent cannot run now, or null when it can. */
export function held(project: Project, ai: AiState, board: Board): string | null {
  // The agent reads the project as the first reading did, so the same things stand in its way.
  const unread = blocked(project, ai);
  if (unread) return unread;
  if (board.room === 0) {
    return `The board is full: it holds ${count(board.tasks.length)}, and a task cannot be closed yet. The Board agent adds no more.`;
  }
  return null;
}

/** What a run does, said before the user starts one. `room` is the number of tasks that it may add. */
export function pledge(project: Project, room: number): string {
  const most = `at most ${count(room)}`;
  return project.repo
    ? `The Board agent fetches the newest state of the repo, has an AI read it, and adds ${most} to the list. It changes no file and runs no command of the repo. A run works on your AI plan and can take a few minutes.`
    : `The Board agent has Claude Code read pages of this website, and of no other site, and adds ${most} to the list. A run works on your Claude plan and can take a few minutes.`;
}

/** Why a run added nothing. */
function reason(why: Unrun, detail: string | null): string {
  switch (why) {
    case 'unknown':
    case 'ai':
    case 'web':
    case 'fetch':
    case 'failed':
      // The first reading fails in the same ways, and says so in the same words.
      return trouble(why, detail);
    case 'unread':
      return 'GritShip has not read this project yet. Have it read first: the Board agent works from what GritShip understood.';
    case 'full':
      return `The board is full${detail ? ` with ${detail} tasks` : ''}, and a task cannot be closed yet.`;
    case 'later':
      return `No AI could do the run now${detail ? `: "${detail}"` : ''}. Try again later.`;
  }
}

/** A moment as the screen shows it. `zone` is its time zone: the Mac's own without it. */
function moment(at: string, zone?: string): string {
  const date = new Date(at);
  const day = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: zone,
  }).format(date);
  const time = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: zone,
  }).format(date);
  return `${day} at ${time}`;
}

/** How the last run of the Board agent ended. */
export function outcome(last: Ran, zone?: string): string {
  const when = moment(last.at, zone);
  if (!last.ok) return `The run of ${when} added no task. ${reason(last.why, last.detail)}`;
  const tool = last.by === 'agy' ? 'Gemini, through agy,' : 'Claude Code';
  // The summary is the AI's own sentence, so it is shown as a quote.
  const words = last.summary ? ` It said: "${last.summary}"` : '';
  return `${tool} did the last run, on ${when}, and added ${count(last.added)}.${words}`;
}

/** A priority in words. */
export function rank(priority: Priority): string {
  return { p1: 'Broken or unsafe', p2: 'Improvement', p3: 'Nice to have' }[priority];
}

/** Who a task waits for. */
export function doer(task: Pick<Task, 'auto'>): string {
  return task.auto ? 'A coder agent could do this alone.' : 'This one needs you.';
}

/** True for a task that the last run added. */
export function fresh(task: Pick<Task, 'added'>, last: Ran | null): boolean {
  return last?.ok === true && task.added === last.at;
}

/** The tasks in the order shown: the most important first, and the newest first among equals. */
export function ordered(tasks: readonly Task[]): Task[] {
  return [...tasks].sort((a, b) => a.priority.localeCompare(b.priority) || b.id - a.id);
}

/** A text of a task as the paragraphs that it has. */
export function paragraphs(text: string): string[] {
  return text
    .split('\n')
    .map((part) => part.trim())
    .filter(Boolean);
}
