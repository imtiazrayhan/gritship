// What the app's main process and its page tell each other about the agents of the owner's own.
// The owner gives each one a name and an assignment. The tasks that they file are on the board,
// in src/shared/board.ts. Types only: the page gets no code from here.
import type { Ran } from './board';

/** How often Helm starts an agent of the owner by itself. */
export type Often = 'never' | 'day' | 'week';

/** Where GritShip can read for an agent of the owner. The owner chooses each one for each agent. */
export type Source = 'github' | 'gmail';

/** What the owner writes of an agent. */
export interface Words {
  /** One line. The tasks that the agent files are shown under it. */
  name: string;
  /** What the agent is to do: plain text, with line breaks. */
  assignment: string;
}

/** One agent of the owner. */
export interface Agent extends Words {
  /** Counted up within the project, from 1. The number of an agent that was removed is not used again. */
  id: number;
  /** When the owner added it, as an ISO date. */
  added: string;
  /** Helm does this only while it is switched on. */
  often: Often;
  /**
   * True when it gets what GritShip reads on GitHub, the open issues with it. GritShip reads
   * nothing there while the owner has GitHub switched off for the project.
   */
  github: boolean;
  /**
   * True when it gets the mails that name the product. GritShip reads none while the owner has
   * Gmail switched off for the project.
   */
  gmail: boolean;
  /**
   * How its last run ended, or why it did not start. Null when it never ran. A run ends in the
   * ways that a run of Radar ends, and for the same reasons.
   */
  last: Ran | null;
  /** True while it runs. */
  running: boolean;
  /** When the run began that goes on, as an ISO date. Not there while none does. */
  since?: string;
}

/** The fewest and the most letters of a text. */
export interface Span {
  least: number;
  most: number;
}

/** The numbers that hold for these agents, so that the screen can say them. */
export interface Limits {
  /** The agents of the owner that one project may have. */
  agents: number;
  name: Span;
  assignment: Span;
}

/** What is known of the agents of the owner for one project. */
export interface Agents {
  /** In the order of their numbers, so the one that was added first comes first. */
  agents: Agent[];
  /** False when agents.json is there and cannot be read. The list is empty then, and none of them runs. */
  readable: boolean;
  limits: Limits;
}

/** Why a change of the owner to these agents was not made. */
export type Unkept =
  /** No project has this name. */
  | 'unknown'
  /** The file agents.json cannot be read. It is never written over. */
  | 'unreadable'
  /** No agent has this number. */
  | 'gone'
  /** The agent is at work. Its words stay as they are until its run is over. */
  | 'busy'
  /** The project has as many agents as it may have. */
  | 'many'
  /** The name is not one line of plain text, or it is too short or too long. */
  | 'name'
  /** An agent of GritShip has this name. `detail` is that name. */
  | 'ours'
  /** Another agent of the project has this name. `detail` is that name. */
  | 'taken'
  /**
   * The assignment is too short or too long: `detail` is the number of its letters. Or it is no
   * plain text: `detail` is null then.
   */
  | 'assignment'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

/** What a change of the owner did: the agents after it, or why it was not made. */
export type Kept = { ok: true; agents: Agents } | { ok: false; why: Unkept; detail: string | null };
