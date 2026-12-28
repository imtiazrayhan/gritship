import type { Conversation, Opened, Service } from '../../shared/mail';
import type { ThreadState } from '../../shared/inbox';
import { pitchFor } from '../../shared/outreach';
import { keyOf } from './conversing';
import type { State } from './desk';

export const VIEWS = [
  'All',
  'Needs reply',
  'Outreach',
  'Support',
  'Waiting',
  'Snoozed',
  'Done',
] as const;
export type View = (typeof VIEWS)[number];

export function markOf(state: State, service: Service, id: string) {
  const row = state.inbox?.threads[keyOf(service, id)];
  return row && row.account === state.facts.mail?.find((c) => c.service === service)?.added
    ? row
    : undefined;
}

/** Status follows the newest visible message. A new arrival reopens a completed thread. */
export function statusOf(
  one: Conversation,
  mark: ThreadState | undefined,
  opened?: Opened,
  now = Date.now(),
) {
  const message = opened?.ok ? opened.messages.at(-1) : undefined;
  const last = message && Date.parse(message.date) >= Date.parse(one.date) ? message : one;
  const current = (date?: string) => !!date && Date.parse(date) >= Date.parse(last.date);
  const done = current(mark?.done);
  const snoozed = !!mark?.until && mark.until > now;
  const waiting = last.own || current(mark?.waiting);
  const unread = !last.own && !current(mark?.seen) && (one.unread ?? true);
  const needs = !done && !snoozed && !waiting && !one.bounced && !one.optedOut;
  const support =
    mark?.support ??
    /\b(?:bug|issue|broken|help|support|error|fail(?:ed|s|ure)?|crash(?:es|ed)?|refund|billing|feedback|unable|problem|feature request|not working|cannot|can[’']t|doesn[’']t work)\b/i.test(
      one.subject,
    );
  return { date: last.date, unread, done, snoozed, waiting, needs, support };
}

export function rowsFor(
  state: State,
  service: Service,
  rows: Conversation[],
  view: View,
  query: string,
  now = Date.now(),
) {
  const search = query.trim().toLowerCase();
  return rows.flatMap((one) => {
    const opened = state.talks?.[keyOf(service, one.id)];
    if (
      search &&
      ![one.subject, one.name, one.address].some((s) => s.toLowerCase().includes(search))
    )
      return [];
    const status = statusOf(one, markOf(state, service, one.id), opened, now);
    const signal = state.facts.signal;
    const pitch = one.pitch ?? (signal && pitchFor(signal, service, one.id)?.id);
    const matches: Record<View, boolean> = {
      All: true,
      'Needs reply': status.needs,
      Outreach: !!pitch,
      Support: status.support,
      Waiting: !!status.waiting && !status.done && !status.snoozed,
      Snoozed: status.snoozed,
      Done: status.done,
    };
    if (!matches[view]) return [];
    const badge = status.done
      ? 'Done'
      : status.snoozed
        ? 'Snoozed'
        : one.bounced
          ? 'Bounced'
          : one.optedOut
            ? 'Opted out'
            : status.waiting
              ? 'Waiting'
              : pitch
                ? 'Outreach'
                : status.support
                  ? 'Support'
                  : '';
    return [{ one, date: status.date, unread: status.unread, badge }];
  });
}
