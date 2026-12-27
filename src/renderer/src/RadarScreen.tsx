import { BrowserChecksPanel } from './BrowserChecksPanel';
import { AgentScreen } from './AgentScreen';
import { dayOf, filed, runsOf, type Run } from './counting';
import { working, type Screen } from './desk';
import { Every } from './Lead';
import type { Stat } from './Parts';
import { blocked } from './reading';
import { halt, listed, parted, starts, told, type Now } from './running';
import { when } from './telling';

/** The agent that finds the work: its runs, its switch, and the button that has it run. */
export function RadarScreen({ desk, state, ai }: Screen) {
  const { facts, doing, said } = state;
  const { board, helm, log, services } = facts;
  const { project, acts } = desk;
  const works = working(state);
  // The page that GritShip measures for Radar: the engine takes the same one.
  const live = project.repo ? (facts.release?.url ?? null) : project.site;
  const now: Now | null = board && {
    project,
    ai,
    board,
    atWork: works.radar,
    beacon: works.beacon,
    signal: works.signal,
    own: works.own[0]?.name ?? null,
    reading: works.reading,
    fault: said.radar ?? null,
    github: services?.github === true,
    speed: services?.speed === true && live !== null,
  };
  const stop = now && halt(now);
  const { open, more } = now
    ? parted(told(now), { ran: now.board.last !== null, atWork: now.atWork, stop })
    : { open: said.radar ? [{ text: said.radar, problem: true }] : [], more: [] };
  // A turn of the switch says nothing when it worked. Words about a look belong to Helm's screen.
  const faults = said.helm?.problem ? [said.helm] : [];

  const today = runsOf(log, 'radar').filter(
    (run): run is Extract<Run, { did: 'ran' }> =>
      run.did === 'ran' && dayOf(run.at) === dayOf(new Date()),
  );
  const numbers: Stat[] = board
    ? [
        {
          name: 'Last run',
          value: board.last ? when(board.last.at) : 'Never',
          words: helm ? starts(helm) : '',
        },
        // Without the log nobody can say how many it was.
        ...(log
          ? [
              {
                name: 'Tasks added today',
                value: today.reduce((all, { ran }) => all + (ran.ok ? ran.added : 0), 0),
                words: listed(today.flatMap((run) => filed(board.tasks, run)).map(({ id }) => id)),
              },
            ]
          : []),
        {
          name: 'Open tasks',
          value: board.tasks.filter(({ closed }) => !closed).length,
          of: board.limits.open,
          words: `A run adds ${board.limits.run} at most`,
        },
      ]
    : [];

  return (
    <AgentScreen
      desk={desk}
      state={state}
      below={<BrowserChecksPanel key={project.name} name={project.name} />}
      who="radar"
      name="Radar"
      sub="Finds bugs and security issues and adds tasks to the board."
      numbers={numbers}
      beforeFirstRun={!!now && !now.board.last && !now.atWork && !stop}
      said={[...open, ...faults]}
      more={more}
      action={
        <button
          type="button"
          className="button primary"
          disabled={!now || now.atWork || stop !== null}
          onClick={acts.radar}
        >
          {works.radar ? 'Radar is at work…' : 'Run Radar now'}
        </button>
      }
      switches={
        helm && (
          <Every
            which="radar"
            helm={helm}
            release={project.repo ? facts.release : null}
            doing={doing.helm ?? null}
            works={{ atWork: works.radar, stop: blocked(project, ai) }}
            run={acts.turn}
          />
        )
      }
    />
  );
}
