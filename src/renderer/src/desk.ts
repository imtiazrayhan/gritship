// The one owner of what the page knows of a project, and of what the user asks for there. It
// stands above the screens, so that a change of the screen loses nothing: no run that goes on, no
// answer that is on its way, and no word about an email that may be out. It is no part of React,
// so it can be tested without a window. Project.tsx opens one for each project.
import type { Acting } from '../../shared/acting';
import type { Entry } from '../../shared/activity';
import type { Agent, Agents, Kept, Often, Source, Words } from '../../shared/agents';
import type { AiState } from '../../shared/ai';
import type { Beacon } from '../../shared/beacon';
import type { Board, Changed, Closed, Own, Ran, TaskEdit } from '../../shared/board';
import type { Bridge } from '../../shared/bridge';
import type { Chats, Destination } from '../../shared/chat';
import type { Choice } from '../../shared/feature';
import type { Forge, Pair, Patch, Preview } from '../../shared/forge';
import type { Helm, Quiet } from '../../shared/helm';
import type {
  Connection,
  Drafted,
  Form,
  Mailbox,
  Opened,
  Service,
  Writing,
} from '../../shared/mail';
import type { Inbox, InboxAction, InboxResult } from '../../shared/inbox';
import type { OutreachAction, OutreachResult } from '../../shared/outreach';
import type { ProfileEdit, Profile, Read } from '../../shared/profile';
import type { Project } from '../../shared/project';
import type { Release } from '../../shared/release';
import type { Sentinel } from '../../shared/sentinel';
import type { Services } from '../../shared/services';
import type { Signal, Sought } from '../../shared/signal';
import type { Line } from './beaconing';
import { keyOf, sending, sent as went, unanswered, UNSHOWN } from './conversing';
import { untaken } from './chatting';
import { refusal as unstarted, unturned } from './forging';
import { BROKEN, KINDS, snag } from './mailing';
import { refusal as unkept } from './owning';
import { makerOf, refusal } from './planning';
import { trouble } from './reading';
import type { Place } from './route';
import { refusal as unmarked, unopened, unsent } from './signaling';
import { idle, timed, type Timer } from './steering';
import { forget } from './typed';

/** The time between two looks at what changes by itself: the board, and what the agents do. */
export const LOOK = 10_000;

/**
 * True while nobody can see the page: its window is hidden, in the Dock, or behind other windows.
 * A page that gets what the user types is seen, whatever the browser side says of it.
 */
const unseen = (): boolean =>
  typeof document !== 'undefined' && document.hidden && !document.hasFocus();

/**
 * Has `glance` look every 10 seconds, until the returned function is called. A look has the app
 * read the files of a project anew, and the app does its other work in the same line. So there is
 * none while nobody can see what it finds, and one at once when the page is seen again.
 */
export function looking(glance: () => void): () => void {
  const look = () => {
    if (!unseen()) glance();
  };
  const timer = setInterval(look, LOOK);
  const page = typeof document === 'undefined' ? null : document;
  page?.addEventListener('visibilitychange', look);
  return () => {
    clearInterval(timer);
    page?.removeEventListener('visibilitychange', look);
  };
}

/** What the app said of a project. A part is null until the app answered for it. */
export interface Facts {
  /**
   * What an AI understood of the project: `found` is null when none read it yet. `starts` is there
   * for a new project whose agents start by themselves once it was read.
   */
  profile: { found: Profile | null; starts?: true } | null;
  board: Board | null;
  helm: Helm | null;
  /** The last local GitHub report. No network refresh on navigation. */
  pulls?: Pick<Sentinel, 'at' | 'pulls' | 'error'> | null;
  /** At rest until the app said otherwise. */
  forge: Forge;
  beacon: Beacon | null;
  signal: Signal | null;
  agents: Agents | null;
  /** What the agents did, the newest first. */
  log: Entry[] | null;
  /** The chats of the user with the agents, and what each agent was told for all its runs. */
  chats: Chats | null;
  release: Release | null;
  services: Services | null;
  /** The mail connections. They belong to no project, and Settings and the drafts show them. */
  mail: Connection[] | null;
}

/** What the user asked for and what is on its way. A key is there only while it is. */
export interface Doing {
  read: 'read' | 'save';
  radar: true;
  beacon: true;
  signal: true;
  /** The number of the agent of the user for whose run the page waits. */
  agent: number;
  helm:
    | 'social'
    | 'autonomy'
    | 'turn'
    | 'give'
    | 'content'
    | 'budget'
    | Timer
    | 'resume'
    | 'quiet'
    | 'look';
  /** The answer to the question whether Forge starts the work. */
  answer: true;
  /** The number of the task that is changed, or null for a new one. */
  task: number | null;
  /** The number of the agent of the user that is changed, or null for a new one. */
  tend: number | null;
  release: true;
  /** The script that tests the live site after a release is saved. */
  script: true;
  services: true;
  /** The number of the draft that something is done with. */
  draft: number;
  /** The kind of mail connection that is being made. */
  mail: Service;
  /** The mail of the user is read for the list of the Mailbox. */
  mailbox: true;
  /** The conversation of the Mailbox that is read, by `keyOf`. */
  talk: string;
  /** The conversation of the Mailbox in which an answer of the user is on its way, by `keyOf`. */
  reply: string;
  /** The number of the chat that a message is sent in, or null for a new chat. */
  chat: number | null;
}

/** What the page says about something that the user asked for: why it was not done, in most cases. */
export interface Said {
  read: string;
  radar: string;
  beacon: string;
  signal: string;
  /** `at` is the number of the agent whose run failed, or null while the app cannot name any. */
  agent: { at: number | null; text: string };
  /** Why the page cannot show what the agents did. */
  log: string;
  helm: Line;
  answer: string;
  /** `at` is the number of the task, or null for a new one. */
  task: { at: number | null; text: string };
  /** `at` is the number of the agent, or null for a new one. */
  tend: { at: number | null; text: string };
  release: string;
  script: string;
  services: { at: keyof Services; text: string };
  draft: { at: number; text: string };
  mail: { at: Service; text: string };
  /** Why the app could not be asked for the Mailbox, or could not open a conversation at its service. */
  mailbox: string;
  /** `at` is the number of the chat, or null for a new one. */
  chat: { at: number | null; text: string };
}

