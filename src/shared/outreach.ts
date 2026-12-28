import type { Service } from './mail';
import type { Draft, Signal } from './signal';

export type ConversationRef = { service: Service; id: string };

export const outcomes = ['replied', 'interested', 'successful', 'declined', 'bounced'] as const;
export type Outcome = (typeof outcomes)[number];

/** Keep the association and outcomes, never an incoming message or its subject. */
export interface Contact {
  thread?: ConversationRef;
  /** A separate reply picked by the owner can coexist with the original sent thread. */
  manual?: ConversationRef;
  replied?: true;
  bounced?: true;
  optedOut?: true;
  followedUp?: true;
  linked?: true;
  outcome?: Outcome;
  prepared?: string;
}

export interface Outreach {
  days: number;
  blocked: string[];
  contacts: Record<number, Contact>;
  unreadable?: true;
}

export const WAIT_DAYS = 7;
export type OutreachAction =
  | { do: 'block' | 'allow'; email: string }
  | { do: 'wait'; days: number }
  | { do: 'link'; id: number; thread: ConversationRef }
  | { do: 'outcome'; id: number; outcome: Outcome | null }
  | { do: 'unlink' | 'follow' | 'followed'; id: number };

export type OutreachResult = { ok: true; text?: string } | { ok: false; why: string };

export function pitchFor(signal: Signal, service: Service, id: string) {
  return signal.drafts.find((draft) => {
    const contact = signal.outreach?.contacts[draft.id];
    return (
      draft.closed?.as === 'sent' &&
      [contact?.thread, contact?.manual].some((ref) => ref?.service === service && ref.id === id)
    );
  });
}

export function blocked(signal: Signal, draft: Draft) {
  return !!signal.outreach?.unreadable || !!signal.outreach?.blocked.includes(draft.email);
}

export function linked(draft: Draft, contact?: Contact) {
  const link = draft.backlink;
  return !!contact?.linked || link?.week?.result === 'present' || link?.month?.result === 'present';
}

export function replied(contact?: Contact) {
  return (
    !!contact?.replied ||
    !!contact?.manual ||
    contact?.outcome === 'interested' ||
    contact?.outcome === 'declined' ||
    contact?.outcome === 'replied'
  );
}

export function due(signal: Signal, draft: Draft, now = Date.now()) {
  const { closed } = draft;
  if (closed?.as !== 'sent' || !closed.through || draft.tried || blocked(signal, draft))
    return false;
  const contact = signal.outreach?.contacts[draft.id];
  if (
    contact?.outcome ||
    contact?.followedUp ||
    contact?.bounced ||
    contact?.optedOut ||
    replied(contact) ||
    linked(draft, contact)
  )
    return false;
  if (
    draft.kind === 'link' &&
    (!draft.backlink || !draft.resource || !draft.body.split('\n').includes(draft.resource))
  )
    return false;
  return now - Date.parse(closed.at) >= (signal.outreach?.days ?? WAIT_DAYS) * 86_400_000;
}

export function phase(signal: Signal, draft: Draft, now = Date.now()): string {
  const contact = signal.outreach?.contacts[draft.id];
  if (contact?.bounced || contact?.outcome === 'bounced') return 'Bounced';
  if (contact?.optedOut) return 'Opted out';
  if (contact?.outcome === 'declined') return 'Declined';
  if (contact?.outcome === 'successful' || linked(draft, contact)) return 'Successful';
  if (contact?.outcome === 'interested') return 'Interested';
  if (replied(contact)) return 'Replied';
  if (blocked(signal, draft)) return 'On hold';
  if (contact?.followedUp) return 'Followed up';
  if (due(signal, draft, now)) return contact?.prepared ? 'Follow-up drafted' : 'Follow-up due';
  return 'Sent';
}

/** Each original pitch counts once. A backlink alone gives no evidence of a human reply. */
export function performanceOf(drafts: readonly Draft[], outreach?: Outreach) {
  let sent = 0,
    replies = 0,
    positive = 0,
    backlinks = 0,
    partnerships = 0,
    bounces = 0;
  for (const draft of drafts) {
    if (draft.closed?.as !== 'sent') continue;
    sent++;
    const contact = outreach?.contacts[draft.id];
    if (contact?.bounced || contact?.outcome === 'bounced') {
      bounces++;
      continue;
    }
    if (replied(contact)) {
      replies++;
      if (
        !contact?.optedOut &&
        (contact?.outcome === 'interested' || contact?.outcome === 'successful')
      )
        positive++;
    }
    if (
      draft.kind === 'link' &&
      (contact?.outcome === 'successful' ||
        (draft.backlink?.before.result === 'absent' && linked(draft, contact)))
    )
      backlinks++;
    if (draft.kind === 'partner' && contact?.outcome === 'successful') partnerships++;
  }
  return { sent, replies, positive, backlinks, partnerships, bounces };
}
