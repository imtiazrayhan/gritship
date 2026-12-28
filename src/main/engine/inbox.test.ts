import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Connection, Mailbox } from '../../shared/mail';
import { add, edit, known } from './board';
import { changeInbox, inbox, mailChecks, notices, writingContext } from './inbox';

const now = Date.parse('2026-12-14T00:00:00.000Z');
const at = (delta: number) => new Date(now + delta).toISOString();
const added = at(-100000);
const mail: Connection[] = [
  { service: 'gmail', address: 'owner@example.com', added, name: 'Owner' },
];
const ref = { service: 'gmail' as const, id: '42', account: added };
const own = { title: 'CSV export fails', todo: 'Repair the header', priority: 'p2' };
const key = 'gmail/42';
const listing = (date = at(10)): Mailbox => ({
  gmail: {
    ok: true,
    conversations: [
      { id: '42', name: 'Customer', address: 'reader@example.org', subject: 'Private case', date },
    ],
  },
});
let root: string;
let folder: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-inbox-'));
  folder = path.join(root, 'thing');
  fs.mkdirSync(folder);
  fs.writeFileSync(
    path.join(folder, 'project.json'),
    JSON.stringify({ repo: 'https://github.com/owner/thing', site: null }),
  );
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const set = (action: object) => changeInbox('thing', { ...ref, ...action }, mail, root, now);
const view = () => inbox('thing', root);
const poll = (box: Mailbox = listing(), when = now + 100) =>
  notices('thing', mail, box, root, when);

describe('mailbox preferences and marks', () => {
  it('keeps explicit public facts and marks, but no addresses, messages or subjects', () => {
    expect(view()).toEqual({ knowledge: '', background: false, threads: {} });
    expect(set({ do: 'settings', background: true, knowledge: 'Free for students.  ' }).ok).toBe(
      true,
    );
    expect(set({ do: 'support', on: true }).ok).toBe(true);
    expect(set({ do: 'seen', date: at(1) }).ok).toBe(true);
    expect(set({ do: 'done', date: at(1) }).ok).toBe(true);
    expect(view()?.threads[key]).toEqual({
      account: added,
      support: true,
      done: at(1),
      seen: at(1),
    });
    expect(poll()).toEqual([{ key }]);
    expect(writingContext('thing', 'gmail', '42', mail, root)).toEqual({
      knowledge: 'Free for students.',
    });
    expect(fs.readFileSync(path.join(folder, 'inbox.json'), 'utf8')).not.toMatch(
      /@|Private case|Customer/,
    );
    expect(set({ do: 'open' }).ok).toBe(true);
    expect(view()?.threads[key]?.done).toBeUndefined();
  });
  it('rejects malformed actions and changed accounts, never writes through unreadable settings', () => {
    for (const action of [
      { do: 'seen', date: 'today' },
      { do: 'link', task: 8 },
      { do: 'seen', id: '../42', date: at(1) },
      { do: 'snooze', hours: -1 },
      { do: 'snooze', hours: 1, account: at(2) },
      { do: 'support', on: 'on' },
      { do: 'create', own: { ...own, title: '' } },
      { do: 'settings', background: true, knowledge: 'a'.repeat(4001) },
      { do: 'settings', background: 'yes', knowledge: '' },
      { do: 'notify', on: true },
    ]) {
      expect(set(action).ok).toBe(false);
    }
    expect(inbox('../thing', root)).toBeNull();
    const file = path.join(folder, 'inbox.json');
    expect(fs.existsSync(file)).toBe(false);
    fs.writeFileSync(file, '{');
    expect(view()).toBeNull();
    expect(set({ do: 'support', on: true }).ok).toBe(false);
    expect(fs.readFileSync(file, 'utf8')).toBe('{');
  });
  it('alerts once for new inbound messages after opt-in and snooze, excluding read mail and owner replies', () => {
    expect(poll()).toEqual([]);
    set({ do: 'settings', knowledge: '', background: true });
    expect(poll(listing(at(-1)))).toEqual([]);
    set({ do: 'snooze', hours: 1 });
    expect(poll()).toEqual([]);
    expect(poll(listing(), now + 3600000)).toEqual([{ key }]);
    expect(poll(listing(), now + 3600001)).toEqual([]);
    set({ do: 'seen', date: at(25) });
    expect(poll(listing(at(25)), now + 3600002)).toEqual([]);
    set({ do: 'open' });
    const box = listing(at(50));
    if (box.gmail?.ok) box.gmail.conversations[0]!.own = true;
    expect(poll(box)).toEqual([]);
    expect(poll(listing(at(50)))).toEqual([{ key }]);
    set({ do: 'waiting', date: at(70) });
    expect(poll(listing(at(70)))).toEqual([]);
    set({ do: 'settings', knowledge: '', background: false });
    expect(poll(listing(at(80)))).toEqual([]);
  });
  it('pauses during quiet hours and suppresses overlapping and stale account checks', async () => {
    const alert = vi.fn();
    let next = mail;
    const read = vi.fn(async () => listing());
    const io = { read, connections: () => next, quiet: () => undefined, alert };
    const check = mailChecks(io, root);
    await check();
    expect(read).not.toHaveBeenCalled();
    set({ do: 'settings', knowledge: '', background: true });
    const hours = new Date().getHours();
    const clock = (hour: number) => String((hour + 24) % 24).padStart(2, '0') + ':00';
    await mailChecks(
      { ...io, quiet: () => ({ from: clock(hours - 1), to: clock(hours + 1) }) },
      root,
    )();
    expect(read).not.toHaveBeenCalled();
    const checking = check();
    await check();
    await checking;
    expect(read).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith('thing', [{ key }]);
    read.mockImplementationOnce(async () => {
      next = [];
      return listing(at(30));
    });
    await check();
    expect(alert).toHaveBeenCalledTimes(1);
  });
});

