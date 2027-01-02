// What the app's main process and its page tell each other about Helm, the agent that leads
// the others. Types only: the page gets no code from here.
import type { EngineName } from './ai';
import type { Ran, Unforged } from './board';
import type { Unstarted } from './forge';
import type { Sought } from './signal';

/** Why Helm could not deal with what the owner wrote. */
export type Unheard =
  /** No model did the job now. `detail` holds what the tools said. */
  | 'later'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

/** What Helm did in one round with the tasks that waited for it. */
export type Heard =
  | {
      ok: true;
      /** The tool that did the job. */
      by: EngineName;
      /** The tasks that Helm answered under. */
      settled: number;
      /** The tasks that it added by splitting one. */
      added: number;
    }
  | { ok: false; why: Unheard; detail: string | null };

/** How the work of Forge on a task ended, in one word. The rest of it stands on the task. */
export type End =
  | Unforged
  /** The code is changed, and the change waits for a look of the owner. It is not on GitHub. */
  | 'waits'
  /** The branch of the change is on GitHub. The task says whether it has a pull request. */
  | 'pushed'
  /** Its branch is on GitHub. The release is switched on, and the change was not released. */
  | 'unreleased'
  /** The change is on the main branch. */
  | 'released'
  /** It was released, and then the live page stopped answering. */
  | 'broke'
  /** It was released, and then the script of the owner failed against the live site. */
  | 'failing';

/** What Helm did with Forge in one round: the number of the task that it gave, and how that ended. */
export type Given =
  | { ok: true; task: number; end: End }
  /**
   * Forge did not begin. `detail` is what it said about that. That Forge is busy is no news, so
   * such a try is not kept.
   */
  | { ok: false; task: number; why: Exclude<Unstarted, 'busy'>; detail: string | null };

/** A run of an agent of the owner that Helm started: the name of the agent then, and how the run ended. */
export interface Started {
  name: string;
  ran: Ran;
}

/** One round of Helm in which it did something. */
export interface Round {
  /** When the round ended, as an ISO date. */
  at: string;
  /** Null when no task waited for Helm. */
  heard: Heard | null;
  /** How the run of Radar ended that Helm started. Null when it started none. */
  radar: Ran | null;
  /** How the run of Beacon ended that Helm started. Null when it started none. */
  beacon: Ran | null;
  /** How the run of Signal ended that Helm started. Null when it started none. */
  signal: Sought | null;
  /** The runs of the agents of the owner that Helm started, one after the other. Empty when it started none. */
  agents: Started[];
  /** The code task that Helm gave Forge. Null when it gave none. */
  forge: Given | null;
  /** The content task that Helm gave Beacon. Omitted when it gave none. */
  content?: Given | null;
}

/** The numbers that Helm works by, so that the screen can say them. */
export interface Pace {
  /** Minutes between two looks at the boards. */
  every: number;
  /** Radar runs when its last run is this many hours old. */
  stale: number;
  /** Radar also runs when its last run is this many hours old and fewer than `few` tasks are open. */
  quiet: number;
  few: number;
  /** Beacon runs when its last run is this many days old, where the owner switched that on. */
  beacon: number;
  /** Signal runs when its last run is this many hours old, where the owner switched that on. */
  signal: number;
  /** Signal runs only while fewer than this many of its drafts wait for the owner. */
  drafts: number;
  /**
   * Minutes that Helm waits after a job that failed, before it asks an AI again by itself. It
   * waits as long before it gives Forge a task again, after Forge did not begin or no AI could
   * do the work.
   */
  retry: number;
  /**
   * How many times Helm has an agent run for one run that is due, when each of them fails. After
   * the last one the run counts, and the next one is due at the usual pace. An agent that fails
   * so many times in a row with the same fault gets nothing more from Helm by itself.
   */
  tries: number;
  /** The tasks that Helm deals with in one round. The others wait for the next. */
  once: number;
}

/** Whether Helm gives Forge tasks for one project by itself, and what comes next. */
export interface Giving {
  /** The switch of the owner for this. It does something only while Helm itself is on. */
  on: boolean;
  /** The number of the task that Helm would give Forge now, or null when none fits. */
  next: number | null;
  /** How many times Helm gave this agent a task today. */
  today: number;
  /**
   * Until when Helm gives Forge no task by itself, as an ISO date: at the last try Forge did not
   * begin, or no AI could do the work. Null when Helm does not wait.
   */
  again: string | null;
  /**
   * There while Helm gives that agent nothing by itself, because its work failed again and again
   * with the same fault: the fault, in the words of the program that named it.
   */
  stopped?: string;
  /** There while Helm gives that agent nothing by itself because of a weekly limit. */
  saves?: Saving;
}

/** Why no run of an agent is due, whatever the time is. */
export type Undue =
  /** The board holds as many open tasks as it takes, so an agent that files tasks could add none. */
  | 'full'
  /** As many drafts of Signal wait for the owner as `drafts` of the pace says, or more. */
  | 'drafts'
  /** The file signal.json cannot be read, so Signal could add nothing. */
  | 'unreadable'
  /** Its runs failed again and again with the same fault, which `detail` names. */
  | 'stopped';

/**
 * What Helm leaves for later, because 85 percent or more of the weekly limit of a plan is used. The
 * rest of the week is for the owner.
 */
export interface Saving {
  /**
   * The plans of which so much is used, by the tool that works on each, with the share in percent.
   * The one that starts again first is in front.
   */
  plans: { tool: EngineName; used: number }[];
  /** When Helm goes on with such work, as an ISO date. Null when no tool named the time. */
  until: string | null;
}

