import { useState } from 'react';
import { TeamMap } from './Team';
import { Watch, Recent } from './ReviewQueue';
import { BrowserChecksPanel } from './BrowserChecksPanel';
import { Ask } from './Ask';
import { chart, pushes, totalWaiting, waitingDrafts, waitingDecisions, week } from './counting';
import { working, type Screen } from './desk';
import { Chart } from './Chart';
import { Facts } from './Facts';
import { FirstRun } from './FirstRun';
import { OutcomesPanel } from './OutcomesPanel';
import { PulsePanel } from './PulsePanel';
import { ProjectProgress } from './ProjectProgress';
import { Now } from './Now';
import './overview.css';
import {
  Badge,
  By,
  Columns,
  Dot,
  Head,
  nameOf,
  Panel,
  roleOf,
  Rows,
  Said,
  Stats,
  Stop,
  Two,
} from './Parts';
import { filer } from './planning';
import { blocked } from './reading';
import { FIVE, hashOf, to, type Who } from './route';
import { whom } from './signaling';
import { firstRun } from './starting';
import {
  about,
  adds,
  atWork,
  brief,
  digest,
  faults,
  gives,
  landing,
  lately,
  narrowed,
  outlook,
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
  agent,
  progress = false,
}: Screen & { chat?: number | null; agent?: Who; progress?: boolean }) {
  const [clicks, setClicks] = useState<number | null>(null);
  const { project } = desk;
  const { profile, board, helm, agents, log } = state.facts;
  const known = Boolean(profile?.found);
  const first = firstRun(state);
  // The first look can fail. The user can have the project read then too.
  const blank =
    !known && (profile !== null || first !== null || Boolean(state.said.read ?? state.doing.read));

  const tasks = board?.tasks ?? [];
  const waits = waitingDecisions(state.facts);
  const drafts = waitingDrafts(state.facts);
  const openDrafts = drafts.filter((d) => !d.tried);
  const uncertain = drafts.filter((d) => d.tried);
  const waitingTotal = totalWaiting(state.facts, waits.length);
  const recentDigest = !first ? digest(log) : null;
  const waitingRows = [
    ...waits.map(({ task, stands, count }) => {
      const sub = stands.kind === 'approval' ? about(task) + ' · Review to approve' : about(task);
      const who =
        stands.kind === 'question'
          ? ('helm' as const)
          : stands.kind === 'approval' || stands.kind === 'owner'
            ? filer(task, tasks)
            : (task.forged?.worker ?? ('forge' as const));
      return {
        key: `task-${task.id}`,
        href: to(project.name, { on: 'task', id: task.id }),
        cells: [
          <Two
            title={task.title}
            sub={count ? sub + ' · ' + count + ' tasks depend on this repair' : sub}
          />,
          <Badge tone={stands.tone}>{stands.text}</Badge>,
          <By who={who} />,
        ],
      };
    }),
    ...uncertain.map((draft) => ({
      key: 'delivery-' + draft.id,
      href: to(project.name, { on: 'studio', item: { kind: 'draft', id: draft.id } }),
      cells: [
        <Two title={whom(draft)} sub={draft.subject} />,
        <Badge tone="amber">Check delivery</Badge>,
        <By who="signal" />,
      ],
    })),
  ];
  const outreachRows = [
    ...(openDrafts.length > 0
      ? [
          {
            key: 'signal-drafts',
            href: to(project.name, { on: 'drafts', tab: 'waiting', id: null }),
            cells: [
              <Two
                title={
                  openDrafts.length === 1
                    ? `Outreach draft for ${whom(openDrafts[0]!)}`
                    : `${openDrafts.length} outreach drafts ready to review`
                }
                sub={openDrafts.length > 1 && openDrafts.slice(0, 3).map(whom).join(', ')}
              />,
              <Badge tone="blue">
                {openDrafts.length === 1 ? 'Draft to review' : `${openDrafts.length} drafts`}
              </Badge>,
              <By who="signal" />,
            ],
          },
        ]
      : []),
  ];
  const pushed = pushes(tasks, log);
  const days = chart(pushed);
  const lines = log?.slice(0, 3) ?? [];
  // A line of today has its clock, and an older one the name of its day. A clock with AM or PM
  // takes the room of a day.
  const clocks = lines.every(({ at }) => /^\d?\d\D\d\d$/.test(when(at)));
  const team: { who: Who; name: string }[] = [
    ...FIVE.map((who) => ({ who, name: nameOf(who) })),
    ...(agents?.agents ?? []).map(({ id, name }) => ({ who: id, name })),
  ];

  const works = working(state);
  const anyWorking =
    state.doing.read === 'read' ||
    works.helm ||
    works.radar ||
    works.beacon ||
    works.beaconWork !== null ||
    works.signal ||
    works.own.length > 0 ||
    state.facts.forge.task !== null;
  const autopilot =
    helm && typeof desk.acts?.turn === 'function' ? (
      <button
        type="button"
        className="button"
        disabled={state.doing.helm !== undefined}
        onClick={() => desk.acts.turn('turn', !helm.on)}
      >
        {helm.on ? 'Pause autopilot' : 'Resume autopilot'}
      </button>
    ) : undefined;

  const one = helm?.one;
  const fix = tasks.find((t) => t.id === one?.task);
  const patch = fix?.forged?.ok ? fix.forged : null;
  const pull = patch?.opened?.ok ? patch.opened : null;
  const running = one && !['clean', 'review', 'stopped'].includes(one.phase);
  const review =
    one &&
    (one.phase === 'review' || one.reviewAgain) &&
    fix?.defect &&
    !fix.closed &&
    patch &&
    !patch.cleared &&
    !patch.repair &&
    !patch.pushed?.ok &&
    !pull
      ? { task: fix.id, used: one.used }
      : undefined;
  if (one && !progress) {
    const left = one.limit - one.used;
    const renew = one.phase === 'clean' || !left || fix?.closed;
    const action = review ? 'Review again' : renew ? 'Run again' : 'Resume';
    const allowance = renew
      ? one.limit + ' new starts'
      : left === 1
        ? '1 start left'
        : left + ' starts left';
    return (
      <>
        <Head title="Find one bug" sub={one.goal}>
          {running && typeof desk.acts.stop === 'function' && <Stop stop={desk.acts.stop} />}
        </Head>
        <Panel
          title={
            pull?.end?.as === 'merged'
              ? 'Merged into the default branch'
              : pull?.end
                ? 'Pull request closed'
                : pull
                  ? 'Waiting for your merge decision'
                  : patch?.pushed?.ok
                    ? 'Branch pushed'
                    : running
                      ? 'Investigation in progress'
                      : one.phase === 'clean'
                        ? 'Scan complete'
                        : one.phase === 'review'
                          ? 'Review the local fix'
                          : 'Investigation paused'
          }
        >
          <div className="body">
            {fix && <h3>{fix.title}</h3>}
            {fix?.why && <p>{fix.why}</p>}
            {patch?.regression && (
              <p className="note">
                Regression test · <code>{patch.regression.file}</code>
              </p>
            )}
            <p role="status" style={{ whiteSpace: 'pre-wrap' }}>
              {pull?.end
                ? 'See the task for the recorded GitHub result.'
                : pull
                  ? 'GritShip follows this PR while open. You control the merge.'
                  : patch?.pushed?.ok
                    ? 'Check GitHub before trying to open a pull request again.'
                    : one.detail}
            </p>
            <p className="note">
              {one.used} of {one.limit} AI tool starts used · Autopilot is off
            </p>
            {review && !running && (
              <p className="note">
                Stage your edits in the work folder before requesting another review.
              </p>
            )}
            {one.phase === 'stopped' && !one.used && !fix && (
              <p className="note">
                Example only · A test reproduces a broken checkout link. The patch passes that test
                and a second review. You inspect the diff before opening a PR.
              </p>
            )}
            <div className="row">
              {fix && (
                <a
                  className="button primary"
                  href={to(
                    project.name,
                    !fix.closed && patch
                      ? { on: 'studio', item: { kind: 'task', id: fix.id } }
                      : { on: 'task', id: fix.id },
                  )}
                >
                  {fix.closed
                    ? 'View result'
                    : pull
                      ? 'View pull request details'
                      : patch
                        ? 'Inspect fix and checks'
                        : 'View task'}
                </a>
              )}
              {!running &&
                one.goal &&
                (!patch?.pushed?.ok || fix?.closed) &&
                (review || one.phase === 'clean' || one.phase === 'stopped' || !!fix?.closed) && (
                  <button
                    className="button primary"
                    type="button"
                    disabled={
                      !ai.models || !!state.doing.helm || (!!review && works.forge !== null)
                    }
                    onClick={() => desk.acts.resume(review)}
                  >
                    {action + ' · ' + allowance}
                  </button>
                )}
              {known && !running && one.phase !== 'stopped' && (
                <button
                  type="button"
                  className="button"
                  disabled={!!state.doing.helm}
                  onClick={() => desk.acts.turn('turn', true)}
                >
                  Enable ongoing maintenance
                </button>
              )}
            </div>
            {known && !running && one.phase !== 'stopped' && (
              <p className="note">
                Ongoing maintenance lets Radar find tasks and Forge push checked changes and open
                pull requests. You merge them. Outreach stays off.
              </p>
            )}
          </div>
        </Panel>
        <Said line={state.said.helm ?? null} />
      </>
    );
  }
  const controls = (
    <>
      <Head
        title={progress ? 'Progress' : 'Overview'}
        sub={today()}
        back={progress ? { href: to(project.name, { on: 'overview' }), text: 'Harbor' } : undefined}
      >
        {anyWorking && typeof desk.acts?.stop === 'function' && <Stop stop={desk.acts.stop} />}
        {first?.read && autopilot}
        {!first && helm?.strategy && (
          <a className="button" href={to(project.name, { on: 'agent', who: 'helm' })}>
            30-day plan · {helm.strategy.focus}
          </a>
        )}
        {known && (
          // The filled button of this screen is the one that sends a message.
          <a className="button" href={to(project.name, { on: 'new-task' })}>
            Add task
          </a>
        )}
      </Head>
      <Now state={state} />
      {known &&
        !progress &&
        (ai.models ? (
          <Ask desk={desk} state={state} chat={chat} agent={agent} />
        ) : (
          <p className="reconnect">
            <a href={hashOf({ at: 'tools' })}>Reconnect an AI tool</a> to ask an agent or start new
            work.
          </p>
        ))}
      {/* A turn of a switch says nothing when it worked. Words about a look belong to Helm's screen. */}
      <Said line={state.said.helm?.problem ? state.said.helm : null} />
    </>
  );
  return (
    <>
      {known && !first && !progress ? (
        <div className="harbor">
          <Watch desk={desk} state={state} waits={waits} />
          <div className="chartroom">
            <Recent key={project.name} name={project.name} facts={state.facts} />
            <details className="team-view">
              <summary>Team map</summary>
              <TeamMap desk={desk} state={state} clicks={clicks} />
            </details>
            {controls}
          </div>
        </div>
      ) : (
        controls
      )}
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
                  value: waitingTotal,
                  words: summed(
                    waits.map(({ stands }) => stands),
                    { drafts: uncertain.length, asks: helm.asks === true },
                  ),
                },
                {
                  name: 'Open tasks',
                  value: tasks.filter(({ closed }) => !closed).length,
                  of:
                    tasks.filter((t) => !t.closed).length > board.limits.open
                      ? undefined
                      : board.limits.open,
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
                        words: gives(helm),
                      },
                    ]
                  : []),
              ]}
            />
          )}
          {!first && known && board && helm?.radar && !anyWorking && (
            <Panel title="What’s next">
              <div className="body">
                <div className="outlook">
                  {outlook(helm, tasks, project, ai, waits).map(({ place, text }) => (
                    <a key={text} href={to(project.name, place)}>
                      {text}
                    </a>
                  ))}
                </div>
              </div>
            </Panel>
          )}
          <Columns
            wide={
              <>
                <Panel title="Waiting for you">
                  {waitingRows.length > 0 ? (
                    <div className="waiting-list">
                      <Rows cols="minmax(0, 1fr) fit-content(40%)" first={6} items={waitingRows} />
                    </div>
                  ) : (
                    board && <p className="body note">Nothing waits for you.</p>
                  )}
                </Panel>
                {outreachRows.length > 0 && (
                  <Panel title="Outreach">
                    <Rows cols="minmax(0, 1fr) fit-content(40%)" first={6} items={outreachRows} />
                  </Panel>
                )}
                {!first && known && project.repo && (
                  <ProjectProgress name={project.name} tasks={tasks} />
                )}
                {project.repo && (
                  <Panel
                    title="Changes pushed"
                    right={span(days[0]?.day ?? 0, days.at(-1)?.day ?? 0)}
                  >
                    {days.some(({ count }) => count) ? (
                      <Chart days={days} />
                    ) : (
                      board &&
                      log && <p className="body note">No change was pushed in the last 14 days.</p>
                    )}
                  </Panel>
                )}
              </>
            }
            side={
              <>
                {/* The first run says the same of each agent, and more. */}
                {!first && (
                  <Panel title="Agents" right={autopilot}>
                    <ul className="team-list">
                      {team.map(({ who, name }) => {
                        const role = roleOf(who);
                        const busy = atWork(who, state);
                        const switchInfo =
                          helm && typeof desk.acts?.turn === 'function'
                            ? who === 'helm'
                              ? { which: 'turn' as const, on: helm.on, locked: false }
                              : who === 'forge' && project.repo
                                ? {
                                    which: 'give' as const,
                                    on: helm.forge.on,
                                    locked: !helm.on,
                                  }
                                : who === 'radar' || who === 'beacon' || who === 'signal'
                                  ? {
                                      which: who,
                                      on: helm[who]?.on === true,
                                      locked: !helm.on,
                                    }
                                  : null
                            : null;
                        return (
                          <li key={who}>
                            <a className="team-link" href={to(project.name, { on: 'agent', who })}>
                              <Dot who={who} />
                              <span className="team-info">
                                <span className="team-name">
                                  <span>{name}</span>
                                  {role && <span className="role">{role}</span>}
                                </span>
                                <span className="hint">{lately(who, state, project)}</span>
                              </span>
                              {busy && <Badge tone="violet">Working</Badge>}
                              <span className="go" aria-hidden="true">
                                ›
                              </span>
                            </a>
                            {switchInfo && (
                              <button
                                type="button"
                                role="switch"
                                className="switch"
                                aria-checked={switchInfo.on}
                                aria-label={`Autopilot for ${name}`}
                                disabled={state.doing.helm !== undefined || switchInfo.locked}
                                onClick={() => desk.acts.turn(switchInfo.which, !switchInfo.on)}
                              />
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </Panel>
                )}
                <Panel title="Latest activity">
                  {recentDigest && <p className="body hint">{recentDigest}</p>}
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
                              <span className="about">{when(entry.at)}</span>,
                              <By who={entry.who} />,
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
          <BrowserChecksPanel key={'browser-' + project.name} name={project.name} compact />
          <OutcomesPanel key={'outcomes-' + project.name} name={project.name} />
          <PulsePanel key={'pulse-' + project.name} name={project.name} onClicks={setClicks} />
        </>
      )}
    </>
  );
}
