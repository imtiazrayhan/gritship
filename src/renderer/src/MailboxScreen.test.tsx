// The Mailbox, as text without a window: which conversations it lists, where each row leads, and
// what shows of the one that is open. Strangers wrote the mail, so their words must stay words.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Conversation, Mailbox, Message, Opened } from '../../shared/mail';
import { ABOUT, NOBODY, none, READING, UNCONNECTED, unlisted, unopened } from './conversing';
import type { Desk, State } from './desk';
import { MailboxScreen } from './MailboxScreen';
import { moment } from './planning';

const at = '2026-12-25T10:02:00.000Z';
const row = (id: string, more: Partial<Conversation> = {}): Conversation => ({
  id,
  name: `Person ${id}`,
  address: `someone${id}@example.org`,
  subject: `Subject ${id}`,
  date: at,
  ...more,
});
const mail = (more: Partial<Message> = {}): Message => ({
  own: false,
  name: 'Kim Reader',
  address: 'kim@example.org',
  date: at,
  text: 'Hello.',
  ...more,
});
const opened = (messages: Message[], subject = 'Your shop'): Opened => ({
  ok: true,
  subject,
  messages,
  from: 'me@example.com',
  to: 'kim@example.org',
});

const drawn = (
  mailbox: Mailbox | undefined,
  talk: { service: 'gmail' | 'resend'; id: string } | null = null,
  more: Partial<State> = {},
) =>
  renderToStaticMarkup(
    <MailboxScreen
      desk={{ project: { name: 'thing' }, acts: {} } as unknown as Desk}
      state={{ facts: {}, doing: {}, said: {}, posted: {}, mailbox, ...more } as unknown as State}
      ai={{} as AiState}
      talk={talk}
    />,
  );
/** The rows of the lists, each as its address, whether it is the open one, and its text. */
const rows = (html: string) =>
  [...html.matchAll(/<li>(<a class="line".*?)<\/li>/g)].map(([, line = '']) => ({
    to: /href="([^"]*)"/.exec(line)?.[1],
    on: line.includes('aria-current="true"'),
    text: line
      .replace(/<span class="go".*?<\/span>/, '')
      .split(/<[^>]*>/)
      .filter(Boolean),
  }));
/** The mails of the open conversation, each as whether the user wrote it, and its text. */
const mails = (html: string) =>
  [
    ...html.matchAll(/<li( class="own")?><p class="from">(.*?)<\/p><p class="text">(.*?)<\/p>/g),
  ].map(([, own, from = '', text]) => ({
    own: own !== undefined,
    from: from.split(/<[^>]*>/).filter(Boolean),
    text,
  }));
const buttons = (html: string) =>
  [...html.matchAll(/<button[^>]*class="([^"]*)"([^>]*)>([^<]*)<\/button>/g)].map(
    ([, kind, rest = '', words]) => [words, kind, rest.includes('disabled')],
  );

