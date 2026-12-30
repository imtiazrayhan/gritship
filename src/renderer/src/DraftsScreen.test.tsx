// The screen of the drafts, as text without a window: which drafts a view lists, where each row
// leads, and which draft is open beside them. What one draft says is tested in Reach.test.tsx.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Draft, Signal } from '../../shared/signal';
import type { Desk, State } from './desk';
import { DraftsScreen } from './DraftsScreen';
import type { DRAFTS } from './route';
import { reason } from './signaling';

const at = '2026-12-25T10:02:00.000Z';
const draft = (id: number, more: Partial<Draft> = {}): Draft => ({
  id,
  kind: 'link',
  site: `site${id}.example.org`,
  name: `Person ${id}`,
  email: `someone@site${id}.example.org`,
  page: `https://site${id}.example.org/contact`,
  why: 'Their page lists tools of this kind.',
  subject: `Subject ${id}`,
  body: 'Hello.',
  added: '2026-12-20T08:00:00.000Z',
  by: 'claude',
  ...more,
});
const shut = (day: number, as: 'sent' | 'dismissed') => ({
  closed: { at: `2026-12-${day}T21:05:00.000Z`, as },
});
const all = [
  draft(1, shut(21, 'sent')),
  draft(2, shut(22, 'dismissed')),
  draft(3, shut(23, 'sent')),
  draft(4, { kind: 'partner' }),
  draft(5, { added: at, name: '' }),
];
const known = (drafts: Draft[], more: Partial<Signal> = {}): Signal => ({
  drafts,
  last: { ok: true, at, by: 'claude', added: 1, left: 0, summary: '' },
  running: false,
  room: 4,
  readable: true,
  limits: { day: 5, waiting: 10 },
  ...more,
});

const drawn = (
  signal: Signal | null,
  tab: (typeof DRAFTS)[number] = 'waiting',
  id: number | null = null,
  more: object = {},
) =>
  renderToStaticMarkup(
    <DraftsScreen
      desk={{ project: { name: 'thing' }, acts: {} } as unknown as Desk}
      state={
        {
          facts: { signal, mail: [] },
          doing: {},
          said: {},
          posted: {},
          ...more,
        } as unknown as State
      }
      ai={{} as AiState}
      tab={tab}
      id={id}
    />,
  );
it('explains scheduled source checks to an owner who selected a sender', () => {
  const html = drawn(known([]), 'waiting', null, {
    facts: {
      signal: known([]),
      helm: { autonomy: { mode: 'full', sender: { address: 'owner@example.org' } } },
    },
  });
  expect(html).toContain(
    'up to 5 new emails a day from owner@example.org after checking the address and quotation',
  );
  expect(html).toContain('Review any drafts left here.');
});

it('offers the latest local social post to copy and a manual way to write another', () => {
  const html = drawn(known([]), 'waiting', null, {
    facts: {
      signal: known([]),
      helm: { autonomy: { mode: 'full' }, posts: [{ at, text: 'A useful product tip.' }] },
    },
  });
  expect(html).toContain('A useful product tip.');
  expect(html).toContain('Copy post');
  expect(html).toContain('Write a post');
  expect(html).toContain('Helm drafts a post each day');
});

it('keeps earlier posts available to copy after returning to Standard autopilot', () => {
  const html = drawn(known([]), 'waiting', null, {
    facts: { signal: known([]), helm: { posts: [{ at, text: 'An earlier tip.' }] } },
  });
  expect(html).toContain('An earlier tip.');
  expect(html).toContain('Copy post');
  expect(html).not.toContain('Helm drafts a post each day');
});

/** The rows of the list, each as its address, whether it is the open one, and its text. */
const rows = (html: string) =>
  [...html.matchAll(/<li>(.*?)<\/li>/g)].map(([, row = '']) => ({
    to: /href="([^"]*)"/.exec(row)?.[1],
    on: row.includes('aria-current="true"'),
    text: row
      .replace(/<span class="go".*?<\/span>/, '')
      .split(/<[^>]*>/)
      .filter(Boolean),
  }));
