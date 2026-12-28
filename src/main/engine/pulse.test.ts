import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { generateKeyPairSync } from 'node:crypto';
import { it, expect, vi, afterEach } from 'vitest';
import { find } from './profile';
import { brief } from './beacon';
import { pulse, searchTarget, editorialSearch } from './pulse';
import type { Task } from '../../shared/board';
import { daysOf, validProperty, shift, pacific } from './searchConsole';

const roots: string[] = [];
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});
const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
  format: 'pem',
  type: 'pkcs8',
});
const property = 'sc-domain:example.com';
const rows = Array.from({ length: 14 }, (_, i) => ({
  keys: [shift('2026-12-11', i)],
  clicks: i < 7 ? 2 : 1,
  impressions: i === 13 ? 40 : 10,
  position: i === 13 ? 6 : 1,
}));
function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-pulse-'));
  roots.push(root);
  const folder = path.join(root, 'thing');
  fs.mkdirSync(folder);
  fs.writeFileSync(
    path.join(folder, 'project.json'),
    JSON.stringify({ repo: 'https://github.com/owner/thing', site: null }),
  );
  const file = path.join(root, 'key.json');
  fs.writeFileSync(
    file,
    JSON.stringify({
      type: 'service_account',
      client_email: 'pulse@test.iam.gserviceaccount.com',
      private_key: key,
      token_uri: 'https://example.org/',
    }),
  );
  const connect = { property, pick: async () => file };
  let secret = '';
  const vault = {
    seal: async (value: string) => {
      secret = value;
      return Buffer.from('sealed');
    },
    unseal: async () => secret,
  };
  const send = vi.fn(async (url: string, options: RequestInit) => {
    if (options.method !== 'POST') return Response.error();
    if (url.includes('oauth2')) return Response.json({ access_token: 'test-access' });
    return Response.json({
      rows: JSON.parse(String(options.body)).dimensions[0] === 'date' ? rows : [],
    });
  });
  vi.stubGlobal('fetch', send);
  vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '1');
  let time = Date.parse('2026-12-27T12:00:00Z');
  const open = () => pulse(vault, root, () => new Date(time));
  return {
    open,
    app: open(),
    connect,
    send,
    folder,
    file,
    vault,
    advance: (hours: number) => {
      time += hours * 3600000;
    },
  };
}

