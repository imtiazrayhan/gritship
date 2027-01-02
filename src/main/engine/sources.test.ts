import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fits, Later, type Job } from './ask';
import type { Get } from './seo';
import { fresh, lookUp, savedSources } from './sources';

const title = 'Write a guide on how to split rent by room size';
const repo = 'https://github.com/owner/thing';
const row = {
  source: 'https://city-office.org/rent',
  passage: 'A room of ten square metres is the smallest one allowed.',
  claim: 'A room needs at least ten square metres.',
  sourceDate: '2026-03-04',
  limits: 'Rooms let after 2020.',
};
const kept = { ...row, checked: '2027-01-02' };

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2027-01-02T10:00:00.000Z'), toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** Stands in for the AI tools, and for the pages of other sites. */
function web(sources: unknown, body = `<p>${row.passage}</p>`) {
  const jobs: Job[] = [];
  const read: string[] = [];
  const get: Get = (url) => {
    read.push(url.href);
    if (url.hostname === 'gone.org') return Promise.reject(new Error('no answer'));
    return Promise.resolve({
      status: 200,
      whole: true,
      headers: { 'content-type': 'text/html; charset=utf-8' },
      body,
    });
  };
  return {
    jobs,
    read,
    io: {
      models: () => Promise.resolve(['gemini-4-neon-medium', 'claude-sonnet-5-6']),
      ask: (job: Job) => {
        jobs.push(job);
        return sources instanceof Error
          ? Promise.reject(sources)
          : Promise.resolve({ value: { sources }, by: 'claude' as const });
      },
      get,
    },
  };
}

describe('lookUp', () => {
  it('asks a job that has the web and no file, with the title of the page alone', async () => {
    const at = web([row]);

    await lookUp(title, repo, at.io);

    expect(at.jobs).toHaveLength(1);
    const job = at.jobs[0]!;
    expect(job.tools).toEqual(['WebSearch', 'WebFetch']);
    expect(job).not.toHaveProperty('cwd');
    expect(job).not.toHaveProperty('edit');
    // agy cannot use the web when it runs unattended.
    expect(job.model).toEqual(['claude-sonnet-5-6']);
    expect(job.prompt).toContain(`<data name="page">\n${title}\n</data>`);
    expect(job.prompt).not.toMatch(/owner|github/i);
    for (const rule of [
      'Use only public HTTPS pages',
      'Do not submit forms or follow action links',
      'at most eight searches',
      'at most eight sources',
      'passage (one exact continuous excerpt',
    ])
      expect(job.prompt).toContain(rule);
    expect(fits(job.schema, { sources: [row] })).toBeNull();
    expect(job.schema.properties?.sources?.maxItems).toBe(8);
  });

  it('keeps a source only when its passage stands on its page now, with the day of that look', async () => {
    const at = web(
      [
        row,
        { ...row, passage: 'A passage that nobody can see on it.' },
        { ...row, source: 'https://localhost/rent' },
        { ...row, source: 'https://city-office.org/rent?from=you' },
        { ...row, source: 'http://city-office.org/rent' },
        { ...row, source: 'https://gone.org/rent' },
        { ...row, claim: '' },
        { ...row, sourceDate: '2027-06-01' },
        'no source',
      ],
      `<p>${row.passage}</p><p hidden>A passage that nobody can see on it.</p>`,
    );

    expect(await lookUp(title, repo, at.io)).toEqual([kept]);
    expect(at.read).toEqual([row.source, row.source, 'https://gone.org/rent']);
  });

  it('takes eight sources at most, and opens no more pages than that', async () => {
    const at = web(Array.from({ length: 12 }, () => row));

    expect(await lookUp(title, repo, at.io)).toHaveLength(8);
    expect(at.read).toHaveLength(8);
  });

  // The words of the title go to a search engine, and nobody can take them back from there.
  it.each([
    [
      'a secret',
      `Write a guide on ${['gh', 'p_', 'q7Zk2Vx9Lm4Rt8Wc1Nb6Hs3Jd5Fg0Pa7Ye2U'].join('')}`,
    ],
    ['the repository', 'Write a guide on Owner/Thing for the team'],
  ])('asks nobody when the title names %s', async (_, secret) => {
    const at = web([row]);

    expect(await lookUp(secret, repo, at.io)).toEqual([]);
    expect(at.jobs).toEqual([]);
  });

  it('finds nothing, and says no more than that, when no model or no internet can look', async () => {
    const at = web([row]);
    const none = [
      { ...at.io, models: () => Promise.resolve(null) },
      { ...at.io, models: () => Promise.resolve(['gemini-4-neon-medium']) },
      { ...at.io, models: () => Promise.reject(new Error('no tool')) },
      web(new Later('The plan is used up.')).io,
      web('nothing').io,
      web([]).io,
    ];

    for (const io of none) expect(await lookUp(title, repo, io)).toEqual([]);
    expect(at.jobs).toEqual([]);
  });
});

describe('savedSources', () => {
  it('reads the file with the same care as the answer of a model', () => {
    expect(savedSources([kept])).toEqual([kept]);
    expect(savedSources([])).toEqual([]);
    expect(savedSources([{ ...kept, sourceDate: '', limits: '', more: 1 }])).toEqual([
      { ...kept, sourceDate: '', limits: '' },
    ]);
    for (const bad of [
      { ...kept, source: 'javascript:alert(1)' },
      { ...kept, source: undefined },
      { ...kept, passage: 'Too short.' },
      { ...kept, claim: 7 },
      { ...kept, checked: 'yesterday' },
      { ...kept, checked: '2026-02-31' },
      { ...row },
      null,
    ])
      expect(savedSources([bad, kept])).toEqual([kept]);
    expect(savedSources('none')).toEqual([]);
    expect(savedSources(Array.from({ length: 9 }, () => kept))).toHaveLength(8);
  });
});

describe('fresh', () => {
  const on = (checked: string) => ({ ...kept, checked });

  it('holds for sources that were looked up in the last 30 days', () => {
    expect(fresh([on('2027-01-02')])).toBe(true);
    expect(fresh([on('2026-12-03')])).toBe(true);
    expect(fresh([on('2026-12-02')])).toBe(false);
    expect(fresh([on('2027-01-02'), on('2026-11-01')])).toBe(false);
    // Nothing was found then, and something can be there now.
    expect(fresh([])).toBe(false);
    expect(fresh(undefined)).toBe(false);
  });
});
