// The mail connections, against servers that stand in for Gmail and for Resend on this Mac. The
// real code talks to them, over TLS where it talks to Gmail. No packet leaves the Mac. Every
// address and every secret here is made up.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { SMTPServer, type SMTPServerOptions } from 'smtp-server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANSWER, type Fetched } from '../../shared/mail';
import type { Draft } from '../../shared/signal';
import { nameOf } from './signal';
import {
  answer,
  checked,
  connect,
  conversation,
  conversations,
  known,
  NO_TEXT,
  post,
  read,
  remove,
  respond,
  setSignature,
  senders,
  thread,
  threads,
  type Io,
  type Mail,
} from './mail';

/** An app password as Google shows it, and as it goes to the server. */
const SHOWN = 'abcd efgh ijkl mnop';
const PASS = 'abcdefghijklmnop';
const KEY = 're_madeup1_0123456789abcdefghij';
const at = new Date('2026-12-25T10:00:00.000Z');

const made: string[] = [];
const temp = () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-mail-')));
  made.push(dir);
  return dir;
};

/** The certificate of the stand-in for Gmail. It is made now, so the repo holds no key. */
let cert: { key: string; cert: string };
beforeAll(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-cert-'));
  const file = (name: string) => path.join(dir, name);
  fs.writeFileSync(
    file('settings'),
    '[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=localhost\n[ext]\nsubjectAltName=DNS:localhost,IP:127.0.0.1\n',
  );
  execFileSync(
    'openssl',
    [
      ...['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2'],
      ...['-config', file('settings'), '-keyout', file('key'), '-out', file('cert')],
    ],
    { stdio: 'ignore' },
  );
  cert = { key: fs.readFileSync(file('key'), 'utf8'), cert: fs.readFileSync(file('cert'), 'utf8') };
  fs.rmSync(dir, { recursive: true });
});

/** Stands in for the keychain: a real cipher, so that a secret in clear shows as one. */
function vault() {
  const key = crypto.randomBytes(32);
  return {
    seal: (secret: string) => {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
      return Promise.resolve(Buffer.concat([iv, cipher.getAuthTag(), body]));
    },
    unseal: (sealed: Buffer) => {
      const cipher = crypto.createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12));
      cipher.setAuthTag(sealed.subarray(12, 28));
      return Promise.resolve(
        Buffer.concat([cipher.update(sealed.subarray(28)), cipher.final()]).toString('utf8'),
      );
    },
  };
}

const closing: (() => Promise<unknown>)[] = [];

/** A reply of the stand-in for Gmail, such as "535 5.7.8 Username and Password not accepted". */
const reply = (responseCode: number, message: string) =>
  Object.assign(new Error(message), { responseCode });

/** Stands in for Gmail. It takes the made-up app password and no other, and keeps each letter. */
async function gmail(more: SMTPServerOptions = {}) {
  const letters: string[] = [];
  const said: { user?: string | null; pass?: string | null; host?: string }[] = [];
  const server = new SMTPServer({
    secure: true,
    ...cert,
    logger: false,
    // It would wait 100 ms before each greeting, to catch a sender that speaks too early.
    greetingDelay: 0,
    onAuth: ({ username, password }, session, done) => {
      said.push({ user: username, pass: password, host: session.hostNameAppearsAs });
      if (password === PASS) done(null, { user: username });
      else
        done(reply(535, '5.7.8 Username and Password not accepted. For more, go to example.com'));
    },
    onData: (stream, _session, done) => {
      let letter = '';
      stream.setEncoding('utf8').on('data', (part: string) => (letter += part));
      stream.on('end', () => {
        letters.push(letter);
        done(null, 'OK');
      });
    },
    ...more,
  });
  // A line that breaks is what some of these tests are about.
  server.on('error', () => {});
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  // The socket on top, which speaks TLS. Node.js crashes when the one below it goes first.
  const cut = () => server.connections.forEach((line) => line._socket.destroy());
  const close = () =>
    new Promise<void>((ready) => {
      cut();
      server.close(() => ready());
    });
  closing.push(close);
  const { port } = server.server.address() as AddressInfo;
  return { letters, said, cut, close, smtp: { host: '127.0.0.1', port, ca: cert.cert } };
}

interface Asked {
  method?: string;
  path?: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/** Stands in for Resend. `answer` is what it says to each request. */
async function resend(
  answer: (asked: Asked, response: http.ServerResponse) => void = (_, response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end('{"id":"49a3999c-0ce1-4ea6-ab68-afcd6dc2e794"}');
  },
) {
  const asked: Asked[] = [];
  const server = http.createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8').on('data', (part: string) => (body += part));
    request.on('end', () => {
      const one = { method: request.method, path: request.url, headers: request.headers, body };
      asked.push(one);
      answer(one, response);
    });
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  const close = () =>
    new Promise<void>((ready) => {
      server.closeAllConnections();
      server.close(() => ready());
    });
  closing.push(close);
  return { asked, close, api: `http://127.0.0.1:${(server.address() as AddressInfo).port}/emails` };
}

/** One part of a mail in the inbox of the stand-in. Each letter of it is one byte on the line. */
interface Part {
  type: string;
  body: string;
  /** What the mail says beside the type, such as `"NAME" "a.txt"`. */
  beside?: string;
  encoding?: string;
  /** How the mail shows the part, such as `("ATTACHMENT" NIL)`. */
  place?: string;
}

interface Mailed {
  date: string;
  subject?: string;
  /** The name of the sender, and the two halves of the address. */
  from?: [name: string, box: string, host: string];
  /** The line that says to whom it went. Only a search of the whole mail looks there. */
  to?: string;
  /** One part alone is a mail that has no parts. */
  parts?: Part[];
  /** The number that Gmail gives its conversation. Without one, the mail is a conversation alone. */
  thread?: string;
  /** True for a mail that the owner sent. It is in no inbox, and "All Mail" holds it. */
  sent?: boolean;
  /** What Gmail noted of it, such as `\\Seen \\Draft`. */
  flags?: string;
  /** To whom an answer is to go, when that is not the sender. */
  answers?: [name: string, box: string, host: string];
  /** The name that the mail gave itself, and the names of the mails before it. */
  id?: string;
  inReplyTo?: string;
  before?: string;
  /** True for a mail that is deleted after its date was asked for. */
  gone?: boolean;
}

/** The mailbox of Gmail that holds every mail, in the language of an account that speaks English. */
const ALL = '[Gmail]/All Mail';

const bytes = (text: string) => Buffer.from(text, 'utf8').toString('latin1');
const plain = (body: string): Part => ({ type: 'text/plain', beside: '"CHARSET" "utf-8"', body });
const page: Part = { type: 'text/html', beside: '"CHARSET" "utf-8"', body: '<h1>GritShip</h1>' };
const partsOf = ({ parts = [plain('GritShip works.')] }: Mailed) => parts;

/** Text of any kind, in the one form of IMAP that can hold it. */
const literal = (text?: string) => (text === undefined ? 'NIL' : `{${text.length}}\r\n${text}`);

const structure = ({ type, body, beside, encoding = '7BIT', place = 'NIL' }: Part) => {
  const [kind = '', sub = ''] = type.toUpperCase().split('/');
  const rows = kind === 'TEXT' ? ' 1' : '';
  return `("${kind}" "${sub}" ${beside ? `(${beside})` : 'NIL'} NIL NIL "${encoding}" ${body.length}${rows} NIL ${place} NIL NIL)`;
};

/**
 * What a search asks of a mail. The stand-in knows the words of it that Gmail is asked, and TEXT,
 * which looks at a mail with all the lines of its head.
 */
function asks(search: string): (mail: Mailed) => boolean {
  const said = search.match(/"[^"]*"|\S+/g) ?? [];
  const next = () => (said.shift() ?? '').replaceAll('"', '');
  const key = (): ((mail: Mailed) => boolean) => {
    const word = next();
    if (word === 'SINCE') {
      const day = Date.parse(`${next()} UTC`);
      return ({ date }) => Date.parse(date) >= day;
    }
    const places: Record<string, (mail: Mailed) => unknown> = {
      SUBJECT: ({ subject }) => subject,
      BODY: (mail) => partsOf(mail).map(({ body }) => body),
      TO: ({ to }) => to,
      FROM: ({ from }) => from && from[1] + '@' + from[2],
      TEXT: (mail) => mail,
    };
    if (word === 'HEADER') {
      const header = next();
      const value = next();
      if (header === 'IN-REPLY-TO') return ({ inReplyTo }) => inReplyTo === value;
      if (header === 'MESSAGE-ID') return ({ id }) => id === value;
      throw new Error('The stand-in does not know that header');
    }
    const place = places[word];
    if (place) {
      const term = next().toLowerCase();
      return (mail) => (JSON.stringify(place(mail)) ?? '').toLowerCase().includes(term);
    }
    if (word === 'X-GM-THRID') {
      const id = next();
      return ({ thread }) => thread === id;
    }
    if (word === 'UNDRAFT') return ({ flags }) => !flags?.includes('\\Draft');
    if (word !== 'OR') throw new Error(`The stand-in does not know ${word}`);
    const [one, other] = [key(), key()];
    return (mail) => one(mail) || other(mail);
  };
  const all: ((mail: Mailed) => boolean)[] = [];
  while (said.length) all.push(key());
  return (mail) => all.every((one) => one(mail));
}

/** What Gmail shows of one mail, for the items that a FETCH names. */
function shown(mail: Mailed, uid: number, items: string): string {
  const parts = partsOf(mail);
  const given = [`UID ${uid}`];
  if (items.includes('INTERNALDATE')) {
    const [, day, month, year, time] = new Date(mail.date).toUTCString().split(' ');
    given.push(`INTERNALDATE "${day}-${month}-${year} ${time} +0000"`);
  }
  if (items.includes('X-GM-THRID')) given.push(`X-GM-THRID ${mail.thread}`);
  if (/\bFLAGS\b/.test(items)) given.push(`FLAGS (${mail.flags ?? ''})`);
  // What the owner sent has this label, whichever address of the account it came from.
  if (items.includes('X-GM-LABELS')) {
    given.push(`X-GM-LABELS (${mail.sent ? '"\\\\Sent"' : '"\\\\Inbox"'})`);
  }
  if (items.includes('ENVELOPE')) {
    const person = (one: Mailed['from']) => {
      const [name, box, host] = (one ?? []).map(literal);
      return name ? `((${name} NIL ${box} ${host}))` : 'NIL';
    };
    const [who, answers] = [person(mail.from), person(mail.answers)];
    const [box, domain] = mail.to?.split('@') ?? [];
    const to = box && domain ? person(['', box, domain]) : 'NIL';
    given.push(
      `ENVELOPE (NIL ${literal(mail.subject)} ${who} NIL ${answers} ${to} NIL NIL ${literal(mail.inReplyTo)} ${literal(mail.id)})`,
    );
  }
  const [, lines] = /BODY\.PEEK\[HEADER\.FIELDS \(([^)]*)\)\]/.exec(items) ?? [];
  if (lines) {
    const head = mail.before === undefined ? '' : `References: ${mail.before}\r\n`;
    given.push(`BODY[HEADER.FIELDS (${lines})] ${literal(`${head}\r\n`)}`);
  }
  if (items.includes('BODYSTRUCTURE')) {
    const all = parts.map(structure).join('');
    given.push(`BODYSTRUCTURE ${parts.length > 1 ? `(${all} "MIXED" NIL NIL NIL)` : all}`);
  }
  const [, key, most] = /BODY\.PEEK\[(\w+)\]<0\.(\d+)>/.exec(items) ?? [];
  if (key) {
    const { body } = parts[key === 'TEXT' ? 0 : Number(key) - 1] ?? {};
    given.push(`BODY[${key}]<0> ${literal(body?.slice(0, Number(most)))}`);
  }
  return given.join(' ');
}

/**
 * What Gmail offers before a sign-in, as it said on 25 December 2026. Nobody here could sign in, so
 * what comes after it is a guess. It names all that a client could try to make use of.
 */
const OFFERS =
  'IMAP4rev1 UNSELECT IDLE NAMESPACE QUOTA ID XLIST CHILDREN X-GM-EXT-1 XYZZY SASL-IR AUTH=XOAUTH2 AUTH=PLAIN AUTH=PLAIN-CLIENTTOKEN AUTH=OAUTHBEARER';
const MORE =
  'UIDPLUS COMPRESS=DEFLATE ENABLE MOVE CONDSTORE ESEARCH UTF8=ACCEPT LIST-EXTENDED LIST-STATUS LITERAL- SPECIAL-USE';

/**
 * The commands that only read. SELECT is none of them: it opens a mailbox to change it. Nor is a
 * FETCH of a body without PEEK: it marks the mail as read.
 */
const READS =
  /^(?:CAPABILITY|ID \([^()]*\)|AUTHENTICATE PLAIN|NAMESPACE|(?:LIST|LSUB) "" "(?:INBOX|\*|\[Gmail\]\/All Mail)".*|EXAMINE (?:INBOX|"\[Gmail\]\/All Mail")|UID SEARCH .+|UID FETCH [\d,:]+ \((?!.*\bBODY\[).+\))$/;
const writes = (said: readonly string[]) => said.filter((command) => !READS.test(command));

/** The inboxes of a test: what each one was told, and how many lines to it are open. */
const inboxes: { said: string[]; open: () => number }[] = [];

/** Holds each inbox of a test to what every look at the mail promises, whatever the test is about. */
async function untouched() {
  vi.useRealTimers();
  for (const { said, open } of inboxes.splice(0)) {
    expect(writes(said), 'nothing in the mailbox is changed').toEqual([]);
    // It closes a moment after the first look, so the usual 50 ms to the next one are only a wait.
    await vi.waitFor(() => expect(open(), 'the connection is closed').toBe(0), { interval: 5 });
  }
}

/** An hour of the days before the test. */
const ago = (hours: number) => new Date(at.getTime() - hours * 3_600_000).toISOString();

/**
 * Stands in for the server of Gmail that gives out mail. The first mail has the number 1, and so
 * on. `other` has another answer to a command that begins so, or null for no answer at all.
 */
async function inbox(mails: Mailed[] = [], other: Record<string, string | null> = {}) {
  const said: string[] = [];
  const signed: string[] = [];
  const lines = new Set<tls.TLSSocket>();
  /** True while the mailbox that holds every mail is the open one. */
  let whole = false;
  const answer = (command: string): string[] => {
    const [, verb = '', rest = ''] = /^(?:UID )?(\S+) ?(.*)$/.exec(command) ?? [];
    // A mail has one number in the inbox and another one in the mailbox that holds every mail.
    const numbered = mails
      .map((mail, at) => ({ thread: `${7000 + at}`, ...mail }))
      .filter(({ sent }) => whole || !sent)
      .map((mail, at) => ({ mail, uid: at + 1 }));
    if (verb === 'CAPABILITY') return [`CAPABILITY ${OFFERS}${signed.length ? ` ${MORE}` : ''}`];
    if (verb === 'ID') return ['ID ("name" "GImap" "vendor" "Google, Inc.")'];
    if (verb === 'NAMESPACE') return ['NAMESPACE (("" "/")) NIL NIL'];
    if (verb === 'LSUB') return ['LSUB (\\HasNoChildren) "/" "INBOX"'];
    if (verb === 'LIST') {
      const only = ['LIST (\\HasNoChildren) "/" "INBOX"'];
      return rest.includes('*') ? [...only, `LIST (\\All \\HasNoChildren) "/" "${ALL}"`] : only;
    }
    if (verb === 'EXAMINE') {
      whole = rest.includes(ALL);
      const held = mails.filter(({ sent }) => whole || !sent).length;
      return [`${held} EXISTS`, 'OK [UIDVALIDITY 1] UIDs valid.'];
    }
    if (verb === 'SEARCH') {
      const wanted = asks(rest);
      const found = numbered.filter(({ mail }) => wanted(mail));
      return [['SEARCH', ...found.map(({ uid }) => uid)].join(' ')];
    }
    if (verb !== 'FETCH') return [];
    const [set = '', ...items] = rest.split(' ');
    const ranges = set.split(',').map((range) => range.split(':').map(Number));
    return numbered
      .filter(({ uid }) => ranges.some(([from = 0, to = from]) => uid >= from && uid <= to))
      .filter(({ mail }) => !(mail.gone && items.join(' ').includes('ENVELOPE')))
      .map(({ mail, uid }) => `${uid} FETCH (${shown(mail, uid, items.join(' '))})`);
  };
  const server = tls.createServer(cert, (line) => {
    lines.add(line);
    // An answer is two short writes. Without this, Linux holds the second one back for 40 ms, until
    // the client confirms the first, and that adds up to half a minute for this file.
    line.setNoDelay(true);
    line.on('close', () => lines.delete(line)).on('error', () => {});
    const say = (row: string) => line.write(`${row}\r\n`, 'latin1');
    if (other['greeting'] !== null) say('* OK Gimap ready');
    /** The name of the command that waits for the app password. */
    let waiting = '';
    let got = '';
    line.setEncoding('latin1').on('data', (part: string) => {
      const rows = (got + part).split('\r\n');
      got = rows.pop() ?? '';
      for (const row of rows) {
        const tag = waiting || (row.split(' ')[0] ?? '');
        const command = waiting ? 'PASSWORD' : row.slice(tag.length + 1);
        const own = Object.keys(other).find((start) => command.startsWith(start));
        if (!waiting) said.push(command);
        if (waiting) signed.push(Buffer.from(row, 'base64').toString('utf8'));
        waiting = '';
        if (own) {
          if (other[own]) say(`${tag} ${other[own]}`);
        } else if (command === 'AUTHENTICATE PLAIN') {
          waiting = tag;
          say('+ ');
        } else if (command === 'PASSWORD') {
          const right = signed.at(-1) === `\0owner@example.com\0${PASS}`;
          say(`${tag} ${right ? 'OK signed in' : 'NO [AUTHENTICATIONFAILED] Invalid credentials'}`);
        } else {
          const given = answer(command);
          given.forEach((one) => say(`* ${one}`));
          say(`${tag} ${given.length || command.startsWith('UID') ? 'OK Success' : 'BAD Unknown'}`);
        }
      }
    });
  });
  // A stranger to the certificate leaves before a word was said.
  server.on('tlsClientError', () => {});
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  const cut = () => lines.forEach((line) => line.destroy());
  closing.push(() => {
    cut();
    return new Promise((ready) => server.close(ready));
  });
  inboxes.push({ said, open: () => lines.size });
  const { port } = server.address() as AddressInfo;
  return { said, signed, cut, imap: { host: '127.0.0.1', port, ca: cert.cert } };
}

/** What Resend says when it refuses, in the form of its docs. */
const no = (status: number, name: string, message: string) => {
  return (_: Asked, response: http.ServerResponse) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ statusCode: status, name, message }));
  };
};

