// What the screen of one project says about its tasks, about a run of Radar, the agent that
// finds the work, and about what the user does with a task. Words only, so they can be tested
// without a window.
import { labels } from '../../shared/autonomy';
import type { Doer } from '../../shared/activity';
import type { Agent } from '../../shared/agents';
import type { AiState } from '../../shared/ai';
import type {
  Board,
  Closed,
  Listed,
  Priority,
  Ran,
  Task,
  TaskKind,
  Unanswered,
  Unchanged,
  Unlisted,
  Unrun,
  Worker,
} from '../../shared/board';
import type { Project } from '../../shared/project';
import { foreign } from '../../shared/strangers';
import { dated } from './adding';
import { currentLocale, useSystemClock } from './locale';
import { toolName, blocked, trouble } from './reading';
import type { TASKS } from './route';

/** A number of tasks in words. */
export const count = (tasks: number) =>
  tasks === 0 ? 'no task' : tasks === 1 ? 'one task' : `${tasks} tasks`;

/** Why Radar cannot run now, or null when it can. */
export function held(project: Project, ai: AiState, board: Board): string | null {
  // The agent reads the project as the first reading did, so the same things stand in its way.
  const unread = blocked(project, ai);
  if (unread) return unread;
  if (board.room === 0) {
    const open = board.tasks.filter((task) => !task.closed).length;
    return `The board is full: it holds ${open} open tasks. Close some, and Radar can add more.`;
  }
  return null;
}

/**
 * What a run does, said before the user starts one. `room` is the number of tasks that it may
 * add. `github` is true when the user switched GitHub on, and `speed` when GritShip measures the
 * live page for the run.
 */
export function pledge(project: Project, room: number, github = false, speed = false): string {
  const most = `at most ${count(room)}`;
  const more = github ? ' On GitHub, gh reads the failed runs and open Dependabot alerts.' : '';
  const page = speed ? ' GritShip also loads the live page once to measure speed.' : '';
  return project.repo
    ? `Radar fetches the latest code for AI review and adds ${most}. It edits no files and runs no repo commands. GritShip checks lockfile packages with the registry for known vulnerabilities.${more}${page} This can take a few minutes on your AI plan.`
    : `Claude Code reads only this website. Radar adds ${most}.${page} This can take a few minutes on your Claude plan.`;
}

/** Why a run added nothing. */
export function reason(why: Unrun, detail: string | null): string {
  switch (why) {
    case 'unknown':
    case 'ai':
    case 'web':
    case 'fetch':
    case 'failed':
      // The first reading fails in the same ways, and says so in the same words.
      return trouble(why, detail);
    case 'unread':
      return 'GritShip has not read this project yet. Have it read first: Radar works from what GritShip understood.';
    case 'full':
      return detail
        ? `The board is full with ${detail} open tasks. Close some, and Radar can add more.`
        : 'The board is full. Close some tasks, and Radar can add more.';
    case 'later':
      return `No AI could do the run now${detail ? `: "${detail}"` : ''}. Try again later.`;
  }
}

/** The time of the day of a moment. `zone` is its time zone: the Mac's own without it. */
export function clock(at: string, zone?: string): string {
  return new Intl.DateTimeFormat(currentLocale(), {
    hour: useSystemClock() ? 'numeric' : '2-digit',
    minute: '2-digit',
    ...(useSystemClock() ? {} : { hourCycle: 'h23' }),
    timeZone: zone,
  }).format(new Date(at));
}

/** The name of the day of a moment. `zone` is as for `clock`. */
export const weekday = (at: string, zone?: string): string =>
  new Intl.DateTimeFormat(currentLocale(), { weekday: 'long', timeZone: zone }).format(
    new Date(at),
  );

/** A moment within the next seven days: "Monday at 09:00". */
export const weekly = (at: string, zone?: string): string =>
  `${weekday(at, zone)} at ${clock(at, zone)}`;

/** A time of the day that is written as "07:00", in the form of the other times. */
export const hour = (time: string): string => clock(`2026-01-01T${time}:00.000Z`, 'UTC');

/** A moment as the screen shows it. `zone` is its time zone: the Mac's own without it. */
export function moment(at: string, zone?: string): string {
  return `${dated(at, zone)} at ${clock(at, zone)}`;
}

/** How the last run of Radar ended. */
export function outcome(last: Ran, zone?: string): string {
  const when = moment(last.at, zone);
  if (!last.ok) return `The run of ${when} added no task. ${reason(last.why, last.detail)}`;
  const tool = toolName(last.by);
  // The summary is the AI's own sentence, so it is shown as a quote.
  const words = last.summary ? ` It said: "${last.summary}"` : '';
  return `${tool} did the last run, on ${when}, and added ${count(last.added)}.${words}`;
}

