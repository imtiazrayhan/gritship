// The parts of the drafts of Signal, drawn as text without a window: which buttons a draft has, and
// that the words of a draft stay words. What the sentences say is tested in signaling.test.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Connection } from '../../shared/mail';
import type { Draft, Signal } from '../../shared/signal';
import type { Line } from './beaconing';
import type { Desk, State } from './desk';
import * as page from './pressFixture';
import { Confirm, Letter, Preface } from './Reach';
import { ABOUT, ABOUT_CONNECTED, CAUTION, FINAL, LAST, split } from './signaling';
import { SignalScreen } from './SignalScreen';

vi.mock('react', async (real) => (await import('./pressFixture')).holding(await real()));
vi.mock('react/jsx-dev-runtime', async (real) =>
  (await import('./pressFixture')).keeping(await real()),
);
beforeEach(page.reset);

const ai: AiState = {
  claude: {
    version: '2.1.358',
    current: true,
    signedIn: true,
    plan: null,
    said: null,
    ready: true,
  },
  agy: {
    version: null,
    signedIn: false,
    said: null,
    limits: false,
    limitsWhy: null,
    ready: false,
  },
  models: { board: ['a-model'], coder: ['a-model'], reviewer: ['a-model'] },
};

const at = '2026-12-25T10:02:00.000Z';
const draft = (id: number, more: Partial<Draft> = {}): Draft => ({
  id,
  kind: 'link',
  site: `site${id}.example.org`,
  name: `Person ${id}`,
  email: `someone@site${id}.example.org`,
  page: `https://site${id}.example.org/contact`,
  why: 'Their page lists tools of this kind.',
  subject: 'A tool for your list',
  body: 'Hello,\n\nFirst line.\nSecond line.',
  added: at,
  by: 'claude',
  ...more,
});
const closed = { at, as: 'sent' } as const;
const signal = (drafts: Draft[], more: Partial<Signal> = {}): Signal => ({
  drafts,
  last: { ok: true, at, by: 'claude', added: 1, left: 0, summary: '' },
  running: false,
  room: 4,
  readable: true,
  limits: { day: 5, waiting: 10 },
  ...more,
});

const gmail: Connection = {
  service: 'gmail',
  address: 'owner@example.com',
  name: 'Sam Example',
  added: at,
};
const resend: Connection = { ...gmail, service: 'resend', address: 'owner@example.org', name: '' };

/** The parts of the drafts as HTML, each draft open, and then the screen of Signal. */
const drawn = (
  known: Signal | null,
  { acting = null, fault = null, atWork = false, connections = [], posted = {} } = {} as {
    connections?: Connection[];
    posted?: Record<number, Line>;
    acting?: number | null;
    fault?: string | null;
    atWork?: boolean;
  },
) => {
  const { waiting, closed } = split(known?.drafts ?? []);
  const state = {
    facts: { signal: known, helm: null, log: null, forge: { task: null, step: null } },
    doing: atWork ? { signal: true } : {},
    said: fault ? { signal: fault } : {},
  } as unknown as State;

  return renderToStaticMarkup(
    <>
      <Preface connections={connections} />
      {[...waiting, ...closed].map((one) => (
        <Letter
          key={one.id}
          project="thing"
          draft={one}
          last={known?.last ?? null}
          locked={acting === one.id}
          connections={connections}
          posted={posted[one.id]}
          mail={() => {}}
          page={() => {}}
          mark={() => {}}
          send={() => {}}
        />
      ))}
      <SignalScreen
        desk={{ project: { name: 'thing', repo: null }, acts: {} } as unknown as Desk}
        state={state}
        ai={ai}
      />
    </>,
  );
};
/** The words on each button, with a mark on the ones that are off. */
const buttons = (html: string) =>
  [...html.matchAll(/<button type="button"([^>]*)>([^<]*)<\/button>/g)].map(
    ([, more, words]) => `${more?.includes('disabled') ? '(off) ' : ''}${words}`,
  );

