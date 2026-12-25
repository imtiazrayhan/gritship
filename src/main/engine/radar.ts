// Radar as the app has it run: with everything that GritShip looks up for it before a run. The
// page asks for a run, and so does Helm.
import type { Board } from '../../shared/board';
import { advisories } from './audit';
import { run, type Look } from './board';
import { projectsRoot } from './project';

/** What Radar gets, in the order of its request. */
export const LOOKS: readonly Look[] = [advisories()];

/** Has Radar run once for a project. */
export const radar = (name: unknown, root = projectsRoot): Promise<Board> =>
  run(name, { root, looks: LOOKS });
