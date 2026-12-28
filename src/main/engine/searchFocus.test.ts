import { it, expect, vi } from 'vitest';
import type { Task, Released } from '../../shared/board';
import { focusOf, followSearch, pageChanges } from './searchFocus';
import type { Query } from './searchConsole';

const property = 'sc-domain:example.com';
const page = 'https://example.com/prices';
const before = { clicks: 15, impressions: 200, position: 5 };
const after = { clicks: 4, impressions: 200, position: 6 };
const fresh = { candidate: null, observation: null, failed: false };
const end = '2026-12-14';
const sample: Query = async (start, last, dimensions, filters) => {
  const counts = last <= end && start <= '2026-12-07' ? before : after;
  if (dimensions.length)
    return [
      { keys: [page, 'term'], ...counts },
      { keys: [page, 'small'], ...counts, impressions: 50 },
      { keys: [page, 'less urgent'], ...counts, clicks: counts === before ? 9 : 5 },
      {
        keys: ['https://example.com.evil.com/', 'wrong host'],
        ...counts,
        clicks: counts === before ? 50 : 0,
      },
      { keys: [page + '?secret=value', 'unsafe'], ...counts, clicks: counts === before ? 50 : 0 },
    ];
  return [filters?.length === 2 ? counts : { ...counts, impressions: 1000 }];
};
const choose = () => followSearch(property, sample, end, fresh, []);
it('compares only significant page movements on the exact site, without inferring zeros', async () => {
  const changes = await pageChanges(
    property,
    async (_, last, dimensions) => {
      expect(dimensions).toEqual(['page']);
      const row = last === end ? after : before;
      return [
        { keys: [page], ...row },
        { keys: [page + '/quiet'], ...before },
        { keys: [page + '/small'], ...row, impressions: 50 },
        { keys: ['https://sample.example.com/'], ...row },
        { keys: [page + '?key=hidden'], ...row },
        ...(last === end ? [{ keys: [page + '/new'], ...row }] : []),
      ];
    },
    end,
    'example.com',
  );
  expect(changes).toEqual([{ page, end, before, after }]);
  expect(focusOf(property, { ...fresh, pages: changes })?.pages).toEqual(changes);
  expect(() =>
    focusOf(property, { ...fresh, pages: [{ ...changes[0], page: 'https://wrong.com/' }] }),
  ).toThrow();
});
const day = '2026-12-15T23:00:00Z';
const work = (key: string, release?: Released): Task => ({
  id: 4,
  key,
  title: 'Prices',
  agent: 'growth',
  added: '2026-12-14T10:00:00Z',
  priority: 'p2',
  auto: true,
  by: 'claude',
  kind: 'content',
  evidence: page,
  why: '',
  todo: '',
  done: '',
  forged: {
    ok: true,
    worker: 'beacon',
    by: 'claude',
    at: day,
    branch: 'test',
    folder: 'task',
    files: [],
    more: 0,
    ...(release
      ? { released: release }
      : { opened: { ok: true, number: 2, at: day, end: { as: 'merged', at: day } } }),
  },
});
const release: Released = {
  ok: true,
  commit: 'a'.repeat(40),
  base: 'main',
  at: day,
  url: 'https://example.com/',
  test: 'held',
};

it('compares matching pairs and ranks the largest click gap among supported terms', async () => {
  const focus = await choose();
  expect(focus.candidate).toMatchObject({
    page,
    query: 'term',
    before,
    after,
    pageAfter: { impressions: 1000 },
  });
  expect(focusOf(property, JSON.parse(JSON.stringify(focus)))).toEqual(focus);
  expect(() =>
    focusOf(property, { ...focus, candidate: { ...focus.candidate, key: 'wrong' } }),
  ).toThrow();
  expect((await followSearch(property, async () => [], end, fresh, [])).candidate).toBeNull();
});
it.each(['merge', 'release'])(
  'waits for the complete week after a %s and excludes the day of the change',
  async (kind) => {
    const focus = await choose();
    const task = work(focus.candidate!.key, kind === 'release' ? release : undefined);
    const query = vi.fn(sample);
    const waiting = await followSearch(property, query, '2026-12-21', focus, [task]);
    expect(query).not.toHaveBeenCalled();
    expect(waiting.observation).toMatchObject({ task: 4, kind, event: '2026-12-15', result: null });
    const measured = await followSearch(property, query, '2026-12-22', waiting, [task]);
    expect(measured.observation?.result?.end).toBe('2026-12-22');
    expect(query.mock.calls.slice(0, 2).map((call) => call.slice(0, 2))).toEqual([
      ['2026-12-08', '2026-12-14'],
      ['2026-12-16', '2026-12-22'],
    ]);
    expect(query.mock.calls[0]![3]).toEqual([
      { dimension: 'page', expression: page },
      { dimension: 'query', expression: 'term' },
    ]);
    expect(measured.candidate?.key).not.toBe(task.key);
  },
);
it('skips pages outside the configured host even within a domain property', async () => {
  expect(
    (await followSearch(property, sample, end, fresh, [], 'news.example.com')).candidate,
  ).toBeNull();
});

