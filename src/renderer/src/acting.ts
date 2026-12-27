import type { Action, Who } from '../../shared/acting';
import { working, type State } from './desk';

/** What one agent does at this moment, in the parts of one sentence. */
export interface Deed {
  who: Who;
  /** The name of the agent, as the owner knows it. */
  name: string;
  /** What it does, without what it does that to: "reads", "searches the files". */
  does: string;
  /** The file or the website. Null when the words of `does` say all. */
  on: string | null;
}

const NAMES: Record<Exclude<Who, 'own'>, string> = {
  helm: 'Helm',
  radar: 'Radar',
  beacon: 'Beacon',
  forge: 'Forge',
  signal: 'Signal',
};

/** The agents in the order of the sidebar. */
const ORDER: readonly Who[] = ['helm', 'radar', 'beacon', 'forge', 'signal', 'own'];

function words({ does, on }: Action): Pick<Deed, 'does' | 'on'> {
  switch (does) {
    case 'searches':
      return { does: 'searches the files', on: null };
    case 'asks':
      return { does: 'searches the web', on: null };
    default:
      // A tool that names nothing still does it: the line says so, without a name.
      return on
        ? { does, on }
        : { does: `${does} a ${does === 'opens' ? 'page' : 'file'}`, on: null };
  }
}

/**
 * What the agents of the project do at this moment, as their AI tools say it, one for each
 * agent. With `only`, what that agent does alone. Empty while no tool says anything.
 */
export function deeds(state: State, only?: Who): Deed[] {
  const { acting } = state;
  // Mostly no agent works, and a screen then needs none of the other facts for this.
  if (!acting) return [];
  return ORDER.flatMap((who) => {
    const action = acting[who];
    if (!action || (only && who !== only)) return [];
    // The tool says only that an agent of the owner works. The page knows which one runs.
    const name = who === 'own' ? (working(state).own?.name ?? 'Your agent') : NAMES[who];
    return [{ who, name, ...words(action) }];
  });
}
