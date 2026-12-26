import type { Screen } from './desk';
import './own.css';
import { Head } from './Parts';

/**
 * One agent of the user's own: its runs, its words and what it may do. Project.tsx draws this only
 * while the agent is there, or while the app did not say yet what is there. `agent` is missing
 * only then.
 */
export function OwnScreen({ state, who }: Screen & { who: number }) {
  const agent = state.facts.agents?.agents.find((one) => one.id === who);

  return <Head title={agent?.name ?? `Agent ${who}`} dot={who} />;
}
