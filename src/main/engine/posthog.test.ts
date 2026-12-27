import { beforeEach, expect, it, vi } from 'vitest';
import type { PostHogConfig } from '../../shared/outcomes';
import { request } from './outcomeRequest';
import { posthog } from './posthog';

vi.mock('./outcomeRequest', () => ({ request: vi.fn() }));
const send = vi.mocked(request);
const config: PostHogConfig = {
  source: 'posthog',
  region: 'eu',
  project: '123',
  visit: '$pageview',
  signup: 'Signed up',
  activation: 'published',
};
const experiment = {
  flag: 'new-editor',
  control: 'old',
  variant: 'new',
  start: '2026-01-21',
  days: 7,
  minimum: 100,
};
const now = new Date('2026-01-29T00:00:00Z');
const startedAt = Date.UTC(2026, 0, 21, 12, 34, 56) / 1000;
const growth = { ...experiment, startedAt };
const counts = [20, 10, 12, 8, 9, 4, 18, 7, 11, 5, 0, 0];
const query = (index: number) =>
  JSON.parse(send.mock.calls[index]![1]!.body!).query.query as string;
const midnight = (day: number) => `toDateTime(${Date.UTC(2026, 0, day) / 1000})`;

beforeEach(() => {
  send.mockReset().mockResolvedValueOnce({ results: [counts], metadata: 'private' });
});

it('uses full UTC weeks with a day or two weeks of follow-up, counting from each first event', async () => {
  const result = await posthog(config, 'secret', new Date('2026-01-29T23:59:59Z'));
  expect(result).toEqual({
    source: 'posthog',
    current: {
      conversion: { total: 20, success: 10 },
      activation: { total: 12, success: 8 },
      retention: { total: 9, success: 4 },
    },
    previous: {
      conversion: { total: 18, success: 7 },
      activation: { total: 11, success: 5 },
      retention: { total: 0, success: 0 },
    },
  });
  expect(send).toHaveBeenCalledTimes(1);
  const [url, options] = send.mock.calls[0]!;
  expect(url).toBe('https://eu.posthog.com/api/projects/123/query/');
  expect(options.headers).toEqual({
    Authorization: 'Bearer secret',
    'Content-Type': 'application/json',
  });
  expect(options.body).not.toContain('secret');
  expect(JSON.parse(options.body!).query.kind).toBe('HogQLQuery');
  const sql = query(0);
  expect(sql).toContain('GROUP BY person_id');
  for (const [start, end] of [
    [21, 28],
    [14, 21],
    [8, 15],
    [1, 8],
  ] as const) {
    expect(sql).toContain(`timestamp >= ${midnight(start)} AND timestamp < ${midnight(end)}`);
  }
  expect(sql).toContain("minIf(timestamp, event = '$pageview'");
  expect(sql).toContain("groupArrayIf(timestamp, event = 'Signed up')");
  expect(sql).toContain('t >= current_visit AND t < addSeconds(current_visit, 86400)');
  expect(sql).toContain('t >= current_signup AND t < addSeconds(current_signup, 86400)');
  expect(sql).toContain(
    't >= addSeconds(current_return, 604800) AND t < addSeconds(current_return, 1209600)',
  );
});

it('counts each single-arm person once, including follow-up past the final exposure day', async () => {
  send.mockResolvedValueOnce({ results: [[10, 3, 1, 12, 5, 2]] });
  const result = await posthog({ ...config, region: 'us', experiment }, 'secret', now);
  expect(result.experiment).toEqual({
    control: { exposed: 10, converted: 3, errors: 1 },
    variant: { exposed: 12, converted: 5, errors: 2 },
    complete: true,
  });
  expect(send.mock.calls[1]![0]).toBe('https://us.posthog.com/api/projects/123/query/');
  const sql = query(1);
  expect(sql).toContain(
    "event = '$feature_flag_called' AND properties.$feature_flag = 'new-editor'",
  );
  expect(sql).toContain('properties.$feature_flag_response');
  expect(sql).toContain('minIf(timestamp,');
  expect(sql).toContain(`timestamp < ${midnight(28)}`);
  expect(sql).toContain(`timestamp < ${midnight(29)}`);
  expect(sql).toContain('groupUniqArrayIf');
  expect(sql).toContain('length(arms) = 1');
  expect(sql).toContain("has(arms, 'old')");
  expect(sql).toContain("has(arms, 'new')");
  expect(sql).toContain("groupArrayIf(timestamp, event = 'published')");
  expect(sql).toContain("groupArrayIf(timestamp, event = '$exception')");
  expect(sql).toContain('GROUP BY person_id');
  expect(sql).toContain('t >= exposure AND t < addSeconds(exposure, 86400)');
});

it('excludes immature exposures while still checking later crossover', async () => {
  send.mockResolvedValueOnce({ results: [[1, 0, 0, 0, 0, 0]] });
  const result = await posthog(
    { ...config, experiment },
    'secret',
    new Date('2026-01-27T12:00:00Z'),
  );
  expect(result.experiment?.complete).toBe(false);
  expect(query(1)).toContain(`exposure <= toDateTime(${Date.UTC(2026, 0, 26, 12) / 1000})`);
  expect(query(1)).toContain(`timestamp < toDateTime(${Date.UTC(2026, 0, 27, 12) / 1000})`);
});

