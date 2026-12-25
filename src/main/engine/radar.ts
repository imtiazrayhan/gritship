// Radar as the app has it run: with everything that GritShip looks up for it before a run. The
// page asks for a run, and so does Helm.
import type { Board } from '../../shared/board';
import { advisories } from './audit';
import { run, type Look } from './board';
import { alerts, runs } from './github';
import { speed, type Measure } from './pagespeed';
import type { Io } from './profile';

/**
 * What Radar gets from the tools on this Mac, in the order of its request. Nothing in it can be
 * written by a stranger: the tasks of Radar must stay able to be `auto`. So the issues of a repo and
 * the mail of the owner are not here. The speed of the live page comes after these.
 */
export const LOOKS: readonly Look[] = [advisories(), runs(), alerts()];

/** What a run of Radar can get beside what every run gets. */
interface Given {
  /**
   * What measures the live page. The app hands it in: it takes a window, and only the app can open
   * one. Without it no page is measured.
   */
  measure: Measure;
}

/** Has Radar run once for a project. */
export function radar(name: unknown, io: Partial<Io & Given> = {}): Promise<Board> {
  const { measure = () => Promise.reject(new Error('Nothing here can open a window.')), ...rest } =
    io;
  return run(name, { ...rest, looks: [...LOOKS, speed(measure)] });
}
