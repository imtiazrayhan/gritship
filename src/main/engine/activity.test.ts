import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Entry, Logged } from '../../shared/activity';
import type { Ran } from '../../shared/board';
import type { Sought } from '../../shared/signal';
import { known } from './activity';
import { run as runAgent } from './agents';
import { run as runBeacon } from './beacon';
import { run as runRadar, settle, type Decision, known as boardOf } from './board';
import { ALL, EACH, note } from './log';
import { run as runSignal } from './signal';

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
    put('agents', {
      next: 2,
      agents: [
        {
          id: 1,
          name: 'Scout',
          assignment: 'Look at every page of the product.',
          added: at(0),
          often: 'never',
          reads: [],
          last: ran(5),
        },
      ],
    });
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

  it('reads a file that was changed by hand like the answer of a model', () => {
    const { root, put } = projects();
    put('activity', {
      entries: [
        { did: 'began', who: 'forge', at: at(5), task: 3 },
        { did: 'ran', who: 'radar', at: 'yesterday', ran: ran(4) },
        { did: 'ran', who: 'nobody', at: at(4), ran: ran(4) },
        { did: 'ran', who: { id: 0, name: 'X' }, at: at(4), ran: ran(4) },
        { did: 'ended', who: 'forge', at: at(4), task: 3, end: 'unheard' },
        { did: 'began', who: 'forge', at: at(4), task: '3' },
        'a line',
        null,
        { did: 'ran', who: 'beacon', at: at(1), ran: ran(2) },
      ],
    });
    expect(said(known('thing', root))).toEqual(['forge began 05', 'beacon ran 02']);
    for (const text of ['not json', '[]', '{"entries":7}']) {
      put('activity', text);
      expect(known('thing', root)).toEqual([]);
    }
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

  it('keeps a number of lines of each agent, so that a busy one pushes out no other', () => {
    const { root, folder, put } = projects();
    const lines: Logged[] = [{ did: 'ran', who: 'beacon', at: at(0), ran: ran(0) }];
    for (let n = 1; n <= EACH + 20; n++)
      lines.push({ did: 'began', who: 'forge', at: at(n), task: n });
    note(folder, ...lines);
    const entries = known('thing', root);
    expect(entries).toHaveLength(EACH + 1);
    expect(entries.at(-1)).toMatchObject({ who: 'beacon' });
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

  it('is for the eyes of the user alone, leaves no draft, and never throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { folder } = projects();
    note(folder, { did: 'began', who: 'forge', at: at(1), task: 1 });
    expect(fs.statSync(path.join(folder, 'activity.json')).mode & 0o777).toBe(0o600);
    expect(() =>
      note(path.join(folder, 'gone'), { did: 'began', who: 'forge', at: at(1), task: 1 }),
    ).not.toThrow();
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

  it('each write a line, also when they end in the same moment, and a refused one writes none', async () => {
    const { root, folder, put } = projects();
    put('agents', {
      next: 2,
      agents: [
        {
          id: 1,
          name: 'Scout',
          assignment: 'Look at every page of the product.',
          added: at(0),
          often: 'never',
          reads: [],
          last: null,
        },
      ],
    });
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
});
