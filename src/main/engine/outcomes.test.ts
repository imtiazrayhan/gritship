import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { afterEach, expect, it, vi } from 'vitest';
import type { Config, Data, PostHogConfig } from '../../shared/outcomes';
import type { Task } from '../../shared/board';
import type { managedFlag } from './managedFlag';
import { plan, guidance } from './strategy';
import { known as boardOf } from './board';
import { outcomes } from './outcomes';
import { analyze, investigations } from './impact';
import { loadOutcomes } from './outcomeState';
import { request } from './outcomeRequest';

const projects: string[] = [];
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const dir of projects.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const start = new Date('2026-12-27T14:00:00Z');
const config: PostHogConfig = {
  source: 'posthog',
  project: '1',
  region: 'us',
  visit: '$pageview',
  signup: 'signed_up',
  activation: 'first_use',
};
const experiment = {
  flag: 'demo',
  start: '2026-12-28',
  minimum: 100,
  days: 7,
  control: 'off',
  variant: 'on',
};
const rate = { total: 100, success: 50 };
const previous = { conversion: rate, activation: rate, retention: rate };
const current = {
  conversion: { ...rate, success: 40 },
  activation: { ...rate, success: 20 },
  retention: { ...rate, success: 30 },
};
function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-outcomes-'));
  projects.push(root);
  const folder = path.join(root, 'site');
  fs.mkdirSync(folder);
  fs.writeFileSync(
    path.join(folder, 'project.json'),
    JSON.stringify({ site: 'https://example.com/', repo: null }),
  );
  const keys = new Map<string, string>();
  const vault = {
    seal: async (s: string) => {
      const id = 'id' + keys.size;
      keys.set(id, s);
      return Buffer.from(id);
    },
    unseal: async (b: Buffer) => keys.get(b.toString())!,
  };
  let time = start.getTime();
  const read = vi.fn(async (c: Config): Promise<Data> => {
    if (c.source === 'sentry') return { source: 'sentry', current: 18, previous: 2, unresolved: 4 };
    if (c.source === 'stripe')
      return {
        source: 'stripe',
        mrr: 250,
        subscriptions: 35,
        net: 100,
        previousNet: 160,
        churn: rate,
        cancelled: 3,
      };
    return {
      source: 'posthog',
      previous,
      current,
      ...(c.experiment
        ? {
            experiment: {
              control: { exposed: 200, converted: 50, errors: 1 },
              variant: { exposed: 200, converted: 90, errors: 0 },
              complete: time >= Date.parse('2027-01-05'),
            },
          }
        : {}),
    };
  });
  const flag = vi.fn<typeof managedFlag>().mockResolvedValue(42);
  const open = () => outcomes(vault, root, () => new Date(time), read, flag);
  return {
    flag,
    app: open(),
    open,
    folder,
    file: path.join(folder, 'outcomes.json'),
    read,
    advance: (hours: number) => {
      time += hours * 3600000;
    },
  };
}

it('monitors on connect, keeps tokens out of the report, file and requests to Radar, and removes the goal on disconnect', async () => {
  const { app, open, folder, file } = setup();
  expect(app.known('site').readings).toEqual([]);
  expect((await app.connect('site', config, 'sensitive-token')).findings).toHaveLength(3);
  const report = await app.goal('site', {
    metric: 'activation',
    target: 45,
    deadline: '2027-02-20',
    baseline: 99,
  });
  expect(report.goal?.baseline).toBe(20);
  const active = plan(folder, [], {}, start).strategy;
  expect(active.focus).toBe('Activate');
  expect(active.objectives[0]?.measure).toContain('target 45%');
  expect(guidance(active)).not.toContain('45%');
  expect(plan(folder, [], {}, new Date('2027-01-01')).strategy.focus).toBe('Build');
  expect(report.findings[0]!.metric).toBe('activation');
  expect(open().known('site')).toEqual(report);
  const prompt = investigations(folder, [], start);
  expect(prompt).toContain('reproducible');
  expect(prompt).toContain('private');
  expect(investigations(folder, [], new Date('2027-01-01'))).toBe('');
  expect(prompt).not.toContain(config.activation);
  expect(JSON.stringify(report) + fs.readFileSync(file, 'utf8') + prompt).not.toContain(
    'sensitive-token',
  );
  expect((await app.disconnect('site', 'posthog')).goal).toBeNull();
  expect(open().known('site').readings).toEqual([]);
});