describe('Reach', () => {
  it('shows all of a draft that waits, with its caution and the buttons of the user', () => {
    const html = drawn(signal([draft(1)]));

    for (const words of [
      'Person 1',
      'New',
      'Could link to the product',
      'Their page lists tools of this kind.',
      'someone@site1.example.org',
      'https://site1.example.org/contact',
      CAUTION,
      'A tool for your list',
      'Hello,\n\nFirst line.\nSecond line.',
      FINAL.replaceAll('"', '&quot;'),
    ]) {
      expect(html).toContain(words);
    }
    expect(buttons(html)).toEqual([
      'Open the page',
      'Copy',
      'Open in your mail program',
      'I sent it',
      'Dismiss',
      'Run Signal now',
    ]);
  });

  it('opens only the page of a draft that was sent or dismissed', () => {
    const html = drawn(signal([draft(1, { closed })]));

    expect(html).toContain('One draft that was sent or dismissed');
    expect(html).toContain('Signal never proposes this person again.');
    expect(html).toContain('A tool for your list');
    expect(html).not.toContain(CAUTION);
    // The user dealt with it, so it is not shown as new.
    expect(html).not.toContain('>New<');
    expect(buttons(html)).toEqual(['Open the page', 'Copy', 'Run Signal now']);
  });

  it('explains why a scheduled draft waits and displays the quote source without opening it', () => {
    const source = 'https://site1.example.org/guide';
    const html = drawn(signal([draft(1, { evidence: { status: 'missing-quote', source } })]));
    expect(html).toContain('Signal could not confirm the quotation');
    expect(html).toContain(source);
    expect(html).not.toContain('href="' + source);
    expect(html).not.toContain(CAUTION);
    expect(buttons(html)).toContain('Open in your mail program');
    const checked = drawn(signal([draft(1, { closed, evidence: { status: 'verified' } })]));
    expect(checked).toContain('Signal found the address and quotation');
  });

  it('shows the words of a draft as words, and never as a page or a link', () => {
    const bad = '<img src=x onerror=alert(1)><a href="https://other.example.net">x</a>';
    const html = drawn(
      signal([draft(1, { name: bad, why: bad, subject: bad, body: bad, page: 'https://a.b/"x' })]),
    );

    // The words stand in the page with their signs written as codes, so they make no tag.
    expect(html).not.toMatch(/<(?:img|a)\b/);
    expect(html.match(/&lt;img src=x onerror=alert\(1\)&gt;/g)).toHaveLength(4);
  });

  it('turns the buttons of one draft off while something is done with it', () => {
    const html = drawn(signal([draft(1), draft(2)]), { acting: 2 });

    expect(buttons(html)).toEqual([
      '(off) Open the page',
      '(off) Copy',
      '(off) Open in your mail program',
      '(off) I sent it',
      '(off) Dismiss',
      'Open the page',
      'Copy',
      'Open in your mail program',
      'I sent it',
      'Dismiss',
      'Run Signal now',
    ]);
  });

  it('starts no run before the app said what is known of Signal, nor while one goes on', () => {
    expect(buttons(drawn(null))).toEqual(['(off) Run Signal now']);
    expect(buttons(drawn(signal([]), { atWork: true }))).toEqual(['(off) Signal is at work…']);
    expect(buttons(drawn(signal([], { room: 0 })))).toEqual(['(off) Run Signal now']);
  });

  it('says what went wrong, also when nothing is known of Signal', () => {
    expect(drawn(null, { fault: 'That did not work.' })).toContain('That did not work.');
  });

  it('is as it was without a mail connection', () => {
    const html = drawn(signal([draft(1)]));

    expect(html).toContain(ABOUT);
    expect(html).not.toContain('Gmail');
    expect(html).not.toContain('Resend');
  });

  it('gives a draft that waits one more button for each connection, and no draft that ended', () => {
    const drafts = [draft(1), draft(2, { closed })];
    const own = ['Open the page', 'Copy', 'Open in your mail program'];
    const rest = ['I sent it', 'Dismiss', 'Open the page', 'Copy', 'Run Signal now'];

    expect(buttons(drawn(signal(drafts), { connections: [gmail] }))).toEqual([
      ...own,
      'Send with Gmail',
      ...rest,
    ]);
    const html = drawn(signal(drafts), { connections: [gmail, resend] });
    expect(buttons(html)).toEqual([...own, 'Send with Gmail', 'Send with Resend', ...rest]);
    expect(html).toContain(ABOUT_CONNECTED);
    expect(html).not.toContain(ABOUT);
    // One press is not enough: what sends is not there yet.
    expect(html).not.toContain('Send now');
  });

  it('turns the button off too while something is done with the draft', () => {
    const html = drawn(signal([draft(1)]), { acting: 1, connections: [gmail] });

    expect(buttons(html)).toContain('(off) Send with Gmail');
  });

  it('says under the draft itself what came of its sending', () => {
    const posted = { 1: { text: 'It may be out.', problem: true } };
    const html = drawn(signal([draft(1), draft(2)]), { connections: [gmail], posted });

    expect(html.match(/It may be out\./g)).toHaveLength(1);
    // The newest stands first, so the words follow the card of the older draft.
    expect(html.indexOf('It may be out.')).toBeGreaterThan(html.indexOf('Person 1'));
    expect(html.indexOf('Person 1')).toBeGreaterThan(html.indexOf('Person 2'));
    // The service button can be the last thing in view when the user sends.
    expect(html.indexOf('It may be out.')).toBeLessThan(html.lastIndexOf('Send with Gmail'));
  });
  it('says that a mail program opens without the text of a draft that is too long for a link', () => {
    const words = 'your mail program opens with an empty message';

    expect(drawn(signal([draft(1, { long: true })]))).toContain(words);
    expect(drawn(signal([draft(1)]))).not.toContain(words);
    // No mail program opens for these.
    expect(drawn(signal([draft(1, { long: true, closed })]))).not.toContain(words);
  });

  it('offers no way to send a draft that can be out already, but for one that sends nothing twice', () => {
    const tried = (through: 'gmail' | 'resend') => {
      const html = renderToStaticMarkup(
        <Letter
          project="thing"
          draft={draft(1, { tried: { at, through } })}
          last={null}
          locked={false}
          connections={[gmail, resend]}
          posted={undefined}
          mail={() => {}}
          page={() => {}}
          mark={() => {}}
          edit={() => Promise.resolve(true)}
          send={() => {}}
        />,
      );
      expect(html).toContain('GritShip cannot tell whether this email went out.');
      expect(html).toContain('Delivery unknown');
      expect(html).toContain('Leave for later');
      expect(html).toContain('Did you find this message?');
      expect(html.indexOf('It did not go out')).toBeLessThan(html.indexOf('class="mail-head"'));
      expect(html).toContain('Neither choice sends an email.');
      expect(html.indexOf('Delivery unknown')).toBeLessThan(html.indexOf('class="mail-head"'));
      return [...html.matchAll(/<button[^>]*>([^<]*(?:<!-- -->[^<]*)?)</g)].map(([, text = '']) =>
        text.replace('<!-- -->', ''),
      );
    };
    expect(tried('gmail')).toEqual([
      'I sent it',
      'It did not go out',
      'Open the page',
      'Copy',
      'Dismiss',
    ]);
    expect(tried('resend')).toContain('Send with Resend');
    expect(tried('resend')).not.toContain('Send with Gmail');
  });

  it('offers Edit on waiting drafts when editable and Next draft link when provided', () => {
    const html = renderToStaticMarkup(
      <Letter
        project="thing"
        draft={draft(1)}
        last={null}
        locked={false}
        connections={[gmail]}
        posted={undefined}
        nextHref="#/p/thing/drafts/2"
        mail={() => {}}
        page={() => {}}
        mark={() => {}}
        edit={async () => true}
        send={() => {}}
      />,
    );
    expect(buttons(html)).toContain('Edit');
    expect(buttons(html)).toContain('Copy');
    expect(html).toContain('href="#/p/thing/drafts/2"');
    expect(html).toContain('Next draft →');
  });
});

