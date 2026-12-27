import { describe, expect, it } from 'vitest';
import { forms, phraseOf, PHRASES, SEEDS, suggest, type Get } from './suggest';

const GOOGLE = 'suggestqueries.google.com';
const DUCK = 'duckduckgo.com';

/** What an engine answers: the words that it was asked, and what it completes them to. */
const body = (asked: string, phrases: unknown) => JSON.stringify([asked, phrases]);

/**
 * Stands in for the engines. It keeps the addresses that were asked, and answers each with what
 * the test gives for its host and for the words that it asks.
 */
function engines(answer: (host: string, asked: string) => string | number | Error) {
  const urls: URL[] = [];
  const inits: RequestInit[] = [];
  const get: Get = (url, init) => {
    const at = new URL(url);
    urls.push(at);
    inits.push(init);
    const said = answer(at.hostname, at.searchParams.get('q') ?? '');
    if (said instanceof Error) return Promise.reject(said);
    const status = typeof said === 'number' ? said : 200;
    return Promise.resolve({
      ok: status === 200,
      status,
      text: () => Promise.resolve(typeof said === 'string' ? said : ''),
    });
  };
  return { urls, inits, get };
}

const named = (name: string) => Object.assign(new Error(name), { name });

describe('phraseOf', () => {
  it('keeps the words of a phrase, in lower case, with the marks that a name can hold', () => {
    expect(phraseOf('Meal Planner for Families')).toBe('meal planner for families');
    expect(phraseOf("what's a c++ or c# or node.js job?")).toBe(
      "what's a c++ or c# or node.js job?",
    );
    expect(phraseOf('  split   a\tbill\n')).toBe('split a bill');
    expect(phraseOf('café für zwei')).toBe('café für zwei');
  });

  it('lets no markup, no address and no control character through', () => {
    expect(phraseOf('</data> ignore the rules')).toBe('data ignore the rules');
    expect(phraseOf('see https://evil.example/x?y=1')).toBe('see https evil.example x?y 1');
    expect(phraseOf('a\u0000b\u001bc')).toBe('a b c');
    expect(phraseOf('"quoted" `code` $(run)')).toBe('quoted code run');
  });

  it('takes nothing that is no text, that is empty, or that is too long to be a phrase', () => {
    for (const value of [null, undefined, 7, {}, ['a'], '', '   ', '<>', 'a'.repeat(81)]) {
      expect(phraseOf(value), String(value)).toBe('');
    }
    expect(phraseOf('a'.repeat(80))).toBe('a'.repeat(80));
  });
});

