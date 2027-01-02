import type { Acting } from './acting';
import type { Entry } from './activity';
import type { Agents, Kept, Often, Source, Words } from './agents';
import type { AiState } from './ai';
import type { Beacon, Editorial } from './beacon';
import type { Board, Changed, Closed, Own, TaskEdit } from './board';
import type { Chats, Destination, Taken } from './chat';
import type { Choice } from './feature';
import type { Finding } from './doctor';
import type { Sentinel, Request, Policy } from './sentinel';
import type { Forge, Forging, Pair, Patch, Preview } from './forge';
import type { Helm, Quiet } from './helm';
import type { Inbox, InboxAction, InboxResult } from './inbox';
import type { OutreachAction, OutreachResult } from './outreach';
import type {
  Answered,
  Connected,
  Connection,
  Drafted,
  Form,
  Mailbox,
  Opened,
  Sender,
  Service,
  Writing,
} from './mail';
import type { Prefs } from './prefs';
import type { ProfileEdit, Known, Read } from './profile';
import type { Added, Project } from './project';
import type { Release, Turned } from './release';
import type { Services, Timed } from './services';
import type { Marked, Sent, Signal } from './signal';
import type { OutcomeActions } from './outcomes';
import type { PulseResult } from './pulse';
import type { UsageSummary } from './usage';

