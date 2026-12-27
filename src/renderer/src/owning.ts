// What the screen of one project says about the agents of the user's own: what such an agent can
// do, how its last run ended, and why something that the user asked for was not done. Words only,
// so they can be tested without a window.
import type { Agent, Limits, Often, Source, Unkept } from '../../shared/agents';
import type { AiState } from '../../shared/ai';
import type { Board, Ran, Unrun } from '../../shared/board';
import type { Project } from '../../shared/project';
import type { Line } from './beaconing';
import { count, moment, outcome as radars, reason as why } from './planning';
import { blocked, trouble } from './reading';
import { lookedUp } from './serving';

/** The name of an agent of the user in a sentence. The user wrote it, so it can be several words. */
export const called = (name: string): string => `"${name}"`;

/** What such an agent can do and what it cannot, in paragraphs. It is said before the user adds the first one. */
export function intro(project: Project): string[] {
  const reads = project.repo
    ? 'the newest state of the repo'
    : 'pages of this website, and of no other site';
  const plan = project.repo ? 'AI' : 'Claude';
  return [
    `An agent of your own has a name and an assignment, and you write both. In a run, an AI reads what Beacon reads: ${reads}. It does what the assignment asks for, and adds what it finds to the list of tasks, under the name of the agent.`,
    `That is all that it can do, whatever the assignment says. It changes nothing and it sends nothing. It looks nothing up outside the product.${
      project.repo
        ? ' Where GitHub is switched on, you can have GritShip give it what gh reads there about the repo.'
        : ''
    } Where Gmail is switched on, you can have GritShip give it the newest mails that name the product. It cannot open your mail itself, and it does not get your visitor numbers.`,
    `Each run works on your ${plan} plan and can take a few minutes.`,
  ];
}

/** The same in short, said above the list. */
export const ABOUT =
  'Each of these agents reads the product, does the assignment that you wrote, and adds tasks under its name. It changes nothing and it sends nothing.';

/** The same in one line, under the name of an agent on its own screen. */
export const DOES = 'Does your assignment and adds what it finds as tasks. It changes nothing.';

/** What an agent gets of a service, in one line under its switch. READS in serving.ts says all of it. */
export const GETS: Record<Source, string> = {
  github: 'Before each run it gets the failed runs, the Dependabot alerts and the newest issues.',
  gmail: 'Before each run it gets the newest mails that name the product.',
};

/** How often Helm starts an agent, as the user chooses it. */
export const OFTEN: Record<Often, string> = {
  never: 'Never',
  day: 'Once a day',
  week: 'Once a week',
};

/** Who starts the runs of an agent, in a few words. `on` is how the switch of Helm stands. */
export function paced(often: Often, on: boolean): string {
  if (often === 'never') return 'Only you start it';
  return on ? `Helm starts it ${OFTEN[often].toLowerCase()}` : 'Helm is off, so only you start it';
}

/** Tasks by their numbers, in a few words. The numbers that would not fit are counted. */
export function tasked(ids: readonly number[]): string {
  if (!ids.length) return 'No open task';
  if (ids.length === 1) return `Task ${ids[0]}`;
  const named = ids.length > 3 ? ids.slice(0, 2) : ids.slice(0, -1);
  const rest = ids.length > 3 ? `${ids.length - 2} more` : ids.at(-1);
  return `Tasks ${named.join(', ')} and ${rest}`;
}

/** Names in a row: "Radar, Beacon or Signal". */
export const either = (names: readonly string[]) =>
  names.join(', ').replace(/, (?=[^,]*$)/, ' or ');

/** The agents that Helm gives tasks: Forge, and Beacon for content. Empty when it gives none. */
export const given = (gives: boolean, writes: boolean) =>
  either([...(gives ? ['Forge'] : []), ...(writes ? ['Beacon'] : [])]);

/**
 * By which rule Helm starts these agents. `gives` is true when Helm gives Forge tasks, and `writes`
 * when it gives Beacon content tasks.
 */
export function rule(gives: boolean, writes: boolean): string {
  const said =
    'For each agent you choose whether Helm starts it. Helm does that only while it is on. A run is due one day or one week after the last one, and when the agent never ran. When a run that Helm started fails, Helm starts it again a few times before the run counts.';
  const takers = given(gives, writes);
  return takers
    ? `${said} Helm gives ${takers} tasks too, so ${takers} can begin on a task of such an agent before you read it.`
    : said;
}

/** Said of an agent that Helm never starts. */
export const BY_HAND = 'Helm does not start this agent. It runs when you press its button.';

/** What the two fields take, said beside them. */
export const hints = ({ name, assignment }: Limits) => ({
  name: `${name.least} to ${name.most} letters. The tasks of the agent are shown under this name.`,
  assignment: `${assignment.least} to ${assignment.most} letters. Say what to read, and what is worth a task.`,
});

/** Said in place of the form when the project has as many agents as it may have. */
export const full = ({ agents }: Limits): string =>
  `A project has at most ${agents} agents of your own. Remove one, and you can add another.`;

/** Said when the record cannot be read. */
export const BROKEN =
  'GritShip cannot use the file agents.json in the folder of this project, because something in it is not as GritShip writes it. The file holds the assignments of your agents. So GritShip does not write over it, and none of them runs. Correct the file or move it away.';

