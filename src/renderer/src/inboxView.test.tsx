import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import type { Conversation, Opened } from '../../shared/mail';
import { markOf, rowsFor } from './inboxView';
import { InboxSettings, RelatedMail, ThreadTools } from './InboxTools';
import type { Acts, State } from './desk';
import type { Task } from '../../shared/board';

const date = '2026-12-01T12:00:00.000Z';
const later = '2026-12-02T12:00:00.000Z';
const account = '2026-10-01T12:00:00.000Z';
const row = {
  id: '8',
  name: 'Kim',
  address: 'kim@example.org',
  date,
  subject: 'Export failed',
} satisfies Conversation;
const task = { id: 12, added: date, title: 'Export fails' } as Task;
const state = (mark: object = {}) =>
  ({
    inbox: {
      background: false,
      knowledge: 'Free plan',
      threads: { 'gmail/8': { account, ...mark } },
    },
    facts: { mail: [{ added: account, service: 'gmail' }], board: { tasks: [task] } },
  }) as unknown as State;
const opened = {
  ok: true,
  from: 'me@example.org',
  to: row.address,
  subject: row.subject,
  messages: [{ ...row, own: false, text: 'Please help.' }],
} satisfies Opened;

describe('inbox views', () => {
  it('recognizes common descriptions of failures in support subjects', () => {
    for (const subject of [
      'Export fails',
      'Cannot log in',
      'Search doesn’t work',
      'Imports fail',
    ]) {
      expect(rowsFor(state(), 'gmail', [{ ...row, subject }], 'Support', '')).toHaveLength(1);
    }
  });
  it('filters only the displayed account and searches visible senders and subjects', () => {
    const rows: Conversation[] = [
      row,
      {
        ...row,
        id: '9',
        subject: 'Partnership',
        name: 'Lou',
        address: 'lou@example.com',
        pitch: 1,
        own: true,
      },
    ];
    expect(rowsFor(state(), 'gmail', rows, 'Needs reply', 'EXport')[0]).toMatchObject({
      unread: true,
      badge: 'Support',
    });
    expect(rowsFor(state(), 'gmail', rows, 'Waiting', 'lou@')[0]?.one.id).toBe('9');
    expect(rowsFor(state(), 'gmail', rows, 'Outreach', '')[0]?.one.id).toBe('9');
    expect(rowsFor(state(), 'gmail', rows, 'Support', '')).toHaveLength(1);
    expect(rowsFor(state({ support: false }), 'gmail', rows, 'Support', '')).toEqual([]);
    expect(rowsFor(state({ seen: date }), 'gmail', rows, 'All', 'kim')[0]?.unread).toBe(false);
    expect(rowsFor(state({ account: later, done: date }), 'gmail', rows, 'Done', '')).toEqual([]);
    expect(rowsFor(state({ done: date }), 'resend', rows, 'Done', '')).toEqual([]);
  });
  it('snoozes until the chosen time, reopens on a new reply and keeps bounces out of Needs reply', () => {
    const snoozed = state({ until: 200 });
    expect(rowsFor(snoozed, 'gmail', [row], 'Snoozed', '', 100)).toHaveLength(1);
    expect(rowsFor(snoozed, 'gmail', [row], 'Needs reply', '', 100)).toHaveLength(0);
    expect(rowsFor(snoozed, 'gmail', [row], 'Needs reply', '', 200)).toHaveLength(1);
    const done = state({ done: date, seen: date });
    expect(rowsFor(done, 'gmail', [row], 'Done', '')).toHaveLength(1);
    expect(rowsFor(done, 'gmail', [{ ...row, date: later }], 'Needs reply', '')[0]?.unread).toBe(
      true,
    );
    expect(
      rowsFor(done, 'gmail', [{ ...row, date: later, bounced: true }], 'Needs reply', ''),
    ).toEqual([]);
    expect(rowsFor(state({ waiting: date }), 'gmail', [row], 'Waiting', '')).toHaveLength(1);
    const live = state();
    live.talks = {
      'gmail/8': { ...opened, messages: [{ ...row, date: later, own: true, text: 'Here you go' }] },
    };
    expect(rowsFor(live, 'gmail', [row], 'Waiting', '')[0]?.date).toBe(later);
  });
  it('offers task creation, linking and a return path from the exact task only', () => {
    const show = (s: State) =>
      renderToStaticMarkup(
        <ThreadTools
          state={s}
          project="thing"
          acts={{} as Acts}
          opened={opened}
          reference={{ id: '8', service: 'gmail', account }}
          row={row}
          mark={markOf(s, 'gmail', '8')}
        />,
      );
    expect(show(state())).toContain('Create task');
    expect(show(state())).toContain('Link existing task');
    const linked = state({ task: { id: 12, added: date, notify: true } });
    expect(show(linked)).toContain('Notify when fixed');
    expect(show(linked)).toContain('#/p/thing/tasks/12');
    expect(show(linked)).not.toContain('Create task');
    const back = (t: Task) =>
      renderToStaticMarkup(<RelatedMail state={linked} task={t} project="thing" />);
    expect(back(task)).toContain('#/p/thing/mailbox/gmail/8');
    expect(back({ ...task, added: later })).toBe('');
  });
  it('discloses what gets shared, and never starts a poll or sends data when rendering settings', () => {
    const change = vi.fn();
    const html = renderToStaticMarkup(<InboxSettings saved={state().inbox!} change={change} />);
    expect(html).toContain('Free plan');
    expect(html).toContain('AI provider');
    expect(html).not.toContain('checked=""');
    expect(change).not.toHaveBeenCalled();
  });
});
