// The Mailbox of a project: the conversations in the mail of the owner that belong to it, and one
// of them with its mails. mail.ts talks to Gmail, with the app password that the owner gave to
// connect it. Here is which mail belongs to a project: the mail that names it. The owner opens
// the Mailbox, and GritShip reads then and at no other time. No agent gets anything from here,
// and nothing of a mail is kept.
import type { Connection, Listed, Mailbox, Opened } from '../../shared/mail';
import { termsOf } from './gmail';
import { find } from './profile';
import { projectsRoot } from './project';

/** What reads the mail of the owner: mail.ts, with what opens its secrets. */
export interface Doors {
  gmail: {
    /** `conversations` of mail.ts. */
    list: (terms: readonly string[]) => Promise<Listed>;
    /** `conversation` of mail.ts. */
    read: (id: unknown, terms: readonly string[]) => Promise<Opened>;
  };
}

/** What a door says when it breaks. It is made never to, and a library can still do it. */
const failed = { ok: false, why: 'failed' } as const;

/**
 * The Mailbox of a project, read now: the conversations of each connection that name the project
 * or the host of its site. A service that is not connected is not in it.
 */
export async function known(name: unknown, doors: Doors, root = projectsRoot): Promise<Mailbox> {
  const project = find(name, root);
  if (!project) return {};
  const gmail = await doors.gmail.list(termsOf(project)).catch(() => failed);
  return !gmail.ok && gmail.why === 'none' ? {} : { gmail };
}

/**
 * One conversation of the Mailbox of a project, read now. The page names it, and it is opened
 * only when it names the project too: a number alone opens nothing.
 */
export async function talk(
  name: unknown,
  service: unknown,
  id: unknown,
  doors: Doors,
  root = projectsRoot,
): Promise<Opened> {
  const project = find(name, root);
  if (!project || service !== 'gmail') return { ok: false, why: 'gone' };
  return doors.gmail.read(id, termsOf(project)).catch(() => failed);
}

/** The form of the number that Gmail gives a conversation. */
const THREAD = /^[1-9]\d{0,19}$/;

/**
 * The address at which the service of a conversation shows it, for the browser of the owner, or
 * null. There the owner sees what GritShip does not show: a mail as a page, and its attachments.
 * The page of the app gives the number of a conversation and no part of an address.
 */
export function page(
  service: unknown,
  id: unknown,
  connections: readonly Connection[],
): string | null {
  const gmail = connections.find((one) => one.service === 'gmail');
  if (service !== 'gmail' || !gmail || typeof id !== 'string' || !THREAD.test(id)) return null;
  // Gmail names a conversation in an address by the same number, in hexadecimal. The address of
  // the owner says which account it is in, for a browser that is signed in to several.
  const account = encodeURIComponent(gmail.address);
  return `https://mail.google.com/mail/?authuser=${account}#all/${BigInt(id).toString(16)}`;
}