/** What Radar got to know of security faults in the packages of a repo, or why it got no list. */
export function advised(list: Listed): string {
  if (list.ok) {
    if (list.got + list.more === 0) {
      return 'The package registry knows no security fault in the packages of the lockfile.';
    }
    const many = (n: number) => (n === 1 ? 'one security advisory' : `${n} security advisories`);
    const rest = list.more ? ` The tool named ${list.more} more, which Radar did not get.` : '';
    return `Radar got ${many(list.got)} about the packages of the lockfile.${rest}`;
  }
  const tool = list.tool ?? 'The tool of the project';
  const why: Record<Exclude<Unanswered, 'signin' | 'access' | 'off'>, string> &
    Partial<Record<Unlisted, string>> = {
    lockfile: 'The repo has no lockfile of npm, pnpm, yarn or bun.',
    tools: list.tool
      ? `The project installs its packages with ${tool}, and GritShip found no ${tool} on this Mac.`
      : 'GritShip found no node and npm on this Mac.',
    broken: `${tool} stopped before it asked the package registry. The lockfile or a setting of the repo can be the reason.`,
    offline: `${tool} could not reach the package registry.`,
    late: `${tool} did not finish within a minute.`,
    refused: `${tool} asked the package registry and got no list back.`,
    unreadable: `GritShip could not read a list in what ${tool} printed.`,
    failed: 'GritShip could not run the look-up.',
  };
  // The registry asks for no sign-in, so one of those reasons, or one of the mail, can only be in a
  // file that was changed by hand.
  return `Radar got no list of security advisories. ${why[list.why] ?? why.failed}`;
}

/** A priority in words. */
export function rank(priority: Priority): string {
  return { p1: 'Broken or unsafe', p2: 'Improvement', p3: 'Nice to have' }[priority];
}

/**
 * Whether a task is content work (Beacon) or code work (Forge). Mirrors `kindOf` in the engine so
 * tasks saved before `kind` existed still route Beacon page proposals to Beacon.
 */
export function kindOf(task: Pick<Task, 'kind' | 'agent' | 'outside'>): TaskKind {
  if (task.kind === 'content' || task.kind === 'code') return task.kind;
  if (task.agent === 'growth' && task.outside !== undefined) return 'content';
  return 'code';
}

/** The agent that works on a task: Beacon for content tasks, Forge for code tasks. */
export const workerOf = (task: Pick<Task, 'kind' | 'agent' | 'outside'>): Worker =>
  kindOf(task) === 'content' ? 'beacon' : 'forge';

/**
 * The agent that goes on with a task. A change stays with the one that made it, also when its task
 * became one for the other. The engine has the same rule. Forge writes no name into its changes.
 */
export const makerOf = (task: Pick<Task, 'kind' | 'agent' | 'outside' | 'forged'>): Worker =>
  task.forged?.worker ?? (task.forged?.ok ? 'forge' : workerOf(task));

/** A missed start leaves the proposal waiting for the same one-time decision. */
export function needsApproval(
  task: Pick<Task, 'forged' | 'approval'> & Parameters<typeof foreign>[0],
) {
  const { outside, forged, approval } = task;
  return (
    !!(approval || (outside?.able && foreign(task))) &&
    (!forged || (!forged.ok && forged.why === 'later'))
  );
}

/** Who a task waits for. */
export function doer(
  task: Pick<Task, 'auto' | 'by' | 'outside' | 'kind' | 'agent' | 'approval' | 'area'>,
): string {
  if (task.approval)
    return task.area
      ? labels[task.area] + ' · You chose to approve this work first.'
      : 'Unclassified work needs your approval.';
  const agent = workerOf(task) === 'beacon' ? 'Beacon' : 'Forge';
  if (task.outside && !foreign(task))
    return 'Beacon proposed this page after a search of the web. Helm starts Beacon on it without asking you, and begins at most three new pages in one week.';
  if (task.outside) {
    const read =
      'The agent that filed it had read texts that anybody can write, such as issues or mail.';
    return task.outside.able
      ? `This task uses outside input, such as web pages, issues or email. Helm never starts ${agent} on it automatically.`
      : `This one needs you. ${read}`;
  }
  // Nobody has judged a task of the user until Helm looked, so it says where it came from.
  if (task.by === 'you') {
    return task.auto ? `You added this task. ${agent} could do it alone.` : 'You added this task.';
  }
  return task.auto ? `${agent} could do this alone.` : 'This one needs you.';
}

/**
 * True for a task that the last run added. `last` is the last run of Radar, `beacon` that of
 * Beacon, and `own` are the agents of the user's own with theirs: a task is measured by the run
 * of the agent that filed it.
 */
