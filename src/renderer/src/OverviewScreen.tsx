import { useState } from 'react';
import { TeamMap } from './Team';
import { Watch, Recent } from './ReviewQueue';
import { BrowserChecksPanel } from './BrowserChecksPanel';
import { Ask } from './Ask';
import {
  chart,
  standing,
  pushes,
  totalWaiting,
  waitingDrafts,
  waitingDecisions,
  pullDecisions,
  week,
} from './counting';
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
  More,
  nameOf,
  Panel,
  roleOf,
  Rows,
  Said,
  Stats,
  Steps,
  Stop,
  Two,
} from './Parts';
import { resting, UNTIL } from './steering';
import { filer, ordered, weekly, workerOf } from './planning';
import { Icon } from './Icon';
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
          {!project.repo && !ai.claude.ready && (
            <a className="button primary" href={hashOf({ at: 'tools' })}>
              Connect Claude Code
            </a>
          )}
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

function AnotherAction({
  desk,
  state,
  ai,
  previous,
  limit,
}: Screen & { previous: string; limit: number }) {
  const [value, setValue] = useState('');
  const goal = value.trim();
  const ready = !!ai.models && !state.doing.helm && goal.length > 0 && goal.length <= 300;
  return (
    <More title="Check another action">
      <form
        className="another-action"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) desk.acts.resume(undefined, { previous, goal });
        }}
      >
        <div className="words">
          <label htmlFor="next-goal">What should someone be able to do?</label>
          <input
            id="next-goal"
            name="next-goal"
            maxLength={300}
            placeholder="A customer can reset their password"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        </div>
        <p className="hint">
          Your AI tool reads the relevant files. Any fix stays on this Mac for review. Autopilot
          stays off.
        </p>
        <button type="submit" className="button primary" disabled={!ready}>
          {`Start check · up to ${limit} AI tool starts`}
        </button>
      </form>
    </More>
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
  const pulls = pullDecisions(state.facts, waits);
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
    ...pulls.map((p) => ({
      key: 'pull-' + p.number,
      href: to(project.name, { on: 'pulls', review: p.number }),
      cells: [
        <Two
          title={'#' + p.number + ' ' + p.title}
          sub={p.problem || p.blockers[0] || p.manual[0] || 'Review pull request'}
        />,
        <Badge tone="amber">Review pull request</Badge>,
        <By who="sentinel" />,
      ],
    })),
    ...(helm?.asks
      ? [
          {
            key: 'helm-setup',
            href: to(project.name, { on: 'agent', who: 'helm' }),
            cells: [
              <Two title="Decide whether to start work" sub="Review automatic assignments" />,
              <Badge tone="blue">Setup</Badge>,
              <By who="helm" />,
            ],
          },
        ]
      : []),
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
  const sentinel = helm?.sentinel?.busy;
  const anyWorking =
    Boolean(sentinel) ||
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
    const inspect = patch && waits.some(({ task }) => task.id === fix?.id);
    const localReview = review && one.phase === 'review';
    const pausedAtSetup = one.phase === 'stopped' && !one.used && !fix;
    const edits = review && !running && (
      <p className="note">Stage your edits in the work folder before requesting another review.</p>
    );
    const retry = !running &&
      one.goal &&
      (!patch?.pushed?.ok || fix?.closed) &&
      (review || one.phase === 'clean' || one.phase === 'stopped' || fix?.closed) && (
        <button
          className={one.phase === 'clean' ? 'button' : 'button primary'}
          type="button"
          disabled={!ai.models || !!state.doing.helm || (!!review && works.forge !== null)}
          onClick={() => desk.acts.resume(review)}
        >
          {action + ' · ' + allowance}
        </button>
      );
    return (
      <>
        {(running || localReview) && (
          <Steps
            name="Scan progress"
            labels={['Read project', 'Check action', 'Prepare fix', 'Review results']}
            current={
              one.phase === 'reading'
                ? 1
                : one.phase === 'scanning'
                  ? 2
                  : one.phase === 'preparing'
                    ? 3
                    : 4
            }
          />
        )}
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
          <div className="body investigation">
            {fix && <h3>{fix.title}</h3>}
            {fix?.why && <p>{fix.why}</p>}
            <p role="status" style={{ whiteSpace: 'pre-wrap' }}>
              {pull?.end
                ? 'See the task for the recorded GitHub result.'
                : pull
                  ? 'GritShip follows this PR while open. You control the merge.'
                  : patch?.pushed?.ok
                    ? 'Check GitHub before trying to open a pull request again.'
                    : one.detail}
            </p>
            {one.phase === 'clean' && (
              <p className="hint">
                This result covers only the action you described.{' '}
                <a href={to(project.name, { on: 'tasks', tab: 'open' })}>
                  View scan results in Work
                </a>
              </p>
            )}
            {running && (
              <p className="note">
                You can leave this screen. Closing the window keeps GritShip running. Come back to
                Today to see the result and decide whether to share a fix.
              </p>
            )}
            {localReview && (
              <p>
                The fix is on this Mac. Inspect it first, then choose <strong>Open PR</strong> if
                you want to share it on GitHub.
              </p>
            )}
            {patch?.regression && (
              <p className="note">
                Regression test · <code>{patch.regression.file}</code>
              </p>
            )}
            <p className="hint">
              {one.used} of {one.limit} AI tool starts used · Autopilot is off
            </p>
            {retry && !ai.models && (
              <p className="note">
                <a href={hashOf({ at: 'tools' })}>Reconnect an AI tool</a> to continue this
                investigation.
              </p>
            )}
            {pausedAtSetup && ai.models && (
              <p className="note">
                <a href={hashOf({ at: 'tools' })}>Check setup on this Mac</a> for missing tools.
                Return to Today and choose Resume when ready.
              </p>
            )}
            {!localReview && edits}
            <div className="row">
              {fix && (
                <a
                  className={retry && !localReview ? 'button' : 'button primary'}
                  href={to(
                    project.name,
                    inspect
                      ? { on: 'studio', item: { kind: 'task', id: fix.id } }
                      : { on: 'task', id: fix.id },
                  )}
                >
                  {fix.closed
                    ? 'View result'
                    : pull
                      ? 'View pull request details'
                      : inspect
                        ? 'Inspect fix and checks'
                        : 'View task'}
                </a>
              )}
              {one.phase === 'clean' && (
                <a className="button primary" href={hashOf({ at: 'projects' })}>
                  Done
                </a>
              )}
              {!localReview && retry}
            </div>
            {one.phase === 'clean' && (
              <AnotherAction
                key={one.goal}
                desk={desk}
                state={state}
                ai={ai}
                previous={one.goal}
                limit={one.limit}
              />
            )}
            {pausedAtSetup && (
              <More title="What does a finished scan look like?">
                <p className="note">
                  Example only · A test reproduces a broken checkout link. The fix passes that test
                  and a second review. You inspect the changes before opening a pull request.
                </p>
              </More>
            )}
            {localReview && (
              <More title="Request another review after editing the fix">
                {edits}
                {retry}
              </More>
            )}
            {known && !running && one.phase !== 'stopped' && (
              <More title="Set up ongoing maintenance">
                <p className="note">
                  Agents can keep looking for issues on your AI plan, push checked changes and open
                  pull requests. You decide whether to merge. Outreach stays off.
                </p>
                <button
                  type="button"
                  className="button"
                  disabled={!!state.doing.helm}
                  onClick={() => desk.acts.turn('turn', true)}
                >
                  Enable ongoing maintenance
                </button>
              </More>
            )}
          </div>
        </Panel>
        <Said line={state.said.helm ?? null} />
      </>
    );
  }
  const daily = known && !first && !progress;
  const active = daily ? team.filter(({ who }) => atWork(who, state)) : [];
  const jobs = active.length + Number(!!sentinel);
  const inProgress = jobs > 0;
  const open =
    daily && !inProgress
      ? ordered(tasks.filter((task) => !task.closed && !standing(task, state.facts))).slice(0, 3)
      : [];
  const quiet = helm && resting(helm);
  const delay = !helm?.on
    ? null
    : quiet
      ? 'Quiet hours until ' + quiet + '.'
      : helm.strain
        ? helm.strain === 'battery'
          ? 'Low battery. Plug in your Mac to resume automatic work.'
          : 'New work waits ' + UNTIL[helm.strain] + '.'
        : helm.saves
          ? 'Weekly AI limit reached.' +
            (helm.saves.until ? ' Next check ' + when(helm.saves.until) + '.' : '')
          : null;
  const reason = (task: (typeof tasks)[number]) => {
    if (!project.repo || !helm || delay || !helm.on) return null;
    if (!task.forged?.ok && task.forged?.why === 'later')
      return 'Deferred · Waiting for an AI tool';
    if (!task.auto && task.by === 'you' && !task.outside)
      return 'Awaiting assessment · Open to start now';
    if (task.auto) {
      const code = workerOf(task) === 'forge';
      const agent = code ? helm.forge : helm.content;
      if (agent && !agent.on) return code ? 'Automatic coding is off' : 'Automatic writing is off';
      if (agent?.next === task.id) return 'Next in line';
      const pages = helm.discovery?.pagesPaused;
      if (pages?.tasks.includes(task.id))
        return 'Three new pages began this week · Next start ' + weekly(pages.until);
      return 'No start time yet';
    }
    return null;
  };
  const conversation =
    known &&
    !progress &&
    (ai.models ? (
      <Ask desk={desk} state={state} chat={chat} agent={agent} />
    ) : (
      <p className="reconnect">
        <a href={hashOf({ at: 'tools' })}>Reconnect an AI tool</a> to ask an agent or start new
        work.
      </p>
    ));
  const report = !blank && (
    <>
      {board && helm && (
        <Stats
          items={[
            {
              name: 'Waiting for you',
              value: waitingTotal,
              words: summed(
                waits.map(({ stands }) => stands),
                { drafts: uncertain.length, pulls: pulls.length, asks: helm.asks === true },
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
                board && (
                  <p className="body note">
                    {project.repo && (!state.facts.pulls?.at || state.facts.pulls.error)
                      ? 'No tasks or drafts to review. Pull request status is unknown.'
                      : 'Nothing waits for you.'}
                  </p>
                )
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
              <Panel title="Changes pushed" right={span(days[0]?.day ?? 0, days.at(-1)?.day ?? 0)}>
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
  );
  return (
    <>
      {first && !progress && <Steps current={3} />}
      <Head
        title={progress ? 'Progress' : 'Today'}
        sub={today()}
        back={progress ? { href: to(project.name, { on: 'overview' }), text: 'Today' } : undefined}
      >
        {anyWorking && typeof desk.acts?.stop === 'function' && <Stop stop={desk.acts.stop} />}
        {first?.read && autopilot}
        {!first && helm?.strategy && (
          <a className="button" href={to(project.name, { on: 'agent', who: 'helm' })}>
            30-day plan · {helm.strategy.focus}
          </a>
        )}
        {known && (
          <a className="button" href={to(project.name, { on: 'new-task' })}>
            Add task
          </a>
        )}
      </Head>
      <Said line={state.said.helm?.problem ? state.said.helm : null} />
      {!blank && <Said line={faults(state, ['radar', 'log'])} />}
      {daily ? (
        <div className="harbor">
          <div className="day">
            {helm?.on === false && (inProgress || waitingTotal > 0 || drafts.length > 0) && (
              <p className="daily-wait" role="status">
                Automatic starts are paused.{' '}
                {inProgress
                  ? (jobs === 1 ? '1 job still running in ' : jobs + ' jobs still running in ') +
                    project.name +
                    '.'
                  : 'Resume Autopilot when you’re ready.'}
              </p>
            )}
            <Watch desk={desk} state={state} waits={waits} />
            {delay && (
              <a className="daily-wait" href={to(project.name, { on: 'progress' })}>
                <Icon name="activity" />
                <span>{delay}</span>
                <Icon name="right" />
              </a>
            )}
            {(inProgress || open.length > 0) && (
              <div className="today-work">
                <div className="watch-heading">
                  <h2>{inProgress ? 'In progress' : 'On your board'}</h2>
                  <a href={to(project.name, { on: 'tasks', tab: 'open' })}>
                    View tasks <Icon name="right" size={14} />
                  </a>
                </div>
                {active.map(({ who, name }) => {
                  const id =
                    who === 'forge' ? works.forge : who === 'beacon' ? works.beaconWork : null;
                  const task = tasks.find((task) => task.id === id);
                  const text =
                    task?.title ??
                    (who === 'helm'
                      ? 'Reviewing tasks'
                      : who === 'radar'
                        ? 'Checking the project'
                        : who === 'beacon'
                          ? 'Looking for content ideas'
                          : who === 'signal'
                            ? 'Preparing outreach'
                            : 'Working');
                  return (
                    <a
                      key={who}
                      href={to(
                        project.name,
                        task ? { on: 'task', id: task.id } : { on: 'agent', who },
                      )}
                    >
                      <Dot who={who} />
                      <span>{text}</span>
                      <small>{name}</small>
                    </a>
                  );
                })}
                {sentinel && (
                  <a href={to(project.name, { on: 'pulls' })}>
                    <Dot who="sentinel" />
                    <span>{sentinel}</span>
                    <small>Sentinel</small>
                  </a>
                )}
                {open.map((task) => (
                  <a key={task.id} href={to(project.name, { on: 'task', id: task.id })}>
                    <Icon name="tasks" />
                    <span>
                      {task.title}
                      {reason(task) && <small>{reason(task)}</small>}
                    </span>
                    <small>#{task.id}</small>
                  </a>
                ))}
              </div>
            )}
            <Now state={state} />
            <details className="shut team-view">
              <summary>Team map</summary>
              <TeamMap desk={desk} state={state} clicks={clicks} />
            </details>
          </div>
          <div className="chartroom">
            {!chat && !agent && (
              <Recent key={project.name} name={project.name} facts={state.facts} />
            )}
            <header className="watch-heading">
              <h2>{chat ? 'Conversation' : 'Ask your team'}</h2>
              <a href={to(project.name, { on: 'chats' })}>
                Chats <Icon name="right" size={14} />
              </a>
            </header>
            {conversation}
            {(chat || agent) && (
              <Recent key={project.name} name={project.name} facts={state.facts} />
            )}
          </div>
        </div>
      ) : (
        <>
          <Now state={state} />
          {conversation}
        </>
      )}
      {first && <FirstRun first={first} desk={desk} state={state} ai={ai} />}
      {blank && !first && <Unread desk={desk} state={state} ai={ai} />}
      {daily ? (
        <details className="shut project-report">
          <summary>Project details and reports</summary>
          <div>{report}</div>
        </details>
      ) : (
        report
      )}
    </>
  );
}
