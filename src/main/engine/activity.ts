// What the agents did in a project, the newest first: the log, and beside it what the records of
// the agents say that is not in the log. So a project from before the log shows what it has, and a
// line that was lost, because the app was closed between two writes, comes back.
import path from 'node:path';
import type { Entry, Finder, Gave } from '../../shared/activity';
import type { Author, Board } from '../../shared/board';
import { known as agentsOf } from './agents';
import { isRecord } from './ask';
import { known as beaconOf } from './beacon';
import { isDate, known as boardOf, NAMED, ranOf } from './board';
import { ended, known as forgeOf } from './forge';
import { ENDS, known as helmOf, startsOf } from './helm';
import { doerOf, kept, load } from './log';
import { find, line } from './profile';
import { projectsRoot } from './project';
import { dayOf, known as signalOf, soughtOf } from './signal';

const isId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

function authorOf(value: unknown): Author | null {
  if (!isRecord(value)) return null;
  const name = line(value['name'], NAMED);
  return isId(value['id']) && name ? { id: value['id'], name } : null;
}

const finderOf = (value: unknown): Finder | null =>
  value === 'radar' || value === 'beacon' ? value : authorOf(value);

/** One line of the file, or null. The file can be changed by hand, so it is read like the answer of a model. */
function entryOf(value: unknown): Entry | null {
  if (!isRecord(value) || !isDate(value['at'])) return null;
  const { did, at, task } = value;
  if (did === 'ran') {
    const who = finderOf(value['who']);
    const ran = ranOf(value['ran']);
    // The run says when it ended. So the two dates cannot differ.
    return who && ran ? { did, who, at: ran.at, ran } : null;
  }
  if (did === 'sought') {
    const ran = soughtOf(value['ran']);
    return ran ? { did, who: 'signal', at: ran.at, ran } : null;
  }
  if (!isId(task)) return null;
  if (did === 'began') return { did, who: 'forge', at, task };
  if (did === 'ended') {
    const end = ENDS.find((one) => one === value['end']);
    const { pull } = value;
    if (!end) return null;
    const failed = line(value['failed'], 80) || null;
    return { did, who: 'forge', at, task, end, failed, pull: isId(pull) ? pull : null };
  }
  if (did === 'answered') {
    const { changed } = value;
    return {
      did,
      who: 'helm',
      at,
      task,
      asks: value['asks'] === true,
      changed: typeof changed === 'boolean' ? changed : null,
    };
  }
  return null;
}

/** What Helm gave Forge. helm.json holds every one of them, because the limit of a day rests on that. */
function gave(folder: string): Gave[] {
  const count = new Map<number, number>();
  return startsOf(folder).map(({ task, at }) => {
    const day = dayOf(new Date(at));
    const nth = (count.get(day) ?? 0) + 1;
    count.set(day, nth);
    return { did: 'gave', who: 'helm', at, task, nth };
  });
}

/** What the tasks say: the answers of Helm under them, and what Forge did last for each. */
function told({ tasks }: Board, busy: number | null): Entry[] {
  return tasks.flatMap((task): Entry[] => [
    ...(task.notes ?? []).flatMap((note): Entry[] =>
      note.by === 'helm'
        ? [
            {
              did: 'answered',
              who: 'helm',
              at: note.at,
              task: task.id,
              asks: note.asks === true,
              changed: null,
            },
          ]
        : [],
    ),
    // While Forge works, the task holds what it did so far, and that is no end.
    ...(task.forged && task.id !== busy ? [ended(task.id, task.forged, task.forged.at)] : []),
  ]);
}

/** What makes two lines the same: who did it, what, when, and for which task. */
const keyOf = (entry: Entry) =>
  [doerOf(entry.who), entry.did, entry.at, 'task' in entry ? entry.task : ''].join('|');

/** What the agents did in a project, the newest first. It asks no AI and writes nothing. */
export function known(name: unknown, root = projectsRoot): Entry[] {
  const project = find(name, root);
  if (!project) return [];
  const folder = path.join(root, project.name);
  const board = boardOf(project.name, root);
  const { last: seen } = beaconOf(project.name, root);
  const { last: sought } = signalOf(project.name, root);
  const { rounds } = helmOf(project.name, root);
  const log = load(folder)
    .map(entryOf)
    .filter((entry) => entry !== null);

  const ran = (who: Finder, last: Board['last']): Entry[] =>
    last ? [{ did: 'ran', who, at: last.at, ran: last }] : [];
  const records: Entry[] = [
    ...ran('radar', board.last),
    ...ran('beacon', seen),
    ...(sought ? [{ did: 'sought', who: 'signal', at: sought.at, ran: sought } as const] : []),
    ...agentsOf(project.name, root).agents.flatMap(({ id, name: called, last }) =>
      ran({ id, name: called }, last),
    ),
    // Each round of Helm holds the runs that it started, so a project from before the log has a few.
    ...rounds.flatMap((round): Entry[] => [
      ...ran('radar', round.radar),
      ...ran('beacon', round.beacon),
      ...(round.signal
        ? [{ did: 'sought', who: 'signal', at: round.signal.at, ran: round.signal } as const]
        : []),
    ]),
    ...told(board, forgeOf(project.name, root).task),
  ];

  const have = new Set(log.map(keyOf));
  const more = records.filter((entry) => {
    // The end of work is dated by its end in the log, and by its last change of code on the task.
    const there =
      entry.did === 'ended' &&
      log.some((one) => one.did === 'ended' && one.task === entry.task && one.at >= entry.at);
    if (there || have.has(keyOf(entry))) return false;
    have.add(keyOf(entry));
    return true;
  });
  return kept([...log, ...more, ...gave(folder)]);
}
