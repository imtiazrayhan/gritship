// A repository that its owner moved on GitHub. GitHub answers for the old name with the same
// repository under its new name, and `gh` is a small program here that does the same.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { known as board } from './board';
import { withScope } from './exec';
import { withCloneLock } from './git';
import { act, configure, known, refresh } from './sentinel';

// A crash is the moment from which nothing more reaches the disk.
const disk = vi.hoisted(() => ({ left: Infinity }));
vi.mock('./atomic', async (original) => {
  const real = await original<typeof import('./atomic')>();
  return {
    ...real,
    write: (file: string, value: unknown) => {
      if (disk.left-- <= 0) throw new Error('The app is gone.');
      real.write(file, value);
    },
  };
});

const from = 'https://github.com/old-owner/site';
const to = 'https://github.com/NewOrg/site';
const at = '2026-12-01T00:00:00.000Z';
const [head, base, sent, tree] = ['a', 'b', 'c', 'd'].map((x) => x.repeat(40)) as [
  string,
  string,
  string,
  string,
];
const pr = {
  ...{ number: 12, head, base, target: 'main', branch: 'gritship/task-1', main: true },
  ...{ title: 'Update link', author: 'dev', fork: false, draft: false },
  ...{ files: 1, additions: 1, deletions: 1 },
  ...{ approval: 'none', merge: 'clean', method: 'merge', ci: 'passed' },
};
const change = {
  ...{ ok: true, at, by: 'claude', branch: pr.branch, folder: 'work/task-1', more: 0 },
  files: [{ path: 'ui.ts', added: 1, removed: 1 }],
};
const task = {
  ...{ id: 1, title: 'Update link', key: 'link', why: 'Broken', evidence: '404' },
  ...{ todo: 'Fix it', done: 'Opens', priority: 'p2', auto: true, by: 'claude', added: at },
  forged: {
    ...change,
    repair: {
      ...{ repo: from, added: at, base, tree, sending: sent },
      published: {
        ...change,
        pushed: { ok: true, at, commit: head, base: 'main' },
        opened: { ok: true, at, number: pr.number, routed: head },
      },
    },
  },
};
const history = {
  ...{ repo: from, at, error: 'GitHub gave no answer.' },
  pulls: [{ pr, context: 'e'.repeat(64), held: true, attempts: 2, stopped: at }],
  absent: [{ number: 9, held: true, attempts: 3, closed: true }],
  history: [{ number: 7, head, base, target: 'main', at, what: 'Merged on GitHub.', commit: sent }],
};

let root: string, folder: string, clone: string;
const json = (key: string) =>
  JSON.parse(fs.readFileSync(path.join(folder, key + '.json'), 'utf8')) as Record<string, unknown>;
const put = (key: string, value: unknown) =>
  fs.writeFileSync(path.join(folder, key + '.json'), JSON.stringify(value));
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: clone, encoding: 'utf8', stdio: 'pipe' }).trim();
const origin = () => git('config', '--local', '--get', 'remote.origin.url');

/** What GitHub says of the repository, whichever of its names it is asked for. */
function answers(repository: object) {
  fs.writeFileSync(
    path.join(root, '.bin', 'answer.json'),
    JSON.stringify({
      data: {
        repository: {
          nameWithOwner: 'NewOrg/site',
          viewerCanAdminister: true,
          defaultBranchRef: { name: 'main' },
          mergeCommitAllowed: true,
          pullRequests: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } },
          ...repository,
        },
      },
    }),
  );
}
/** The names that GitHub was asked for, each one once. */
function asked() {
  const said = fs.readFileSync(path.join(root, '.bin', 'asked'), 'utf8');
  const names = said.matchAll(/"owner":"([^"]+)","name":"([^"]+)"/g);
  return [...new Set([...names].map(([, owner, name]) => `${owner}/${name}`))];
}

/** A pass of the scheduler, and one that the owner asks for. */
const pass = () => refresh('site', { root, automatic: () => true });
const look = () => refresh('site', { root });

