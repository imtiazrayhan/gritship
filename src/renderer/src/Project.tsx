import { Screens, TeamScreen, PulseScreen } from './Team';
import { Studio } from './Studio';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { AiState } from '../../shared/ai';
import type { Project as Shared } from '../../shared/project';
import { ActivityScreen } from './ActivityScreen';
import { BeaconScreen } from './BeaconScreen';
import { Boundary } from './Boundary';
import { PullsScreen } from './PullsScreen';
import { ChangesScreen } from './ChangesScreen';
import { ChatScreen } from './ChatScreen';
import { ChatsScreen } from './ChatsScreen';
import { ended, openDesk, type Facts, type Screen } from './desk';
import { DraftsScreen } from './DraftsScreen';
import { ForgeScreen } from './ForgeScreen';
import { HelmScreen } from './HelmScreen';
import { MailboxScreen } from './MailboxScreen';
import { NewAgentScreen } from './NewAgentScreen';
import { NewTaskScreen } from './NewTaskScreen';
import { OverviewScreen } from './OverviewScreen';
import { OwnScreen } from './OwnScreen';
import { BROKEN } from './owning';
import { Head, nameOf } from './Parts';
import { refusal } from './planning';
import { RadarScreen } from './RadarScreen';
import { landed, screenOf, to, type Place, type There } from './route';
import { SettingsScreen } from './SettingsScreen';
import { Shell } from './Shell';
import { Inside } from './Sidebar';
import { SignalScreen } from './SignalScreen';
import { StartForge } from './StartForge';
import { TaskScreen } from './TaskScreen';
import { TasksScreen } from './TasksScreen';

const FIVE = {
  helm: HelmScreen,
  radar: RadarScreen,
  forge: ForgeScreen,
  beacon: BeaconScreen,
  signal: SignalScreen,
};

/** The screen of a place. */
function drawn(place: Place, screen: Screen): ReactNode {
  switch (place.on) {
    case 'progress':
      return <OverviewScreen {...screen} progress />;
    case 'studio':
      return <Studio {...screen} item={place.item} />;
    case 'screens':
      return <Screens {...screen} />;
    case 'team':
      return <TeamScreen {...screen} />;
    case 'pulse':
      return <PulseScreen {...screen} />;
    case 'overview':
      return <OverviewScreen {...screen} chat={place.chat ?? null} agent={place.agent} />;
    case 'chats':
      return <ChatsScreen agent={place.agent} key={screen.desk.project.name} {...screen} />;
    case 'chat':
      return <ChatScreen {...screen} id={place.id} message={place.message} />;
    case 'tasks':
      return <TasksScreen {...screen} tab={place.tab} />;
    case 'task':
      return <TaskScreen {...screen} id={place.id} />;
    case 'new-task':
      return <NewTaskScreen {...screen} />;
    case 'pulls':
      return <PullsScreen review={place.review} key={screen.desk.project.name} {...screen} />;
    case 'changes':
      return <ChangesScreen {...screen} />;
    case 'drafts':
      return <DraftsScreen {...screen} tab={place.tab} id={place.id} />;
    case 'mailbox':
      return <MailboxScreen {...screen} talk={place.talk} />;
    case 'activity':
      return <ActivityScreen {...screen} who={place.who} />;
    case 'agent': {
      const its = { ...screen, state: { ...screen.state, facts: ended(screen.state) } };
      if (typeof place.who === 'number') return <OwnScreen {...its} who={place.who} />;
      const Agent = FIVE[place.who];
      return <Agent {...its} />;
    }
    case 'new-agent':
      return <NewAgentScreen {...screen} />;
    case 'settings':
      return <SettingsScreen {...screen} tab={place.tab} connect={place.connect} />;
  }
}

/** What a place is called while its own screen cannot be drawn. */
function called(place: Place, { board, agents, chats }: Facts): string {
  switch (place.on) {
    case 'chat': {
      const who = chats?.chats.find(({ id }) => id === place.id)?.who;
      if (who === 'team') return nameOf(who);
      return who ? `Chat with ${nameOf(who)}` : `Chat ${place.id}`;
    }
    case 'task':
      return board?.tasks.find(({ id }) => id === place.id)?.title ?? `Task ${place.id}`;
    case 'overview':
      return 'Today';
    case 'tasks':
      return 'Work';
    case 'chats':
      return 'Ask';
    case 'team':
      return 'Agents';
    case 'studio':
      return 'Review queue';
    case 'screens':
      return 'All screens';
    case 'pulls':
      return 'Pull requests';
    case 'new-task':
      return 'Add task';
    case 'agent': {
      const { who } = place;
      if (typeof who !== 'number') return nameOf(who);
      return agents?.agents.find(({ id }) => id === who)?.name ?? `Agent ${who}`;
    }
    case 'new-agent':
      return 'Add agent';
    default:
      return place.on[0]?.toUpperCase() + place.on.slice(1);
  }
}

