// The way from one screen to another. Each row is a link, so the address says where the user is.
import type { MouseEvent, ReactNode } from 'react';
import type { Project } from '../../shared/project';
import { totalWaiting } from './counting';
import { working, type State } from './desk';
import { Icon } from './Icon';
import { Dot, nameOf, Picker, roleOf } from './Parts';
import { FIVE, hashOf, to, type Place } from './route';

const unavailable = {
  className: 'locked',
  'aria-disabled': true,
  title: 'Available once the initial project scan finishes',
  tabIndex: -1,
  onClick: (event: MouseEvent) => event.preventDefault(),
};

/** One row: what it opens, optional plain-English subtitle, and at its end a number or state. */
function Row({
  href,
  on,
  mark,
  sub,
  end,
  locked = false,
  children,
}: {
  href: string;
  /** True for the row whose screen is open. */
  on: boolean;
  mark: ReactNode;
  /** Optional short role subtitle shown beneath the row label. */
  sub?: string;
  /** Nothing is shown for 0. */
  end?: number | string | false;
  /** True while the initial project scan has not finished and this screen cannot show yet. */
  locked?: boolean;
  children: string;
}) {
  return (
    <a href={href} {...(locked && unavailable)} aria-current={on ? 'page' : undefined}>
      <span className="mark">{mark}</span>
      {sub ? (
        <span className="label">
          <span className="name">{children}</span>
          <span className="role">{sub}</span>
        </span>
      ) : (
        <span className="name">{children}</span>
      )}
      {end ? <span className="end">{end}</span> : null}
    </a>
  );
}

/** The frame of both sidebars: the name of the app, and the rows. */
export function Side({ children }: { children?: ReactNode }) {
  return (
    <nav className="side" aria-label="GritShip">
      <a className="brand" href={hashOf({ at: 'projects' })}>
        <svg className="emblem" viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">
          <rect x="0.5" y="0.5" width="31" height="31" rx="7" className="emblem-bg" />
          <path d="M17 6v14H8z" fill="currentColor" />
          <path d="M19 11v9h6z" fill="currentColor" opacity="0.65" />
          <path d="M6 22h20l-3 4H9z" fill="currentColor" />
        </svg>
        GritShip
      </a>
      {children}
    </nav>
  );
}

/**
 * Beside the screens that belong to no project. `at` is null while none of the two is open. `alone`
 * is true while no AI tool is ready: the app opens no other screen then.
 */
export function Outside({
  at,
  alone = false,
}: {
  at: 'projects' | 'tools' | null;
  alone?: boolean;
}) {
  return (
    <Side>
      <div>
        {!alone && (
          <Row
            href={hashOf({ at: 'projects' })}
            on={at === 'projects'}
            mark={<Icon name="projects" />}
          >
            All projects
          </Row>
        )}
        <Row href={hashOf({ at: 'tools' })} on={at === 'tools'} mark={<Icon name="tools" />}>
          AI tools
        </Row>
      </div>
    </Side>
  );
}

/** The screens of a project that have a row of their own, and the places that belong to each. */
export const SCREENS = [
  { name: 'Today', icon: 'overview', place: { on: 'overview' }, holds: ['overview'] },
  {
    name: 'Work',
    icon: 'tasks',
    place: { on: 'tasks', tab: 'open' },
    holds: ['tasks', 'task', 'new-task'],
  },
  { name: 'Changes', icon: 'changes', place: { on: 'changes' }, holds: ['changes'] },
  { name: 'Pull requests', icon: 'pulls', place: { on: 'pulls' }, holds: ['pulls'] },
  {
    name: 'Drafts',
    icon: 'drafts',
    place: { on: 'drafts', tab: 'waiting', id: null },
    holds: ['drafts'],
  },
  { name: 'Mailbox', icon: 'mailbox', place: { on: 'mailbox', talk: null }, holds: ['mailbox'] },
  { name: 'Activity', icon: 'activity', place: { on: 'activity', who: null }, holds: ['activity'] },
  { name: 'Ask', icon: 'chats', place: { on: 'chats' }, holds: ['chats', 'chat'] },
] as const satisfies {
  name: string;
  icon: Parameters<typeof Icon>[0]['name'];
  place: Place;
  holds: Place['on'][];
}[];

