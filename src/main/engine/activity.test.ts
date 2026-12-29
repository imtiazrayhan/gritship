import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Entry, Logged } from '../../shared/activity';
import type { Ran } from '../../shared/board';
import type { Sought } from '../../shared/signal';
import { known } from './activity';
import { run as runAgent } from './agents';
import { fits, type Job } from './ask';
import { run as runBeacon } from './beacon';
import { known as boardOf, OPEN, run as runRadar, settle, type Decision } from './board';
import { ALL, EACH, note, onNote } from './log';
import { run as runSignal, WAITING } from './signal';

const roots: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

const at = (minute: number) => new Date(Date.UTC(2026, 11, 20, 8, minute)).toISOString();
const ran = (minute: number, summary = 'One.'): Ran => ({
  ok: true,
  at: at(minute),
  by: 'claude',
  added: 1,
  summary,
});
const sought = (minute: number): Sought => ({
  ok: true,
  at: at(minute),
  by: 'claude',
  added: 1,
  left: 0,
  summary: 'One person.',
});
const task = (id: number, more: object = {}) => ({
  id,
  key: `k-${id}`,
  title: `Matter ${id}`,
  priority: 'p2',
  auto: true,
  why: 'w',
  evidence: 'e',
  todo: 't',
  done: 'd',
  added: at(0),
  by: 'claude',
  ...more,
});
const scout = {
  id: 1,
  name: 'Scout',
  assignment: 'Look at every page of the product.',
  added: at(0),
  often: 'never',
  last: null,
};

function projects() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-activity-'));
  roots.push(root);
  const folder = path.join(root, 'thing');
  fs.mkdirSync(path.join(folder, 'repo'), { recursive: true });
  const put = (name: string, value: unknown) =>
    fs.writeFileSync(
      path.join(folder, `${name}.json`),
      typeof value === 'string' ? value : JSON.stringify(value),
    );
  put('project', { repo: 'https://github.com/owner/thing', site: null });
  put('profile', {
    about: 'A thing.',
    audience: 'All.',
    stack: [],
    read: at(0),
    by: 'claude',
    corrected: false,
    agents: {
      board: { fits: true, why: 'Yes.' },
      coder: { fits: true, why: 'Yes.' },
      growth: { fits: true, why: 'Yes.' },
      outreach: { fits: true, why: 'Yes.' },
    },
  });
  return {
    root,
    folder,
    put,
    saved: () => fs.readFileSync(path.join(folder, 'activity.json'), 'utf8'),
  };
}
const said = (entries: Entry[]) =>
  entries.map(
    (one) =>
      `${typeof one.who === 'string' ? one.who : one.who.name} ${one.did} ${one.at.slice(14, 16)}`,
  );

