import { it, expect } from 'vitest';
import type { Draft } from '../../shared/signal';
import { readPublisher, type Answer } from './seo';
import { inspectLink, dueLink, restResources } from './backlinks';

const article = 'https://editor.example.org/review';
const resource = 'https://example.com/guide';
const at = '2026-11-01T00:00:00Z';
const now = () => new Date('2026-11-30T00:00:00Z');
const anchor = '<a href="' + resource + '#steps">Steps</a>';
const check = async (body: string, more: Partial<Answer> = {}) =>
  (
    await inspectLink(
      article,
      resource,
      async () => ({
        status: 200,
        body,
        whole: true,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        ...more,
      }),
      now,
    )
  ).result;

it('checks real anchor destinations, ignoring fragments, comments and inert markup', async () => {
  expect(await check(anchor)).toBe('present');
  expect(await check('<base href="https://example.com/"><a href="guide">Go</a>')).toBe('present');
  expect(
    await check(
      '<!--' +
        anchor +
        '--><script>' +
        anchor +
        '</script><template>' +
        anchor +
        '</template><a href="https://other.example.org/?to=' +
        resource +
        '">X</a>',
    ),
  ).toBe('absent');
  expect(await check('<a href="' + resource + '-wrong">Other</a>')).toBe('absent');
});
it('keeps incomplete, failed, redirected and unsupported responses inconclusive', async () => {
  expect(await check('')).toBe('unknown');
  for (const more of [
    { whole: false },
    { status: 302 },
    { status: 404 },
    { headers: { 'content-type': 'application/json' } },
  ])
    expect(await check(anchor, more)).toBe('unknown');
  expect(
    (
      await inspectLink(
        article,
        resource,
        async () => {
          throw new Error();
        },
        now,
      )
    ).result,
  ).toBe('unknown');
});
it('rejects nonpublic destinations and URLs with tracking before a request', async () => {
  for (const url of [
    'https://127.0.0.1/',
    'https://a.local/',
    'https://[::1]/',
    article + '?track=1',
    'http://editor.example.org/',
  ]) {
    await expect(readPublisher(new URL(url), 'GET', AbortSignal.timeout(1000))).rejects.toThrow();
  }
});
const absent = { at, result: 'absent' } as const;
const draft: Draft = {
  id: 1,
  kind: 'link',
  name: 'Editor',
  site: 'editor.example.org',
  page: article,
  why: 'Guide',
  subject: 'Guide',
  added: at,
  by: 'claude',
  email: 'editor@editor.example.org',
  body: resource,
  resource,
  closed: { as: 'sent', at },
  backlink: { article, before: absent },
};
it('skips unsent and edited pitches, and checks only the latest due interval', () => {
  expect(dueLink(draft, now())).toBe('month');
  expect(dueLink({ ...draft, body: 'Changed' }, now())).toBeUndefined();
  expect(dueLink({ ...draft, closed: { at, as: 'dismissed' } }, now())).toBeUndefined();
  expect(dueLink({ ...draft, closed: undefined }, now())).toBeUndefined();
});
it('rests a page only after two completed misses, with no positive evidence', () => {
  const miss = { ...draft, backlink: { article, before: absent, month: absent } };
  expect(restResources([miss, { ...miss, id: 2 }], now())).toEqual([resource]);
  for (const result of ['unknown', 'present'] as const)
    expect(
      restResources(
        [miss, { ...draft, id: 2, backlink: { article, before: absent, month: { at, result } } }],
        now(),
      ),
    ).toEqual([]);
  expect(restResources([miss, { ...miss, id: 2 }], new Date('2027-04-01'))).toEqual([]);
});