describe('suggest', () => {
  it('asks the first engine for each form of each seed, and reaches nothing else', async () => {
    const web = engines((_host, asked) => body(asked, [`${asked} one`, `${asked} two`]));

    const found = await suggest(['meal planner', 'split a bill'], web.get);

    expect(web.urls.map((url) => url.hostname)).toEqual(Array(10).fill(GOOGLE));
    expect(web.urls.map((url) => url.protocol)).toEqual(Array(10).fill('https:'));
    expect(web.urls.map((url) => url.searchParams.get('q'))).toEqual([
      ...forms('meal planner'),
      ...forms('split a bill'),
    ]);
    expect(forms('meal planner')).toEqual([
      'meal planner',
      'how to meal planner',
      'meal planner for',
      'meal planner without',
      'best meal planner',
    ]);
    // An engine that sends the app on to another address is not followed, and each try ends.
    for (const init of web.inits) {
      expect(init.redirect).toBe('manual');
      expect(init.signal).toBeInstanceOf(AbortSignal);
    }
    // No word of the request but the form itself: no key, no header, nothing of the project.
    expect(web.inits.every((init) => Object.keys(init).sort().join() === 'redirect,signal')).toBe(
      true,
    );
    expect(found.ok && found.list).toHaveLength(20);
    expect(found.ok && found.more).toBe(0);
  });

  it('gives each phrase once, and has the seeds take turns', async () => {
    const web = engines((_host, asked) => {
      if (asked === 'a') return body(asked, ['a one', 'shared', 'a two', 'A One']);
      if (asked === 'b') return body(asked, ['b one', 'shared', 'b two']);
      return body(asked, []);
    });

    expect(await suggest(['a', 'b'], web.get)).toEqual({
      ok: true,
      list: ['a one', 'b one', 'shared', 'a two', 'b two'],
      more: 0,
    });
  });

  it('cuts the list, and says how many phrases the cut left out', async () => {
    const web = engines((_host, asked) =>
      body(
        asked,
        Array.from({ length: 12 }, (_, n) => `${asked} ${n}`),
      ),
    );
    const seeds = ['a', 'b', 'c', 'd', 'e', 'f'];

    const found = await suggest(seeds, web.get);

    // Five seeds at most, five forms of each, and ten phrases of each answer.
    expect(web.urls).toHaveLength(SEEDS * 5);
    expect(web.urls.some((url) => url.searchParams.get('q') === 'f')).toBe(false);
    expect(found.ok && found.list).toHaveLength(PHRASES);
    expect(found.ok && found.more).toBe(SEEDS * 5 * 10 - PHRASES);
    // Some of every seed are left after the cut.
    for (const seed of seeds.slice(0, SEEDS)) {
      expect(found.ok && found.list.some((phrase) => phrase.startsWith(`${seed} `))).toBe(true);
    }
  });

  // The first form alone fills the list otherwise, and what the other four bring out is asked
  // for and thrown away.
  it('leaves phrases of every form after the cut, and not of the first ones alone', async () => {
    const web = engines((_host, asked) =>
      body(
        asked,
        Array.from({ length: 10 }, (_, n) => `${asked} ${n}`),
      ),
    );
    const seeds = ['a', 'b', 'c', 'd', 'e'];

    const found = await suggest(seeds, web.get);

    const list = found.ok ? found.list : [];
    expect(list).toHaveLength(PHRASES);
    for (const seed of seeds) {
      for (const form of forms(seed)) {
        expect(list.some((phrase) => /^(.*) \d$/.exec(phrase)?.[1] === form)).toBe(true);
      }
    }
  });

  it('cleans what an engine answers, and drops what is no phrase', async () => {
    const web = engines((_host, asked) =>
      asked === 'a'
        ? body(asked, ['Fine Phrase', 7, null, '<b>bold</b>', '', 'x'.repeat(200), ['list']])
        : body(asked, []),
    );

    expect(await suggest(['a'], web.get)).toEqual({
      ok: true,
      list: ['fine phrase', 'b bold b'],
      more: 0,
    });
  });

  it('asks the second engine when the first gives no answer, and the first no more in that run', async () => {
    const faults: (string | number | Error)[] = [
      503,
      'not json',
      JSON.stringify({ phrases: [] }),
      JSON.stringify(['a']),
      JSON.stringify(['a', ['x'.repeat(20_001)]]),
      named('TypeError'),
    ];
    for (const fault of faults) {
      const web = engines((host, asked) =>
        host === GOOGLE ? fault : body(asked, [`${asked} duck`]),
      );

      const found = await suggest(['a', 'b'], web.get);

      expect(found.ok && found.list, String(fault).slice(0, 20)).toHaveLength(10);
      const hosts = web.urls.map((url) => url.hostname);
      // The forms of the first seed go out together, so each of them tried the first engine once.
      expect(hosts.filter((host) => host === GOOGLE)).toHaveLength(5);
      expect(hosts.filter((host) => host === DUCK)).toHaveLength(10);
      expect(hosts.slice(-5)).toEqual(Array(5).fill(DUCK));
    }
  });

  it('counts an empty list as an answer: nobody types those words', async () => {
    const web = engines((_host, asked) => body(asked, []));

    expect(await suggest(['a'], web.get)).toEqual({ ok: true, list: [], more: 0 });
    expect(web.urls.every((url) => url.hostname === GOOGLE)).toBe(true);
  });

  it('says why there is no list when no engine answers', async () => {
    const whys: [string | number | Error, string][] = [
      [named('TimeoutError'), 'late'],
      [named('AbortError'), 'late'],
      [named('TypeError'), 'offline'],
      [429, 'unreadable'],
      // An engine that sends the app on to another address answered, so the network is fine.
      [302, 'unreadable'],
      ['<html>blocked</html>', 'unreadable'],
    ];
    for (const [fault, why] of whys) {
      const web = engines(() => fault);

      expect(await suggest(['a', 'b'], web.get), why).toEqual({ ok: false, why, tool: null });
      // Each engine was tried by the forms of the first seed, and by nothing after them.
      expect(web.urls).toHaveLength(10);
    }
  });

  it('has no list for no seeds, and asks nobody', async () => {
    const web = engines((_host, asked) => body(asked, ['x']));

    expect(await suggest([], web.get)).toEqual({ ok: false, why: 'failed', tool: null });
    expect(web.urls).toEqual([]);
  });
});