it('does not report a failed release as a result', async () => {
  const focus = await choose();
  const task = work(focus.candidate!.key, { ...release, test: 'broke' });
  expect(
    (await followSearch(property, sample, '2026-12-22', focus, [task])).observation,
  ).toBeNull();
});
it('keeps the candidate during a live watch', async () => {
  const focus = await choose();
  const task = work(focus.candidate!.key, { ...release, test: null });
  expect((await followSearch(property, sample, '2026-12-15', focus, [task])).candidate).toEqual(
    focus.candidate,
  );
});
it('leaves suppressed query rows inconclusive instead of inventing zero clicks', async () => {
  const focus = await choose();
  const task = work(focus.candidate!.key);
  const missing = await followSearch(property, async () => [], '2026-12-22', focus, [task]);
  expect(missing.observation?.result).toBeNull();
  expect(missing.candidate).toEqual(focus.candidate);
});

const guide = 'https://example.com/guide';
it('breaks ties in favor of a fresh page after a measured decline, without penalizing merges or stale data', async () => {
  const result = (await choose()).candidate!;
  const tied: Query = async (_start, last, dims) => {
    const counts = last === end ? after : before;
    return dims.length
      ? [page, guide].map((url) => ({ keys: [url, 'new term'], ...counts }))
      : [counts];
  };
  const next = async (kind: 'release' | 'merge', event = '2026-11-01') => {
    const history = [
      { task: 1, added: '2026-09-01', kind, event, result: { ...result, end: '2026-11-08' } },
    ];
    return (await followSearch(property, tied, end, { ...fresh, history }, [])).candidate?.page;
  };
  expect(await next('release')).toBe(guide);
  expect(await next('merge')).toBe(page);
  expect(await next('release', '2026-09-01')).toBe(page);
});
function trend(first: number, second: number, pageSecond = second): Query {
  return async (_, last, dims, filters) => {
    const old = last <= '2026-12-07';
    const clicks = old ? first : filters?.length === 1 ? pageSecond : second;
    return [
      {
        keys: dims.length ? [guide, 'guide term'] : [],
        clicks,
        impressions: old ? 200 : 400,
        position: 5,
      },
    ];
  };
}

it('expands only when page and term both grow and rechecks the exact totals', async () => {
  const growth = await followSearch(property, trend(5, 15), end, fresh, []);
  expect(growth.candidate?.key).toMatch(/-expand$/);
  expect(focusOf(property, growth)).toEqual(growth);
  expect((await followSearch(property, trend(5, 15, 4), end, fresh, [])).candidate).toBeNull();
});

it('finds a decline even at steady CTR when both page and term lose clicks', async () => {
  const falling: Query = async (...args) =>
    (await trend(20, 10)(...args)).map((row) => ({
      ...(row as object),
      impressions: args[1] === end ? 100 : 200,
    }));
  expect((await followSearch(property, falling, end, fresh, [])).candidate?.page).toBe(guide);
});

it('discovers another page while waiting and remembers completed comparisons across refreshes', async () => {
  const focus = await choose();
  const task = work(focus.candidate!.key, release);
  const next = await followSearch(property, trend(5, 15), end, focus, [task], 'example.com');
  expect(next.candidate?.page).toBe(guide);
  const saved = focusOf(property, JSON.parse(JSON.stringify(next)))!;
  const measured = await followSearch(property, sample, '2026-12-22', saved, [task], 'example.com');
  expect(measured.observation?.result?.page).toBe(page);
  expect(measured.candidate).toBeNull();
  const again = await followSearch(property, sample, '2026-12-23', measured, [task], 'example.com');
  expect(again.history?.map((item) => item.task)).toEqual([task.id]);
  expect(focusOf(property, again)).toEqual(again);
  expect(() =>
    focusOf(property, { ...again, history: [{ ...again.observation, task: -1 }] }),
  ).toThrow();
});

it('ignores a live check that ran no tests', async () => {
  const focus = await choose();
  const task = work(focus.candidate!.key, {
    ...release,
    trial: {
      script: 'test',
      end: {
        ran: true,
        at: day,
        left: [],
        steps: [{ name: 'test', ok: true, secs: 1, out: null, empty: true }],
      },
    },
  });
  expect(
    (await followSearch(property, sample, '2026-12-22', focus, [task])).observation,
  ).toBeNull();
});

it('allows a different expansion key on the same page only after the cooling period', async () => {
  const focus = await choose();
  const task = work(focus.candidate!.key, release);
  const measured = await followSearch(property, sample, '2026-12-22', focus, [task], 'example.com');
  const review = (last: string) =>
    followSearch(
      property,
      async (_, to, dims) => [
        {
          keys: dims.length ? [page, 'term'] : [],
          clicks: to === last ? 30 : 15,
          impressions: 200,
          position: 5,
        },
      ],
      last,
      measured,
      [task],
      'example.com',
    );
  expect((await review('2027-01-11')).candidate).toBeNull();
  expect((await review('2027-01-12')).candidate?.key).toBe(task.key + '-expand');
});

it('stops tracking a failed release and clears its pending reading', async () => {
  const focus = await choose();
  const waiting = await followSearch(property, sample, '2026-12-18', focus, [
    work(focus.candidate!.key, release),
  ]);
  const stopped = await followSearch(property, sample, '2026-12-22', waiting, [
    work(focus.candidate!.key, { ...release, test: 'broke' }),
  ]);
  expect(stopped.observation).toBeNull();
  expect(stopped.pending).toBeUndefined();
});
