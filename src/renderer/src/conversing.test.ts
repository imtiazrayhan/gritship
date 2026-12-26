import { describe, expect, it } from 'vitest';
import type { Unlisted } from '../../shared/mail';
import { about, keyOf, unlisted, unopened, whom } from './conversing';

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
      'This API key of Resend may only send, so GritShip can read no mail with it.',
    );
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