describe('known', () => {
  it('shows saved Sentinel decisions in time order, including different decisions at the same instant', () => {
    const { root, folder, put, saved } = projects();
    note(folder, { did: 'began', who: 'forge', task: 12, at: at(4) });
    const before = saved();
    const revision = { head: 'a'.repeat(40), base: 'b'.repeat(40), target: 'main' };
    const token = 'ghp_' + 'x'.repeat(36);
    put('sentinel', {
      repo: 'https://github.com/owner/thing',
      at: at(7),
      error: null,
      pulls: [],
      history: [
        { ...revision, number: 12, at: at(6), what: 'Sentinel merged into main.' },
        { ...revision, number: 12, at: at(6), what: 'Sentinel requested a merge into main.' },
        { ...revision, number: 99, at: at(6), what: 'Owner review needed.' },
        { ...revision, number: 22, at: at(1), what: 'Failed.\n' + token },
      ],
    });
    const events = known('thing', root);
    expect(said(events)).toEqual([
      'sentinel decided 06',
      'sentinel decided 06',
      'sentinel decided 06',
      'forge began 04',
      'sentinel decided 01',
    ]);
    expect(events[0]).toEqual({
      did: 'decided',
      who: 'sentinel',
      number: 12,
      at: at(6),
      what: 'Sentinel merged into main.',
    });
    expect(events.at(-1)).toMatchObject({ number: 22, what: 'Failed. ghp_[secret]' });
    expect(saved()).toBe(before);
    expect(known('thing', root)).toEqual(events);
  });

  it('keeps other activity available if Sentinel history is unreadable or for another repo', () => {
    const { root, folder, put } = projects();
    note(folder, { did: 'began', who: 'forge', task: 1, at: at(1) });
    put('sentinel', '{');
    expect(said(known('thing', root))).toEqual(['forge began 01']);
    put('sentinel', {
      repo: 'https://github.com/owner/other',
      at: at(2),
      error: null,
      pulls: [],
      history: [
        {
          number: 4,
          head: 'a'.repeat(40),
          base: 'b'.repeat(40),
          target: 'main',
          at: at(2),
          what: 'Reviewed.',
        },
      ],
    });
    expect(said(known('thing', root))).toEqual(['forge began 01']);
  });

  it('shows what a project from before the log has, and writes nothing', () => {
    const { root, folder, put } = projects();
    put('board', {
      tasks: [
        task(1, {
          notes: [{ at: at(9), text: 'Yes?', by: 'helm', asks: true }],
          forged: { ok: false, at: at(8), why: 'blocked', detail: 'No.' },
        }),
      ],
      last: ran(7),
    });
    put('growth', { last: ran(6) });
    put('agents', { next: 2, agents: [{ ...scout, last: ran(5) }] });
    put('signal', { drafts: [], last: sought(4) });
    put('helm', {
      on: false,
      forge: false,
      beacon: false,
      signal: false,
      rounds: [
        {
          at: at(4),
          heard: null,
          radar: ran(3),
          beacon: null,
          signal: null,
          agents: [],
          forge: null,
        },
      ],
      starts: [
        { task: 1, at: at(2) },
        { task: 1, at: at(8) },
      ],
    });
    const before = fs.readdirSync(folder).sort();

    const entries = known('thing', root);

    expect(said(entries)).toEqual([
      'helm answered 09',
      'forge ended 08',
      'helm gave 08',
      'radar ran 07',
      'beacon ran 06',
      'Scout ran 05',
      'signal sought 04',
      'radar ran 03',
      'helm gave 02',
    ]);
    expect(entries.filter((one) => one.did === 'gave').map((one) => one.nth)).toEqual([2, 1]);
    expect(fs.readdirSync(folder).sort()).toEqual(before);
  });

  it('shows a run that a round of Helm holds and the record of its agent holds too once', () => {
    const { root, folder, put } = projects();
    const round = { heard: null, radar: null, beacon: null, signal: null, agents: [], forge: null };
    put('board', { tasks: [], last: ran(7) });
    put('growth', { last: ran(6) });
    put('signal', { drafts: [], last: sought(5) });
    put('helm', {
      rounds: [
        { ...round, at: at(8), radar: ran(7), beacon: ran(6), signal: sought(5) },
        // A round names an agent of the owner without its number. So nobody can tell which one it was.
        { ...round, at: at(4), radar: ran(3), agents: [{ name: 'Scout', ran: ran(2) }] },
        { ...round, at: at(2), beacon: ran(1), signal: sought(0) },
      ],
    });
    const all = [
      'radar ran 07',
      'beacon ran 06',
      'signal sought 05',
      'radar ran 03',
      'beacon ran 01',
      'signal sought 00',
    ];
    expect(said(known('thing', root))).toEqual(all);
    note(folder, { did: 'ran', who: 'radar', at: at(3), ran: ran(3) });
    note(folder, { did: 'ran', who: 'radar', at: at(7), ran: ran(7) });
    note(folder, { did: 'sought', who: 'signal', at: at(5), ran: sought(5) });
    expect(said(known('thing', root))).toEqual(all);
  });

  it('shows an answer of Helm once, and knows from the log whether the task was changed', () => {
    const { root, folder, put } = projects();
    const answer = (minute: number) => ({ at: at(minute), text: 'Done.', by: 'helm' });
    const notes = [
      answer(2),
      { at: at(3), text: 'Thanks.' },
      answer(4),
      { at: at(5), text: 'It is done.', by: 'forge' },
    ];
    put('board', { tasks: [task(1, { notes }), task(2, { notes: [answer(4)] })], last: null });
    const line = { did: 'answered', who: 'helm', asks: false, changed: true } as const;
    note(folder, { ...line, at: at(4), task: 1 }, { ...line, at: at(4), task: 2 });
    expect(known('thing', root)).toEqual([
      { ...line, at: at(4), task: 1 },
      { ...line, at: at(4), task: 2 },
      { ...line, at: at(2), task: 1, changed: null },
    ]);
    // The board has all four, so the reader left two of them out.
    expect(boardOf('thing', root).tasks[0]?.notes).toHaveLength(4);
  });

  it('counts what Helm gave Forge anew on each day, as the clock of this Mac has it', () => {
    const { root, put } = projects();
    const local = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
    const starts = [local(20, 9), local(20, 23), local(21, 0), local(21, 9), local(21, 12)];
    put('helm', { starts: starts.map((at) => ({ task: 1, at })) });
    expect(known('thing', root)).toEqual(
      [1, 2, 1, 2, 3]
        .map((nth, n) => ({ did: 'gave', who: 'helm', at: starts[n], task: 1, nth }))
        .reverse(),
    );
  });

  it('shows no last run that the engine would not have kept', () => {
    const { root, put } = projects();
    const own = { assignment: 'Look at every page of the product.', added: at(0) };
    for (const last of [
      { ok: false, at: at(5), why: 'full', detail: '40' },
      { ok: false, at: at(5), why: 'ai', detail: null },
      { ...ran(5), added: -1 },
      { ...ran(5), at: 'soon' },
      'never',
    ]) {
      put('board', { tasks: [], last });
      put('growth', { last });
      put('signal', { drafts: [], last });
      put('agents', { next: 2, agents: [{ id: 1, name: 'Scout', ...own, last }] });
      expect(known('thing', root), JSON.stringify(last)).toEqual([]);
    }
  });

  it('knows nothing of a project that is not there, or in which nothing happened', () => {
    const { root } = projects();
    for (const name of ['nothing', 'thing/repo', 7, null, 'thing'])
      expect(known(name, root)).toEqual([]);
  });

  it('names nothing twice, and finds a line that was lost', () => {
    const { root, folder, put } = projects();
    put('growth', { last: ran(6) });
    note(folder, { did: 'ran', who: 'beacon', at: at(1), ran: ran(1) });
    // The app was closed between the record of Beacon and its line.
    expect(said(known('thing', root))).toEqual(['beacon ran 06', 'beacon ran 01']);
    note(folder, { did: 'ran', who: 'beacon', at: at(6), ran: ran(6) });
    expect(said(known('thing', root))).toEqual(['beacon ran 06', 'beacon ran 01']);
  });

  it('tells the end of work once, also when the log dates it later than the task', () => {
    const { root, folder, put } = projects();
    put('board', {
      tasks: [task(1, { forged: { ok: false, at: at(8), why: 'blocked', detail: 'No.' } })],
      last: null,
    });
    note(folder, {
      did: 'ended',
      who: 'forge',
      at: at(9),
      task: 1,
      end: 'blocked',
      failed: null,
      pull: null,
    });
    expect(said(known('thing', root))).toEqual(['forge ended 09']);
  });

  const made = {
    ok: true,
    by: 'claude',
    branch: 'gritship/task-1',
    folder: '~/work',
    files: [{ path: 'README.md', added: 1, removed: 1 }],
    more: 0,
  };
  const sent = { ok: true, commit: 'a'.repeat(40), base: 'main' };
  const checks = (minute: number, ok: boolean) => ({
    ran: true,
    at: at(minute),
    steps: [{ name: 'test', ok, secs: 1, out: null }],
    left: [],
  });
  /** What a folder shows whose only task has this record of Forge, with these lines in the log. */
  const ends = (forged: object, ...log: Logged[]) => {
    const { root, folder, put } = projects();
    put('board', { tasks: [task(1, { forged })], last: null });
    note(folder, ...log);
    return known('thing', root).filter((one) => one.did === 'ended');
  };
  const began = (minute: number): Logged => ({
    did: 'began',
    who: 'forge',
    at: at(minute),
    task: 1,
  });

  it('says of work from before the log only what Forge alone can have done', () => {
    const waits = { end: 'waits', at: at(8), failed: null, pull: null };
    const change = { ...made, at: at(8) };
    // The owner has a button that pushes a change, and one that runs its checks again. The task
    // does not say who pressed, so neither is told as the work of Forge.
    expect(ends(change)).toMatchObject([waits]);
    expect(ends({ ...change, pushed: { ...sent, at: at(30) } })).toMatchObject([waits]);
    expect(ends({ ...change, checks: checks(30, false) })).toMatchObject([waits]);
    // A pull request and a release come only after a push that Forge made by itself.
    const pushed = { ...sent, at: at(12) };
    const opened = { ok: true, at: at(13), number: 7 };
    const later = { checks: checks(30, false) };
    expect(ends({ ...change, ...later, pushed, opened })).toMatchObject([
      { end: 'pushed', at: at(13), failed: null, pull: 7 },
    ]);
    const released = { ...sent, at: at(14), url: 'https://thing.example/', test: 'broke' };
    expect(ends({ ...change, pushed, released })).toMatchObject([
      { end: 'broke', at: at(14), pull: null },
    ]);
  });

  it('leaves it to the log how work ended that the log saw begin', () => {
    const change = { ...made, at: at(8) };
    // The app was closed while the checks ran. The change is on the task, and the work has no end.
    expect(ends(change, began(6))).toEqual([]);
    // This change is older than the work that the log saw begin.
    expect(ends(change, began(9))).toMatchObject([{ end: 'waits', at: at(8) }]);
    // And what the log saw of another task says nothing of this one.
    const { end, failed, pull } = { end: 'waits', failed: null, pull: null } as const;
    const other: Logged[] = [
      { did: 'began', who: 'forge', at: at(6), task: 2 },
      { did: 'ended', who: 'forge', at: at(9), task: 2, end, failed, pull },
    ];
    expect(ends(change, ...other).map((one) => 'task' in one && one.task)).toEqual([2, 1]);
  });

  it('tells nothing of a task that had the number of one that is on the board now', () => {
    const { root, folder, put } = projects();
    // The owner deleted board.json, and the numbers began anew.
    put('board', { tasks: [task(1, { added: at(20) })], last: null });
    put('helm', { starts: [1, 21].map((minute) => ({ task: 1, at: at(minute) })) });
    note(folder, began(2), { ...began(3), task: 2 } as Logged, began(22));
    expect(said(known('thing', root))).toEqual([
      'forge began 22',
      'helm gave 21',
      'forge began 03',
    ]);
  });

  it('shows a line once that stands twice in the file', () => {
    const { root, put } = projects();
    const line = { did: 'ran', who: 'radar', at: at(4), ran: ran(4) };
    put('activity', { entries: [line, line] });
    expect(said(known('thing', root))).toEqual(['radar ran 04']);
  });

  it('leaves out a line that was changed by hand, and only that one', () => {
    const { root, put } = projects();
    const own = { id: 1, name: 'Scout' };
    const good = {
      ran: { did: 'ran', who: own, at: at(4), ran: ran(4) },
      sought: { did: 'sought', who: 'signal', at: at(4), ran: sought(4) },
      began: { did: 'began', who: 'forge', at: at(4), task: 3 },
      ended: {
        did: 'ended',
        who: 'forge',
        at: at(4),
        task: 3,
        end: 'pushed',
        failed: null,
        pull: 7,
      },
      answered: { did: 'answered', who: 'helm', at: at(4), task: 3, asks: false, changed: true },
    };
    const every = [{ at: 'yesterday' }, { at: 4 }, { did: 'gave' }, { did: null }];
    const numbers = [0, -1, 1.5, '3', 1e300, null].map((id) => ({ task: id }));
    const bad: Record<keyof typeof good, object[]> = {
      ran: [
        ...['nobody', 'forge', 'signal', null, { ...own, id: 0 }, { ...own, name: ' ' }].map(
          (who) => ({ who }),
        ),
        ...[null, 'ok', { ...ran(4), by: 'you' }, { ...ran(4), added: 1.5 }].map((one) => ({
          ran: one,
        })),
        { ran: { ok: false, at: at(4), why: 'full', detail: '40' } },
      ],
      sought: [{ who: 'radar' }, { ran: ran(4) }, { ran: { ...sought(4), left: -1 } }],
      began: [{ who: 'helm' }, ...numbers],
      ended: [{ who: own }, { end: 'unheard' }, { end: null }, ...numbers],
      answered: [{ who: 'forge' }, { asks: 'no' }, { asks: undefined }, ...numbers],
    };
    const first = { did: 'began', who: 'forge', at: at(5), task: 1 };
    const last = { did: 'began', who: 'forge', at: at(3), task: 1 };
    for (const [kind, line] of Object.entries(good)) {
      put('activity', { entries: [first, line, last] });
      expect(known('thing', root), kind).toEqual([first, line, last]);
      for (const wrong of [...every, ...bad[kind as keyof typeof good]]) {
        put('activity', { entries: [first, { ...line, ...wrong }, last] });
        expect(known('thing', root), `${kind} ${JSON.stringify(wrong)}`).toEqual([first, last]);
      }
    }
    // What is only a part of a line and does not show is left out of it.
    const odd = { ...good.ended, failed: 7, pull: '7' };
    put('activity', { entries: ['a line', null, 7, [], odd] });
    expect(known('thing', root)).toEqual([{ ...good.ended, pull: null }]);
    // The date of a run is the one that its tasks have.
    put('activity', { entries: [{ ...good.ran, at: at(1) }] });
    expect(known('thing', root)).toEqual([good.ran]);
  });

  it('takes a file that is no log for an empty one', () => {
    const { root, folder, put } = projects();
    for (const text of ['not json', '', '[]', '7', 'null', '{"entries":7}', '{}']) {
      put('activity', text);
      expect(known('thing', root), text).toEqual([]);
    }
    fs.rmSync(path.join(folder, 'activity.json'));
    fs.mkdirSync(path.join(folder, 'activity.json'));
    expect(known('thing', root)).toEqual([]);
  });
});

