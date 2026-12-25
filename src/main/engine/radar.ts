// Radar as the app has it run: with everything that GritShip looks up for it before a run. The
// page asks for a run, and so does Helm.
import type { Board } from '../../shared/board';
import { advisories } from './audit';
import { run, type Look } from './board';
import { alerts, runs } from './github';
import { projectsRoot } from './project';

/**
 * What Radar gets, in the order of its request. Nothing in it can be written by a stranger: the
 * tasks of Radar must stay able to be `auto`. So the issues of a repo and the mail of the owner are
 * not here.
 */
export const LOOKS: readonly Look[] = [advisories(), runs(), alerts()];

/** Has Radar run once for a project. */
export const radar = (name: unknown, root = projectsRoot): Promise<Board> =>
  run(name, { root, looks: LOOKS });