/** Why something that the user asked for was not done with an agent. */
export function refusal(because: Unkept, detail: string | null, limits: Limits): string {
  const { name, assignment } = limits;
  switch (because) {
    case 'unknown':
    case 'failed':
      return trouble(because, detail);
    case 'unreadable':
      return BROKEN;
    case 'gone':
      return 'This agent is not in the file agents.json any more.';
    case 'busy':
      return 'This agent is at work. You can change it or remove it when its run is over.';
    case 'many':
      return full(limits);
    case 'name':
      return `A name has ${name.least} to ${name.most} letters, on one line. Write another name.`;
    case 'ours':
      return `${detail ?? 'This'} is the name of an agent of GritShip. Give yours another name.`;
    case 'taken':
      return `You have an agent with ${detail ? `the name ${called(detail)}` : 'this name'} already. Write another name.`;
    case 'assignment':
      return detail === null
        ? 'The assignment holds a hidden character that GritShip does not keep. Write it as plain text.'
        : `An assignment has ${assignment.least} to ${assignment.most} letters, and this one has ${detail}. Say what the agent is to read, and what is worth a task.`;
  }
}

/** What the screen knows at the moment when it says whether one of these agents can run. */
export interface Now {
  project: Project;
  ai: AiState;
  board: Board;
  /** The agent of GritShip that is at work, or null. */
  other: string | null;
  /** The agent of the user that is at work, by its name, or null. */
  own: string | null;
  /** True while GritShip reads the project. */
  reading: boolean;
}

/** Why none of these agents can run now, or null when each can. What does not pass by itself is named first. */
export function halt({ project, ai, board, other, own, reading }: Now): string | null {
  // They read the project as Radar does, so the same things stand in their way.
  const unread = blocked(project, ai);
  if (unread) return unread;
  if (board.room === 0) {
    const open = board.tasks.filter((task) => !task.closed).length;
    return `The board is full: it holds ${open} open tasks. Close some, and your agents can add more.`;
  }
  const spares = 'one run at a time spares your AI plan.';
  if (own) return `Your other agents wait while ${called(own)} is at work: ${spares}`;
  if (other) return `Your agents wait while ${other} is at work: ${spares}`;
  return reading ? 'Your agents wait while GritShip reads the project.' : null;
}

/**
 * What is said above everything else on the screen of an agent: what went wrong, and why no run of
 * it can begin. The one that is at work waits for nothing.
 */
export function halted({
  now,
  atWork,
  fault,
}: {
  now: Now | null;
  atWork: boolean;
  fault: string | null;
}): Line[] {
  const stop = now && !atWork ? halt(now) : null;
  return [
    ...(fault ? [{ text: fault, problem: true }] : []),
    ...(stop ? [{ text: stop, problem: false }] : []),
  ];
}

/** What a run does, said before the user starts one. `room` is the number of tasks that it may add. */
export function pledge(project: Project, room: number): string {
  const most = `adds at most ${count(room)} to the list`;
  return project.repo
    ? `A run fetches the newest state of the repo, has an AI read it, and ${most}. It changes no file and runs no command of the repo. It works on your AI plan and can take a few minutes.`
    : `A run has Claude Code read pages of this website, and of no other site, and ${most}. It works on your Claude plan and can take a few minutes.`;
}

/** What the button of an agent says. */
export const offer = (atWork: boolean): string => (atWork ? 'It is at work…' : 'Run it now');

/** Why a run of an agent of the user added nothing. */
export function reason(because: Unrun, detail: string | null): string {
  if (because === 'unread') {
    return 'GritShip has not read this project yet. Have it read first: your agents work from what GritShip understood.';
  }
  if (because === 'full') {
    return detail
      ? `The board is full with ${detail} open tasks. Close some, and your agents can add more.`
      : 'The board is full. Close some tasks, and your agents can add more.';
  }
  // A run of Radar fails in the same ways, and its other sentences do not name it.
  return why(because, detail);
}

/** How the last run of an agent of the user ended. */
export function outcome(last: Ran, zone?: string): string {
  // What is said of a run of Radar that went well names no agent.
  if (last.ok) return radars(last, zone);
  return `The run of ${moment(last.at, zone)} added no task. ${reason(last.why, last.detail)}`;
}

/** Where one agent stands: at work, how its last run ended, or that it never ran. */
export function stands({ last }: Pick<Agent, 'last'>, atWork: boolean, zone?: string): Line {
  if (atWork) {
    return {
      text: 'This agent is at work. This can take a few minutes. You can leave this screen, and the run goes on.',
      problem: false,
    };
  }
  return last
    ? { text: outcome(last, zone), problem: !last.ok }
    : { text: 'This agent has not run yet.', problem: false };
}

/**
 * What there is to say of the runs of one agent, line by line, as the others say it of Radar and
 * Beacon: how the last one ended, what GritShip looked up for it, what went wrong when the app was
 * asked, and then what a run does or why none can begin now.
 */
export function told(
  {
    agent,
    now,
    atWork,
    fault,
  }: { agent: Pick<Agent, 'last'>; now: Now | null; atWork: boolean; fault: string | null },
  zone?: string,
): Line[] {
  const quiet = (text: string): Line => ({ text, problem: false });
  const ready = now && !atWork && !halt(now);
  return [
    stands(agent, atWork, zone),
    ...(atWork ? [] : lookedUp(agent.last, 'This agent').map(quiet)),
    ...halted({ now, atWork, fault }),
    ...(ready ? [quiet(pledge(now.project, now.board.room))] : []),
  ];
}