describe('the form of a draft', () => {
  afterEach(() => vi.unstubAllGlobals());
  const letter = (connections: Connection[], one = draft(1), send = vi.fn()) => (
    <Letter
      project="thing"
      {...{ draft: one, connections, last: null, locked: false, posted: undefined }}
      mail={() => {}}
      page={() => {}}
      mark={() => {}}
      edit={async () => true}
      send={send}
    />
  );

  it.each([
    ['Gmail', gmail],
    ['Resend', resend],
  ] as const)(
    'opens the %s confirmation above the draft and sends only on Send now',
    async (name, connection) => {
      const send = vi.fn();
      const both = letter([gmail, resend], draft(3), send);
      const ask = async () => {
        await page.press(`Send with ${name}`);
        expect(page.drawn(both)).toContain(connection.address);
        return page.part('dialog');
      };

      page.drawn(both);
      const dialog = await ask();
      // An ordinary box inside the draft can be clipped by its panel, even after scrolling.
      const mount = dialog['ref'] as (node: Partial<HTMLDialogElement>) => () => void;
      const node = { showModal: vi.fn(), close: vi.fn() };
      const unmount = mount(node);
      expect(node.showModal).toHaveBeenCalledOnce();
      expect(send).not.toHaveBeenCalled();
      await page.press('Do not send');
      unmount();
      expect(node.close).toHaveBeenCalledOnce();
      expect(page.drawn(both)).not.toContain('Send now');

      await page.does(await ask(), 'onCancel');
      expect(page.drawn(both)).not.toContain('Send now');
      await ask();
      // If the dialog opens under the pointer, the same double click must not send.
      const confirm = page.part('button', ({ children }) => children === 'Send now');
      (confirm['onClick'] as (event: { detail: number }) => void)({ detail: 2 });
      expect(send).not.toHaveBeenCalled();
      await page.press('Send now');
      expect(send.mock.calls).toEqual([[3, connection.service]]);
      expect(page.drawn(both)).not.toContain('Send now');
    },
  );

  it('offers the signature of each connection by its name, and none after one is there', async () => {
    const [ofGmail, ofResend] = [
      { ...gmail, signature: 'Best,\nSam' },
      { ...resend, signature: 'Sam of Example' },
    ];
    const all = letter([ofGmail, ofResend]);
    page.drawn(all);
    await page.press('Edit');
    expect(buttons(page.drawn(all)).filter((text) => text.startsWith('Add'))).toEqual([
      'Add Gmail signature',
      'Add Resend signature',
    ]);
    await page.press('Add Resend signature');
    expect(buttons(page.drawn(all)).filter((text) => text.startsWith('Add'))).toEqual([]);
    expect(page.part('textarea')['value']).toBe(`${draft(1).body}\n\nSam of Example`);
    await page.press('Cancel');
    page.drawn(letter([ofGmail, resend]));
    await page.press('Edit');
    // With one there is nothing to tell apart.
    expect(buttons(page.drawn(letter([ofGmail, resend])))).toContain('Add signature');
    await page.press('Cancel');
  });

  it('says that it copied only the words that it copied', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.resolve() } });
    page.drawn(letter([]));
    await page.press('Copy');
    expect(buttons(page.drawn(letter([])))).toContain('Copied');
    const edited = page.drawn(letter([], draft(1, { body: 'Hello again.' })));
    expect(buttons(edited)).toContain('Copy');
    expect(buttons(edited)).not.toContain('Copied');
  });
});

