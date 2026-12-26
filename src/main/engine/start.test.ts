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
import { known as helmOf, PACE, tick, turn, turnBeacon, turnForge, turnRadar } from './helm';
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
    /** Waits until the first run of a project is over. */
    over: (name: string) =>
      vi.waitFor(() => {
        expect(known(name, root).reading).toBe(false);
        expect(helmOf(name, root).first).toBeUndefined();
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

const REPO = 'github.com/owner/thing';
const SITE = 'example.com';
const all = {
  ...{ on: true, forge: { on: true }, radar: { on: true } },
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

    expect(order).toEqual([
      'read thing',
      'radar thing',
      'beacon thing',
      'signal thing',
      'forge thing',
    ]);
    const helm = helmOf('thing', root);
    expect(helm).toMatchObject(all);
    expect(helm.rounds).toHaveLength(1);
    expect(helm.rounds[0]).toMatchObject({
      radar: { ok: true, added: 2 },
      beacon: { ok: true },
      signal: { ok: true },
      forge: { ok: true, task: 1, end: 'waits' },
    });
    expect(first('thing')).toBeUndefined();
  });

  it('is told apart at each step: what goes on, and how each agent before it ended', async () => {
    const { io, first, over, hold, end } = world();
    const steps = ['radar', 'beacon', 'signal', 'forge'] as const;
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
    await at('forge');
    await end('forge thing');
    await over('thing');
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

  it('goes on to the next agent when the run of one failed', async () => {
    const { root, io, first, over, hold, end } = world();
    hold.add('forge thing');
    const no: Ran = { ok: false, at: new Date().toISOString(), why: 'later', detail: 'quota' };

    await add(REPO, {
      ...io,
      helm: {
        ...io.helm,
        beacon: () => Promise.resolve({ last: no, running: false }),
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
    expect(order.slice(1)).toEqual([
      'read thing',
      'radar thing',
      'beacon thing',
      'signal thing',
      'forge thing',
    ]);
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
    expect(order).toHaveLength(6);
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

    const others = four.map(([, one]) => one).filter((one) => one !== who);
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

    expect(order.at(-1)).toBe('forge thing');
    expect(order).toContain('radar thing');
  });

  // The start settles once.
  it('is not switched on by a later reading that suggests it, nor another off that it does not', async () => {
    const { root, io, over, verdicts } = world();
    verdicts.board.fits = false;
    verdicts.outreach.fits = false;
    await add(REPO, io);
    await over('thing');
    expect(on(root)).toEqual(['forge', 'beacon']);

    for (const [id] of four) verdicts[id].fits = !verdicts[id].fits;
    expect(await read('thing', io)).toMatchObject({ ok: true });
    await over('thing');

    expect(on(root)).toEqual(['forge', 'beacon']);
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

  it('keeps no mark of an owed start in a file that the owner writes with a switch', async () => {
    const place = world();
    await older(place);
    turn('thing', true, place.root);
    expect(place.file('thing', 'helm.json')).not.toHaveProperty('owed');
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

  it('gives Forge one task in the first round, and never more than the 3 of a day', async () => {
    const { root, io, order, over, put } = world();
    await add(REPO, io);
    await over('thing');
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
    expect(helmOf('thing', root)).toMatchObject({ on: false, forge: { on: true } });
  });
});

describe('one job at a time', () => {
  it('reads the second project after the first, and lets the two take turns', async () => {
    const { root, io, order, count, first, over, hold, end } = world();
    hold.add('read thing');
    await add(REPO, io);
    const second = await add(SITE, io);

    // The page gets its answer at once all the same, and can say that the project waits.
    expect(second).toMatchObject({ ok: true });
    expect(first(SITE)).toEqual({ now: null, read: false });
    expect(known(SITE, root)).toMatchObject({ reading: true, starts: true });
    await end('read thing');
    await over('thing');
    await over(SITE);

    expect(count.most).toBe(1);
    // The second one waits for one job of the first, and not for all of its agents.
    expect(order.slice(0, 3)).toEqual(['read thing', 'read example.com', 'radar thing']);
    expect(order).toHaveLength(9);
    expect(helmOf(SITE, root)).toMatchObject({ on: true });
  });

  it('never has two go on, with projects that are added while Helm looks at others', async () => {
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

    // Helm looks at the first of them, and its Radar is at work while the others are added.
    hold.add('radar one');
    const looks = [tick({ ...io.helm, root })];
    await add(REPO, io);
    expect(order).toEqual(['radar one']);
    expect(first('thing')).toEqual({ now: null, read: false });
    looks.push(tick({ ...io.helm, root }));
    await add(SITE, io);
    await add('github.com/owner/fourth', io);
    looks.push(tick({ ...io.helm, root }));
    await end('radar one');
    await Promise.all(looks);
    for (const name of ['thing', SITE, 'fourth']) await over(name);
    await tick({ ...io.helm, root });

    expect(count.most).toBe(1);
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
    /** Two new projects: the second one was read, and Beacon works for the first one. */
    const waits = async () => {
      const place = world();
      const { io, order, first, hold, end } = place;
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
    const { root, io, order, over, hold, end, bad } = world();
    hold.add('read thing');
    bad.set('read thing', new Error('boom'));
    await add(REPO, io);
    await add(SITE, io);
    await add('github.com/owner/third', io);
    fs.rmSync(path.join(root, SITE), { recursive: true });
    await end('read thing');
    await over('third');

    expect(order.slice(0, 2)).toEqual(['read thing', 'read third']);
    expect(list(root).map(({ name }) => name)).toEqual(['thing', 'third']);
    expect(helmOf('third', root)).toMatchObject(all);
  });
});
