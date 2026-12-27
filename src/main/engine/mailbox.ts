// The Mailbox of a project: the conversations in the mail of the owner that belong to it, one of
// them with its mails, and the answer of the owner in it. mail.ts talks to Gmail and to Resend,
// with the secret that the owner gave to connect each. Here is which mail belongs to a project:
// the mail that names it, and all the mail of an inbox of Resend whose address is at its site.
// The owner opens the Mailbox, and GritShip reads then and at no other time. It sends what the
// owner wrote, at a press. No agent gets anything from here, none writes an answer, and nothing
// of a mail is kept.
import path from 'node:path';
import type { Project } from '../../shared/project';
import type { Answered, Connection, Listed, Mailbox, Opened } from '../../shared/mail';
import { termsOf } from './gmail';
import { find, hostsOf } from './profile';
import { projectsRoot } from './project';

/** Says for the address of an inbox of Resend whether all its mail is mail of one product. */
type Whole = (address: string) => boolean;

/** What reads the mail of the owner: mail.ts, with what opens its secrets. */
export interface Doors {
  gmail: {
    /** `conversations` of mail.ts. */
    list: (terms: readonly string[]) => Promise<Listed>;
    /** `conversation` of mail.ts. */
    read: (id: unknown, terms: readonly string[]) => Promise<Opened>;
    /** `answer` of mail.ts. */
    answer: (
      id: unknown,
      to: unknown,
      text: unknown,
      terms: readonly string[],
    ) => Promise<Answered>;
  };
  resend: {
    /** `threads` of mail.ts. */
    list: (terms: readonly string[], whole: Whole) => Promise<Listed>;
    /** `thread` of mail.ts. */
    read: (id: unknown, terms: readonly string[], whole: Whole) => Promise<Opened>;
    /** `respond` of mail.ts. */
    answer: (
      id: unknown,
      to: unknown,
      text: unknown,
      terms: readonly string[],
      whole: Whole,
    ) => Promise<Answered>;
  };
}

/**
 * True for an address at the site of a project, or at a host below it: `support@example.com` and
 * `hello@mail.example.com` for the site `www.example.com`. People write to such an inbox about
 * the product without naming it. An address at a host above the site is none: a company can have
 * several products there. A project without a site has no such inbox.
 */
export function atSite({ site }: Project): Whole {
  const [host] = site ? hostsOf(site) : [];
  const base = host?.replace(/^www\./, '');
  return (address) => {
    const at = address.slice(address.lastIndexOf('@') + 1).toLowerCase();
    return base !== undefined && (at === base || at.endsWith(`.${base}`));
  };
}

/** What a door says when it breaks. It is made never to, and a library can still do it. */
const failed = { ok: false, why: 'failed' } as const;

/**
 * The Mailbox of a project, read now: the conversations of each connection that belong to the
 * project. A service that is not connected is not in it.
 */
export async function known(name: unknown, doors: Doors, root = projectsRoot): Promise<Mailbox> {
  const project = find(name, root);
  if (!project) return {};
  const terms = termsOf(project, path.join(root, project.name));
  const [gmail, resend] = await Promise.all([
    doors.gmail.list(terms).catch(() => failed),
    doors.resend.list(terms, atSite(project)).catch(() => failed),
  ]);
  const there = (listed: Listed) => listed.ok || listed.why !== 'none';
  return { ...(there(gmail) && { gmail }), ...(there(resend) && { resend }) };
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
  if (!project) return { ok: false, why: 'gone' };
  const terms = termsOf(project, path.join(root, project.name));
  if (service === 'gmail') return doors.gmail.read(id, terms).catch(() => failed);
  if (service === 'resend')
    return doors.resend.read(id, terms, atSite(project)).catch(() => failed);
  return { ok: false, why: 'gone' };
}

/** The form of the number that Gmail gives a conversation. */
const THREAD = /^[1-9]\d{0,19}$/;

/** The conversations in which an answer is on its way. A second press must not send it twice. */
const outgoing = new Set<string>();

/**
 * Sends the answer of the owner in one conversation of the Mailbox of a project. The page names
 * the conversation and gives the words, and the address that the owner saw for them. Where the
 * answer goes is decided in mail.ts, from the conversation itself. For every reason but `unsure`,
 * nothing went out.
 */
export async function reply(
  name: unknown,
  service: unknown,
  id: unknown,
  to: unknown,
  text: unknown,
  doors: Doors,
  root = projectsRoot,
): Promise<Answered> {
  const project = find(name, root);
  const known = service === 'gmail' || service === 'resend';
  if (!project || !known || typeof id !== 'string') return { ok: false, why: 'gone' };
  const key = `${service}/${id}`;
  if (outgoing.has(key)) return { ok: false, why: 'busy' };
  outgoing.add(key);
  const terms = termsOf(project, path.join(root, project.name));
  const sent =
    service === 'gmail'
      ? doors.gmail.answer(id, to, text, terms)
      : doors.resend.answer(id, to, text, terms, atSite(project));
  try {
    // A failure without a reason can come after the email went out as well as before.
    return await sent.catch(() => ({ ok: false, why: 'unsure' }) as const);
  } finally {
    outgoing.delete(key);
  }
}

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
