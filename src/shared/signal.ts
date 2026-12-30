// What the app's main process and its page tell each other about Signal, the agent that finds
// people who are worth one email: its drafts, the run that adds them, and what the owner does
// with them. Helm may send fresh drafts through a selected account after a scheduled run. Types only: the page gets no code from here.
import type { EngineName } from './ai';
import type { Service, Unposted } from './mail';
import type { Outreach } from './outreach';

/**
 * Why a person is worth an email. link: their site could link to the product. partner: their
 * own product or service fits together with it.
 */
export type Kind = 'link' | 'partner';

/** What the owner did with a draft. Neither can be taken back. */
export interface Closed {
  /** When, as an ISO date. */
  at: string;
  /**
   * sent: GritShip sent it through a connection, or the owner sent it from their own mail program
   * and said so. dismissed: the owner does not want it sent.
   */
  as: 'sent' | 'dismissed';
  /** The connection through which GritShip sent it. Not there for any other end. */
  through?: Service;
}

/** A try to send a draft of which nobody can tell whether the email went out. */
export interface Tried {
  /** When the first such try began, as an ISO date. */
  at: string;
  through: Service;
}

/** What the owner saves of a draft that waits. */
export interface Words {
  subject: string;
  body: string;
  /** The owner looked, and the email of the try that nobody can tell of did not go out. */
  unsent?: true;
}

export interface LinkCheck {
  at: string;
  result: 'present' | 'absent' | 'unknown';
}

export interface Backlink {
  article: string;
  before: LinkCheck;
  week?: LinkCheck;
  month?: LinkCheck;
}

/** What the app found in the public HTML when preparing a scheduled send. */
export interface Evidence {
  status: 'verified' | 'missing-address' | 'missing-quote' | 'unavailable';
  /** The quotation page, when different from the address page. */
  source?: string;
}

/**
 * One person whom Signal proposed, with the email that an AI wrote for them. A draft is never
 * removed: the list is also the record of everyone who was proposed, and nobody on it is
 * proposed again.
 */
export interface Draft {
  /** The public resource selected for the original outreach draft, before owner edits. */
  resource?: string;
  /** A specific opportunity on the recipient's site, distinct from the contact page. */
  placement?: { type: 'swap' | 'listing'; page: string; context: string };
  backlink?: Backlink;
  /** Counted up within the project, from 1. */
  id: number;
  kind: Kind;
  /** The site of the person: a host name without `www.`. The address is at this name. */
  site: string;
  /** The name of the person, as the AI read it. Empty when the page gave none. */
  name: string;
  /** The address, in lower case. It has the form of one. Nobody checked that mail reaches it. */
  email: string;
  /** The page where the AI says that it read the address. */
  page: string;
  evidence?: Evidence;
  /** Why this person, in the words of the AI. */
  why: string;
  /** One line. */
  subject: string;
  /** Plain text, with line breaks. */
  body: string;
  /** When Signal proposed it, as an ISO date. The drafts of one run have the same one as that run. */
  added: string;
  /** The tool that found the person and wrote the draft. */
  by: EngineName;
  /** Set when the owner sent or dismissed it. Not there while it waits. */
  closed?: Closed;
  /**
   * Set while nobody can tell whether the email went out. It waits then, and goes to no server and
   * to no mail program before the owner has looked. Not there on a draft that is closed.
   */
  tried?: Tried;
  /** True for a draft whose text does not fit into the link that opens a mail program. */
  long?: true;
}

/** Why Signal added nothing. */
export type Unsought =
  /** No project has this name. */
  | 'unknown'
  /** No AI tool is ready. */
  | 'ai'
  /** Only Claude Code can search the web, and Claude Code is not ready. */
  | 'web'
  /** The project was not read yet. Signal works from what GritShip understood of it. */
  | 'unread'
  /** The file signal.json cannot be read. Nothing is added then: nobody may be proposed twice. */
  | 'unreadable'
  /** Signal proposed as many people today as it may in a day. `detail` is that number. */
  | 'day'
  /** As many drafts wait for the owner as may wait. `detail` is that number. */
  | 'full'
  /** No model did the job now. `detail` holds what the tools said. */
  | 'later'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

/** How a run of Signal ended. `at` is when, as an ISO date. */
export type Sought =
  | {
      ok: true;
      at: string;
      /** The tool that did the job. */
      by: EngineName;
      /** The drafts that the run added. */
      added: number;
      /** The people whom the AI named and GritShip did not take: on record already, against a rule, or one too many. */
      left: number;
      /** One sentence in which the AI says what it found. */
      summary: string;
    }
  | { ok: false; at: string; why: Unsought; detail: string | null };

/** The numbers that Signal works by, so that the screen can say them. */
export interface Limits {
  /** The drafts that Signal may add for one project on one day of the calendar. */
  day: number;
  /** The drafts that may wait for the owner. Signal adds none while this many wait. */
  waiting: number;
}

/** What is known of Signal for one project. */
export interface Signal {
  outreach?: Outreach;
  /** Waiting, sent and dismissed, in the order added, the oldest first. */
  drafts: Draft[];
  /** How the last run ended, or why it did not start. Null when Signal never ran. */
  last: Sought | null;
  /** True while Signal runs. */
  running: boolean;
  /** When the run began that goes on, as an ISO date. Not there while none does. */
  since?: string;
  /** How many drafts a run may add now. 0 when a limit is reached, or the record cannot be read. */
  room: number;
  /** False when signal.json is there and cannot be read. The list is empty then, and Signal adds nothing. */
  readable: boolean;
  limits: Limits;
}

/** Why an action of the owner was not done. */
export type Unmarked =
  /** No project has this name. */
  | 'unknown'
  /** The file signal.json cannot be read. It is never written over. */
  | 'unreadable'
  /** No draft has this number. */
  | 'gone'
  /** The draft was sent or dismissed already, and stays as it is. `detail` says which: sent or dismissed. */
  | 'closed'
  /** GritShip sends the draft at this moment. */
  | 'busy'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

/** What an action of the owner did: Signal after it, or why it was not done. */
export type Marked =
  { ok: true; signal: Signal } | { ok: false; why: Unmarked; detail: string | null };

/** Why a draft was not sent, or what is not known of it. */
export type Unsent =
  | Unmarked
  | Unposted
  | 'blocked'
  /** It went out, and that could not be written down. It is not sent again while the app is open. */
  | 'unwritten';

/** What came of the sending of a draft: Signal after it, or why the draft still waits. */
export type Sent = { ok: true; signal: Signal } | { ok: false; why: Unsent; detail: string | null };