it('measures signups from launch and includes recent exposures in the same safety query', async () => {
  send.mockResolvedValueOnce({ results: [[10, 3, 1, 12, 5, 2, 4, 11, 2, 15, 2]] });
  const result = await posthog(
    { ...config, experiment: { ...growth, metric: 'conversion' } },
    'secret',
    now,
  );
  expect(result.experiment).toEqual({
    control: { exposed: 10, converted: 3, errors: 1 },
    variant: { exposed: 12, converted: 5, errors: 2 },
    complete: false,
    safety: {
      invalid: 4,
      control: { exposed: 11, errors: 2 },
      variant: { exposed: 15, errors: 2 },
    },
  });
  expect(send).toHaveBeenCalledTimes(2);
  const sql = query(1);
  expect(sql).toContain(`timestamp >= toDateTime(${startedAt}) AND timestamp < ${midnight(29)}`);
  expect(sql).toContain(`timestamp < toDateTime(${startedAt + 7 * 86400})`);
  expect(sql).toContain("groupArrayIf(timestamp, event = 'Signed up')");
  expect(sql).not.toContain('published');
  expect(sql).toContain('GROUP BY person_id');
  expect(sql).toContain(
    "countIf(length(arms) > 1 OR (length(arms) = 1 AND NOT has(arms, 'old') AND NOT has(arms, 'new')))",
  );
  for (const arm of ['old', 'new']) {
    const assigned = `length(arms) = 1 AND has(arms, '${arm}')`;
    expect(sql).toContain(`countIf(${assigned} AND exposure <= ${midnight(28)})`);
    expect(sql).toContain(`countIf(${assigned})`);
    expect(sql).toContain(
      `countIf(${assigned} AND arrayExists(t -> t >= exposure AND t < addSeconds(exposure, 86400), exceptions))`,
    );
  }
  expect(sql.match(/exposure <=/g)).toHaveLength(6);
});

it('defaults to activation and completes exactly a day after enrollment closes', async () => {
  send.mockResolvedValueOnce({ results: [[1, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0]] });
  const end = new Date((startedAt + 8 * 86400) * 1000);
  const result = await posthog({ ...config, experiment: growth }, 'secret', end);
  expect(result.experiment?.complete).toBe(true);
  expect(query(1)).toContain("groupArrayIf(timestamp, event = 'published')");
});

it('rejects extra exposures after all follow-up windows have closed', async () => {
  send.mockResolvedValueOnce({ results: [[1, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0]] });
  const end = new Date((startedAt + 8 * 86400) * 1000);
  await expect(posthog({ ...config, experiment: growth }, 'secret', end)).rejects.toThrow(
    'Invalid PostHog response',
  );
});

it.for([[], [-1, 2, 1, 2, 1], [0, 2, 3, 2, 1], [0, 1, 1, 2, 1], [0, 2, 1, 3, 0], [0, 2, 1, 3, 3]])(
  'rejects missing or inconsistent safety counts %#',
  async (safety) => {
    send.mockResolvedValueOnce({ results: [[2, 0, 1, 2, 0, 1, ...safety]] });
    await expect(posthog({ ...config, experiment: growth }, 'secret', now)).rejects.toThrow(
      'Invalid PostHog response',
    );
  },
);

it.each([
  { region: 'other' },
  { project: '123/../456' },
  { visit: "x' OR 1=1" },
  { activation: 'a\\b' },
  { signup: '' },
  { signup: config.activation },
  { visit: 'a/b' },
  ...[
    { start: '2026-02-30' },
    { start: '2200-01-01' },
    { days: 1.5 },
    { days: 91 },
    { minimum: 99 },
    { minimum: 0 },
    { control: 'new' },
    { flag: "a'" },
    { variant: "b'" },
  ].map((change) => ({ experiment: { ...experiment, ...change } })),
])('rejects unsafe settings before any request (%j)', async (change) => {
  await expect(posthog({ ...config, ...change } as PostHogConfig, 'secret', now)).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});

it('rejects header injection', async () => {
  await expect(posthog(config, 'secret\r\nX: y', now)).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});

it('rejects an invalid clock before sending a query', async () => {
  await expect(posthog(config, 'secret', new Date(NaN))).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});

it.for([
  null,
  [],
  [counts, counts],
  [[1]],
  ...[-1, 1.2, 'private', Number.MAX_SAFE_INTEGER + 1, 0].map((n) => [[n, ...counts.slice(1)]]),
])('rejects malformed or impossible totals %#', async (results) => {
  send.mockReset().mockResolvedValue({ results });
  await expect(posthog(config, 'secret', now)).rejects.toThrow('Invalid PostHog response');
});

it('rejects more affected people than exposed people', async () => {
  send.mockResolvedValueOnce({ results: [[1, 0, 2, 0, 0, 0]] });
  await expect(posthog({ ...config, experiment }, 'secret', now)).rejects.toThrow(
    'Invalid PostHog response',
  );
});

it('does not pass through provider errors', async () => {
  send.mockReset().mockRejectedValue(new Error('private'));
  await expect(posthog(config, 'secret', now)).rejects.toThrow('PostHog request failed');
});
