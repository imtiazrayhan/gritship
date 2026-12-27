import { describe, expect, it } from 'vitest';
import type { Unanswered, Unlisted } from '../../shared/mail';
import { ABOUT, about, keyOf, none, unanswered, unlisted, unopened, whom } from './conversing';

describe('ABOUT', () => {
  it('names the most conversations and inboxes that the Mailbox shows', () => {
    expect(ABOUT[0]).toContain('only the inbox matching this project’s Resend sender');
    expect(ABOUT[0]).toContain(
      'The Mailbox shows the 30 newest conversations of each service at most.',
    );
  });
});

describe('unlisted', () => {
  const all: Unlisted[] = [
    'none',
    'terms',
    'locked',
    'imap',
    'late',
    'signin',
    'limit',
    'offline',
    'certificate',
    'failed',
    'restricted',
  ];

  it('has a sentence of its own for each reason, and none that speaks of a run', () => {
    const said = all.map((why) => unlisted('gmail', why));
    expect(new Set(said).size).toBe(all.length);
    for (const words of said) {
      expect(words).toMatch(/^[A-Z].*\.$/);
      // Nothing runs here. The user looked, and can look again.
      expect(words).not.toMatch(/\brun\b/);
    }
  });

  it('says what the user can do about it', () => {
    expect(unlisted('gmail', 'limit')).toBe(
      'Gmail gives no mail to GritShip now. Your account may have reached a limit. Try again later.',
    );
    expect(unlisted('gmail', 'locked')).toContain(
      'If macOS asks whether GritShip may use the keychain, allow it.',
    );
    expect(unlisted('gmail', 'signin')).toContain('go to Settings, and connect Gmail again');
    expect(unlisted('resend', 'restricted')).toBe(
      'This API key of Resend may only send, so GritShip can read no mail with it. To see your selected Resend inbox here, make a key with full access at resend.com/api-keys, and connect Resend again in Settings. You can still send with this key.',
    );
  });

  it('speaks of Resend and of its key where Resend was asked, and never of Gmail', () => {
    for (const why of all) {
      const words = unlisted('resend', why);
      // Google says this of its own accounts only, and Resend never does.
      if (why === 'imap') continue;
      expect(words, why).not.toMatch(/Gmail|Google|app password/);
      expect(words, why).toMatch(/^[A-Z].*\.$/);
    }
    expect(unlisted('resend', 'signin')).toContain('Resend did not take the API key.');
    expect(unlisted('resend', 'none')).toBe(
      'Resend is not connected any more. Go to Settings and connect it.',
    );
    expect(none('resend')).not.toBe(none('gmail'));
  });
});

describe('unopened', () => {
  it('says that a conversation is not one of this project, and else why the mail was not read', () => {
    expect(unopened('gmail', 'gone')).toBe(
      'This conversation is not in the Mailbox of this project.',
    );
    expect(unopened('gmail', 'offline')).toBe(unlisted('gmail', 'offline'));
  });
});

describe('unanswered', () => {
  const all: Unanswered[] = [
    'none',
    'terms',
    'locked',
    'imap',
    'late',
    'signin',
    'limit',
    'offline',
    'certificate',
    'failed',
    'restricted',
    'gone',
    'draft',
    'sender',
    'refused',
    'unsure',
    'nobody',
    'changed',
    'busy',
  ];

  it('has a sentence of its own for each reason', () => {
    const said = all.map((why) => unanswered('gmail', why));
    expect(new Set(said).size).toBe(all.length);
    for (const words of said) expect(words).toMatch(/^[A-Z].*\.$/);
  });

  it('says that the answer was not sent, but for the two reasons that do not know it', () => {
    for (const why of all) {
      const knows = why !== 'unsure' && why !== 'busy';
      expect(unanswered('gmail', why).startsWith('The answer was not sent. '), why).toBe(knows);
    }
    // After this one, a second try could be a second mail to the same person.
    expect(unanswered('gmail', 'unsure')).toBe(
      'GritShip cannot tell whether your answer went out. No clear answer came from Gmail. Look in the Sent folder of Gmail before you send it again.',
    );
    expect(unanswered('resend', 'unsure')).toBe(
      'GritShip cannot tell whether your answer went out. No clear answer came from Resend. Look at your emails at resend.com/emails before you send it again. For 24 hours, Resend does not send the same words to the same mail a second time.',
    );
    expect(unanswered('gmail', 'changed')).toContain('would now go to another address');
    expect(unanswered('gmail', 'draft')).toContain('more than 10,000 letters');
  });
});

describe('what a row says', () => {
  it('names a sender by the name, then by the address, and says so when neither shows', () => {
    expect(whom({ name: 'Kim Reader', address: 'kim@example.org' })).toBe('Kim Reader');
    expect(whom({ name: '', address: 'kim@example.org' })).toBe('kim@example.org');
    expect(whom({ name: '', address: '' })).toBe('A sender whose name does not show');
  });

  it('says that a mail has no subject', () => {
    expect(about('Your shop')).toBe('Your shop');
    expect(about('')).toBe('No subject');
  });

  it('keeps the conversations of two services apart', () => {
    expect(keyOf('gmail', '77')).not.toBe(keyOf('resend', '77'));
  });
});
