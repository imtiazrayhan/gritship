// The mail connections, against servers that stand in for Gmail and for Resend on this Mac. The
// real code talks to them, over TLS where it talks to Gmail. No packet leaves the Mac. Every
// address and every secret here is made up.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { SMTPServer, type SMTPServerOptions } from 'smtp-server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connect, GMAIL, known, post, remove, RESEND, type Io, type Mail } from './mail';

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
    api: 'http://127.0.0.1:1/emails',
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

/** Every form in which a secret could show in clear. */
const forms = (secret: string) => [
  secret,
  Buffer.from(secret).toString('base64').replace(/=+$/, ''),
  Buffer.from(secret).toString('hex'),
];

describe('the servers', () => {
  it('are the real ones, written into the code', () => {
    expect(GMAIL).toEqual({ host: 'smtp.gmail.com', port: 465 });
    expect(RESEND).toBe('https://api.resend.com/emails');
  });
});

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

  it('gives the sign-in to no server whose certificate it cannot trust', async () => {
    const { smtp, said } = await gmail();

    const connected = await connect(google, { ...io, smtp: { ...smtp, ca: undefined } });

    expect(connected).toEqual({ ok: false, why: 'certificate' });
    expect(said).toEqual([]);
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

describe('post through Gmail', () => {
  /** A connection to the stand-in, made with a sign-in that works. */
  const joined = async (more: SMTPServerOptions = {}) => {
    const first = await gmail();
    await connect(google, { ...io, smtp: first.smtp });
    return gmail(more);
  };

  it('gives one letter in plain text, from the owner to one person', async () => {
    const { smtp, letters, said } = await joined();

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
    // The name of this Mac often holds the name of its user. A stranger could read it in the letter.
    expect(said.at(-1)?.host).toBe('[127.0.0.1]');
    expect(letters[0]).not.toContain(os.hostname());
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
