// The short lines of the overview, of the changes and of the activity. Words only, so they can be
// tested without a window. The days are those of this Mac.
import type { Entry } from '../../shared/activity';
import type { AiState } from '../../shared/ai';
import type { Task, Worker } from '../../shared/board';
import type { End, Helm } from '../../shared/helm';
import type { Project } from '../../shared/project';
import type { Line } from './beaconing';
import { dayOf, failing, filed, runsOf, type Push, type Standing } from './counting';
import { working, type Facts, type Said, type State } from './desk';
import { currentLocale } from './locale';
import { clock } from './planning';
import { blocked, follows, promise } from './reading';
import { whoIs, type Who } from './route';
import { failedFor, held, LIMIT, resting, UNTIL } from './steering';
import { again, numbered as named, result, soon, when } from './telling';

const form = (day: Date | number, how: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(currentLocale(), how).format(day);
const dated = (day: Date | number) => form(day, { day: 'numeric', month: 'long' });

/** The day under the title of the overview. */
export const today = (now = new Date()): string =>
  `${form(now, { weekday: 'long' })}, ${dated(now)}`;

/** From one day to another: "12 to 25 December". */
export function span(from: number, to: number): string {
  const same = new Date(from).getMonth() === new Date(to).getMonth();
  return `${same ? new Date(from).getDate() : dated(from)} to ${dated(to)}`;
}

/** The chart of the pushes for a user who does not see it. */
export function charted(days: readonly { day: number; count: number }[]): string {
  const all = days.reduce((sum, { count }) => sum + count, 0);
  const each = days
    .filter(({ count }) => count)
    .map(({ day, count }) => `${count} on ${dated(day)}`)
    .join(', ');
  const over = span(days[0]?.day ?? 0, days.at(-1)?.day ?? 0);
  return `${all === 1 ? '1 change' : `${all} changes`} pushed from ${over}: ${each}`;
}

/** Things in a row: "a", "a and b", "a, b and c". */
export const joined = (all: readonly string[]) =>
  all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`;

/** Each thing that a task can wait with, alone and as many, in the order in which it is said. */
const KINDS = [
  ['change', 'a change', 'changes'],
  ['question', 'a question', 'questions'],
  ['approval', 'a proposal', 'proposals'],
  ['owner', 'a P1 for you', 'P1s for you'],
  ['check', 'a failed check', 'failed checks'],
  ['release', 'a failed release', 'failed releases'],
  ['stopped', 'a stopped task', 'stopped tasks'],
] as const satisfies [Standing['kind'], string, string][];

const NONE = 'Nothing now';

/** What waits for the user, under its number: "A change, 2 questions and a failed check". */
export function summed(
  all: readonly Pick<Standing, 'kind'>[],
  extra: { drafts?: number; asks?: boolean } = {},
): string {
  const some = [
    ...KINDS.map(([kind, one, more]) => {
      const count = all.filter((stands) => stands.kind === kind).length;
      return { count, text: count === 1 ? one : `${count} ${more}` };
    }),
    ...(extra.drafts
      ? [
          {
            count: extra.drafts,
            text: extra.drafts === 1 ? 'a draft' : `${extra.drafts} drafts`,
          },
        ]
      : []),
    ...(extra.asks ? [{ count: 1, text: 'Forge setup' }] : []),
  ].filter(({ count }) => count);
  const total = all.length + (extra.drafts ?? 0) + (extra.asks ? 1 : 0);
  // More than three do not fit on one line.
  const said = some.length > 3 ? some.slice(0, 2) : some;
  const left = total - said.reduce((sum, { count }) => sum + count, 0);
  const text = joined([...said.map((one) => one.text), ...(left ? [`${left} more`] : [])]);
  return text ? text[0]?.toUpperCase() + text.slice(1) : NONE;
}

/** A short summary of what the team accomplished in the last 24 hours, or null when quiet. */
export function digest(log: readonly Entry[] | null, now = new Date()): string | null {
  if (!log?.length) return null;
  const since = now.getTime() - 24 * 60 * 60 * 1000;
  const recent = log.filter((entry) => Date.parse(entry.at) >= since);
  if (!recent.length) return null;
  let prs = 0;
  let pushed = 0;
  let tasks = 0;
  let drafts = 0;
  let answers = 0;
  for (const entry of recent) {
    if (entry.did === 'ended') {
      if (entry.pull) prs++;
      else if (entry.end === 'pushed' || entry.end === 'released') pushed++;
    } else if (entry.did === 'ran' && entry.ran.ok) {
      tasks += entry.ran.added;
    } else if (entry.did === 'sought' && entry.ran.ok) {
      drafts += entry.ran.added;
    } else if (entry.did === 'answered') {
      answers++;
    }
  }
  const parts = [
    ...(prs ? [prs === 1 ? '1 pull request opened' : `${prs} pull requests opened`] : []),
    ...(pushed ? [pushed === 1 ? '1 change pushed' : `${pushed} changes pushed`] : []),
    ...(tasks ? [tasks === 1 ? '1 task found' : `${tasks} tasks found`] : []),
    ...(drafts
      ? [drafts === 1 ? '1 outreach draft written' : `${drafts} outreach drafts written`]
      : []),
    ...(answers ? [answers === 1 ? '1 comment answered' : `${answers} comments answered`] : []),
  ];
  return parts.length ? `Last 24 hours: ${joined(parts)}.` : null;
}

/** How many of the open tasks are from today. */
export function adds(tasks: readonly Task[], now = new Date()): string {
  const count = tasks.filter(({ closed, added }) => !closed && dayOf(added) === dayOf(now)).length;
  return `${count || 'None'} added today`;
}

/** What became of the changes that were pushed this week. */
export function landing(
  week: readonly Push[],
  tasks: readonly Task[],
  log: readonly Entry[] | null,
): string {
  if (!week.length) return 'None since Monday';
  const ways = week.map(({ task, day }) => {
    const ends = (log ?? []).flatMap((one) =>
      one.did === 'ended' && one.task === task && dayOf(one.at) === day ? [one] : [],
    );
    const did = tasks.find(({ id }) => id === task)?.forged;
    // A push with the button is only on the task, and so is what followed from it.
    const made = did?.ok && !ends.length ? did : null;
    if (made?.released?.ok || ends.some(({ end }) => /^(released|broke|failing)$/.test(end))) {
      return 'released';
    }
    return made?.opened?.ok || ends.some(({ pull }) => pull !== null) ? 'pulled' : null;
  });
  const pulled = ways.filter((way) => way === 'pulled').length;
  const released = ways.filter((way) => way === 'released').length;
  if (pulled === week.length)
    return pulled === 1 ? 'With a pull request' : 'Each with a pull request';
  const said = [
    ...(pulled ? [`${pulled} with a pull request`] : []),
    ...(released ? [`${released} released`] : []),
  ];
  return said.join(', ') || 'No pull request';
}

/** What Helm does next with Forge today, under the number of the tasks that it gave. */
export function gives({ on, forge, pace }: Pick<Helm, 'on' | 'forge' | 'pace'>): string {
  if (!on) return 'Helm is off';
  if (!forge.on) return 'Helm gives Forge no tasks';
  if (forge.stopped) return failedFor(pace);
  if (held(forge)) return LIMIT;
  const left = pace.day - forge.today;
  if (left < 1) return 'No more today';
  if (forge.next === null) return 'No open task fits now';
  if (forge.again) return `Helm waits until ${clock(forge.again)}`;
  return `Helm gives ${left === 1 ? 'one' : left} more`;
}

/** Tasks by their numbers, with the first ones named and the rest counted. */
export const numbered = (ids: readonly number[]): string => named(ids, 4);

/** The changes that rest at one point, under their number. One alone is said in full. */
export function rests(all: readonly { task: Task; stands: Pick<Standing, 'kind'> }[]): string {
  const [first] = all;
  if (!first) return NONE;
  const { task, stands } = first;
  if (all.length === 1) {
    if (stands.kind === 'check') return `A check failed on task ${task.id}`;
    if (stands.kind === 'release') return `The release failed on task ${task.id}`;
    if (stands.kind === 'question') return `A question on task ${task.id}`;
    if (task.forged?.ok && task.forged.opened?.ok) {
      return `Pull request ${task.forged.opened.number}`;
    }
  }
  return numbered(all.map((one) => one.task.id)).replace(/^t/, 'T');
}

/** The second line of a task that waits: its number, and what its badge does not say. */
export function about({ id, forged }: Task): string {
  if (!forged?.ok) return `Task ${id}`;
  const { checks, opened } = forged;
  if (checks?.ran && failing(checks)) {
    return `Task ${id}, the check "${checks.steps.find(({ ok, alone }) => !ok && !alone)?.name}"`;
  }
  return opened?.ok ? `Task ${id}, pull request ${opened.number}` : `Task ${id}`;
}

/** When something was, inside a sentence. */
function moment(at: string, now: Date): string {
  const text = when(at, now);
  if (text === 'Yesterday') return 'yesterday';
  return `${/^\d\d:/.test(text) ? 'at' : 'on'} ${text}`;
}

/** What an agent does now, or did last. Empty until the app said it. */
export function lately(
  who: Who,
  { facts, doing }: State,
  { repo }: Project,
  now = new Date(),
): string {
  const { helm, forge, agents, log } = facts;
  if (who === 'helm') {
    if (!helm) return '';
    if (helm.busy || doing.helm === 'look') return 'Looks at the tasks now';
    if (!helm.on) return 'Off';
    if (helm.saves) {
      const { until } = helm.saves;
      return `Waits for the weekly limit${until ? ` until ${again(until, now)}` : ''}`;
    }
    const rest = resting(helm);
    if (rest) return `Quiet hours until ${rest}`;
    if (helm.strain) return `Waits ${UNTIL[helm.strain]}`;
    const next = soon(helm.looks, now);
    return helm.looks ? `Looks again ${next[0]?.toLowerCase()}${next.slice(1)}` : 'On';
  }
  if (who === 'forge') {
    if (!repo) return 'No repo to work on';
    if (forge.task !== null) return `Task ${forge.task}`;
    if (!log) return '';
    const last = log.find((one) => one.did === 'ended' && one.who === 'forge');
    return last?.did === 'ended'
      ? `Worked on task ${last.task} ${moment(last.at, now)}`
      : 'Did no work yet';
  }
  if (who === 'beacon' && facts.beacon?.work?.task != null) {
    return `Task ${facts.beacon.work.task}`;
  }
  if (!log) return '';
  if (who === 'beacon') {
    const [run] = runsOf(log, who, agents);
    const ended = log.find((one) => one.did === 'ended' && one.who === 'beacon');
    if (ended?.did === 'ended' && (!run || ended.at > run.at)) {
      return `Worked on task ${ended.task} ${moment(ended.at, now)}`;
    }
  }
  const [run] = runsOf(log, who, agents);
  if (!run) return 'Did not run yet';
  const did = !run.ran.ok
    ? 'Failed'
    : run.ran.added
      ? `${run.did === 'ran' ? 'Added' : 'Wrote'} ${result(run)}`
      : `Found ${result(run).toLowerCase()}`;
  return `${did} ${moment(run.at, now)}`;
}

/** True while an agent works. */
export function atWork(who: Who, state: State): boolean {
  const works = working(state);
  if (typeof who === 'number') return works.own?.id === who;
  if (who === 'forge') return works.forge !== null;
  if (who === 'beacon') return works.beacon || works.beaconWork !== null;
  return works[who];
}

/**
 * When Forge or Beacon began the work on a task that goes on, as the log has it. Undefined for
 * checks that run again and for a push, which are no work of an agent.
 */
export function began(who: Worker, task: number, log: Facts['log']): string | undefined {
  const last = log?.find((one) => (one.did === 'began' || one.did === 'ended') && one.who === who);
  return last?.did === 'began' && last.task === task ? last.at : undefined;
}

/** When the work began that an agent does now, for the clock on its screen. */
export function since(who: Who, { facts }: State): string | undefined {
  const { board, beacon, signal, agents, forge, log } = facts;
  if (typeof who === 'number') return agents?.agents.find(({ id }) => id === who)?.since;
  if (who === 'radar') return board?.since;
  if (who === 'signal') return signal?.since;
  if (who === 'forge') return forge.task === null ? undefined : began(who, forge.task, log);
  if (who !== 'beacon') return undefined;
  const task = beacon?.work?.task;
  return beacon?.since ?? (task ? began(who, task, log) : undefined);
}

/** How the work of Forge on a task ended, in a few words. */
const ENDS: Record<End, (task: string) => string> = {
  waits: (task) => `Changed the code for ${task}.`,
  pushed: (task) => `Pushed ${task}.`,
  unreleased: (task) => `Pushed ${task} and did not release it.`,
  released: (task) => `Released ${task}.`,
  broke: (task) => `Released ${task}, and the live page stopped answering.`,
  failing: (task) => `Released ${task}, and your script failed.`,
  blocked: (task) => `Left the code as it is for ${task}.`,
  empty: (task) => `Changed no file for ${task}.`,
  unsafe: (task) => `Made an unsafe change for ${task}, which was removed.`,
  later: (task) => `Found no AI for ${task}.`,
  failed: (task) => `Could not finish ${task}.`,
};

/** A line of the log in short, for a narrow list. It names its task, because no column does. */
export function brief(entry: Entry, { board }: Pick<Facts, 'board'>): string {
  switch (entry.did) {
    case 'ran':
    case 'sought': {
      if (!entry.ran.ok) return 'The run failed.';
      const { added } = entry.ran;
      if (!added) return entry.did === 'ran' ? 'Found nothing new.' : 'Found nobody new.';
      if (entry.did === 'sought') return `Wrote ${result(entry)}.`;
      const ids = filed(board?.tasks ?? [], entry).map(({ id }) => id);
      return `Added ${ids.length === added ? numbered(ids) : result(entry)}.`;
    }
    case 'began':
      return `Started task ${entry.task}.`;
    case 'gave':
      return `Gave ${entry.to === 'beacon' ? 'Beacon' : 'Forge'} task ${entry.task}.`;
    case 'answered':
      return entry.asks
        ? `Asked you about task ${entry.task}.`
        : `Answered you on task ${entry.task}.`;
    case 'ended':
      if (entry.end === 'waits' && entry.failed) return `Stopped on task ${entry.task}.`;
      if (entry.end === 'pushed' && entry.pull) return `Opened pull request ${entry.pull}.`;
      if (entry.who === 'beacon') {
        if (entry.end === 'waits') return `Changed the content for task ${entry.task}.`;
        if (entry.end === 'blocked') return `Left the files as they are for task ${entry.task}.`;
      }
      return ENDS[entry.end](`task ${entry.task}`);
  }
}

/** Said on the overview of a project that no AI has read. */
export function unread(project: Project, ai: AiState, { facts, doing, said }: State): Line[] {
  const plain = (text: string) => ({ text, problem: false });
  if (doing.read) {
    return [
      plain(
        'Reading the project. This can take a few minutes. You can leave this screen, and the reading goes on.',
      ),
    ];
  }
  const stop = blocked(project, ai);
  // The app gave the same reason for a reading that it could not begin.
  if (stop && said.read && stop.startsWith(said.read)) return [{ text: stop, problem: true }];
  return [
    ...(said.read ? [{ text: said.read, problem: true }] : []),
    plain(stop ?? promise(project, false)),
    ...(facts.profile?.starts ? [plain(follows(project))] : []),
  ];
}

/** The part of the facts that is missing when nothing could be asked at a spot. */
const PARTS = { radar: 'board', log: 'log' } as const satisfies Partial<
  Record<keyof Said, keyof Facts>
>;

/** Why the app could not say what these parts of a screen show. Each reason is said once. */
export function faults({ facts, said }: State, spots: readonly (keyof typeof PARTS)[]): Line[] {
  const why = spots.flatMap((spot) => (facts[PARTS[spot]] ? [] : (said[spot] ?? [])));
  return [...new Set(why)].map((text) => ({ text, problem: true }));
}

/** Said in place of the log. `name` is the agent whose lines are asked for, or null for all. */
export const narrowed = (name: string | null): string =>
  `${name ?? 'The agents'} did nothing in this project yet.`;

/** The agents of the user that the log or the project knows, by their numbers and newest names. */
export function owns({
  agents,
  log,
}: Pick<Facts, 'agents' | 'log'>): { id: number; name: string }[] {
  const all = new Map<number, string>();
  for (const { id, name } of agents?.agents ?? []) all.set(id, name);
  // One that was removed keeps its lines, the newest of them with its last name.
  for (const { who } of log ?? []) {
    if (typeof who === 'object' && !all.has(whoIs(who) as number)) all.set(who.id, who.name);
  }
  return [...all].map(([id, name]) => ({ id, name }));
}
