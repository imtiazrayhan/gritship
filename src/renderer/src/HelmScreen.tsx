import { working, type Screen } from './desk';
import { FeatureHistory } from './Feature';
import { Going, Hours, Itself, LookNow, Rounds } from './Lead';
import { Now } from './Now';
import { Columns, Head, Panel, Said, Stats, Stop } from './Parts';
import { trouble } from './reading';
import { asked, paced, resting, spare } from './steering';
import { to } from './route';
import { back, soon } from './telling';
import { AgentPerformance } from './AgentPerformance';
import { StrategyPanel } from './StrategyPanel';
import './agents.css';

/** The agent that leads the others: its rounds and its switch. */
export function HelmScreen({ desk, state, ai }: Screen) {
  const { facts, doing, said } = state;
  const { helm, board } = facts;
  const { project, acts } = desk;
  const works = working(state);
  const told = helm && {
    helm,
    release: project.repo ? facts.release : null,
    doing: doing.helm ?? null,
    // Its work needs no tool that reads the web or the repo: any AI that is ready can do it.
    stop: ai.models ? null : trouble('ai', null),
  };

  const rest = helm && resting(helm);

  return (
    <>
      <Head
        title="Helm"
        dot="helm"
        sub="Reads what you wrote, keeps the board in order, and decides who works next."
      >
        {works.helm && typeof acts?.stop === 'function' && <Stop stop={acts.stop} />}
        {told && <LookNow {...told} paused={works.reading} look={acts.look} />}
      </Head>
      <Now state={state} only="helm" />
      {told ? (
        <Going {...told} said={said.helm ?? null} />
      ) : (
        <Said line={said.radar ? { text: said.radar, problem: true } : null} />
      )}
      {told && (
        <>
          <Stats
            items={[
              {
                name: 'Next look',
                value: works.helm
                  ? 'Now'
                  : told.helm.saves
                    ? back(told.helm.saves)
                    : rest
                      ? `At ${rest}`
                      : told.helm.strain
                        ? 'Later'
                        : soon(told.helm.looks),
                words: paced(told.helm),
              },
              // Forge changes code, so without a repo Helm can give it nothing.
              ...(project.repo
                ? [
                    {
                      name: 'Tasks for Forge today',
                      value: told.helm.forge.today,
                      words: spare(told.helm, told.helm.forge.on),
                    },
                  ]
                : []),
              {
                name: 'Comments to answer',
                value: told.helm.waits.length,
                words: asked(told.helm.waits, told.helm.pace),
              },
            ]}
          />
          {project.repo && helm?.capacity && (
            <Panel title="Work in progress">
              <div className="body">
                <label>
                  Unfinished change limit{' '}
                  <select
                    value={helm.capacity.limit}
                    onChange={(event) => acts.limit(Number(event.target.value))}
                    disabled={!!doing.helm}
                  >
                    {[1, 2, 3].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="note">
                  {helm.capacity.used} unfinished {helm.capacity.used === 1 ? 'change' : 'changes'}.{' '}
                  {helm.capacity.used >= helm.capacity.limit
                    ? 'Discovery and new assignments are paused. Review or close existing changes to free a slot. A manual check-in can start more work.'
                    : 'Forge and Beacon share this limit until each change is resolved.'}
                </p>
              </div>
            </Panel>
          )}
          {told.helm.strategy && (
            <StrategyPanel
              name={project.name}
              strategy={told.helm.strategy}
              toggleBudget={(on) => acts.turn('budget', on)}
              locked={!!doing.helm}
              profile={facts.profile?.found}
              tasks={board?.tasks ?? []}
            />
          )}
          <AgentPerformance
            name={project.name}
            performance={told.helm.performance}
            strategy={told.helm.strategy}
            signal={facts.signal}
          />
          <FeatureHistory desk={desk} state={state} />
          <Columns
            ratio={[2, 1]}
            wide={
              <Panel title="Latest rounds">
                <Rounds
                  helm={told.helm}
                  tasks={board?.tasks ?? []}
                  log={facts.log}
                  name={project.name}
                />
              </Panel>
            }
            side={
              <Panel title="What Helm does by itself">
                {told.helm.one ? (
                  <p className="body">
                    Autopilot is off for this investigation.{' '}
                    <a href={to(project.name, { on: 'overview' })}>View result in Harbor</a>
                  </p>
                ) : (
                  <Itself {...told} turn={(on) => acts.turn('turn', on)} />
                )}
                <Hours {...told} set={acts.quiet} />
                {told.helm.on && typeof acts?.pauseAll === 'function' && (
                  <div className="body">
                    <button
                      type="button"
                      className="button"
                      disabled={doing.helm !== undefined}
                      onClick={acts.pauseAll}
                    >
                      Pause all projects
                    </button>
                  </div>
                )}
              </Panel>
            }
          />
        </>
      )}
    </>
  );
}