/** A port of this Mac on which nothing listens. */
async function shut(): Promise<number> {
  const server = http.createServer();
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  const { port } = server.address() as AddressInfo;
  await new Promise((ready) => server.close(ready));
  return port;
}

let io: Io;
beforeEach(() => {
  io = {
    root: temp(),
    // No test may reach the real ones by mistake.
    smtp: { host: '127.0.0.1', port: 1 },
    imap: { host: '127.0.0.1', port: 1 },
    api: 'http://127.0.0.1:1/emails',
    lacking: () => Promise.resolve([]),
    now: () => at,
    ...vault(),
  };
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(closing.splice(0).map((close) => close()));
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
afterAll(() => vi.restoreAllMocks());

const file = () => path.join(io.root, 'mail.json');
const google = {
  service: 'gmail',
  address: 'Owner@Example.com',
  name: 'Olive Owner',
  secret: SHOWN,
};
const api = { service: 'resend', address: 'hello@mail.example.com', name: '', secret: KEY };
const mail: Mail = {
  to: 'someone@example.org',
  subject: 'A tool for your list',
  body: 'Hello Sam,\n\nI make a tool that counts visits.\n.\nThank you for reading.',
};
const once = 'the-key-of-this-draft';

/** Connects Gmail with a sign-in that works. */
async function signedIn() {
  const { smtp } = await gmail();
  await connect(google, { ...io, smtp });
}

/** Every form in which a secret could show in clear. */
const forms = (secret: string) => [
  secret,
  Buffer.from(secret).toString('base64').replace(/=+$/, ''),
  Buffer.from(secret).toString('hex'),
];

describe('connect', () => {
  it('signs in to Gmail, sends nothing, and keeps the connection', async () => {
    const { smtp, said, letters } = await gmail();

    const connected = await connect(google, { ...io, smtp });

    const kept = {
      service: 'gmail',
      address: 'owner@example.com',
      name: 'Olive Owner',
      added: at.toISOString(),
    };
    expect(connected).toEqual({ ok: true, connections: [kept] });
    expect(known(io.root)).toEqual([kept]);
    // Google shows the password in four groups. The spaces are no part of it.
    expect(said).toEqual([{ user: 'owner@example.com', pass: PASS, host: '[127.0.0.1]' }]);
    expect(letters).toEqual([]);
  });

  it('keeps the secret encrypted, in a file for the user of this Mac alone', async () => {
    const { smtp } = await gmail();
    const answers = [
      await connect(google, { ...io, smtp }),
      await connect(api, io),
      known(io.root),
      remove('nothing of this kind', io.root),
    ];

    const saved = fs.readFileSync(file(), 'utf8');
    expect(fs.statSync(file()).mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(io.root)).toEqual(['mail.json']);
    for (const secret of [SHOWN, PASS, KEY]) {
      for (const form of forms(secret)) {
        expect(saved).not.toContain(form);
        expect(JSON.stringify(answers)).not.toContain(form);
      }
    }
    // What is kept is the secret all the same: it can be read again with the key.
    const { gmail: one, resend: two } = JSON.parse(saved) as Record<string, { secret: string }>;
    expect(await io.unseal(Buffer.from(one?.secret ?? '', 'base64'))).toBe(PASS);
    expect(await io.unseal(Buffer.from(two?.secret ?? '', 'base64'))).toBe(KEY);
  });

  it('stores nothing when Gmail refuses the sign-in, and says so in a word of its own', async () => {
    const { smtp, said } = await gmail();

    const connected = await connect({ ...google, secret: 'ponm lkji hgfe dcba' }, { ...io, smtp });

    expect(connected).toEqual({ ok: false, why: 'signin' });
    expect(said).toHaveLength(1);
    expect(fs.readdirSync(io.root)).toEqual([]);
  });

  it('keeps the older connection when a new sign-in is refused, and replaces it when one works', async () => {
    const { smtp } = await gmail();
    await connect(google, { ...io, smtp });
    const before = fs.readFileSync(file(), 'utf8');

    const refused = await connect({ ...google, secret: 'ponmlkjihgfedcba' }, { ...io, smtp });
    expect(refused.ok).toBe(false);
    expect(fs.readFileSync(file(), 'utf8')).toBe(before);

    await connect({ ...google, address: 'second@example.com', name: '' }, { ...io, smtp });
    expect(known(io.root).map((one) => one.address)).toEqual(['second@example.com']);
  });

  it('keeps one connection of each kind side by side', async () => {
    const { smtp } = await gmail();
    await connect(api, io);
    await connect(google, { ...io, smtp });

    expect(known(io.root).map((one) => one.service)).toEqual(['gmail', 'resend']);
  });

  // The user who may open every file cannot make one that is shut.
  it.skipIf(process.getuid?.() === 0)('writes over no file that it may not open', async () => {
    const { smtp } = await gmail();
    await connect(google, { ...io, smtp });
    const before = fs.readFileSync(file(), 'utf8');
    // The connection to Gmail is there, and this moment nothing can open the file.
    fs.chmodSync(file(), 0o000);

    expect(await connect(api, io)).toEqual({ ok: false, why: 'failed' });

    fs.chmodSync(file(), 0o600);
    expect(fs.readFileSync(file(), 'utf8')).toBe(before);
  });

  it('stores nothing when this Mac cannot encrypt, and signs in nowhere', async () => {
    const { smtp, said } = await gmail();
    const { asked, api: address } = await resend();
    for (const seal of [
      () => Promise.resolve(null),
      () => Promise.reject(new Error('the keychain said no')),
    ]) {
      const shut = { ...io, smtp, api: address, seal };
      expect(await connect(google, shut)).toEqual({ ok: false, why: 'keychain' });
      expect(await connect(api, shut)).toEqual({ ok: false, why: 'keychain' });
    }
    expect(said).toEqual([]);
    expect(asked).toEqual([]);
    expect(fs.readdirSync(io.root)).toEqual([]);
  });

  it('asks Resend nothing: no call of its API can test a key that may only send', async () => {
    const { asked, api: address } = await resend();

    expect(await connect(api, { ...io, api: address })).toEqual({
      ok: true,
      connections: [
        { service: 'resend', address: 'hello@mail.example.com', name: '', added: at.toISOString() },
      ],
    });
    expect(asked).toEqual([]);
  });

  it('refuses what does not have the form of a connection, before anything is asked', async () => {
    const { smtp, said } = await gmail();
    const wrong: [unknown, string][] = [
      [null, 'failed'],
      ['gmail', 'failed'],
      [{ ...google, service: 'constructor' }, 'failed'],
      [{ ...google, address: 'owner' }, 'address'],
      [{ ...google, address: 'owner@example.com, other@example.com' }, 'address'],
      [{ ...google, address: 'owner@example.com\r\nRCPT TO:<other@example.com>' }, 'address'],
      [{ ...google, address: 7 }, 'address'],
      [{ ...google, name: 'Olive <other@example.com>' }, 'name'],
      [{ ...google, name: 'Olive "Owner"' }, 'name'],
      // A password of the account itself must not go anywhere, and not into the keychain.
      [{ ...google, secret: 'my own password!' }, 'form'],
      [{ ...google, secret: '' }, 'form'],
      [{ ...google, secret: KEY }, 'form'],
      [{ ...google, secret: undefined }, 'form'],
      [{ ...api, secret: PASS }, 'form'],
      [{ ...api, secret: `${KEY}\r\nX-Other: 1` }, 'form'],
      [{ ...api, secret: `${KEY} ${KEY}` }, 'form'],
    ];
    for (const [form, why] of wrong) {
      expect(await connect(form, { ...io, smtp }), JSON.stringify(form)).toEqual({
        ok: false,
        why,
      });
    }
    expect(said).toEqual([]);
    expect(fs.readdirSync(io.root)).toEqual([]);
  });

  it('puts a name that was typed over two lines on one', async () => {
    const connected = await connect({ ...api, name: ' Olive\r\nBcc:\tother ' }, io);

    expect(connected.ok && connected.connections[0]?.name).toBe('Olive Bcc: other');
  });

  it('checks the certificate also where Node.js was told not to', async () => {
    const { smtp, said } = await gmail();
    vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '0');

    const connected = await connect(google, { ...io, smtp: { ...smtp, ca: undefined } });

    expect(connected).toEqual({ ok: false, why: 'certificate' });
    expect(said).toEqual([]);
  });

  it('says when there is no way to the server, and when the server wants no sign-in now', async () => {
    const nobody = { host: '127.0.0.1', port: await shut() };
    expect(await connect(google, { ...io, smtp: nobody })).toEqual({ ok: false, why: 'offline' });

    const { smtp } = await gmail({
      onAuth: (_auth, _session, done) => done(reply(454, '4.7.0 Too many login attempts')),
    });
    expect(await connect(google, { ...io, smtp })).toEqual({ ok: false, why: 'limit' });
    expect(fs.readdirSync(io.root)).toEqual([]);
  });

  // A Mac is often named after its user, and every reader of an email can see the greeting in it.
  it('tells the server no name of this Mac', async () => {
    vi.spyOn(os, 'hostname').mockReturnValue('mac-of-sam.example.com');
    const { smtp, said, letters } = await gmail();

    await connect(google, { ...io, smtp });
    await post('gmail', mail, once, { ...io, smtp });

    expect(said.map(({ host }) => host)).toEqual(['[127.0.0.1]', '[127.0.0.1]']);
    expect(letters).toHaveLength(1);
    expect(letters[0]).not.toContain('mac-of-sam');
  });

  it('says only that it failed when the record cannot be written', async () => {
    const { smtp } = await gmail();
    // A file stands where the folder of GritShip should be.
    const root = path.join(io.root, 'taken');
    fs.writeFileSync(root, '');

    expect(await connect(google, { ...io, smtp, root })).toEqual({ ok: false, why: 'failed' });
    expect(await connect(api, { ...io, root })).toEqual({ ok: false, why: 'failed' });
  });

  it('writes no word about a sign-in, also when it fails', async () => {
    const { smtp } = await gmail();
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => {}),
    );

    await connect(google, { ...io, smtp });
    await connect({ ...google, secret: 'ponmlkjihgfedcba' }, { ...io, smtp });
    await post('gmail', mail, once, { ...io, smtp });

    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

describe('the DNS records of the sender', () => {
  it('are looked at once Resend is connected, by the domain of the address, and not for Gmail', async () => {
    const { smtp } = await gmail();
    const looked: string[] = [];
    const lacking = (domain: string) => {
      looked.push(domain);
      return Promise.resolve(['dmarc' as const]);
    };
    const did = await connect(api, { ...io, lacking });

    expect(did).toMatchObject({ ok: true, connections: [{ service: 'resend', lacks: ['dmarc'] }] });
    expect(looked).toEqual(['mail.example.com']);
    expect(known(io.root)[0]?.lacks).toEqual(['dmarc']);
    // It is not kept: the owner can add the record at any moment.
    expect(fs.readFileSync(file(), 'utf8')).not.toContain('dmarc');

    await connect(google, { ...io, smtp, lacking });
    expect(looked).toHaveLength(1);
    expect(known(io.root).map(({ lacks }) => lacks)).toEqual([undefined, ['dmarc']]);
    // The owner added the record since.
    const now = await checked({ root: io.root, lacking: () => Promise.resolve([]) });
    expect(now).toEqual(known(io.root));
    expect(now.some((one) => 'lacks' in one)).toBe(false);
  });

  it('stand in the way of no connection when the look breaks', async () => {
    const lacking = () => Promise.reject(new Error('no network'));
    const did = await connect(api, { ...io, lacking });

    expect(did).toMatchObject({ ok: true, connections: [{ service: 'resend' }] });
    expect(JSON.stringify(did)).not.toContain('lacks');
  });

  it('are not looked at without a connection to Resend', async () => {
    const lacking = () => Promise.reject(new Error('nobody may ask'));
    expect(await checked({ root: io.root, lacking })).toEqual([]);
  });
});

describe('known', () => {
  it('knows no connection when there is no file, or none that can be read', () => {
    expect(known(io.root)).toEqual([]);
    for (const bad of ['', 'no json', '[]', 'null', '{"gmail":7}', '{"other":{}}']) {
      fs.writeFileSync(file(), bad);
      expect(known(io.root)).toEqual([]);
    }
  });

  it('reads a file that was changed by hand like text from outside', async () => {
    await connect(api, io);
    const saved = JSON.parse(fs.readFileSync(file(), 'utf8')) as { resend: object };
    const put = (more: object) =>
      fs.writeFileSync(file(), JSON.stringify({ resend: { ...saved.resend, ...more } }));

    put({ name: 'Olive\r\nBcc: other@example.com' });
    expect(known(io.root)[0]?.name).toBe('Olive Bcc: other@example.com');
    for (const more of [{ address: 'nobody' }, { added: 'soon' }, { secret: '' }, { secret: 7 }]) {
      put(more);
      expect(known(io.root), JSON.stringify(more)).toEqual([]);
    }
  });
});

describe('the file of the connections', () => {
  it('is shut to others when it was open to them', async () => {
    await connect(api, io);
    fs.chmodSync(file(), 0o644);

    expect(known(io.root)).toHaveLength(1);

    expect(fs.statSync(file()).mode & 0o777).toBe(0o600);
  });

  it('is not read when others may write it, and nothing is written over it', async () => {
    await connect(api, io);
    const before = fs.readFileSync(file(), 'utf8');
    for (const mode of [0o620, 0o602, 0o666]) {
      fs.chmodSync(file(), mode);

      expect(known(io.root)).toEqual([]);
      expect(await connect(api, io)).toEqual({ ok: false, why: 'file' });

      expect(fs.readFileSync(file(), 'utf8')).toBe(before);
      expect(fs.statSync(file()).mode & 0o777).toBe(mode);
    }
    fs.chmodSync(file(), 0o600);
    expect(known(io.root)).toHaveLength(1);
  });

  it('is not read through a link, and the link stays', async () => {
    await connect(api, io);
    const other = path.join(io.root, 'other.json');
    fs.renameSync(file(), other);
    const before = fs.readFileSync(other, 'utf8');
    fs.symlinkSync(other, file());

    expect(known(io.root)).toEqual([]);
    expect(await connect(api, io)).toEqual({ ok: false, why: 'file' });

    expect(fs.readlinkSync(file())).toBe(other);
    expect(fs.readFileSync(other, 'utf8')).toBe(before);
  });
});

describe('remove', () => {
  it('deletes the stored secret, and leaves the other connection', async () => {
    const { smtp } = await gmail();
    await connect(google, { ...io, smtp });
    await connect(api, io);

    expect(remove('gmail', io.root).map((one) => one.service)).toEqual(['resend']);
    expect(Object.keys(JSON.parse(fs.readFileSync(file(), 'utf8')) as object)).toEqual(['resend']);
    // With the last one the file goes too.
    expect(remove('resend', io.root)).toEqual([]);
    expect(fs.readdirSync(io.root)).toEqual([]);
    expect(remove('resend', io.root)).toEqual([]);
  });

  it('removes nothing for a name that is no connection', async () => {
    await connect(api, io);
    for (const name of ['gmail', 'constructor', undefined, 7]) {
      expect(remove(name, io.root)).toHaveLength(1);
    }
  });
});

describe('setSignature', () => {
  it('saves, clears, and preserves a signature across reconnects', async () => {
    const { smtp } = await gmail();
    await connect(google, { ...io, smtp });

    const withSig = setSignature('gmail', 'Best,\nOlive', io.root);
    expect(withSig).toEqual([
      expect.objectContaining({ service: 'gmail', signature: 'Best,\nOlive' }),
    ]);
    expect(known(io.root)[0]?.signature).toBe('Best,\nOlive');

    // Reconnecting preserves an existing signature when the form leaves it omitted.
    await connect(google, { ...io, smtp });
    expect(known(io.root)[0]?.signature).toBe('Best,\nOlive');

    const cleared = setSignature('gmail', '   ', io.root);
    expect(cleared[0]?.signature).toBeUndefined();
    expect(known(io.root)[0]?.signature).toBeUndefined();
  });
});

describe('post through Gmail', () => {
  /** A connection to the stand-in, made with a sign-in that works. */
  const joined = async (more: SMTPServerOptions = {}) => {
    await signedIn();
    return gmail(more);
  };

  it('gives one letter in plain text, from the owner to one person', async () => {
    const { smtp, letters } = await joined();

    expect(await post('gmail', mail, once, { ...io, smtp })).toBeNull();

    expect(letters).toHaveLength(1);
    const [head = '', ...rest] = (letters[0] ?? '').split('\r\n\r\n');
    expect(head).toMatch(/^From: Olive Owner <owner@example\.com>$/m);
    expect(head).toMatch(/^To: someone@example\.org$/m);
    expect(head).toMatch(/^Subject: A tool for your list$/m);
    expect(head).toMatch(/^Content-Type: text\/plain; charset=utf-8/m);
    expect(head).not.toMatch(/^(?:cc|bcc|reply-to|x-mailer):/im);
    // The words as they stand in the draft, also the line that is a dot and no more.
    expect(rest.join('\r\n\r\n').trimEnd()).toBe(mail.body.replaceAll('\n', '\r\n'));
    expect(letters[0]).not.toContain(PASS);
  });

  it('folds long lines, and writes letters that are not ASCII, so that the same words arrive', async () => {
    const { smtp, letters } = await joined();
    const long = `Grüße, Zoë! ${'I read your list of tools for small shops. '.repeat(6)}1 = 1`;
    const words = { ...mail, subject: 'Grüße an Zoë', body: `${long}\n\n${long}\nEnd.` };

    expect(await post('gmail', words, once, { ...io, smtp })).toBeNull();

    const letter = letters[0] ?? '';
    // A line feed that stands alone is no end of a line in a mail, and a server may refuse it.
    expect(letter).not.toMatch(/(?<!\r)\n/);
    expect(Math.max(...letter.split('\r\n').map((row) => row.length))).toBeLessThan(80);
    expect(letter).toMatch(/^Content-Transfer-Encoding: quoted-printable$/m);
    const body = letter.slice(letter.indexOf('\r\n\r\n') + 4).trimEnd();
    const bytes = body
      .replace(/=\r\n/g, '')
      .replace(/=([\dA-F]{2})/g, (_, code: string) => String.fromCharCode(parseInt(code, 16)));
    expect(Buffer.from(bytes, 'latin1').toString('utf8')).toBe(words.body.replaceAll('\n', '\r\n'));
    const subject = /^Subject: =\?UTF-8\?Q\?(.*)\?=$/m.exec(letter)?.[1] ?? '';
    expect(subject.replaceAll('_', ' ')).toBe('Gr=C3=BC=C3=9Fe an Zo=C3=AB');
  });

  it('says that nothing was sent when the sign-in is refused now', async () => {
    const { smtp, letters } = await joined({
      onAuth: (_auth, _session, done) => done(reply(535, '5.7.8 BadCredentials')),
    });

    expect(await post('gmail', mail, once, { ...io, smtp })).toBe('signin');
    expect(letters).toEqual([]);
  });

  it('says that nothing was sent when the letter is refused', async () => {
    const drain = (answer: Error): SMTPServerOptions['onData'] => {
      return (stream, _session, done) => {
        stream.resume();
        stream.on('end', () => done(answer));
      };
    };
    const cases: [SMTPServerOptions, string][] = [
      [{ onRcptTo: (_to, _s, done) => done(reply(550, '5.1.1 No such user')) }, 'refused'],
      [{ onMailFrom: (_from, _s, done) => done(reply(553, '5.7.1 Not yours')) }, 'refused'],
      [{ onData: drain(reply(552, '5.7.0 Blocked for a security reason')) }, 'refused'],
      [{ onData: drain(reply(550, '5.4.5 Daily user sending limit exceeded.')) }, 'limit'],
      [{ onData: drain(reply(451, '4.3.0 Try again later')) }, 'limit'],
    ];
    for (const [more, why] of cases) {
      const { smtp, letters } = await joined(more);
      expect(await post('gmail', mail, once, { ...io, smtp }), why).toBe(why);
      expect(letters).toEqual([]);
    }
  });

  it('knows that nothing went out when the line breaks before the letter was given', async () => {
    let cut = () => {};
    const server = await joined({ onRcptTo: () => cut() });
    cut = server.cut;

    expect(await post('gmail', mail, once, { ...io, smtp: server.smtp })).toBe('offline');
  });

  it('says that it cannot tell when the line breaks after the letter was given', async () => {
    let cut = () => {};
    let got = '';
    const server = await joined({
      onData: (stream) => {
        stream.setEncoding('utf8').on('data', (part: string) => (got += part));
        // The whole letter is there, and the answer never comes.
        stream.on('end', () => cut());
      },
    });
    cut = server.cut;

    expect(await post('gmail', mail, once, { ...io, smtp: server.smtp })).toBe('unsure');
    expect(got).toContain('Thank you for reading.');
  });

  it('gives the letter to no server whose certificate it cannot trust, and says when there is none', async () => {
    const { smtp, said, close } = await joined();

    const strange = { ...io, smtp: { ...smtp, ca: undefined } };
    expect(await post('gmail', mail, once, strange)).toBe('certificate');
    expect(said).toEqual([]);
    await close();
    expect(await post('gmail', mail, once, { ...io, smtp })).toBe('offline');
  });
});

function projectMail(project: string) {
  const dir = path.join(io.root, 'projects', project);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'project.json'),
    JSON.stringify({ site: 'https://example.com/' }),
  );
  return { ...io, project };
}

describe('project Resend', () => {
  it('does not inherit a saved key and never sends for an unconnected project', async () => {
    const a = projectMail('alpha');
    const b = projectMail('beta');
    await connect(api, io);
    expect(known(io.root, 'alpha')).toEqual([]);
    await connect({ ...api, address: 'a@example.com' }, a);
    expect(known(io.root, 'beta')).toEqual([]);
    expect(await checked(b)).toEqual([]);
    expect(await post('resend', mail, once, b)).toBe('none');
    expect(await threads(['example'], () => true, b)).toEqual({ ok: false, why: 'none' });
    expect(known(io.root)[0]?.address).toBe(api.address);
    expect(await connect(api, { ...io, project: '../alpha' })).toEqual({
      ok: false,
      why: 'failed',
    });
  });

  it('copies a chosen encrypted key, with independent senders, signatures and removal', async () => {
    const a = projectMail('alpha');
    const b = projectMail('beta');
    await connect(api, a);
    setSignature('resend', 'Alpha', io.root, 'alpha');
    const options = senders('beta', io.root);
    expect(options).toEqual([
      { project: 'alpha', address: api.address, name: '', added: at.toISOString() },
    ]);
    const reuse = options[0]!;
    expect(await connect({ ...api, secret: '', reuse }, b)).toMatchObject({
      ok: true,
      connections: [{ address: api.address }],
    });
    expect(known(io.root, 'beta')[0]?.signature).toBeUndefined();
    const other = 'other@example.net';
    await connect({ ...api, secret: '', address: other, reuse }, b);
    setSignature('resend', 'Beta', io.root, 'beta');
    expect(known(io.root, 'alpha')[0]?.signature).toBe('Alpha');
    remove('resend', io.root, 'alpha');
    expect(known(io.root, 'alpha')).toEqual([]);
    expect(await connect({ ...api, secret: '', reuse }, b)).toMatchObject({ ok: false });
    expect(known(io.root, 'beta')[0]?.signature).toBe('Beta');
    const server = await resend();
    expect(await post('resend', mail, once, { ...b, api: server.api })).toBeNull();
    expect(server.asked[0]?.headers.authorization).toBe('Bearer ' + KEY);
    expect(JSON.parse(server.asked[0]!.body).from).toBe(other);
  });

  it('keeps Gmail shared while editing a project sender with its own saved key', async () => {
    const a = projectMail('alpha');
    projectMail('beta');
    await signedIn();
    await connect(api, a);
    const reuse = senders('alpha', io.root)[0]!;
    expect(reuse.project).toBe('alpha');
    const changed = await connect({ ...api, secret: '', reuse, address: 'updated@example.net' }, a);
    expect(changed).toMatchObject({
      ok: true,
      connections: [{ service: 'gmail' }, { service: 'resend', address: 'updated@example.net' }],
    });
    expect(known(io.root, 'beta')).toEqual(known(io.root));
    expect(known(io.root)).toMatchObject([{ service: 'gmail' }]);
    expect(await connect({ ...api, secret: '', reuse }, a)).toEqual({ ok: false, why: 'changed' });
    expect(
      await connect({ ...api, secret: '', reuse: { ...reuse, project: '../alpha' } }, a),
    ).toEqual({ ok: false, why: 'changed' });
  });

  it('offers the old Preferences key explicitly and supports a separate account', async () => {
    const a = projectMail('alpha');
    const b = projectMail('beta');
    await connect(api, io);
    const reuse = senders('alpha', io.root)[0]!;
    expect(reuse.project).toBeNull();
    await connect({ ...api, secret: '', reuse }, a);
    const second = KEY + 'second';
    await connect({ ...api, secret: second }, b);
    remove('resend', io.root);
    const server = await resend();
    for (const current of [a, b]) await post('resend', mail, once, { ...current, api: server.api });
    expect(server.asked.map((x) => x.headers.authorization)).toEqual([
      'Bearer ' + KEY,
      'Bearer ' + second,
    ]);
  });
});

describe('post through Resend', () => {
  beforeEach(() => connect(api, io));

  it('makes one request with the key, the draft and a word that keeps it from going twice', async () => {
    const { asked, api: address } = await resend();

    expect(await post('resend', mail, once, { ...io, api: address })).toBeNull();

    expect(asked).toHaveLength(1);
    const [one] = asked;
    expect(one).toMatchObject({ method: 'POST', path: '/emails' });
    expect(one?.headers).toMatchObject({
      authorization: `Bearer ${KEY}`,
      'content-type': 'application/json',
      'idempotency-key': once,
      'user-agent': 'GritShip',
    });
    expect(JSON.parse(one?.body ?? '')).toEqual({
      from: 'hello@mail.example.com',
      to: ['someone@example.org'],
      subject: mail.subject,
      text: mail.body,
    });
  });

  it('puts the name before the address, in quotes when it has a sign in it', async () => {
    const { asked, api: address } = await resend();
    for (const name of ['Olive Ownér', 'Thing, Inc.']) {
      await connect({ ...api, name }, io);
      await post('resend', mail, once, { ...io, api: address });
    }

    expect(asked.map((one) => (JSON.parse(one.body) as { from: string }).from)).toEqual([
      'Olive Ownér <hello@mail.example.com>',
      '"Thing, Inc." <hello@mail.example.com>',
    ]);
  });

  it('reads each refusal of Resend as one of its own words', async () => {
    const cases: [number, string, string, string][] = [
      [401, 'validation_error', 'API key is invalid', 'signin'],
      [400, 'validation_error', 'API key is invalid', 'signin'],
      [401, 'missing_api_key', 'Missing API Key', 'signin'],
      [403, 'restricted_api_key', 'API key is not active', 'signin'],
      [403, 'suspended_api_key', 'This API key is suspended', 'signin'],
      [403, 'validation_error', 'The example.com domain is not verified.', 'sender'],
      [403, 'validation_error', 'You can only send testing emails to your own', 'sender'],
      [429, 'rate_limit_exceeded', 'Too many requests.', 'limit'],
      [429, 'daily_quota_exceeded', 'You have exceeded your daily', 'limit'],
      [429, 'monthly_quota_exceeded', 'You have exceeded your monthly', 'limit'],
      [422, 'missing_required_field', 'The request body is missing', 'refused'],
      [400, 'validation_error', 'An error was found with one or more fields', 'refused'],
      // The key of the draft was used before: an earlier try is on its way, or went out.
      [409, 'concurrent_idempotent_requests', 'There is another request in progress', 'unsure'],
      [409, 'invalid_idempotent_request', 'This idempotency key has been used', 'unsure'],
      [500, 'application_error', 'An unexpected error occurred.', 'unsure'],
      [503, 'service_unavailable', 'API is temporarily unavailable', 'unsure'],
    ];
    for (const [status, name, message, why] of cases) {
      const { api: address } = await resend(no(status, name, message));
      expect(await post('resend', mail, once, { ...io, api: address }), `${status} ${name}`).toBe(
        why,
      );
    }
  });

  it('follows no answer to another place, and takes no page for an answer', async () => {
    const other = await resend();
    const { api: address } = await resend((_, response) => {
      response.writeHead(307, { location: other.api });
      response.end();
    });
    expect(await post('resend', mail, once, { ...io, api: address })).toBe('failed');
    expect(other.asked).toEqual([]);

    const { api: page } = await resend((_, response) => {
      response.writeHead(403, { 'content-type': 'text/html' });
      response.end('<h1>No</h1>');
    });
    expect(await post('resend', mail, once, { ...io, api: page })).toBe('refused');
  });

  it('knows that nothing went out when there is no server, and cannot tell when the line breaks', async () => {
    const { asked, api: address, close } = await resend((_, response) => response.destroy());
    expect(await post('resend', mail, once, { ...io, api: address })).toBe('unsure');
    expect(asked).toHaveLength(1);

    await close();
    expect(await post('resend', mail, once, { ...io, api: address })).toBe('offline');
  });

  it('sends no key where Node.js was told to check no certificate', async () => {
    const { asked, api: address } = await resend();
    vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '0');

    expect(await post('resend', mail, once, { ...io, api: address })).toBe('certificate');
    expect(asked).toEqual([]);
  });
});

