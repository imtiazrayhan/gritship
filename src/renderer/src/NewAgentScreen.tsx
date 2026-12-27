import type { Words } from '../../shared/agents';
import type { Desk, Screen } from './desk';
import './own.css';
import { Columns, Head, Said } from './Parts';
import { to } from './route';
import { AddAgent, RECIPES, Rules } from './Yours';

/**
 * Adds an agent and opens its screen. True when it was added. `page` is the address of the page.
 * The user can have opened another screen while the app wrote the agent down, and stays there then.
 */
export const adder =
  ({ project, acts }: Desk, page: { hash: string }) =>
  async (words: Words): Promise<boolean> => {
    const from = page.hash;
    const id = await acts.addAgent(words);
    if (id === null) return false;
    if (page.hash === from) page.hash = to(project.name, { on: 'agent', who: id });
    return true;
  };

/** The form for an agent of the user, and what such an agent can and cannot do. */
export function NewAgentScreen({ desk, state }: Screen) {
  const { project } = desk;
  const { agents, helm } = state.facts;
  const fault = state.said.agent;
  const rules = (
    <Rules
      known={agents}
      project={project}
      gives={project.repo !== null && helm?.forge.on === true}
      writes={project.repo !== null && helm?.content?.on === true}
    />
  );

  return (
    <>
      <Head title="Add agent" />
      {/* How a run ended is said at the agents. Here it matters only that there is no form yet. */}
      <Said line={!agents && fault ? { text: fault.text, problem: true } : null} />
      {agents?.readable ? (
        <Columns
          wide={
            <AddAgent
              known={agents}
              locked={state.doing.tend !== undefined}
              refused={state.said.tend ?? null}
              add={(words) => adder(desk, location)(words)}
              recipes={RECIPES.filter(({ repo }) => !repo || project.repo !== null)}
            />
          }
          side={rules}
        />
      ) : (
        rules
      )}
    </>
  );
}
