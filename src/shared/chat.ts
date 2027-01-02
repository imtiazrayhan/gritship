// What the app's main process and its page tell each other about the chats of the owner with the
// agents of a project, and about what the owner told an agent there for all its later runs.
// Types only: the page gets no code from here.
import type { EngineName } from './ai';
import type { Author, Worker } from './board';
import type { Unstarted } from './forge';
import type { Proposal } from './feature';

/** The agent of a chat: one of GritShip's five, or one of the owner's own with the name that it had then. */
export type Partner = 'helm' | 'radar' | 'forge' | 'beacon' | 'signal' | Author;

/** An agent as a request names it: one of the owner's own by its number. */
export type Named = Exclude<Partner, Author> | number;

export type Destination = ({ chat: number } | { who: Named | 'team' }) & { planning?: true };

/**
 * Why something that a message asked for was not done. When Forge did not begin, the reason is
 * the one that Forge gave.
 */
export type Undone =
  /** No task has this number, or the agent of the chat is not in the project any more. */
  | 'gone'
  /** The agent runs already. */
  | 'busy'
  /** The agent has as many directions as it may have. `detail` is that number. */
  | 'many'
  /** The message is too long for it. `detail` is the number of letters that it may have. */
  | 'long'
  /**
   * The task has as many comments of the owner as it may have, or the agent may add nothing more to
   * what is open already. `detail` is that number.
   */
  | 'full'
  /** The run would have to read or search the web, and Claude Code is not ready. */
  | 'web'
  /** The project was not read yet, so no run can begin. */
  | 'unread'
  /** The file signal.json cannot be read, so Signal does not begin. */
  | 'unreadable'
  /** Signal proposed as many people today as it may in a day. `detail` is that number. */
  | 'day'
  /** Anything else. `detail` holds the reason. */
  | 'failed'
  | Unstarted;

/**
 * What a message of the owner led to beside the answer. GritShip does each of these, and the
 * agent only says which one fits. What is kept or written is the message as the owner wrote it.
 */
export type Led =
  /** The message is kept as a direction for every later run of the agent, or of every agent. */
  | { did: 'kept'; all?: true }
  /**
   * A run of the agent began, with the message as what it looks at first. `ended` is the moment
   * that its tasks or drafts carry. It is not there while the agent runs. `proposed` is the moment
   * that the new pages of Beacon carry: it looks for them in a job of its own, after the check of
   * the pages. Omitted for a run without such a look, or whose look failed. `cut` is there when
   * GritShip knows of no end and does not follow the run any more: it was closed meanwhile.
   */
  | { did: 'ran'; ended?: string; proposed?: string; cut?: true }
  /** The message stands under this task as a comment of the owner. */
  | { did: 'noted'; task: number }
  /** The message is a new task of the owner. */
  | { did: 'added'; task: number }
  /** Forge or Beacon began on this task. `worker` is omitted when Forge did. */
  | { did: 'began'; task: number; worker?: Worker }
  /**
   * GritShip waits for the owner, who has it done with one button. The agent named the task, and
   * the owner did not: so nothing is done to it on the word of the agent alone.
   */
  | { did: 'asks'; what: 'begin' | 'note'; task: number; worker?: Worker }
  /** Wait for the owner before using the original message outside the conversation. */
  | { did: 'suggested'; what: 'keep' | 'keep for all' | 'run' | 'task' }
  /** It was not done. */
  | {
      did: 'not';
      what: 'keep' | 'run' | 'note' | 'add' | 'begin';
      task: number | null;
      why: Undone;
      detail: string | null;
      worker?: Worker;
    };

/** Why an agent did not answer. */
export type Unanswered =
  /** No AI tool is ready. */
  | 'ai'
  /** The project has only a website, and no tool that can fetch a page is ready. */
  | 'web'
  /** The project was not read yet, so nothing says what the product is. */
  | 'unread'
  /** No model can do it just now. */
  | 'later'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

/** One message of a chat. */
export type Message =
  | { by: 'you'; at: string; text: string }
  | {
      by: 'agent';
      /** Team replies keep their speaker. Direct replies use the chat's agent. */
      who?: Partner;
      at: string;
      /** The answer. Empty when there is none. */
      text: string;
      /** The engine that answered. */
      model?: EngineName;
      /** A draft for review in a Helm chat. No work starts from a draft. */
      proposal?: Proposal;
      led?: Led;
      /** Why there is no answer. */
      failed?: { why: Unanswered; detail: string | null };
    };

/** A direct chat or one shared conversation with the project team. */
export interface Chat {
  /** A conversation where messages can only discuss and draft features. */
  planning?: true;
  /** Counted up within the project, from 1. */
  id: number;
  who: Partner | 'team';
  /** The oldest first. The first one is of the owner. */
  messages: Message[];
  /** Stays true until every reply to the last message has finished. */
  answering: boolean;
  /** The current speaker once Team Chat has selected the agents. */
  speaking?: Partner;
}

/** The numbers that hold for the chats, so that the screen can say them. */
export interface Limits {
  /** The letters of one message of the owner. */
  message: number;
  /** The messages of one chat. A new chat takes what comes after them. */
  messages: number;
}

/** One thing that the owner told an agent for all its later runs. */
export interface Direction {
  /** Counted up within the project, from 1. */
  id: number;
  /** The agent that gets it, or `all` when every agent of the project does. */
  who: Named | 'all';
  /** When the owner wrote it, as an ISO date. */
  at: string;
  /** The message of the owner, as it was written. */
  text: string;
}

/** What is known of the chats of one project. */
export interface Chats {
  /** The chat with the newest message first. */
  chats: Chat[];
  /** The oldest first. Null when directions.json is there and cannot be read. */
  directions: Direction[] | null;
  /** False when chat.json is there and cannot be read. Nothing is sent then. */
  readable: boolean;
  limits: Limits;
}

/** Why a message was not taken. */
export type Untaken =
  /** No project has this name. */
  | 'unknown'
  /** The file chat.json cannot be read. It is never written over. */
  | 'unreadable'
  /** No chat has this number, or the project has no agent of this number. */
  | 'gone'
  /** The message has no words. */
  | 'empty'
  /** The agent still answers the message before this one. */
  | 'busy'
  /** The chat has as many messages as one may have. `detail` is that number. */
  | 'full'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

/**
 * What a request of the owner did: the chats after it and the number of the chat that it was
 * for, or why it was not done. A message is taken before it is answered.
 */
export type Taken =
  { ok: true; chat: number; chats: Chats } | { ok: false; why: Untaken; detail: string | null };
