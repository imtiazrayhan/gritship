import { Ask } from './Ask';
import { chart, pushes, standing, waitsForYou, week } from './counting';
import type { Screen } from './desk';
import { Chart } from './Chart';
import { Facts } from './Facts';
import { FirstRun } from './FirstRun';
import './overview.css';
import { Badge, By, Columns, Dot, Head, nameOf, Panel, Rows, Said, Stats, Two } from './Parts';
import { blocked } from './reading';
import { FIVE, to, type Who } from './route';
import { firstRun } from './starting';
import {
  about,
  adds,
  atWork,
  brief,
  faults,
  gives,
  landing,
  lately,
  narrowed,
  span,
  summed,
  today,
  unread,
} from './surveying';
import { line, when } from './telling';

/** A project that no AI has read: what a reading does, and the button that starts it. */
function Unread({ desk, state, ai }: Screen) {
  const { project, acts } = desk;
  const reads = state.doing.read !== undefined;

  return (
    <Panel
      // Without an answer of the app nobody knows whether it was read.
      title={state.facts.profile ? 'GritShip has not read this project yet' : undefined}
      label="Reading of the project"
    >
      <div className="body unread">
        <Facts project={project} />
        <Said line={unread(project, ai, state)} />
        <div className="row">
          <button
            type="button"
            className="button primary"
            disabled={reads || blocked(project, ai) !== null}
            onClick={() => acts.read()}
          >
            {reads ? 'Reading…' : 'Read the project'}
          </button>
        </div>
      </div>
    </Panel>
  );
}

/**
 * The chat with the agents, what waits for the user, what the agents do, and what they did last.
 * `chat` is the chat that is open in the card, and `agent` the one that a new chat is with.
 */
export function OverviewScreen({
  desk,
  state,
  ai,
  chat = null,
  agent = 'helm',
}: Screen & { chat?: number | null; agent?: Who }) {
  const { project } = desk;
  const { profile, board, helm, agents, log } = state.facts;
  const known = Boolean(profile?.found);
  const first = firstRun(state);
  // The first look can fail. The user can have the project read then too.
  const blank =
    !known && (profile !== null || first !== null || Boolean(state.said.read ?? state.doing.read));

  const tasks = board?.tasks ?? [];
  const waits = waitsForYou(state.facts).flatMap((task) => {
    const stands = standing(task, state.facts);
    return stands ? [{ task, stands }] : [];
  });
  const pushed = pushes(tasks, log);
  const days = chart(pushed);
  const lines = log?.slice(0, 3) ?? [];
  // A line of today has its clock, and an older one the name of its day.
  const clocks = lines.every(({ at }) => /^\d\d:/.test(when(at)));
  const team: { who: Who; name: string }[] = [
    ...FIVE.map((who) => ({ who, name: nameOf(who) })),
    ...(agents?.agents ?? []).map(({ id, name }) => ({ who: id, name })),
  ];

  return (
    <>
      <Head title="Overview" sub={today()}>
        {known && (
          // The filled button of this screen is the one that sends a message.
          <a className="button" href={to(project.name, { on: 'new-task' })}>
            Add task
          </a>
        )}
      </Head>
      {known && <Ask desk={desk} state={state} chat={chat} agent={agent} />}
      {first && <FirstRun first={first} desk={desk} state={state} ai={ai} />}
      {blank ? (
        !first && <Unread desk={desk} state={state} ai={ai} />
      ) : (
        <>
          <Said line={faults(state, ['radar', 'log'])} />
          {board && helm && (
            <Stats
              items={[
                {
                  name: 'Waiting for you',
                  value: waits.length,
                  words: summed(waits.map(({ stands }) => stands)),
                },
                {
                  name: 'Open tasks',
                  value: tasks.filter(({ closed }) => !closed).length,
                  of: board.limits.open,
                  words: adds(tasks),
                },
                // A website without a repo has no code that Forge could change.
                ...(project.repo
                  ? [
                      {
                        name: 'Changes this week',
                        value: week(pushed).length,
                        words: landing(week(pushed), tasks, log),
                      },
                      {
                        name: 'Tasks for Forge today',
                        value: helm.forge.today,
                        of: helm.pace.day,
                        words: gives(helm),
                      },
                    ]
                  : []),
              ]}
            />
          )}
          <Columns
            wide={
              <>
                <Panel title="Waiting for you">
                  {waits.length > 0 ? (
                    <Rows
                      cols="minmax(0, 1fr) 150px 84px"
                      first={5}
                      items={waits.map(({ task, stands }) => ({
                        key: task.id,
                        href: to(project.name, { on: 'task', id: task.id }),
                        cells: [
                          <Two key="task" title={task.title} sub={about(task)} />,
                          <Badge key="stands" tone={stands.tone}>
                            {stands.text}
                          </Badge>,
                          <By key="who" who={stands.kind === 'question' ? 'helm' : 'forge'} />,
                        ],
                      }))}
                    />
                  ) : (
                    board && <p className="body note">Nothing waits for you.</p>
                  )}
                </Panel>
                {project.repo && (
                  <Panel
                    title="Changes pushed by Forge"
                    right={span(days[0]?.day ?? 0, days.at(-1)?.day ?? 0)}
                  >
                    {days.some(({ count }) => count) ? (
                      <Chart days={days} />
                    ) : (
                      board &&
                      log && (
                        <p className="body note">Forge pushed no change in the last 14 days.</p>
                      )
                    )}
                  </Panel>
                )}
              </>
            }
            side={
              <>
                {/* The first run says the same of each agent, and more. */}
                {!first && (
                  <Panel title="Agents">
                    <Rows
                      cols="100px minmax(0, 1fr) auto"
                      first={team.length}
                      items={team.map(({ who, name }) => ({
                        key: who,
                        href: to(project.name, { on: 'agent', who }),
                        cells: [
                          <span key="who" className="who">
                            <Dot who={who} />
                            {name}
                          </span>,
                          <span key="did" className="about">
                            {lately(who, state, project)}
                          </span>,
                          atWork(who, state) && (
                            <Badge key="works" tone="violet">
                              Working
                            </Badge>
                          ),
                        ],
                      }))}
                    />
                  </Panel>
                )}
                <Panel title="Latest activity">
                  {lines.length > 0 ? (
                    <>
                      <Rows
                        cols={`${clocks ? 44 : 88}px 84px minmax(0, 1fr)`}
                        items={lines.map((entry, n) => {
                          const { place } = line(entry, state.facts);
                          return {
                            key: n,
                            href: place ? to(project.name, place) : undefined,
                            cells: [
                              <span key="when" className="about">
                                {when(entry.at)}
                              </span>,
                              <By key="who" who={entry.who} />,
                              brief(entry, state.facts),
                            ],
                          };
                        })}
                      />
                      <a className="foot" href={to(project.name, { on: 'activity', who: null })}>
                        Show all activity
                      </a>
                    </>
                  ) : (
                    log && <p className="body note">{narrowed(null)}</p>
                  )}
                </Panel>
              </>
            }
          />
        </>
      )}
    </>
  );
}