describe('post', () => {
  it('gives no server a draft that does not have the form of one', async () => {
    const { smtp, letters, said } = await gmail();
    await connect(google, { ...io, smtp });
    await connect(api, io);
    const { asked, api: address } = await resend();
    const signed = said.length;
    const wrong: Partial<Mail>[] = [
      { to: 'someone@example.org\r\nRCPT TO:<other@example.org>' },
      { to: 'someone@example.org, other@example.org' },
      { to: 'Someone <someone@example.org>' },
      { to: '' },
      { subject: 'Hello\r\nBcc: other@example.org' },
      { subject: 'Hello\nBcc: other@example.org' },
      { subject: 'Hello\u2028Bcc: other@example.org' },
      { subject: 'Hello\u0000' },
      { subject: '' },
      { subject: 'x'.repeat(91) },
      { body: '' },
      { body: 'x'.repeat(1001) },
      { body: 'Hello\r\n.\r\nMAIL FROM:<other@example.org>' },
      { body: 'Hello\u001b[2J' },
    ];
    for (const more of wrong) {
      for (const service of ['gmail', 'resend'] as const) {
        const why = await post(service, { ...mail, ...more }, once, { ...io, smtp, api: address });
        expect(why, `${service} ${JSON.stringify(more)}`).toBe('draft');
      }
    }
    expect(said).toHaveLength(signed);
    expect(letters).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('lets no line break of a name reach a server, also not one written into the file by hand', async () => {
    const { smtp, letters } = await gmail();
    const { asked, api: address } = await resend();
    await connect(google, { ...io, smtp });
    await connect(api, io);
    const saved = JSON.parse(fs.readFileSync(file(), 'utf8')) as Record<string, object>;
    for (const service of ['gmail', 'resend']) {
      saved[service] = { ...saved[service], name: 'Olive\r\nBcc: other@example.org' };
    }
    fs.writeFileSync(file(), JSON.stringify(saved));

    await post('gmail', mail, once, { ...io, smtp });
    await post('resend', mail, once, { ...io, api: address });

    expect(letters[0]).toBeDefined();
    expect(letters[0]).not.toMatch(/^Bcc:/im);
    expect((JSON.parse(asked[0]?.body ?? '') as { from: string }).from).not.toMatch(/[\r\n]/);
  });

  it('gives an email that was tried before to nobody but Resend, through the connection of that try', async () => {
    const { smtp, letters } = await gmail();
    const { asked, api: address } = await resend();
    await connect(google, { ...io, smtp });
    await connect(api, io);
    const to = { ...io, smtp, api: address };
    const tried = new Date(at.getTime() + 60_000).toISOString();

    expect(await post('gmail', { ...mail, tried }, once, to)).toBe('unsure');
    expect(letters).toEqual([]);
    expect(await post('resend', { ...mail, tried }, once, to)).toBeNull();
    expect(asked).toHaveLength(1);
    // The word about the first try is for GritShip alone.
    expect(asked[0]?.body).not.toContain('tried');

    // Connected again since, maybe with a key of another account.
    await connect(api, { ...io, now: () => new Date(at.getTime() + 120_000) });
    expect(await post('resend', { ...mail, tried }, once, to)).toBe('unsure');
    expect(asked).toHaveLength(1);
  });

  it('sends nothing without a connection, or without its secret', async () => {
    expect(await post('gmail', mail, once, io)).toBe('none');
    await connect(api, io);
    const { asked, api: address } = await resend();

    // Another key in the keychain, as after its item was deleted there.
    const lost = { ...io, ...vault(), api: address };
    expect(await post('resend', mail, once, lost)).toBe('locked');
    expect(asked).toEqual([]);
  });
});

/** The words that name the product: its project, and the host of its site. */
const terms = ['gritship', 'www.gritship.com'];
const kim: Mailed['from'] = ['Kim Reader', 'kim', 'example.org'];
const olive: Mailed['from'] = ['Olive Owner', 'owner', 'example.com'];
const lunch = [plain('Lunch on Friday?')];
const pitch = (through: 'gmail' | 'resend'): Draft => ({
  id: 42,
  email: 'kim@example.org',
  subject: 'A tool for your list',
  body: 'I could write a comparison.',
  site: 'example.org',
  name: 'Kim',
  kind: 'partner',
  why: 'A comparison',
  page: 'https://example.org/tools',
  added: ago(73),
  by: 'claude',
  closed: { as: 'sent', through, at: ago(72) },
});
const searches = (said: readonly string[]) => said.filter((command) => command.includes('SEARCH'));
const hidden = '\u202e\u200b\u034f\u{e0041}';
const long = 'x'.repeat(200_000);
const coded = (text: string) => `=?utf-8?B?${Buffer.from(text).toString('base64')}?=`;

describe('read', () => {
  const mailsOf = (fetched: Fetched) => (fetched.ok ? fetched.mails : fetched.why);

  beforeEach(signedIn);
  afterEach(untouched);

  it('gives the 10 newest of the mails that name the product', async () => {
    // Every second mail names it, up to 12, in the subject, in the text, or by its host. They came
    // into the inbox in another order than the one of their dates.
    const mails = Array.from({ length: 30 }, (_, at): Mailed => {
      const hours = 1 + ((at * 7) % 30);
      const mail = { date: ago(hours), from: undefined, subject: `Mail ${hours}` };
      if (at % 2 || at >= 24) return { ...mail, parts: [plain('Lunch on Friday?')] };
      if (at % 3 === 0) return { ...mail, subject: `${mail.subject} on GritShip`, parts: [page] };
      return { ...mail, parts: [plain(at % 4 ? 'Is GRITSHIP down?' : 'See www.gritship.com.')] };
    });
    const { imap } = await inbox(mails);

    const fetched = mailsOf(await read(terms, { ...io, imap }));

    const named = mails.filter((mail) => /gritship/i.test(JSON.stringify(mail)));
    expect(named).toHaveLength(12);
    const dates = named.map(({ date }) => date).sort((one, other) => (one < other ? 1 : -1));
    expect(fetched).toEqual(
      dates.slice(0, 10).map((date) => {
        const { subject } = named.find((mail) => mail.date === date) ?? {};
        return expect.objectContaining({ date, subject }) as unknown;
      }),
    );
  });

  // An owner whose own address is at the host of the product gets every mail there. Without this,
  // the 10 newest of the whole inbox would go to the vendor of an AI, whatever they are about.
  it('looks for the product in the subject and in the text, and not in who wrote or got a mail', async () => {
    const { imap, said } = await inbox([
      { date: ago(1), subject: 'Lunch', parts: lunch, to: 'Olive <olive@www.gritship.com>' },
      { date: ago(2), subject: 'Rent', parts: lunch, from: ['GritShip', 'kim', 'gritship.com'] },
      { date: ago(3), subject: 'GritShip is down', parts: lunch },
      { date: ago(4), subject: 'Hello', parts: [plain('Is www.gritship.com yours?')] },
    ]);

    expect(mailsOf(await read(terms, { ...io, imap }))).toMatchObject([
      { subject: 'GritShip is down' },
      { subject: 'Hello' },
    ]);
    expect(said.filter((command) => command.includes('SEARCH'))).toEqual([
      'UID SEARCH SINCE 10-Dec-2026 OR OR SUBJECT gritship BODY gritship OR SUBJECT www.gritship.com BODY www.gritship.com',
    ]);
  });

  it('compares the dates of the last 500 mails, which is what one command can hold', async () => {
    const mails = Array.from({ length: 700 }, (_, at) => ({
      date: ago(1 + (at % 300)),
      subject: `GritShip ${at}`,
      parts: [page],
    }));
    const { imap, said } = await inbox(mails);

    expect(mailsOf(await read(terms, { ...io, imap }))).toMatchObject(
      [300, 600, 301, 601, 302, 602, 303, 603, 304, 604].map((at) => ({
        subject: `GritShip ${at}`,
      })),
    );
    // RFC 7162 asks a client for no line that is much longer than 8192 letters.
    expect(Math.max(...said.map(({ length }) => length))).toBeLessThan(8192);
  });

  it('tells who wrote a mail, what it is about, when it came, and how its text begins', async () => {
    const { imap, said, signed } = await inbox([
      {
        date: ago(5),
        from: ['=?utf-8?Q?Zo=C3=AB_Example?=', 'Zoe', 'Example.org'],
        subject: '=?utf-8?B?R3LDvMOfZQ==?= from GritShip',
        parts: [plain(bytes('Hello,\r\n\r\nis  GritShip für me?\r\n')), page],
      },
    ]);

    expect(await read(terms, { ...io, imap })).toEqual({
      ok: true,
      mails: [
        {
          name: 'Zoë Example',
          address: 'zoe@example.org',
          subject: 'Grüße from GritShip',
          date: ago(5),
          text: 'Hello, is GritShip für me?',
        },
      ],
    });
    expect(signed).toEqual([`\0owner@example.com\0${PASS}`]);
    // Gmail is told the name of the app, and nothing of the Mac.
    expect(said.filter((command) => command.startsWith('ID'))).toEqual(['ID ("name" "GritShip")']);
  });

  it('reads the text in the form that the mail gives it', async () => {
    const coded = (body: string, encoding: string, alphabet: string): Mailed => ({
      date: ago(1),
      subject: 'GritShip',
      parts: [{ type: 'text/plain', beside: `"CHARSET" "${alphabet}"`, encoding, body }],
    });
    const cases: [Mailed, string][] = [
      [coded('Gr=C3=BC=\r\n=C3=9Fe =3D ok', 'QUOTED-PRINTABLE', 'UTF-8'), 'Grüße = ok'],
      [coded('R3LDvMOf\r\nZQ==', 'BASE64', 'utf-8'), 'Grüße'],
      [coded('Gr\xfc\xdfe', '8BIT', 'iso-8859-1'), 'Grüße'],
      [coded('\x1b$B$3$s$K$A$O\x1b(B', '7BIT', 'ISO-2022-JP'), 'こんにちは'],
      [coded(bytes('Grüße'), '8BIT', 'no-such-alphabet'), 'Grüße'],
    ];
    for (const [mail, text] of cases) {
      const { imap } = await inbox([mail]);
      expect(mailsOf(await read(terms, { ...io, imap })), text).toMatchObject([{ text }]);
    }
  });

  it('looks back 14 days to the hour, and into an inbox that holds nothing', async () => {
    const mails = [ago(14 * 24 + 1), ago(14 * 24 - 1), ago(40 * 24)].map((date) => ({
      date,
      subject: 'GritShip',
    }));
    const { imap } = await inbox(mails);
    expect(mailsOf(await read(terms, { ...io, imap }))).toMatchObject([{ date: ago(14 * 24 - 1) }]);

    const { imap: empty } = await inbox();
    expect(await read(terms, { ...io, imap: empty })).toEqual({ ok: true, mails: [] });

    // The owner deleted the first one between two questions.
    const two = [ago(1), ago(2)].map((date, at) => ({ date, subject: 'GritShip', gone: at === 0 }));
    const { imap: fewer } = await inbox(two);
    expect(mailsOf(await read(terms, { ...io, imap: fewer }))).toMatchObject([{ date: ago(2) }]);
  });

  // The check after each test here is only worth something when it sees a command that writes.
  it('would show each command that changes a mailbox', () => {
    const changing = [
      'SELECT INBOX',
      'UID STORE 1 +FLAGS.SILENT (\\Seen)',
      'STORE 1 -X-GM-LABELS (\\Inbox)',
      'UID FETCH 1 (X-GM-MSGID UID BODY[TEXT]<0.16384>)',
      'FETCH 1 (BODY[])',
      'UID MOVE 1 "[Gmail]/Trash"',
      'UID COPY 1 Other',
      'APPEND "[Gmail]/Drafts" (\\Draft) {10}',
      'UID EXPUNGE 1',
      'EXPUNGE',
      'CLOSE',
      'CREATE Other',
      'DELETE Other',
      'RENAME Other More',
    ];
    expect(writes(changing)).toEqual(changing);
  });

  it('reads the words of a page only where a mail has no plain text, and says so when it has neither', async () => {
    const styled: Part = {
      ...page,
      encoding: 'QUOTED-PRINTABLE',
      // More styles than the bytes that are asked for of a plain text.
      body: `<style>${'p { margin: 0 } '.repeat(2_000)}</style><p>My card was<br>ref=C3=BC=\r\nsed &amp; gone.</p><img src=3D"https://example.org/seen.gif">`,
    };
    const picture: Part = {
      type: 'image/png',
      beside: '',
      encoding: 'BASE64',
      body: 'iVBORw0KGgo=',
    };
    const { imap, said } = await inbox([
      { date: ago(1), subject: 'GritShip', parts: [styled] },
      { date: ago(2), subject: 'GritShip', parts: [plain(' \r\n'), page] },
      { date: ago(3), subject: 'GritShip', parts: [plain('In words.'), page] },
      { date: ago(4), subject: 'GritShip', parts: [picture] },
      { date: ago(5), subject: 'GritShip', parts: [{ ...page, body: '<p><img src="a.png"></p>' }] },
    ]);

    expect(mailsOf(await read(terms, { ...io, imap }))).toMatchObject([
      { text: 'My card was refüsed & gone.' },
      { text: 'GritShip' },
      { text: 'In words.' },
      { text: NO_TEXT },
      { text: NO_TEXT },
    ]);
    // The page of a mail that has its words in plain text stays with Google, and so does a picture.
    const bodies = said.filter((command) => command.includes('BODY.PEEK'));
    expect(bodies.map((command) => /FETCH (\S+) .*\[(\w+)\]/.exec(command)?.slice(1))).toEqual([
      ['2,3', '1'],
      ['1,5', 'TEXT'],
      ['2', '2'],
    ]);
  });

  it('asks for many mails at once, and not for one after the other', async () => {
    const mails = Array.from({ length: 10 }, (_, at) => ({
      date: ago(1 + at),
      subject: `GritShip ${at}`,
      parts: at % 2 ? [plain(`Mail ${at}`)] : [plain(`Mail ${at}`), page],
    }));
    const { imap, said } = await inbox(mails);

    expect(mailsOf(await read(terms, { ...io, imap }))).toMatchObject(
      mails.map((_, at) => ({ text: `Mail ${at}` })),
    );
    // The dates, the heads, and the texts at two places. It was one for the dates and two for each mail.
    expect(said.filter((command) => command.startsWith('UID FETCH'))).toHaveLength(4);
  });

  it('fetches no attachment', async () => {
    const file = (type: string, beside: string, place: string): Part => ({
      type,
      beside,
      place,
      body: 'GritShip in a file',
    });
    const first = file('text/plain', '"NAME" "a.txt"', '("ATTACHMENT" ("FILENAME" "a.txt"))');
    const { imap, said } = await inbox([
      {
        date: ago(1),
        parts: [
          // Some mail programs show a file of text in place, and some give it no name.
          file('text/plain', '"CHARSET" "utf-8"', '("INLINE" ("FILENAME" "b.txt"))'),
          file('text/plain', '"NAME" "c.txt"', 'NIL'),
          file('text/plain', '', '("ATTACHMENT" NIL)'),
          plain('GritShip in words'),
          file('application/pdf', '"NAME" "d.pdf"', '("ATTACHMENT" ("FILENAME" "d.pdf"))'),
        ],
      },
      { date: ago(2), parts: [first] },
    ]);

    expect(mailsOf(await read(terms, { ...io, imap }))).toMatchObject([
      { text: 'GritShip in words' },
      { text: NO_TEXT },
    ]);
    const bodies = said.flatMap((command) => /BODY\S*\[\S*/.exec(command) ?? []);
    expect(bodies).toEqual(['BODY.PEEK[4]<0.16384>)']);
  });

  it('cuts what a stranger wrote, and keeps no letter that breaks a line or hides', async () => {
    const { imap, said } = await inbox([
      {
        date: ago(1),
        from: [coded(`Sam\r\nBcc: other${hidden}\u0000${long}`), 'sam", "x', 'example.org'],
        subject: coded(`GritShip${hidden}\r\n\u001b[2J\u0007Subject: ${long}`),
        parts: [plain(bytes(`On${hidden}\r\n\u0008GritShip ${'é'.repeat(100_000)}`))],
      },
      { date: ago(2), subject: 'GritShip', from: ['', '', ''] },
      { date: ago(3), parts: [plain('GritShip without a head')] },
    ]);

    const fetched = await read(terms, { ...io, imap });

    expect(mailsOf(fetched)).toEqual([
      {
        name: `Sam Bcc: other ${'x'.repeat(65)}`,
        address: '',
        subject: `GritShip [2J Subject: ${'x'.repeat(128)}`,
        date: ago(1),
        text: `On GritShip ${'é'.repeat(588)}`,
      },
      { name: '', address: '', subject: 'GritShip', date: ago(2), text: 'GritShip works.' },
      { name: '', address: '', subject: '', date: ago(3), text: 'GritShip without a head' },
    ]);
    // The rest of a long mail stays where it is.
    expect(said.filter((command) => command.includes('BODY.PEEK[TEXT]<0.16384>'))).toHaveLength(1);
    expect(said.filter((command) => command.includes('BODY.PEEK'))).toHaveLength(1);
  });

  it('looks for no word that could be a part of a command', async () => {
    const { imap, said, signed } = await inbox([{ date: ago(1), subject: 'GritShip' }]);
    const wrong = [
      'x"\r\na9 DELETE INBOX',
      'gritship" OR ALL "',
      'gritship\n',
      'grit\\ship',
      '{5}',
      '(gritship)',
      'grit*',
      '%',
      '\u0000gritship',
      'grüße',
      ' gritship',
      '-gritship',
      'g',
      '',
      'x'.repeat(254),
    ];
    for (const term of wrong) {
      expect(await read([term], { ...io, imap }), JSON.stringify(term)).toEqual({
        ok: false,
        why: 'terms',
      });
    }
    expect(await read([], { ...io, imap })).toEqual({ ok: false, why: 'terms' });
    expect(signed).toEqual([]);

    // One that has the form is looked for all the same, and the others are never sent.
    expect(mailsOf(await read([...wrong, 'GritShip'], { ...io, imap }))).toHaveLength(1);
    // A name with a space in it stays one word.
    await read(['Grit Ship', 'gritship.com'], { ...io, imap });
    expect(said.filter((command) => command.includes('SEARCH'))).toEqual([
      'UID SEARCH SINCE 10-Dec-2026 OR SUBJECT GritShip BODY GritShip',
      'UID SEARCH SINCE 10-Dec-2026 OR OR SUBJECT "Grit Ship" BODY "Grit Ship" OR SUBJECT gritship.com BODY gritship.com',
    ]);
  });

  it('says in a word of its own why Google refused the sign-in', async () => {
    const cases: [string, string][] = [
      ['NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)', 'signin'],
      ['NO [ALERT] Application-specific password required: example.com (Failure)', 'signin'],
      ['NO [ALERT] Your account is not enabled for IMAP use. Go to example.com (Failure)', 'imap'],
      ['NO [ALERT] IMAP access is disabled for your domain. (Failure)', 'imap'],
      ['NO [ALERT] Too many simultaneous connections. (Failure)', 'limit'],
      ['NO [UNAVAILABLE] Temporary System Error', 'limit'],
    ];
    for (const [answer, why] of cases) {
      const { imap, said, signed } = await inbox([], { PASSWORD: answer });
      expect(await read(terms, { ...io, imap }), answer).toEqual({ ok: false, why });
      expect(signed).toHaveLength(1);
      expect(said.at(-1)).toBe('AUTHENTICATE PLAIN');
    }
  });

  it('gives the app password to no server whose certificate it cannot trust', async () => {
    const { imap, said } = await inbox();
    const strange = { ...io, imap: { ...imap, ca: undefined } };
    expect(await read(terms, strange)).toEqual({ ok: false, why: 'certificate' });

    vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '0');
    expect(await read(terms, strange)).toEqual({ ok: false, why: 'certificate' });
    expect(said).toEqual([]);
  });

  it('ends after 30 seconds when Gmail falls silent, wherever it does', async () => {
    const mails = [{ date: ago(1), subject: 'GritShip' }];
    for (const silent of [
      'greeting',
      'PASSWORD',
      'EXAMINE',
      'UID SEARCH',
      'UID FETCH 1 (X-GM-MSGID UID BODY',
    ]) {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const { imap, said } = await inbox(mails, { [silent]: null });
      let fetched: Fetched | null = null;
      const going = read(terms, { ...io, imap }).then((done) => (fetched = done));
      const last = { greeting: '', PASSWORD: 'AUTHENTICATE' }[silent] ?? silent;
      const open = inboxes.at(-1)?.open ?? (() => 0);
      while (!open() || (last && !said.at(-1)?.startsWith(last))) {
        await new Promise((next) => setImmediate(next));
      }

      await vi.advanceTimersByTimeAsync(29_000);
      expect(fetched, silent).toBeNull();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await going, silent).toEqual({ ok: false, why: 'late' });
      vi.useRealTimers();
    }
  });

  it('says when there is no way to Gmail, and when the line breaks', async () => {
    const nobody = { host: '127.0.0.1', port: await shut() };
    expect(await read(terms, { ...io, imap: nobody })).toEqual({ ok: false, why: 'offline' });

    // This one takes the call and never says a word of TLS.
    const deaf = net.createServer((line) => line.on('error', () => {}).resume());
    await new Promise<void>((ready) => deaf.listen(0, '127.0.0.1', ready));
    closing.push(() => new Promise((ready) => deaf.close(ready)));
    const { port } = deaf.address() as AddressInfo;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const going = read(terms, { ...io, imap: { host: '127.0.0.1', port } });
    await new Promise((next) => setImmediate(next));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await going).toEqual({ ok: false, why: 'offline' });
    vi.useRealTimers();

    const { imap, said, cut } = await inbox([], { 'UID SEARCH': null });
    const broken = read(terms, { ...io, imap });
    await vi.waitFor(() => expect(said.at(-1)).toMatch(/^UID SEARCH/));
    cut();
    expect(await broken).toEqual({ ok: false, why: 'offline' });
  });

  it('does not take a refusal for an inbox that holds nothing', async () => {
    const mails = [{ date: ago(1), subject: 'GritShip' }];
    for (const command of [
      'EXAMINE',
      'UID SEARCH',
      'UID FETCH 1 (X-GM-MSGID UID BODY',
      'UID FETCH',
    ]) {
      const { imap } = await inbox(mails, { [command]: `NO what ${PASS} may hold` });
      expect(await read(terms, { ...io, imap }), command).toEqual({ ok: false, why: 'failed' });
    }
  });

  it('asks nobody without a connection, or without its secret', async () => {
    const { imap, said } = await inbox();
    // Another key in the keychain, as after its item was deleted there.
    expect(await read(terms, { ...io, ...vault(), imap })).toEqual({ ok: false, why: 'locked' });
    remove('gmail', io.root);
    await connect(api, io);
    expect(await read(terms, { ...io, imap })).toEqual({ ok: false, why: 'none' });
    expect(said).toEqual([]);
  });

  // Helm starts a run also when nobody is there. A question of macOS that nobody answers would
  // hold up that run, and with it every project that Helm looks after.
  it('waits two minutes for the keychain, and then goes on without the mail', async () => {
    const { imap, said } = await inbox([{ date: ago(1), subject: 'GritShip' }]);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let answer: (pass: string) => void = () => {};
    const unseal = () => new Promise<string>((open) => (answer = open));
    let fetched: Fetched | null = null;
    const going = read(terms, { ...io, unseal, imap }).then((done) => (fetched = done));

    await vi.advanceTimersByTimeAsync(119_000);
    expect(fetched).toBeNull();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await going).toEqual({ ok: false, why: 'locked' });

    // An answer that comes later opens no inbox any more.
    answer(PASS);
    await vi.advanceTimersByTimeAsync(1_000);
    vi.useRealTimers();
    await new Promise((next) => setTimeout(next, 50));
    expect(said).toEqual([]);

    // One that comes in time does, and it leaves no clock behind.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const other = read(terms, { ...io, unseal, imap });
    await vi.advanceTimersByTimeAsync(119_000);
    answer(PASS);
    await new Promise((next) => setImmediate(next));
    vi.useRealTimers();
    expect(mailsOf(await other)).toMatchObject([{ subject: 'GritShip' }]);
  });

  it('writes no word about a reading, and has the app password in no answer', async () => {
    const mails = [{ date: ago(1), subject: 'GritShip' }];
    const { imap } = await inbox(mails);
    const { imap: closed } = await inbox(mails, { PASSWORD: `NO [ALERT] Not with ${PASS}` });
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => {}),
    );
    // The package has a program of its own to write to the output, past the console.
    const written = [vi.spyOn(fs, 'write'), vi.spyOn(fs, 'writeSync')];

    const answers = [
      await read(terms, { ...io, imap }),
      await read(terms, { ...io, imap: closed }),
      await read(terms, { ...io, imap: { ...imap, ca: undefined } }),
    ];

    expect(answers.map(({ ok }) => ok)).toEqual([true, false, false]);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    for (const spy of written) expect(spy).not.toHaveBeenCalled();
    for (const form of forms(PASS)) expect(JSON.stringify(answers)).not.toContain(form);
    // Nothing of a mail is kept on the disk.
    expect(fs.readdirSync(io.root)).toEqual(['mail.json']);
  });
});