/** The title of the draft that is open, if one is. */
const open = (html: string) => /<h2[^>]*>(Draft for [^<]*)<\/h2>/.exec(html)?.[1];

describe('the list of the drafts', () => {
  it('identifies a listing and shows both sides of a swap for manual review', () => {
    const listing = {
      type: 'listing',
      page: 'https://site1.example.org/tools',
      context: 'The analytics section accepts new tools by email.',
    } as const;
    const swap = {
      type: 'swap',
      page: 'https://site2.example.org/guide',
      context: 'Our guide could cite their setup steps.',
    } as const;
    const pitches = known([
      draft(1, { placement: listing }),
      draft(2, {
        placement: swap,
        resource: 'https://example.org/analytics',
        why: 'Their tutorial needs a page counting example.',
        backlink: { article: swap.page, before: { at, result: 'absent' } },
      }),
    ]);
    const html = drawn(pitches);
    expect(rows(html).map((row) => row.text.at(-1))).toEqual(['Link swap', 'Tool listing']);
    for (const text of [
      swap.context,
      swap.page,
      'https://example.org/analytics',
      'Their tutorial needs a page counting example.',
      'Signal never sends link swaps automatically.',
    ])
      expect(html).toContain(text);
    const other = drawn(pitches, 'waiting', 1);
    expect(other).toContain(listing.page);
    expect(other).toContain(listing.context);
    expect(other).not.toContain('Signal never sends link swaps automatically.');
  });

  it('has the drafts that wait, the newest first, each with an address of its own', () => {
    expect(rows(drawn(known(all)))).toEqual([
      // Without a name it is the site, and the site is not said twice.
      { to: '#/p/thing/drafts/5', on: true, text: ['site5.example.org', 'New', 'A link'] },
      {
        to: '#/p/thing/drafts/4',
        on: false,
        text: ['Person 4', 'site4.example.org', 'A partner'],
      },
    ]);
  });

  it('leads from each draft that waits to the next one in the list, and from the last to the first', () => {
    const next = (id: number, drafts: Draft[]) =>
      /href="([^"]*)">Next draft/.exec(drawn(known(drafts), 'waiting', id))?.[1];
    const three = [draft(4), draft(5), draft(6)];
    expect([6, 5, 4].map((id) => next(id, three))).toEqual([
      '#/p/thing/drafts/5',
      '#/p/thing/drafts/4',
      '#/p/thing/drafts/6',
    ]);
    // It stays open after it was sent, and goes on from its place.
    expect(next(5, [draft(4), draft(5, shut(25, 'sent')), draft(6)])).toBe('#/p/thing/drafts/4');
    expect(next(4, [draft(4)])).toBeUndefined();
  });

  it('has those that were sent and those that were dismissed apart, and keeps the view', () => {
    expect(rows(drawn(known(all), 'sent')).map(({ to }) => to)).toEqual([
      '#/p/thing/drafts/3?tab=sent',
      '#/p/thing/drafts/1?tab=sent',
    ]);
    expect(rows(drawn(known(all), 'dismissed')).map(({ to }) => to)).toEqual([
      '#/p/thing/drafts/2?tab=dismissed',
    ]);
  });

  it('has a link for each view, and names the open one', () => {
    const tabs = /<nav class="tabs".*?<\/nav>/.exec(drawn(known(all), 'sent'))?.[0] ?? '';

    expect([...tabs.matchAll(/href="([^"]*)"([^>]*)>([^<]*)/g)].map((one) => one.slice(1))).toEqual(
      [
        ['#/p/thing/drafts', '', 'Waiting for you'],
        ['#/p/thing/drafts?tab=sent', ' aria-current="page"', 'Sent'],
        ['#/p/thing/drafts?tab=dismissed', '', 'Dismissed'],
      ],
    );
  });

  it('shows the words of a stranger as words, and links only to the drafts', () => {
    const bad = '<img src=x onerror=alert(1)><a href="https://other.example.net">x</a>';
    const html = drawn(known([draft(1, { name: bad, site: bad, why: bad, subject: bad })]));
    const links = [...html.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map(([, to]) => to);

    expect(rows(html)).toHaveLength(1);
    expect(rows(html)[0]?.text[0]).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toMatch(/<img\b/);
    expect(links).toEqual([
      '#/p/thing/drafts',
      '#/p/thing/drafts?tab=sent',
      '#/p/thing/drafts?tab=dismissed',
      '#/p/thing/drafts/1',
    ]);
  });
});

