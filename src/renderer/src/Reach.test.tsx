// The screen of Signal, drawn as text without a window: which buttons a draft has, and that the
// words of a draft stay words. What the sentences say is tested in signaling.test.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Draft, Signal } from '../../shared/signal';
import { Reach } from './Reach';
import { CAUTION, FINAL } from './signaling';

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

/** The screen as HTML. */
const drawn = (
  known: Signal | null,
  { acting = null, refused = null, fault = null, atWork = false } = {} as {
    acting?: number | null;
    refused?: string | null;
    fault?: string | null;
    atWork?: boolean;
  },
) =>
  renderToStaticMarkup(
    <Reach
      now={
        known && { signal: known, ai, atWork, radar: false, beacon: false, reading: false, fault }
      }
      fault={fault}
      acting={acting}
      refused={refused}
      run={() => {}}
      mail={() => {}}
      page={() => {}}
      mark={() => {}}
    />,
  );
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
    expect(buttons(html)).toEqual(['Open the page', 'Run Signal now']);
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
      '(off) Open in your mail program',
      '(off) I sent it',
      '(off) Dismiss',
      'Open the page',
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
    expect(drawn(signal([]), { fault: 'That did not work.' })).toContain('That did not work.');
    expect(drawn(signal([draft(1)]), { refused: 'This draft is gone.' })).toContain(
      'This draft is gone.',
    );
  });
});
