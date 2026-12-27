import { describe, expect, it } from 'vitest';
import type { Unconnected } from '../../shared/mail';
import { ABOUT, facts, gaps, KINDS, snag } from './mailing';

const whys = [
  'address',
  'name',
  'form',
  'keychain',
  'file',
  'signin',
  'sender',
  'limit',
  'refused',
  'offline',
  'certificate',
  'unsure',
  'failed',
] as const satisfies readonly Unconnected[];
// A reason that is added later does not compile until it stands in the list above.
const missing: Exclude<Unconnected, (typeof whys)[number]>[] = [];

describe('KINDS', () => {
  it('says for both where the secret comes from', () => {
    expect(KINDS.gmail.how).toBe(
      'You need an app password of Google. It has 16 letters, and it is not the password of your account. Google makes one at myaccount.google.com/apppasswords. Your account must use 2-Step Verification for that.',
    );
    expect(KINDS.resend.how).toBe(
      'You need an API key of Resend. Resend makes one at resend.com/api-keys. A key that may only send is enough to send. To read your inboxes in the Mailbox, the key needs full access, and such a key can change everything in your Resend account. The sender address must be on a domain that you verified at resend.com/domains.',
    );
  });

  it('says that GritShip can also read mail through Gmail, for whom, and where the user chooses that', () => {
    expect(KINDS.gmail.about).toContain(
      'GritShip can also read mail through it: for the Mailbox of a project, and for agents of your own.',
    );
    expect(KINDS.resend.about).toBe(
      'Sends from an address of your own domain. GritShip can also read the inboxes of your Resend account, for the Mailbox of a project.',
    );
    // No agent gets a mail of Resend, so nothing here says that one could.
    expect(KINDS.resend.about).not.toContain('agent');
    expect(ABOUT).toContain(
      'With Resend, the Mailbox also shows the inboxes of your Resend account, when the key may read them.',
    );
    // The Mailbox reads without a switch, so the user is told of it before the connection is made.
    expect(ABOUT).toContain(
      'It shows them to you in the Mailbox of a project, when you open that screen.',
    );
    expect(ABOUT).toContain(
      'An agent of your own gets them only where you switch Gmail on for a project and choose it for the agent.',
    );
  });

  it('says which of the two GritShip tests', () => {
    expect(KINDS.gmail.test).toBe('GritShip signs in to Gmail once to test it, and sends nothing.');
    expect(KINDS.resend.test).toBe(
      'GritShip cannot test the key without sending an email. The first email that you send shows whether it works.',
    );
  });
});

describe('snag', () => {
  it('has a sentence for every reason and both kinds, and says each time that nothing was stored', () => {
    expect(missing).toEqual([]);
    for (const service of ['gmail', 'resend'] as const) {
      const said = whys.map((why) => snag(service, why, false));
      expect(new Set(said).size).toBe(whys.length);
      for (const words of said) expect(words).toMatch(/\. Nothing was stored\.$/);
    }
  });

  it('says that the older connection stays, when there is one', () => {
    expect(snag('gmail', 'offline', true)).toBe(
      'GritShip got no connection to Gmail. Check your internet connection, then try again. Your older connection stays as it was.',
    );
  });

  it('names the usual reason why Gmail refuses a sign-in, and where to get an app password', () => {
    expect(snag('gmail', 'signin', false)).toBe(
      'Gmail did not take this sign-in. Usually what you typed is not an app password, or 2-Step Verification is off. Google makes one at myaccount.google.com/apppasswords. Check the address too. Nothing was stored.',
    );
  });

  it('tells a password of the account from an app password before Gmail is asked', () => {
    expect(snag('gmail', 'form', false)).toBe(
      'This is not an app password, so GritShip did not send it to Gmail. An app password has 16 letters. Google makes one at myaccount.google.com/apppasswords. Nothing was stored.',
    );
    expect(snag('resend', 'form', false)).toBe(
      'This is not an API key of Resend. A key begins with re_. Resend makes one at resend.com/api-keys. Nothing was stored.',
    );
  });
});

describe('gaps', () => {
  const connection = {
    service: 'resend',
    address: 'team@mail.example.com',
    name: '',
    added: '2026-12-25T10:02:00.000Z',
  } as const;

  it('names the domain and what each missing record does to the emails', () => {
    const [dkim, mx, dmarc] = gaps({ ...connection, lacks: ['dkim', 'mx', 'dmarc'] });

    for (const line of [dkim, mx, dmarc]) expect(line?.text).toContain('mail.example.com has no ');
    // Without the first one nothing goes out. The other two are advice.
    expect(dkim).toMatchObject({ problem: true });
    expect(dkim?.text).toContain('Resend needs it to send');
    expect(mx).toMatchObject({ problem: false });
    expect(mx?.text).toContain('answers to your emails can get lost');
    expect(dmarc).toMatchObject({ problem: false });
  });

  it('says nothing where no record is known to be missing', () => {
    expect(gaps(connection)).toEqual([]);
  });
});

describe('facts', () => {
  it('shows the address, the name when there is one, and the day', () => {
    const connection = {
      service: 'gmail',
      address: 'owner@example.com',
      name: 'Sam Example',
      added: '2026-12-25T10:02:00.000Z',
    } as const;

    expect(facts(connection, 'UTC')).toEqual([
      { label: 'Address', value: 'owner@example.com' },
      { label: 'Name', value: 'Sam Example' },
      { label: 'Connected', value: '25 December 2026 at 10:02' },
    ]);
    expect(facts({ ...connection, name: '' }, 'UTC').map(({ label }) => label)).toEqual([
      'Address',
      'Connected',
    ]);
  });
});
