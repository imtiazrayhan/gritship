// What the agents did in a project, the newest first: the log, and beside it what the records of
// the agents say that is not in the log. So a project from before the log shows what it has, and a
// run whose line was lost, because the app was closed between two writes, comes back.
//
// The records say less than the log. Only what they are sure of is told from them.
import path from 'node:path';
import type { Ended, Entry, Finder, Gave } from '../../shared/activity';
import type { Author, Forged, Ran, Task, Worker } from '../../shared/board';
import type { Sought } from '../../shared/signal';
import { known as agentsOf } from './agents';
import { history } from './agentNotes';
import { isRecord } from './ask';
import { known as beaconOf } from './beacon';
import { known as boardOf, NAMED, ranOf } from './board';
import { ended } from './forge';
import { ENDS, pastOf } from './helm';
import { doerOf, EACH, kept, load } from './log';
import { find, line } from './profile';
import { projectsRoot } from './project';
import { decisions } from './sentinelState';
import { dayOf, known as signalOf, soughtOf } from './signal';

/** The number of a pull request becomes part of a web address, so only a plain one is kept. */
const isId = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;

function authorOf(value: unknown): Author | null {
  if (!isRecord(value)) return null;
  const name = line(value['name'], NAMED);
  return isId(value['id']) && name ? { id: value['id'], name } : null;
}

const finderOf = (value: unknown): Finder | null =>
  value === 'radar' || value === 'beacon' ? value : authorOf(value);

// A run says when it ended, so the date of its line is the one of the run.
const ranBy = (who: Finder, ran: Ran): Entry => ({ did: 'ran', who, at: ran.at, ran });
const soughtBy = (ran: Sought): Entry => ({ did: 'sought', who: 'signal', at: ran.at, ran });

const workerOf = (value: unknown): Worker | null =>
  value === 'forge' || value === 'beacon' ? value : null;

/** One line of the file, or null. The file can be changed by hand, so it is read like the answer of a model. */
function entryOf(value: { at: string; who: unknown } & Record<string, unknown>): Entry | null {
  const { did, who, at, task } = value;
  if (did === 'ran') {
    const finder = finderOf(who);
    const ran = ranOf(value['ran']);
    return finder && ran ? ranBy(finder, ran) : null;
  }
  if (did === 'sought') {
    const ran = soughtOf(value['ran']);
    return who === 'signal' && ran ? soughtBy(ran) : null;
  }
  if (!isId(task)) return null;
  if (did === 'began') {
    const worker = workerOf(who);
    return worker ? { did, who: worker, at, task } : null;
  }
  if (did === 'ended') {
    const worker = workerOf(who);
    const end = ENDS.find((one) => one === value['end']);
    if (!worker || !end) return null;
    const { pull } = value;
    const failed = line(value['failed'], 80) || null;
    return { did, who: worker, at, task, end, failed, pull: isId(pull) ? pull : null };
  }
  if (did === 'answered') {
    const { asks, changed } = value;
    if (who !== 'helm' || typeof asks !== 'boolean') return null;
    return { did, who, at, task, asks, changed: typeof changed === 'boolean' ? changed : null };
  }
  return null;
}

/** What Helm gave Forge or Beacon. helm.json holds as many of them as the log shows of one agent, or more. */
function gave(starts: ReturnType<typeof pastOf>['starts'], to?: Worker): Gave[] {
  const count = new Map<number, number>();
  return starts.map(({ task, at }) => {
    const day = dayOf(new Date(at));
    const nth = (count.get(day) ?? 0) + 1;
    count.set(day, nth);
    return { did: 'gave', who: 'helm', ...(to === 'beacon' ? { to } : {}), at, task, nth };
  });
}

/**
 * How the work of Forge ended that is older than the log, as far as the task can tell. Since then
 * the owner can have pushed the change, or run its checks again, and the task does not say who did.
 * A pull request and a release are never the owner's: with one of them Forge pushed the change by
 * itself. Without one, all that is sure is that Forge changed the code and the change waited.
 */
