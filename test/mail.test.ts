// GritShip holds two secrets of the owner: an app password of Gmail and an API key of Resend.
// These tests read the code of the app and hold it to a few rules: where a secret can go, which
// file handles one, and what is told of it. No program is started. How an email goes out, and how
// mail is read, is tested in src/main/engine/mail.test.ts.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = fileURLToPath(new URL('../src', import.meta.url));

/** The code of the app by file. A comment can hold the same words, so it is left out. */
const code = new Map(
  fs
    .readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => [
      file,
      fs
        .readFileSync(path.join(src, file), 'utf8')
        .replace(/\/\*[\s\S]*?\*\/|(?<![:'"\\])\/\/.*$/gm, ''),
    ]),
);
const mail = code.get('main/engine/mail.ts') ?? '';
/** The files whose code holds something. */
const holding = (what: RegExp) =>
  [...code].filter(([, text]) => what.test(text)).map(([file]) => file);

describe('the secrets of the mail connections', () => {
  it('go to three servers, which are written into one file', () => {
    expect(code.size).toBeGreaterThan(30);
    expect(mail).toContain("GMAIL = { host: 'smtp.gmail.com', port: 465 } as const;");
    expect(mail).toContain("INBOX = { host: 'imap.gmail.com', port: 993 } as const;");
    expect(mail).toContain("RESEND = 'https://api.resend.com/emails';");
    expect(holding(/smtp\.|imap\.|api\.resend/)).toEqual(['main/engine/mail.ts']);
    expect(mail.match(/\bhttps?:\/\/|\b(?:smtp|imap)\.\w+\.com/g)).toHaveLength(3);
    // One place hands a secret to each of them.
    expect(mail.match(/(?<!\.)\bfetch\(/g)).toHaveLength(1);
    expect(mail.match(/new SMTPConnection\(/g)).toHaveLength(1);
    expect(mail.match(/new ImapFlow\(/g)).toHaveLength(1);
    expect(holding(/nodemailer|imapflow/)).toEqual(['main/engine/mail.ts']);
  });

  it('go nowhere that a setting or the environment could name', () => {
    // The one variable that is read here only stops a request.
    expect(mail.match(/process\.env\S*/g)).toEqual(["process.env['NODE_TLS_REJECT_UNAUTHORIZED']"]);
    expect(mail).toMatch(/NODE_TLS_REJECT_UNAUTHORIZED'\] === '0'\) return 'certificate';/);
    // Once for the server that takes mail, and once for the one that gives it out.
    expect(mail.match(/rejectUnauthorized: true/g)).toHaveLength(2);
    expect(holding(/rejectUnauthorized: (?!true)/)).toEqual([]);
  });

  it('are in no log, and in no program that GritShip starts', () => {
    expect(mail).not.toMatch(/console\.|\bexec\b|child_process/);
    // The package that reads mail writes every step to the output of the app, unless it is told not to.
    expect(mail.match(/\blogger\b.*/g)).toEqual(['logger: false,']);
  });

  // The same package can also write, mark, move and delete. A call that is not on this list needs a
  // look at what it does to the mailbox of the owner. `list` asks which folders there are, for the
  // one that holds a whole conversation, and changes none.
  it('open a folder to read it, and for nothing else', () => {
    const calls = [...mail.matchAll(/\bclient\.(\w+)/g)].map(([, name]) => name);
    expect([...new Set(calls)].sort()).toEqual([
      'close',
      'connect',
      'fetchAll',
      'list',
      'mailboxOpen',
      'on',
      'search',
    ]);
    // The inbox for an agent and for the list of the Mailbox. For one conversation of the Mailbox,
    // the folder of Gmail that holds all mail, or the inbox where Gmail names none.
    expect(mail.match(/mailboxOpen\(.*/g)).toEqual([
      "mailboxOpen('INBOX', { readOnly: true });",
      "mailboxOpen('INBOX', { readOnly: true });",
      "mailboxOpen(all?.path ?? 'INBOX', { readOnly: true });",
    ]);
  });

  // The page asks for a sending in one place. That place is the part that the first press opens,
  // which shows who sends, to whom and the subject.
  it('are used for an email only after a second press', () => {
    expect(holding(/\bsignal\s*\.send\(/)).toEqual(['renderer/src/desk.ts']);
    const drafts = code.get('renderer/src/Reach.tsx') ?? '';
    expect(drafts.match(/\bsend\(/g)).toHaveLength(1);
    expect(drafts).toMatch(
      /<Confirm\s[^<]*?send=\{\(\) => \{\s+setAsked\(null\);\s+send\(draft\.id, connection\.service\);/,
    );
    expect(drafts).toContain('onClick={() => setAsked(service)}');
  });

  // An answer of the Mailbox goes out at one press, so the press must be the one of the owner, on
  // the form that shows from which address it goes and to which one. No job and no timer sends one.
  it('are used for an answer only at the press on its form', () => {
    expect(holding(/\bmailbox\s*\.answer\(/)).toEqual(['renderer/src/desk.ts']);
    expect(holding(/\bacts\s*\.reply\(/)).toEqual(['renderer/src/MailboxScreen.tsx']);
    const screen = code.get('renderer/src/MailboxScreen.tsx') ?? '';
    expect(screen.match(/\bsend\(/g)).toHaveLength(2);
    expect(screen).toMatch(
      /event\.preventDefault\(\);\s+if \(await send\(words\)\) setWords\(without\(words, ''\)\);/,
    );
    expect(screen).toContain("send={(text) => send(opened.to ?? '', text)}");
    expect(screen).toMatch(
      /<form className="body words" onSubmit=\{\(event\) => void go\(event\)\}>/,
    );
    // The engine takes the words from the page and from nothing else.
    const engine = [...code.keys()].filter((file) => file.startsWith('main/engine/'));
    expect(
      engine.filter((file) => /\breply\(|from '\.\/mailbox'/.test(code.get(file) ?? '')),
    ).toEqual(['main/engine/mailbox.ts']);
  });

  // The engine runs in the tests without a window, and the keychain is Electron's to ask.
  it('leave the engine without Electron', () => {
    expect(holding(/from 'electron'/).filter((file) => file.includes('engine'))).toEqual([]);
  });
});