/** Every saved address, and beside them all that has to stay as it was. */
const saved = () => {
  const { repo, pulls, absent, history } = json('sentinel');
  const { tasks } = board('site', root);
  return {
    project: json('project'),
    sentinel: { repo, pulls, absent, history },
    tasks,
    origin: fs.existsSync(clone) ? origin() : null,
  };
};
type Saved = ReturnType<typeof saved>;
const followed = (before: Saved, address = to) =>
  JSON.parse(JSON.stringify(before).replaceAll(from, address)) as Saved;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'moved-'));
  folder = path.join(root, 'site');
  clone = path.join(folder, 'repo');
  fs.mkdirSync(clone, { recursive: true });
  fs.mkdirSync(path.join(root, '.bin'));
  fs.writeFileSync(
    path.join(root, '.bin', 'gh'),
    '#!/bin/sh\ncd "$(dirname "$0")" && cat >> asked && cat answer.json\n',
    { mode: 0o755 },
  );
  vi.stubEnv('PATH', `${path.join(root, '.bin')}:${process.env['PATH']}`);
  git('init', '-q', '-b', 'main');
  git('remote', 'add', 'origin', from + '.git');
  put('project', { repo: from, site: null, added: at });
  put('services', { github: true });
  put('board', { tasks: [task], last: null });
  put('sentinel', history);
  configure('site', { mode: 'autonomous', requirePull: true }, root);
  answers({});
});
afterEach(() => {
  disk.left = Infinity;
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

it.each([
  ['another account', 'NewOrg/site', from + '.git', to + '.git'],
  ['another name', 'old-owner/shop', from + '.git', 'https://github.com/old-owner/shop.git'],
  [
    'another account over SSH',
    'NewOrg/site',
    'git@github.com:old-owner/site.git',
    'git@github.com:NewOrg/site.git',
  ],
])('follows a repository to %s', async (_, name, remote, next) => {
  git('remote', 'set-url', 'origin', remote);
  answers({ nameWithOwner: name });
  const before = saved();
  expect(before.tasks[0]).toMatchObject({ forged: { repair: { repo: from, sending: sent } } });

  expect((await pass()).error).toBeNull();

  const after = { ...followed(before, 'https://github.com/' + name), origin: next };
  expect(saved()).toEqual(after);
  expect(known('site', root)).toMatchObject({
    error: null,
    pulls: [{ number: 12, held: true }],
    history: [{ number: 7 }],
  });
  // The next pass finds it there and has nothing to follow.
  expect((await pass()).error).toBeNull();
  const { project, origin, tasks } = saved();
  expect({ project, origin, tasks }).toEqual({
    project: after.project,
    origin: after.origin,
    tasks: after.tasks,
  });
  expect(asked()).toEqual(['old-owner/site', name]);
});

it('reads the pull requests at the new place when the owner asked for them', async () => {
  const report = await look();

  expect(report.error).toBeNull();
  expect(report.at).not.toBe(at);
  expect(asked()).toEqual(['old-owner/site', 'NewOrg/site']);
});

it('tells the owner to choose an action again after it followed', async () => {
  const report = await act(
    'site',
    { number: 12, head, base, target: 'main', action: 'merge' },
    { root },
  );

  expect(json('project').repo).toBe(to);
  expect(report.error).toBe(
    'The repository moved to github.com/NewOrg/site, and GritShip followed it. Choose the action again.',
  );
});

it('completes a move that a crash cut off after any of its writes', async () => {
  const before = saved();
  const states = new Set<string>();
  // One write more each time, until one pass could do them all.
  for (let writes = 0; json('project').repo === from; writes++) {
    put('board', { tasks: [task], last: null });
    put('sentinel', { ...history, error: null });
    git('remote', 'set-url', 'origin', from + '.git');
    disk.left = writes;
    await pass().catch(() => null);
    disk.left = Infinity;
    // The history can be read in each state.
    expect(known('site', root)).toMatchObject({
      pulls: [{ number: 12 }],
      history: [{ number: 7 }],
    });
    const now = saved();
    states.add(
      [now.origin === before.origin, now.sentinel.repo, json('project').repo].join(' ') +
        JSON.stringify(now.tasks).includes(from),
    );
    if (json('project').repo === from) {
      expect((await pass()).error).toBeNull();
      expect(saved()).toEqual(followed(before));
      put('project', before.project);
    }
  }
  // The clone, the history of Sentinel, the board and the project, one after the other.
  expect(states.size).toBe(4);
  expect((await pass()).error).toBeNull();
  const { project, origin, tasks } = followed(before);
  expect(saved()).toMatchObject({ project, origin, tasks });
});

it('does not follow to a place that this account does not administer', async () => {
  answers({ viewerCanAdminister: false });
  const before = saved();

  expect((await look()).error).toBe(
    'The repository is now at github.com/NewOrg/site. GritShip did not follow it, because your GitHub account does not administer it there.',
  );

  expect(saved()).toEqual(before);
  expect(known('site', root).error).toContain('github.com/NewOrg/site');
});

it('does not follow to the address of another project on this Mac', async () => {
  fs.mkdirSync(path.join(root, 'shop'));
  fs.writeFileSync(
    path.join(root, 'shop', 'project.json'),
    JSON.stringify({ repo: 'https://github.com/neworg/Site', site: null }),
  );
  const before = saved();

  expect((await look()).error).toBe(
    'The repository is now at github.com/NewOrg/site. GritShip did not follow it, because the project “shop” has that address already.',
  );

  expect(saved()).toEqual(before);
});

it('sees no move in a name with other capital letters', async () => {
  answers({ nameWithOwner: 'Old-Owner/Site' });
  const { project, origin, tasks } = saved();

  expect((await look()).error).toBeNull();

  expect(saved()).toMatchObject({ project, origin, tasks, sentinel: { repo: from } });
});

it('follows a project whose clone is not there yet', async () => {
  fs.rmSync(clone, { recursive: true });
  const before = saved();

  expect((await pass()).error).toBeNull();

  expect(saved()).toEqual(followed(before));
  expect(fs.existsSync(clone)).toBe(false);
});

/** Work on the project that goes on until it is told to end. */
function work() {
  let end = () => {};
  const done = withScope('site', () => new Promise<void>((resolve) => (end = resolve)));
  return () => {
    end();
    return done;
  };
}
const waits =
  'The repository is now at github.com/NewOrg/site. GritShip follows it when the work that runs in this project has ended.';

it('waits for the work that runs in the project', async () => {
  const before = saved();
  const end = work();

  expect((await pass()).error).toBe(waits);
  expect(saved()).toEqual(before);

  await end();
  // A round of Helm has the pass done and waits for it, so the round does not count.
  expect((await withScope('site', pass)).error).toBeNull();
  expect(saved()).toEqual(followed(before));
});

it('waits for work that began while it changed the clone', async () => {
  const before = saved();
  let free = () => {};
  const held = withCloneLock(clone, () => new Promise<void>((resolve) => (free = resolve)));
  const passing = pass();
  await vi.waitFor(() => expect(asked()).toHaveLength(1));
  // On a slow Mac the work begins before the answer of gh is read, and the pass waits all the same.
  await new Promise((done) => setTimeout(done, 300));
  const end = work();
  free();
  await held;

  expect((await passing).error).toBe(waits);
  expect({ ...saved(), origin: null }).toEqual({ ...before, origin: null });

  await end();
  expect((await pass()).error).toBeNull();
  expect(saved()).toEqual(followed(before));
});

it('waits for the end of an experiment whose key is sealed for the old address', async () => {
  const rate = { total: 0, success: 0 };
  const funnel = { conversion: rate, activation: rate, retention: rate };
  const experiment = (phase: string) => ({
    connections: [
      {
        config: {
          ...{ source: 'posthog', region: 'us', project: '1' },
          ...{ visit: 'visit', signup: 'signup', activation: 'active' },
        },
        manager: {
          flag: 'gritship-signup-' + 'a'.repeat(16),
          phase,
          history: [],
          credential: 'QQ==',
        },
        ...{ sealed: 'QQ==', checked: at, attempted: at, failed: false, history: [] },
        data: { source: 'posthog', current: funnel, previous: funnel },
      },
    ],
    goal: null,
  });
  const before = saved();
  put('outcomes', experiment('running'));

  expect((await pass()).error).toBe(
    'The repository is now at github.com/NewOrg/site. GritShip follows it when the running PostHog experiment has ended.',
  );
  expect(saved()).toEqual(before);

  put('outcomes', experiment('paused'));
  expect((await pass()).error).toBeNull();
  expect(saved()).toEqual(followed(before));
});
