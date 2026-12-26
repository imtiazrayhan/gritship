import type { Agent } from '../../shared/agents';
import type { Task } from '../../shared/board';
import type { Helm } from '../../shared/helm';
import { AgentScreen } from './AgentScreen';
import { working, type Screen } from './desk';
import './own.css';
import { DOES, halted, paced, tasked } from './owning';
import type { Stat } from './Parts';
import { when } from './telling';
import { LastRun, Own, RunOwn } from './Yours';

/** What an agent did, in three numbers. */
function numbersOf({ id, often, last }: Agent, tasks: readonly Task[], helm: Helm): Stat[] {
  const open = tasks.filter(
    ({ agent, closed }) => !closed && typeof agent === 'object' && agent.id === id,
  );
  return [
    { name: 'Last run', value: last ? when(last.at) : 'Never', words: paced(often, helm.on) },
    {
      name: 'Tasks added',
      value: last?.ok ? last.added : 0,
      words: last ? 'In its last run' : 'It has not run yet',
    },
    {
      name: 'Open tasks from it',
      value: open.length,
      words: tasked(open.map((task) => task.id)),
    },
  ];
}

/**
 * One agent of the user's own: its runs, its words and what it may do. Project.tsx draws this only
 * while the agent is there, or while the app did not say yet what is there. `agent` is missing
 * only then.
 */
export function OwnScreen({ desk, state, ai, who }: Screen & { who: number }) {
  const { project, acts } = desk;
  const { board, helm, agents, services } = state.facts;
  const agent = agents?.agents.find((one) => one.id === who);
  const works = working(state);
  const atWork = works.own?.id === who;
  const now = board && {
    project,
    ai,
    board,
    other: works.radar ? 'Radar' : works.beacon ? 'Beacon' : works.signal ? 'Signal' : null,
    own: works.own?.name ?? null,
    reading: works.reading,
  };
  const told = agent && { agent, now, atWork };
  const broke = state.said.agent;
  // Without a number it is why the app could name no agent, so it is about this one too.
  const fault = broke && (broke.at ?? who) === who ? broke.text : null;

  return (
    <AgentScreen
      desk={desk}
      state={state}
      who={who}
      name={agent?.name ?? `Agent ${who}`}
      sub={DOES}
      numbers={agent && board && helm ? numbersOf(agent, board.tasks, helm) : []}
      said={halted({ now, atWork, fault })}
      action={told && <RunOwn {...told} run={(id) => acts.run(id)} />}
      switches={
        told &&
        agents && (
          <Own
            {...told}
            helm={helm}
            gives={project.repo !== null && helm?.forge.on === true}
            limits={agents.limits}
            services={services}
            locked={state.doing.tend !== undefined}
            refused={state.said.tend ?? null}
            change={(id, words) => acts.changeAgent(id, words)}
            remove={(id) => void acts.removeAgent(id)}
            pace={(id, often) => acts.pace(id, often)}
            reads={(id, what, on) => acts.reads(id, what, on)}
          />
        )
      }
    >
      {told && <LastRun {...told} />}
    </AgentScreen>
  );
}
