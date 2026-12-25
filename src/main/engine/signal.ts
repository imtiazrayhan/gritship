// Signal, the agent that finds people who are worth one email about the product. In one run an
// AI searches the web, names a few people and writes one draft for each. GritShip sends nothing
// and holds no sign-in to any mail: the owner sends a draft from their own mail program, and
// says so here. What the AI answers is outside text, and so is every page that it read: each
// part is checked, cut to size and kept as words. None of it is run.
import fs from 'node:fs';
import path from 'node:path';
import type { Closed, Draft, Limits, Signal, Sought } from '../../shared/signal';
import { fits, isRecord, type Schema } from './ask';
import { isDate, lines, object, text } from './board';
import { find, line } from './profile';
import { projectsRoot } from './project';

/**
 * The drafts that Signal may add for one project on one day of the calendar. It is low on
 * purpose. Each draft is a mail to a stranger: the owner is to read it before it goes, and a
 * mail account that sends many such mails in a day is soon taken for a spammer's.
 */
export const PER_DAY = 5;
/**
 * The drafts that may wait for the owner: two days of the limit. Drafts that pile up show that
 * nobody reads them. More of them would spend the owner's AI plan on words that go stale, and a
 * long list invites sending all of it at once, which the limit of the day is there to prevent.
 */
export const WAITING = 10;
/** The letters of a subject. */
export const SUBJECT = 90;
/** The letters of a body. A short mail gets read, and the draft has to fit into a `mailto:` link. */
export const BODY = 1000;
const NAME = 80;
const WHY = 400;
/** The letters of the address of a page. */
const PAGE = 300;

const LIMITS: Limits = { day: PER_DAY, waiting: WAITING };

/**
 * The name of a host on the internet: labels with dots between them, and letters at the end.
 * A number or a bare word is a machine on somebody's own network.
 */
const HOST = /^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,24}$/;

/** A site is known by the name of its host without `www.`: both names lead to the same people. */
const siteOf = (host: string) => host.replace(/^www\./, '');

/** The name of a site as it is kept, or null. */
function hostOf(value: unknown): string | null {
  const host = typeof value === 'string' ? siteOf(value.trim().toLowerCase()) : '';
  return HOST.test(host) ? host : null;
}

/**
 * One address as it is kept, in lower case, or null. Capital letters say nothing in an
 * address, so two spellings of one address must not pass for two people. The address also
 * becomes part of a `mailto:` link later. So nothing passes that could add a second receiver or
 * a header there: no comma, question mark, ampersand, percent sign or space, and no letter
 * outside ASCII, which can look like another letter.
 */
export function addressOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const address = value.trim().toLowerCase();
  const at = address.lastIndexOf('@');
  const name = address.slice(0, at);
  if (at < 1 || address.length > 254 || name.length > 64) return null;
  if (!/^[a-z\d](?:[a-z\d._+-]*[a-z\d])?$/.test(name) || name.includes('..')) return null;
  return HOST.test(address.slice(at + 1)) ? address : null;
}

/**
 * The address of a public web page as it is kept, with the name of its site, or null. The
 * owner is shown it and may open it, so only http and https pass, on a host that has a name,
 * with no sign-in and no port in it.
 */
function pageOf(value: unknown): { page: string; site: string } | null {
  if (typeof value !== 'string') return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port || !HOST.test(url.hostname)) return null;
  // A cut address is another address, so a long one is refused whole.
  if (url.href.length > PAGE) return null;
  return { page: url.href, site: siteOf(url.hostname) };
}

/** The shape of a draft in signal.json. A draft that waits lacks the last field. */
const SAVED: Schema = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    kind: { type: 'string', enum: ['link', 'partner'] },
    site: text,
    name: text,
    email: text,
    page: text,
    why: text,
    subject: text,
    body: text,
    added: text,
    by: { type: 'string', enum: ['agy', 'claude'] },
    closed: object({ at: text, as: { type: 'string', enum: ['sent', 'dismissed'] } }),
  },
  required: [
    'id',
    'kind',
    'site',
    'name',
    'email',
    'page',
    'why',
    'subject',
    'body',
    'added',
    'by',
  ],
  additionalProperties: false,
};