describe('conversations', () => {
  const listed = async (imap: Io['imap']) => {
    const got = await conversations(terms, { ...io, imap });
    return got.ok ? got.conversations : got.why;
  };

  beforeEach(signedIn);
  afterEach(untouched);

  it('uses the latest mail and unread flag even when only an earlier mail names the project', async () => {
    const { imap } = await inbox([
      { date: ago(50), thread: '77', from: kim },
      { date: ago(49), thread: '78', from: kim },
      { date: ago(10), thread: '77', from: olive, sent: true, flags: '\\Seen', parts: lunch },
      { date: ago(5), thread: '78', from: kim, subject: 'Thanks', parts: lunch },
      { date: ago(3), thread: '77', from: olive, sent: true, flags: '\\Draft', parts: lunch },
      { date: ago(1), thread: '79', from: kim, parts: lunch },
    ]);
    expect(await conversations(terms, { ...io, imap, pitches: [] })).toMatchObject({
      conversations: [
        { id: '78', subject: 'Thanks', date: ago(5), own: false, unread: true },
        { id: '77', date: ago(10), own: true, unread: false },
      ],
    });
  });

  const sent = async () => {
    const draft = pitch('gmail');
    const project = projectMail('alpha');
    const { smtp, letters } = await gmail();
    await connect(google, { ...project, smtp, now: () => new Date(ago(100)) });
    const mail = { to: draft.email, subject: draft.subject, body: draft.body };
    const key = nameOf({ name: project.project }, draft, draft.subject, draft.body);
    expect(await post('gmail', mail, key, { ...project, smtp })).toBeNull();
    const id = /^Message-ID:\s*(<[^>]+>)/im.exec(letters[0] ?? '')?.[1];
    expect(id).toBeDefined();
    const original: Mailed = {
      date: ago(72),
      thread: '77',
      from: olive,
      sent: true,
      to: draft.email,
      id,
      subject: draft.subject,
      parts: [plain(draft.body)],
    };
    return { at: { ...project, pitches: [draft], smtp }, original, letters };
  };

  it('ties a brief reply to the actual Gmail pitch and checks the same proof before opening or answering', async () => {
    const { at, original, letters } = await sent();
    const { imap } = await inbox([
      original,
      { date: ago(5), thread: '77', from: kim, parts: [plain('Please unsubscribe me.')] },
      { date: ago(1), thread: '78', from: kim, subject: original.subject, parts: lunch },
    ]);
    const rich = { ...at, imap };
    expect(await conversations(terms, rich)).toMatchObject({
      conversations: [{ id: '77', own: false, pitch: 42, replied: true, optedOut: true }],
    });
    expect(await conversation('77', terms, rich)).toMatchObject({
      ok: true,
      to: 'kim@example.org',
    });
    expect(await conversation('78', terms, rich)).toEqual({ ok: false, why: 'gone' });
    const other = { ...rich, project: 'beta' };
    expect(await conversation('77', terms, other)).toEqual({ ok: false, why: 'gone' });
    expect(await answer('77', 'kim@example.org', 'Yes', terms, other)).toEqual({
      ok: false,
      why: 'gone',
    });
    expect(letters).toHaveLength(1);
    expect(await answer('77', 'kim@example.org', 'Confirmed.', terms, rich)).toEqual({ ok: true });
    expect(letters).toHaveLength(2);
  });

  it('keeps the original proof outside the twenty mails shown and drops it on a reconnect', async () => {
    const { at, original } = await sent();
    const { imap } = await inbox([
      original,
      ...Array.from({ length: 21 }, (_, n) => ({
        date: ago(21 - n),
        thread: '77',
        from: kim,
        parts: lunch,
      })),
    ]);
    const rich = { ...at, imap };
    const opened = await conversation('77', terms, rich);
    expect(opened.ok && opened.messages).toHaveLength(20);
    await connect(google, at);
    expect(await conversation('77', terms, rich)).toEqual({ ok: false, why: 'gone' });
    expect(await conversations(terms, rich)).toEqual({ ok: true, conversations: [] });
  });

  it('allows a follow-up draft only on a proven original with no later contact or bounce', async () => {
    const { at, original } = await sent();
    const checked = async (mails: Mailed[]) => {
      const { imap } = await inbox(mails);
      const got = await conversations(terms, { ...at, imap, followUp: 42 });
      expect(got.ok).toBe(true);
      return got.ok ? got.conversations[0] : undefined;
    };
    expect(await checked([original])).toMatchObject({
      pitch: 42,
      own: true,
      address: 'kim@example.org',
      canFollowUp: true,
    });
    const later = { ...original, id: '<other@example.com>', date: ago(2) };
    expect(await checked([original, later])).toMatchObject({
      followedUp: true,
      canFollowUp: false,
    });
    expect((await checked([original, { ...later, thread: '88' }]))?.canFollowUp).not.toBe(true);
    expect(
      await checked([original, { date: ago(1), thread: '77', from: kim, parts: lunch }]),
    ).toMatchObject({
      replied: true,
      canFollowUp: false,
    });
    expect(
      await checked([
        original,
        {
          thread: '88',
          from: ['Mail', 'mailer-daemon', 'example.org'],
          date: ago(71),
          parts: lunch,
          inReplyTo: original.id,
          subject: 'Delivery Status Notification (Failure)',
        },
      ]),
    ).toMatchObject({ bounced: true, canFollowUp: false });
    for (const fake of [
      { sent: false },
      { id: '<different@example.org>' },
      { to: 'other@example.org' },
    ]) {
      expect(await checked([{ ...original, ...fake }])).toBeUndefined();
    }
  });

  it('lists the conversations of the inbox that name the product, the newest first', async () => {
    const { imap, said } = await inbox([
      { date: ago(50), subject: 'GritShip is slow', thread: '77', from: kim },
      { date: ago(30), subject: 'Rent', thread: '78', parts: lunch },
      {
        date: ago(20),
        subject: '=?utf-8?B?R3LDvMOfZQ==?=',
        thread: '79',
        from: ['=?utf-8?Q?Zo=C3=AB_Example?=', 'Zoe', 'Example.org'],
        parts: [plain('Is www.gritship.com yours?')],
      },
      { date: ago(10), subject: 'Re: GritShip is slow', thread: '77', from: kim, parts: lunch },
      // The owner answered. That mail is in no inbox.
      { date: ago(5), subject: 'Re: GritShip is slow', thread: '77', from: olive, sent: true },
      // An answer that names the product no more. Its conversation shows with the mail before it.
      { date: ago(1), subject: 'Thanks', thread: '77', from: kim, parts: lunch },
    ]);

    expect(await conversations(terms, { ...io, imap })).toEqual({
      ok: true,
      conversations: [
        {
          id: '77',
          name: 'Kim Reader',
          address: 'kim@example.org',
          subject: 'Re: GritShip is slow',
          date: ago(10),
        },
        {
          id: '79',
          name: 'Zoë Example',
          address: 'zoe@example.org',
          subject: 'Grüße',
          date: ago(20),
        },
      ],
    });
    // In the subject and in the text, and not in who wrote or got a mail: see `read`.
    expect(searches(said)).toEqual([
      'UID SEARCH SINCE 24-Nov-2026 OR OR SUBJECT gritship BODY gritship OR SUBJECT www.gritship.com BODY www.gritship.com',
    ]);
    expect(said.some((command) => command.includes('BODY.PEEK'))).toBe(false);
  });

  it('shows 30 conversations, and looks back 30 days to the hour', async () => {
    const mails = Array.from({ length: 40 }, (_, at) => ({
      date: ago(1 + ((at * 7) % 40)),
      subject: `GritShip ${1 + ((at * 7) % 40)}`,
    }));
    const { imap } = await inbox(mails);
    expect(await listed(imap)).toMatchObject(
      Array.from({ length: 30 }, (_, at) => ({ subject: `GritShip ${at + 1}` })),
    );

    const old = [ago(30 * 24 + 1), ago(30 * 24 - 1), ago(90 * 24)];
    const { imap: older } = await inbox(old.map((date) => ({ date, subject: 'GritShip' })));
    expect(await listed(older)).toMatchObject([{ date: ago(30 * 24 - 1) }]);

    const { imap: empty } = await inbox();
    expect(await conversations(terms, { ...io, imap: empty })).toEqual({
      ok: true,
      conversations: [],
    });
  });

  it('cuts what a stranger wrote, and keeps no letter that breaks a line or hides', async () => {
    const { imap } = await inbox([
      {
        date: ago(1),
        from: [coded(`Sam\r\nBcc: other${hidden}\u0000${long}`), 'sam", "x', 'example.org'],
        subject: coded(`GritShip${hidden}\r\n\u001b[2J\u0007Subject: ${long}`),
      },
      { date: ago(2), subject: 'GritShip', from: ['', '', ''] },
      // Gmail gives every mail such a number. One without it cannot be opened, so it is not listed.
      { date: ago(3), subject: 'GritShip', thread: '0' },
    ]);

    expect(await listed(imap)).toEqual([
      {
        id: '7000',
        name: `Sam Bcc: other ${'x'.repeat(65)}`,
        address: '',
        subject: `GritShip [2J Subject: ${'x'.repeat(128)}`,
        date: ago(1),
      },
      { id: '7001', name: '', address: '', subject: 'GritShip', date: ago(2) },
    ]);
  });

  it('says why it lists nothing, and takes no refusal for an inbox that holds nothing', async () => {
    const mails = [{ date: ago(1), subject: 'GritShip' }];
    for (const command of ['EXAMINE', 'UID SEARCH', 'UID FETCH']) {
      const { imap } = await inbox(mails, { [command]: `NO what ${PASS} may hold` });
      expect(await listed(imap), command).toBe('failed');
    }
    const { imap, said } = await inbox(mails);
    remove('gmail', io.root);
    expect(await listed(imap)).toBe('none');
    expect(said).toEqual([]);
  });
});

