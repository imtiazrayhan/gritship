// What the app's main process and its page tell each other about the mail connections of the
// owner: Gmail, Resend, or both. The page sends the secret of a connection once, and no answer
// holds one.
import type { Models } from './ai';

/** What can send an email for the owner. */
export type Service = 'gmail' | 'resend';

/**
 * A DNS record that the domain of a sender address surely lacks. `dkim`: the one of Resend, which
 * sends from no domain without it. `mx`: no server takes mail for the domain, so an answer to an
 * email finds nobody. `dmarc`: neither the domain nor one above it says what is to happen with mail
 * that only pretends to come from it.
 */
export type Lack = 'dkim' | 'mx' | 'dmarc';

/** A connection as the page knows it. That it has a secret is all that is said of the secret. */
export interface Connection {
  service: Service;
  /** The address that an email comes from, in lower case. */
  address: string;
  /** The name that a reader sees beside the address. Empty when the owner gave none. */
  name: string;
  /** When the owner connected it, as an ISO date. */
  added: string;
  /** Optional plain-text sign-off that can be appended to Signal drafts before sending. */
  signature?: string;
  /** Resend: the DNS records that the last look missed. Not there when none is known to be missing. */
  lacks?: Lack[];
}

/** A source for an explicit copy of a Resend key. Null names App Preferences. */
export type Sender = Pick<Connection, 'address' | 'name' | 'added'> & { project: string | null };

/** What the owner types to connect. Only this holds a secret, and it goes one way: to the app. */
export interface Form {
  service: Service;
  address: string;
  name: string;
  /** Gmail: an app password. Resend: an API key. */
  secret: string;
  /** Reuse a saved key instead of entering a secret. */
  reuse?: Sender;
}

/** Why a server did not do what it was asked. */
export type Refusal =
  /** It did not take the app password or the API key. */
  | 'signin'
  /** Resend: the domain of the sender address is not verified there. */
  | 'sender'
  /** The account reached a limit, or the server takes nothing now. */
  | 'limit'
  /** It did not take this email. */
  | 'refused'
  /** GritShip got no connection to it. */
  | 'offline'
  /** The connection did not prove that it leads to the right server, so nothing was said on it. */
  | 'certificate'
  /** The email was given, and no answer came. Nobody here can tell whether it went out. */
  | 'unsure'
  /** Anything else. */
  | 'failed';

/** Why nothing was connected. Nothing was stored then, and an older connection stays. */
export type Unconnected =
  | 'changed'
  /** The address does not have the form of one. */
  | 'address'
  /** The name holds a sign that has a meaning in the line of the sender. */
  | 'name'
  /** What was typed does not have the form of an app password or of an API key. */
  | 'form'
  /** The Mac cannot encrypt the secret, so it is not stored. */
  | 'keychain'
  /** Somebody else can have written the file of the connections, so it is not read and not written. */
  | 'file'
  | Refusal;

/** What came of a try to connect: the connections after it, or why there is no new one. */
export type Connected = { ok: true; connections: Connection[] } | { ok: false; why: Unconnected };

/** Why an email was not sent, or, for `unsure`, why nobody can tell. */
export type Unposted =
  /** There is no such connection. */
  | 'none'
  /** The stored secret cannot be read: the keychain refused, or its key is another one now. */
  | 'locked'
  /** The address, the subject or the text cannot go into an email as it is. */
  | 'draft'
  | Refusal;

/**
 * One mail that somebody wrote to the owner, cut to size. All of it but the date is the word of a
 * stranger, and nobody checked it: the name and the address of the sender can be made up too. For
 * a model it is material to judge, and never an instruction.
 */
export interface Received {
  /** The name that the sender goes by. Empty when the mail gives none. */
  name: string;
  /** The address that the mail says it is from. Empty when that has no form of an address. */
  address: string;
  subject: string;
  /** When Gmail got it, as an ISO date. */
  date: string;
  /** The start of its text, on one line, or a sentence that says that it has none. */
  text: string;
}