export function fresh(
  task: Pick<Task, 'added' | 'agent'>,
  last: Ran | null,
  beacon: Ran | null = null,
  own: readonly Pick<Agent, 'id' | 'last'>[] = [],
): boolean {
  const { agent } = task;
  const ran = !agent
    ? last
    : agent === 'growth'
      ? beacon
      : own.find((one) => one.id === agent.id)?.last;
  return ran?.ok === true && task.added === ran.at;
}

/** The tasks in the order shown: the most important first, and the newest first among equals. */
export function ordered(tasks: readonly Task[]): Task[] {
  return [...tasks].sort((a, b) => a.priority.localeCompare(b.priority) || b.id - a.id);
}

/** The open tasks in the order shown, and the closed ones apart, the last closed first. */
export function split(tasks: readonly Task[]): { open: Task[]; closed: Task[] } {
  const at = (task: Task) => task.closed?.at ?? '';
  return {
    open: ordered(tasks.filter((task) => !task.closed)),
    closed: tasks.filter((task) => task.closed).sort((a, b) => at(b).localeCompare(at(a))),
  };
}

/** A way to close a task, as its button and its label say it. */
export function verdict(as: Closed['as']): string {
  return as === 'done' ? 'Done' : 'Not wanted';
}

/** How a task was closed, and when. It names nobody: Helm closes a task too, when the user asks it to. */
export function ending(closed: Closed, zone?: string): string {
  const when = moment(closed.at, zone);
  return closed.as === 'done'
    ? `Closed as done on ${when}.`
    : `Closed as not wanted on ${when}. Radar, Beacon and your own agents do not file it again.`;
}

/** The number of closed tasks, as the row says that holds them. */
export function tally(closed: number): string {
  return closed === 1 ? 'One closed task' : `${closed} closed tasks`;
}

/** Why a change of the user was not made. */
export function refusal(why: Unchanged, detail: string | null): string {
  switch (why) {
    case 'unknown':
    case 'failed':
      return trouble(why, detail);
    case 'unreadable':
      return 'The file board.json in the folder of this project cannot be read, so nothing was changed. Correct the file or move it away, then try again.';
    case 'gone':
      return 'This task is not on the board any more.';
    case 'empty':
      return 'Write a few words first.';
    case 'many':
      return detail
        ? `This task has ${detail} comments, and it takes no more.`
        : 'This task takes no more comments.';
  }
}

/** A text of a task as the paragraphs that it has. */
export function paragraphs(text: string): string[] {
  return text
    .split('\n')
    .map((part) => part.trim())
    .filter(Boolean);
}

/** What stands under the title of the list: how many tasks are open, and how many the board takes. */
export function load(open: number, takes: number): string {
  if (open > takes) return `${open} open tasks.`;
  return `${open} of ${takes} tasks open`;
}

/** What a view of the list says when it has no task. */
export function bare(tab: (typeof TASKS)[number]): string {
  return {
    open: 'No open tasks. Choose Add task to get started.',
    waiting: 'No tasks need your input.',
    closed: 'Closed tasks will appear here.',
  }[tab];
}

/**
 * Who filed a task. `tasks` are all of the board: a part of a task that Helm split has no mark of
 * its own, but it was added at the moment of the answer that Helm wrote under the one it split.
 * A task about a check that fails without any change comes from the work of Forge.
 */
export function filer(
  { by, agent, added, repairs }: Pick<Task, 'by' | 'agent' | 'added' | 'repairs'>,
  tasks: readonly Pick<Task, 'notes'>[],
): Doer | 'you' {
  if (by === 'you') return 'you';
  if (repairs) return 'forge';
  if (agent) return agent === 'growth' ? 'beacon' : agent;
  const split = tasks.some(({ notes }) =>
    notes?.some((note) => note.by === 'helm' && note.at === added),
  );
  return split ? 'helm' : 'radar';
}

/** What stands under the title of one task. `from` is the name of who filed it, or `you`. */
export function headed({ id, priority }: Pick<Task, 'id' | 'priority'>, from: string): string {
  return `Task ${id}. ${rank(priority)}. From ${from}.`;
}

/**
 * What else there is to say of how a task stands, in a word or two, beside its badge: how it was
 * closed, that it waits for a look of Helm, or that the last run added it.
 */
export function aside(
  { closed }: Pick<Task, 'closed'>,
  waits: boolean,
  isNew: boolean,
): string | null {
  if (closed) return verdict(closed.as);
  if (waits) return 'Waits for Helm';
  return isNew ? 'New' : null;
}

/**
 * Why something was not done with a task. Forge can fail to begin after the user left the screen of
 * its task, so another screen names it. `on` is the task on the screen, or null.
 */
export function refused({ at, text }: { at: number | null; text: string }, on: number | null) {
  return at === null || at === on ? text : `Task ${at}. ${text}`;
}
