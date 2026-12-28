import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Draft, Signal } from '../../shared/signal';
import { LinkOutreach, OutreachControls, OutreachPanel } from './Outreach';
import { Letter } from './Reach';

const at = '2020-12-25T10:02:00.000Z';
const pitch: Draft = {
  id: 1,
  kind: 'partner',
  email: 'editor@publisher.example.org',
  name: 'Jamie',
  site: 'publisher.example.org',
  page: 'https://publisher.example.org/contact',
  subject: 'An invitation',
  body: 'Hello.',
  why: 'We host similar events.',
  added: at,
  by: 'claude',
  closed: { as: 'sent', at, through: 'gmail' },
};
const thread = { service: 'gmail', id: '123' } as const;
const signal: Signal = {
  drafts: [pitch, { ...pitch, id: 2 }, { ...pitch, id: 3 }, { ...pitch, id: 4 }],
  room: 5,
  readable: true,
  running: false,
  last: null,
  limits: { day: 5, waiting: 10 },
  outreach: {
    days: 9,
    blocked: [],
    contacts: {
      1: { thread, replied: true, outcome: 'interested' },
      2: { bounced: true },
      3: { replied: true, outcome: 'successful' },
    },
  },
};
const shared = { signal, project: 'one', act: async () => ({ ok: true }) as const };

describe('outreach controls', () => {
  it('flags a partial inbox refresh and links to Mailbox for connection details', () => {
    const page = renderToStaticMarkup(
      <OutreachPanel {...shared} check={() => {}} reading={false} failed />,
    );
    expect(page).toContain('Some replies could not be checked.');
    expect(page).toContain('#/p/one/mailbox');
  });
  it('shows actual outcomes and distinguishes tracked replies from follow-up reminders', () => {
    const page = renderToStaticMarkup(
      <OutreachPanel {...shared} check={() => {}} reading={false} />,
    );
    for (const [name, value] of [
      ['Sent', '4'],
      ['Replies', '2'],
      ['Reply rate', '50%'],
      ['Bounces', '1'],
      ['Positive replies', '2'],
      ['Partnerships', '1'],
      ['Backlinks', '0'],
    ]) {
      expect(page).toContain('<dt>' + name + '</dt><dd class="number">' + value + '</dd>');
    }
    expect(page).toContain('1 follow-up due');
    expect(page).toContain('#/p/one/drafts/4?tab=sent');
    expect(page).toContain('Check for replies');
    expect(page).toContain('9 days');
    expect(page).toContain('Do not contact across all projects');
  });

  it('connects the sent pitch with its conversation in both directions', () => {
    const draft = renderToStaticMarkup(<OutreachControls {...shared} draft={pitch} />);
    expect(draft).toContain('#/p/one/mailbox/gmail/123');
    expect(draft).toContain('Interested');
    expect(draft).not.toContain('Draft follow-up');
    const mail = renderToStaticMarkup(<LinkOutreach {...shared} {...thread} />);
    expect(mail).toContain('#/p/one/drafts/1?tab=sent');
    expect(mail).toContain(pitch.why);
    const other = renderToStaticMarkup(<LinkOutreach {...shared} service="resend" id="other" />);
    expect(other).toContain('Choose a sent pitch');
    expect(other).not.toContain('View original pitch');
  });

  it('offers a checked draft with no send button and hides it for a blocked contact', () => {
    const draft = signal.drafts[3]!;
    const html = renderToStaticMarkup(<OutreachControls {...shared} draft={draft} />);
    expect(html).toContain('Draft follow-up');
    expect(html).toContain('I followed up');
    expect(html).not.toMatch(/>Send/);
    const blocked = { ...signal, outreach: { ...signal.outreach!, blocked: [pitch.email] } };
    const stop = renderToStaticMarkup(
      <OutreachControls {...shared} signal={blocked} draft={draft} />,
    );
    expect(stop).not.toContain('Draft follow-up');
    const waiting = renderToStaticMarkup(
      <Letter
        project="one"
        signal={blocked}
        draft={{ ...pitch, closed: undefined }}
        outreach={shared.act}
        connections={[{ service: 'gmail', name: 'Me', address: 'owner@example.org', added: at }]}
        last={null}
        locked={false}
        posted={undefined}
        mail={() => {}}
        page={() => {}}
        mark={() => {}}
        send={() => {}}
      />,
    );
    expect(waiting).toContain('On the do-not-contact list');
    expect(waiting).not.toMatch(/Open in your mail program|Send with Gmail/);
  });
});