/** How a run ended, by its agent. One of the user's own has its number. */
export interface Ends {
  radar?: Ran | null;
  beacon?: Ran | null;
  signal?: Sought | null;
  [own: number]: Ran | null;
}

/** Everything that the page knows of one project now. A new value for each change, so React sees it. */
export interface State {
  facts: Facts;
  doing: Partial<Doing>;
  said: Partial<Said>;
  /**
   * What is said of the sending of a draft, by its number. Each draft has its own, and a change of
   * the screen does not take it away: an email that may be out is never forgotten.
   */
  posted: Partial<Record<number, Line>>;
  /**
   * The Mailbox of the project as it was read last, and its conversations that were read, by
   * `keyOf`. Neither is there before the user opened the Mailbox. The app keeps no mail, so this
   * is all there is of it: it stays while the project is open, and a change of the screen does
   * not take it away.
   */
  mailbox?: Mailbox;
  inbox?: Inbox | null;
  talks?: Partial<Record<string, Opened>>;
  /**
   * What is said of the sending of an answer, by the `keyOf` of its conversation. It stays until
   * the next sending there: after an answer of which nobody knows whether it went out, the user
   * has to read that before a second try.
   */
  replies?: Partial<Record<string, Line>>;
  /**
   * How the runs ended that the user started here. The app says only once why a run did not begin,
   * and has it on no record, so the facts forget it at the next look.
   */
  ends?: Ends;
  /**
   * What the agents do at this moment, as their AI tools say it. The app sends it each time one
   * does something else than before. Not there before the app said it.
   */
  acting?: Acting;
}

/** What the user can have done. A promise of a boolean is true when it was done, so that a form knows when to empty. */
export interface Acts {
  read(): void;
  correct(words: ProfileEdit): void;
  radar(): void;
  beacon(): void;
  signal(): void;
  /** Turns a switch of Helm: its own, or one with which it has another agent work. */
  turn(which: 'turn' | 'give' | 'content' | 'budget' | Timer, on: boolean): void;
  /** Sets the hours in which Helm starts nothing by itself, or takes them away with null. */
  quiet(hours: Quiet | null): void;
  resume(
    review?: { task: number; used: number },
    another?: import('../../shared/one').AnotherAction,
  ): void;
  social(): void;
  autonomy(choice: NonNullable<Helm['autonomy']> | 'standard'): void;
  look(): void;
  /** Says whether Forge starts the work of a new project. It does nothing while nobody is asked. */
  answer(start: boolean): void;
  close(id: number, as: Closed['as']): void;
  reopen(id: number): void;
  comment(id: number, words: string): Promise<boolean>;
  /** Adds a task of the user. The number that it got, or null when it was not added. */
  addTask(own: Own): Promise<number | null>;
  editTask(id: number, patch: TaskEdit): Promise<boolean>;
  /**
   * Has Forge change the code for a task, or only run the checks again, or only push the
   * change. fix: has the agent that made the change go on with it, and correct it.
   */
  forge(id: number, step: 'code' | 'checks' | 'push' | 'fix' | 'revise', mode?: 'local'): void;
  /** Has Beacon write or edit content for a content task. */
  beaconWork(id: number, mode?: 'local'): void;
  discard(id: number): void;
  /** What git shows of the change to one file of a task, or why it shows none. It never fails. */
  patch(id: number, file: string): Promise<Patch>;
  /** Opens the pull request of a task on GitHub, or the page there on which it is made. */
  pull(id: number): void;
  /** The pictures of a change. It never fails: none says nothing. */
  pictures(id: number): Promise<Pair[]>;
  /** What GitHub knows of the preview of a pushed change. It never fails: null says nothing. */
  preview(id: number): Promise<Preview>;
  /** Opens the preview of a pushed change in the browser of the user. */
  visit(id: number): void;
  reveal(id: number): void;
  openFolder(id: number): void;
  release(on: boolean, url: string): void;
  script(name: string, workflow?: string): void;
  /** Updates the single Live Website URL shared by Page Speed and Auto-deploy. */
  setLiveUrl(url: string): Promise<{ ok: true } | { ok: false; text: string }>;
  serve(what: Source, on: boolean): void;
  speed(on: boolean, url: string): void;
  run(id: number): void;
  /** Adds an agent of the user. The number that it got, or null when it was not added. */
  addAgent(words: Words): Promise<number | null>;
  changeAgent(id: number, words: Words): Promise<boolean>;
  removeAgent(id: number): Promise<boolean>;
  pace(id: number, often: Often): void;
  reads(id: number, what: Source, on: boolean): void;
  mark(id: number, as: 'sent' | 'dismissed'): void;
  outreach(action: OutreachAction): Promise<OutreachResult>;
  /** Saves inline edits to a waiting Signal draft. Returns true when saved. */
  editDraft(id: number, words: { subject: string; body: string }): Promise<boolean>;
  /** Opens a draft in the mail program of the user, or the page of its address in the browser. */
  open(id: number, what: 'mail' | 'page'): void;
  send(id: number, service: Service): void;
  connect(form: Form): void;
  disconnect(service: Service): void;
  signature(service: Service, text: string): void;
  /** Stops any AI or check subprocess currently running for this project. */
  stop(): void;
  /** Switches Helm autopilot off across every project. */
  pauseAll(): void;
  /** Removes this project from GritShip (leaves user's own GitHub repo and working folder untouched). */
  removeProject(): Promise<{ ok: true } | { ok: false; why: string }>;
  /** Reads the Mailbox of the project now: the conversations of each mail connection. */
  mailbox(): void;
  changeInbox(action: InboxAction): Promise<InboxResult>;
  onMail(refresh: () => void): () => void;
  /** Reads one conversation of the Mailbox now. */
  talk(service: Service, id: string): void;
  /** Null if the conversation or connection is gone. */
  draftReply(service: Service, id: string, request?: Writing): Promise<Drafted | null>;
  /**
   * Sends the answer of the user in a conversation. `to` is the address that the screen shows for
   * it. True when the service took the answer.
   */
  reply(service: Service, id: string, to: string, text: string): Promise<boolean>;
  /** Opens a conversation at its service, in the browser of the user. */
  show(service: Service, id: string): void;
  /**
   * Sends a message to an agent: in a chat that is there, or in a new one. The number of the chat
   * when the message was taken, and null when it was not. The answer comes later.
   */
  tell(to: Destination, words: string): Promise<number | null>;
  decide(chat: number, proposal: string, choice: Choice): void;
  /** Has done what an answer waits for with a button. `at` is the moment of that answer. */
  allow(chat: number, at: string, choice?: 'dismiss'): void;
  /** Takes away one thing that an agent was told for all its runs. The chat says why when it did not work. */
  forget(direction: number, chat: number): void;
}