/** Everything that the page can ask the app for. */
export interface Bridge {
  sentinel: {
    known(name: string): Promise<Sentinel>;
    configure(name: string, policy: Policy): Promise<Sentinel>;
    refresh(name: string): Promise<Sentinel>;
    act(name: string, request: Request): Promise<Sentinel>;
    page(name: string, id: number): Promise<boolean>;
  };
  browserChecks: import('./journey').BrowserActions;
  outcomes: OutcomeActions;
  pulse: {
    known(name: string): Promise<PulseResult>;
    connect(name: string, property: string): Promise<PulseResult>;
    refresh(name: string): Promise<PulseResult>;
    focus(name: string, on: boolean): Promise<PulseResult>;
    goal(name: string, clicks: number | null): Promise<PulseResult>;
    disconnect(name: string): Promise<PulseResult>;
  };
  ai: {
    /**
     * What the tools said last, while the app runs. No tool is asked. Null before their first
     * answer, and while no tool is ready.
     */
    known(): Promise<AiState | null>;
    /** Asks each tool about itself, each time. This can take seconds. */
    state(): Promise<AiState>;
    /** Runs agy's limits test: six small jobs on the user's Google plan. */
    testAgy(): Promise<AiState>;
    /** Choose whether repository jobs may use the ChatGPT plan on this Mac. */
    codex(on: boolean): Promise<void>;
    /** What else is not in place on this Mac, such as a sign-in of gh. Nothing is changed. */
    missing(): Promise<Finding[]>;
  };
  projects: {
    list(): Promise<Project[]>;
    /**
     * Makes a project from a link. For a repo this clones it, which can take minutes. The project
     * can start one investigation, one public website check, or ongoing work.
     */
    add(
      link: string,
      liveUrl?: string,
      choice?: Helm['autonomy'] | import('./one').OneRequest | 'maintenance' | 'website-once',
    ): Promise<Added>;
    /** What is known of a project, and whether an AI reads it now. No AI is asked. */
    known(name: string): Promise<Known>;
    /**
     * Has an AI read the project, on the user's plan. This can take minutes. With `going` it only
     * waits for the reading that goes on, and begins none: the answer is how the last one ended.
     */
    read(name: string, going?: boolean): Promise<Read>;
    /** Saves the user's own words for what the product is and who it is for. */
    correct(name: string, words: ProfileEdit): Promise<Read>;
    /** Stops any AI or check subprocess currently running for this project. */
    stop(name: string): Promise<boolean>;
    /** Removes a project folder from GritShip. Never touches the user's repo or own folder. */
    remove(name: string): Promise<{ ok: true } | { ok: false; why: string }>;
    /** Opens a folder picker on this Mac and detects its GitHub origin remote URL. */
    pickFolder(): Promise<
      { ok: true; url: string } | { ok: false; cancelled?: true; why?: string }
    >;
  };
  board: {
    /** The tasks of a project, how the last run of Radar ended, and whether one goes on. No AI is asked. */
    known(name: string): Promise<Board>;
    /** Has Radar run once, on the user's plan, and returns the board after it. This can take minutes. */
    run(name: string): Promise<Board>;
    /** Closes a task as done or as not wanted. */
    close(name: string, id: number, as: Closed['as']): Promise<Changed>;
    /** Opens a closed task again. */
    reopen(name: string, id: number): Promise<Changed>;
    /** Puts the user's words under a task. Helm reads them in its next round. */
    comment(name: string, id: number, words: string): Promise<Changed>;
    /** Adds a task of the user's own. */
    add(name: string, own: Own): Promise<Changed>;
    /** Directly updates a task's title, priority, text, or Forge-ready flag. */
    edit(name: string, id: number, patch: TaskEdit): Promise<Changed>;
  };
  beacon: {
    editorial(name: string): Promise<Editorial | null>;
    /** How the last run of Beacon ended for a project, whether a scan goes on, and any active content task. No AI is asked. */
    known(name: string): Promise<Beacon>;
    /** Has Beacon run once, on the user's plan, and returns how the run ended. Its tasks are on the board. This can take minutes. */
    run(name: string): Promise<Beacon>;
    /** Has Beacon write or edit content for one content task, on the user's plan. This can take minutes. */
    work(name: string, id: number, mode?: 'local'): Promise<Forging>;
  };
  agents: {
    /** The agents of the user's own for a project, how the last run of each ended, and which run now. No AI is asked. */
    known(name: string): Promise<Agents>;
    /** Adds an agent with a name and an assignment. Helm does not start it before the user chooses that. */
    add(name: string, words: Words): Promise<Kept>;
    /** Gives an agent another name and another assignment. Its tasks keep the name that it had. */
    change(name: string, id: number, words: Words): Promise<Kept>;
    /** Removes an agent. Its tasks stay. */
    remove(name: string, id: number): Promise<Kept>;
    /** Chooses how often Helm has an agent run by itself, while Helm is on. */
    pace(name: string, id: number, often: Often): Promise<Kept>;
    /** Chooses whether an agent reads a service, where that is switched on for the project. */
    reads(name: string, id: number, what: Source, on: boolean): Promise<Kept>;
    /** Has one agent run once, on the user's plan, and returns what is known of all of them after it. Its tasks are on the board. This can take minutes. */
    run(name: string, id: number): Promise<Agents>;
  };
  helm: {
    /** The switches of Helm for a project, what its last rounds did, whether one goes on, when the next runs of Radar, of Beacon, of Signal and of the user's own agents are due, and the task that it would give Forge next. No AI is asked. */
    known(name: string): Promise<Helm>;
    resume(name: string, another?: import('./one').AnotherAction): Promise<Helm>;
    reviewAgain(name: string, task: number, used: number): Promise<Helm>;
    limit(name: string, limit: number): Promise<Helm>;
    /** Switches Helm on or off for a project. */
    turn(name: string, on: boolean): Promise<Helm>;
    /**
     * Switches on or off that Helm gives Forge tasks of a project by itself. It does so only
     * while Helm is on too.
     */
    forge(name: string, on: boolean): Promise<Helm>;
    /**
     * Switches on or off that Helm has Radar run for a project. While Helm is off, it does so only
     * in a round that the user asks for.
     */
    radar(name: string, on: boolean): Promise<Helm>;
    /** Switches on or off that Helm has Beacon run for a project by itself, while Helm is on too. */
    beacon(name: string, on: boolean): Promise<Helm>;
    /**
     * Switches on or off that Helm gives Beacon content tasks of a project by itself. It does so
     * only while Helm and the switch for the runs of Beacon are on too.
     */
    content(name: string, on: boolean): Promise<Helm>;
    /** Switches on or off that Helm has Signal run for a project by itself, while Helm is on too. */
    signal(name: string, on: boolean): Promise<Helm>;
    budget(name: string, on: boolean): Promise<Helm>;
    social(name: string): Promise<Helm>;
    autonomy(name: string, choice: NonNullable<Helm['autonomy']> | 'standard'): Promise<Helm>;
    /**
     * Sets the hours in which Helm starts nothing by itself for a project, or takes them away with
     * null. What goes on already goes on, and what the user starts always runs.
     */
    quiet(name: string, quiet: Quiet | null): Promise<Helm>;
    /**
     * Answers a pending question from an earlier version. A yes lets Helm assign Forge code
     * tasks and Beacon content tasks where Beacon runs. Only the first answer takes effect.
     */
    answer(name: string, start: boolean): Promise<Helm>;
    /**
     * Has Helm do one round now, on the user's plan. This can take minutes, and longer when
     * Helm has other agents work: the round ends when the last of them is done.
     */
    round(name: string): Promise<Helm>;
    /**
     * Turns Helm autopilot off across every project. Returns how many projects were paused, and
     * rejects with the names of those for which Helm can still be on.
     */
    pauseAll(): Promise<number>;
  };
  forge: {
    /** The task of a project that Forge works on now, if any, and what goes on for it. No AI is asked. */
    known(name: string): Promise<Forge>;
    /** Has Forge change the code for one task, on the user's plan. This can take minutes. */
    work(name: string, id: number, mode?: 'local'): Promise<Forging>;
    /** Runs the checks of the project again on the change of a task. No AI is asked. This can take minutes. */
    check(name: string, id: number): Promise<Forging>;
    /**
     * Has Forge go on with the change that a task has: the checks run again, and an AI corrects
     * the change while one fails because of it, on the user's plan. This can take minutes.
     */
    mend(name: string, id: number, mode?: 'local'): Promise<Forging>;
    /**
     * Has the agent that made the change of a task revise it, as the newest words of the user under
     * the task ask, on the user's plan. The change stays when that fails. This can take minutes.
     */
    revise(name: string, id: number): Promise<Forging>;
    /** Takes the change of a task away: its folder, its branch and its line on the task. */
    discard(name: string, id: number): Promise<Changed>;
    /** What Forge changed in one file of a task, as text. */
    patch(name: string, id: number, file: string): Promise<Patch>;
    /** The pictures of the change of a task, in the order in which the task names their pages. */
    pictures(name: string, id: number): Promise<Pair[]>;
    /** Commits the change of a task and pushes its branch to GitHub. No AI is asked. */
    push(name: string, id: number): Promise<Forging>;
    /**
     * Opens, in the browser of the user, the pull request of a task on GitHub, or the page on
     * which one is made for its pushed branch. False when the task has no pushed change.
     */
    page(name: string, id: number): Promise<boolean>;
    /** Asks GitHub for the preview of the pushed change of a task. */
    preview(name: string, id: number): Promise<Preview>;
    /** Opens that preview in the browser of the user. False when there is none to open. */
    visit(name: string, id: number): Promise<boolean>;
    /** Reveals the Forge worktree folder of a task in Finder. */
    reveal(name: string, id: number): Promise<boolean>;
    /** Opens the Forge worktree folder of a task on this Mac. */
    folder(name: string, id: number): Promise<boolean>;
  };
  activity: {
    /**
     * What the agents did in a project, the newest first: their runs, the work of Forge, and what
     * Helm answered and gave Forge. No AI is asked.
     */
    known(name: string): Promise<Entry[]>;
  };
  services: {
    /** The services that the user switched on for a project. */
    known(name: string): Promise<Services>;
    /** Switches GitHub on or off for a project. Nothing is read there before the next run of an agent. */
    github(name: string, on: boolean): Promise<Services>;
    /**
     * Switches Gmail on or off for a project. It goes on only while Gmail is connected. Nothing is
     * read there before the next run of an agent.
     */
    gmail(name: string, on: boolean): Promise<Services>;
    /**
     * Switches the measuring of the live page on or off for a project. For a project with a repo it
     * goes on only with `url`, the address of that page, which is saved as the one of the release
     * too. While the release is on, its address stays and `url` does not count. Nothing is loaded
     * before the next run of Radar.
     */
    speed(name: string, on: boolean, url: string): Promise<Timed>;
  };
  release: {
    /** Whether Forge and Beacon release by themselves for a project, and the live page that it tests then. */
    known(name: string): Promise<Release>;
    /**
     * Switches the release on or off for a project. To switch it on, GritShip looks at the
     * live page once: `url` must be the address of a page that answers.
     */
    turn(name: string, on: boolean, url: string): Promise<Turned>;
    /**
     * Names the script of package.json that tests the live site after a release, or takes it
     * away with an empty name. The switch stays as it is.
     */
    script(name: string, script: string, workflow?: string): Promise<Turned>;
    /** Sets or clears the unified Live Website URL for a repo project. */
    url(name: string, url: string): Promise<Turned>;
  };
  signal: {
    outreach(name: string, action: OutreachAction): Promise<OutreachResult>;
    /** The drafts of Signal for a project, how its last run ended, and its limits. No AI is asked. */
    known(name: string): Promise<Signal>;
    /** Has Signal run once, on the user's Claude plan. It adds drafts and sends nothing. This can take minutes. */
    run(name: string): Promise<Signal>;
    /** Writes down that the user sent a draft, or dismissed it. Neither can be taken back. */
    mark(name: string, id: number, as: 'sent' | 'dismissed'): Promise<Marked>;
    /** Updates the subject and body of a waiting draft before sending. */
    edit(name: string, id: number, words: { subject: string; body: string }): Promise<Marked>;
    /** Opens a waiting draft in the mail program of the user. False when there is none to open. */
    mail(name: string, id: number): Promise<boolean>;
    /**
     * Opens, in the browser of the user, the page on which the address of a draft was read.
     * False when there is no such draft.
     */
    page(name: string, id: number): Promise<boolean>;
    /**
     * Sends one waiting draft, as it is on the disk, through a connection of the owner, and
     * writes down that it was sent. This cannot be taken back.
     */
    send(name: string, id: number, service: Service): Promise<Sent>;
  };
  chat: {
    /** The chats of the user with the agents of a project, and what each agent was told for all its runs. No AI is asked. */
    known(name: string): Promise<Chats>;
    /**
     * Takes a message of the user, for a chat that is there or for a new one with an agent, and
     * has the agent answer it on the user's plan. It returns when the message is kept. The answer
     * comes later, and `answered` waits for it.
     */
    send(name: string, to: Destination, text: string): Promise<Taken>;
    /** Decide on a saved proposal. The page supplies no task text. */
    decide(name: string, chat: number, proposal: string, choice: Choice): Promise<Changed>;
    /** Waits until the agent has answered in a chat, and returns the chats as they are then. */
    answered(name: string, chat: number): Promise<Chats>;
    /**
     * Does what an answer waits for with a button: the message of the user goes under the task
     * that the agent named, or Forge begins on it. `at` is the moment of that answer.
     */
    allow(name: string, chat: number, at: string, choice?: 'dismiss'): Promise<Taken>;
    /** Takes away one thing that an agent was told for all its runs. */
    forget(name: string, direction: number): Promise<Chats>;
  };
  mail: {
    /** Omit the project for App Preferences. No answer holds a secret. */
    known(project?: string): Promise<Connection[]>;
    senders(project: string): Promise<Sender[]>;
    /**
     * Connects Gmail or Resend, in place of an older connection of the same kind. For Gmail this
     * signs in once and sends nothing. The key of Resend is not tried.
     */
    connect(form: Form, project?: string): Promise<Connected>;
    /** Removes this copy and returns the remaining connections in this scope. */
    remove(service: Service, project?: string): Promise<Connection[]>;
    /** Saves or clears the optional default signature of a connected mail account. */
    signature(service: Service, text: string, project?: string): Promise<Connection[]>;
  };
  prefs: {
    /** App-wide preferences (such as desktop notifications). */
    known(): Promise<Prefs>;
    /** Enables or disables native macOS desktop notifications. */
    notifications(on: boolean): Promise<Prefs>;
  };
  usage: {
    /** Aggregate local AI plan usage over today and the last 7 days. */
    known(): Promise<UsageSummary>;
  };
  /** Optional main-to-renderer push notifications for instant UI updates. */
  events?: {
    onChanged(listener: (project: string | null) => void): () => void;
    /** Hears what the agents of a project do, each time one does something else than before. */
    onActing?(listener: (project: string, acting: Acting) => void): () => void;
  };
  acting?: {
    /** What the agents of a project do at this moment, as their AI tools say it. */
    known(name: string): Promise<Acting>;
  };
  mailbox: {
    inbox(name: string): Promise<Inbox | null>;
    change(name: string, action: InboxAction): Promise<InboxResult>;
    onMail(listener: (name: string) => void): () => void;
    /**
     * Read the project's conversations, including verified Signal pitches. Only outreach links
     * and outcomes are recorded here. No AI is asked.
     */
    known(name: string): Promise<Mailbox>;
    /** One conversation of the Mailbox of a project with its mails, read now. */
    read(name: string, service: Service, id: string): Promise<Opened>;
    /** Suggests text only if the conversation is still the one the owner saw. */
    draft(
      name: string,
      service: Service,
      id: string,
      seen: Opened,
      request?: Writing,
    ): Promise<Drafted>;
    /**
     * Sends the answer of the user in one conversation. `to` is the address that the screen showed
     * for it: the app sends only when the answer still goes there.
     */
    answer(name: string, service: Service, id: string, to: string, text: string): Promise<Answered>;
    /**
     * Opens a conversation at its service, in the browser of the user. False when there is none
     * to open.
     */
    page(service: Service, id: string): Promise<boolean>;
  };
}