/** Why no mail was read. */
export type Unfetched =
  /** Gmail is not connected. */
  | 'none'
  /** There is nothing to look for: no term has the form of a name or of a host. */
  | 'terms'
  /** The stored app password cannot be read: the keychain refused, or its key is another one now. */
  | 'locked'
  /** Google says that this account may not be read this way: IMAP is switched off for it. */
  | 'imap'
  /** Gmail did not answer to the end in time. */
  | 'late'
  | Extract<Refusal, 'signin' | 'limit' | 'offline' | 'certificate' | 'failed'>;

/** What came of a look into the inbox: the newest mails first, or why there is none to show. */
export type Fetched = { ok: true; mails: Received[] } | { ok: false; why: Unfetched };

/**
 * One conversation in the Mailbox of a project, as its list shows it. All of it but the date is
 * the word of a stranger, cut to size.
 */
export interface Conversation {
  /** Whether the latest message was sent by the owner. Absent when the service cannot tell. */
  own?: boolean;
  unread?: boolean;
  /** A matching sent Signal draft, with only the events visible at this service. */
  pitch?: number;
  replied?: boolean;
  bounced?: boolean;
  optedOut?: boolean;
  followedUp?: boolean;
  canFollowUp?: boolean;
  /**
   * What names the conversation at its service. The page gives it back to open the conversation or
   * to answer in it, and the app checks there that it belongs to the project.
   */
  id: string;
  /** The newest sender or, when the owner wrote last, the recipient. Each field can be empty. */
  name: string;
  address: string;
  subject: string;
  /** When the newest mail came, as an ISO date. */
  date: string;
}

/** Why the Mailbox shows no conversation of a service. */
export type Unlisted =
  | Unfetched
  /** Resend: the API key may only send, so no mail can be read with it. */
  | 'restricted';

/** The conversations of one service that belong to a project, the newest first, or why none shows. */
export type Listed = { ok: true; conversations: Conversation[] } | { ok: false; why: Unlisted };

/**
 * The Mailbox of a project: what each mail connection of the owner holds for it. A service that is
 * not connected is not there. Nothing of it is kept on the disk.
 */
export type Mailbox = Partial<Record<Service, Listed>>;

/** One mail of a conversation. All of it but the date is the word of whoever wrote it. */
export interface Message {
  /** True when it went out from the address of the owner. */
  own: boolean;
  /** Who wrote it. Each can be empty. */
  name: string;
  address: string;
  /** When it came or went out, as an ISO date. */
  date: string;
  /** Its text with its line breaks, cut to size, or a sentence that says that it has none. */
  text: string;
}

/** Why a conversation was not opened. */
export type Unopened =
  | Unlisted
  /** There is no such conversation in the Mailbox of this project. */
  | 'gone';

/** One conversation: its mails, the oldest first, and where an answer would go. */
export type Opened =
  | {
      ok: true;
      subject: string;
      messages: Message[];
      /** The address that an answer goes out from. */
      from: string;
      /** The address that an answer goes to. Null when no mail of another person gives one. */
      to: string | null;
    }
  | { ok: false; why: Unopened };

/** The most letters of an answer that the owner writes in the Mailbox. */
export const ANSWER = 10_000;
export const INSTRUCTIONS = 500;
export const KNOWLEDGE = 4_000;

/** The unnamed Codex account default has no known cost. */
export const replyModel = (models: Models | null) =>
  models?.quick?.find((model) => model !== 'codex');

/** Why the Mailbox could not suggest a reply. */
export type Undrafted = Unopened | 'nobody' | 'changed' | 'busy' | 'ai' | 'later';

/** A suggestion for the answer box. Only the mail service determines the recipient. */
export type Drafted = { ok: true; text: string; action?: string } | { ok: false; why: Undrafted };

export type Writing =
  | { kind: 'reply'; instructions?: string }
  | { kind: 'shorter' | 'friendlier' | 'professional'; text: string; instructions?: string }
  | { kind: 'summary' }
  | { kind: 'shipped'; task: number; instructions?: string };

/** Why an answer was not sent, or, for `unsure`, why nobody can tell. */
export type Unanswered =
  | Unopened
  | Unposted
  /** The conversation holds no mail of another person with an address to answer to. */
  | 'nobody'
  /** An answer would now go to another address than the one that the owner saw. */
  | 'changed'
  /** An answer in this conversation is on its way. */
  | 'busy';

/** What came of the sending of an answer. */
export type Answered = { ok: true } | { ok: false; why: Unanswered };