it('isolates hourly and daily schedules, retries failures without leaking provider errors and suppresses stale analysis', async () => {
  const { app, advance, read } = setup();
  await app.connect(
    'site',
    { source: 'sentry', region: 'global', project: 'web', organization: 'team' },
    'a',
  );
  await app.connect('site', { source: 'stripe', currency: 'USD' }, 'b');
  expect(app.known('site').findings.map((f) => f.metric)).toEqual(['errors', 'net']);
  await app.scheduled('site');
  expect(read).toHaveBeenCalledTimes(2);
  advance(1);
  read.mockRejectedValueOnce(new Error('customer information'));
  await app.scheduled('site');
  expect(read).toHaveBeenCalledTimes(3);
  expect(app.known('site').readings[0]!.failed).toBe(true);
  expect(JSON.stringify(app.known('site'))).not.toContain('customer information');
  expect(app.known('site').findings.map((f) => f.metric)).toEqual(['net']);
  advance(1);
  await app.scheduled('site');
  expect(app.known('site').readings[0]!.failed).toBe(false);
  advance(40);
  expect(app.known('site').findings).toEqual([]);
  await app.scheduled('site');
  expect(read).toHaveBeenCalledTimes(6);
});

it('refuses unsupported input, missing baselines and a disk edit that redirects a key', async () => {
  const { app, read, file } = setup();
  for (const bad of [
    { ...config, activation: "' injected" },
    { ...config, region: 'bad' },
    { ...config, project: '../x' },
  ]) {
    expect((await app.connect('site', bad, 'abc')).error).toBeTruthy();
  }
  expect(read).not.toHaveBeenCalled();
  await app.connect('site', config, 'abc');
  for (const metric of ['churn', '__proto__', 'bogus'])
    expect(
      (await app.goal('site', { metric, target: 0, deadline: '2027-01-31' })).error,
    ).toBeTruthy();
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  saved.connections[0].config.project = '2';
  fs.writeFileSync(file, JSON.stringify(saved));
  expect((await app.refresh('site', 'posthog')).error).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(1);
});

it('freezes the experiment plan, avoids conflicting recommendations and evaluates on schedule', async () => {
  const { app, advance } = setup();
  await app.connect('site', config, 'abc');
  expect((await app.experiment('site', { ...experiment, start: '2026-12-10' })).error).toBeTruthy();
  const initial = await app.experiment('site', experiment);
  expect(initial.experiment?.decision).toBe('wait');
  expect(initial.findings).toEqual([]);
  expect((await app.experiment('site', { ...experiment, minimum: 200 })).error).toBeTruthy();
  advance(24 * 10);
  await app.scheduled('site');
  expect(app.known('site').experiment?.decision).toBe('winner');
  expect(app.known('site').findings.find((f) => f.metric === 'activation')?.detail).toContain(
    'variant performed better',
  );
  expect((await app.experiment('site', null)).experiment).toBeUndefined();
});

