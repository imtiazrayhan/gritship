// A new project starts by itself. The projects here are made with the real `add`, and git and
// GitHub are a folder on this disk. No AI is asked: a stand-in does each job, writes down what it
// was and counts how many go on at once.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Forged, Ran, Task } from '../../shared/board';
import type { First } from '../../shared/helm';
import type { Sought } from '../../shared/signal';
import { Later, type Job } from './ask';
import { known as beaconOf } from './beacon';
import { forged, known as boardOf } from './board';
import { noteReady, noteWeek } from './connect';
import {
  agree,
  known as helmOf,
  PACE,
  tick,
  turn,
  turnBeacon,
  turnContent,
  turnForge,
  turnRadar,
} from './helm';
import { load as profileOf } from './profile';
import { add as addOnly, list } from './project';
import { known as releaseOf } from './release';
import { known as servicesOf } from './services';
import { known as signalOf } from './signal';
import { add, known, read, type Io } from './start';

const made: string[] = [];
const temp = (name: string) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  made.push(dir);
  return dir;
};

/** What a reading answers. */
const answer = {
  about: 'A tool that counts the visits to a website.',
  audience: 'People who run a small website.',
  stack: ['TypeScript'],
  agents: {
    board: { fits: true, why: 'The repo is still worked on.' },
    coder: { fits: true, why: 'It has tests.' },
    growth: { fits: true, why: 'It has public pages.' },
    outreach: { fits: true, why: 'It is public.' },
  },
};

/** Each world whose jobs a test left going. Its jobs end with the test, so that none holds up the next one. */
const worlds: { free: () => void }[] = [];

/**
 * A folder for projects on this Mac, and a stand-in for the AI plan of the owner. Every job of
 * every agent goes through `job`, so `most` is how many of them ever went on at once.
 */
function world() {
  const root = path.join(temp('gritship-start-'), 'projects');
  const order: string[] = [];
  /** The jobs that wait until the test lets them end, by their names. */
  const held = new Map<string, () => void>();
  const hold = new Set<string>();
  /** What a job throws, by its name. */
  const bad = new Map<string, Error>();
  const count = { now: 0, most: 0 };
  /** What the next reading says of each agent. A test changes it. */
  const verdicts = structuredClone(answer.agents);
  const job = async <T>(what: string, does: () => T | Promise<T>): Promise<T> => {
    order.push(what);
    count.most = Math.max(count.most, ++count.now);
    try {
      if (hold.has(what)) await new Promise<void>((done) => held.set(what, done));
      else await new Promise((done) => setTimeout(done, 1));
      const fault = bad.get(what);
      if (fault) throw fault;
      return await does();
    } finally {
      count.now--;
    }
  };
  const put = (name: string, file: string, value: unknown) =>
    fs.writeFileSync(path.join(root, name, file), JSON.stringify(value));
  const at = () => new Date().toISOString();
  /** The tasks that a run of Radar files. Forge could do the first one alone. */
  const filed = (): Task[] =>
    [true, false].map((auto, n) => ({
      ...{ id: n + 1, key: `t-${n}`, title: `Matter number ${n}`, priority: 'p2', auto },
      ...{ why: 'It matters.', evidence: 'Seen.', todo: 'Do it.', done: 'Done.' },
      ...{ added: at(), by: 'claude' },
    }));
  const good = (added: number): Ran => ({
    ...{ ok: true, at: at(), by: 'claude', added, summary: 'Seen.' },
  });

  const io: Partial<Io> = {
    root,
    add: { reach: () => Promise.resolve(true), remotes: () => [origin()] },
    read: {
      models: () => Promise.resolve(['claude-sonnet-5-6']),
      refresh: () => Promise.resolve(null),
      // The job names the project by its folder, or by the pages that it can fetch.
      ask: (one: Job) =>
        job(`read ${one.cwd ? path.basename(path.dirname(one.cwd)) : one.sites?.[0]}`, () => ({
          value: { ...answer, agents: verdicts },
          by: 'claude' as const,
        })),
    },
    helm: {
      models: () => Promise.resolve(['claude-sonnet-5-6']),
      ask: () => job('helm', () => Promise.reject(new Later('No model did the job.'))),
      radar: (name) =>
        job(`radar ${name}`, () => {
          put(name, 'board.json', { tasks: filed(), last: good(2) });
          return boardOf(name, root);
        }),
      beacon: (name) =>
        job(`beacon ${name}`, () => {
          put(name, 'growth.json', { last: good(0) });
          return beaconOf(name, root);
        }),
      signal: (name) =>
        job(`signal ${name}`, () => {
          const last: Sought = { ...good(0), left: 0 } as Sought;
          put(name, 'signal.json', { drafts: [], last });
          return signalOf(name, root);
        }),
      agent: () => job('own', () => Promise.reject(new Error('There is none.'))),
      forge: (name, id) =>
        job(`forge ${name}`, () => {
          const files = [{ path: 'a.ts', added: 1, removed: 0 }];
          const did: Forged = {
            ...({ ok: true, at: at(), by: 'claude', branch: `gritship/task-${id}` } as const),
            ...{ folder: '~/x', files, more: 0 },
          };
          const noted = forged(name, id, did, '', root);
          if (!noted.ok) throw new Error(noted.why);
          return { ok: true, board: noted.board };
        }),
    },
  };
  const world = {
    ...{ root, order, io, count, bad, hold, put, verdicts },
    /** Lets a job end that `hold` names, once it began. */
    end: async (what: string) => {
      await vi.waitFor(() => expect(held.has(what)).toBe(true));
      hold.delete(what);
      held.get(what)?.();
      held.delete(what);
    },
    free: () => {
      hold.clear();
      for (const done of held.values()) done();
    },
    file: (name: string, file: string) =>
      JSON.parse(fs.readFileSync(path.join(root, name, file), 'utf8')) as Record<string, unknown>,
    has: (name: string, file: string) => fs.existsSync(path.join(root, name, file)),
    first: (name: string) => helmOf(name, root).first,
    /** Waits until the first round of a project is over. What it came to can stay for the question. */
    over: (name: string) =>
      vi.waitFor(() => {
        expect(known(name, root).reading).toBe(false);
        const { first } = helmOf(name, root);
        expect(!first || first.over).toBe(true);
      }),
  };
  worlds.push(world);
  return world;
}

