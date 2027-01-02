// The short lines of the overview, of the changes and of the activity. Words only, so they can be
// tested without a window. The days are those of this Mac.
import type { Entry } from '../../shared/activity';
import type { AiState } from '../../shared/ai';
import type { Task, Worker } from '../../shared/board';
import type { End, Helm } from '../../shared/helm';
import { prerequisite } from '../../shared/initiative';
import { few, repairedAt } from '../../shared/repairs';
import { repairDependencies } from '../../shared/sentinel';
import type { Project } from '../../shared/project';
import type { Line } from './beaconing';
import { dayOf, failing, filed, PUSHED, runsOf, type Push, type Standing } from './counting';
import { working, type Facts, type Said, type State } from './desk';
import { currentLocale } from './locale';
import { nameOf } from './Parts';
import { clock, moment as scheduled, weekly } from './planning';
import { blocked, follows, promise, READING } from './reading';
import type { Place, Who } from './route';
import { failedFor, held, LIMIT, resting, UNTIL } from './steering';
import { again, isToday, numbered as named, result, soon, when } from './telling';

const form = (day: Date | number, how: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(currentLocale(), how).format(day);
const dated = (day: Date | number) => form(day, { day: 'numeric', month: 'long' });

/** The day under the title of the overview. */
export const today = (now = new Date()): string =>
  `${form(now, { weekday: 'long' })}, ${dated(now)}`;

/** From one day to another: "12 to 25 December", or "December 12 to December 25". */
export function span(from: number, to: number): string {
  const same = new Date(from).getMonth() === new Date(to).getMonth();
  // A number alone reads well only where the month comes after it.
  const short = same && /^\d/.test(dated(from));
  return `${short ? new Date(from).getDate() : dated(from)} to ${dated(to)}`;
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
  ['trial', 'a live check that did not run', 'live checks that did not run'],
  ['stopped', 'a stopped task', 'stopped tasks'],
] as const satisfies [Standing['kind'], string, string][];

const NONE = 'Nothing now';

/** What waits for the user, under its number: "A change, 2 questions and a failed check". */
export function summed(
  all: readonly Pick<Standing, 'kind'>[],
  { drafts = 0, asks = false, pulls = 0 }: { drafts?: number; asks?: boolean; pulls?: number } = {},
): string {
  const some = [
    ...KINDS.map(([kind, one, more]) => {
      const count = all.filter((stands) => stands.kind === kind).length;
      return { count, text: count === 1 ? one : `${count} ${more}` };
    }),
    { count: pulls, text: pulls === 1 ? 'a pull request' : `${pulls} pull requests` },
    { count: drafts, text: drafts === 1 ? 'a draft' : `${drafts} drafts` },
    { count: asks ? 1 : 0, text: 'Forge setup' },
  ].filter(({ count }) => count);
  const total = all.length + drafts + pulls + (asks ? 1 : 0);
  // More than three do not fit on one line.
  const said = some.length > 3 ? some.slice(0, 2) : some;
  const left = total - said.reduce((sum, { count }) => sum + count, 0);
  const text = joined([...said.map((one) => one.text), ...(left ? [`${left} more`] : [])]);
  return text ? text[0]?.toUpperCase() + text.slice(1) : NONE;
}

/** A short summary of what the team accomplished in the last 24 hours, or null when quiet. */
export function digest(log: readonly Entry[] | null, now = new Date()): string | null {
  const since = now.getTime() - 24 * 60 * 60 * 1000;
  const recent = (log ?? []).filter((entry) => Date.parse(entry.at) >= since);
  let prs = 0;
  let pushed = 0;
  let tasks = 0;
  let drafts = 0;
  let answers = 0;
  for (const entry of recent) {
    if (entry.did === 'ended') {
      if (entry.pull) prs++;
      else if (PUSHED.includes(entry.end)) pushed++;
    } else if (entry.did === 'ran' && entry.ran.ok) {
      tasks += entry.ran.added;
    } else if (entry.did === 'sought' && entry.ran.ok) {
      drafts += entry.ran.added;
    } else if (entry.did === 'answered' && !entry.asks) {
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
  if (forge.next === null) return 'No open task fits now';
  if (forge.again) return `Helm waits until ${clock(forge.again)}`;
  return `Task ${forge.next} is next`;
}

/** Tasks by their numbers, with the first ones named and the rest counted. */
export const numbered = (ids: readonly number[]): string => named(ids, 4);

/** The same due time and eligible work that Helm sees. A hold takes precedence
 * over the clock, even when the scan is already overdue. */
export function outlook(
  helm: Helm,
  tasks: readonly Task[],
  project: Project,
  ai: AiState,
  waits: readonly { task: Task; stands: Standing }[],
  now = new Date(),
) {
  const lines: { place: Place; text: string }[] = [];
  const agent = (who: Who, text: string) => lines.push({ place: { on: 'agent', who }, text });
  const { radar, discovery, forge, content, saves } = helm;
  const until = resting(helm);
  const stop = blocked(project, ai);
  if (!helm.on) agent('helm', 'Autopilot is paused.');
  else if (until) agent('helm', 'Quiet hours until ' + until + '.');
  else if (helm.strain) agent('helm', 'Helm waits ' + UNTIL[helm.strain] + '.');
  else if (saves)
    agent('helm', LIMIT + (saves.until ? ' to reset on ' + scheduled(saves.until) : '') + '.');
  else if (stop) agent('helm', stop);
  else {
    if (helm.waits.length)
      agent('helm', 'Helm will read your notes on ' + numbered(helm.waits) + '.');
    if (discovery?.pullsPaused !== undefined)
      lines.push({
        place: { on: 'pulls' },
        text: `Helm paused routine work with ${discovery.pullsPaused} open pull requests. It resumes when fewer than ten remain. Repairs, urgent work and your tasks can continue.`,
      });
    else if (discovery?.repairUntil)
      agent(
        'helm',
        'Helm paused routine code and content until ' +
          scheduled(discovery.repairUntil) +
          ' or until the shared repair lands or closes. Urgent work and your tasks can continue.',
      );
    if (project.repo) {
      for (const [who, worker, name, kind, count] of [
        ['forge', forge, 'Forge', 'code', discovery?.code],
        ['beacon', content, 'Beacon', 'content', discovery?.content],
      ] as const) {
        if (!worker) continue;
        if (!worker.on) {
          const off = who === 'forge' ? 'automatic coding' : 'automatic writing';
          if (count)
            agent(
              who,
              `${count} ${kind} ${count === 1 ? 'task is' : 'tasks are'} ready, but ${off} is off.`,
            );
          else if (worker.next !== null || who === 'forge')
            agent(who, `${name} is off for ${kind} tasks.`);
        } else if (worker.stopped) agent(who, `${name} stopped after ${helm.pace.tries} failures.`);
        else if (held(worker)) agent(who, `${name} is waiting for the weekly limit to reset.`);
        else if (worker.again) agent(who, `${name} can retry at ${clock(worker.again)}.`);
        else if (worker.next === null) {
          const paged = who === 'beacon' && discovery?.pagesPaused;
          if (!discovery?.repairUntil && discovery?.pullsPaused === undefined && !paged)
            agent(who, `${name} has no ready ${kind} tasks.`);
        } else
          lines.push({
            place: { on: 'task', id: worker.next },
            text: `${name} has task #${worker.next} next.`,
          });
      }
    }
    if (content?.on && discovery?.pagesPaused) {
      const { tasks: later, until } = discovery.pagesPaused;
      agent(
        'beacon',
        `Beacon began three new pages this week, the most for one week. ${later.length} more ${later.length === 1 ? 'waits' : 'wait'} until ${weekly(until)}.`,
      );
    }
    const { next } = radar;
    if (!radar.on) agent('radar', 'Automatic Radar scans are off.');
    else if (!next.ok)
      agent(
        'radar',
        next.why === 'full'
          ? 'Radar is waiting because the board is full.'
          : 'Radar stopped after repeated scans failed.',
      );
    else if (next.saves) agent('radar', 'Radar is waiting for the weekly limit to reset.');
    else {
      const at = next.at ? Date.parse(next.at) - now.getTime() : 0;
      const when =
        !next.at || at <= 0
          ? 'now'
          : at < 3_600_000
            ? soon(next.at, now).toLowerCase()
            : 'on ' + scheduled(next.at);
      const topic = discovery ? discovery.area + ' ' : '';
      const delay =
        discovery && discovery.misses >= 2
          ? ` Helm slowed down after ${discovery.misses} scans without ready work.`
          : '';
      agent('radar', `Radar’s next ${topic}scan is due ${when}.` + delay);
    }
  }
  const pulls = tasks.filter(
    (t) => !t.closed && t.forged?.ok && t.forged.opened?.ok && !t.forged.opened.end,
  );
  if (pulls.length) {
    const policy = helm.sentinel;
    const manual = pulls.filter(
      ({ forged }) =>
        !forged?.ok ||
        !forged.opened?.ok ||
        !forged.pushed?.ok ||
        forged.opened.routed !== forged.pushed.commit,
    ).length;
    let reason = '';
    if (policy?.mode === 'off') reason = 'Sentinel is off';
    else if (policy && !policy.github) reason = 'GitHub is off';
    else if (policy?.mode === 'review') reason = 'Review only';
    else if (policy?.mode === 'assisted') reason = 'You decide when to merge';
    else if (policy && !policy.requirePull) reason = 'PR routing is off';
    else if (policy && manual)
      reason = manual === 1 ? '1 needs manual review' : manual + ' need manual review';
    const count = pulls.length === 1 ? '1 open pull request' : pulls.length + ' open pull requests';
    lines.push({ place: { on: 'pulls' }, text: reason ? count + ' · ' + reason : count });
  }
  const latest = helm.sentinel?.latest;
  if (latest)
    lines.push({
      place: { on: 'pulls' },
      text: `Sentinel · PR #${latest.number} · ${scheduled(latest.at)} · ${latest.what}`,
    });
  const dependencies = repairDependencies(tasks, helm.sentinel?.work);
  for (const [script, affected] of dependencies.affected) {
    if (dependencies.causes.has(script)) continue;
    const repair = tasks.findLast((task) => task.repairs?.script === script);
    const base = repair?.repairs?.base;
    const fixed = base?.passed ? base.at : repair && repairedAt(repair);
    if (
      repair &&
      fixed &&
      affected.every(
        (t) =>
          t.forged?.ok &&
          t.forged.checks?.ran &&
          Date.parse(t.forged.checks.at) < Date.parse(fixed),
      )
    ) {
      const prs = affected.every((t) => t.forged?.ok && t.forged.opened?.ok);
      const item = prs ? 'PR' : 'task';
      const count =
        affected.length === 1
          ? '1 ' + item + ' still needs'
          : affected.length + ' ' + item + 's still need';
      lines.push({
        place: prs ? { on: 'pulls' } : { on: 'task', id: repair.id },
        text: base?.passed
          ? `The ${script} check passed on the default branch. ${count} rechecking.`
          : `Repair #${repair.id} passed the ${script} check. ${count} rechecking.`,
      });
      continue;
    }
    if (affected.length < 2) continue;
    const made = repair?.forged;
    const scripts = [script];
    for (const [other, direct] of dependencies.causes) if (direct === repair) scripts.push(other);
    let text =
      scripts.length > 1
        ? `The ${few(scripts)} checks share one failure on the base branch for ${affected.length} tasks.`
        : `The ${script} check fails on the base branch for ${affected.length} tasks.`;
    if (repair) {
      const status = repair.closed
        ? 'is closed'
        : repair.notes?.findLast((n) => n.by === 'helm')?.asks
          ? 'needs your answer'
          : made?.ok && made.opened?.ok && !made.opened.end
            ? 'is in PR #' + made.opened.number
            : made && !made.ok
              ? 'is blocked'
              : 'is on the board';
      text += ` Repair #${repair.id} ${status}.`;
    }
    lines.push({ place: { on: 'task', id: repair?.id ?? affected[0]!.id }, text });
  }
  for (const [kind, one, plural] of KINDS) {
    const matches = waits.filter(
      ({ task, stands }) => stands.kind === kind && !pulls.includes(task),
    );
    if (!matches.length) continue;
    const label = one.replace(/^a /, '');
    lines.push({
      place:
        matches.length === 1
          ? { on: 'task', id: matches[0]!.task.id }
          : { on: 'tasks', tab: 'waiting' },
      text: matches.length + ' ' + (matches.length === 1 ? label : plural),
    });
  }
  const waiting = tasks.find((t) => !t.closed && prerequisite(tasks, t.id) !== null);
  if (waiting) {
    const id = prerequisite(tasks, waiting.id)!;
    lines.push({
      place: { on: 'task', id },
      text: `Task #${waiting.id} needs verification of #${id}.`,
    });
  }
  return lines;
}

/** The changes that rest at one point, under their number. One alone is said in full. */
export function rests(all: readonly { task: Task; stands: Pick<Standing, 'kind'> }[]): string {
  const [first] = all;
  if (!first) return NONE;
  const { task, stands } = first;
  if (all.length === 1) {
    if (stands.kind === 'check') return `A check failed on task ${task.id}`;
    if (stands.kind === 'release') return `The release failed on task ${task.id}`;
    if (stands.kind === 'trial') return `The live check did not run on task ${task.id}`;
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
  return `${isToday(at, now) ? 'at' : 'on'} ${text}`;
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
  const [run] = runsOf(log, who, agents);
  if (who === 'beacon') {
    const ended = log.find((one) => one.did === 'ended' && one.who === 'beacon');
    if (ended?.did === 'ended' && (!run || ended.at > run.at)) {
      return `Worked on task ${ended.task} ${moment(ended.at, now)}`;
    }
  }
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
  if (typeof who === 'number') return works.own.some(({ id }) => id === who);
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
    case 'decided':
      return `PR #${entry.number} · ${entry.what}`;
    case 'note':
      return `Left a note for ${nameOf(entry.to)}.`;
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
  if (doing.read) return [plain(READING)];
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
  for (const entry of log ?? []) {
    for (const who of entry.did === 'note' ? [entry.who, entry.to] : [entry.who]) {
      if (typeof who === 'object' && !all.has(who.id)) all.set(who.id, who.name);
    }
  }
  return [...all].map(([id, name]) => ({ id, name }));
}
