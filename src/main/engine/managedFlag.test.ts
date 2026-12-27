import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PostHogConfig } from '../../shared/outcomes';
import { managedFlag } from './managedFlag';

const config: PostHogConfig = {
  source: 'posthog',
  region: 'eu',
  project: '123',
  visit: '$pageview',
  signup: 'signup',
  activation: 'published',
};
const url = 'https://eu.posthog.com/api/projects/123/feature_flags/';
const key = 'gritship-activation-abcdef0123456789';
const launch = {
  key,
  name: `Managed by GritShip (${key})`,
  active: true,
  filters: {
    groups: [{ properties: [], rollout_percentage: 100 }],
    multivariate: {
      variants: [
        { key: 'control', rollout_percentage: 50 },
        { key: 'variant', rollout_percentage: 50 },
      ],
    },
  },
};
const flag = { ...launch, id: 42, version: 3, archived: false, deleted: false };
const control = { ...flag, active: false };
const variant = {
  ...flag,
  filters: {
    ...flag.filters,
    multivariate: {
      variants: [
        { key: 'control', rollout_percentage: 0 },
        { key: 'variant', rollout_percentage: 100 },
      ],
    },
  },
};
const fetchMock = vi.fn<typeof fetch>();
const reply = (data: unknown) => fetchMock.mockResolvedValueOnce(Response.json(data));
const run = (action: Parameters<typeof managedFlag>[3], id?: number) =>
  managedFlag(config, 'secret', key, action, id);
const body = (index: number) => JSON.parse(String(fetchMock.mock.calls[index]![1]?.body));

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock.mockReset());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('checks read access without needing a flag or writing', async () => {
  reply({ results: [] });
  expect(await managedFlag({ ...config, region: 'us' }, 'secret', '', 'check')).toBe(0);
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
    url.replace('eu.', 'us.') + '?limit=1',
    expect.objectContaining({
      method: 'GET',
      redirect: 'error',
      headers: expect.objectContaining({ Authorization: 'Bearer secret' }),
    }),
  );
});

it('recovers a lost create on retry without a second POST', async () => {
  reply({ results: [] });
  fetchMock.mockRejectedValueOnce(new Error('secret'));
  await expect(run('launch')).rejects.toThrow(/^PostHog flag request failed\.$/);
  expect(fetchMock).toHaveBeenNthCalledWith(
    1,
    url + '?key=' + key + '&limit=2',
    expect.objectContaining({ method: 'GET' }),
  );
  expect(fetchMock).toHaveBeenNthCalledWith(2, url, expect.objectContaining({ method: 'POST' }));
  expect(body(1)).toEqual({ ...launch, active: false });
  reply({ results: [flag] });
  expect(await run('launch')).toBe(42);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it('requires a verified flag in the create response', async () => {
  reply({ results: [] });
  reply(control);
  reply(flag);
  expect(await run('launch')).toBe(42);
  expect(body(2)).toEqual({ active: true, version: 3 });
  reply({ results: [] });
  reply({ ...control, id: 0 });
  await expect(run('launch')).rejects.toThrow();
});

it('recovers control by key, rechecks by ID, and never creates an absent flag', async () => {
  reply({ results: [] });
  expect(await run('control')).toBe(0);
  reply({ results: [flag] });
  reply(flag);
  reply(control);
  expect(await run('control')).toBe(42);
  reply({ results: [control] });
  expect(await run('control')).toBe(42);
  expect(fetchMock.mock.calls.map(([, options]) => options?.method)).toEqual([
    'GET',
    'GET',
    'GET',
    'PATCH',
    'GET',
  ]);
  expect(body(3)).toEqual({ version: 3, active: false });
});

it.each(['control', 'variant'] as const)('applies %s once even if retried', async (action) => {
  const result = action === 'control' ? control : variant;
  reply(flag);
  reply(result);
  reply(result);
  expect(await run(action, 42)).toBe(42);
  expect(await run(action, 42)).toBe(42);
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(fetchMock).toHaveBeenNthCalledWith(
    2,
    url + '42/',
    expect.objectContaining({ method: 'PATCH' }),
  );
  expect(body(1)).toEqual(
    action === 'control' ? { version: 3, active: false } : { version: 3, filters: variant.filters },
  );
});

it('rejects bad settings, keys and IDs locally', async () => {
  for (const id of [undefined, 0, -1, 1.1, Number.MAX_SAFE_INTEGER + 1])
    await expect(run('variant', id)).rejects.toThrow();
  for (const bad of [key + 'a', key.toUpperCase(), key.slice(1), 'unrelated'])
    await expect(managedFlag(config, 'secret', bad, 'launch')).rejects.toThrow();
  await expect(
    managedFlag({ ...config, project: '../' }, 'secret', key, 'launch'),
  ).rejects.toThrow();
  await expect(managedFlag(config, 'bad\ntoken', key, 'control')).rejects.toThrow();
  expect(fetchMock).not.toHaveBeenCalled();
});

it.each([
  { results: [flag, flag] },
  { results: [], next: 'more' },
  { results: [control] },
  { results: [variant] },
  { results: [{ ...flag, name: 'owner' }] },
  { results: [{ ...flag, key: key + '1' }] },
  { count: 1, results: [] },
  {},
])('rejects ambiguous or overridden launches %#', async (page) => {
  reply(page);
  await expect(run('launch')).rejects.toThrow();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it.each([
  { id: 43 },
  { version: null },
  { name: 'owner' },
  { key: 'other' },
  { archived: true },
  { deleted: true },
  { evaluation_contexts: ['web'] },
  { ensure_experience_continuity: true },
  { evaluation_runtime: 'server' },
  { filters: { ...flag.filters, groups: [{ properties: [{}], rollout_percentage: 100 }] } },
  { filters: { ...flag.filters, payloads: { variant: 'changed' } } },
  { filters: { ...flag.filters, groups: [...flag.filters.groups, ...flag.filters.groups] } },
  {
    filters: {
      ...flag.filters,
      multivariate: { variants: flag.filters.multivariate.variants.toReversed() },
    },
  },
])('blocks changes after drift %#', async (change) => {
  reply({ ...flag, ...change });
  await expect(run('control', 42)).rejects.toThrow();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('never reverses an owner shutdown or full rollout, including during recovery', async () => {
  reply(control);
  await expect(run('variant', 42)).rejects.toThrow();
  reply({ results: [flag] });
  reply(variant);
  await expect(run('control')).rejects.toThrow();
  expect(fetchMock.mock.calls.every(([, options]) => options?.method === 'GET')).toBe(true);
});

it('rejects stale patch results and does not retry a conflict', async () => {
  reply(flag);
  reply(flag);
  await expect(run('variant', 42)).rejects.toThrow();
  reply(flag);
  fetchMock.mockResolvedValueOnce(new Response('secret', { status: 409 }));
  await expect(run('control', 42)).rejects.toThrow(/^PostHog flag request failed\.$/);
  expect(fetchMock).toHaveBeenCalledTimes(4);
});

it('recognizes the separately assigned signup key and refuses a different prefix', async () => {
  const signup = key.replace('activation', 'signup');
  reply({ results: [{ ...flag, key: signup, name: 'Managed by GritShip (' + signup + ')' }] });
  expect(await managedFlag(config, 'secret', signup, 'launch')).toBe(42);
  await expect(
    managedFlag(config, 'secret', key.replace('activation', 'other'), 'launch'),
  ).rejects.toThrow('Invalid PostHog flag settings');
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