it('follows the task through a merge, then waits for mature cohorts and records observed change', async () => {
  const { app, folder, read, advance } = setup();
  const initial = await app.connect('site', config, 'abc');
  const key = initial.findings.find((f) => f.metric === 'activation')!.key;
  const task = {
    id: 1,
    by: 'claude',
    key,
    added: start.toISOString(),
    forged: { ok: true, opened: { ok: true, end: { at: start.toISOString(), as: 'merged' } } },
  } as Task;
  expect(
    analyze(loadOutcomes(folder), [task], start).findings.find((f) => f.key === key),
  ).toMatchObject({ task: 1, baseline: 20, after: undefined });
  advance(1);
  await app.refresh('site', 'posthog');
  expect(
    analyze(loadOutcomes(folder), [task], new Date(start.getTime() + 3600000)).findings.find(
      (f) => f.key === key,
    )?.baseline,
  ).toBe(20);
  advance(24 * 10);
  read.mockResolvedValueOnce({ source: 'posthog', current: previous, previous });
  await app.scheduled('site');
  const state = loadOutcomes(folder);
  expect(
    plan(folder, [task!], {}, new Date(state.connections[0]!.checked)).strategy.lessons,
  ).toContainEqual(
    expect.objectContaining({ result: 'observed', detail: expect.stringContaining('rose after') }),
  );
  expect(
    analyze(state, [task!], new Date(state.connections[0]!.checked)).findings[0],
  ).toMatchObject({
    baseline: 20,
    after: 50,
  });
});

it('never sends a token to an unapproved origin and rejects oversized or redirected responses', async () => {
  const send = vi.fn();
  vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '1');
  vi.stubGlobal('fetch', send);
  const options = { headers: { Authorization: 'Bearer example' } };
  for (const host of [
    'http://api.stripe.com',
    'https://api.stripe.com:8081',
    'https://api.stripe.com.example.org/',
  ])
    await expect(request(host, options)).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
  send
    .mockResolvedValueOnce(new Response('bad', { status: 302 }))
    .mockResolvedValueOnce(new Response(' '.repeat(2097153)));
  for (let i = 0; i < 2; i++)
    await expect(request('https://api.stripe.com', options)).rejects.toThrow();
  expect(send.mock.calls[0]![1]).toMatchObject({ redirect: 'error', method: 'GET' });
});