describe('conversation', () => {
  const opened = async (imap: Io['imap'], id: unknown = '77') => {
    const got = await conversation(id, terms, { ...io, imap });
    return got.ok ? got : got.why;
  };
  const talk: Mailed[] = [
    {
      date: ago(50),
      subject: 'GritShip is slow',
      thread: '77',
      from: kim,
      parts: [plain('Hello,\r\n\r\nGritShip takes a minute to open.  \r\n\r\n\r\n\r\nKim')],
    },
    { date: ago(40), subject: 'Rent', thread: '78', parts: lunch },
    {
      date: ago(30),
      subject: 'Re: GritShip is slow',
      thread: '77',
      from: olive,
      sent: true,
      parts: [plain('We look at it.')],
    },
    { date: ago(20), subject: 'Re: GritShip is slow', thread: '77', from: kim, parts: [page] },
  ];

  beforeEach(signedIn);
  afterEach(untouched);

  it('gives the mails of one conversation, the oldest first, with what the owner sent', async () => {
    const { imap, said } = await inbox(talk);

    expect(await conversation('77', terms, { ...io, imap })).toEqual({
      ok: true,
      subject: 'Re: GritShip is slow',
      from: 'owner@example.com',
      to: 'kim@example.org',
      messages: [
        {
          own: false,
          name: 'Kim Reader',
          address: 'kim@example.org',
          date: ago(50),
          text: 'Hello,\n\nGritShip takes a minute to open.\n\nKim',
        },
        {
          own: true,
          name: 'Olive Owner',
          address: 'owner@example.com',
          date: ago(30),
          text: 'We look at it.',
        },
        {
          own: false,
          name: 'Kim Reader',
          address: 'kim@example.org',
          date: ago(20),
          text: 'GritShip',
        },
      ],
    });
    // The inbox does not hold what the owner sent, so Gmail is asked for the mailbox that does.
    expect(said.filter((command) => command.startsWith('EXAMINE'))).toEqual([`EXAMINE "${ALL}"`]);
    expect(searches(said)).toEqual([
      'UID SEARCH X-GM-THRID 77 OR OR SUBJECT gritship BODY gritship OR SUBJECT www.gritship.com BODY www.gritship.com',
      'UID SEARCH X-GM-THRID 77 UNDRAFT',
    ]);
  });

  it('opens no conversation that does not name the product, and none without a number', async () => {
    const { imap, said, signed } = await inbox(talk);
    expect(await opened(imap, '78')).toBe('gone');
    expect(await opened(imap, '79')).toBe('gone');
    // Nothing of a mail was asked for.
    expect(said.filter((command) => command.includes('FETCH'))).toEqual([]);

    const before = signed.length;
    for (const id of ['', '0', '077', 'abc', '77 OR ALL', '77\r\na1 DELETE INBOX', 77, null]) {
      expect(await opened(imap, id), JSON.stringify(id)).toBe('gone');
    }
    expect(await opened(imap, '9'.repeat(21))).toBe('gone');
    expect(signed).toHaveLength(before);
  });

  it('says where an answer goes: to the newest mail of another person', async () => {
    const own = { thread: '77', subject: 'GritShip', from: olive, sent: true };
    const { imap } = await inbox([
      { date: ago(9), thread: '77', subject: 'GritShip', from: kim },
      { date: ago(8), ...own },
      {
        date: ago(7),
        thread: '77',
        subject: 'GritShip',
        from: ['A form', 'no-reply', 'forms.example.net'],
        answers: ['Sam', 'Sam', 'Example.org'],
      },
      { date: ago(6), ...own },
    ]);
    expect(await opened(imap)).toMatchObject({ to: 'sam@example.org' });

    // An address that has not the form of one leads nowhere, and the sender is asked.
    const { imap: odd } = await inbox([
      { date: ago(9), thread: '77', from: kim, answers: ['Sam', 'sam, other', 'example.org'] },
    ]);
    expect(await opened(odd)).toMatchObject({ to: 'kim@example.org' });

    const { imap: alone } = await inbox([
      { date: ago(9), ...own },
      { date: ago(8), thread: '77', subject: 'GritShip', from: ['', '', ''] },
    ]);
    expect(await opened(alone)).toMatchObject({ to: null });
  });

  it('knows a mail that the owner sent from another address of the account', async () => {
    const from: Mailed['from'] = ['Thing Support', 'support', 'thing.example'];
    const second: Mailed = { date: ago(10), subject: 'Re: GritShip is slow', thread: '77', from };
    const shown = async (mail: Mailed) => opened((await inbox([...talk, mail])).imap);

    expect(await shown({ ...second, sent: true })).toMatchObject({
      to: 'kim@example.org',
      messages: [{ own: false }, { own: true }, { own: false }, { own: true }],
    });
    // The owner can have set that answers to that address come to the one of the account.
    const back = { ...second, sent: true, answers: olive };
    expect(await shown(back)).toMatchObject({ to: 'kim@example.org' });
    // The same address without the label is a person who wrote to the owner.
    expect(await shown(second)).toMatchObject({ to: 'support@thing.example' });
  });

  // A form on the site of the owner can send through the account, in the name of a visitor.
  it('takes a mail that asks for answers at another person as the one of that person', async () => {
    const { imap } = await inbox([
      {
        date: ago(5),
        subject: 'GritShip for our team',
        thread: '77',
        sent: true,
        from: ['A form', 'hello', 'thing.example'],
        answers: ['Kim Reader', 'kim', 'example.org'],
      },
    ]);
    expect(await opened(imap)).toMatchObject({ to: 'kim@example.org', messages: [{ own: false }] });
  });

  it('shows the 20 newest mails, and no draft', async () => {
    const mails = Array.from({ length: 25 }, (_, at) => ({
      date: ago(100 - at),
      subject: 'GritShip',
      thread: '77',
      from: kim,
      parts: [plain(`Mail ${at}`)],
    }));
    const draft = { date: ago(1), thread: '77', sent: true, from: olive, flags: '\\Seen \\Draft' };
    const { imap } = await inbox([...mails, draft]);

    const got = await opened(imap);

    expect(got).toMatchObject({
      to: 'kim@example.org',
      messages: Array.from({ length: 20 }, (_, at) => ({ text: `Mail ${at + 5}` })),
    });
  });

  it('keeps the lines of a text, cuts it, and keeps no letter that steers a screen', async () => {
    const head = `On${hidden}e\ttwo  \r\n\u001b[2J\u0007\u0008three\rfour\u2028five\n\n\n\n\n`;
    const { imap, said } = await inbox([
      {
        date: ago(1),
        thread: '77',
        subject: 'GritShip',
        parts: [plain(bytes(`\r\n ${head}${'é'.repeat(30_000)}`))],
      },
    ]);

    const shown = 'One two\n[2Jthree\nfour\nfive\n\n';
    expect(await opened(imap)).toMatchObject({
      messages: [{ text: `${shown}${'é'.repeat(20_000 - shown.length)}` }],
    });
    // The rest of a long mail stays where it is.
    expect(said.filter((command) => command.includes('BODY.PEEK[TEXT]<0.131072>'))).toHaveLength(1);
  });

  it('is not held up by a mail of spaces', async () => {
    const spaces = ' '.repeat(100_000);
    const { imap } = await inbox([
      { date: ago(1), subject: 'GritShip', thread: '77', from: kim, parts: [plain(`a${spaces}b`)] },
    ]);
    const began = performance.now();
    expect(await opened(imap)).toMatchObject({
      messages: [{ text: `a${spaces.slice(1, 20_000)}` }],
    });
    // It took 12 seconds, and the whole app waited.
    expect(performance.now() - began).toBeLessThan(3_000);
  });

  it('shows what came in when Gmail names no mailbox that holds every mail', async () => {
    const { imap, said } = await inbox(talk, { 'LIST "" "*"': 'OK Success' });

    expect(await opened(imap)).toMatchObject({
      messages: [{ date: ago(50) }, { date: ago(20) }],
    });
    expect(said.filter((command) => command.startsWith('EXAMINE'))).toEqual(['EXAMINE INBOX']);
  });

  it('says why it opens nothing, and takes no refusal for a conversation that is gone', async () => {
    for (const command of ['LIST "" "*"', 'EXAMINE', 'UID SEARCH', 'UID FETCH']) {
      const { imap } = await inbox(talk, { [command]: `NO what ${PASS} may hold` });
      expect(await opened(imap), command).toBe('failed');
    }
    const { imap, said } = await inbox(talk);
    remove('gmail', io.root);
    expect(await opened(imap)).toBe('none');
    expect(said).toEqual([]);
  });

  it('writes no word about a conversation, and keeps nothing of it', async () => {
    const { imap } = await inbox(talk);
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => {}),
    );
    const written = [vi.spyOn(fs, 'write'), vi.spyOn(fs, 'writeSync')];
    // A test before this one can have left its spies, and they saw the connection being stored.
    for (const spy of written) spy.mockClear();

    const answers = [
      await conversations(terms, { ...io, imap }),
      await conversation('77', terms, { ...io, imap }),
    ];

    expect(answers.map(({ ok }) => ok)).toEqual([true, true]);
    for (const spy of [...spies, ...written]) expect(spy).not.toHaveBeenCalled();
    for (const form of forms(PASS)) expect(JSON.stringify(answers)).not.toContain(form);
    expect(fs.readdirSync(io.root)).toEqual(['mail.json']);
  });
});