/** A draft as it was saved. Null when it does not show. */
function draftOf(value: unknown): Draft | null {
  if (fits(SAVED, value) !== null || !isRecord(value)) return null;
  const { id, kind, added, by } = value;
  const site = hostOf(value['site']);
  const email = addressOf(value['email']);
  const page = pageOf(value['page']);
  const subject = line(value['subject'], SUBJECT);
  const body = lines(value['body'], BODY);
  if (!site || !email || !page || !subject || !body) return null;
  if (typeof id !== 'number' || id < 1 || !isDate(added)) return null;
  if (kind !== 'link' && kind !== 'partner') return null;
  if (by !== 'agy' && by !== 'claude') return null;
  const draft: Draft = {
    id,
    kind,
    site,
    name: line(value['name'], NAME),
    email,
    page: page.page,
    why: lines(value['why'], WHY),
    subject,
    body,
    added,
    by,
  };
  // The check above saw the shape of this one. What it cannot see is checked here.
  if (value['closed'] !== undefined) {
    const { at, as } = value['closed'] as Closed;
    if (!isDate(at)) return null;
    draft.closed = { at, as };
  }
  return draft;
}

const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** How a run ended, as it was saved. Null when it does not show. */
function soughtOf(value: unknown): Sought | null {
  if (!isRecord(value)) return null;
  const { at, by, added, left, why, detail } = value;
  if (!isDate(at)) return null;
  if (value['ok'] === true) {
    if (by !== 'agy' && by !== 'claude') return null;
    if (!count(added) || !count(left)) return null;
    return { ok: true, at, by, added, left, summary: line(value['summary'], 300) };
  }
  if (value['ok'] !== false) return null;
  // Only a run that got to its work is kept, so only its ways to end count here.
  if (why !== 'later' && why !== 'failed') return null;
  return { ok: false, at, why, detail: line(detail, 300) || null };
}

const fileOf = (folder: string) => path.join(folder, 'signal.json');

/** What signal.json holds. The drafts are also the record of everyone who was proposed. */
interface Saved {
  drafts: Draft[];
  last: Sought | null;
}

/**
 * The saved record of a project folder: an empty one when Signal never ran, and null when the
 * file is there and cannot be trusted. Null is no empty record. Whoever is on a record that
 * cannot be read must not be proposed again, so nothing is added then, and nothing writes over
 * the file. The file can be changed by hand, so each draft is read like the answer of a model.
 * One draft that does not show makes the whole record unreadable: to leave it out would be to
 * forget a person.
 */
function load(folder: string): Saved | null {
  let raw: string;
  try {
    raw = fs.readFileSync(fileOf(folder), 'utf8');
  } catch (error) {
    // Only a file that is not there means that Signal never ran. Any other failure can hide a record.
    return isRecord(error) && error['code'] === 'ENOENT' ? { drafts: [], last: null } : null;
  }
  let saved: unknown;
  try {
    saved = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(saved) || !Array.isArray(saved['drafts'])) return null;
  const drafts: Draft[] = [];
  for (const one of saved['drafts'] as unknown[]) {
    const draft = draftOf(one);
    if (!draft || drafts.some((other) => other.id === draft.id)) return null;
    drafts.push(draft);
  }
  // How the last run ended is worth less than the people, so a bad one is only left out.
  return { drafts, last: soughtOf(saved['last']) };
}

/** The first moment of a day of the calendar, by the clock of this Mac. */
const dayOf = (at: Date) => new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();

/**
 * How many drafts a run may add now. A draft counts for the day on which it was proposed,
 * whatever the owner did with it since. One that is dated later than today counts as well: a
 * clock that was set back must not give a second helping.
 */
function roomOf(drafts: readonly Draft[], now: Date): number {
  const today = drafts.filter((draft) => Date.parse(draft.added) >= dayOf(now)).length;
  const waiting = drafts.filter((draft) => !draft.closed).length;
  return Math.max(0, Math.min(PER_DAY - today, WAITING - waiting));
}

/** The runs that are going on, by project folder. */
const running = new Map<string, Promise<Sought>>();

const signalOf = (folder: string, now: Date, last?: Sought): Signal => {
  const saved = load(folder);
  return {
    drafts: saved?.drafts ?? [],
    last: last ?? saved?.last ?? null,
    running: running.has(folder),
    room: saved ? roomOf(saved.drafts, now) : 0,
    readable: saved !== null,
    limits: LIMITS,
  };
};

const nothing = (last: Sought | null): Signal => ({
  drafts: [],
  last,
  running: false,
  room: PER_DAY,
  readable: true,
  limits: LIMITS,
});

/** What is known of Signal for a project now. It asks no AI. */
export function known(name: unknown, root = projectsRoot, now = new Date()): Signal {
  const project = find(name, root);
  return project ? signalOf(path.join(root, project.name), now) : nothing(null);
}
