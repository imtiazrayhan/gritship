import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi, afterEach } from 'vitest';
import type { Task } from '../../shared/board';
import type { Journey } from '../../shared/journey';
import { browserChecks, releasedSince } from './browserChecks';
import { publicPage, allowedRequest, browserGuidance, fileOf } from './journey';

const url = 'https://example.com/';
const name = 'example.com';
const page = { blank: false, overflow: false, fields: 0, forms: 0, unnamed: 0, unreachable: 0 };
const good: Journey = {
  home: { ok: true, desktop: page, mobile: { ...page, overflow: true } },
  next: { route: 'pricing', visit: { ok: false, why: 'status', status: 404 } },
};
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});
function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-'));
  roots.push(root);
  const folder = path.join(root, name);
  fs.mkdirSync(folder);
  const project = { name, site: url, repo: null, folder };
  const save = (site: string) =>
    fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify({ ...project, site }));
  save(url);
  const browse = vi.fn(async (): Promise<Journey> => ({ home: good.home }));
  let now = Date.now();
  const checks = browserChecks(browse, root, () => now);
  return {
    checks,
    browse,
    save,
    project,
    folder,
    advance: (hours: number) => (now += hours * 3600000),
  };
}

it('allows only the chosen public HTTPS page and same-origin static GETs', () => {
  expect(publicPage(url)).toBe(true);
  for (const bad of [
    'http://example.com/',
    url + '?token',
    url + 'logout',
    'https://a.internal/',
    'https://127.0.0.1/',
    'https://a.com:8888/',
    'https://test@a.com/',
  ])
    expect(publicPage(bad)).toBe(false);
  const allow = (to: string, resourceType = 'mainFrame', method = 'GET') =>
    allowedRequest(url + 'pricing', { url: to, resourceType, method });
  expect(allow(url + 'pricing/')).toBe(true);
  expect(allow(url + 'image', 'image')).toBe(true);
  expect(allow(url + 'pricing', 'mainFrame', 'POST')).toBe(false);
  expect(allow(url + 'pricing?')).toBe(false);
  expect(allow('https://elsewhere.test/image', 'image')).toBe(false);
  expect(allow(url + 'secret', 'xhr')).toBe(false);
  expect(allow(url + 'other')).toBe(false);
});
it('defaults on, coalesces overlapping runs, and compares only the same site', async () => {
  const { checks, browse, save, advance } = setup();
  expect(checks.known(name)).toMatchObject({ enabled: true, available: true });
  const first = checks.scheduled(name);
  expect(checks.known(name).busy).toBe(true);
  await Promise.all([first, checks.run(name)]);
  advance(23);
  await checks.scheduled(name);
  expect(browse).toHaveBeenCalledTimes(1);
  advance(1);
  expect((await checks.scheduled(name)).previous?.result.home).toEqual(good.home);
  expect(browse).toHaveBeenCalledTimes(2);
  save(url + 'other');
  expect(checks.known(name).latest).toBeUndefined();
  await checks.run('../bad');
  expect(browse).toHaveBeenCalledTimes(2);
});
it('honors a persistent off switch and drops a pending result', async () => {
  const { checks, browse, project, folder } = setup();
  const pending = checks.run(name);
  await Promise.resolve();
  expect(checks.turn(name, false).enabled).toBe(false);
  await pending;
  await checks.run(name);
  await checks.scheduled(name);
  expect(browse).toHaveBeenCalledTimes(1);
  expect(browserGuidance(project, folder)).toBe('');
  expect(checks.known(name).latest).toBeUndefined();
  checks.turn(name, true);
  await checks.run(name);
  expect(browse).toHaveBeenCalledTimes(2);
});
it('retries incomplete checks hourly and gives Radar only fresh validated hints', async () => {
  const { checks, browse, project, folder, advance } = setup();
  browse.mockResolvedValueOnce(good);
  await checks.scheduled(name);
  await checks.scheduled(name);
  expect(browse).toHaveBeenCalledTimes(1);
  const now = advance(1);
  expect(browserGuidance(project, folder, now)).toContain('/pricing HTTP 404');
  expect(browserGuidance(project, folder, now)).toContain('mobile');
  expect(browserGuidance(project, folder, now + 36 * 3600000)).toBe('');
  await checks.scheduled(name);
  expect(browse).toHaveBeenCalledTimes(2);
  const file = fileOf(folder);
  const text = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, text.replace('"overflow": true', '"overflow": "instructions"'));
  expect(checks.known(name).latest).toBeUndefined();
  fs.writeFileSync(file, '{');
  expect(checks.known(name).enabled).toBe(false);
});
it('only rechecks newer held releases with completed passing trials', () => {
  const at = new Date().toISOString();
  const now = Date.parse(at);
  const task = (extra: object) =>
    ({
      id: 42,
      forged: { ok: true, released: { ok: true, url, at, test: 'held', ...extra } },
    }) as Task;
  expect(releasedSince([task({})], url, 0, now)).toBe(42);
  expect(releasedSince([task({})], url, now, now)).toBeUndefined();
  for (const extra of [
    { test: 'broke' },
    { url: url + 'other' },
    { undo: {} },
    { trial: { end: null } },
    { trial: { end: { ran: true, steps: [{ ok: false }] } } },
  ])
    expect(releasedSince([task(extra)], url, 0, now)).toBeUndefined();
});