/** A place whose screen has nothing to show: why, and the way on. */
function Instead({
  title,
  why,
  problem = false,
  href,
  link,
}: Record<'title' | 'why' | 'href' | 'link', string> & {
  /** True when something is broken, and not only gone. */
  problem?: boolean;
}) {
  return (
    <>
      <Head title={title} />
      <p className={problem ? 'note problem' : 'note'}>
        {why} <a href={href}>{link}</a>
      </p>
    </>
  );
}

/** A project as it is now, at one place. */
export function View({
  place,
  projects,
  openPalette,
  ...screen
}: Screen & { place: Place; projects: readonly Shared[]; openPalette?: () => void }) {
  const { project } = screen.desk;
  const { facts } = screen.state;
  const ids = (all: readonly { id: number }[] | undefined) => all?.map(({ id }) => id) ?? null;
  const there: There = {
    tasks: ids(facts.board?.tasks),
    drafts: ids(facts.signal?.drafts),
    agents: ids(facts.agents?.agents),
    // A file that cannot be read tells of no chat that it is gone.
    chats: facts.chats?.readable ? ids(facts.chats.chats) : null,
  };
  const land = landed(place, there);
  // Then the list of the agents is empty, and that does not tell whether this one is gone.
  const broken = place.on === 'agent' && facts.agents?.readable === false;
  // Only a reading fills the other screens, and the overview shows how it goes and has the button
  // for it. The connections of mail and the services in Settings need none.
  const unread =
    facts.profile?.found === null &&
    place.on !== 'overview' &&
    place.on !== 'settings' &&
    place.on !== 'screens';

  return (
    <Shell
      openPalette={openPalette}
      project={{ ...screen, place }}
      side={<Inside project={project} projects={projects} place={place} state={screen.state} />}
    >
      <StartForge desk={screen.desk} state={screen.state} />
      {unread ? (
        <Instead
          title={called(place, facts)}
          why="GritShip has not read this project yet."
          href={to(project.name, { on: 'overview' })}
          // The first reading of a project begins by itself, and then there is nothing to press.
          link={screen.state.doing.read ? 'Show Today' : 'Open Today to read this project'}
        />
      ) : land.on !== place.on ? (
        <Instead
          title={called(place, facts)}
          why={
            place.on === 'task'
              ? refusal('gone', null)
              : place.on === 'chat'
                ? 'This chat is not in the project any more.'
                : broken
                  ? BROKEN
                  : 'This agent is not in the project any more.'
          }
          problem={broken}
          href={to(project.name, land)}
          link={
            place.on === 'task'
              ? 'Back to Work'
              : place.on === 'chat'
                ? 'Back to Ask'
                : 'Show Today'
          }
        />
      ) : (
        // Another screen begins with nothing that was opened on the last one. What was typed there is
        // in typed.ts.
        <Boundary
          key={screenOf({ at: 'project', name: project.name, place })}
          title={called(place, facts)}
        >
          {drawn(land, screen)}
        </Boundary>
      )}
    </Shell>
  );
}

/** A project that is open. App.tsx gives each project its own, with the name as the `key`. */
export function Project({
  project,
  projects,
  ai,
  place,
  openPalette,
}: {
  openPalette?: () => void;
  project: Shared;
  projects: readonly Shared[];
  ai: AiState;
  place: Place;
}) {
  const [desk] = useState(() => openDesk(project, window.gritship));
  const state = useSyncExternalStore(desk.listen, desk.now);
  const screen = screenOf({ at: 'project', name: project.name, place });
  // A tab is the same screen, so it does not matter with which one the user came or left. The card
  // of the overview is left with its chat: what was said under its field is about that chat.
  const card = place.on === 'overview' ? (place.chat ?? null) : null;
  useEffect(() => () => desk.leave(place), [desk, screen, card]);

  return (
    <View
      openPalette={openPalette}
      desk={desk}
      state={state}
      ai={ai}
      place={place}
      projects={projects}
    />
  );
}