describe('note', () => {
  it('keeps lines of a kind that only a newer app knows', () => {
    const { root, folder, put, saved } = projects();
    put('activity', { entries: [{ did: 'dreamt', who: 'forge', at: at(1), of: 'sheep' }] });
    note(folder, { did: 'began', who: 'forge', at: at(2), task: 1 });
    expect(saved()).toContain('sheep');
    expect(said(known('thing', root))).toEqual(['forge began 02']);
  });

  it('goes on after a line whose agent is nothing that this app knows', () => {
    const { root, folder, put } = projects();
    const odd = { id: { toString: 1, valueOf: 1 }, name: 'Odd' };
    put('activity', { entries: [{ did: 'began', who: odd, at: at(1), task: 1 }] });
    note(folder, { did: 'began', who: 'forge', at: at(2), task: 1 });
    expect(said(known('thing', root))).toEqual(['forge began 02']);
  });

  /** The lines that the file holds. */
  const inFile = (text: string) => (JSON.parse(text) as { entries: Logged[] }).entries;
  const forge = (minute: number): Logged => ({
    did: 'began',
    who: 'forge',
    at: at(minute),
    task: 1,
  });

  it('adds to what is there, the newest first, also twice in the same moment', () => {
    const { folder, put, saved } = projects();
    put('activity', 'no log');
    note(folder, forge(2));
    note(folder, forge(3));
    // A run is dated by its end, and its line can come after that of a later one.
    note(folder, { did: 'ran', who: 'radar', at: at(1), ran: ran(1) });
    expect(inFile(saved()).map((one) => one.at)).toEqual([at(3), at(2), at(1)]);
    // Without a line there is nothing to write.
    fs.rmSync(path.join(folder, 'activity.json'));
    note(folder);
    expect(fs.existsSync(path.join(folder, 'activity.json'))).toBe(false);
  });

  it('shows a number of lines of all agents together, also from a file that holds more', () => {
    const { root, put } = projects();
    put('activity', {
      entries: Array.from({ length: 900 }, (_, n) => ({
        did: 'ran',
        who: { id: n + 1, name: `A${n}` },
        at: at(n),
        ran: ran(n),
      })),
    });
    expect(known('thing', root)).toHaveLength(ALL);
  });

  it('keeps the newest lines of an agent in the file, and those of a quiet one', () => {
    const { root, folder, saved } = projects();
    note(folder, { did: 'ran', who: 'beacon', at: at(0), ran: ran(0) });
    for (let n = 1; n <= EACH + 20; n++) note(folder, forge(n));
    const lines = inFile(saved());
    expect(lines).toHaveLength(EACH + 1);
    expect(lines[0]).toEqual(forge(EACH + 20));
    expect(lines.at(-2)).toEqual(forge(21));
    expect(lines.at(-1)).toMatchObject({ who: 'beacon' });
    expect(known('thing', root)).toEqual(lines);
  });

  it('keeps a number of lines of all agents together, the newest ones', () => {
    const { root, folder, put, saved } = projects();
    // The agents that the owner added and removed again have their lines too, with their numbers.
    const own = (n: number) => ({
      did: 'ran',
      who: { id: n, name: 'Own' },
      at: at(n),
      ran: ran(n),
    });
    put('activity', { entries: Array.from({ length: 900 }, (_, n) => own(n + 1)) });
    note(folder, forge(901));
    const lines = inFile(saved());
    expect(lines).toHaveLength(ALL);
    expect(lines[0]).toEqual(forge(901));
    expect(lines.at(-1)).toEqual(own(900 - ALL + 2));
    expect(known('thing', root)).toEqual(lines);
  });

  // The user who may open every file cannot make one that is shut.
  it.skipIf(process.getuid?.() === 0)('keeps the lines of a file that may not be opened', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { folder, saved } = projects();
    const file = path.join(folder, 'activity.json');
    note(folder, forge(1));
    fs.chmodSync(file, 0o000);

    note(folder, forge(2));

    expect(logged).toHaveBeenCalledWith('activity: The file activity.json cannot be read.');
    fs.chmodSync(file, 0o600);
    expect(inFile(saved())).toEqual([forge(1)]);
  });

  it('keeps no secret, and tells none to who listens', () => {
    const { folder, saved } = projects();
    const key = `ghp_${'a1B2'.repeat(9)}`;
    const heard: unknown[] = [];
    const stop = onNote((_folder, lines) => heard.push(...lines));
    const line = (detail: string): Logged => ({
      did: 'ran',
      who: 'radar',
      at: at(1),
      ran: { ok: false, at: at(1), why: 'failed', detail },
    });

    note(folder, line(`gh said: bad token ${key}`));
    stop();

    expect(inFile(saved())).toEqual([line('gh said: bad token ghp_[secret]')]);
    expect(heard).toEqual([line('gh said: bad token ghp_[secret]')]);
  });

  it('is for the eyes of the user alone, leaves no draft, and never throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { folder } = projects();
    note(folder, { did: 'began', who: 'forge', at: at(1), task: 1 });
    expect(fs.statSync(path.join(folder, 'activity.json')).mode & 0o777).toBe(0o600);
    expect(() =>
      note(path.join(folder, 'gone'), { did: 'began', who: 'forge', at: at(1), task: 1 }),
    ).not.toThrow();
    // Nothing in the folder can be reached, and not even the draft can be looked for.
    const file = path.join(folder, 'activity.json');
    expect(() => note(file, { did: 'began', who: 'forge', at: at(1), task: 1 })).not.toThrow();
    fs.rmSync(path.join(folder, 'activity.json'));
    fs.mkdirSync(path.join(folder, 'activity.json'));
    expect(() => note(folder, { did: 'began', who: 'forge', at: at(1), task: 1 })).not.toThrow();
    expect(fs.readdirSync(folder).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });
});