export interface Desk {
  project: Project;
  now(): State;
  /**
   * Tells of each change until the returned function is called. The first listener starts the
   * looks at the app, and they stop when the last one leaves.
   */
  listen(heard: () => void): () => void;
  /**
   * Called when the user leaves the screen of a place. What was said of a press goes away once it
   * stood there to be read, and so does why a run did not begin. How any other run ended stays,
   * and so does every word about the sending of a draft.
   */
  leave(place: Place): void;
  acts: Acts;
}

/** What each screen of a project gets. A place that names one thing gives its number or its view too. */
export interface Screen {
  desk: Desk;
  state: State;
  ai: AiState;
}

/**
 * What is said of a run, which can end while the user is on another screen, of a part that the app
 * could not be asked for, and in the question at the top of every screen. It stays until the next
 * try.
 */
type Stays = 'read' | 'radar' | 'beacon' | 'signal' | 'agent' | 'log' | 'answer';

/**
 * True for a place whose screen shows what is said at a spot. An answer can come after the user
 * left the screen of the press, so nothing goes away before the user saw it. Project.test.tsx draws
 * each screen and holds it to this.
 */
const STANDS: {
  [K in Exclude<keyof Said, Stays>]: (said: Said[K], place: Place, project: Project) => boolean;
} = {
  // The screens with a switch of Helm say why it was not turned, and no other word of Helm. A task
  // has the button that asks Helm to look.
  helm: ({ problem }, place, { repo }) =>
    place.on === 'task' ||
    place.on === 'studio' ||
    (problem && (place.on === 'overview' || place.on === 'progress' || place.on === 'settings')) ||
    (place.on === 'agent' &&
      (place.who === 'helm' ||
        (problem && (place.who === 'radar' || place.who === 'beacon' || place.who === 'signal')) ||
        (problem && place.who === 'forge' && repo !== null))),
  task: ({ at }, { on }) =>
    on === 'task' || on === 'tasks' || (on === 'new-task' && at === null) || on === 'studio',
  tend: ({ at }, place) =>
    at === null ? place.on === 'new-agent' : place.on === 'agent' && place.who === at,
  release: (_, place) => place.on === 'agent' && place.who === 'forge',
  script: (_, place) => place.on === 'agent' && place.who === 'forge',
  services: (_, { on }) => on === 'settings',
  draft: (_, { on }) => on === 'drafts' || on === 'studio',
  mail: (_, { on }) => on === 'settings',
  mailbox: (_, { on }) => on === 'mailbox',
  // Under the field in which the message was written: the card of the overview, or the bar of
  // the chat.
  chat: ({ at }, place) =>
    place.on === 'overview'
      ? (place.chat ?? null) === at
      : place.on === 'chats'
        ? at === null
        : place.on === 'chat' && place.id === at,
};

/** What is still said after the user left a place. */
export function after(said: Partial<Said>, place: Place, project: Project): Partial<Said> {
  const left = { ...said };
  const leave = <K extends keyof typeof STANDS>(spot: K) => {
    const what = said[spot];
    if (what !== undefined && STANDS[spot](what, place, project)) delete left[spot];
  };
  for (const spot of Object.keys(STANDS) as (keyof typeof STANDS)[]) leave(spot);
  return left;
}

/** The later end of two runs. `saved` is the one on record, and `said` the one that the user was told. */
const later = <L extends { at: string }>(saved: L | null, said: L | null | undefined): L | null =>
  said && !(saved && Date.parse(saved.at) >= Date.parse(said.at)) ? said : saved;

/**
 * What the screen of an agent shows: the facts, with a run that did not begin as the last one of
 * its agent until a newer one ended. No other screen gets it: such a run added nothing, and what
 * the one before it added is still new there.
 */
export function ended({ facts, ends = {} }: State): Facts {
  const { board, beacon, signal, agents } = facts;
  return {
    ...facts,
    board: board && { ...board, last: later(board.last, ends.radar) },
    beacon: beacon && { ...beacon, last: later(beacon.last, ends.beacon) },
    signal: signal && { ...signal, last: later(signal.last, ends.signal) },
    agents: agents && {
      ...agents,
      agents: agents.agents.map((one) => ({ ...one, last: later(one.last, ends[one.id]) })),
    },
  };
}

export const words = (error: unknown) => (error instanceof Error ? error.message : String(error));
const failed = (error: unknown) => trouble('failed', words(error));