describe('answer', () => {
  const first = '<a1@mail.example.org>';
  const second = '<b2@mail.gmail.com>';
  const third = '<c3@mail.example.org>';
  const talk: Mailed[] = [
    {
      date: ago(50),
      subject: 'GritShip is slow',
      thread: '77',
      from: kim,
      id: first,
      parts: [plain('GritShip takes a minute to open.')],
    },
    { date: ago(40), subject: 'Rent', thread: '78', parts: lunch },
    {
      date: ago(30),
      subject: 'Re: GritShip is slow',
      thread: '77',
      from: olive,
      sent: true,
      id: second,
      before: first,
      parts: [plain('We look at it.')],
    },
    {
      date: ago(20),
      subject: 'Re: GritShip is slow',
      thread: '77',
      from: kim,
      id: third,
      // A head can be folded over several lines.
      before: `${first}\r\n ${second}`,
      parts: [plain('Thanks. When?')],
    },
  ];
  const words = 'Hi Kim,\n\nNext week.\n\tOlive';
  /** The servers of a test: the one that gives out the mails, and the one that takes a letter. */
  const servers = async (mails: Mailed[] = talk, more: SMTPServerOptions = {}) => {
    const taking = await gmail(more);
    const giving = await inbox(mails);
    const at = { ...io, smtp: taking.smtp, imap: giving.imap };
    return { ...taking, asked: giving.said, at };
  };
  const answered = async (
    at: Io,
    more: { id?: unknown; to?: unknown; text?: unknown; terms?: string[] } = {},
  ) => {
    const { id = '77', to, text = words } = { to: 'kim@example.org', ...more };
    const got = await answer(id, to, text, more.terms ?? terms, at);
    return got.ok ? true : got.why;
  };
  const headOf = (letter = '') => letter.split('\r\n\r\n')[0]?.replace(/\r\n[ \t]+/g, ' ') ?? '';

  beforeEach(signedIn);
  afterEach(untouched);

  it('gives Gmail one letter with the words of the owner, as an answer to the newest mail of the other person', async () => {
    const { at, letters, said, asked } = await servers();

    expect(await answer('77', 'kim@example.org', words, terms, at)).toEqual({ ok: true });

    expect(letters).toHaveLength(1);
    const head = headOf(letters[0]);
    expect(head).toMatch(/^From: Olive Owner <owner@example\.com>$/m);
    expect(head).toMatch(/^To: kim@example\.org$/m);
    // The subject of the conversation, and no second "Re:".
    expect(head).toMatch(/^Subject: Re: GritShip is slow$/m);
    // These two lines put it into the conversation, in the mail program of each side.
    expect(head).toMatch(new RegExp(`^In-Reply-To: ${third}$`, 'm'));
    expect(head).toMatch(new RegExp(`^References: ${first} ${second} ${third}$`, 'm'));
    expect(head).not.toMatch(/^(?:cc|bcc|reply-to|x-mailer):/im);
    const [, ...rest] = (letters[0] ?? '').split('\r\n\r\n');
    expect(rest.join('\r\n\r\n').trimEnd()).toBe(words.replaceAll('\n', '\r\n'));
    expect(said.at(-1)).toMatchObject({ user: 'owner@example.com', pass: PASS });
    expect(letters[0]).not.toContain(PASS);
    // It looked at the conversation in the mailbox that holds the answers of the owner too, and
    // asked for no text of a mail.
    expect(asked.filter((command) => /^EXAMINE|SEARCH/.test(command))).toEqual([
      `EXAMINE "${ALL}"`,
      'UID SEARCH X-GM-THRID 77 OR OR SUBJECT gritship BODY gritship OR SUBJECT www.gritship.com BODY www.gritship.com',
      'UID SEARCH X-GM-THRID 77 UNDRAFT',
    ]);
    expect(asked.filter((command) => command.includes('FETCH'))).toEqual([
      'UID FETCH 1,3,4 (ENVELOPE INTERNALDATE X-GM-MSGID X-GM-LABELS UID BODY.PEEK[HEADER.FIELDS (references)])',
    ]);
  });

  it('goes where the mail asks for an answer, and adds "Re:" to a subject without one', async () => {
    const asks: Mailed = {
      date: ago(5),
      subject: 'GritShip for our team',
      thread: '80',
      from: ['A form', 'no-reply', 'forms.example.net'],
      answers: ['Kim Reader', 'kim', 'example.org'],
      id: '<f9@forms.example.net>',
    };
    const { at, letters } = await servers([asks]);

    // The address that the owner saw is the one of the form: nothing goes out.
    expect(await answered(at, { id: '80', to: 'no-reply@forms.example.net' })).toBe('changed');
    expect(letters).toEqual([]);
    expect(await answered(at, { id: '80' })).toBe(true);
    const head = headOf(letters[0]);
    expect(head).toMatch(/^To: kim@example\.org$/m);
    expect(head).toMatch(/^Subject: Re: GritShip for our team$/m);
    expect(head).toMatch(/^References: <f9@forms\.example\.net>$/m);
  });

  it('goes to the other person after a mail that the owner sent from another address', async () => {
    const second: Mailed = {
      date: ago(1),
      subject: 'Re: GritShip is slow',
      thread: '77',
      sent: true,
      from: ['Thing Support', 'support', 'thing.example'],
      id: '<e5@mail.thing.example>',
    };
    const { at, letters } = await servers([...talk, second]);

    expect(await answered(at)).toBe(true);
    expect(headOf(letters[0])).toMatch(/^To: kim@example\.org$/m);
  });

  it('sends nothing when a newer mail made the answer one to another person', async () => {
    const newer: Mailed = {
      date: ago(1),
      subject: 'Re: GritShip is slow',
      thread: '77',
      from: ['Sam Other', 'sam', 'example.net'],
      id: '<d4@mail.example.net>',
    };
    const { at, letters, said } = await servers([...talk, newer]);

    expect(await answered(at)).toBe('changed');
    expect(await answered(at, { to: undefined })).toBe('changed');
    expect(letters).toEqual([]);
    // Nobody signed in to the server that sends.
    expect(said).toEqual([]);
    expect(await answered(at, { to: 'sam@example.net' })).toBe(true);
  });

  it('answers in no conversation that does not name the product, and in none without another person', async () => {
    const alone: Mailed = {
      date: ago(3),
      subject: 'GritShip notes',
      thread: '81',
      from: olive,
      sent: true,
    };
    const nameless: Mailed = {
      date: ago(2),
      subject: 'GritShip',
      thread: '82',
      from: ['Nobody', 'no body', 'example.org'],
    };
    const { at, letters, said, asked } = await servers([...talk, alone, nameless]);

    expect(await answered(at, { id: '78' })).toBe('gone');
    expect(await answered(at, { id: '99' })).toBe('gone');
    expect(await answered(at, { id: '81', to: 'owner@example.com' })).toBe('nobody');
    expect(await answered(at, { id: '82', to: null })).toBe('nobody');
    expect(letters).toEqual([]);
    expect(said).toEqual([]);

    const before = asked.length;
    for (const id of ['', '077', '77 OR ALL', '7'.repeat(21), 77, null, ['77']]) {
      expect(await answered(at, { id }), JSON.stringify(id)).toBe('gone');
    }
    // What does not have the form of a number of Gmail opens no connection.
    expect(asked).toHaveLength(before);
  });

  it('takes the words of the owner as they are, or not at all', async () => {
    const { at, letters, said, asked } = await servers();
    const long = 'a'.repeat(ANSWER);

    for (const text of [
      '',
      ' \n\t ',
      'Hi\u0000',
      'Hi\rthere',
      'Hi \u001b[2J',
      '\ud800',
      `${long}a`,
      7,
      null,
    ]) {
      expect(await answered(at, { text }), JSON.stringify(text).slice(0, 30)).toBe('draft');
    }
    // No server heard of an answer that cannot go out.
    expect(asked).toEqual([]);
    expect(said).toEqual([]);

    expect(await answered(at, { text: long })).toBe(true);
    expect(await answered(at, { text: 'Grüße, Zoë!\n\n.\nBis bald 👋' })).toBe(true);
    expect(letters).toHaveLength(2);
    // nodemailer writes such a letter in a form that every server takes, and the same words arrive.
    const letter = letters[1] ?? '';
    expect(letter).toMatch(/^Content-Transfer-Encoding: quoted-printable$/m);
    const bytes = letter
      .slice(letter.indexOf('\r\n\r\n') + 4)
      .trimEnd()
      .replace(/=\r\n/g, '')
      .replace(/=([\dA-F]{2})/g, (_, code: string) => String.fromCharCode(parseInt(code, 16)));
    expect(Buffer.from(bytes, 'latin1').toString('utf8')).toBe(
      'Grüße, Zoë!\r\n\r\n.\r\nBis bald 👋',
    );
  });

  it('lets no word of a stranger add a line to the head of the answer', async () => {
    const odd: Mailed = {
      date: ago(2),
      subject: 'GritShip\r\nBcc: thief@example.net',
      thread: '83',
      from: kim,
      // A name with a space cannot stand in the head, and the mail is answered without it.
      id: '<x y@mail.example.org>',
      before: `<ok@mail.example.org> <${'n'.repeat(300)}@example.org> <bad"\u0001@example.org>`,
    };
    const { at, letters } = await servers([odd]);

    expect(await answered(at, { id: '83' })).toBe(true);
    const head = headOf(letters[0]);
    expect(head).toMatch(/^Subject: Re: GritShip Bcc: thief@example\.net$/m);
    expect(head).not.toMatch(/^bcc:/im);
    expect(head).not.toMatch(/^(?:in-reply-to|references):/im);
  });

  it('carries the names of the last 20 mails before it, and no more', async () => {
    const many = Array.from({ length: 30 }, (_, n) => `<m${n}@mail.example.org>`);
    const long: Mailed = {
      date: ago(2),
      subject: 'GritShip',
      thread: '84',
      from: kim,
      id: third,
      before: `<n o@example.org> ${many.join(' ')}`,
    };
    const { at, letters } = await servers([long]);

    expect(await answered(at, { id: '84' })).toBe(true);
    expect(headOf(letters[0])).toMatch(
      new RegExp(`^References: ${[...many.slice(-20), third].join(' ')}$`, 'm'),
    );
  });

  it('says why Gmail did not take the answer, and when nobody can tell', async () => {
    const refusing = await servers(talk, {
      onData: (stream, _, done) => {
        stream.resume().on('end', () => done(reply(550, `5.7.1 Not this one. ${PASS}`)));
      },
    });
    const refused = await answer('77', 'kim@example.org', words, terms, refusing.at);
    expect(refused).toEqual({ ok: false, why: 'refused' });

    let cut = () => {};
    const silent = await servers(talk, {
      // The whole letter is there, and the answer never comes.
      onData: (stream) => void stream.resume().on('end', () => cut()),
    });
    cut = silent.cut;
    expect(await answered(silent.at)).toBe('unsure');
  });

  it('says why it could not look at the conversation, and sends nothing then', async () => {
    const taking = await gmail();
    for (const command of ['LIST "" "*"', 'EXAMINE', 'UID SEARCH', 'UID FETCH']) {
      const { imap } = await inbox(talk, { [command]: `NO what ${PASS} may hold` });
      expect(await answered({ ...io, smtp: taking.smtp, imap }), command).toBe('failed');
    }
    const { at, asked } = await servers();
    expect(await answered(at, { terms: [] })).toBe('terms');
    remove('gmail', io.root);
    expect(await answered(at)).toBe('none');
    expect(asked).toEqual([]);
    expect(taking.letters).toEqual([]);
    expect(taking.said).toEqual([]);
  });

  it('writes no word about an answer, and keeps nothing of it', async () => {
    const { at } = await servers();
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => {}),
    );
    const written = [vi.spyOn(fs, 'write'), vi.spyOn(fs, 'writeSync')];
    for (const spy of written) spy.mockClear();

    expect(await answered(at)).toBe(true);

    for (const spy of [...spies, ...written]) expect(spy).not.toHaveBeenCalled();
    expect(fs.readdirSync(io.root)).toEqual(['mail.json']);
  });
});