describe('the list of the Mailbox', () => {
  it('has a row for each conversation, as the app gave them, each with an address of its own', () => {
    const html = drawn({ gmail: { ok: true, conversations: [row('77'), row('5', { name: '' })] } });

    expect(rows(html)).toEqual([
      {
        to: '#/p/thing/mailbox/gmail/77',
        on: false,
        text: ['Person 77', 'Subject 77', moment(at)],
      },
      // Without a name it is the address.
      {
        to: '#/p/thing/mailbox/gmail/5',
        on: false,
        text: ['someone5@example.org', 'Subject 5', moment(at)],
      },
    ]);
    expect(html).toContain('<h2 id="');
    expect(/<h2[^>]*>([^<]*)<\/h2>/.exec(html)?.[1]).toBe('Gmail');
  });

  it('marks the row of the conversation that is open, and of no other service', () => {
    const box: Mailbox = { gmail: { ok: true, conversations: [row('77'), row('5')] } };

    expect(rows(drawn(box, { service: 'gmail', id: '5' })).map(({ on }) => on)).toEqual([
      false,
      true,
    ]);
    expect(rows(drawn(box, { service: 'resend', id: '5' })).map(({ on }) => on)).toEqual([
      false,
      false,
    ]);
  });

  it('says that a mail has no subject, and that a sender has no name', () => {
    const html = drawn({
      gmail: { ok: true, conversations: [row('1', { name: '', address: '', subject: '' })] },
    });
    expect(rows(html)[0]?.text.slice(0, 2)).toEqual([
      'A sender whose name does not show',
      'No subject',
    ]);
  });

  it('shows what a stranger wrote as words, never as a part of the page', () => {
    const html = drawn({
      gmail: {
        ok: true,
        conversations: [row('1', { name: '<img src=x>', subject: '<a href="//evil">Click</a>' })],
      },
    });
    expect(html).not.toMatch(/<img|href="\/\/evil"/);
    expect(html).toContain('&lt;img src=x&gt;');
  });

  it('says that no mail names the product', () => {
    const html = drawn({ gmail: { ok: true, conversations: [] } });
    expect(html).toContain(`<p class="body note">${none('gmail')}</p>`);
    expect(rows(html)).toEqual([]);
  });

  it('says why a connection shows none, at that connection', () => {
    const html = drawn({ gmail: { ok: false, why: 'signin' } });
    expect(html).toContain(`<p class="body note problem">${unlisted('gmail', 'signin')}</p>`);
  });

  it('leads a user without a mail connection to Settings, and shows no list', () => {
    const html = drawn({});
    expect(html).toContain(UNCONNECTED);
    expect(html).toContain('<a href="#/p/thing/settings?tab=connections">Open Settings</a>');
    expect(html).not.toContain('class="panel"');
    // There is nothing to check then.
    expect(buttons(html)).toEqual([]);
  });

  it('says that it reads until the first answer, and after that shows what it read last', () => {
    const first = drawn(undefined, null, { doing: { mailbox: true } });
    expect(first).toContain(`<p class="note">${READING}</p>`);
    // Nobody knows yet whether a mail connection is there.
    expect(first).not.toContain(UNCONNECTED);
    expect(buttons(first)).toEqual([['Check for new mail', 'button', true]]);

    const again = drawn({ gmail: { ok: true, conversations: [row('77')] } }, null, {
      doing: { mailbox: true },
    });
    expect(again).not.toContain(READING);
    expect(rows(again)).toHaveLength(1);
  });

  it('says why the app could not be asked', () => {
    const html = drawn(undefined, null, { said: { mailbox: 'It was not done.' } });
    expect(html).toContain('<p class="note problem">It was not done.</p>');
  });

  it('has one button to read again, which is not a filled one, and says what it reads', () => {
    const html = drawn({ gmail: { ok: true, conversations: [row('77')] } });
    expect(buttons(html)).toEqual([['Check for new mail', 'button', false]]);
    expect(html).toContain(ABOUT.map((words) => `<p class="about">${words}</p>`).join(''));
    expect(/<h1[^>]*>([^<]*)<\/h1>/.exec(html)?.[1]).toBe('Mailbox');
  });
});

