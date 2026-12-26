import { AgentScreen } from './AgentScreen';
import { halt, offer, told, type Line, type Now } from './beaconing';
import { working, type Screen } from './desk';
import { Folded } from './Folded';
import { Every } from './Lead';
import type { Stat } from './Parts';
import { blocked } from './reading';
import { listed, nextOf, parted } from './running';
import { when } from './telling';
import './agents.css';

/** The agent that finds search improvements: its runs, its switch, and the button that has it run. */
export function BeaconScreen({ desk, state, ai }: Screen) {
  const { facts, doing, said } = state;
  const { board, helm, beacon } = facts;
  const { project, acts } = desk;
  const works = working(state);
  const now: Now | null = board &&
    beacon && {
      project,
      ai,
      board,
      last: beacon.last,
      atWork: works.beacon,
      radar: works.radar,
      signal: works.signal,
      own: works.own?.name ?? null,
      reading: works.reading,
      fault: said.beacon ?? null,
    };
  const stop = now && halt(now);
  const faults = [
    now ? null : said.beacon,
    said.log,
    // A turn of the switch says nothing when it worked. Words about a look belong to Helm's screen.
    said.helm?.problem ? said.helm.text : null,
  ].flatMap((text): Line[] => (text ? [{ text, problem: true }] : []));
  const { open, more } = now
    ? parted(told(now), { ran: now.last !== null, atWork: now.atWork, stop })
    : { open: [], more: [] };

  const last = beacon?.last;
  const theirs = (board?.tasks ?? []).filter(({ agent, closed }) => agent === 'growth' && !closed);
  const numbers: Stat[] = now
    ? [
        {
          name: 'Last run',
          value: last ? when(last.at) : 'Never',
          words: helm ? nextOf(helm) : '',
        },
        {
          name: 'Tasks added',
          value: last?.ok ? last.added : 0,
          words: !last ? 'It has not run yet' : last.ok ? 'In its last run' : 'Its last run failed',
        },
        {
          name: 'Open tasks from Beacon',
          value: theirs.length,
          words: listed(theirs.map(({ id }) => id)),
        },
      ]
    : [];

  return (
    <AgentScreen
      desk={desk}
      state={state}
      who="beacon"
      name="Beacon"
      sub="Finds search improvements for pages that already exist and adds them as tasks."
      numbers={numbers}
      said={[...open, ...faults]}
      action={
        <button
          type="button"
          className="button primary"
          disabled={!now || now.atWork || stop !== null}
          onClick={acts.beacon}
        >
          {offer(works.beacon)}
        </button>
      }
      switches={
        helm && (
          <Every
            which="beacon"
            helm={helm}
            release={project.repo ? facts.release : null}
            doing={doing.helm ?? null}
            works={{ atWork: works.beacon, stop: blocked(project, ai) }}
            run={acts.turn}
          />
        )
      }
    >
      <Folded lines={more} />
    </AgentScreen>
  );
}
