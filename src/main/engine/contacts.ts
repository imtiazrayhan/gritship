import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  outcomes,
  WAIT_DAYS,
  type Contact,
  type ConversationRef,
  type Outcome,
  type Outreach,
} from '../../shared/outreach';
import type { Project } from '../../shared/project';
import type { Draft } from '../../shared/signal';
import { isRecord } from './ask';
import { write } from './atomic';
import { isDate } from './board';

/**
 * The name of a host on the internet: labels with dots between them, and letters at the end.
 * A number or a bare word is a machine on somebody's own network.
 */
export const HOST = /^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,24}$/;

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
 * The name of a draft among all others, the same each time that it is asked for. The number
 * alone is none: it begins at 1 again when the record is deleted. With `words` it names the email
 * and not only the draft: Resend refuses other words under a name that it knows. That name goes to
 * Resend, so it says nothing of the person.
 */
export const nameOf = (
  project: Pick<Project, 'name'>,
  { id, added, email }: Draft,
  ...words: readonly string[]
) =>
  crypto
    .createHash('sha256')
    .update(JSON.stringify([project.name, id, added, email, ...words]))
    .digest('hex');

const file = (folder: string) => path.join(folder, 'outreach.json');
// One list shared by all projects, also when a project is removed.
const shared = (root: string) => path.join(root, '.do-not-contact.json');

function read(file: string, empty: unknown): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return isRecord(error) && error.code === 'ENOENT' ? empty : null;
  }
}

/** An unreadable exclusion list is never permission to contact someone. */
export function exclusions(root: string): string[] | null {
  const list: unknown = read(shared(root), []);
  return Array.isArray(list) &&
    list.every((email) => typeof email === 'string' && addressOf(email) === email)
    ? list
    : null;
}
export function saveExclusions(root: string, addresses: string[]) {
  write(shared(root), [...new Set(addresses)].sort());
}

export const validWait = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 30;
export const validOutcome = (s: unknown): s is Outcome => outcomes.some((value) => s === value);
export const validThread = (ref: unknown): ref is ConversationRef =>
  isRecord(ref) &&
  Object.keys(ref).length === 2 &&
  (ref.service === 'gmail' || ref.service === 'resend') &&
  typeof ref.id === 'string' &&
  /^[\w.:-]{1,120}$/.test(ref.id);

function validContact(value: unknown): value is Contact {
  if (!isRecord(value)) return false;
  return Object.entries(value).every(([key, data]) => {
    switch (key) {
      case 'thread':
      case 'manual':
        return validThread(data);
      case 'outcome':
        return validOutcome(data);
      case 'prepared':
        return isDate(data);
      case 'replied':
      case 'bounced':
      case 'optedOut':
      case 'followedUp':
      case 'linked':
        return data === true;
      default:
        return false;
    }
  });
}

const keyOf = (folder: string, draft: Draft) =>
  nameOf({ name: path.basename(folder) }, draft, draft.closed?.at ?? '');

/** A deleted Signal record may reuse a number. Associate outcomes only with the same sent pitch. */
export function contactsOf(folder: string, drafts: readonly Draft[]): Outreach {
  const list = exclusions(path.dirname(folder));
  const data = read(file(folder), { days: WAIT_DAYS, contacts: {} });
  const empty: Outreach = { days: WAIT_DAYS, blocked: list ?? [], contacts: {} };
  if (
    !list ||
    !isRecord(data) ||
    !validWait(data.days) ||
    !isRecord(data.contacts) ||
    !Object.entries(data.contacts).every(
      ([key, item]) => /^[a-f0-9]{64}$/.test(key) && validContact(item),
    )
  ) {
    return { ...empty, unreadable: true };
  }
  const contacts: Record<number, Contact> = {};
  for (const draft of drafts) {
    if (draft.closed?.as !== 'sent') continue;
    const entry = data.contacts[keyOf(folder, draft)];
    if (validContact(entry)) contacts[draft.id] = entry;
  }
  return { ...empty, days: data.days, contacts };
}

export function saveContacts(folder: string, drafts: readonly Draft[], outreach: Outreach) {
  const contacts: Record<string, Contact> = {};
  for (const draft of drafts) {
    const entry = outreach.contacts[draft.id];
    if (draft.closed?.as === 'sent' && entry && Object.keys(entry).length)
      contacts[keyOf(folder, draft)] = entry;
  }
  write(file(folder), { days: outreach.days, contacts });
}