function endedBefore(task: number, did: Forged): Ended {
  const last = did.ok ? (did.opened ?? did.released) : did;
  const how = ended(task, did, (last ?? did).at);
  return { ...how, end: last ? how.end : 'waits', failed: null };
}

/** What the tasks say that the log does not: the answers of Helm under them, and the older work of Forge. */
function told(tasks: readonly Task[], log: readonly Entry[]): Entry[] {
  /** True when the log saw this work begin, or end. Then it says how the work went, also when the app was closed meanwhile. */
  const seen = (task: number, at: number) =>
    log.some(
      (one) =>
        (one.did === 'began' && one.task === task && Date.parse(one.at) <= at) ||
        // The log dates the end of work later than the task dates the change.
        (one.did === 'ended' && one.task === task && Date.parse(one.at) >= at),
    );
  return tasks.flatMap(({ id, notes = [], forged }): Entry[] => [
    ...notes
      .filter((note) => note.by === 'helm')
      .map(({ at, asks = false }): Entry => ({
        did: 'answered',
        who: 'helm',
        at,
        task: id,
        asks,
        changed: null,
      })),
    ...(forged && !seen(id, Date.parse(forged.at)) ? [endedBefore(id, forged)] : []),
  ]);
}

/** A PR can have several different decisions in the same millisecond. */
const keyOf = (entry: Entry) =>
  [
    doerOf(entry.who),
    entry.did,
    entry.did === 'gave' ? (entry.to ?? 'forge') : '',
    entry.at,
    'task' in entry ? entry.task : '',
    entry.did === 'decided' ? `${entry.number}|${entry.what}` : '',
  ].join('|');

/** What the agents did in a project, the newest first. It asks no AI and writes nothing. */
export function known(name: unknown, root = projectsRoot): Entry[] {
  const project = find(name, root);
  if (!project) return [];
  const folder = path.join(root, project.name);
  const log = load(folder)
    .map(entryOf)
    .filter((entry) => entry !== null);
  const board = boardOf(project.name, root);
  const { rounds, starts, contentStarts } = pastOf(folder);

  const runs = (who: Finder, ...all: (Ran | null)[]) =>
    all.filter((ran) => ran !== null).map((ran) => ranBy(who, ran));
  const entries: Entry[] = [
    // First, because of two lines that are the same the first one stays, and the log knows more.
    ...log,
    // Each round of Helm holds the runs that it started, so a project from before the log has a few.
    ...runs('radar', board.last, ...rounds.map((round) => round.radar)),
    ...runs('beacon', beaconOf(project.name, root).last, ...rounds.map((round) => round.beacon)),
    ...[signalOf(project.name, root).last, ...rounds.map((round) => round.signal)]
      .filter((ran) => ran !== null)
      .map(soughtBy),
    // A round names an agent of the owner and not its number, so only the last run is sure here.
    ...agentsOf(project.name, root).agents.flatMap(({ id, name: called, last }) =>
      runs({ id, name: called }, last),
    ),
    ...told(board.tasks, log),
    ...gave(starts),
    ...gave(contentStarts, 'beacon'),
    ...decisions(folder, project.repo, EACH).map((item): Entry => ({
      did: 'decided',
      who: 'sentinel',
      ...item,
    })),
  ];
  // The numbers begin anew when the owner deletes board.json. What is older than the task that has
  // the number now was done for another task.
  const added = new Map(board.tasks.map((task) => [task.id, Date.parse(task.added)]));
  const once = new Map<string, Entry>();
  for (const entry of entries) {
    if ('task' in entry && Date.parse(entry.at) < (added.get(entry.task) ?? 0)) continue;
    const key = keyOf(entry);
    if (!once.has(key)) once.set(key, entry);
  }
  return kept([...once.values(), ...history(folder)]);
}