async function authorized() {
  const x = setup();
  const { folder, app, open, file } = x;
  await app.connect('site', config, 'query-key');
  expect((await app.automation('site', 'management-key')).error).toBeTruthy();
  fs.writeFileSync(
    path.join(folder, 'project.json'),
    JSON.stringify({ repo: 'https://github.com/example/product', site: null }),
  );
  const report = await app.automation('site', 'management-key');
  expect(report.error).toBeNull();
  const key = report.automation!.flag;
  expect(investigations(folder, [], start)).toContain(key);
  expect(JSON.stringify(open().known('site')) + fs.readFileSync(file, 'utf8')).not.toContain(
    'management-key',
  );
  const at = start.toISOString();
  const pushed = { at, ok: true, base: 'main', commit: 'a'.repeat(40) };
  const ship = (test = 'held', empty = false, revision: string | null = pushed.commit) => {
    const forged = {
      at,
      ok: true,
      by: 'claude',
      branch: 'test',
      folder: 'example',
      files: [{ path: 'app.ts', added: 1, removed: 0 }],
      more: 0,
      checks: { at, ran: true, steps: [{ name: 'test', ok: true, empty }], left: [] },
      review: { at, read: true, by: 'agy', found: [], then: null, detail: null },
      pushed,
      released: {
        ...pushed,
        test,
        url: 'https://example.com/',
        ...(revision && { deployment: { at, revision } }),
      },
    };
    const task = {
      id: 1,
      key,
      title: 'Improve onboarding',
      priority: 'p2',
      auto: true,
      why: 'friction',
      evidence: 'app.ts',
      todo: 'Test ' + key,
      done: 'Both arms tested',
      added: at,
      by: 'claude',
      forged,
    };
    fs.writeFileSync(
      path.join(folder, 'board.json'),
      JSON.stringify({ tasks: [task], last: null }),
    );
  };
  return { ...x, key, ship, refresh: () => open().refresh('site', 'posthog') };
}
it('launches only a verified release with real tests, rolls out a mature winner once and carries its lesson forward', async () => {
  const { advance, app, open, refresh, ship, flag, key, folder } = await authorized();
  expect((await app.disconnect('site', 'posthog')).error).toBeTruthy();
  expect((await app.experiment('site', experiment)).error).toBeTruthy();
  ship('broke');
  expect((await refresh()).automation?.phase).toBe('design');
  ship('held', true);
  expect((await refresh()).automation?.phase).toBe('design');
  ship();
  advance(1);
  await open().scheduled('site');
  expect(app.known('site').automation?.phase).toBe('running');
  expect((await refresh()).experiment?.decision).toBe('wait');
  advance(24 * 16);
  await open().scheduled('site');
  expect(open().known('site').automation?.history[0]).toMatchObject({
    flag: key,
    decision: 'winner',
  });
  advance(24 * 8);
  const next = await refresh();
  expect(next.automation?.flag).not.toBe(key);
  expect(
    plan(folder, [], {}, new Date(next.readings[0]!.checked)).strategy.lessons[0]?.result,
  ).toBe('winner');
  expect(investigations(folder, [], new Date(next.readings[0]!.checked))).toContain(
    key + ' winner',
  );
  expect(flag.mock.calls.map((x) => x[3])).toEqual(['check', 'launch', 'variant']);
});
it.each(['loser', 'inconclusive', 'hold'] as const)(
  'restores control for %s and keeps the evidence',
  async (decision) => {
    const { ship, refresh, read, advance, flag } = await authorized();
    ship();
    expect((await refresh()).automation?.phase).toBe('running');
    advance(24 * 16);
    read.mockResolvedValueOnce({
      source: 'posthog',
      previous,
      current,
      experiment: {
        complete: decision !== 'hold',
        control: { exposed: 200, converted: 70, errors: 0 },
        variant: {
          exposed: 200,
          converted: decision === 'loser' ? 30 : 70,
          errors: decision === 'hold' ? 6 : 0,
        },
      },
    });
    const report = await refresh();
    expect(report.automation?.history[0]!.decision).toBe(decision);
    expect(flag.mock.calls.at(-1)?.slice(3)).toEqual(['control', 42]);
  },
);
it('keeps stop pending across a crash and never promotes during recovery', async () => {
  const { ship, refresh, app, flag, advance, open } = await authorized();
  ship();
  await refresh();
  flag.mockRejectedValueOnce(new Error('private'));
  expect((await app.automation('site', null)).error).not.toContain('private');
  expect(open().known('site').automation?.phase).toBe('stopping');
  advance(24 * 16);
  await open().scheduled('site');
  expect(app.known('site').automation).toBeUndefined();
  expect(flag.mock.calls.map((x) => x[3])).toEqual(['check', 'launch', 'control', 'control']);
});
it('recovers a lost creation by key and pauses after rollback', async () => {
  const { ship, refresh, flag, key } = await authorized();
  ship();
  flag.mockRejectedValueOnce(new Error('timeout'));
  expect((await refresh()).automation?.phase).toBe('launching');
  expect((await refresh()).automation?.phase).toBe('paused');
  expect(flag.mock.calls.at(-1)?.slice(2)).toEqual([key, 'control', undefined]);
});
it('reconciles a lost promotion response by repeating the same idempotent decision', async () => {
  const { ship, refresh, flag, advance } = await authorized();
  ship();
  await refresh();
  advance(24 * 16);
  flag.mockRejectedValueOnce(new Error('timeout'));
  expect((await refresh()).automation?.phase).toBe('promoting');
  expect((await refresh()).automation?.history[0]!.decision).toBe('winner');
  expect(flag.mock.calls.map((x) => x[3])).toEqual(['check', 'launch', 'variant', 'variant']);
});
it('will not redirect a pending write to an edited flag ID', async () => {
  const { ship, refresh, flag, file, advance } = await authorized();
  ship();
  await refresh();
  advance(24 * 16);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  saved.connections[0].manager.id = 29;
  fs.writeFileSync(file, JSON.stringify(saved));
  expect((await refresh()).error).toBeTruthy();
  expect(flag).toHaveBeenCalledTimes(2);
});
it('stops an active comparison on a Sentry incident even before the next PostHog refresh', async () => {
  const { ship, refresh, app, flag } = await authorized();
  ship();
  await refresh();
  await app.connect(
    'site',
    { source: 'sentry', region: 'us', organization: 'example', project: 'web' },
    'token',
  );
  expect(app.known('site').automation?.phase).toBe('paused');
  expect(flag.mock.calls.at(-1)?.[3]).toBe('control');
});
it('restores control when the next reading fails and pauses for review', async () => {
  const { ship, refresh, read, flag } = await authorized();
  ship();
  await refresh();
  read.mockRejectedValueOnce(new Error('unavailable'));
  expect((await refresh()).automation?.phase).toBe('paused');
  expect(flag.mock.calls.at(-1)?.[3]).toBe('control');
});