describe('the inboxes of Resend', () => {
  const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  interface Sent {
    id: string;
    out?: boolean;
    to?: string;
    from?: string;
    asks?: string[];
    subject?: string | null;
    text?: string | null;
    at: string;
  }
  interface Held {
    id: string;
    address: string;
    threads: { id: string; mails: Sent[] }[];
  }
  /** An account of Resend with two inboxes: one at the site of the product, and one elsewhere. */
  const account = (): Held[] => [
    {
      id: uid(1),
      address: 'support@mail.example.com',
      threads: [
        {
          id: uid(11),
          mails: [
            {
              id: uid(111),
              from: 'Kim Reader <kim@example.org>',
              subject: 'My card',
              text: 'It fails.',
              at: ago(50),
            },
            {
              id: uid(112),
              out: true,
              from: 'support@mail.example.com',
              subject: 'Re: My card',
              text: 'We look.',
              at: ago(40),
            },
            {
              id: uid(113),
              from: '"Reader, Kim" <kim@example.org>',
              subject: 'Re: My card',
              text: null,
              at: ago(30),
            },
          ],
        },
        {
          id: uid(12),
          mails: [
            {
              id: uid(121),
              from: 'old@example.org',
              subject: 'Long ago',
              text: 'Hi',
              at: ago(31 * 24),
            },
          ],
        },
      ],
    },
    {
      id: uid(2),
      address: 'me@other.example.net',
      threads: [
        {
          id: uid(21),
          mails: [
            {
              id: uid(211),
              from: 'sam@example.net',
              subject: 'About GritShip',
              text: 'A question.',
              at: ago(20),
            },
          ],
        },
        {
          id: uid(22),
          mails: [
            {
              id: uid(221),
              from: 'pat@example.net',
              subject: 'Lunch',
              text: 'On Friday?',
              at: ago(10),
            },
          ],
        },
      ],
    },
  ];
  const whole = (address: string) => address.endsWith('@mail.example.com');
  /** Stands in for the inboxes of Resend. `per` is how many mails it gives at a time. */
  const serving = async (held: Held[] = account(), per = 100) => {
    const replies: { path: string; body: unknown; once: unknown }[] = [];
    const list = (response: http.ServerResponse, data: unknown[], more = false) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', has_more: more, data }));
    };
    const row = ({ id, mails }: Held['threads'][number]) => ({
      id,
      subject: mails.at(-1)?.subject ?? null,
      from: mails.at(-1)?.from ?? null,
      to: mails.at(-1)?.to ? [mails.at(-1)?.to] : [],
      received_at: mails.at(-1)?.at,
      read: false,
    });
    const server = await resend((asked, response) => {
      const url = new URL(asked.path ?? '', 'http://resend');
      const [, root, inbox, , thread, , mail, last] = url.pathname.split('/');
      const box = held.find(({ id }) => id === inbox);
      const talk = box?.threads.find(({ id }) => id === thread);
      if (
        asked.method === 'POST' &&
        last === 'reply' &&
        talk?.mails.some(({ id }) => id === mail)
      ) {
        replies.push({
          path: url.pathname,
          body: JSON.parse(asked.body),
          once: asked.headers['idempotency-key'],
        });
        response.writeHead(200, { 'content-type': 'application/json' });
        return response.end(`{"id":"${uid(999)}"}`);
      }
      if (asked.method !== 'GET' || root !== 'inboxes')
        return no(405, 'method_not_allowed', 'No.')(asked, response);
      if (!inbox) {
        return list(
          response,
          held.map(({ id, address }) => ({ id, name: 'An inbox', email_address: address })),
        );
      }
      if (!box) return no(404, 'not_found', 'Inbox not found.')(asked, response);
      if (thread === 'search') {
        const term = (url.searchParams.get('query') ?? '').replace(/^"|"$/g, '').toLowerCase();
        const has = ({ mails }: Held['threads'][number]) =>
          mails.some(({ subject, text }) => `${subject} ${text}`.toLowerCase().includes(term));
        return list(response, box.threads.filter(has).map(row));
      }
      if (!thread) return list(response, box.threads.map(row).reverse());
      if (!talk) return no(404, 'not_found', 'Thread not found.')(asked, response);
      const after = url.searchParams.get('after');
      const from = after ? talk.mails.findIndex(({ id }) => id === after) + 1 : 0;
      const page = talk.mails.slice(from, from + per);
      return list(
        response,
        page.map(({ id, out, to, from: by, asks = [], subject = null, text = null, at: when }) => ({
          id,
          direction: out ? 'outbound' : 'inbound',
          from: by,
          to: [to ?? box.address],
          reply_to: asks,
          subject,
          text,
          html: '<style>p { margin: 0 }</style><p>Only a page.</p>',
          received_at: when,
        })),
        from + per < talk.mails.length,
      );
    });
    return { ...server, replies, at: { ...io, api: server.api } };
  };
  const paths = (asked: Asked[]) => asked.map(({ method, path }) => `${method} ${path}`);

  beforeEach(() => connect(api, io));

  it('limits project reads and replies to the selected sender even with a shared key', async () => {
    const local = projectMail('alpha');
    await connect({ ...api, address: 'support@mail.example.com' }, local);
    const { at, asked } = await serving();
    const scoped = { ...at, project: 'alpha' };
    const found = await threads(terms, whole, scoped);
    expect(found).toMatchObject({ ok: true, conversations: [{ id: uid(1) + ':' + uid(11) }] });
    const other = uid(2) + ':' + uid(21);
    expect(await thread(other, terms, whole, scoped)).toEqual({ ok: false, why: 'gone' });
    expect(await respond(other, 'sam@example.net', 'Thanks', terms, whole, scoped)).toEqual({
      ok: false,
      why: 'gone',
    });
    expect(asked.every((x) => x.method === 'GET' && !x.path?.includes(uid(2)))).toBe(true);
  });

  describe('threads', () => {
    it('checks the actual Resend original and all pages before offering a follow-up', async () => {
      const draft = pitch('resend');
      const local = projectMail('alpha');
      const held = account();
      const box = held[1]!;
      await connect({ ...api, address: box.address }, { ...local, now: () => new Date(ago(100)) });
      const original = {
        id: uid(701),
        at: ago(72),
        subject: draft.subject,
        text: draft.body,
        from: box.address,
        out: true,
        to: draft.email,
      };
      const mails: Sent[] = [original];
      box.threads = [{ id: uid(71), mails }];
      const { api: address, replies } = await serving(held, 1);
      const rich = { ...local, api: address, pitches: [draft] };
      const id = uid(2) + ':' + uid(71);
      expect(await threads(terms, whole, { ...rich, followUp: 42 })).toMatchObject({
        conversations: [{ id, own: true, address: draft.email, pitch: 42, canFollowUp: true }],
      });
      box.threads.push({
        id: uid(72),
        mails: [{ ...original, id: uid(712), subject: 'A separate note', at: ago(60) }],
      });
      expect(await threads(terms, whole, { ...rich, followUp: 42 })).toMatchObject({
        conversations: [{ id, canFollowUp: false }],
      });
      box.threads.pop();
      mails.push({ id: uid(702), at: ago(8), from: draft.email, text: 'Please stop emailing me.' });
      expect(await threads(terms, whole, rich)).toMatchObject({
        conversations: [
          {
            id,
            own: false,
            unread: true,
            pitch: 42,
            replied: true,
            optedOut: true,
            canFollowUp: false,
          },
        ],
      });
      expect(await thread(id, terms, whole, rich)).toMatchObject({ ok: true, to: draft.email });
      mails.push({
        id: uid(703),
        at: ago(6),
        from: box.address,
        to: draft.email,
        out: true,
        subject: 'Re: ' + draft.subject,
      });
      expect(await threads(terms, whole, rich)).toMatchObject({
        conversations: [
          { id, own: true, pitch: 42, replied: true, followedUp: true, canFollowUp: false },
        ],
      });
      original.to = 'unrelated@example.org';
      expect(await threads(terms, whole, rich)).toEqual({ ok: true, conversations: [] });
      expect(await thread(id, terms, whole, rich)).toEqual({ ok: false, why: 'gone' });
      expect(await respond(id, draft.email, 'Thank you', terms, whole, rich)).toEqual({
        ok: false,
        why: 'gone',
      });
      expect(replies).toHaveLength(0);
    });

    it('retains the sender boundary for tracking and never infers a pitch from the contact alone', async () => {
      const draft = pitch('resend');
      const local = projectMail('alpha');
      const held = account();
      await connect({ ...api, address: held[0]!.address }, local);
      const { api: address, asked } = await serving(held);
      const rich = { ...local, api: address, pitches: [draft] };
      const result = await threads(terms, whole, rich);
      expect(result).toMatchObject({ conversations: [{ own: false, unread: true }] });
      expect(result.ok && result.conversations[0]?.pitch).toBeUndefined();
      expect(asked.every((r) => r.method === 'GET' && !r.path?.includes(uid(2)))).toBe(true);
    });

    it('lists all of an inbox at the site of the product, and of another inbox what names a term', async () => {
      const { at, asked } = await serving();

      expect(await threads(terms, whole, at)).toEqual({
        ok: true,
        conversations: [
          {
            id: `${uid(2)}:${uid(21)}`,
            name: '',
            address: 'sam@example.net',
            subject: 'About GritShip',
            date: ago(20),
          },
          {
            id: `${uid(1)}:${uid(11)}`,
            name: 'Reader, Kim',
            address: 'kim@example.org',
            subject: 'Re: My card',
            date: ago(30),
          },
        ],
      });
      // It only reads, each time with the key and with nothing in the request.
      expect(paths(asked)).toEqual([
        'GET /inboxes?limit=100',
        `GET /inboxes/${uid(1)}/threads?limit=30`,
        `GET /inboxes/${uid(2)}/threads/search?limit=30&query=%22gritship%22`,
        `GET /inboxes/${uid(2)}/threads/search?limit=30&query=%22www.gritship.com%22`,
      ]);
      for (const one of asked) {
        expect(one.headers).toMatchObject({
          authorization: `Bearer ${KEY}`,
          'user-agent': 'GritShip',
        });
        expect(one.headers['idempotency-key']).toBeUndefined();
        expect(one.body).toBe('');
      }
    });

    it('cuts the words of a stranger to size, and takes no row that Resend did not name well', async () => {
      const held = account();
      const mails = (more: Partial<Sent>): Sent[] => [
        { id: uid(5), text: 'x', at: ago(1), ...more },
      ];
      held[0]!.threads = [
        {
          id: uid(31),
          mails: mails({
            from: `${'N'.repeat(200)} <a@example.org>`,
            subject: `A\u200b\r\n${'s'.repeat(300)}`,
          }),
        },
        { id: 'not-a-name', mails: mails({ from: 'b@example.org' }) },
        { id: uid(33), mails: mails({ from: 'c@example.org', at: 'when?' }) },
        {
          id: uid(34),
          mails: mails({ from: 'no address <javascript:alert(1)>', subject: null, at: ago(2) }),
        },
      ];
      const { at } = await serving(held);

      const got = await threads(['nothing-names-this'], whole, at);
      expect(got.ok && got.conversations.map(({ id }) => id.slice(-2))).toEqual(['31', '34']);
      const [first, last] = got.ok ? got.conversations : [];
      expect(first?.name).toBe('N'.repeat(80));
      expect(first?.subject).toBe(`A ${'s'.repeat(148)}`);
      expect(last).toMatchObject({ name: 'no address', address: '', subject: '' });
    });

    it('goes through five inboxes at most, and gives 30 conversations at most', async () => {
      const held: Held[] = Array.from({ length: 7 }, (_, n) => ({
        id: uid(n + 1),
        address: `box${n}@mail.example.com`,
        threads: Array.from({ length: 8 }, (__, m) => ({
          id: uid(100 * (n + 1) + m),
          mails: [
            {
              id: uid(9000 + 10 * n + m),
              from: 'x@example.org',
              text: 'x',
              at: ago(n * 10 + m + 1),
            },
          ],
        })),
      }));
      const { at, asked } = await serving(held);

      const got = await threads(terms, whole, at);
      expect(got.ok && got.conversations).toHaveLength(30);
      expect(got.ok && got.conversations[0]?.date).toBe(ago(1));
      expect(asked).toHaveLength(6);
    });

    it('says why it lists nothing, and never the words of Resend', async () => {
      const cases: [number, string, string, string][] = [
        [
          401,
          'restricted_api_key',
          `This API key is restricted to only send emails. ${KEY}`,
          'restricted',
        ],
        [401, 'missing_api_key', 'Missing API Key', 'signin'],
        [400, 'validation_error', 'API key is invalid', 'signin'],
        [403, 'restricted_api_key', 'API key is not active', 'signin'],
        [429, 'rate_limit_exceeded', 'Too many requests.', 'limit'],
        [429, 'daily_search_quota_exceeded', 'You have reached your daily search quota.', 'limit'],
        [404, 'not_found', 'Not found.', 'failed'],
        [422, 'validation_error', 'Invalid query.', 'failed'],
        [500, 'application_error', 'An unexpected error occurred.', 'failed'],
      ];
      for (const [status, name, message, why] of cases) {
        const { api: address } = await resend(no(status, name, message));
        const got = await threads(terms, whole, { ...io, api: address });
        expect(got, name).toEqual({ ok: false, why });
      }
      // A yes that is no list must not read as an empty inbox.
      const odd = await resend((_, response) => response.end('{"object":"list"}'));
      expect(await threads(terms, whole, { ...io, api: odd.api })).toEqual({
        ok: false,
        why: 'failed',
      });
      const port = await shut();
      expect(
        await threads(terms, whole, { ...io, api: `http://127.0.0.1:${port}/emails` }),
      ).toEqual({
        ok: false,
        why: 'offline',
      });
    });

    it('says that Resend was too slow, also when it stops in the middle of an answer', async () => {
      const soon = AbortSignal.timeout.bind(AbortSignal);
      const limit = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => soon(200));
      try {
        const half = await resend((_, response) => {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.write('{"object":"list","da');
        });
        expect(await threads(terms, whole, { ...io, api: half.api })).toEqual({
          ok: false,
          why: 'late',
        });
      } finally {
        limit.mockRestore();
      }
    });

    it('opens no key without a word to look for, without a connection, or against a server that proves nothing', async () => {
      const { at, asked } = await serving();
      const unseal = vi.fn(at.unseal);

      expect(await threads(['-', ''], whole, { ...at, unseal })).toEqual({
        ok: false,
        why: 'terms',
      });
      expect(unseal).not.toHaveBeenCalled();
      vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '0');
      expect(await threads(terms, whole, at)).toEqual({ ok: false, why: 'certificate' });
      vi.unstubAllEnvs();
      const locked = { ...at, unseal: () => Promise.reject(new Error('no')) };
      expect(await threads(terms, whole, locked)).toEqual({ ok: false, why: 'locked' });
      remove('resend', io.root);
      expect(await threads(terms, whole, at)).toEqual({ ok: false, why: 'none' });
      expect(asked).toEqual([]);
    });
  });

  describe('thread', () => {
    it('gives the mails of a conversation, the oldest first, with the answers that went out', async () => {
      const { at, asked } = await serving();

      expect(await thread(`${uid(1)}:${uid(11)}`, terms, whole, at)).toEqual({
        ok: true,
        subject: 'Re: My card',
        from: 'support@mail.example.com',
        to: 'kim@example.org',
        messages: [
          {
            own: false,
            name: 'Kim Reader',
            address: 'kim@example.org',
            date: ago(50),
            text: 'It fails.',
          },
          {
            own: true,
            name: '',
            address: 'support@mail.example.com',
            date: ago(40),
            text: 'We look.',
          },
          // A mail without plain text. The others have both forms.
          {
            own: false,
            name: 'Reader, Kim',
            address: 'kim@example.org',
            date: ago(30),
            text: 'Only a page.',
          },
        ],
      });
      expect(paths(asked)).toEqual([
        'GET /inboxes?limit=100',
        `GET /inboxes/${uid(1)}/threads/${uid(11)}/emails?limit=100`,
      ]);
    });

    it('opens a conversation of another inbox only when it names a term', async () => {
      const { at, asked } = await serving();

      expect(await thread(`${uid(2)}:${uid(21)}`, terms, whole, at)).toMatchObject({
        ok: true,
        from: 'me@other.example.net',
        to: 'sam@example.net',
      });
      expect(await thread(`${uid(2)}:${uid(22)}`, terms, whole, at)).toEqual({
        ok: false,
        why: 'gone',
      });
      // The mails of that one were never asked for.
      expect(paths(asked).filter((path) => path.includes(uid(22)))).toEqual([]);
    });

    it('opens nothing for a name that Resend did not give, and asks nothing for one without its form', async () => {
      const { at, asked } = await serving();

      expect(await thread(`${uid(7)}:${uid(11)}`, terms, whole, at)).toEqual({
        ok: false,
        why: 'gone',
      });
      expect(await thread(`${uid(1)}:${uid(77)}`, terms, whole, at)).toEqual({
        ok: false,
        why: 'gone',
      });
      const before = asked.length;
      for (const id of [
        uid(11),
        `${uid(1)}:`,
        `${uid(1)}:../../emails`,
        `${uid(1)}:${uid(11)}/reply`,
        `${uid(1)}:${uid(11)}?x=1`,
        7,
        null,
      ]) {
        expect(await thread(id, terms, whole, at), JSON.stringify(id)).toEqual({
          ok: false,
          why: 'gone',
        });
      }
      expect(asked).toHaveLength(before);
    });

    it('says where an answer goes: where the newest mail of the other person asks for it', async () => {
      const held = account();
      const mails = held[0]!.threads[0]!.mails;
      mails.push({
        id: uid(114),
        from: 'A form <no-reply@forms.example.net>',
        asks: ['Kim <kim@example.org>'],
        text: 'x',
        at: ago(5),
      });
      const one = await serving(held);
      expect(await thread(`${uid(1)}:${uid(11)}`, terms, whole, one.at)).toMatchObject({
        to: 'kim@example.org',
      });

      // Resend would send to both, and the owner is shown one address.
      mails.at(-1)!.asks = ['kim@example.org', 'sam@example.net'];
      const two = await serving(held);
      expect(await thread(`${uid(1)}:${uid(11)}`, terms, whole, two.at)).toMatchObject({
        to: null,
      });

      held[0]!.threads[0]!.mails = [
        { id: uid(115), out: true, from: 'support@mail.example.com', text: 'x', at: ago(5) },
      ];
      const none = await serving(held);
      expect(await thread(`${uid(1)}:${uid(11)}`, terms, whole, none.at)).toMatchObject({
        to: null,
      });
    });

    // The newest mail decides where an answer goes, so the order is not taken on trust.
    it('puts the mails in order itself, whatever order Resend gives them in', async () => {
      const held = account();
      held[0]!.threads[0]!.mails.reverse();
      const { at, replies } = await serving(held);
      const id = `${uid(1)}:${uid(11)}`;

      const got = await thread(id, terms, whole, at);
      expect(got.ok && got.messages.map(({ date }) => date)).toEqual([ago(50), ago(40), ago(30)]);
      expect(got.ok && got.subject).toBe('Re: My card');
      expect(await respond(id, 'kim@example.org', 'Hello.', terms, whole, at)).toEqual({
        ok: true,
      });
      expect(replies.map(({ path }) => path)).toEqual([
        `/inboxes/${uid(1)}/threads/${uid(11)}/emails/${uid(113)}/reply`,
      ]);
    });

    it('reads a long conversation page after page, and shows its 20 newest mails', async () => {
      const held = account();
      held[0]!.threads[0]!.mails = Array.from({ length: 25 }, (_, n) => ({
        id: uid(500 + n),
        from: 'kim@example.org',
        text: `Mail ${n}`,
        at: ago(100 - n),
      }));
      const { at, asked } = await serving(held, 10);

      const got = await thread(`${uid(1)}:${uid(11)}`, terms, whole, at);
      expect(got.ok && got.messages.map(({ text }) => text)).toEqual(
        Array.from({ length: 20 }, (_, n) => `Mail ${n + 5}`),
      );
      const mails = `GET /inboxes/${uid(1)}/threads/${uid(11)}/emails?limit=100`;
      expect(paths(asked).slice(1)).toEqual([
        mails,
        `${mails}&after=${uid(509)}`,
        `${mails}&after=${uid(519)}`,
      ]);

      // Without its newest mail a conversation cannot be answered, so it is not shown in part.
      const long = await serving(held, 4);
      expect(await thread(`${uid(1)}:${uid(11)}`, terms, whole, long.at)).toEqual({
        ok: false,
        why: 'failed',
      });
      expect(long.asked).toHaveLength(6);
    });
  });

  describe('respond', () => {
    const id = `${uid(1)}:${uid(11)}`;
    const words = 'Hi Kim,\n\nIt works again.';
    const answered = async (at: Io, more: { id?: unknown; to?: unknown; text?: unknown } = {}) => {
      const got = await respond(
        more.id ?? id,
        'to' in more ? more.to : 'kim@example.org',
        'text' in more ? more.text : words,
        terms,
        whole,
        at,
      );
      return got.ok ? true : got.why;
    };

    it('gives Resend the words of the owner, as an answer to the newest mail of the other person', async () => {
      const { at, asked, replies } = await serving();

      expect(await respond(id, 'kim@example.org', words, terms, whole, at)).toEqual({ ok: true });

      const path = `/inboxes/${uid(1)}/threads/${uid(11)}/emails/${uid(113)}/reply`;
      // The words and nothing else: Resend decides from the mail to whom they go, and from which address.
      expect(replies).toEqual([
        {
          path,
          body: { text: words },
          once: crypto
            .createHash('sha256')
            .update(JSON.stringify([path, words]))
            .digest('hex'),
        },
      ]);
      expect(paths(asked)).toEqual([
        'GET /inboxes?limit=100',
        `GET /inboxes/${uid(1)}/threads/${uid(11)}/emails?limit=100`,
        `POST ${path}`,
      ]);
      expect(asked.at(-1)?.headers).toMatchObject({
        authorization: `Bearer ${KEY}`,
        'content-type': 'application/json',
      });
    });

    it('names the same words to the same mail the same way, so that Resend sends them once', async () => {
      const { at, replies } = await serving();

      expect(await answered(at)).toBe(true);
      expect(await answered(at)).toBe(true);
      expect(await answered(at, { text: 'Other words.' })).toBe(true);
      const [first, second, third] = replies.map(({ once }) => once);
      expect(first).toMatch(/^[\da-f]{64}$/);
      expect(second).toBe(first);
      expect(third).not.toBe(first);
    });

    it('sends nothing when the answer would go elsewhere, to nobody, or in a conversation of another product', async () => {
      const held = account();
      const { at, replies, asked } = await serving(held);

      expect(await answered(at, { to: 'sam@example.net' })).toBe('changed');
      expect(await answered(at, { to: undefined })).toBe('changed');
      expect(await answered(at, { id: `${uid(2)}:${uid(22)}`, to: 'pat@example.net' })).toBe(
        'gone',
      );
      expect(await answered(at, { id: `${uid(1)}:${uid(77)}` })).toBe('gone');
      held[0]!.threads[0]!.mails.push({ id: uid(116), from: 'nobody', text: 'x', at: ago(1) });
      expect(await answered(at, { to: null })).toBe('nobody');
      expect(replies).toEqual([]);
      expect(paths(asked).filter((path) => path.startsWith('POST'))).toEqual([]);
    });

    it('takes the words of the owner as they are, or not at all, and asks nothing for words that cannot go out', async () => {
      const { at, asked, replies } = await serving();

      for (const text of ['', 'Hi\u0000', 'a'.repeat(ANSWER + 1), 7]) {
        expect(await answered(at, { text }), JSON.stringify(text).slice(0, 30)).toBe('draft');
      }
      for (const bad of ['', uid(11), `${uid(1)}:${uid(11)}/../x`, 7]) {
        expect(await answered(at, { id: bad })).toBe('gone');
      }
      expect(asked).toEqual([]);
      expect(await answered(at, { text: 'Grüße, Zoë!\n\tBis bald 👋' })).toBe(true);
      expect(replies[0]?.body).toEqual({ text: 'Grüße, Zoë!\n\tBis bald 👋' });
    });

    it('says why Resend did not take the answer, and when nobody can tell', async () => {
      const cases: [number, string, string, string][] = [
        [403, 'validation_error', 'The example.com domain is not verified.', 'sender'],
        [404, 'not_found', 'Email not found.', 'gone'],
        [500, 'application_error', `An unexpected error occurred. ${KEY}`, 'unsure'],
      ];
      for (const [status, name, message, why] of cases) {
        const inner = await serving();
        const outer = await resend((asked, response) => {
          if (asked.method === 'POST') return no(status, name, message)(asked, response);
          // What only reads goes on to the account.
          void fetch(new URL(asked.path ?? '', inner.api), {
            headers: { authorization: `Bearer ${KEY}` },
          })
            .then((answer) => answer.text())
            .then((body) => response.end(body));
        });
        const got = await respond(id, 'kim@example.org', words, terms, whole, {
          ...io,
          api: outer.api,
        });
        expect(got, name).toEqual({ ok: false, why });
      }
    });

    it('cannot tell whether the answer went out when the line breaks after it was given', async () => {
      const inner = await serving();
      const outer = await resend((asked, response) => {
        if (asked.method === 'POST') return void response.destroy();
        void fetch(new URL(asked.path ?? '', inner.api), {
          headers: { authorization: `Bearer ${KEY}` },
        })
          .then((answer) => answer.text())
          .then((body) => response.end(body));
      });

      expect(await answered({ ...io, api: outer.api })).toBe('unsure');
    });
  });

  it('asks Resend for nothing but to read its inboxes and to take an answer, and writes no word about it', async () => {
    const { at, asked } = await serving();
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => {}),
    );
    const written = [vi.spyOn(fs, 'write'), vi.spyOn(fs, 'writeSync')];
    for (const spy of written) spy.mockClear();

    const answers = [
      await threads(terms, whole, at),
      await thread(`${uid(1)}:${uid(11)}`, terms, whole, at),
      await respond(`${uid(1)}:${uid(11)}`, 'kim@example.org', 'Hello.', terms, whole, at),
    ];

    expect(answers.map(({ ok }) => ok)).toEqual([true, true, true]);
    // Nothing marks a mail as read, moves one or deletes one.
    for (const path of paths(asked)) {
      expect(path).toMatch(
        /^(?:GET \/inboxes(?:[/?]\S*)?|POST \/inboxes\/[\da-f-]{36}\/threads\/[\da-f-]{36}\/emails\/[\da-f-]{36}\/reply)$/,
      );
    }
    for (const spy of [...spies, ...written]) expect(spy).not.toHaveBeenCalled();
    for (const form of forms(KEY)) expect(JSON.stringify(answers)).not.toContain(form);
    expect(fs.readdirSync(io.root)).toEqual(['mail.json']);
  });
});
