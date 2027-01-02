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
  setAutonomy,
  tick,
  turn,
  turnBeacon,
  turnContent,
  turnForge,
  turnRadar,
} from './helm';
import { known as mailOf } from './mail';
import { load as profileOf } from './profile';
import { add as addOnly, list } from './project';
import { known as releaseOf, turn as turnRelease } from './release';
import { policy } from './sentinelPolicy';
import { known as servicesOf, turnGithub, turnSpeed } from './services';
import { known as signalOf } from './signal';
import { add, known, read, resumeOne, type Io } from './start';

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
      // The real one asks GitHub, and a slow answer holds up the first round of a project.
      sentinel: async () => {},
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
    ...{ root, order, io, count, bad, hold, put, good, verdicts },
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

describe('Find one bug', () => {
  const goal = 'A buyer completes checkout';
  it('starts a new action only from the displayed clean result and keeps both in Work after maintenance', async () => {
    const { io, root, put, good } = world();
    const scan = vi.fn(async (name: string, action: string) => {
      put(name, 'board.json', { tasks: [], last: { ...good(0), summary: action.repeat(100) } });
      return boardOf(name, root);
    });
    const run = { ...io, preflight: async () => null, scan };
    await add(REPO, run, undefined, { mode: 'once', goal });
    const get = () => helmOf('thing', root);
    await vi.waitFor(() => expect(get().one?.phase).toBe('clean'));
    expect(get().results).toMatchObject([{ goal, detail: expect.stringContaining('No new') }]);
    const next = { previous: goal, goal: 'Sign in with email' };
    for (const bad of [
      { ...next, previous: 'stale' },
      { ...next, goal: ' ' },
      { ...next, goal: 'a'.repeat(301) },
      true,
    ]) {
      resumeOne('thing', run, undefined, bad);
      expect(get().one?.phase).toBe('clean');
    }
    resumeOne('thing', run, undefined, next);
    resumeOne('thing', run, undefined, next);
    await vi.waitFor(() => expect(get().one).toMatchObject({ phase: 'clean', goal: next.goal }));
    expect(scan.mock.calls.map((x) => x[1])).toEqual([goal, next.goal]);
    expect(get().on).toBe(false);
    expect(turn('thing', true, root).on).toBe(true);
    expect(get().one).toBeUndefined();
    expect(get().results?.map((x) => x.goal)).toEqual([next.goal, goal]);
    put('thing', 'scan-results.json', [{ goal: 'forged', detail: 'invalid', used: -1, at: 'bad' }]);
    expect(get().results).toBeUndefined();
  });

  it.each(['clean', 'missing tests', 'unproved'] as const)(
    'stops after a %s result without recurring work',
    async (result) => {
      const { io, root, order, put, good } = world();
      const scan = vi.fn(async (name: string, action: string) => {
        expect(action).toBe(goal);
        const board = await io.helm!.radar!(name);
        if (result === 'clean') put(name, 'board.json', { tasks: [], last: good(0) });
        else
          put(name, 'board.json', {
            tasks: [{ ...board.tasks[0], added: board.last!.at, defect: true, kind: 'code' }],
            last: board.last,
          });
        return boardOf(name, root);
      });
      const added = await add(
        REPO,
        {
          ...io,
          preflight: async () => (result === 'missing tests' ? 'No test command' : null),
          scan,
        },
        undefined,
        { mode: 'once', goal },
      );
      expect(added.ok).toBe(true);
      const get = () => helmOf('thing', root);
      await vi.waitFor(() =>
        expect(get().one?.phase).toBe(result === 'clean' ? 'clean' : 'stopped'),
      );
      expect(get()).toMatchObject({
        on: false,
        signal: { on: false },
        forge: { on: false },
        one: { goal, limit: 6 },
      });
      expect(known('thing', root).starts).toBeUndefined();
      expect(order).toEqual(
        result === 'missing tests'
          ? []
          : result === 'clean'
            ? ['read thing', 'radar thing']
            : ['read thing', 'radar thing', 'forge thing'],
      );
      const before = [...order];
      await tick({ ...io.helm, root, pulls: async () => [] });
      expect(order).toEqual(before);
      expect(get().one?.detail).toBeTruthy();
      expect(() => setAutonomy('thing', { mode: 'full', delivery: 'direct' }, root)).toThrow(
        /investigation/,
      );
      expect(
        (await turnRelease('thing', true, 'example.com', { root, look: async () => true })).ok,
      ).toBe(false);
      expect(releaseOf('thing', root).on).toBe(false);
      if (result !== 'clean') {
        expect(turn('thing', true, root).on).toBe(false);
        expect(get().one?.goal).toBe(goal);
      } else {
        expect(turn('thing', true, root)).toMatchObject({ on: true, signal: { on: false } });
        expect(get().one).toBeUndefined();
      }
    },
  );
  it.each(['save', 'cleanup', 'rollback'])(
    'keeps the investigation and allows another try when maintenance %s fails',
    async (failure) => {
      const { root, io, put, file, has } = world();
      expect((await addOnly(REPO, { ...io.add, root })).ok).toBe(true);
      const folder = path.join(root, 'thing');
      const one = { goal, phase: 'review', task: 1, detail: 'Review the fix.', used: 4, limit: 6 };
      const before = { on: false, radar: false, forge: false, signal: true, budget: false };
      put('thing', 'one.json', one);
      put('thing', 'helm.json', before);

      const rename = fs.renameSync;
      const remove = fs.rmSync;
      let writes = 0;
      const saving = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
        if (to === path.join(folder, 'helm.json')) {
          writes++;
          if (failure === 'save' || (failure === 'rollback' && writes === 2))
            throw new Error('No room');
        }
        rename(from, to);
      });
      const cleanup = vi.spyOn(fs, 'rmSync').mockImplementation((target, options) => {
        if (failure !== 'save' && target === path.join(folder, 'one.json'))
          throw new Error('Cannot remove investigation');
        remove(target, options);
      });
      try {
        expect(() => turn('thing', true, root)).toThrow(/maintenance/);
      } finally {
        cleanup.mockRestore();
        saving.mockRestore();
      }

      expect(helmOf('thing', root)).toMatchObject({ on: false, one });
      if (failure === 'rollback') expect(file('thing', 'helm.json').on).toBe(true);
      else expect(file('thing', 'helm.json')).toMatchObject(before);

      turn('thing', true, root);
      expect(helmOf('thing', root)).toMatchObject({
        on: true,
        radar: { on: true },
        forge: { on: true },
        signal: { on: false },
      });
      expect(has('thing', 'one.json')).toBe(false);
    },
  );
  it.each([
    'maintenance',
    { mode: 'full', delivery: 'review' },
    { mode: 'custom', automatic: ['documentation'] },
  ])('keeps prospecting and sending off for ongoing maintenance with %j', async (options) => {
    const { root, io, order, over } = world();
    expect((await add(REPO, io, undefined, options)).ok).toBe(true);
    await over('thing');
    expect(helmOf('thing', root)).toMatchObject({
      on: true,
      signal: { on: false },
      forge: { on: true },
    });
    expect(order).not.toContain('signal thing');
  });
  it('rejects a missing goal and a website-only investigation before project creation', async () => {
    const { io, root } = world();
    for (const [link, goal] of [
      [REPO, '  '],
      [SITE, 'Signup'],
    ])
      expect(await add(link, io, undefined, { mode: 'once', goal })).toMatchObject({ ok: false });
    expect(fs.existsSync(path.join(root, 'thing'))).toBe(false);
  });
});

