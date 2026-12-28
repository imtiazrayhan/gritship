// The clone of a project is a real one here, in a temporary folder. No AI, no GitHub and no
// registry is asked.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Job } from './ask';
import { add, close, comment, known, look, type Kind, type Look } from './board';
import { keep as tell } from './direct';
import type { Investigation } from './investigation';
import type { Newest } from './project';
import { AGAIN, radar, unchanged } from './radar';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const DAY = 86_400_000;
const task = {
  title: 'Check the length of a name',
  key: 'length-of-a-name',
  priority: 'p2',
  auto: true,
  why: 'A long one breaks the page.',
  evidence: 'README.md:1 says so.',
  todo: 'Refuse it.',
  done: 'A test covers it.',
};
const KIND: Kind<string> = {
  name: 'runs',
  holds: 'the runs that failed',
  seek: '',
  rules: [],
  updates: false,
  strangers: false,
  row: (one) => `- ${one}`,
};

const own = { title: 'Write the prices down', priority: 'p2' };

/** A project with a clone that Radar ran for, and what a run would get now. */
async function world(files: object[] = [], { repo = true } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-radar-')));
  made.push(root);
  const name = repo ? 'thing' : 'example.com';
  const folder = path.join(root, name);
  const clone = path.join(folder, 'repo');
  fs.mkdirSync(clone, { recursive: true });
  const put = (file: string, value: object) =>
    fs.writeFileSync(path.join(folder, file), JSON.stringify(value));
  put(
    'project.json',
    repo
      ? { repo: 'https://github.com/owner/thing', site: null }
      : { repo: null, site: 'https://www.example.com/' },
  );
  const words = { fits: true, why: 'It is live.' };
  const profile = {
    about: 'A shop.',
    audience: 'Buyers.',
    stack: ['TypeScript'],
    agents: { board: words, coder: words, growth: words, outreach: words },
    read: '2026-12-24T10:00:00.000Z',
    by: 'claude',
    corrected: false,
  };
  put('profile.json', profile);
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', ...args], {
      cwd: clone,
      encoding: 'utf8',
    }).trim();
  git('init', '--quiet');
  fs.writeFileSync(path.join(clone, 'README.md'), 'A shop.\n');
  git('add', '.');
  git('commit', '--quiet', '-m', 'Begin');
  const head = git('rev-parse', 'HEAD');

  let failed: string[] | Error = ['The test failed on main.'];
  const looks: Look[] = [
    look(KIND, () =>
      Promise.resolve(
        failed instanceof Error
          ? { ok: false, why: 'offline', tool: null }
          : { ok: true, list: failed, more: 0 },
      ),
    ),
    // A kind of which the project has none.
    () => Promise.resolve(null),
  ];
  const jobs: Job[] = [];
  const run = (tasks: object[] = [], during = () => {}, investigation?: Investigation) =>
    radar(name, {
      investigation,
      ...{ root, looks, models: () => Promise.resolve(['claude-opus-5-6']) },
      refresh: () => Promise.resolve(null),
      ask: (job) => {
        jobs.push(job);
        during();
        const value = { tasks, summary: 'It is fine.', blocked: '' };
        return Promise.resolve({ value, by: 'claude' as const });
      },
    });
  const pull = vi.fn((): Promise<Newest> => Promise.resolve({ ok: true, commit: head }));
  const same = (days = 0, investigation?: Investigation) => {
    const now = new Date(Date.now() + days * DAY);
    return unchanged(name, { root, looks, pull, now, investigation });
  };
  await run(files);
  return {
    ...{ root, folder, put, profile, jobs, run, pull, same, head, git },
    fails: (now: string[] | Error) => void (failed = now),
  };
}