describe('Confirm', () => {
  it('shows who sends, to whom and the subject, says that it is final, and has the button that sends', () => {
    const html = renderToStaticMarkup(
      <Confirm draft={draft(1)} connection={gmail} send={() => {}} cancel={() => {}} />,
    );

    expect(html).toContain('<dd>Sam Example &lt;owner@example.com&gt;, through Gmail</dd>');
    expect(html).toContain('<dd>someone@site1.example.org</dd>');
    expect(html).toContain('<dd>A tool for your list</dd>');
    expect(html).toContain(LAST);
    expect(LAST).toContain('A sent email cannot be taken back.');
    expect(LAST).toContain('Edit the draft or add your sign-off first if needed.');
    expect(buttons(html)).toEqual(['Send now', 'Do not send']);
  });
});

it('shows the checked article separately from the contact page and excludes unknown baselines', () => {
  const resource = 'https://example.com/guide';
  const article = 'https://publisher.example.org/review';
  const week = { at, result: 'present' as const };
  const html = drawn(
    signal([
      draft(1, {
        closed,
        resource,
        body: resource,
        backlink: { article, before: { at, result: 'absent' }, week },
      }),
      draft(2, {
        closed,
        resource,
        body: resource,
        backlink: { article, before: { at, result: 'unknown' }, week },
      }),
    ]),
  );
  expect(html).toContain(article);
  expect(html).toContain('New link observed');
  expect(html).toContain('Link present');
  expect(html).toContain('1 comparable article · 1 inconclusive');
});