const REPO = 'github.com/owner/thing';
const SITE = 'example.com';
const discovery = { on: true, radar: { on: true }, beacon: { on: true }, signal: { on: true } };
const all = { ...discovery, forge: { on: true }, content: { on: true } };
const firstJobs = ['read thing', 'radar thing', 'beacon thing', 'signal thing', 'forge thing'];
const none = { on: false, forge: { on: false }, beacon: { on: false }, signal: { on: false } };

afterEach(async () => {
  for (const { free } of worlds.splice(0)) free();
  // What a test left at work ends before its folder goes.
  await new Promise((done) => setTimeout(done, 20));
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('a project that is added', () => {
  it('starts no reading for an empty repo', async () => {
    const { root, io, order } = world();
    const from = temp('gritship-origin-');
    execFileSync('git', ['init', '--quiet'], { cwd: from, stdio: 'pipe' });

    const added = await add(REPO, { ...io, add: { remotes: () => [from] } });

    expect(added).toEqual({ ok: false, why: 'empty', detail: null });
    expect(list(root)).toEqual([]);
    expect(known('thing', root).reading).toBe(false);
    expect(order).toEqual([]);
  });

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

    expect(order).toEqual(firstJobs);
    const helm = helmOf('thing', root);
    expect(helm).toMatchObject(all);
    expect(helm.rounds).toHaveLength(1);
    expect(helm.rounds[0]).toMatchObject({
      radar: { ok: true, added: 2 },
      beacon: { ok: true },
      signal: { ok: true },
      forge: { ok: true, task: 1 },
    });
    expect(helm).not.toHaveProperty('asks');
    expect(first('thing')).toBeUndefined();
    expect(boardOf('thing', root).tasks[1]?.forged).toBeUndefined();
  });

  it('is told apart at each step: what goes on, and how each agent before it ended', async () => {
    const { io, first, over, hold, end } = world();
    const steps = ['radar', 'beacon', 'signal'] as const;
    for (const step of ['read', ...steps, 'forge']) hold.add(`${step} thing`);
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
    expect(await at('forge')).toEqual({
      ...{ ...third, now: 'forge' },
      beacon: expect.objectContaining({ ok: true }) as unknown,
      signal: expect.objectContaining({ ok: true }) as unknown,
    });
    await end('forge thing');
    await over('thing');
    expect(first('thing')).toBeUndefined();
  });

  it('says of an agent that could not begin why, though no record keeps it', async () => {
    const { root, io, first, over, hold, end } = world();
    hold.add('forge thing');
    const no: Sought = { ok: false, at: new Date().toISOString(), why: 'web', detail: null };

    await add(REPO, {
      ...io,
      helm: { ...io.helm, signal: () => Promise.resolve({ ...signalOf('thing', root), last: no }) },
    });

    await vi.waitFor(() => expect(first('thing')?.now).toBe('forge'));
    expect(first('thing')?.signal).toEqual(no);
    await end('forge thing');
    await over('thing');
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
      expect(order.slice(1)).toEqual(firstJobs.slice(1));
    } finally {
      noteWeek({ used: 0, resets: null });
      noteReady(false, false, 0);
    }
  });

  it('goes on to the next agent when the run of one failed', async () => {
    const { root, io, first, over, hold, end } = world();
    hold.add('forge thing');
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

    await vi.waitFor(() => expect(first('thing')?.now).toBe('forge'));
    expect(first('thing')).toMatchObject({ beacon: no, signal: { ok: true } });
    await end('forge thing');
    await over('thing');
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
    expect(order.slice(1)).toEqual(firstJobs);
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
    await vi.waitFor(() => expect(helm.known('thing', root).first).toBeUndefined());
    expect(order).toEqual(['read thing', ...firstJobs]);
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
    expect(await read('nothing', io, true)).toMatchObject({ ok: false, why: 'unknown' });
  });
});