async function growthTest(trafficFalls = false) {
  const x = setup();
  const { app, read, open, folder, advance } = x;
  const control = { exposed: 4000, converted: 1000, errors: 1 };
  const variant = { ...control, converted: 1300 };
  const sample = { control, variant, complete: true, safety: { control, variant, invalid: 0 } };
  const data = {
    source: 'posthog' as const,
    previous,
    current: {
      ...current,
      conversion: { total: 5000, success: 1600 },
      activation: { total: 4000, success: 400 },
    },
  };
  read.mockImplementation(async (c) => ({
    ...data,
    ...(c.source === 'posthog' && c.experiment ? { experiment: sample } : {}),
  }));
  fs.writeFileSync(
    path.join(folder, 'project.json'),
    JSON.stringify({ repo: 'https://github.com/example/product', site: null }),
  );
  const initial = await app.connect('site', config, 'query');
  expect(initial.opportunities?.[0]!.metric).toBe('activation');
  await app.goal('site', { metric: 'conversion', target: 55, deadline: '2027-02-12' });
  const first = await app.automation('site', 'key', 'growth');
  const key = first.automation!.flag;
  expect(key).toMatch(/^gritship-signup-/);
  expect(first.automation?.target).toMatchObject({
    metric: 'conversion',
    feasible: true,
    goal: true,
    days: 14,
  });
  expect(plan(folder, [], {}, start).strategy.focus).toBe('Acquire');
  expect(investigations(folder, [], start)).toContain('before signup');
  const at = start.toISOString();
  const push = { ok: true, at, commit: 'b'.repeat(40), base: 'main' };
  const forged = {
    ok: true,
    at,
    by: 'agy',
    branch: 'test',
    folder: 'work',
    files: [{ path: 'landing.ts', added: 2, removed: 0 }],
    more: 0,
    checks: { ran: true, at, steps: [{ name: 'test', ok: true }], left: [] },
    review: { read: true, at, by: 'claude', found: [], then: null, detail: null },
    pushed: push,
    released: {
      ...push,
      url: 'https://example.com/',
      test: 'held',
      deployment: { at, revision: push.commit },
    },
  };
  const task = {
    id: 7,
    key,
    title: 'Clarify signup',
    priority: 'p2',
    kind: 'code',
    auto: true,
    why: 'The action is unclear',
    evidence: 'landing.ts',
    todo: 'Test ' + key,
    done: 'All arms covered',
    added: at,
    by: 'agy',
    forged,
  };
  fs.writeFileSync(path.join(folder, 'board.json'), JSON.stringify({ tasks: [task], last: null }));
  advance(1);
  const refresh = () => open().refresh('site', 'posthog');
  if (trafficFalls) {
    read.mockResolvedValueOnce({ source: 'posthog', current, previous });
    const low = await refresh();
    expect(low.automation?.phase).toBe('design');
    expect(x.flag.mock.calls.map((c) => c[3])).toEqual(['check']);
  }
  const report = await refresh();
  expect(report.error).toBeNull();
  expect(report.automation?.phase).toBe('running');
  expect(report.readings[0]!.config).toMatchObject({
    experiment: {
      metric: 'conversion',
      startedAt: start.getTime() / 1000 + 3600,
      minimum: first.automation?.target?.minimum,
    },
  });
  return { ...x, key, refresh, sample, task: boardOf('site', path.dirname(folder)).tasks[0] };
}
it('rechecks the audience before exposing people to a shipped change', async () => {
  await growthTest(true);
});
it('selects the feasible goal, freezes the signup plan and remembers the rollout and evidence', async () => {
  const { open, app, key, refresh, advance, flag, folder, task } = await growthTest();
  const runAt = new Date(open().known('site').readings[0]!.checked);
  const planned = plan(folder, [task!], {}, runAt, undefined, {
    starts: [{ task: 7, at: runAt.toISOString(), area: 'Activate' }],
  }).strategy;
  expect(planned.budget?.tasks.find((x) => x.used)?.name).toBe('Acquire');
  await app.goal('site', { metric: 'activation', target: 44, deadline: '2027-02-10' });
  advance(24 * 15);
  const end = await refresh();
  expect(end.automation?.history[0]).toMatchObject({
    flag: key,
    decision: 'winner',
    task: 7,
    reason: expect.stringContaining('95%'),
    target: { metric: 'conversion' },
  });
  expect(open().known('site').automation?.phase).toBe('ready');
  expect(
    plan(folder, [task!], {}, new Date(end.readings[0]!.checked)).strategy.lessons,
  ).toContainEqual(expect.objectContaining({ result: 'winner', objective: 'Acquire' }));
  expect(flag.mock.calls.map((c) => c[3])).toEqual(['check', 'launch', 'variant']);
  advance(24 * 8);
  expect((await refresh()).automation?.target?.metric).toBe('activation');
});
it('restores control immediately for contaminated data and recent exception spikes', async () => {
  for (const invalid of [0, 1]) {
    const { sample, refresh, flag } = await growthTest();
    sample.complete = false;
    sample.safety.invalid = invalid;
    if (!invalid) sample.safety.variant = { ...sample.variant, exposed: 4050, errors: 10 };
    const end = await refresh();
    expect(end.automation?.history[0]).toMatchObject({
      decision: 'hold',
      reason: expect.stringContaining(invalid ? 'assignments' : 'exception'),
    });
    expect(flag.mock.calls.at(-1)?.[3]).toBe('control');
  }
});
it('does not authorize new metrics through a disk edit, launch low-traffic tests or accept arbitrary goals', async () => {
  const x = setup();
  fs.writeFileSync(
    path.join(x.folder, 'project.json'),
    JSON.stringify({ repo: 'https://github.com/example/product', site: null }),
  );
  await x.app.connect('site', config, 'query');
  expect((await x.app.automation('site', 'key', 'bad')).error).toBeTruthy();
  expect((await x.app.experiment('site', { ...experiment, metric: 'unknown' })).error).toBeTruthy();
  const small = await x.app.automation('site', 'key', 'growth');
  expect(small.automation?.target).toBeUndefined();
  expect(small.findings.some((f) => f.key.startsWith('outcome-'))).toBe(true);
  expect(small.findings.some((f) => f.key.startsWith('gritship-'))).toBe(false);
  const { file, advance, refresh, flag } = await growthTest();
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  saved.connections[0].manager.target.days = 15;
  fs.writeFileSync(file, JSON.stringify(saved));
  advance(24 * 16);
  expect((await refresh()).error).toBeTruthy();
  expect(flag).toHaveBeenCalledTimes(2);
});

it.each([null, 'b'.repeat(40), 'a'.repeat(10)])(
  'does not launch on a responsive page with revision %s',
  async (revision) => {
    const { ship, refresh, flag } = await authorized();
    ship('held', false, revision);
    expect((await refresh()).automation?.phase).toBe('design');
    expect(flag.mock.calls.map((x) => x[3])).toEqual(['check']);
  },
);