describe('mail and tasks', () => {
  it('masks recognizable secrets in a reviewed mail report before the board keeps it', () => {
    const token = 'ghp_' + 'x'.repeat(36);
    const report = { ...own, title: 'Problem with ' + token, todo: 'Try ' + token };
    expect(set({ do: 'create', own: report }).ok).toBe(true);
    const task = known('thing', root).tasks[0]!;
    expect(task.title).toContain('[secret]');
    expect(task.todo).toContain('[secret]');
    expect(fs.readFileSync(path.join(folder, 'board.json'), 'utf8')).not.toContain(token);
  });
  it('creates one review-only task and can unlink and reconnect without losing it', () => {
    expect(set({ do: 'create', own: { ...own, auto: true } }).ok).toBe(true);
    const task = known('thing', root).tasks[0]!;
    expect(task).toMatchObject({
      title: own.title,
      todo: own.todo,
      auto: false,
      outside: { able: true },
    });
    edit('thing', task.id, { auto: true }, root);
    expect(known('thing', root).tasks[0]?.auto).toBe(false);
    expect(set({ do: 'create', own }).ok).toBe(false);
    expect(set({ do: 'unlink' }).ok).toBe(true);
    expect(known('thing', root).tasks).toHaveLength(1);
    expect(set({ do: 'link', task: task.id }).ok).toBe(true);
    expect(view()?.threads[key]?.task).toEqual({ id: task.id, added: task.added, notify: false });
  });
  it('only offers an update for the linked deployed revision, and alerts once without checking mail', async () => {
    add('thing', own, root);
    const task = known('thing', root).tasks[0]!;
    const file = path.join(folder, 'board.json');
    const commit = 'a'.repeat(40);
    const at = '2026-12-22T00:00:00.000Z';
    const pushed = { ok: true, commit, at, base: 'main' };
    const release = (revision: string, extra = {}) => {
      const forged = {
        ok: true,
        by: 'claude',
        at,
        folder: 'work',
        branch: 'fix',
        files: [{ path: 'x', added: 1, removed: 0 }],
        more: 0,
        pushed,
        released: {
          ...pushed,
          url: 'https://example.org/',
          test: 'held',
          deployment: { at, revision },
          ...extra,
        },
      };
      fs.writeFileSync(file, JSON.stringify({ tasks: [{ ...task, forged }], last: null }));
    };
    set({ do: 'link', task: task.id });
    set({ do: 'notify', on: true });
    const context = () => writingContext('thing', 'gmail', ref.id, mail, root);
    expect(context().shipped).toBeUndefined();
    release('b'.repeat(40));
    expect(poll()).toEqual([]);
    release(commit, { expectsTrial: true });
    expect(context().shipped).toBeUndefined();
    release(commit, { test: 'broke', undo: pushed });
    expect(poll()).toEqual([]);
    release(commit);
    expect(context().shipped).toBe(task.id);
    expect(writingContext('thing', 'gmail', '72', mail, root).shipped).toBeUndefined();
    expect(writingContext('thing', 'gmail', '42', [], root).shipped).toBeUndefined();
    const read = vi.fn(async () => listing());
    const alert = vi.fn();
    const check = mailChecks(
      { read, connections: () => mail, quiet: () => undefined, alert },
      root,
    );
    await check();
    await check();
    expect(read).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledExactlyOnceWith('thing', [{ key, task: task.id }]);
    set({ do: 'unlink' });
    expect(context().shipped).toBeUndefined();
  });
});