/** When the next run of an agent is due that Helm has run by the clock, or why none is. */
export type Due =
  /**
   * `at` is an ISO date, and Helm starts the run at its first look after it. Null when the agent
   * never ran: then Helm starts the run at its next look. `saves` is there when a weekly limit holds
   * the run back at that time.
   */
  { ok: true; at: string | null; saves?: Saving } | { ok: false; why: Undue; detail?: string };

/** Whether Helm has one agent run by the clock for one project, and what comes next. */
export interface Timed {
  /** The switch of the owner for this. It does something only while Helm itself is on. */
  on: boolean;
  next: Due;
}

/**
 * The first run of a project that was just added: GritShip reads the project, switches Helm on, and
 * Helm runs the agents, including Forge and Beacon on eligible tasks in a repository.
 */
export interface First {
  /**
   * What goes on now: the reading, something that Helm does itself, or the run of an agent. 'own'
   * is an agent of the owner. Null while the project waits for its turn, because GritShip works
   * for two others.
   */
  now: 'reading' | 'helm' | 'radar' | 'beacon' | 'signal' | 'own' | 'forge' | null;
  /** True once the project was read. */
  read: boolean;
  /**
   * True once the first round ended. The rest stays until the owner said whether Forge starts the
   * work, and goes away at once where nobody is asked.
   */
  over?: true;
  /**
   * How the run of Radar ended, or why it did not begin. Null when Helm had no reason to start it.
   * Not there before its turn is over. The next two are the same for the other agents.
   * Work on a task has its own progress in Forge and Beacon.
   */
  radar?: Ran | null;
  beacon?: Ran | null;
  signal?: Sought | null;
}

/** The quiet hours of a project, by the clock of the Mac: two times of the day, as "22:00". */
export interface Quiet {
  from: string;
  /** Earlier than `from` when the quiet hours go over midnight. Never the same. */
  to: string;
}

/** Why Helm waits with a look that is due: the Mac is hot, its battery is low, or its memory is used up. */
export type Strain = 'heat' | 'battery' | 'memory';

/** What is known of Helm for one project. */
export interface Helm {
  one?: import('./one').OneRun;
  results?: import('./one').ScanResult[];
  performance?: Performance;
  autonomy?: import('./autonomy').Autonomy;
  retries?: number[];
  posts?: { at: string; text: string }[];
  /** Routing switches for the PRs on the board. Reading Overview never polls GitHub. */
  sentinel?: import('./sentinel').Policy & {
    github: boolean;
    work?: import('./sentinel').ScheduledPull[];
    busy?: string;
    latest?: Pick<import('./sentinel').Decision, 'number' | 'what' | 'at'>;
  };
  /** Counts include eligible work for a disabled worker so Overview can explain the switch. */
  discovery?: {
    area: string;
    code: number;
    content: number;
    hours: number;
    misses: number;
    repairUntil?: string;
    pullsPaused?: number;
    /**
     * There in full autonomy while new pages wait, because Helm began the most that one week
     * takes: the numbers of their tasks, and when the next one can begin, as an ISO date.
     */
    pagesPaused?: { tasks: number[]; until: string };
  };
  strategy?: import('./strategy').Strategy;
  /** True when Helm works by itself, a round every few minutes while the app runs. */
  on: boolean;
  /** True while a round goes on. */
  busy: boolean;
  /**
   * When Helm looks next at the boards by itself, as an ISO date. Null while Helm is off, and when
   * nothing here has it look. The time can be past: the Mac slept, or the look before it goes on.
   */
  looks: string | null;
  /**
   * There only while Helm waits with its look because of the Mac. It asks the Mac again every
   * minute. A round that the owner asks for does not wait.
   */
  strain?: Strain;
  /** The hours in which Helm starts nothing by itself. There only when the owner set them. */
  quiet?: Quiet;
  /** There only during these hours, while Helm is on. */
  rests?: true;
  /**
   * There while Helm is on and starts nothing at all by itself because of the weekly limits. While
   * only a part of its work waits for them, that part says it: a run that is due, or `forge`.
   */
  saves?: Saving;
  /**
   * When Helm left out a run of Radar that was due, as an ISO date: nothing that Radar reads had
   * changed since the last run. There until Radar runs again. The next one is due as after a run.
   */
  passed?: string;
  /** The numbers of the tasks that wait for Helm now: the owner wrote under them, or added them. */
  waits: number[];
  /** The last rounds in which Helm did something, the newest first. */
  rounds: Round[];
  radar: Timed;
  beacon: Timed;
  signal: Timed;
  /**
   * When the next run is due of each agent of the owner that Helm starts by itself, in the order
   * of their numbers. One that Helm never starts is not in the list.
   */
  agents: { id: number; next: Due }[];
  forge: Giving;
  /**
   * Whether Helm gives Beacon content tasks for this project by itself, and what comes next. On only
   * while the switch for the runs of Beacon is on too. Present when relevant on repo projects.
   */
  content?: Giving;
  pace: Pace;
  /** There only while the first run of a new project goes on, waits for its turn, or is asked about. */
  first?: First;
  /**
   * Only older projects can still have an unanswered question about automatic changes. True
   * while the owner is to be asked: the first round is over, and a task is open.
   */
  asks?: boolean;
}

export interface Performance {
  accepted: number;
  decided: number;
  attempts: number;
  passedFirst: number;
  firstChecks: number;
  repeated: number;
  /** Checked changes on the default branch, regardless of live revision reporting. */
  delivery?: { direct: number; merged: number; demonstrated: number };
  landed: number;
  deployed: number;
  demonstrated: number;
  rollbacks: number;
  releases: number;
  comments: number;
  weekly: { landed: number; runs?: number; tokens?: number };
  models: { worker: import('./board').Worker; model: string; clean: number; total: number }[];
}
