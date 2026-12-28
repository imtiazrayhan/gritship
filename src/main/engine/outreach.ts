import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { Mailbox } from '../../shared/mail';
import { due, pitchFor, WAIT_DAYS, type Contact, type OutreachResult } from '../../shared/outreach';
import type { Draft } from '../../shared/signal';
import { isRecord } from './ask';
import { inspectLink } from './backlinks';
import {
  addressOf,
  exclusions,
  saveContacts,
  saveExclusions,
  validOutcome,
  validThread,
  validWait,
} from './contacts';
import { find } from './profile';
import { projectsRoot } from './project';
import { readPublisher, type Get } from './seo';
import { known } from './signal';

const refused = (why: string): OutreachResult => ({ ok: false, why });
const unchanged = 'Could not update outreach. Check the project records and do-not-contact list.';
const changed = 'This pitch changed. Refresh and try again.';
const unsafe =
  'No follow-up drafted. Check the original conversation and delivery status in your mail account.';

function snapshot(name: unknown, root: string) {
  const project = find(name, root);
  if (!project) return null;
  const signal = known(name, root);
  if (!signal.readable || signal.outreach?.unreadable) return null;
  const outreach = signal.outreach ?? {
    days: WAIT_DAYS,
    blocked: [],
    contacts: {} as Record<number, Contact>,
  };
  const save = () => saveContacts(path.join(root, project.name), signal.drafts, outreach);
  return { signal, outreach, save };
}

/**
 * Trusted provider code supplies the pitch number. A later partial inbox or an older refresh
 * cannot clear a stop. An incoming message can never change another project's contact list.
 */
function record(name: unknown, box: Mailbox, root: string) {
  const state = snapshot(name, root);
  if (!state) return;
  const { signal, outreach, save } = state;
  let updated = false;
  for (const service of ['gmail', 'resend'] as const) {
    const list = box[service];
    if (!list?.ok) continue;
    for (const row of list.conversations) {
      const thread = { service, id: row.id };
      if (!row.pitch || !validThread(thread)) continue;
      const draft = signal.drafts.find((d) => d.id === row.pitch);
      if (draft?.closed?.as !== 'sent' || draft.closed.through !== service) continue;
      const before = outreach.contacts[draft.id];
      const next: Contact = { ...before, thread };
      if (row.replied) next.replied = true;
      if (row.bounced) next.bounced = true;
      if (row.optedOut) next.optedOut = true;
      if (row.followedUp) next.followedUp = true;
      if (isDeepStrictEqual(next, before)) continue;
      outreach.contacts[draft.id] = next;
      updated = true;
    }
  }
  if (updated) save();
}

export function observe(name: unknown, box: Mailbox, root = projectsRoot) {
  try {
    record(name, box, root);
  } catch {
    // A failed metadata write must not stop the owner reading a conversation.
  }
}

/** The one draft can be reconstructed from the immutable pitch, after checking again. */
function suggestion(draft: Draft) {
  const hello = draft.name ? `Hi ${draft.name},` : 'Hello,';
  const ask =
    draft.kind === 'link'
      ? `Would the resource I shared be useful to readers of ${draft.site}?`
      : `Would it be useful to explore this with the team at ${draft.site}?`;
  return `${hello}\n\nI wanted to follow up on “${draft.subject}”. ${ask}\n\nIf this isn't a fit, no need to reply. Thanks for your time.`;
}

/** Re-read after every asynchronous check. The owner may have marked a reply or blocked an address. */
export async function change(
  name: unknown,
  action: unknown,
  check: (only?: Draft) => Promise<Mailbox>,
  root = projectsRoot,
  get: Get = readPublisher,
  now = () => new Date(),
): Promise<OutreachResult> {
  try {
    if (!isRecord(action)) return refused(unchanged);
    const state = snapshot(name, root);
    if (!state) return refused(unchanged);
    const { signal, outreach, save } = state;
    if (action.do === 'block' || action.do === 'allow') {
      const email = addressOf(action.email);
      if (!email) return refused('Enter a valid email address.');
      const list = exclusions(root);
      if (!list) return refused(unchanged);
      saveExclusions(
        root,
        action.do === 'block' ? [...list, email] : list.filter((one) => one !== email),
      );
      return { ok: true };
    }
    if (action.do === 'wait' && validWait(action.days)) {
      outreach.days = action.days;
      save();
      return { ok: true };
    }
    const draft = signal.drafts.find((d) => d.id === action.id);
    if (draft?.closed?.as !== 'sent') return refused(changed);
    const contact = (outreach.contacts[draft.id] ??= {});
    if (action.do === 'outcome' && (action.outcome === null || validOutcome(action.outcome))) {
      if (action.outcome === null) delete contact.outcome;
      else contact.outcome = action.outcome;
    } else if (action.do === 'followed') {
      contact.followedUp = true;
    } else if (action.do === 'unlink' && contact.manual) {
      delete contact.manual;
    } else if (action.do === 'link' && validThread(action.thread)) {
      const { service, id } = action.thread;
      const list = (await check())[service];
      const row = list?.ok && list.conversations.find((c) => c.id === id);
      const fresh = snapshot(name, root);
      if (
        !fresh ||
        !isDeepStrictEqual(
          draft,
          fresh.signal.drafts.find((d) => d.id === draft.id),
        )
      )
        return refused(changed);
      const entry = (fresh.outreach.contacts[draft.id] ??= {});
      if (
        !row ||
        row.pitch ||
        row.own ||
        entry.manual ||
        entry.replied ||
        pitchFor(fresh.signal, service, id)
      )
        return refused('Choose an unlinked reply from the current mailbox.');
      entry.manual = { service, id };
      fresh.save();
      return { ok: true };
    } else if (
      action.do === 'follow' &&
      draft.closed.through &&
      due(signal, draft, now().getTime())
    ) {
      const box = await check(draft);
      record(name, box, root);
      const list = box[draft.closed.through];
      const rows = list?.ok ? list.conversations.filter((row) => row.pitch === draft.id) : [];
      const row = rows[0];
      if (
        rows.length !== 1 ||
        !row?.canFollowUp ||
        !row.own ||
        row.replied ||
        row.followedUp ||
        row.bounced ||
        row.optedOut
      )
        return refused(unsafe);
      const link =
        draft.kind === 'link' && draft.backlink && draft.resource
          ? await inspectLink(draft.backlink.article, draft.resource, get, now)
          : null;
      const fresh = snapshot(name, root);
      if (
        !fresh ||
        !isDeepStrictEqual(
          draft,
          fresh.signal.drafts.find((d) => d.id === draft.id),
        ) ||
        !due(fresh.signal, draft, now().getTime())
      )
        return refused(changed);
      const entry = fresh.outreach.contacts[draft.id];
      if (
        !entry?.thread ||
        entry.thread.id !== row.id ||
        entry.thread.service !== draft.closed.through
      )
        return refused(unsafe);
      if (link?.result === 'present') {
        entry.linked = true;
        fresh.save();
        return refused('The article already links to your resource. No follow-up is needed.');
      }
      if (draft.kind === 'link' && link?.result !== 'absent')
        return refused('The article could not be checked. No follow-up was drafted.');
      if (!entry.prepared) {
        entry.prepared = now().toISOString();
        fresh.save();
      }
      return { ok: true, text: suggestion(draft) };
    } else {
      return refused(action.do === 'follow' ? unsafe : unchanged);
    }
    save();
    return { ok: true };
  } catch {
    return refused(unchanged);
  }
}
