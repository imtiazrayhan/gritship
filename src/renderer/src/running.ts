// What the screens of Radar, Forge and Beacon say in a few words beside a number or in a row, and
// all that the screen of Radar says of its runs. Words only, so they can be tested without a window.
import type { Checks, Task } from '../../shared/board';
import type { Helm } from '../../shared/helm';
import { turns, type Line, type Now as Beacons } from './beaconing';
import { checkGap, dayOf, failing, trialNotRun } from './counting';
import { called } from './owning';
import { held, outcome, pledge } from './planning';
import { lookedUp } from './serving';
import { failedFor, LIMIT } from './steering';

/** What the screen knows at the moment when it speaks of Radar. */
export interface Now extends Omit<Beacons, 'last' | 'topics' | 'limits' | 'radar'> {
  /** True while Beacon runs. */
  beacon: boolean;
  /** True when gh reads GitHub for a run. */
  github: boolean;
  /** True when GritShip measures the live page for a run. */
  speed: boolean;
}

/** Why Radar cannot run now, or null when it can. What does not pass by itself is named first. */
export function halt({ project, ai, board, beacon, signal, own, reading }: Now): string | null {
  const stop = held(project, ai, board);
  if (stop) return stop;
  if (beacon) return turns('Radar', 'Beacon');
  if (signal) return turns('Radar', 'Signal');
  if (own) return turns('Radar', called(own));
  return reading ? 'Radar waits while GritShip reads the project.' : null;
}

/**
 * What the screen says of Radar, line by line: how the last run ended and what was looked up for
 * it, what went wrong when it was asked to run, and then what a run would do or why none can begin.
 */
export function told(now: Now): Line[] {
  const { project, board, atWork, fault, github, speed } = now;
  const quiet = (text: string): Line => ({ text, problem: false });
  const broke: Line[] = fault ? [{ text: fault, problem: true }] : [];
  if (atWork) {
    return [
      quiet(
        'Radar is at work. This can take a few minutes. You can leave this screen, and the run goes on.',
      ),
      ...broke,
    ];
  }
  const { last } = board;
  return [
    last
      ? { text: outcome(last), problem: !last.ok }
      : quiet('Radar has not run for this project yet.'),
    ...lookedUp(last, 'Radar').map(quiet),
    ...broke,
    quiet(halt(now) ?? pledge(project, board.room, github, speed)),
  ];
}

/**
 * Parts what is said of an agent. In the open stands what the user has to know now: what goes on,
 * what failed and what is in the way of a run. Before the first run that is all of it, because
 * nobody was told yet what a run does and costs.
 */
export function parted(
  lines: readonly Line[],
  { ran, atWork, stop }: { ran: boolean; atWork: boolean; stop: string | null },
): { open: Line[]; more: Line[] } {
  const loud = ({ text, problem }: Line) => problem || atWork || !ran || text === stop;
  return { open: lines.filter(loud), more: lines.filter((one) => !loud(one)) };
}

/** Tasks by their numbers: "Task 17", "Tasks 15 and 16", "Tasks 1, 2 and 3 more". */
export function listed(ids: readonly number[]): string {
  const all = [...ids].sort((a, b) => a - b);
  if (all.length < 2) return all.length ? `Task ${all[0]}` : 'No task';
  if (all.length > 3) return `Tasks ${all[0]}, ${all[1]} and ${all.length - 2} more`;
  return `Tasks ${all.slice(0, -1).join(', ')} and ${all.at(-1)}`;
}

const ONLY_YOU = 'Only you start it';
const BY_HAND = 'Helm is off, so only you start it';

/** The current interval, including any slowdown after unproductive scans. */
export function starts({
  on,
  radar,
  pace,
  discovery,
}: Pick<Helm, 'on' | 'radar' | 'pace' | 'discovery'>): string {
  if (!radar.on) return ONLY_YOU;
  if (!on) return BY_HAND;
  if (!radar.next.ok && radar.next.why === 'stopped') return failedFor(pace);
  if (radar.next.ok && radar.next.saves) return LIMIT;
  if (discovery)
    return `${discovery.area} · Every ${discovery.hours === 1 ? 'hour' : discovery.hours + ' hours'}`;
  return `Helm starts it at least ${pace.stale === 24 ? 'once a day' : `every ${pace.stale} hours`}`;
}

/** When the next run of Beacon is. `upcoming` says it in full, also why none is due. */
export function nextOf(
  { on, beacon, pace }: Pick<Helm, 'on' | 'beacon' | 'pace'>,
  now = new Date(),
): string {
  if (!beacon.on) return ONLY_YOU;
  if (!on) return BY_HAND;
  if (!beacon.next.ok && beacon.next.why === 'stopped') return failedFor(pace);
  if (!beacon.next.ok) return 'No run is due now';
  if (beacon.next.saves) return LIMIT;
  const { at } = beacon.next;
  if (!at || Date.parse(at) <= now.getTime()) return 'Helm starts it at its next look';
  // A day on which the clocks change has 23 or 25 hours.
  const days = Math.round((dayOf(at) - dayOf(now)) / 86_400_000);
  if (days === 0) return 'The next one is today';
  return `The next one is ${days === 1 ? 'tomorrow' : `in ${days} days`}`;
}

/** How the checks ended on a change, for a column, and whether that needs a look. */
export function passed(checks: Checks | undefined): [text: string, wrong: boolean] {
  if (!checks) return ['Not run', false];
  // A repo without a check is no fault. Any other reason is.
  if (!checks.ran) return checks.why === 'none' ? ['None', false] : ['Not run', true];
  const failed = checks.steps.find((step) => !step.ok && !step.alone)?.name;
  if (failed) return [`${failed.charAt(0).toUpperCase()}${failed.slice(1)} failed`, true];
  const gap = checkGap(checks);
  if (gap) return [gap, true];
  // A check that fails without the change too is no fault of the change, and is not counted.
  const passed = checks.steps.filter((step) => step.ok).length;
  return [
    passed === checks.steps.length
      ? `${passed} passed`
      : `${passed} of ${checks.steps.length} passed`,
    false,
  ];
}

/** On which tasks the work of Forge stopped, and how many of them the screen of the changes does not have. */
export function stopped(tasks: readonly Pick<Task, 'id' | 'forged'>[]): string {
  const [one, ...rest] = tasks;
  if (!one) return 'No work of Forge stopped';
  if (rest.length) {
    const left = tasks.filter(({ forged }) => !forged?.ok).length;
    const many = left === tasks.length ? 'each' : left === 1 ? 'one' : left;
    return `${listed(tasks.map(({ id }) => id))}${left ? `, ${many} without a change` : ''}`;
  }
  if (!one.forged?.ok) return `Forge left no change for task ${one.id}`;
  if (failing(one.forged.checks)) return `A check failed on task ${one.id}`;
  if (one.forged.released?.ok && trialNotRun(one.forged.released))
    return `The live check did not run on task ${one.id}`;
  return `The release failed on task ${one.id}`;
}
