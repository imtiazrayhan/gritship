import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SentryConfig } from '../../shared/outcomes';
import { request } from './outcomeRequest';
import { sentry } from './sentry';

vi.mock('./outcomeRequest', () => ({ request: vi.fn() }));
const get = vi.mocked(request);
const config: SentryConfig = {
  source: 'sentry',
  region: 'eu',
  organization: 'our-team',
  project: 'app',
};
const now = new Date('2026-03-09T04:10:00.123Z');
const token = 'sample-token';
const project = {
  id: '9007199254740993',
  slug: 'app',
  organization: { id: '34', slug: 'our-team' },
};
const issue = { id: '1', project, status: 'unresolved', title: 'private' };
const count = (value: unknown) => ({ data: [{ 'count()': value }] });

beforeEach(() => {
  get.mockReset();
});

describe('sentry', () => {
  it('compares adjacent 24-hour windows for the verified project across all environments', async () => {
    get
      .mockResolvedValueOnce(project)
      .mockResolvedValueOnce([issue])
      .mockResolvedValueOnce(count(12))
      .mockResolvedValueOnce(count(0));
    expect(await sentry(config, token, now)).toStrictEqual({
      source: 'sentry',
      current: 12,
      previous: 0,
      unresolved: 1,
    });
    const urls = get.mock.calls.map(([url, options]) => {
      expect(options).toEqual({ headers: { Authorization: 'Bearer sample-token' } });
      expect(url).not.toContain(token);
      const target = new URL(url);
      expect(target.origin).toBe('https://de.sentry.io');
      return target;
    });
    expect(urls.map((url) => url.pathname)).toEqual([
      '/api/0/projects/our-team/app/',
      '/api/0/organizations/our-team/issues/',
      '/api/0/organizations/our-team/events/',
      '/api/0/organizations/our-team/events/',
    ]);
    expect(Object.fromEntries(urls[1]!.searchParams)).toEqual({
      project: project.id,
      query: 'is:unresolved',
      limit: '100',
      groupStatsPeriod: '',
    });
    const fields = { project: project.id, dataset: 'errors', field: 'count()' };
    expect(urls.slice(2).map((url) => Object.fromEntries(url.searchParams))).toEqual([
      { ...fields, start: '2026-03-08T04:10:00.123Z', end: now.toISOString() },
      { ...fields, start: '2026-03-07T04:10:00.123Z', end: '2026-03-08T04:10:00.123Z' },
    ]);
  });

  it.each([
    ['us', 'us.sentry.io'],
    ['global', 'sentry.io'],
  ] as const)('uses the fixed %s host and accepts numeric IDs', async (region, host) => {
    get.mockResolvedValueOnce(project).mockResolvedValueOnce([]).mockResolvedValue(count(0));
    const result = await sentry(
      { ...config, region, organization: '34', project: project.id },
      token,
      now,
    );
    expect(result.unresolved).toBe(0);
    expect(get.mock.calls.map(([url]) => new URL(url).hostname)).toEqual(Array(4).fill(host));
  });

  it('reports a full page as 100+ without fetching a second page', async () => {
    const page = Array.from({ length: 100 }, (_, i) => ({ ...issue, id: String(i + 1) }));
    get.mockResolvedValueOnce(project).mockResolvedValueOnce(page).mockResolvedValue(count(7));
    expect(await sentry(config, token, now)).toEqual({
      source: 'sentry',
      current: 7,
      previous: 7,
      unresolved: 100,
    });
    expect(get).toHaveBeenCalledTimes(4);
  });

  it('rejects invalid settings before sending credentials', async () => {
    for (const invalid of [
      { organization: '..' },
      { project: 'a/b' },
      { project: '-1' },
      { region: 'constructor' },
      { region: 'us.example.org' },
    ]) {
      await expect(sentry({ ...config, ...invalid } as SentryConfig, token, now)).rejects.toThrow();
    }
    await expect(sentry(config, 'abc\r\nX: foo', now)).rejects.toThrow();
    await expect(sentry(config, token, new Date(NaN))).rejects.toThrow();
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    { ...project, slug: 'other' },
    { ...project, id: '-1' },
    { ...project, organization: { id: '34', slug: 'other' } },
  ])('stops when the mapping fails', async (response) => {
    get.mockResolvedValueOnce(response);
    await expect(sentry(config, token, now)).rejects.toThrow('verify');
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('rejects inconsistent or duplicate issues', async () => {
    for (const issues of [
      [issue, issue],
      [{ ...issue, status: 'resolved' }],
      [{ ...issue, project: { id: '42' } }],
      null,
    ]) {
      get.mockResolvedValueOnce(project).mockResolvedValueOnce(issues);
      await expect(sentry(config, token, now)).rejects.toThrow('Invalid Sentry issue');
    }
  });

  it('rejects malformed or ambiguous counts', async () => {
    for (const bad of [
      { data: [] },
      { data: [{}, {}] },
      count(-1),
      count(1.5),
      count('2'),
      count(2 ** 53),
    ]) {
      get
        .mockResolvedValueOnce(project)
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce(count(2))
        .mockResolvedValueOnce(bad);
      await expect(sentry(config, token, now)).rejects.toThrow('Invalid Sentry event count');
    }
  });

  it('keeps response text and credentials out of errors', async () => {
    get.mockRejectedValueOnce(new Error('private ' + token));
    await expect(sentry(config, token, now)).rejects.toThrow(/^Could not read Sentry\.$/);
  });
});