/** Beside the screens of one project. */
export function Inside({
  project,
  projects,
  place,
  state,
}: {
  project: Project;
  projects: readonly Project[];
  place: Place;
  state: State;
}) {
  const { board, signal, agents, profile } = state.facts;
  const works = working(state);
  const unread = profile?.found === null;
  const waiting = (all: readonly { closed?: unknown }[] = []) =>
    all.filter(({ closed }) => !closed).length;
  const ends: Partial<Record<Place['on'], number>> = {
    overview: totalWaiting(state.facts),
    tasks: waiting(board?.tasks),
    drafts: waiting(signal?.drafts),
  };
  const leads = (there: Place) => to(project.name, there);
  const at = place.on === 'agent' ? place.who : null;
  const settings =
    place.on === 'team' ||
    !!at ||
    place.on === 'new-agent' ||
    place.on === 'settings' ||
    place.on === 'pulse';
  const work = ['tasks', 'task', 'new-task', 'changes', 'pulls', 'activity'].includes(place.on);
  const mail = place.on === 'mailbox' || place.on === 'drafts';
  const showMail = mail || !!state.facts.mail?.length || !!signal?.drafts.length;
  const row = (screen: (typeof SCREENS)[number]) => (
    <Row
      key={screen.name}
      href={leads(screen.place)}
      on={(screen.holds as readonly Place['on'][]).includes(place.on)}
      mark={<Icon name={screen.icon} size={20} />}
      end={ends[screen.place.on]}
      locked={unread && screen.place.on !== 'overview'}
    >
      {screen.name}
    </Row>
  );

  return (
    <Side>
      <Picker
        monogram
        label="Switch project"
        chosen={project.name}
        items={[
          ...projects.map(({ name }) => {
            const on = name === project.name;
            return {
              key: name,
              text: (
                <>
                  {name}
                  {on && <Icon name="check" />}
                </>
              ),
              href: to(name, on ? place : { on: 'overview' }),
              on,
            };
          }),
          {
            key: '#/projects',
            text: (
              <>
                <Icon name="projects" />
                All projects
              </>
            ),
            href: hashOf({ at: 'projects' }),
            on: false,
          },
        ]}
      />
      <div>
        {SCREENS.filter((s) => ['overview', 'tasks', 'chats'].includes(s.place.on)).map(row)}
        {showMail && (
          <Row
            href={leads(
              ends.drafts || !state.facts.mail?.length
                ? { on: 'drafts', tab: 'waiting', id: null }
                : { on: 'mailbox', talk: null },
            )}
            on={mail}
            mark={<Icon name="mailbox" size={20} />}
            end={ends.drafts}
            locked={unread}
          >
            Mail
          </Row>
        )}
      </div>
      {work && (
        <div className="side-group">
          <p>Work</p>
          {SCREENS.filter(
            ({ place }) =>
              place.on === 'activity' ||
              (project.repo && (place.on === 'changes' || place.on === 'pulls')),
          ).map(row)}
        </div>
      )}
      {mail && (
        <div className="side-group">
          <p>Mail</p>
          {SCREENS.filter(({ place }) => place.on === 'drafts' || place.on === 'mailbox').map(
            (s) => (
              <Row
                key={s.name}
                href={leads(s.place)}
                on={false}
                mark={<Icon name={s.icon} />}
                locked={unread}
              >
                {s.name}
              </Row>
            ),
          )}
        </div>
      )}
      {settings && (
        <div className="team-nav">
          <a
            href={leads({ on: 'team' })}
            aria-current={place.on === 'team' ? 'page' : undefined}
            className={
              at || place.on === 'new-agent' || place.on === 'pulse' ? 'selected' : undefined
            }
            {...(unread && unavailable)}
          >
            <Icon name="team" size={20} />
            Agents
          </a>
          <div role="group" aria-labelledby="side-agents">
            <p id="side-agents">Agents</p>
            {FIVE.map((who) => (
              <Row
                key={who}
                href={leads({ on: 'agent', who })}
                on={at === who}
                mark={<Dot who={who} />}
                sub={roleOf(who)}
                end={
                  (who === 'forge'
                    ? works.forge !== null
                    : who === 'beacon'
                      ? works.beacon || works.beaconWork !== null
                      : works[who]) && 'Working'
                }
                locked={unread}
              >
                {nameOf(who)}
              </Row>
            ))}
            {agents?.agents.map(({ id, name }) => (
              <Row
                key={id}
                href={leads({ on: 'agent', who: id })}
                on={at === id}
                mark={<Dot who={id} />}
                end={works.own.some((one) => one.id === id) && 'Working'}
                locked={unread}
              >
                {name}
              </Row>
            ))}
            <Row
              href={leads({ on: 'new-agent' })}
              on={place.on === 'new-agent'}
              mark={<Icon name="add" />}
              locked={unread}
            >
              Add agent
            </Row>
          </div>
        </div>
      )}
      <div className="last">
        <Row
          href={leads({ on: 'settings' })}
          on={place.on === 'settings'}
          mark={<Icon name="settings" size={20} />}
        >
          Settings
        </Row>
      </div>
    </Side>
  );
}