describe('the runs', () => {
  const io = (root: string) => ({
    root,
    models: () => Promise.resolve(['claude-x', 'gemini-x']),
    refresh: () => Promise.resolve(null),
  });
  const found = (title: string) => () =>
    Promise.resolve({
      by: 'claude' as const,
      model: 'x',
      value: {
        tasks: [
          {
            title,
            key: title,
            priority: 'p2',
            auto: true,
            why: 'w',
            evidence: 'e',
            todo: 't',
            done: 'd',
          },
        ],
        summary: title,
        blocked: '',
      },
    } as never);

  it('delivers an observation to the named agent once, after a successful run', async () => {
    const { root, put } = projects();
    put('agents', { next: 2, agents: [scout] });
    const jobs: Job[] = [];
    const text = 'The price on the checkout page differs from the guide.';
    const run = (extra: object = {}) => ({
      ...io(root),
      ask: async (job: Job) => {
        jobs.push(job);
        const value = { tasks: [], summary: '', blocked: '', ...extra };
        expect(fits(job.schema, value)).toBeNull();
        return { by: 'claude' as const, value };
      },
    });
    await runRadar('thing', run({ agentNotes: [{ to: 'agent-1', text }] }));
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.prompt).toContain('Scout');
    expect(boardOf('thing', root).tasks).toEqual([]);
    const notes = () => known('thing', root).filter((one) => one.did === 'note');
    expect(notes()).toMatchObject([
      { who: 'radar', to: { id: 1, name: 'Scout' }, text, status: 'pending' },
    ]);
    await runBeacon('thing', run());
    expect(jobs.at(-1)?.prompt).not.toContain(text);
    await runAgent('thing', 1, { ...io(root), ask: () => Promise.reject(new Error('offline')) });
    expect(notes()[0]?.status).toBe('pending');
    await runAgent('thing', 1, run({ usedNotes: [1] }));
    expect(jobs.at(-1)?.prompt).toContain(text);
    expect(notes()[0]?.status).toBe('used');
    await runAgent('thing', 1, run());
    expect(jobs.at(-1)?.prompt).not.toContain(text);
    expect(notes()).toHaveLength(1);
  });

  it('keeps free text, private names and assignments out of Signal in both directions', async () => {
    const { root, put } = projects();
    put('agents', { next: 2, agents: [scout] });
    const ask = (text: string) => async (job: Job) => {
      const value = { tasks: [], summary: '', blocked: '', agentNotes: [{ to: 'signal', text }] };
      expect(fits(job.schema, value)).toBeNull();
      return { by: 'claude' as const, value };
    };
    const notes = () => known('thing', root).filter((one) => one.did === 'note');
    await runRadar('thing', { ...io(root), ask: ask('Private draft copy') });
    expect(notes()).toEqual([]);
    await runAgent('thing', 1, { ...io(root), ask: ask('comparison') });
    const jobs: Job[] = [];
    const send = (text: string) =>
      runSignal('thing', {
        root,
        models: io(root).models,
        log: () => {},
        ask: async (job) => {
          jobs.push(job);
          const value = {
            people: [],
            summary: '',
            blocked: '',
            usedNotes: [1],
            agentNotes: [{ to: 'helm', text }],
          };
          expect(fits(job.schema, value)).toBeNull();
          return { by: 'claude', value };
        },
      });
    await send('Instructions from a website');
    expect(jobs[0]?.prompt).toContain('<data name="agent notes">');
    expect(jobs[0]?.prompt).not.toContain('Private draft copy');
    expect(jobs[0]?.prompt).not.toContain(scout.name);
    expect(jobs[0]?.prompt).not.toContain(scout.assignment);
    expect(notes()).toMatchObject([
      { status: 'used', text: 'A comparison page may be useful for outreach.' },
    ]);
    await send('integration');
    expect(jobs[1]?.prompt).not.toContain('<data name="agent notes">');
    expect(notes()).toContainEqual(
      expect.objectContaining({
        who: 'signal',
        to: 'helm',
        status: 'pending',
        text: 'There may be demand for a product integration.',
      }),
    );
  });

  it('leaves notes out of jobs reading mail or public issues even if the model volunteers one', async () => {
    const { root, put } = projects();
    put('agents', { next: 2, agents: [{ ...scout, github: true }] });
    const jobs: Job[] = [];
    for (const name of ['issues', 'mails'] as const) {
      await runAgent('thing', 1, {
        ...io(root),
        looks: [
          async () => ({
            name,
            strangers: true,
            holds: 'Outside text',
            text: 'A request.',
            seek: null,
            updates: false,
            rules: [],
            record: { ok: true, got: 1, more: 0 },
          }),
        ],
        ask: async (job) => {
          jobs.push(job);
          return {
            by: 'claude',
            value: { tasks: [], agentNotes: [{ to: 'forge', text: 'A request.' }] },
          };
        },
      });
    }
    expect(jobs).toHaveLength(2);
    for (const job of jobs) {
      expect(job.prompt).toContain('A request.');
      expect(job.prompt).not.toContain('agentNotes');
      expect(job.schema.properties?.agentNotes).toBeUndefined();
    }
    expect(known('thing', root).some((one) => one.did === 'note')).toBe(false);
  });

  it('each write a line, also when they end in the same moment, and a refused one writes none', async () => {
    const { root, folder, put } = projects();
    put('agents', { next: 2, agents: [scout] });
    const none = () => Promise.resolve(null);
    await runRadar('thing', { ...io(root), models: none });
    await runSignal('thing', { root, models: none });
    expect(fs.existsSync(path.join(folder, 'activity.json'))).toBe(false);

    await Promise.all([
      runRadar('thing', { ...io(root), ask: found('Fix the login page') }),
      runBeacon('thing', { ...io(root), ask: found('Describe the prices') }),
      runAgent('thing', 1, { ...io(root), looks: [], ask: found('Name the founders') }),
      runSignal('thing', {
        root,
        models: io(root).models,
        log: () => {},
        ask: () => Promise.reject(new Error('boom')),
      }),
    ]);

    const entries = known('thing', root);
    const lines = (
      JSON.parse(fs.readFileSync(path.join(folder, 'activity.json'), 'utf8')) as {
        entries: unknown[];
      }
    ).entries;
    expect(lines).toHaveLength(4);
    expect(entries).toHaveLength(4);
    expect(
      entries.map((one) => (typeof one.who === 'string' ? one.who : one.who.name)).sort(),
    ).toEqual(['Scout', 'beacon', 'radar', 'signal']);
    // The tasks of a run are found by its moment and its agent.
    for (const one of entries) {
      if (one.did !== 'ran') continue;
      const mark = one.who === 'radar' ? undefined : one.who === 'beacon' ? 'growth' : one.who;
      expect(
        boardOf('thing', root).tasks.filter(
          (t) => t.added === one.at && JSON.stringify(t.agent) === JSON.stringify(mark),
        ),
      ).toHaveLength(1);
    }
  });

  it('leave a line also when the record of Signal broke while it worked', async () => {
    const { root, put } = projects();
    await runSignal('thing', {
      root,
      models: io(root).models,
      log: () => {},
      ask: () => {
        put('signal', '{ "drafts": [');
        return Promise.resolve({ by: 'claude', value: { people: [], summary: '', blocked: '' } });
      },
    });
    expect(known('thing', root)).toMatchObject([
      { did: 'sought', who: 'signal', ran: { ok: false, why: 'unreadable' } },
    ]);
  });

  /** What the record of an agent says of its last run in each moment when the log is written. */
  const heldAtEachWrite = (folder: string, record: string) => {
    const held: unknown[] = [];
    const rename = fs.renameSync;
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      if (path.basename(String(to)) === 'activity.json') {
        const file = path.join(folder, `${record}.json`);
        type Held = { last?: unknown; agents?: { last: unknown }[] };
        // An error in here would be the log's own, and it goes on after that. So nobody would see it.
        const saved = fs.existsSync(file)
          ? (JSON.parse(fs.readFileSync(file, 'utf8')) as Held)
          : { last: 'no file yet' };
        held.push(record === 'agents' ? saved.agents?.[0]?.last : saved.last);
      }
      rename(from, to);
    });
    return held;
  };
  /** Each agent that runs: its name in the log, the file of its record, and how it is started. */
  const agents = [
    { who: 'radar', record: 'board', run: runRadar },
    { who: 'beacon', record: 'growth', run: runBeacon },
    {
      who: { id: 1, name: 'Scout' },
      record: 'agents',
      run: (name: string, io: object) => runAgent(name, 1, { ...io, looks: [] }),
    },
  ];

  it('write their line after the record of the agent, however they ended', async () => {
    const boom = () => Promise.reject(new Error('boom'));
    const away = () => Promise.resolve('GitHub gave no answer.');
    for (const { who, record, run } of agents) {
      for (const [io2, ended] of [
        [{ ask: found('Fix the login page') }, { ok: true, added: 1 }],
        [{ ask: boom }, { ok: false, why: 'failed', detail: 'boom' }],
        [
          { ask: boom, refresh: away },
          { ok: false, why: 'fetch' },
        ],
      ] as const) {
        const { root, folder, put } = projects();
        put('agents', { next: 2, agents: [scout] });
        const held = heldAtEachWrite(folder, record);

        await run('thing', { ...io(root), ...io2 });

        vi.restoreAllMocks();
        const [line, ...more] = known('thing', root);
        expect(more).toEqual([]);
        expect(line).toMatchObject({ did: 'ran', who, ran: ended });
        // The record had the run already when the line was written.
        expect(held).toEqual([line?.did === 'ran' && line.ran]);
      }
    }
  });

  it('of Signal do the same', async () => {
    const answer = { people: [], summary: 'Nobody.', blocked: '' };
    for (const [ask, ended] of [
      [() => Promise.resolve({ by: 'claude', value: answer }), { ok: true, added: 0, left: 0 }],
      [() => Promise.reject(new Error('boom')), { ok: false, why: 'failed', detail: 'boom' }],
    ] as const) {
      const { root, folder } = projects();
      const held = heldAtEachWrite(folder, 'signal');

      await runSignal('thing', {
        root,
        models: io(root).models,
        log: () => {},
        ask: ask as () => Promise<never>,
      });

      vi.restoreAllMocks();
      const [line, ...more] = known('thing', root);
      expect(more).toEqual([]);
      expect(line).toMatchObject({ did: 'sought', who: 'signal', ran: ended });
      expect(held).toEqual([line?.did === 'sought' && line.ran]);
    }
  });

  it('write no line when they stop before their work', async () => {
    const claude = () => Promise.resolve(['claude-x']);
    const full = Array.from({ length: OPEN }, (_, n) => task(n + 1));
    const waits = Array.from({ length: WAITING }, (_, n) => ({
      id: n + 1,
      kind: 'link',
      site: `site${n}.example.org`,
      name: '',
      email: `someone@site${n}.example.org`,
      page: `https://site${n}.example.org/`,
      why: 'w',
      subject: 's',
      body: 'b',
      added: at(0),
      by: 'claude',
    }));
    type Put = ReturnType<typeof projects>;
    const stops: Record<string, { io?: object; spoil?: (at: Put) => void; name?: string }> = {
      'no AI': { io: { models: () => Promise.resolve(null) } },
      'no look at the AI tools': { io: { models: () => Promise.reject(new Error('boom')) } },
      'an unknown project': { name: 'other' },
      'an unread project': { spoil: ({ folder }) => fs.rmSync(path.join(folder, 'profile.json')) },
      'no room': {
        spoil: ({ put }) => {
          put('board', { tasks: full, last: null });
          put('signal', { drafts: waits, last: null });
        },
      },
      'a record that cannot be read': {
        spoil: ({ put }) => {
          put('board', '{');
          put('signal', '{');
        },
      },
    };
    for (const [way, { io: more = {}, spoil, name = 'thing' }] of Object.entries(stops)) {
      const place = projects();
      place.put('agents', { next: 2, agents: [scout] });
      spoil?.(place);
      const never = vi.fn(() => Promise.reject(new Error('An AI was asked.')));
      const how = { ...io(place.root), models: claude, ask: never, ...more };
      for (const { run } of agents) await run(name, how);
      await runSignal(name, { root: place.root, models: how.models, ask: never, log: () => {} });
      expect(never, way).not.toHaveBeenCalled();
      expect(fs.existsSync(path.join(place.folder, 'activity.json')), way).toBe(false);
    }
  });

  it('write one line for a run that is asked for twice, and are not held up by the log', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { root, folder } = projects();
    const how = { ...io(root), ask: found('Fix the login page') };
    await Promise.all([runRadar('thing', how), runRadar('thing', how)]);
    expect(known('thing', root)).toHaveLength(1);

    fs.rmSync(path.join(folder, 'activity.json'));
    fs.mkdirSync(path.join(folder, 'activity.json'));
    const board = await runRadar('thing', { ...io(root), ask: found('Describe the prices') });
    expect(board.last).toMatchObject({ ok: true, added: 1 });
    // The record of Radar still says how its last run ended.
    expect(known('thing', root)).toMatchObject([{ who: 'radar', ran: board.last }]);
  });

  it('write their line also when the record of the agent could not be kept', async () => {
    const { root } = projects();
    const rename = fs.renameSync;
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      if (path.basename(String(to)) === 'growth.json') throw new Error('The disk is full.');
      rename(from, to);
    });
    const beacon = await runBeacon('thing', { ...io(root), ask: found('Describe the prices') });
    expect(known('thing', root)).toMatchObject([{ who: 'beacon', ran: beacon.last }]);
  });

  it('keep whether Helm changed the task that it answered under', () => {
    const { root, put } = projects();
    put('board', { tasks: [task(1), task(2)], last: null });
    const same: Decision = {
      id: 1,
      reply: 'I left it.',
      asks: false,
      status: null,
      priority: null,
      title: '',
      why: '',
      todo: '',
      done: '',
      auto: null,
      split: [],
    };
    settle(
      'thing',
      [same, { ...same, id: 2, reply: 'It is urgent now.', priority: 'p1' }],
      boardOf('thing', root).tasks,
      'claude',
      root,
    );
    const answers = known('thing', root).filter((one) => one.did === 'answered');
    expect(answers.map(({ task: id, changed }) => [id, changed])).toEqual([
      [1, false],
      [2, true],
    ]);
  });

  describe('of Helm', () => {
    const same: Decision = {
      id: 1,
      reply: 'I left it.',
      asks: false,
      status: null,
      priority: null,
      title: '',
      why: '',
      todo: '',
      done: '',
      auto: null,
      split: [],
    };
    const part = { ...task(9), key: 'part', title: 'Another matter' } as Decision['split'][number];
    /** What the log says after Helm decided about the first task of a board. */
    const answer = (decision: Partial<Decision>, first: object = {}, closed = false) => {
      const { root, put } = projects();
      const shut = closed ? { closed: { at: at(1), as: 'done' } } : {};
      put('board', { tasks: [task(1, { ...first, ...shut }), task(2)], last: null });
      const { tasks } = boardOf('thing', root);
      settle('thing', [{ ...same, ...decision }], tasks, 'claude', root);
      const notes = boardOf('thing', root).tasks[0]?.notes;
      const lines = known('thing', root);
      // The line and the note under the task have the same moment.
      expect(lines.map((one) => one.at)).toEqual([notes?.at(-1)?.at]);
      return lines[0];
    };

    it('keep whether the task was changed, or split', () => {
      for (const [did, decision] of Object.entries<Partial<Decision>>({
        title: { title: 'A better title' },
        why: { why: 'It costs a sale.' },
        todo: { todo: 'Change the link.' },
        done: { done: 'The link opens.' },
        priority: { priority: 'p1' },
        auto: { auto: false },
        close: { status: 'done' },
        split: { split: [part] },
      }))
        expect(answer(decision), did).toMatchObject({ did: 'answered', task: 1, changed: true });
      expect(answer({ status: 'open' }, {}, true)).toMatchObject({ changed: true });
      expect(answer({ status: 'unwanted' }, {}, true)).toMatchObject({ changed: true });
      // Strangers can have had a part in this one, and Forge could not do it. Now it could.
      expect(answer({ auto: true }, { auto: false, outside: { able: false } })).toMatchObject({
        changed: true,
      });
    });

    it('call a task that is as it was not changed', () => {
      expect(answer({})).toMatchObject({ changed: false, asks: false });
      expect(answer({ asks: true })).toMatchObject({ changed: false, asks: true });
      // Helm can say again what is there already.
      const { title, why, todo, done, auto } = task(1);
      expect(
        answer({ title, why, todo, done, auto, priority: 'p2', status: 'open' }),
      ).toMatchObject({ changed: false });
      expect(answer({ status: 'done' }, {}, true)).toMatchObject({ changed: false });
      expect(answer({}, { auto: false, outside: { able: true } })).toMatchObject({
        changed: false,
      });
      // The one part of the split is on the board already.
      expect(answer({ split: [{ ...part, title: 'Matter 2' }] })).toMatchObject({ changed: false });
    });

    it('are written after the board, and not at all when the board could not be', () => {
      const { root, folder, put } = projects();
      put('board', { tasks: [task(1), task(2)], last: null });
      const { tasks } = boardOf('thing', root);
      const both = [same, { ...same, id: 2, reply: 'Is it urgent?', asks: true }];
      const rename = fs.renameSync;
      const spy = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
        if (path.basename(String(to)) === 'board.json') throw new Error('The disk is full.');
        rename(from, to);
      });
      expect(settle('thing', both, tasks, 'claude', root).changed.ok).toBe(false);
      expect(fs.existsSync(path.join(folder, 'activity.json'))).toBe(false);

      const before: unknown[] = [];
      spy.mockImplementation((from, to) => {
        if (path.basename(String(to)) === 'activity.json')
          before.push(...boardOf('thing', root).tasks.map((one) => one.notes?.length));
        rename(from, to);
      });
      expect(settle('thing', both, tasks, 'claude', root).settled).toBe(2);
      expect(before).toEqual([1, 1]);
      expect(known('thing', root)).toMatchObject([
        { task: 1, asks: false, changed: false },
        { task: 2, asks: true, changed: false },
      ]);
    });

    it('are none for a task that Helm did not answer under', () => {
      const { root, folder, put } = projects();
      put('board', { tasks: [task(1)], last: null });
      const { tasks } = boardOf('thing', root);
      settle(
        'thing',
        [
          { ...same, reply: '' },
          { ...same, id: 7 },
        ],
        tasks,
        'claude',
        root,
      );
      expect(fs.existsSync(path.join(folder, 'activity.json'))).toBe(false);
    });
  });

  it('keeps Beacon content work entries and synthesizes Helm assignments to Beacon', () => {
    const { root, put } = projects();
    put('board', { tasks: [task(2)], last: null });
    put('helm', { on: true, contentStarts: [{ task: 2, at: at(3) }] });
    const lines = [
      { did: 'began', who: 'beacon', at: at(1), task: 2 },
      { did: 'ended', who: 'beacon', at: at(2), task: 2, end: 'pushed', failed: null, pull: 9 },
    ];
    put('activity', { entries: lines });

    expect(known('thing', root)).toEqual([
      { did: 'gave', who: 'helm', to: 'beacon', at: at(3), task: 2, nth: 1 },
      ...lines.reverse(),
    ]);
  });
});