/** The repo that stands in for every one on GitHub here. Made once: git takes its time. */
let source = '';
function origin(): string {
  if (source && fs.existsSync(source)) return source;
  source = temp('gritship-origin-');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: source, stdio: 'pipe' });
  git('init', '--quiet');
  fs.writeFileSync(path.join(source, 'README.md'), '# A product\n');
  git('add', '-A');
  git(
    ...['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false'],
    ...['commit', '--quiet', '-m', 'first'],
  );
  return source;
}

/** A run of Radar that ends now. */
const ranNow = (): Ran => ({
  ...{ ok: true, at: new Date().toISOString(), by: 'claude', added: 2, summary: 'Seen.' },
});

const REPO = 'github.com/owner/thing';
const SITE = 'example.com';
/** The switches after the start: each agent that finds work, and not the one that does it. */
const all = {
  ...{ on: true, forge: { on: false }, radar: { on: true } },
  ...{ beacon: { on: true }, signal: { on: true } },
};
const none = { on: false, forge: { on: false }, beacon: { on: false }, signal: { on: false } };

afterEach(async () => {
  for (const { free } of worlds.splice(0)) free();
  // What a test left at work ends before its folder goes.
  await new Promise((done) => setTimeout(done, 20));
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('a project that is added', () => {
  it('is read, has Helm and its switches turned on, and has its first round, with no press', async () => {
    const { root, io, order, first, over, hold, end } = world();
    hold.add('read thing');

    const added = await add(REPO, io);

    // The answer comes at once, while the reading goes on.
    expect(added).toMatchObject({ ok: true, project: { name: 'thing' } });
    expect(known('thing', root)).toMatchObject({ profile: null, reading: true });
    expect(helmOf('thing', root)).toMatchObject(none);
    await end('read thing');
    await over('thing');

    expect(order).toEqual(['read thing', 'radar thing', 'beacon thing', 'signal thing']);
    const helm = helmOf('thing', root);
    expect(helm).toMatchObject(all);
    expect(helm.rounds).toHaveLength(1);
    expect(helm.rounds[0]).toMatchObject({
      radar: { ok: true, added: 2 },
      beacon: { ok: true },
      signal: { ok: true },
      forge: null,
    });
    expect(first('thing')).toMatchObject({ now: null, over: true });
  });

  it('is told apart at each step: what goes on, and how each agent before it ended', async () => {
    const { io, first, over, hold, end } = world();
    const steps = ['radar', 'beacon', 'signal'] as const;
    for (const step of ['read', ...steps]) hold.add(`${step} thing`);
    const at = (now: First['now']) =>
      vi.waitFor(() => {
        const there = first('thing');
        expect(there?.now).toBe(now);
        return there;
      });

    await add(REPO, io);
    expect(await at('reading')).toEqual({ now: 'reading', read: false });
    await end('read thing');
    expect(await at('radar')).toEqual({ now: 'radar', read: true });
    await end('radar thing');
    const third = await at('beacon');
    expect(third).toEqual({
      now: 'beacon',
      read: true,
      radar: expect.objectContaining({ ok: true, added: 2 }) as unknown,
    });
    await end('beacon thing');
    expect(Object.keys((await at('signal')) ?? {})).toEqual(['now', 'read', 'radar', 'beacon']);
    await end('signal thing');
    await over('thing');
    // What each came to stays there until the owner said whether Forge starts.
    expect(await at(null)).toEqual({
      ...{ ...third, now: null, over: true },
      beacon: expect.objectContaining({ ok: true }) as unknown,
      signal: expect.objectContaining({ ok: true }) as unknown,
    });
  });

  it('says of an agent that could not begin why, though no record keeps it', async () => {
    const { root, io, first, over } = world();
    const no: Sought = { ok: false, at: new Date().toISOString(), why: 'web', detail: null };

    await add(REPO, {
      ...io,
      helm: { ...io.helm, signal: () => Promise.resolve({ ...signalOf('thing', root), last: no }) },
    });

    await over('thing');
    expect(first('thing')?.signal).toEqual(no);
    expect(helmOf('thing', root).rounds[0]?.signal).toBeNull();
  });

  it('is read, and has its first runs once a weekly limit that is left to the owner started again', async () => {
    const { root, io, order, first, over } = world();
    const resets = Date.now() + 86_400_000;
    noteWeek({ used: 90, resets: new Date(resets).toISOString() });
    noteReady(true, false);
    try {
      await add(REPO, io);
      await over('thing');

      // The owner asked for the reading by adding the project.
      expect(order).toEqual(['read thing']);
      expect(helmOf('thing', root)).toMatchObject({ ...all, rounds: [], saves: {} });
      // No step was there to tell of.
      expect(first('thing')).toBeUndefined();

      await tick({ ...io.helm, root, now: () => new Date(resets) });
      expect(order.slice(1)).toEqual(['radar thing', 'beacon thing', 'signal thing']);
    } finally {
      noteWeek({ used: 0, resets: null });
      noteReady(false, false, 0);
    }
  });

  it('goes on to the next agent when the run of one failed', async () => {
    const { root, io, first, over } = world();
    const no: Ran = { ok: false, at: new Date().toISOString(), why: 'later', detail: 'quota' };

    await add(REPO, {
      ...io,
      helm: {
        ...io.helm,
        beacon: () =>
          Promise.resolve({
            last: no,
            topics: null,
            running: false,
            limits: { run: 3, waiting: 3 },
          }),
      },
    });

    await over('thing');
    expect(first('thing')).toMatchObject({ beacon: no, signal: { ok: true } });
    expect(helmOf('thing', root)).toMatchObject(all);
  });
});

describe('the start that is owed', () => {
  it('switches nothing on when the reading failed, says why, and waits for a press', async () => {
    const { root, io, order, over, bad } = world();
    bad.set('read thing', new Later('No model did the job. claude: out of quota'));

    await add(REPO, io);
    await over('thing');

    expect(helmOf('thing', root)).toMatchObject(none);
    // The page asks a moment too late, and again after the window was closed.
    for (let asked = 0; asked < 2; asked++) {
      expect(known('thing', root)).toEqual({
        profile: null,
        reading: false,
        starts: true,
        failed: { why: 'later', detail: 'claude: out of quota' },
      });
    }
    await tick({ ...io.helm, root });
    expect(order).toEqual(['read thing']);

    bad.clear();
    expect(await read('thing', io)).toMatchObject({ ok: true });
    expect(helmOf('thing', root)).toMatchObject(all);
    await over('thing');
    expect(order.slice(1)).toEqual(['read thing', 'radar thing', 'beacon thing', 'signal thing']);
    expect(known('thing', root)).toEqual({
      profile: profileOf(path.join(root, 'thing')),
      reading: false,
    });
  });

  // The app keeps in its memory what goes on. All that a new start of it has is the folder.
  it('is still owed after the app quit while it read the project, and nothing reads by itself then', async () => {
    const { root, io, order, hold } = world();
    // The first app is gone before this job ends.
    hold.add('read thing');
    await add(REPO, io);
    await vi.waitFor(() => expect(order).toEqual(['read thing']));
    hold.clear();
    vi.resetModules();
    const [again, helm] = await Promise.all([import('./start'), import('./helm')]);

    expect(helm.known('thing', root)).toMatchObject(none);
    expect(again.known('thing', root)).toEqual({ profile: null, reading: false, starts: true });
    await helm.tick({ ...io.helm, root });
    expect(order).toEqual(['read thing']);

    await again.read('thing', io);
    expect(helm.known('thing', root)).toMatchObject(all);
    await vi.waitFor(() => expect(helm.known('thing', root).first?.over).toBe(true));
    expect(order).toHaveLength(5);
  });

  it('happens once: a later reading switches on nothing that the owner switched off', async () => {
    const { root, io, order, over } = world();
    await add(REPO, io);
    await over('thing');
    turn('thing', false, root);
    turnForge('thing', false, root);
    turnBeacon('thing', false, root);
    const done = order.length;

    expect(await read('thing', io)).toMatchObject({ ok: true });
    await over('thing');

    expect(helmOf('thing', root)).toMatchObject({ ...none, signal: { on: true } });
    expect(order.slice(done)).toEqual(['read thing']);
  });

  it('is settled by an owner who turns a switch first', async () => {
    const { root, io, over, bad, order } = world();
    bad.set('read thing', new Error('boom'));
    await add(REPO, io);
    await over('thing');
    turnBeacon('thing', false, root);
    bad.clear();

    await read('thing', io);
    await over('thing');

    expect(helmOf('thing', root)).toMatchObject(none);
    expect(order).toEqual(['read thing', 'read thing']);
  });

  it('starts one reading and one round, however many ask', async () => {
    const { io, order, over, hold, end } = world();
    hold.add('read thing');
    await add(REPO, io);

    // The page joins, twice, and the owner presses the button.
    const asked = [read('thing', io, true), read('thing', io, true), read('thing', io)];
    await end('read thing');

    for (const did of await Promise.all(asked)) expect(did).toMatchObject({ ok: true });
    await over('thing');
    expect(order.filter((what) => what === 'read thing')).toHaveLength(1);
    expect(order.filter((what) => what === 'radar thing')).toHaveLength(1);
  });

  // Between the look of the page and its question the reading can end.
  it('starts no second reading for a page that only waits for the first one', async () => {
    const { root, io, order, over, bad } = world();
    bad.set('read thing', new Error('boom'));
    await add(REPO, io);
    await over('thing');

    expect(await read('thing', io, true)).toEqual({ ok: false, why: 'failed', detail: 'boom' });
    expect(order).toEqual(['read thing']);

    bad.clear();
    await read('thing', io);
    await over('thing');
    const done = order.length;
    expect(await read('thing', io, true)).toEqual({
      ok: true,
      profile: profileOf(path.join(root, 'thing')),
    });
    expect(order).toHaveLength(done);
    // Only a plain yes is one.
    expect(await read('nothing', io, true)).toMatchObject({ ok: false, why: 'unknown' });
  });
});

describe('an agent that the reading does not suggest', () => {
  /** The agents as the reading names them, as Helm does, and the job of each. */
  const four = [
    ['board', 'radar'],
    ['coder', 'forge'],
    ['growth', 'beacon'],
    ['outreach', 'signal'],
  ] as const;
  const on = (root: string) => {
    const helm = helmOf('thing', root);
    return four.map(([, who]) => who).filter((who) => helm[who].on);
  };
  const hours = (many: number) => () => new Date(Date.now() + many * 3_600_000);

  it.each(four)('does not start, and the others do: %s', async (id, who) => {
    const { root, io, order, over, verdicts } = world();
    verdicts[id].fits = false;

    await add(REPO, io);
    await over('thing');

    // Forge does not start by itself, whatever the reading says of it.
    const others = four.map(([, one]) => one).filter((one) => one !== who && one !== 'forge');
    expect(helmOf('thing', root).on).toBe(true);
    expect(on(root)).toEqual(others);
    expect(order).not.toContain(`${who} thing`);
    // Also not later, when a run of it would be due by the clock.
    await tick({ ...io.helm, root, now: hours(200) });
    expect(order).not.toContain(`${who} thing`);
    expect(order.filter((what) => what === 'beacon thing')).toHaveLength(who === 'beacon' ? 0 : 2);
  });

  it('leaves Helm on when it is each of the four, and then nothing works', async () => {
    const { root, io, order, over, verdicts } = world();
    for (const [id] of four) verdicts[id].fits = false;

    await add(REPO, io);
    await over('thing');
    await tick({ ...io.helm, root, now: hours(200) });

    expect(helmOf('thing', root)).toMatchObject({ on: true, rounds: [] });
    expect(on(root)).toEqual([]);
    expect(order).toEqual(['read thing']);
  });

  it('starts once the owner switches it on', async () => {
    const { root, io, order, over, verdicts } = world();
    verdicts.board.fits = false;
    await add(REPO, io);
    await over('thing');

    turnRadar('thing', true, root);
    await tick({ ...io.helm, root });

    expect(order.at(-1)).toBe('radar thing');
  });

  // The start settles once.
  it('is not switched on by a later reading that suggests it, nor another off that it does not', async () => {
    const { root, io, over, verdicts } = world();
    verdicts.board.fits = false;
    verdicts.outreach.fits = false;
    await add(REPO, io);
    await over('thing');
    expect(on(root)).toEqual(['beacon']);

    for (const [id] of four) verdicts[id].fits = !verdicts[id].fits;
    expect(await read('thing', io)).toMatchObject({ ok: true });
    await over('thing');

    expect(on(root)).toEqual(['beacon']);
  });

  it('is off before the start as the others are, also when the owner settles that by a switch', async () => {
    const { root, io, order, over, bad } = world();
    bad.set('read thing', new Error('boom'));
    await add(REPO, io);
    await over('thing');
    expect(helmOf('thing', root).radar.on).toBe(false);

    turn('thing', true, root);
    bad.clear();
    await read('thing', io);
    await tick({ ...io.helm, root });

    expect(on(root)).toEqual([]);
    expect(order).toEqual(['read thing', 'read thing']);
  });
});

// This is the one place where the owner agrees that code is changed and a pull request is opened.
describe('the question whether Forge starts the work', () => {
  const days = (many: number) => () => new Date(Date.now() + many * 24 * 3_600_000);
  /** What helm.json says of the question. */
  const owed = (place: ReturnType<typeof world>) => place.file('thing', 'helm.json')['asks'];
  /** A new project whose first round is over. */
  const found = async (link = REPO) => {
    const place = world();
    await add(link, place.io);
    await place.over(link === REPO ? 'thing' : SITE);
    const io = { ...place.io.helm, root: place.root };
    return {
      ...place,
      helm: io,
      /** How often Forge got a task. */
      worked: () => place.order.filter((what) => what.startsWith('forge')).length,
      say: (start: unknown) => agree('thing', start, io),
      now: () => helmOf('thing', place.root),
      /** Helm looks on each of the next days. */
      looks: async () => {
        for (let day = 0; day < 4; day++) await tick({ ...io, now: days(day) });
      },
    };
  };

  it('is asked when the agents that find work ended, and Forge does nothing before the answer', async () => {
    const { root, io, order, over, hold, end } = world();
    const asks = () => helmOf('thing', root).asks;
    hold.add('read thing').add('signal thing');
    await add(REPO, io);
    expect(asks()).toBeUndefined();
    await end('read thing');
    // Radar added tasks already, and Signal is still at work.
    await vi.waitFor(() => expect(order).toContain('signal thing'));
    expect(asks()).toBe(false);
    await end('signal thing');
    await over('thing');

    expect(asks()).toBe(true);
    for (let day = 0; day < 9; day++) await tick({ ...io.helm, root, now: days(day) });
    expect(order.filter((what) => what === 'signal thing').length).toBeGreaterThan(5);
    expect(order).not.toContain('forge thing');
    expect(helmOf('thing', root)).toMatchObject({ asks: true, forge: { on: false, today: 0 } });
  });

  it('has Forge start at once after a yes, with the most important task that it can do alone', async () => {
    const { say, now, worked, order } = await found();

    const helm = say(true);

    // The answer of the app does not wait for the work.
    expect(helm.forge.on).toBe(true);
    expect(helm).not.toHaveProperty('asks');
    expect(helm.first).toBeUndefined();
    await vi.waitFor(() => expect(now().rounds).toHaveLength(2));
    expect(order.at(-1)).toBe('forge thing');
    expect(worked()).toBe(1);
    expect(now().rounds[0]).toMatchObject({ radar: null, forge: { ok: true, task: 1 } });
  });

  it('leaves Forge off after a no, at every later look and after a later reading', async () => {
    const place = await found();
    const { say, now, worked, looks, io } = place;

    expect(say(false)).toMatchObject({ on: true, forge: { on: false } });
    expect(owed(place)).toBeUndefined();
    await looks();
    await read('thing', io);
    await looks();

    expect(now()).not.toHaveProperty('asks');
    expect(now().first).toBeUndefined();
    expect(now().forge.on).toBe(false);
    expect(worked()).toBe(0);
  });

  /** Beacon files one content task that it can do alone, and does it when it gets it. */
  const writer = async (link = REPO) => {
    const place = world();
    const { root, order } = place;
    const beacon = async (name: string) => {
      order.push(`beacon ${name}`);
      const { tasks, last } = boardOf(name, root);
      const page = { ...tasks[0]!, id: 9, key: 't-9', kind: 'content' as const, auto: true };
      place.put(name, 'board.json', { tasks: [...tasks, page], last });
      place.put(name, 'growth.json', { last: ranNow() });
      return Promise.resolve(beaconOf(name, root));
    };
    const beaconWork = (name: string, id: number) => {
      order.push(`content ${name}`);
      const did: Forged = {
        ...({ ok: true, at: new Date().toISOString(), by: 'claude', branch: 'b' } as const),
        ...{ folder: '~/x', files: [{ path: 'a.html', added: 1, removed: 0 }], more: 0 },
      };
      const noted = forged(name, id, did, '', root, 'beacon');
      if (!noted.ok) throw new Error(noted.why);
      return Promise.resolve({ ok: true as const, board: noted.board });
    };
    const io = { ...place.io.helm, root, beacon, beaconWork };
    await add(link, { ...place.io, helm: io });
    await place.over('thing');
    return {
      ...place,
      say: (start: boolean) => agree('thing', start, io),
      now: () => helmOf('thing', root),
      wrote: () => order.filter((what) => what === 'content thing').length,
      looks: async () => {
        for (let day = 0; day < 4; day++) await tick({ ...io, now: days(day) });
      },
    };
  };

  it('is for the content work of Beacon too, which gets no task before a yes or after a no', async () => {
    const { say, now, wrote, looks, order } = await writer();
    expect(order).toContain('beacon thing');
    await looks();
    expect(wrote()).toBe(0);
    expect(now()).toMatchObject({ asks: true, beacon: { on: true }, content: { on: false } });

    say(false);
    await looks();

    expect(wrote()).toBe(0);
    // Its look for work goes on.
    expect(now()).toMatchObject({ beacon: { on: true }, content: { on: false } });
  });

  it('has Beacon begin at once after a yes, beside Forge', async () => {
    const { say, now, wrote, order } = await writer();

    expect(say(true)).toMatchObject({ forge: { on: true }, content: { on: true } });

    await vi.waitFor(() => expect(now().rounds).toHaveLength(2));
    expect(order).toContain('forge thing');
    expect(wrote()).toBe(1);
    expect(now().rounds[0]).toMatchObject({ forge: { task: 1 }, content: { task: 9 } });
  });

  it('gives Beacon no task where the owner switched its runs off before the yes', async () => {
    const { say, now, wrote, looks, root } = await writer();
    turnBeacon('thing', false, root);

    say(true);
    await looks();

    expect(wrote()).toBe(0);
    // Turned on again, its runs are no yes to the work.
    turnBeacon('thing', true, root);
    expect(now()).toMatchObject({ beacon: { on: true }, content: { on: false } });
    expect(turnContent('thing', true, root).content?.on).toBe(true);
  });

  it.each([
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ])('takes the first answer alone when two come: %s, then %s', async (one, two) => {
    const { say, now, worked, looks, helm } = await found();

    say(one);
    say(two);
    await vi.waitFor(() => expect(worked()).toBe(one ? 1 : 0));
    say(two);

    expect(now().forge.on).toBe(one);
    expect(worked()).toBe(one ? 1 : 0);
    // The one other task on the board is none that Forge can do alone.
    if (one) for (let times = 0; times < 3; times++) await tick(helm);
    else await looks();
    expect(worked()).toBe(one ? 1 : 0);
  });

  it('takes a plain yes or no only, and stays open after anything else', async () => {
    const place = await found();
    const { say, now, worked, looks, root, helm } = place;
    const before = JSON.stringify(place.file('thing', 'helm.json'));

    for (const to of ['true', 'false', 1, 0, '', {}, [true], { start: true }, null, undefined]) {
      expect(say(to).asks, String(to)).toBe(true);
    }
    for (const name of ['../projects/thing', 'thing/', './thing', 'THING', 7, ['thing'], null]) {
      expect(agree(name, true, helm), String(name)).toMatchObject({ forge: { on: false } });
    }
    expect(JSON.stringify(place.file('thing', 'helm.json'))).toBe(before);
    await looks();
    expect(worked()).toBe(0);
    expect(fs.readdirSync(root)).toEqual(['thing']);
    expect(now().asks).toBe(true);
  });

  it('hears no answer before it was asked: while the project is read, and in the first round', async () => {
    const place = world();
    const { root, io, order, over, hold, end } = place;
    const say = (start: boolean) => agree('thing', start, { ...io.helm, root });
    for (const what of ['read thing', 'radar thing', 'signal thing']) hold.add(what);
    await add(REPO, io);

    for (const what of ['read thing', 'radar thing', 'signal thing']) {
      await vi.waitFor(() => expect(order.at(-1)).toBe(what));
      for (const start of [true, false]) expect(say(start).forge.on, what).toBe(false);
      await end(what);
    }
    await over('thing');

    expect(order).not.toContain('forge thing');
    expect(helmOf('thing', root)).toMatchObject({ asks: true, forge: { on: false } });
  });

  it('is never owed by a project from before this, by a website, or where the reading advises against Forge', async () => {
    const place = world();
    const { root, io, over, verdicts, has, file } = place;
    const helm = { ...io.helm, root };
    await addOnly('github.com/owner/older', { ...io.add, root });
    await read('older', io);
    await addOnly('github.com/owner/led', { ...io.add, root });
    await read('led', io);
    turn('led', true, root);
    await add(SITE, io);
    await over(SITE);
    verdicts.coder.fits = false;
    await add(REPO, io);
    await over('thing');
    await tick(helm);

    // Each of the last three has open tasks.
    for (const name of ['led', SITE, 'thing']) {
      expect(boardOf(name, root).tasks.length, name).toBeGreaterThan(0);
    }
    for (const name of ['older', 'led', SITE, 'thing']) {
      const before = has(name, 'helm.json') && file(name, 'helm.json');
      expect(helmOf(name, root), name).not.toHaveProperty('asks');
      for (const start of [true, false]) agree(name, start, helm);
      expect(has(name, 'helm.json') && file(name, 'helm.json'), name).toEqual(before);
    }
    await tick({ ...helm, now: days(2) });
    expect(place.order.some((what) => what.startsWith('forge'))).toBe(false);
  });

  // Helm looks again at its pace while nobody answers.
  it('has Forge start right after the job that goes on, when the yes comes during a later round', async () => {
    const { say, now, helm, hold, end, order, count } = await found();
    hold.add('beacon thing');
    const look = tick({ ...helm, now: days(8) });
    await vi.waitFor(() => expect(order.at(-1)).toBe('beacon thing'));
    const before = order.length;

    expect(say(true).forge.on).toBe(true);
    await new Promise((done) => setTimeout(done, 10));
    expect(order).toHaveLength(before);
    await end('beacon thing');
    await look;

    expect(order.slice(before)).toEqual(['forge thing', 'signal thing']);
    expect(count.most).toBe(1);
    await vi.waitFor(() => expect(now().rounds).toHaveLength(3));
  });

  it('has no Forge start when the no comes during a later round', async () => {
    const { say, now, worked, helm, hold, end, order } = await found();
    hold.add('beacon thing');
    const look = tick({ ...helm, now: days(8) });
    await vi.waitFor(() => expect(order.at(-1)).toBe('beacon thing'));

    say(false);
    await end('beacon thing');
    await look;

    expect(worked()).toBe(0);
    expect(now().forge.on).toBe(false);
  });

  it.each([true, false])(
    'is still asked after the app quit before the answer, and then takes it: %s',
    async (start) => {
      const place = await found();
      const { root, helm, worked } = place;
      vi.resetModules();
      const next = await import('./helm');

      expect(next.known('thing', root)).toMatchObject({ asks: true, forge: { on: false } });
      // The steps are not on the disk. The question is.
      expect(next.known('thing', root).first).toBeUndefined();
      await next.tick({ ...helm, now: days(1) });
      expect(worked()).toBe(0);

      expect(next.agree('thing', start, helm).forge.on).toBe(start);
      await vi.waitFor(() => expect(worked()).toBe(start ? 1 : 0));
      vi.resetModules();
      const last = await import('./helm');
      expect(last.known('thing', root)).not.toHaveProperty('asks');
      expect(last.known('thing', root).forge.on).toBe(start);
      expect(last.agree('thing', !start, helm).forge.on).toBe(start);
    },
  );

  it('is asked after the app quit in the first round, and a yes that no work followed is kept', async () => {
    const { root, io, order, hold } = world();
    // The first app is gone before Beacon ends.
    hold.add('beacon thing');
    await add(REPO, io);
    await vi.waitFor(() => expect(order.at(-1)).toBe('beacon thing'));
    hold.clear();
    vi.resetModules();
    const second = await import('./helm');
    expect(second.known('thing', root).asks).toBe(true);
    // This app quits too, in the moment after the answer.
    second.agree('thing', true, { root, forge: () => new Promise(() => {}) });
    vi.resetModules();
    const third = await import('./helm');

    expect(third.known('thing', root).forge.on).toBe(true);
    await third.tick({ ...io.helm, root });

    expect(order.filter((what) => what === 'forge thing')).toHaveLength(1);
  });

  it('waits until a task is open, and does not keep the first run on the screen for that', async () => {
    const place = world();
    const { root, io, put, over, first, order } = place;
    const radar = (name: string) => {
      put(name, 'board.json', { tasks: [], last: { ...ranNow(), added: 0 } });
      return Promise.resolve(boardOf(name, root));
    };
    const asks = () => helmOf('thing', root).asks;
    await add(REPO, { ...io, helm: { ...io.helm, radar } });
    await over('thing');

    expect(asks()).toBe(false);
    expect(owed(place)).toBe(true);
    expect(first('thing')).toBeUndefined();
    // Radar finds some on the next day.
    await tick({ ...io.helm, root, now: days(1) });
    expect(asks()).toBe(true);
    expect(first('thing')).toBeUndefined();
    // The owner closes them all, and opens one again.
    const { tasks, last } = boardOf('thing', root);
    const closed = { at: new Date().toISOString(), as: 'unwanted' } as const;
    put('thing', 'board.json', { tasks: tasks.map((one) => ({ ...one, closed })), last });
    expect(asks()).toBe(false);
    put('thing', 'board.json', { tasks, last });
    expect(asks()).toBe(true);
    expect(order).not.toContain('forge thing');
  });

  it('is settled by the owner who turns the switch of Forge, and by no other switch', async () => {
    for (const on of [true, false]) {
      const { now, root } = await found();
      turnBeacon('thing', false, root);
      expect(now().asks).toBe(true);
      // While Helm is off a yes would start nothing, so it is not asked then.
      turn('thing', false, root);
      expect(now()).toMatchObject({ asks: false });
      expect(now().first).toBeUndefined();
      turn('thing', true, root);
      expect(now().asks).toBe(true);

      turnForge('thing', on, root);
      expect(now()).not.toHaveProperty('asks');
      expect(now().first).toBeUndefined();
      expect(now().forge.on).toBe(on);
    }
  });

  it('is not asked while the newest reading does not suggest Forge', async () => {
    const { now, io, verdicts } = await found();
    verdicts.coder.fits = false;
    await read('thing', io);
    expect(now().asks).toBe(false);

    verdicts.coder.fits = true;
    await read('thing', io);
    expect(now().asks).toBe(true);
  });

  it('is read from a file that was changed by hand like the answer of a model', async () => {
    const { now, put, file, say } = await found();
    const saved = file('thing', 'helm.json');
    for (const asks of ['true', 1, {}, [true], null, false]) {
      put('thing', 'helm.json', { ...saved, asks });
      expect(say(true), JSON.stringify(asks)).toMatchObject({ forge: { on: false } });
      expect(now()).not.toHaveProperty('asks');
    }
    // Where Forge has tasks already there is nothing to ask.
    put('thing', 'helm.json', { ...saved, forge: true });
    expect(now()).not.toHaveProperty('asks');
    expect(say(false).forge.on).toBe(true);
  });
});

describe('a project from before this', () => {
  /** A project as an older version of the app left it. */
  const older = async (place: ReturnType<typeof world>, link = REPO) => {
    const added = await addOnly(link, { ...place.io.add, root: place.root });
    if (!added.ok) throw new Error(added.why);
    return added.project.name;
  };

  it.each([REPO, SITE])('stays as it is, however often it is read: %s', async (link) => {
    const place = world();
    const { root, io, order } = place;
    const name = await older(place, link);
    expect(place.has(name, 'helm.json')).toBe(false);

    for (let times = 0; times < 2; times++) {
      expect(await read(name, io)).toMatchObject({ ok: true });
      expect(known(name, root)).not.toHaveProperty('starts');
    }
    await tick({ ...io.helm, root });

    expect(place.has(name, 'helm.json')).toBe(false);
    expect(helmOf(name, root)).toMatchObject(none);
    expect(order).toHaveLength(2);
    expect(new Set(order).size).toBe(1);
  });

  it('keeps the switches and the rounds that it has', async () => {
    const place = world();
    const { root, io, put, file } = place;
    await older(place);
    const saved = { on: true, forge: false, beacon: true, signal: false, rounds: [], starts: [] };
    put('thing', 'helm.json', saved);

    await read('thing', io);

    expect(file('thing', 'helm.json')).toEqual(saved);
    expect(helmOf('thing', root)).toMatchObject({ on: true, forge: { on: false } });
    expect(helmOf('thing', root).first).toBeUndefined();
    expect(helmOf('thing', root)).not.toHaveProperty('asks');
  });

  it('never looks as if its start were owed, whatever its files hold', async () => {
    const place = world();
    const { root, io, put, order } = place;
    await older(place);
    for (const owed of ['true', 1, {}, [true], null]) {
      put('thing', 'helm.json', { on: false, owed });
      put('thing', 'project.json', { ...place.file('thing', 'project.json'), owed: true });
      await read('thing', io);
      expect(helmOf('thing', root), JSON.stringify(owed)).toMatchObject(none);
    }
    fs.writeFileSync(path.join(root, 'thing', 'helm.json'), 'not json');
    await read('thing', io);
    expect(helmOf('thing', root)).toMatchObject(none);
    expect(new Set(order)).toEqual(new Set(['read thing']));
  });
});

describe('what the start does not touch', () => {
  it('leaves the release and every service off', async () => {
    const { root, io, over, has } = world();
    await add(REPO, io);
    await over('thing');

    expect(releaseOf('thing', root)).toEqual({ on: false, url: null });
    expect(servicesOf('thing', root)).toEqual({ github: false, gmail: false, speed: false });
    expect(has('thing', 'release.json')).toBe(false);
    expect(has('thing', 'services.json')).toBe(false);
  });

  it('leaves Forge off for a website, which has no repo', async () => {
    const { root, io, order, over } = world();
    await add(SITE, io);
    await over(SITE);

    expect(helmOf(SITE, root)).toMatchObject({ ...all, forge: { on: false } });
    expect(order).toEqual([
      'read example.com',
      'radar example.com',
      'beacon example.com',
      'signal example.com',
    ]);
  });

  it('gives Forge no task in the first round, and after a yes never more than the 3 of a day', async () => {
    const { root, io, order, over, put } = world();
    await add(REPO, io);
    await over('thing');
    expect(order).not.toContain('forge thing');
    expect(helmOf('thing', root).forge.today).toBe(0);
    agree('thing', true, { ...io.helm, root });
    await vi.waitFor(() => expect(helmOf('thing', root).rounds).toHaveLength(2));
    expect(order.filter((what) => what === 'forge thing')).toHaveLength(1);
    expect(helmOf('thing', root).forge.today).toBe(1);

    const task = boardOf('thing', root).tasks[1];
    const more = Array.from({ length: 9 }, (_, n) => ({
      ...{ ...task, id: 10 + n, key: `more-${n}`, title: `Another matter ${n}`, auto: true },
    }));
    put('thing', 'board.json', { tasks: more, last: boardOf('thing', root).last });
    for (let looks = 0; looks < 6; looks++) await tick({ ...io.helm, root });

    expect(order.filter((what) => what === 'forge thing')).toHaveLength(PACE.day);
    // Nothing else ran again: each agent has its own pace.
    expect(order.filter((what) => !what.startsWith('forge'))).toHaveLength(4);
  });

  it('works for nobody any more once the owner switched Helm off meanwhile', async () => {
    const { root, io, order, over, hold, end } = world();
    hold.add('radar thing');
    await add(REPO, io);
    await vi.waitFor(() => expect(order).toContain('radar thing'));

    turn('thing', false, root);
    await end('radar thing');
    await over('thing');

    expect(order).toEqual(['read thing', 'radar thing']);
    expect(helmOf('thing', root)).toMatchObject({ on: false, forge: { on: false } });
  });
});

describe('one job at a time for a project, and two projects at most', () => {
  const FOURTH = 'github.com/owner/fourth';
  /** A project whose reading does not end, so that one of the two places is taken. */
  const busy = async ({ io, hold, order }: ReturnType<typeof world>) => {
    hold.add('read other');
    await add('github.com/owner/other', io);
    await vi.waitFor(() => expect(order).toContain('read other'));
  };

  it('starts the second project beside the first, and has the third wait', async () => {
    const { root, io, order, count, first, over, hold, end } = world();
    hold.add('read thing');
    await add(REPO, io);
    await add(SITE, io);

    // The first one is still read. That holds up nothing of the second one.
    await over(SITE);
    expect(helmOf(SITE, root)).toMatchObject({ on: true });
    expect(order).toEqual([
      'read thing',
      ...['read', 'radar', 'beacon', 'signal'].map((what) => `${what} example.com`),
    ]);
    expect(count.most).toBe(2);

    hold.add('read another');
    await add('github.com/owner/another', io);
    await vi.waitFor(() => expect(order).toContain('read another'));
    const last = await add(FOURTH, io);
    // The page gets its answer at once all the same, and can say that the project waits.
    expect(last).toMatchObject({ ok: true });
    expect(first('fourth')).toEqual({ now: null, read: false });
    expect(known('fourth', root)).toMatchObject({ reading: true, starts: true });
    order.length = 0;
    await end('read another');
    for (const name of ['another', 'fourth']) await over(name);

    // It waits for one job of the others, and not for all of their agents.
    expect(order[0]).toBe('read fourth');
    expect(first('thing')).toEqual({ now: 'reading', read: false });
    expect(count.most).toBe(2);
    await end('read thing');
    await over('thing');
  });

  it('never has more go on, with projects that are added while Helm looks at others', async () => {
    const place = world();
    const { root, io, order, count, first, over, hold, end } = place;
    // Two projects from before, whose agents are due, and one that Helm leaves alone.
    for (const name of ['one', 'two', 'three']) {
      await addOnly(`github.com/owner/${name}`, { ...io.add, root });
      await read(name, io);
      if (name === 'three') continue;
      for (const set of [turn, turnForge, turnBeacon]) set(name, true, root);
    }
    order.length = 0;
    count.most = 0;

    // Helm looks at both of them, and their Radars are at work while the others are added.
    hold.add('radar one').add('radar two');
    const looks = [tick({ ...io.helm, root })];
    await add(REPO, io);
    expect(order).toEqual(['radar one', 'radar two']);
    expect(first('thing')).toEqual({ now: null, read: false });
    looks.push(tick({ ...io.helm, root }));
    await add(SITE, io);
    await add(FOURTH, io);
    looks.push(tick({ ...io.helm, root }));
    await end('radar one');
    await end('radar two');
    await Promise.all(looks);
    for (const name of ['thing', SITE, 'fourth']) await over(name);
    await tick({ ...io.helm, root });

    expect(count.most).toBe(2);
    expect(count.now).toBe(0);
    for (const name of ['one', 'two', 'thing', SITE, 'fourth']) {
      expect(
        order.filter((what) => what === `radar ${name}`),
        name,
      ).toHaveLength(1);
      expect(
        order.filter((what) => what === `beacon ${name}`),
        name,
      ).toHaveLength(1);
    }
    expect(order.some((what) => what.endsWith(' three'))).toBe(false);
  });

  describe('while the round of a project waits for its turn', () => {
    /** Three new projects: the last one was read, and the two others are at work. */
    const waits = async () => {
      const place = world();
      const { io, order, first, hold, end } = place;
      await busy(place);
      hold.add('radar thing').add('beacon thing');
      await add(REPO, io);
      await vi.waitFor(() => expect(order).toContain('radar thing'));
      await add(SITE, io);
      await end('radar thing');
      await vi.waitFor(() => expect(first(SITE)).toEqual({ now: null, read: true }));
      return place;
    };
    const of = (order: string[]) => order.filter((what) => what.endsWith(SITE));

    it('begins nothing any more for one that the owner switched off', async () => {
      const { root, order, over, end } = await waits();
      turn(SITE, false, root);
      await end('beacon thing');
      await over(SITE);
      await over('thing');

      expect(of(order)).toEqual(['read example.com']);
    });

    it('begins nothing for one that the owner has read again', async () => {
      const { io, order, over, hold, end } = await waits();
      hold.add('read example.com');
      const again = read(SITE, io);
      await end('beacon thing');
      await over('thing');
      expect(of(order)).toEqual(['read example.com', 'read example.com']);

      await end('read example.com');
      expect(await again).toMatchObject({ ok: true });
      await over(SITE);
      expect(of(order)).toHaveLength(2);
    });
  });

  it('does not hold up a project whose reading failed, or that was removed meanwhile', async () => {
    const place = world();
    const { root, io, order, over, hold, end, bad } = place;
    await busy(place);
    hold.add('read thing');
    bad.set('read thing', new Error('boom'));
    await add(REPO, io);
    await add(SITE, io);
    await add('github.com/owner/third', io);
    fs.rmSync(path.join(root, SITE), { recursive: true });
    await end('read thing');
    await over('third');

    expect(order.slice(0, 3)).toEqual(['read other', 'read thing', 'read third']);
    expect(list(root).map(({ name }) => name)).toEqual(['other', 'thing', 'third']);
    expect(helmOf('third', root)).toMatchObject(all);
  });
});