describe('the draft that is open', () => {
  it('is the first of the view until the address names one', () => {
    expect(open(drawn(known(all)))).toBe('Draft for site5.example.org');
    expect(open(drawn(known(all), 'sent'))).toBe('Draft for Person 3');

    const html = drawn(known(all), 'waiting', 4);
    expect(open(html)).toBe('Draft for Person 4');
    expect(html).toContain('Subject 4');
    expect(html).not.toContain('Subject 5');
    expect(rows(html).map(({ on }) => on)).toEqual([false, true]);
  });

  // The next draft in its place would get the second click of a double click, and neither "I sent
  // it" nor "Dismiss" can be taken back.
  it('stays open after the user dealt with it, and says how it ended', () => {
    const html = drawn(known(all), 'waiting', 3);

    expect(open(html)).toBe('Draft for Person 3');
    expect(html).toContain('Signal never proposes this person again.');
    expect(html).not.toContain('I sent it</button>');
    expect(rows(html).map(({ on }) => on)).toEqual([false, false]);
  });

  it('has what was said of its own sending, and is locked while something is done with it', () => {
    const posted = { 4: { text: 'It may be out.', problem: true } };

    expect(drawn(known(all), 'waiting', 4, { posted })).toContain('It may be out.');
    expect(drawn(known(all), 'waiting', 5, { posted })).not.toContain('It may be out.');
    expect(drawn(known(all), 'waiting', 4, { doing: { draft: 4 } })).toMatch(
      /disabled=""[^>]*>Dismiss</,
    );
    expect(drawn(known(all), 'waiting', 5, { doing: { draft: 4 } })).not.toContain('disabled');
  });

  it('says why something was not done, and with whose draft when another one is open', () => {
    const said = { draft: { at: 4, text: 'It was not done.' } };

    expect(drawn(known(all), 'waiting', 4, { said })).toContain('>It was not done.<');
    expect(drawn(known(all), 'waiting', 5, { said })).toContain(
      '>Draft for Person 4: It was not done.<',
    );
    // The app has no such draft any more, so there is no name to give.
    expect(
      drawn(known(all), 'waiting', null, { said: { draft: { at: 9, text: 'It is gone.' } } }),
    ).toContain('>It is gone.<');
  });
});

describe('a view without a draft', () => {
  it('says so in one line', () => {
    const html = drawn(known([]));

    expect(html).toContain('No draft waits for you.');
    expect(drawn(known([]), 'sent')).toContain('No draft was sent yet.');
    expect(html).not.toContain('<li>');
    expect(open(html)).toBeUndefined();
  });

  it('says nothing of the kind before the app said what is there, but why it did not', () => {
    const said = { signal: 'That did not work.' };

    expect(drawn(null)).not.toContain('No draft');
    expect(drawn(null)).toMatch(/<h1[^>]*>Drafts<\/h1>/);
    expect(drawn(null, 'waiting', null, { said })).toContain('That did not work.');
  });

  it('says that the record cannot be read, and not that no draft waits', () => {
    const html = drawn(known([], { readable: false }));

    expect(html).toContain(reason('unreadable', null));
    expect(html).not.toContain('No draft waits');
  });
});