// An earlier installation quit before the reading finished. Its pending start retains the
// choices promised by that version, including the question about changing files.
async function resumeEarlier(link: string, io: Partial<Io>) {
  const added = await addOnly(link, {
    ...io.add,
    root: io.root,
    prepare: (folder) =>
      fs.writeFileSync(
        path.join(folder, 'helm.json'),
        JSON.stringify({
          on: false,
          radar: false,
          beacon: false,
          signal: false,
          forge: false,
          content: false,
          owed: true,
        }),
      ),
  });
  if (!added.ok) throw new Error(added.why);
  void read(added.project.name, io);
}

describe('an agent that an earlier version did not suggest', () => {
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

    await resumeEarlier(REPO, io);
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

    await resumeEarlier(REPO, io);
    await over('thing');
    await tick({ ...io.helm, root, now: hours(200) });

    expect(helmOf('thing', root)).toMatchObject({ on: true, rounds: [] });
    expect(on(root)).toEqual([]);
    expect(order).toEqual(['read thing']);
  });

  it('starts once the owner switches it on', async () => {
    const { root, io, order, over, verdicts } = world();
    verdicts.board.fits = false;
    await resumeEarlier(REPO, io);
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
    await resumeEarlier(REPO, io);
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
    await resumeEarlier(REPO, io);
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

describe('automatic changes and pending questions from earlier versions', () => {
  const days = (many: number) => () => new Date(Date.now() + many * 24 * 3_600_000);
  /** What helm.json says of the question. */
  const owed = (place: ReturnType<typeof world>) => place.file('thing', 'helm.json')['asks'];
  /** A new project whose first round is over. */
  const found = async (link = REPO) => {
    const place = world();
    await resumeEarlier(link, place.io);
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
    await resumeEarlier(REPO, io);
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
  const writer = async (
    start: (link: string, io: Partial<Io>) => Promise<unknown> = resumeEarlier,
  ) => {
    const place = world();
    const { root, order } = place;
    const beacon = async (name: string) => {
      order.push(`beacon ${name}`);
      const { tasks, last } = boardOf(name, root);
      const page = { ...tasks[0]!, id: 9, key: 't-9', kind: 'content' as const, auto: true };
      place.put(name, 'board.json', { tasks: [...tasks, page], last });
      place.put(name, 'growth.json', { last: place.good(2) });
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
    await start(REPO, { ...place.io, helm: io });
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

  it('starts both kinds of eligible work in the same first round for a new repo', async () => {
    const { now, wrote, order, say } = await writer(add);

    expect(now()).toMatchObject(all);
    expect(now()).not.toHaveProperty('asks');
    expect(now().rounds).toHaveLength(1);
    expect(now().rounds[0]).toMatchObject({ forge: { task: 1 }, content: { task: 9 } });
    expect(order).toContain('forge thing');
    expect(wrote()).toBe(1);
    expect(say(false)).toMatchObject(all);
  });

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
    await resumeEarlier(REPO, io);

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
    await resumeEarlier(SITE, io);
    await over(SITE);
    verdicts.coder.fits = false;
    await resumeEarlier(REPO, io);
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
    await resumeEarlier(REPO, io);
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
    const { root, io, put, good, over, first, order } = place;
    const radar = (name: string) => {
      put(name, 'board.json', { tasks: [], last: good(0) });
      return Promise.resolve(boardOf(name, root));
    };
    const asks = () => helmOf('thing', root).asks;
    await resumeEarlier(REPO, { ...io, helm: { ...io.helm, radar } });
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

describe('a project to which no start is owed', () => {
  /** A project without helm.json, as when the owner deleted that file. */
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

describe('the defaults of a new project', () => {
  it('runs all agents even if the reading suggests none, and respects subsequent opt-outs', async () => {
    const { root, io, verdicts, order, over, file } = world();
    for (const agent of Object.values(verdicts)) agent.fits = false;
    await add(REPO, io);
    await over('thing');

    expect(order).toEqual(firstJobs);
    expect(helmOf('thing', root)).toMatchObject(all);
    expect(file('thing', 'helm.json')).not.toHaveProperty('asks');
    expect(file('thing', 'helm.json')).not.toHaveProperty('owed');
    expect(known('thing', root).profile?.agents.every((agent) => !agent.fits)).toBe(true);
    turnContent('thing', false, root);
    turnRadar('thing', false, root);
    for (const agent of Object.values(verdicts)) agent.fits = true;
    await read('thing', io);
    expect(helmOf('thing', root)).toMatchObject({
      ...all,
      radar: { on: false },
      content: { on: false },
    });
  });

  it('honors a pause before the first code task and picks it up when resumed', async () => {
    const { root, io, order, over, hold, end } = world();
    hold.add('signal thing');
    await add(REPO, io);
    await vi.waitFor(() => expect(order.at(-1)).toBe('signal thing'));
    turn('thing', false, root);
    await end('signal thing');
    await over('thing');
    await tick({ ...io.helm, root });
    expect(order).toEqual(firstJobs.slice(0, -1));
    turn('thing', true, root);
    await tick({ ...io.helm, root });
    expect(order).toEqual(firstJobs);
  });

  it('retries a failed first scan in full mode until startup succeeds', async () => {
    const { root, io, over, order, bad } = world();
    bad.set('read thing', new Error('temporarily unavailable'));
    await add(REPO, io, undefined, { mode: 'full' });
    await over('thing');
    expect(helmOf('thing', root).on).toBe(false);
    bad.delete('read thing');
    await tick({
      ...io.helm,
      root,
      pulls: async () => {},
      resume: (name: string) => read(name, io),
    });
    await over('thing');
    expect(order.filter((x) => x === 'read thing')).toHaveLength(2);
    expect(helmOf('thing', root).on).toBe(true);
  });
  it('connects only an explicitly chosen Resend account to the new project', async () => {
    const { root, io, over, file } = world();
    const home = path.dirname(root);
    const sender = {
      service: 'resend' as const,
      address: 'team@example.org',
      added: new Date().toISOString(),
    };
    const choice = { mode: 'custom', automatic: ['outreach'], sender };
    expect(await add(REPO, io, undefined, choice)).toMatchObject({ ok: false });
    fs.writeFileSync(
      path.join(home, 'mail.json'),
      JSON.stringify({ resend: { ...sender, name: 'Team', secret: 'encrypted-example' } }),
      { mode: 0o600 },
    );
    expect(await add(REPO, io, undefined, choice)).toMatchObject({ ok: true });
    await over('thing');
    expect(mailOf(home, 'thing')).toMatchObject([sender]);
    expect(file('thing', 'autonomy.json')).toEqual(choice);
    expect(helmOf('thing', root).autonomy).toEqual(choice);
    setAutonomy('thing', 'standard', root);
    expect(helmOf('thing', root).autonomy).toBeUndefined();
    expect(mailOf(home, 'thing')).toMatchObject([sender]);
  });

  it('requires a human merge on a new repo even with a responding monitor', async () => {
    const { root, io, over } = world();
    await add(REPO, { ...io, look: async () => true }, 'product.example');
    await over('thing');
    expect(servicesOf('thing', root).speed).toBe(true);
    expect(releaseOf('thing', root)).toEqual({ on: false, url: 'https://product.example/' });
    expect(policy(path.join(root, 'thing'))).toMatchObject({ requirePull: true, mode: 'off' });
  });

  it('returns to standard without granting a release from a verified URL', async () => {
    const { root, io, over, has } = world();
    await add(REPO, { ...io, look: async () => true }, 'product.example', {
      mode: 'custom',
      automatic: [],
    });
    await over('thing');
    expect(releaseOf('thing', root).on).toBe(false);
    expect(boardOf('thing', root).tasks[0]?.approval).toBe(true);
    expect(setAutonomy('thing', 'standard', root).autonomy).toBeUndefined();
    expect(has('thing', 'autonomy.json')).toBe(false);
    expect(releaseOf('thing', root).on).toBe(false);
    expect(boardOf('thing', root).tasks[0]?.approval).toBeUndefined();
    await turnRelease('thing', false, '', { root });
    setAutonomy('thing', { mode: 'full' }, root);
    expect(releaseOf('thing', root).on).toBe(false);
    setAutonomy('thing', { mode: 'full', delivery: 'direct' }, root);
    expect(releaseOf('thing', root).on).toBe(true);
    setAutonomy('thing', 'standard', root);
    expect(releaseOf('thing', root).on).toBe(false);
  });

  it('removes permission to release without a URL only on an explicit return to standard', async () => {
    const { root, io, over } = world();
    await add(REPO, io, undefined, { mode: 'full', delivery: 'direct' });
    await over('thing');
    for (const bad of [undefined, null, { mode: 'standard', automatic: ['releases'] }])
      expect(() => setAutonomy('thing', bad, root)).toThrow(/automation/);
    expect(helmOf('thing', root).autonomy?.mode).toBe('full');
    expect(releaseOf('thing', root).on).toBe(true);
    setAutonomy('thing', 'standard', root);
    expect(helmOf('thing', root).autonomy).toBeUndefined();
    expect(releaseOf('thing', root).on).toBe(false);
  });

  describe('a new sender of outreach', () => {
    const connected = {
      service: 'gmail' as const,
      address: 'team@example.org',
      added: '2026-12-01T00:00:00.000Z',
    };
    const earlier = { ...connected, address: 'old@example.org' };
    const settings = ['release.json', 'sentinel-policy.json'];
    /** A project with this choice and the grants of an older version, and the files that hold them. */
    async function older(saved: unknown) {
      const { root, io, over } = world();
      await add(REPO, io, undefined, { mode: 'full' });
      await over('thing');
      const folder = path.join(root, 'thing');
      const put = (at: string, value: unknown) =>
        fs.writeFileSync(at, typeof value === 'string' ? value : JSON.stringify(value), {
          mode: 0o600,
        });
      put(path.join(path.dirname(root), 'mail.json'), {
        gmail: { ...connected, name: 'Team', secret: 'encrypted-example' },
      });
      put(path.join(folder, 'autonomy.json'), saved);
      put(path.join(folder, 'release.json'), { on: true, approved: 'direct', url: null });
      put(path.join(folder, 'sentinel-policy.json'), {
        ...{ mode: 'autonomous', requirePull: false, repairForReview: true },
      });
      const grants = () => settings.map((name) => fs.readFileSync(path.join(folder, name), 'utf8'));
      const choice = () => JSON.parse(fs.readFileSync(path.join(folder, 'autonomy.json'), 'utf8'));
      return { root, grants, choice, before: grants() };
    }

    it.each([
      ['the first one', { mode: 'full' }, { mode: 'full', sender: connected }],
      ['another one', { mode: 'full', sender: earlier }, { mode: 'full', sender: connected }],
      ['none any more', { mode: 'full', sender: connected }, { mode: 'full' }],
      [
        'one for areas',
        { mode: 'custom', automatic: ['bugs', 'outreach', 'releases'] },
        { mode: 'custom', automatic: ['bugs', 'outreach', 'releases'], sender: connected },
      ],
      [
        'one beside a release route',
        { mode: 'full', delivery: 'merge' },
        { mode: 'full', delivery: 'merge', sender: connected },
      ],
    ])('is saved alone and leaves both grants as they are (%s)', async (_, saved, next) => {
      const p = await older(saved);
      expect(setAutonomy('thing', next, p.root).autonomy).toEqual(next);
      expect(p.choice()).toEqual(next);
      expect(p.grants()).toEqual(p.before);
    });

    it.each([
      [
        'the mode changes too',
        { mode: 'custom', automatic: ['outreach', 'releases'] },
        { mode: 'full', sender: connected, delivery: 'review' },
      ],
      [
        'the areas change too',
        { mode: 'custom', automatic: ['outreach'] },
        { mode: 'custom', automatic: ['bugs', 'outreach'], sender: connected },
      ],
      [
        'the release route changes too',
        { mode: 'full' },
        { mode: 'full', delivery: 'direct', sender: connected },
      ],
      [
        'the saved choice cannot be read',
        '{"mode":"full"',
        { mode: 'full', sender: connected, delivery: 'review' },
      ],
    ])('takes the usual way when %s', async (why, saved, next) => {
      const p = await older(saved);
      const { delivery, ...page } = next as typeof next & { delivery?: string };
      // The page of an older choice has no route to send. The main process sets the careful one.
      setAutonomy('thing', delivery === 'review' ? page : next, p.root);
      expect(p.choice()).toEqual(next);
      expect(p.grants()).not.toEqual(p.before);
      expect(releaseOf('thing', p.root).on).toBe(why === 'the release route changes too');
    });

    it('has to be a connected one', async () => {
      const p = await older({ mode: 'full' });
      expect(() => setAutonomy('thing', { mode: 'full', sender: earlier }, p.root)).toThrow(
        'Choose a connected sender.',
      );
      expect(p.choice()).toEqual({ mode: 'full' });
      expect(p.grants()).toEqual(p.before);
    });
  });

  it('never silently drops a malformed live check from an automatic release', async () => {
    const { root, io } = world();
    const result = await add(REPO, io, 'http://127.0.0.1', { mode: 'full', delivery: 'direct' });
    expect(result).toMatchObject({ ok: false, why: 'failed' });
    expect(list(root)).toEqual([]);
  });

  it('applies approval choices before discovery, even with a verified site', async () => {
    const { root, io, over, order } = world();
    const choice = { mode: 'custom', automatic: ['documentation'] };
    await add(REPO, { ...io, look: async () => true }, 'product.example', choice);
    await over('thing');
    expect(order).toEqual(['read thing', 'radar thing', 'beacon thing']);
    expect(boardOf('thing', root).tasks[0]).toMatchObject({ approval: true });
    expect(helmOf('thing', root)).toMatchObject({ autonomy: choice, forge: { next: null } });
    expect(releaseOf('thing', root)).toEqual({ on: false, url: 'https://product.example/' });
    expect(servicesOf('thing', root).speed).toBe(true);
    await read('thing', io);
    expect(helmOf('thing', root).autonomy).toEqual(choice);
  });

  it.each(['merge', 'direct'] as const)('grants only the selected %s route', async (delivery) => {
    const { root, io, over } = world();
    await add(REPO, io, undefined, { mode: 'full', delivery });
    await over('thing');
    expect(releaseOf('thing', root).on).toBe(true);
    expect(policy(path.join(root, 'thing'))).toMatchObject({
      mode: delivery === 'merge' ? 'autonomous' : 'off',
      requirePull: delivery === 'merge',
    });
    setAutonomy('thing', 'standard', root);
    expect(releaseOf('thing', root).on).toBe(false);
  });

  it('can authorize releases to main without a live URL and revoke them later', async () => {
    const { root, io, over, order } = world();
    await add(REPO, io, undefined, { mode: 'full', delivery: 'direct' });
    await over('thing');
    expect(order).toContain('forge thing');
    expect(helmOf('thing', root).autonomy).toEqual({ mode: 'full', delivery: 'direct' });
    expect(releaseOf('thing', root)).toEqual({ on: true, url: null });
    await turnRelease('thing', false, '', { root });
    expect(releaseOf('thing', root).on).toBe(false);
    expect(helmOf('thing', root).autonomy?.mode).toBe('custom');
  });

  it('rejects malformed automation choices before cloning or reading', async () => {
    const { root, io, order } = world();
    for (const bad of [
      null,
      { mode: 'all' },
      { mode: 'full', automatic: [] },
      { mode: 'custom', automatic: ['unknown'] },
      { mode: 'custom', automatic: ['growth', 'growth'] },
      { mode: 'full', releases: false },
      {
        mode: 'custom',
        automatic: ['growth'],
        sender: { service: 'resend', address: 'x@example.org', added: new Date().toISOString() },
      },
    ]) {
      expect(await add(REPO, io, undefined, bad)).toMatchObject({ ok: false, why: 'failed' });
    }
    expect(list(root)).toEqual([]);
    expect(order).toEqual([]);
  });

  it('starts GitHub for a repo and leaves release and speed off without a URL', async () => {
    const { root, io, over, has } = world();
    await add(REPO, io);
    await over('thing');

    expect(releaseOf('thing', root)).toEqual({ on: false, url: null });
    expect(servicesOf('thing', root)).toEqual({ github: true, gmail: false, speed: false });
    expect(has('thing', 'release.json')).toBe(false);
    expect(has('thing', 'services.json')).toBe(true);
  });

  it('verifies the live page before starting and keeps later service and release choices', async () => {
    const { root, io, order, over } = world();
    const look = vi.fn(async () => {
      expect(list(root)).toEqual([]);
      expect(order).toEqual([]);
      return true;
    });
    const added = await add(REPO, { ...io, look }, ' product.example/home?token=test#top ');
    const url = 'https://product.example/home';
    expect(look.mock.calls).toEqual([[url]]);
    expect(added).not.toHaveProperty('liveIssue');
    expect(releaseOf('thing', root)).toEqual({ on: false, url });
    await turnRelease('thing', true, url, { root, look: async () => true });
    expect(releaseOf('thing', root).on).toBe(true);
    expect(servicesOf('thing', root)).toEqual({ github: true, gmail: false, speed: true });
    await over('thing');
    expect(order).toEqual(firstJobs);

    await turnRelease('thing', false, url, { root });
    turnGithub('thing', false, root);
    turnSpeed('thing', false, url, root);
    await read('thing', io);
    expect(releaseOf('thing', root)).toEqual({ on: false, url });
    expect(servicesOf('thing', root)).toEqual({ github: false, gmail: false, speed: false });
    expect(look).toHaveBeenCalledTimes(1);
  });

  it('keeps a valid page for checks but never enables releases when it fails verification', async () => {
    const { root, io, order, over } = world();
    const added = await add(REPO, { ...io, look: async () => false }, 'product.example');
    await over('thing');
    expect(added).toMatchObject({ ok: true, liveIssue: 'down' });
    expect(releaseOf('thing', root)).toEqual({ on: false, url: 'https://product.example/' });
    expect(servicesOf('thing', root).speed).toBe(true);
    expect(order).toEqual(firstJobs);
  });

  it.each(['bad', REPO, 'https://user:pass@product.example', 'secret.local', 1])(
    'rejects an invalid live page before any request but still adds the repo: %s',
    async (value) => {
      const { root, io, over } = world();
      const look = vi.fn(async () => true);
      const added = await add(REPO, { ...io, look }, value);
      await over('thing');
      expect(added).toMatchObject({ ok: true, liveIssue: 'link' });
      expect(look).not.toHaveBeenCalled();
      expect(releaseOf('thing', root)).toEqual({ on: false, url: null });
      expect(servicesOf('thing', root).speed).toBe(false);
    },
  );

  it('checks public pages once without scheduling any work or outreach', async () => {
    const { root, io, order, over } = world();
    expect((await add(REPO, io, undefined, 'website-once')).ok).toBe(false);
    expect((await add(SITE, io, undefined, 'website-once')).ok).toBe(true);
    await over(SITE);
    expect(known(SITE, root).starts).toBeUndefined();
    expect(helmOf(SITE, root)).toMatchObject({
      on: false,
      signal: { on: false },
      beacon: { on: false },
    });
    expect(boardOf(SITE, root).last).toMatchObject({ ok: true, added: 2 });
    await tick({ ...io.helm, root, pulls: async () => [] });
    expect(order).toEqual(['read example.com', 'radar example.com']);
  });

  it('measures a website without enabling repository work or release', async () => {
    const { root, io, order, over } = world();
    await add(SITE, io);
    await over(SITE);

    expect(helmOf(SITE, root)).toMatchObject({ ...discovery, forge: { on: false } });
    expect(helmOf(SITE, root)).not.toHaveProperty('content');
    expect(servicesOf(SITE, root)).toEqual({ github: false, gmail: false, speed: true });
    expect(releaseOf(SITE, root)).toEqual({ on: false, url: null });
    expect(order).toEqual([
      'read example.com',
      'radar example.com',
      'beacon example.com',
      'signal example.com',
    ]);
  });

  it('gives Forge one task per round from the first round while work is available', async () => {
    const { root, io, order, over, put } = world();
    await add(REPO, io);
    await over('thing');
    expect(helmOf('thing', root).rounds).toHaveLength(1);
    expect(helmOf('thing', root)).not.toHaveProperty('asks');
    expect(order.filter((what) => what === 'forge thing')).toHaveLength(1);
    expect(helmOf('thing', root).forge.today).toBe(1);

    const task = boardOf('thing', root).tasks[1];
    const more = Array.from({ length: 9 }, (_, n) => ({
      ...{ ...task, id: 10 + n, key: `more-${n}`, title: `Another matter ${n}`, auto: true },
    }));
    put('thing', 'board.json', { tasks: more, last: boardOf('thing', root).last });
    for (let looks = 0; looks < 6; looks++) {
      await tick({ ...io.helm, root });
      const { tasks, last } = boardOf('thing', root);
      expect(tasks.filter((t) => !t.closed && t.forged)).toHaveLength(1);
      put('thing', 'board.json', {
        tasks: tasks.map((t) =>
          t.forged ? { ...t, closed: { as: 'done', at: new Date().toISOString() } } : t,
        ),
        last,
      });
    }

    expect(order.filter((what) => what === 'forge thing')).toHaveLength(7);
    expect(boardOf('thing', root).tasks.filter((task) => task.forged)).toHaveLength(6);
    // Nothing else ran again: each agent has its own pace.
    expect(order.filter((what) => !what.startsWith('forge'))).toHaveLength(4);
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

  it('reads a project once that was removed and added again while it waited', async () => {
    const place = world();
    const { root, io, order, first, over, hold, end } = place;
    await busy(place);
    hold.add('read thing');
    await add(REPO, io);
    await add(SITE, io);
    fs.rmSync(path.join(root, SITE), { recursive: true });
    await new Promise((done) => setTimeout(done, 5));
    await add(SITE, io);
    hold.add('beacon example.com');

    await end('read thing');
    // The first round goes on, and the screen still has its steps.
    await vi.waitFor(() => expect(first(SITE)).toMatchObject({ now: 'beacon' }));
    await end('beacon example.com');
    await over(SITE);

    expect(order.filter((one) => one === 'read example.com')).toHaveLength(1);
    expect(helmOf(SITE, root)).toMatchObject({ on: true });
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