it('uses fixed Google hosts, a read-only assertion and final Pacific dates, then weights the two weeks', async () => {
  const { app, connect, send, folder, open } = setup();
  const result = await app.refresh('thing', connect);
  expect(result.error).toBeNull();
  const endpoint =
    'https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Aexample.com/searchAnalytics/query';
  expect(send.mock.calls.map(([url]) => url)).toEqual([
    'https://oauth2.googleapis.com/token',
    endpoint,
    endpoint,
    endpoint,
  ]);
  for (const [, options] of send.mock.calls.slice(2))
    expect(JSON.parse(String(options.body)).dimensions).toEqual(['page', 'query']);
  for (const [, options] of send.mock.calls) expect(options.redirect).toBe('error');
  const jwt = new URLSearchParams(String(send.mock.calls[0]![1]!.body)).get('assertion')!;
  expect(JSON.parse(Buffer.from(jwt.split('.')[1]!, 'base64url').toString())).toMatchObject({
    scope: 'https://www.googleapis.com/auth/webmasters.readonly',
  });
  expect(JSON.parse(String(send.mock.calls[1]![1]!.body))).toMatchObject({
    dimensions: ['date'],
    dataState: 'final',
    endDate: '2026-12-26',
    startDate: '2026-11-29',
  });
  expect(result.report).toMatchObject({
    previous: { clicks: 14 },
    current: { clicks: 7, ctr: 0.07, position: 3, impressions: 100 },
    stale: false,
  });
  expect(app.change('thing', 'goal', -1).error).toBeTruthy();
  expect(app.change('thing', 'goal', 12).report?.goal).toBe(12);
  expect(open().known('thing').report?.goal).toBe(12);
  expect(app.change('thing', 'goal', null).report?.goal).toBeNull();
  expect(JSON.stringify(result)).not.toContain('sealed');
  expect(fs.readFileSync(path.join(folder, 'pulse.json'), 'utf8')).not.toMatch(
    /PRIVATE KEY|test-access|gserviceaccount/,
  );
  expect(app.change('thing', 'disconnect').report).toBeNull();
  expect(open().known('thing')).toEqual({ report: null, error: null });
});
it('refreshes daily, backs off after failure and recovers without losing the goal', async () => {
  const { app, connect, send, advance } = setup();
  await app.refresh('thing', connect);
  app.change('thing', 'goal', 10);
  const run = () => app.refresh('thing', undefined, true);
  await run();
  expect(send).toHaveBeenCalledTimes(4);
  advance(24);
  send.mockRejectedValueOnce(new Error('sensitive'));
  expect(JSON.stringify(await run())).not.toContain('sensitive');
  expect(app.known('thing').report).toMatchObject({
    issue: expect.any(String),
    current: { clicks: 7 },
  });
  await run();
  expect(send).toHaveBeenCalledTimes(5);
  advance(1);
  expect((await run()).report).toMatchObject({ goal: 10, issue: null });
  advance(60);
  expect(app.known('thing').report?.stale).toBe(true);
});
it('distinguishes omitted dates and empty results from zero', async () => {
  const { app, connect, send } = setup();
  send
    .mockResolvedValueOnce(Response.json({ access_token: 'test' }))
    .mockResolvedValueOnce(Response.json({ rows: rows.slice(0, 12).concat(rows[13]!) }));
  expect((await app.refresh('thing', connect)).report).toMatchObject({
    current: null,
    previous: { clicks: 14 },
  });
  send
    .mockResolvedValueOnce(Response.json({ access_token: 'test' }))
    .mockResolvedValueOnce(Response.json({ responseAggregationType: 'byProperty' }));
  expect((await app.refresh('thing')).report).toMatchObject({
    latest: null,
    current: null,
    previous: null,
  });
});
it('does not connect on cancel, a link, unsafe TLS or unavailable encryption', async () => {
  const { app, file, connect, send, vault } = setup();
  expect(await app.refresh('thing', { property, pick: async () => null })).toEqual({
    report: null,
    error: null,
  });
  fs.symlinkSync(file, file + '.link');
  expect(
    (await app.refresh('thing', { property, pick: async () => file + '.link' })).error,
  ).toBeTruthy();
  vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '0');
  expect((await app.refresh('thing', connect)).error).toBeTruthy();
  vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '1');
  vault.seal = async () => {
    throw new Error('private');
  };
  expect((await app.refresh('thing', connect)).error).not.toContain('private');
  expect(send).not.toHaveBeenCalled();
});
it('refuses malformed properties and rows, including repeated dates', () => {
  expect(validProperty('https://example.com/sub/')).toBe(true);
  for (const site of [
    'sc-domain:evil/../',
    'http://name@example.org/',
    'file:///path',
    'https://example.com/#token',
  ])
    expect(validProperty(site)).toBe(false);
  expect(pacific(new Date('2026-03-09T06:00:00Z'))).toBe('2026-03-08');
  for (const data of [
    [rows[0], rows[0]],
    [{ ...rows[0], clicks: -1 }],
    [{ ...rows[0], keys: ['2026-12-33'] }],
    {},
  ])
    expect(() => daysOf(data, '2026-12-01', '2026-12-31')).toThrow();
});

it('preserves the last good report when a success response contains unrelated JSON', async () => {
  const { app, connect, send, advance } = setup();
  await app.refresh('thing', connect);
  advance(1);
  send
    .mockResolvedValueOnce(Response.json({ access_token: 'test' }))
    .mockResolvedValueOnce(Response.json({ unexpected: true }));
  expect((await app.refresh('thing')).error).toBeTruthy();
  expect(app.known('thing').report?.current?.clicks).toBe(7);
});