describe('the Mailbox of two services', () => {
  const thread = 'aaaaaaaa-0000-4000-8000-000000000001:bbbbbbbb-0000-4000-8000-000000000002';
  const both: Mailbox = {
    gmail: { ok: true, conversations: [row('77')] },
    resend: { ok: true, conversations: [row('9', { id: thread })] },
  };
  const titles = (html: string) => [...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map(([, t]) => t);

  it('has a part for each service that is connected, Gmail first, each row with its service in the address', () => {
    const html = drawn(both);
    expect(titles(html)).toEqual(['Gmail', 'Resend']);
    expect(rows(html).map(({ to }) => to)).toEqual([
      '#/p/thing/mailbox/gmail/77',
      `#/p/thing/mailbox/resend/${thread}`,
    ]);
    expect(titles(drawn({ resend: both.resend }))).toEqual(['Resend']);
  });

  it('says for each service by itself why it shows none', () => {
    const html = drawn({ gmail: both.gmail, resend: { ok: false, why: 'restricted' } });
    expect(rows(html)).toHaveLength(1);
    expect(html).toContain(`<p class="body note problem">${unlisted('resend', 'restricted')}</p>`);
    expect(drawn({ resend: { ok: true, conversations: [] } })).toContain(
      `<p class="body note">${none('resend')}</p>`,
    );
  });

  it('opens a conversation of Resend beside both lists, without a button that leads to Resend', () => {
    const talk = { ...opened([mail()]), from: 'support@mail.example.com' } as Opened;
    const html = drawn(
      both,
      { service: 'resend', id: thread },
      { talks: { [`resend/${thread}`]: talk } },
    );

    expect(rows(html).map(({ on }) => on)).toEqual([false, true]);
    expect(buttons(html).map(([words]) => words)).toEqual([
      'Check for new mail',
      'Summarize',
      'Draft reply',
      'Send answer',
    ]);
    expect(html).toContain(
      '<p class="hint">It goes from support@mail.example.com to kim@example.org, as plain text.</p>',
    );
  });
});

describe('the conversation that is open', () => {
  const box: Mailbox = { gmail: { ok: true, conversations: [row('77')] } };
  const open = { service: 'gmail', id: '77' } as const;
  const kept = (talk: Opened) => ({ talks: { 'gmail/77': talk } });

  it('has its mails in the order of the app, and says which ones the user wrote', () => {
    const html = drawn(
      box,
      open,
      kept(
        opened([
          mail({ text: 'Do you ship to Norway?' }),
          mail({ own: true, name: 'Me', address: 'me@example.com', text: 'Yes.' }),
          mail({ name: '', text: 'Thanks.' }),
        ]),
      ),
    );

    expect(mails(html)).toEqual([
      {
        own: false,
        from: ['Kim Reader', 'kim@example.org', moment(at)],
        text: 'Do you ship to Norway?',
      },
      { own: true, from: ['You', moment(at)], text: 'Yes.' },
      // An address is not said twice.
      { own: false, from: ['kim@example.org', moment(at)], text: 'Thanks.' },
    ]);
    expect(html).toMatch(/<h2[^>]*>Your shop<\/h2>/);
  });

  it('shows the text of a mail as text: no tag of it is one of the page, and no address is a link', () => {
    const text = 'See <a href="https://evil.example/">here</a>\n<script>alert(1)</script>';
    const html = drawn(box, open, kept(opened([mail({ text })], '<b>Hi</b>')));
    const talk = /<ol class="body mails">.*<\/ol>/s.exec(html)?.[0] ?? '';

    expect(talk).not.toMatch(/<a |<script/);
    expect(talk).toContain('See &lt;a href=&quot;https://evil.example/&quot;&gt;here&lt;/a&gt;');
    expect(html).toContain('&lt;b&gt;Hi&lt;/b&gt;');
  });

  it('has a button that opens it at its service, and one filled button, which sends the answer', () => {
    const html = drawn(box, open, kept(opened([mail()])));
    expect(buttons(html)).toEqual([
      ['Check for new mail', 'button', false],
      ['Open in Gmail', 'button', false],
      ['Summarize', 'button', false],
      ['Draft reply', 'button', false],
      // Nothing is written yet, so there is nothing to send.
      ['Send answer', 'button primary', true],
    ]);
  });

  it('has a form for the answer that says from which address it goes, and to which one', () => {
    const html = drawn(box, open, kept(opened([mail()])));
    const form = /<form.*<\/form>/s.exec(html)?.[0] ?? '';

    expect(form).toMatch(/<label for="([^"]+)">Your answer<\/label><textarea id="\1"/);
    expect(form).toContain('maxLength="10000"');
    expect(form).toContain('your AI provider');
    expect(form).toMatch(/<button type="button"[^>]*>Draft reply<\/button>/);
    expect(form).toContain(
      '<p class="hint">It goes from me@example.com to kim@example.org, as plain text.</p>',
    );
    // The form stands after the mails that it answers.
    expect(html.indexOf('<form')).toBeGreaterThan(html.indexOf('</ol>'));
  });

  it('says what came of an answer at the form, and has no second press while one is on its way', () => {
    const talk = kept(opened([mail()]));
    const went = { text: 'Your answer went to kim@example.org.', problem: false };
    const not = { text: 'The answer was not sent. Gmail refused it.', problem: true };

    expect(drawn(box, open, { ...talk, replies: { 'gmail/77': went } })).toContain(
      `<p class="note">${went.text}</p>`,
    );
    expect(drawn(box, open, { ...talk, replies: { 'gmail/77': not } })).toContain(
      `<p class="note problem">${not.text}</p>`,
    );
    // What was said in another conversation is not said here.
    expect(drawn(box, open, { ...talk, replies: { 'gmail/5': not } })).not.toContain(not.text);
    const busy = drawn(box, open, { ...talk, doing: { reply: 'gmail/77' } } as Partial<State>);
    expect(buttons(busy)).toContainEqual(['Draft reply', 'button', true]);
    expect(buttons(busy).at(-1)).toEqual(['Send answer', 'button primary', true]);
  });

  it('has no form where nobody can be answered, and says so', () => {
    const talk: Opened = { ...opened([mail({ own: true })]), to: null } as Opened;
    const html = drawn(box, open, kept(talk));
    expect(html).toContain(`<p class="body note">${NOBODY}</p>`);
    expect(html).not.toContain('<form');
    expect(buttons(html).map(([words]) => words)).not.toContain('Send answer');
    expect(html).not.toContain('Draft reply</button>');
  });

  it('has no form for a conversation that does not show', () => {
    expect(drawn(box, open, {})).not.toContain('<form');
    expect(drawn(box, open, kept({ ok: false, why: 'gone' }))).not.toContain('<form');
  });

  it('says that it reads until the app answered, and is of that conversation alone', () => {
    const html = drawn(box, open, { talks: { 'gmail/5': opened([mail({ text: 'Another.' })]) } });
    expect(html).toContain(`<p class="body note">${READING}</p>`);
    expect(html).not.toContain('Another.');
    // The list stays beside it.
    expect(rows(html)).toHaveLength(1);
  });

  it('says why it does not show', () => {
    for (const why of ['gone', 'offline', 'signin'] as const) {
      const html = drawn(box, open, kept({ ok: false, why }));
      expect(html).toContain(`<p class="body note problem">${unopened('gmail', why)}</p>`);
      expect(mails(html)).toEqual([]);
    }
  });

  it('shows none while no list is there to stand beside', () => {
    expect(drawn({}, open, kept(opened([mail({ text: 'Kept.' })])))).not.toContain('Kept.');
  });
});