/** Opens a project. `app` is what the page asks: `window.gritship`, or a stand-in in a test. */
export function openDesk(project: Project, app: Omit<Bridge, 'ai'>): Desk {
  const { name } = project;
  let state: State = {
    facts: {
      profile: null,
      board: null,
      helm: null,
      forge: { task: null, step: null },
      beacon: null,
      signal: null,
      agents: null,
      log: null,
      chats: null,
      release: null,
      services: null,
      mail: null,
    },
    doing: {},
    said: {},
    posted: {},
  };
  const listeners = new Set<() => void>();
  /**
   * Counts what the page learned from what the user did. An answer to a look that was asked for
   * before that is older, and must not be put over it.
   */
  let stamp = 0;
  let pullRead = 0;
  let stopLooking: (() => void) | undefined;
  let stopPush: (() => void) | undefined;
  let stopActing: (() => void) | undefined;

  const set = (next: Partial<State>) => {
    state = { ...state, ...next };
    for (const heard of listeners) heard();
  };
  // The first board comes with a fresh profile. Later Radar results can come from a press or Helm.
  let checked: string | undefined;
  const update = (facts: Partial<Facts>) => {
    const previous = state.facts.board;
    set({ facts: { ...state.facts, ...facts } });
    const last = facts.board?.last;
    if (!project.repo || !last?.ok || last.at === checked) return;
    checked = last.at;
    if (!previous || !state.facts.profile?.found) return;

    void app.projects.known(name).then(
      ({ profile }) => {
        const current = state.facts.profile;
        if (!listeners.size || checked !== last.at || !current?.found) return;
        if (!profile?.intelligence || profile.read !== current.found.read) return;
        const found = { ...current.found, intelligence: profile.intelligence };
        set({ facts: { ...state.facts, profile: { ...current, found } } });
      },
      () => {
        // Keep the board and the previous suggestions. The next look can try again.
        if (checked === last.at) checked = undefined;
      },
    );
  };
  /** Puts in its place what an answer to the user said. */
  const take = (facts: Partial<Facts>) => {
    stamp++;
    update(facts);
  };
  const say = <K extends keyof Said>(spot: K, what: Said[K] | null) => {
    const said = { ...state.said };
    if (what === null) delete said[spot];
    else said[spot] = what;
    set({ said });
  };

  const end = (ends: Ends) => set({ ends: { ...state.ends, ...ends } });

  const text = (words: string) => words;

  /**
   * For each spot, why the app could not be asked, or null once it answered. Until then the part is
   * empty, and the user is told why. After that a look that fails is silent: the page shows what it
   * had, and the next look asks again.
   */
  const blind: { [K in Stays]?: Said[K] | null } = {};
  /** Asks for a part of the facts, apart from the rest, so that a fault in one does not hide the others. */
  const see = async <K extends Stays>(
    [spot, fault]: [K, (text: string) => Said[K]],
    ask: () => Promise<Partial<Facts>>,
  ) => {
    const at = stamp;
    try {
      const facts = await ask();
      // The page knows something newer than this answer, or nobody looks any more.
      if (at !== stamp || !listeners.size) return;
      update(facts);
      const why = blind[spot];
      blind[spot] = null;
      if (why && state.said[spot] === why) say(spot, null);
    } catch (error) {
      const why = blind[spot];
      if (why === null || !listeners.size) return;
      // How a run ended says more than this.
      if (state.said[spot] && state.said[spot] !== why) return;
      say(spot, (blind[spot] = fault(failed(error))));
    }
  };

  /** Asks the app for all that changes by itself, and for what an AI understood until that is known. */
  const glance = () => {
    if (!listeners.size) return;
    // First, because the app answers in the order in which it is asked: every run waits for this
    // answer, and else the screens would say for a moment that GritShip reads the project.
    const { profile } = state.facts;
    // A one-off project can still be in preflight when the first look sees an
    // empty profile. It has no pending Autopilot start to signal a retry.
    if (
      !profile ||
      ((profile.starts || state.facts.helm?.one) && !profile.found && !state.doing.read)
    ) {
      void see(['read', text], async () => {
        const known = await app.projects.known(name);
        const { profile: found, starts } = known;
        // A retry can finish between looks. Show its profile with the new state of Helm.
        const begun = profile && found && !known.reading && (await status.catch(() => null));
        if (state.facts.profile?.found || (profile && state.doing.read)) return {};
        if (!state.doing.read && listeners.size) {
          // Only wait for this reading. It can end before the app hears the question.
          if (known.reading) reading('read', () => app.projects.read(name, true));
          else if (profile && found) say('read', null);
          else if (known.failed) say('read', trouble(known.failed.why, known.failed.detail));
        }
        return { profile: starts ? { found, starts } : { found }, ...(begun && { helm: begun }) };
      });
    }
    // These three belong together: Helm and Forge name tasks of the board.
    if (project.repo && app.sentinel?.known) {
      const reading = ++pullRead;
      void app.sentinel
        .known(name)
        .catch(() => null)
        .then((report) => {
          if (reading !== pullRead || !listeners.size) return;
          const pulls = report && { at: report.at, pulls: report.pulls, error: report.error };
          set({ facts: { ...state.facts, pulls } });
        });
    }
    const status = app.helm.known(name);
    void see(['radar', text], async () => {
      const [board, helm, forge] = await Promise.all([
        app.board.known(name),
        status,
        app.forge.known(name),
      ]);
      return { board, helm, forge };
    });
    void see(['beacon', text], async () => ({ beacon: await app.beacon.known(name) }));
    void see(['signal', text], async () => ({ signal: await app.signal.known(name) }));
    void see(['agent', (words) => ({ at: null, text: words })], async () => ({
      agents: await app.agents.known(name),
    }));
    void see(['log', text], async () => ({ log: await app.activity.known(name) }));
    // Without them the card of the overview and the screens of the chats stay as they were. The
    // user is told why a message was not taken when one is sent.
    const at = stamp;
    void app.chat.known(name).then(
      (chats) => {
        if (at === stamp && listeners.size) set({ facts: { ...state.facts, chats } });
      },
      () => {},
    );
  };

  /** Asks once for what only the user changes, here. */
  const first = () => {
    void app.mailbox?.inbox?.(name).then(
      (inbox) => {
        if (state.inbox === undefined) set({ inbox });
      },
      () => set({ inbox: null }),
    );
    // A job can run already, and its tool says only what it does next.
    void app.acting?.known(name).then(
      (acting) => set({ acting }),
      () => {},
    );
    // Without one of these the page shows no switch, and the engine reads the file by itself.
    void app.release.known(name).then(
      (release) => set({ facts: { ...state.facts, release } }),
      () => {},
    );
    void app.services.known(name).then(
      (services) => set({ facts: { ...state.facts, services } }),
      () => {},
    );
    void app.mail.known(name).then(
      (mail) => set({ facts: { ...state.facts, mail } }),
      // Without them the page is as it is for a user who connected none.
      () => set({ facts: { ...state.facts, mail: [] } }),
    );
  };

  /**
   * One thing that the user asked for: `doing` says so while it is on its way, and what was said
   * of the last try goes away. What `ask` throws is said at the same spot. After it everything is
   * looked at once: the clock of Helm, the board and the log can all have moved.
   */
  const act = async <D extends keyof Doing, S extends keyof Said>(
    [doing, what]: [D, Doing[D]],
    [spot, fault]: [S, (text: string) => Said[S]],
    ask: () => Promise<void>,
  ): Promise<void> => {
    set({ doing: { ...state.doing, [doing]: what } });
    say(spot, null);
    try {
      await ask();
    } catch (error) {
      say(spot, fault(failed(error)));
    } finally {
      // Something else can be on its way at this spot by now, such as another draft.
      if (state.doing[doing] === what) {
        const left = { ...state.doing };
        delete left[doing];
        set({ doing: left });
      }
      glance();
    }
  };

  /** How often a mail connection was made or removed here. */
  let joins = 0;
  /** Takes the mail connections as they are now, after the user made or removed one. */
  const joined = (mail: Connection[]) => {
    joins++;
    take({ mail });
    // What was read is the mail of an account that may not be connected any more.
    set({ mailbox: undefined, talks: undefined, replies: undefined });
    // A look that still goes on is at that account too. The next one does not wait for it.
    const doing = { ...state.doing };
    delete doing.mailbox;
    delete doing.talk;
    delete doing.reply;
    set({ doing });
  };
  /** An answer about mail, unless the connections changed since it was asked for: then none comes. */
  const fresh = <T>(ask: Promise<T>): Promise<T> => {
    const at = joins;
    return new Promise((done, no) => {
      ask.then(
        (answer) => {
          if (at === joins) done(answer);
        },
        (error: unknown) => {
          if (at === joins) no(error);
        },
      );
    });
  };

  const reading = (what: Doing['read'], ask: () => Promise<Read>) =>
    void act(['read', what], ['read', text], async () => {
      const did = await ask();
      if (!did.ok) return say('read', trouble(did.why, did.detail));
      // The agents of a new project begin now. Asked before the page says that the project was
      // read: else it would show for a moment that none of them does anything.
      const { profile, helm } = state.facts;
      const begun = profile?.starts && (await app.helm.known(name).catch(() => null));
      take({ profile: { found: did.profile }, helm: begun || helm });
    });

  /** Makes a change to the board. Null when it was not made. */
  const change = async (id: number | null, ask: () => Promise<Changed>): Promise<Board | null> => {
    let board: Board | null = null;
    await act(['task', id], ['task', (words) => ({ at: id, text: words })], async () => {
      const did = await ask();
      if (did.ok) take({ board: (board = did.board) });
      else say('task', { at: id, text: refusal(did.why, did.detail) });
    });
    return board;
  };

  /** Makes a change to the agents of the user. Null when it was not made. */
  const tend = async (id: number | null, ask: () => Promise<Kept>): Promise<Agent[] | null> => {
    let kept: Agent[] | null = null;
    await act(['tend', id], ['tend', (words) => ({ at: id, text: words })], async () => {
      const limits = state.facts.agents?.limits;
      const did = await ask();
      if (did.ok) {
        take({ agents: did.agents });
        kept = did.agents.agents;
      } else if (limits) say('tend', { at: id, text: unkept(did.why, did.detail, limits) });
    });
    return kept;
  };

  /** Does one thing with a draft. `ask` gives the reason why it was not done, or null. */
  const draft = (id: number, ask: () => Promise<string | null>) =>
    act(['draft', id], ['draft', (words) => ({ at: id, text: words })], async () => {
      const why = await ask();
      if (why) say('draft', { at: id, text: why });
    });

  const acts: Acts = {
    read: () => reading('read', () => app.projects.read(name)),
    correct: (words) => reading('save', () => app.projects.correct(name, words)),
    radar: () =>
      void act(['radar', true], ['radar', text], async () => {
        end({ radar: null });
        const board = await app.board.run(name);
        end({ radar: board.last });
        take({ board });
      }),
    beacon: () =>
      void act(['beacon', true], ['beacon', text], async () => {
        end({ beacon: null });
        const beacon = await app.beacon.run(name);
        end({ beacon: beacon.last });
        // Beacon files on the board, so the board is read again.
        take({ beacon, board: await app.board.known(name) });
      }),
    signal: () =>
      void act(['signal', true], ['signal', text], async () => {
        end({ signal: null });
        const signal = await app.signal.run(name);
        end({ signal: signal.last });
        take({ signal });
      }),
    run: (id) =>
      void act(['agent', id], ['agent', (words) => ({ at: id, text: words })], async () => {
        end({ [id]: null });
        const agents = await app.agents.run(name, id);
        end({ [id]: agents.agents.find((one) => one.id === id)?.last ?? null });
        take({ agents, board: await app.board.known(name) });
      }),
    turn: (which, on) =>
      void act(['helm', which], ['helm', (words) => ({ text: words, problem: true })], async () =>
        take({ helm: await app.helm[which === 'give' ? 'forge' : which](name, on) }),
      ),
    social: () =>
      void act(
        ['helm', 'social'],
        ['helm', (words) => ({ text: words, problem: true })],
        async () => take({ helm: await app.helm.social(name) }),
      ),
    autonomy: (choice) =>
      void act(
        ['helm', 'autonomy'],
        ['helm', (words) => ({ text: words, problem: true })],
        async () => {
          const helm = await app.helm.autonomy(name, choice);
          take({
            helm,
            board: await app.board.known(name),
            release: await app.release.known(name),
          });
        },
      ),
    resume: (review, another) =>
      void act(
        ['helm', 'resume'],
        ['helm', (words) => ({ text: words, problem: true })],
        async () => {
          const helm = review
            ? await app.helm.reviewAgain(name, review.task, review.used)
            : another
              ? await app.helm.resume(name, another)
              : await app.helm.resume(name);
          take({ helm });
        },
      ),
    quiet: (hours) =>
      void act(['helm', 'quiet'], ['helm', (words) => ({ text: words, problem: true })], async () =>
        take({ helm: await app.helm.quiet(name, hours) }),
      ),
    look: () =>
      void act(
        ['helm', 'look'],
        ['helm', (words) => ({ text: words, problem: true })],
        async () => {
          const before = state.facts.helm?.rounds[0]?.at;
          const helm = await app.helm.round(name);
          take({ helm, board: await app.board.known(name) });
          // A round in which Helm did something is in its list. Of any other, the user is told here.
          if (helm.rounds[0]?.at === before) {
            say('helm', {
              text: idle(
                helm.waits.length,
                helm.forge.on,
                timed(helm),
                helm.radar.on,
                helm.content?.on,
              ),
              problem: false,
            });
          }
        },
      ),
    stop: () => {
      void app.projects.stop(name).finally(() => void glance());
    },
    removeProject: async () => {
      try {
        const gone = await app.projects.remove(name);
        if (gone.ok) forget(name);
        return gone;
      } catch (error) {
        return { ok: false, why: words(error) };
      }
    },
    pauseAll: () =>
      void act(
        ['helm', 'turn'],
        ['helm', (words) => ({ text: words, problem: true })],
        async () => {
          await app.helm.pauseAll();
          take({ helm: await app.helm.known(name) });
          say('helm', {
            text: 'Automatic starts paused in all projects. Current jobs can finish.',
            problem: false,
          });
        },
      ),
    answer: (start) => {
      // The first answer counts. A second press can come before the app has taken the first.
      if (state.doing.answer || state.facts.helm?.asks !== true) return;
      void act(['answer', true], ['answer', text], async () =>
        take({ helm: await app.helm.answer(name, start) }),
      );
    },
    close: (id, as) => void change(id, () => app.board.close(name, id, as)),
    reopen: (id) => void change(id, () => app.board.reopen(name, id)),
    comment: async (id, words) =>
      (await change(id, () => app.board.comment(name, id, words))) !== null,
    // The newest task of the user is the one that was added: no number is given twice.
    addTask: async (own) =>
      (await change(null, () => app.board.add(name, own)))?.tasks.findLast(({ by }) => by === 'you')
        ?.id ?? null,
    editTask: async (id, patch) =>
      (await change(id, () => app.board.edit(name, id, patch))) !== null,
    discard: (id) => void change(id, () => app.forge.discard(name, id)),
    patch: (id, file) =>
      app.forge
        .patch(name, id, file)
        .catch((error: unknown) => ({ ok: false, why: 'failed', detail: words(error) })),
    forge: (id, step, mode) => {
      const task = state.facts.board?.tasks.find((one) => one.id === id);
      const isBeacon = step !== 'code' && task !== undefined && makerOf(task) === 'beacon';
      const ask = {
        code: app.forge.work,
        checks: app.forge.check,
        push: app.forge.push,
        fix: app.forge.mend,
        revise: app.forge.revise,
      }[step];
      // Work that goes on with a change begins with its checks, and a revision with the AI.
      const shown = step === 'fix' ? 'checks' : step === 'revise' ? 'fix' : step;
      // Shown at once. What the page asked before this moment is older than that.
      if (isBeacon) {
        const current = state.facts.beacon;
        if (current) take({ beacon: { ...current, work: { task: id, step: shown } } });
      } else {
        take({ forge: { task: id, step: shown } });
      }
      say('task', null);
      void (mode ? ask(name, id, mode) : ask(name, id))
        .then(
          (did) => {
            if (did.ok) take({ board: did.board });
            else
              say('task', {
                at: id,
                text: unstarted(did.why, did.detail, isBeacon ? 'beacon' : 'forge'),
              });
          },
          (error: unknown) => say('task', { at: id, text: failed(error) }),
        )
        // The worker can be at work on another task: then that was why it did not begin on this one.
        .then(() =>
          isBeacon
            ? app.beacon.known(name).then(
                (beacon) => take({ beacon }),
                () => {
                  const current = state.facts.beacon;
                  if (current) {
                    const next = { ...current };
                    delete next.work;
                    take({ beacon: next });
                  }
                },
              )
            : app.forge.known(name).then(
                (forge) => take({ forge }),
                () => take({ forge: { task: null, step: null } }),
              ),
        )
        .then(glance);
    },
    beaconWork: (id, mode) => {
      const current = state.facts.beacon;
      if (current) take({ beacon: { ...current, work: { task: id, step: 'code' } } });
      say('task', null);
      void (mode ? app.beacon.work(name, id, mode) : app.beacon.work(name, id))
        .then(
          (did) => {
            if (did.ok) take({ board: did.board });
            else say('task', { at: id, text: unstarted(did.why, did.detail, 'beacon') });
          },
          (error: unknown) => say('task', { at: id, text: failed(error) }),
        )
        .then(() => app.beacon.known(name))
        .then(
          (beacon) => take({ beacon }),
          () => {
            const nowBeacon = state.facts.beacon;
            if (nowBeacon) {
              const next = { ...nowBeacon };
              delete next.work;
              take({ beacon: next });
            }
          },
        )
        .then(glance);
    },
    pull: (id) =>
      void app.forge.page(name, id).then(
        (opened) =>
          say(
            'task',
            opened
              ? null
              : { at: id, text: 'This task has no pushed change to make a pull request for.' },
          ),
        (error: unknown) => say('task', { at: id, text: failed(error) }),
      ),
    pictures: (id) => app.forge.pictures(name, id).catch(() => []),
    preview: (id) => app.forge.preview(name, id).catch(() => null),
    visit: (id) =>
      void app.forge.visit(name, id).then(
        (opened) =>
          say(
            'task',
            opened ? null : { at: id, text: 'GitHub has no preview of this change now.' },
          ),
        (error: unknown) => say('task', { at: id, text: failed(error) }),
      ),
    reveal: (id) =>
      void app.forge.reveal(name, id).then(
        (found) =>
          say(
            'task',
            found
              ? null
              : { at: id, text: 'The change folder for this task is no longer on disk.' },
          ),
        (error: unknown) => say('task', { at: id, text: failed(error) }),
      ),
    openFolder: (id) =>
      void app.forge.folder(name, id).then(
        (found) =>
          say(
            'task',
            found
              ? null
              : { at: id, text: 'The change folder for this task is no longer on disk.' },
          ),
        (error: unknown) => say('task', { at: id, text: failed(error) }),
      ),
    release: (on, url) =>
      void act(['release', true], ['release', text], async () => {
        const did = await app.release.turn(name, on, url);
        take({ release: did.release });
        if (!did.ok) say('release', unturned(did.why));
      }),
    script: (script, workflow) =>
      void act(['script', true], ['script', text], async () => {
        const did = await app.release.script(name, script, workflow);
        take({ release: did.release });
        if (!did.ok) say('script', unturned(did.why));
      }),
    setLiveUrl: async (url) => {
      try {
        const did = await app.release.url(name, url);
        take({ release: did.release });
        if (!did.ok) return { ok: false, text: unturned(did.why) };
        return { ok: true };
      } catch (error) {
        return { ok: false, text: failed(error) };
      }
    },
    serve: (what, on) =>
      void act(['services', true], ['services', (words) => ({ at: what, text: words })], async () =>
        take({ services: await app.services[what](name, on) }),
      ),
    speed: (on, url) =>
      void act(
        ['services', true],
        ['services', (words) => ({ at: 'speed', text: words })],
        async () => {
          const did = await app.services.speed(name, on, url);
          // It can save the address of the live page, which the release uses too.
          take({ services: did.services, release: did.release });
          if (!did.ok) say('services', { at: 'speed', text: unturned(did.why) });
        },
      ),
    // The numbers of the agents only grow, and the newest one stands last.
    addAgent: async (words) =>
      (await tend(null, () => app.agents.add(name, words)))?.at(-1)?.id ?? null,
    changeAgent: async (id, words) =>
      (await tend(id, () => app.agents.change(name, id, words))) !== null,
    removeAgent: async (id) => (await tend(id, () => app.agents.remove(name, id))) !== null,
    pace: (id, often) => void tend(id, () => app.agents.pace(name, id, often)),
    reads: (id, what, on) => void tend(id, () => app.agents.reads(name, id, what, on)),
    outreach: async (action) => {
      const result = await app.signal
        .outreach(name, action)
        .catch(() => ({ ok: false, why: 'Could not update outreach. Try again.' }) as const);
      // A failed follow-up check may have discovered a new reason to stop.
      await app.signal.known(name).then(
        (signal) => take({ signal }),
        () => {},
      );
      return result;
    },
    mark: (id, as) =>
      void draft(id, async () => {
        const did = await app.signal.mark(name, id, as);
        if (!did.ok) return unmarked(did.why, did.detail);
        take({ signal: did.signal });
        return null;
      }),
    editDraft: async (id, words) => {
      let saved = false;
      await draft(id, async () => {
        const did = await app.signal.edit(name, id, words);
        if (!did.ok) return unmarked(did.why, did.detail);
        take({ signal: did.signal });
        saved = true;
        return null;
      });
      return saved;
    },
    open: (id, what) =>
      void draft(id, async () => ((await app.signal[what](name, id)) ? null : unopened(what))),
    send: (id, service) => {
      const post = (line?: Line) => set({ posted: { ...state.posted, [id]: line } });
      post({ text: `GritShip gives the email to ${KINDS[service].name}…`, problem: false });
      void draft(id, async () => {
        // Without an answer of the app nobody knows what came of it.
        const sent = await app.signal
          .send(name, id, service)
          .catch(() => ({ ok: false, why: 'unsure', detail: null }) as const);
        if (sent.ok) {
          take({ signal: sent.signal });
          post();
        } else post({ text: unsent(service, sent.why, sent.detail), problem: true });
        return null;
      });
    },
    connect: (form) =>
      void act(
        ['mail', form.service],
        ['mail', () => ({ at: form.service, text: BROKEN })],
        async () => {
          const older = (state.facts.mail ?? []).some(({ service }) => service === form.service);
          const did = await app.mail.connect(form, name);
          if (did.ok) joined(did.connections);
          else say('mail', { at: form.service, text: snag(form.service, did.why, older) });
        },
      ),
    // `doing.mail` stands for a sign-in, and the card says so. A removal is done at once.
    disconnect: (service) => {
      say('mail', null);
      void app.mail.remove(service, name).then(
        (mail) => joined(mail),
        () => say('mail', { at: service, text: BROKEN }),
      );
    },
    signature: (service, text) => {
      say('mail', null);
      void app.mail.signature(service, text, name).then(
        (mail) => take({ mail }),
        () => say('mail', { at: service, text: BROKEN }),
      );
    },
    onMail: (refresh) =>
      app.mailbox.onMail((changed) => {
        if (changed === name && state.inbox?.background) refresh();
      }),
    changeInbox: async (action) => {
      const result = await app.mailbox
        .change(name, action)
        .catch(() => ({ ok: false, why: 'Could not save your Mailbox changes.' }) as const);
      if (result.ok) set({ inbox: result.inbox });
      if (action.do === 'create')
        await app.board.known(name).then(
          (board) => take({ board }),
          () => {},
        );
      return result;
    },
    mailbox: () => {
      // One look at a time: each one signs in to the mail of the user.
      if (state.doing.mailbox) return;
      void act(['mailbox', true], ['mailbox', text], async () =>
        set({ mailbox: await fresh(app.mailbox.known(name)) }),
      );
    },
    talk: (service, id) => {
      const key = keyOf(service, id);
      if (state.doing.talk === key) return;
      void act(['talk', key], ['mailbox', text], async () => {
        const opened = await fresh(app.mailbox.read(name, service, id));
        set({ talks: { ...state.talks, [key]: opened } });
      });
    },
    draftReply: async (service, id, request) => {
      const key = keyOf(service, id);
      const seen = state.talks?.[key];
      if (!seen?.ok || (!seen.to && request?.kind !== 'summary')) return null;
      const at = joins;
      const did = await (
        request
          ? app.mailbox.draft(name, service, id, seen, request)
          : app.mailbox.draft(name, service, id, seen)
      ).catch(() => ({ ok: false, why: 'later' }) as const);
      const now = state.talks?.[key];
      if (at !== joins || !now?.ok) return null;
      // A manual refresh can finish while the model is writing.
      if (now !== seen && JSON.stringify(now) !== JSON.stringify(seen))
        return { ok: false, why: 'changed' };
      if (!did.ok && did.why === 'changed') acts.talk(service, id);
      return did;
    },
    reply: async (service, id, to, text) => {
      const key = keyOf(service, id);
      const account = state.facts.mail?.find((c) => c.service === service)?.added;
      const opened = state.talks?.[key];
      const date = opened?.ok && opened.messages.at(-1)?.date;
      const at = joins;
      const tell = (line: Line) => set({ replies: { ...state.replies, [key]: line } });
      set({ doing: { ...state.doing, reply: key } });
      tell({ text: sending(service), problem: false });
      // Without an answer of the app nobody knows what came of it.
      const did = await app.mailbox
        .answer(name, service, id, to, text)
        .catch(() => ({ ok: false, why: 'unsure' }) as const);
      if (at !== joins) return did.ok;
      // An answer in another conversation can be on its way by now.
      if (state.doing.reply === key) {
        const left = { ...state.doing };
        delete left.reply;
        set({ doing: left });
      }
      tell(
        did.ok
          ? { text: went(to), problem: false }
          : { text: unanswered(service, did.why), problem: true },
      );
      // The answer is a mail of the conversation now. And where a newer mail stopped it, the
      // user has to see that mail.
      if (did.ok && account && date) {
        void acts.changeInbox({ do: 'waiting', service, id, account, date });
        acts.mailbox();
      }
      if (did.ok || did.why === 'changed') acts.talk(service, id);
      return did.ok;
    },
    show: (service, id) => {
      say('mailbox', null);
      void app.mailbox.page(service, id).then(
        (opened) => {
          if (!opened) say('mailbox', UNSHOWN);
        },
        (error: unknown) => say('mailbox', failed(error)),
      );
    },
    tell: async (to, wrote) => {
      const at = 'chat' in to ? to.chat : null;
      let taken: number | null = null;
      await act(['chat', at], ['chat', (words) => ({ at, text: words })], async () => {
        const did = await app.chat.send(name, to, wrote);
        if (!did.ok) return say('chat', { at, text: untaken(did.why, did.detail) });
        taken = did.chat;
        take({ chats: did.chats });
      });
      // The answer takes a while, and the form does not wait for it. What it led to can be on
      // the board by then, so everything is looked at once more.
      if (taken !== null) {
        void app.chat
          .answered(name, taken)
          .then((chats) => take({ chats }))
          .catch(() => {})
          .finally(glance);
      }
      return taken;
    },
    decide: (chat, proposal, choice) =>
      void act(['chat', chat], ['chat', (words) => ({ at: chat, text: words })], async () => {
        const did = await app.chat.decide(name, chat, proposal, choice);
        if (did.ok) take({ board: did.board });
        else say('chat', { at: chat, text: refusal(did.why, did.detail) });
      }),
    allow: (chat, at, choice) =>
      void act(['chat', chat], ['chat', (words) => ({ at: chat, text: words })], async () => {
        const did = await (choice
          ? app.chat.allow(name, chat, at, choice)
          : app.chat.allow(name, chat, at));
        if (did.ok) take({ chats: did.chats });
        else say('chat', { at: chat, text: untaken(did.why, did.detail) });
      }),
    forget: (direction, chat) =>
      void app.chat.forget(name, direction).then(
        (chats) => {
          say('chat', null);
          take({ chats });
        },
        (error: unknown) => say('chat', { at: chat, text: failed(error) }),
      ),
  };

  return {
    project,
    now: () => state,
    listen: (heard) => {
      listeners.add(heard);
      if (listeners.size === 1) {
        first();
        glance();
        stopLooking = looking(glance);
        stopPush = app.events?.onChanged((changed) => {
          // What changes while nobody looks is found by the look that comes when somebody does.
          if ((!changed || changed === name) && !unseen()) glance();
        });
        stopActing = app.events?.onActing?.((changed, acting) => {
          if (changed === name) set({ acting });
        });
      }
      return () => {
        listeners.delete(heard);
        if (!listeners.size) {
          stopLooking?.();
          stopLooking = undefined;
          stopPush?.();
          stopPush = undefined;
          stopActing?.();
          stopActing = undefined;
        }
      };
    },
    leave: (place) => {
      set({ said: after(state.said, place, project) });
      if (place.on === 'agent') end({ [place.who]: null });
    },
    acts,
  };
}

/** Which agents work now, whoever started them: the page, Helm, or the page before a reload. */
export interface Works {
  helm: boolean;
  radar: boolean;
  beacon: boolean;
  /** The content task that Beacon works on, or null. */
  beaconWork: number | null;
  signal: boolean;
  /** The task that Forge works on, or null. */
  forge: number | null;
  /** The agents of the user that run. A chat can start a second one. */
  own: Agent[];
  /**
   * True while GritShip reads the project or saves words about it, and until the app said whether
   * it does. A run waits for that.
   */
  reading: boolean;
}

export function working({ facts, doing }: State): Works {
  return {
    helm: facts.helm?.busy === true || doing.helm === 'look',
    radar: facts.board?.running === true || doing.radar === true,
    beacon: facts.beacon?.running === true || doing.beacon === true,
    beaconWork: facts.beacon?.work?.task ?? null,
    signal: facts.signal?.running === true || doing.signal === true,
    forge: facts.forge.task,
    own: facts.agents?.agents.filter((one) => one.running || one.id === doing.agent) ?? [],
    reading: doing.read !== undefined || facts.profile === null,
  };
}