it('blocks a second connection while the native chooser is open and drops a removed project', async () => {
  const { app, folder, connect, send } = setup();
  let finish!: (file: string | null) => void;
  const waiting = new Promise<string | null>((resolve) => {
    finish = resolve;
  });
  const first = app.refresh('thing', { property, pick: () => waiting });
  expect((await app.refresh('thing', connect)).error).toContain('already');
  fs.rmSync(folder, { recursive: true });
  finish(await connect.pick());
  expect((await first).error).toBeTruthy();
  expect(send).not.toHaveBeenCalled();
});

it('ranks on connection, passes only numeric evidence and the matching page to Beacon, and erases the detail on opt-out', async () => {
  const { app, connect, folder, send, open } = setup();
  const root = path.dirname(folder);
  const url = 'https://example.com/prices';
  const term = 'private search words';
  const now = new Date('2026-12-27T12:00:00Z');
  const project = find('thing', root)!;

  send.mockImplementation(async (endpoint, options) => {
    if (endpoint.includes('oauth2')) return Response.json({ access_token: 'test' });
    const body = JSON.parse(String(options.body));
    if (body.dimensions[0] === 'date') return Response.json({ rows });
    const result = {
      clicks: body.endDate === '2026-12-24' ? 2 : 12,
      impressions: 120,
      position: 4,
    };
    if (body.dimensions[0] === 'page')
      return Response.json({ rows: [{ ...result, keys: [url, term] }] });
    return Response.json({ rows: [result] });
  });
  const candidate = (await app.refresh('thing', connect)).report?.focus?.candidate;
  expect((await app.enable('thing', 'true')).error).toBeTruthy();
  expect(candidate?.query).toBe(term);
  expect(open().known('thing').report?.focus?.candidate).toEqual(candidate);
  expect(searchTarget(project, folder, [], now)).toBeUndefined();
  const live = (url: string) =>
    fs.writeFileSync(path.join(folder, 'release.json'), JSON.stringify({ url, on: false }));
  live('https://other.example.com/');
  expect(searchTarget(project, folder, [], now)).toBeUndefined();
  live('https://example.com/');
  const target = searchTarget(project, folder, [], now);
  expect(target).toEqual(candidate);
  const file = path.join(folder, 'pulse.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  saved.focus.history = [
    {
      task: 1,
      added: '2026-10-31T00:00:00Z',
      kind: 'release',
      event: '2026-11-01',
      result: { ...candidate, end: '2026-11-08' },
    },
  ];
  fs.writeFileSync(file, JSON.stringify(saved));
  expect(searchTarget(project, folder, [], now)).toMatchObject({
    previous: { kind: 'release', event: '2026-11-01', clicks: [12, 2] },
  });
  const prompt = brief(
    project,
    { about: 'App', audience: 'Teams', stack: [] },
    [],
    3,
    [],
    now,
    [],
    target,
  );
  expect(prompt).toContain(url);
  expect(prompt).toContain(candidate!.key);
  expect(prompt).not.toContain(term);
  expect(prompt).not.toContain('test-access');
  expect(searchTarget(project, folder, [], new Date('2027-01-15'))).toBeUndefined();
  expect((await app.enable('thing', false)).report?.focus).toBeUndefined();
  expect(fs.readFileSync(path.join(folder, 'pulse.json'), 'utf8')).not.toContain(term);
});

it('keeps overall search results if the optional query breakdown fails', async () => {
  const { app, connect, send } = setup();
  send
    .mockResolvedValueOnce(Response.json({ access_token: 'test' }))
    .mockResolvedValueOnce(Response.json({ rows }))
    .mockRejectedValueOnce(new Error('breakdown unavailable'));
  const report = (await app.refresh('thing', connect)).report;
  expect(report?.focus?.failed).toBe(true);
  expect(report?.current?.clicks).toBe(7);
});

