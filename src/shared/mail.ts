// What the app's main process and its page tell each other about the mail connections of the
// owner: Gmail, Resend, or both. The page sends the secret of a connection once, and no answer
// holds one. Types only: the page gets no code from here.

/** What can send an email for the owner. */
export type Service = 'gmail' | 'resend';

/** A connection as the page knows it. That it has a secret is all that is said of the secret. */
export interface Connection {
  service: Service;
  /** The address that an email comes from, in lower case. */
  address: string;
  /** The name that a reader sees beside the address. Empty when the owner gave none. */
  name: string;
  /** When the owner connected it, as an ISO date. */
  added: string;
}

/** What the owner types to connect. Only this holds a secret, and it goes one way: to the app. */
export interface Form {
  service: Service;
  address: string;
  name: string;
  /** Gmail: an app password. Resend: an API key. */
  secret: string;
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
  /** The address does not have the form of one. */
  | 'address'
  /** The name holds a sign that has a meaning in the line of the sender. */
  | 'name'
  /** What was typed does not have the form of an app password or of an API key. */
  | 'form'
  /** The Mac cannot encrypt the secret, so it is not stored. */
  | 'keychain'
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