describe('unchanged', () => {
  it('retries a scan if the repository changed while the model was reading it', async () => {
    const { run, git, same } = await world();
    const board = await run([task], () => git('commit', '--quiet', '--allow-empty', '-m', 'More'));
    expect(board.last?.ok).toBe(false);
    expect(board.tasks).toHaveLength(0);
    expect(await same()).toBe(false);
  });
  it('skips an identical investigation but lets Helm ask a different question on the same commit', async () => {
    const { run, same, jobs } = await world();
    const study = { area: 'Engineering', code: true, content: false } as const;
    await run([], undefined, study);
    expect(jobs.at(-1)?.prompt).toContain('Investigation: Engineering');
    expect(await same(0, study)).toBe(true);
    expect(await same(0, { ...study, area: 'Retention' })).toBe(false);
  });
  it('is true for a run that would get the same commit, the same request and the same lists', async () => {
    const { same, jobs, pull, head, folder } = await world();

    expect(await same()).toBe(true);
    // A new day alone is nothing new.
    expect(await same(2)).toBe(true);
    expect(pull).toHaveBeenCalledTimes(2);
    expect(jobs).toHaveLength(1);
    // The file names what was read, and holds none of its words.
    const kept = fs.readFileSync(path.join(folder, 'radar.json'), 'utf8');
    expect(kept).toContain(head);
    expect(kept).not.toContain('main');
  });

  it('is false after some days, since an AI does not find everything in one reading', async () => {
    const { same } = await world();

    expect(AGAIN).toBe(3);
    expect(await same(AGAIN - 0.01)).toBe(true);
    expect(await same(AGAIN)).toBe(false);
  });

  it('is false after a commit, and when GitHub does not name the newest one', async () => {
    const { same, pull } = await world();

    pull.mockResolvedValueOnce({ ok: true, commit: 'b'.repeat(40) });
    expect(await same()).toBe(false);
    pull.mockResolvedValueOnce({ ok: false, why: 'fatal: no route' });
    expect(await same()).toBe(false);
    pull.mockRejectedValueOnce(new Error('git could not be started.'));
    expect(await same()).toBe(false);
    expect(await same()).toBe(true);
  });

  it('names the commit of the clone as git fetches it, with no stand-in for either', async () => {
    const { root, folder } = await world();
    const origin = path.join(root, '..', `${path.basename(root)}-origin`);
    made.push(origin);
    const clone = path.join(folder, 'repo');
    const git = (cwd: string, ...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', ...args], {
        cwd,
        stdio: 'pipe',
      });
    fs.renameSync(clone, origin);
    git(root, 'clone', '--quiet', origin, clone);
    await radar('thing', {
      ...{ root, looks: [], models: () => Promise.resolve(['claude-opus-5-6']) },
      ask: () =>
        Promise.resolve({ value: { tasks: [], summary: 'Fine.', blocked: '' }, by: 'claude' }),
    });

    expect(await unchanged('thing', { root, looks: [] })).toBe(true);
    git(origin, 'commit', '--quiet', '--allow-empty', '-m', 'Go on');
    expect(await unchanged('thing', { root, looks: [] })).toBe(false);
  });

  it('is false when what GritShip looks up is another list, without a commit', async () => {
    const { same, fails } = await world();

    fails(['The test failed on main.', 'The build failed on main.']);
    expect(await same()).toBe(false);
    fails([]);
    expect(await same()).toBe(false);
    fails(new Error('No network.'));
    expect(await same()).toBe(false);
    fails(['The test failed on main.']);
    expect(await same()).toBe(true);
  });

  it('is false after a run that found something, and after each change of the board', async () => {
    const { root, run, same } = await world([task]);
    // The next run is told of the new task, and can find the next fault.
    expect(await same()).toBe(false);
    await run();
    expect(await same()).toBe(true);

    // As it is closed when its pull request was merged.
    close('thing', 1, 'done', root);
    expect(await same()).toBe(false);
    await run();
    expect(await same()).toBe(true);
    add('thing', own, root);
    expect(await same()).toBe(false);

    close('thing', 2, 'unwanted', root);
    await run();
    expect(await same()).toBe(true);
    // Why the owner does not want it is in the request too.
    comment('thing', 2, 'The prices change each week.', root);
    expect(await same()).toBe(false);
  });

  it('is false after what the owner wrote about the product, or told Radar in the chat', async () => {
    const { folder, put, profile, run, same } = await world();

    put('profile.json', { ...profile, about: 'A shop for bikes.' });
    expect(await same()).toBe(false);
    await run();
    expect(await same()).toBe(true);
    tell(folder, 'radar', 'Look at the tests first.');
    expect(await same()).toBe(false);
  });

  it('counts a change of the board that came while the AI worked', async () => {
    const { root, run, same } = await world();

    await run([], () => add('thing', own, root));

    expect(await same()).toBe(false);
  });

  it('is false for all that Radar reads of a live page', async () => {
    const site = await world([], { repo: false });
    expect(site.jobs).toHaveLength(1);
    expect(await site.same()).toBe(false);
    expect(fs.existsSync(path.join(site.folder, 'radar.json'))).toBe(false);

    const { put, same } = await world();
    put('services.json', { speed: true });
    expect(await same()).toBe(false);
  });

  it('is false after a run that failed, and for a file that cannot be used', async () => {
    const { root, folder, put, same } = await world();
    const file = path.join(folder, 'radar.json');
    const kept = JSON.parse(fs.readFileSync(file, 'utf8')) as object;

    for (const bad of [{}, { ...kept, at: '2026-12-01T10:00:00.000Z' }, { ...kept, commit: 1 }]) {
      put('radar.json', bad);
      expect(await same()).toBe(false);
    }
    fs.writeFileSync(file, 'not json');
    expect(await same()).toBe(false);
    fs.rmSync(file);
    expect(await same()).toBe(false);

    put('radar.json', kept);
    expect(await same()).toBe(true);
    const no = { ok: false, at: known('thing', root).last?.at, why: 'later', detail: null };
    put('board.json', { tasks: [], last: no });
    expect(await same()).toBe(false);
    expect(await unchanged('nowhere', { root })).toBe(false);
  });
});