it('includes page totals and only confirmed release comparisons in a publishing review', async () => {
  const { app, connect, folder, send } = setup();
  const project = find('thing', path.dirname(folder))!;
  const url = 'https://example.com/guide';
  const now = new Date('2026-12-27T12:00:00Z');
  fs.writeFileSync(path.join(folder, 'release.json'), JSON.stringify({ url, on: false }));
  const fit = { fits: true, why: 'Present' };
  fs.writeFileSync(
    path.join(folder, 'profile.json'),
    JSON.stringify({
      about: 'Guides',
      audience: 'Readers',
      typeOverride: 'publishing',
      stack: [],
      agents: { board: fit, coder: fit, growth: fit, outreach: fit },
      by: 'claude',
      read: now.toISOString(),
      corrected: true,
    }),
  );
  send.mockImplementation(async (endpoint, options) => {
    if (endpoint.includes('oauth2')) return Response.json({ access_token: 'test' });
    const body = JSON.parse(String(options.body));
    if (body.dimensions[0] === 'date') return Response.json({ rows });
    const totals = {
      clicks: body.endDate === '2026-12-24' ? 4 : 20,
      impressions: 200,
      position: 5,
    };
    return Response.json({
      rows: [
        body.dimensions.length
          ? {
              ...totals,
              keys: body.dimensions.length === 1 ? [url] : [url, 'private search words'],
            }
          : totals,
      ],
    });
  });
  const candidate = (await app.refresh('thing', connect)).report?.focus?.candidate;
  expect(candidate).toBeTruthy();
  const file = path.join(folder, 'pulse.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  const added = '2026-12-05T12:00:00Z',
    at = '2026-12-17T12:00:00Z',
    revision = 'a'.repeat(40);
  saved.focus.history = [
    { task: 1, added, kind: 'release', event: '2026-12-17', result: candidate },
  ];
  fs.writeFileSync(file, JSON.stringify(saved));
  const released = {
    ok: true,
    test: 'held',
    at,
    url,
    commit: revision,
    deployment: { revision, at },
  };
  const tasks = [
    { id: 1, added, agent: 'growth', key: candidate!.key, forged: { ok: true, released } },
  ] as Task[];
  const report = editorialSearch(project, folder, tasks, now);
  expect(report.changes).toMatchObject([
    { page: url, before: { clicks: 20 }, after: { clicks: 4 } },
  ]);
  expect(report.results).toMatchObject([{ task: 1, page: url }]);
  expect(JSON.stringify(report)).not.toContain('private search words');
  released.deployment.revision = 'b'.repeat(40);
  expect(editorialSearch(project, folder, tasks, now).results).toEqual([]);
  expect(editorialSearch(project, folder, tasks, new Date('2027-01-11')).changes).toEqual([]);
  await app.enable('thing', false);
  expect(editorialSearch(project, folder, tasks, now)).toEqual({ changes: [], results: [] });
});

it('defaults new and unconfigured connections to on and remembers an explicit opt-out', async () => {
  const { app, connect, open, send, folder, advance } = setup();
  expect((await app.refresh('thing', connect)).report?.focus).toBeDefined();
  const file = path.join(folder, 'pulse.json');
  const legacy = JSON.parse(fs.readFileSync(file, 'utf8'));
  delete legacy.focus;
  fs.writeFileSync(file, JSON.stringify(legacy));
  expect(open().known('thing').report?.focus).toBeDefined();
  await app.enable('thing', false);
  app.change('thing', 'goal', 50);
  advance(24);
  send.mockClear();
  expect((await open().refresh('thing', undefined, true)).report?.focus).toBeUndefined();
  expect(send).toHaveBeenCalledTimes(2);
  expect(open().known('thing').report?.focus).toBeUndefined();
  expect((await app.enable('thing', true)).report?.focus).toBeDefined();
});
