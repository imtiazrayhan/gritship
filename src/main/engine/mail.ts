// The mail connections of the owner, and the way an email goes out through one. These are the
// only two secrets that GritShip holds: an app password of Gmail, and an API key of Resend. The
// page sends a secret here once. From then on it is on the disk, encrypted with a key that is in
// the keychain of the Mac. It is read again for one email at a time, and goes to one server.
//
// No secret is in an answer, in a reason, in a log, or in a program that GritShip starts. What a
// server or a library says can hold anything, so none of it leaves this file: it becomes one of
// a fixed list of reasons.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import MailComposer from 'nodemailer/lib/mail-composer';
import SMTPConnection from 'nodemailer/lib/smtp-connection';
import type { Connected, Connection, Refusal, Service, Unposted } from '../../shared/mail';
import { isRecord } from './ask';
import { isDate } from './board';
import { line } from './profile';
import { projectsRoot } from './project';
import { addressOf, BODY, SUBJECT } from './signal';

/**
 * Where the secrets go. Both are written here and nowhere else, and nothing outside the code
 * changes them: no setting, and no variable of the environment.
 */
export const GMAIL = { host: 'smtp.gmail.com', port: 465 } as const;
export const RESEND = 'https://api.resend.com/emails';

const SERVICES = ['gmail', 'resend'] as const satisfies readonly Service[];

/**
 * The form of each secret. What does not have it is refused before anything is asked, so that a
 * password of the account itself, typed by mistake, goes nowhere.
 */
const SECRET: Record<Service, RegExp> = {
  gmail: /^[a-z\d]{16}$/i,
  resend: /^re_[\w-]{8,200}$/,
};

/** The letters of the name beside an address. */
const NAME = 80;

/** Turns a secret into bytes that say nothing without the key in the keychain, and back. */
export interface Vault {
  /** Null when this Mac cannot encrypt. */
  seal: (secret: string) => Promise<Buffer | null>;
  unseal: (sealed: Buffer) => Promise<string>;
}

export interface Io extends Vault {
  /** The folder of GritShip. */
  root: string;
  /** The mail server of Gmail. `ca` is a certificate to trust, which only a test has. */
  smtp: { host: string; port: number; ca?: string };
  /** The address of Resend that takes an email. */
  api: string;
  now: () => Date;
}

const home = path.dirname(projectsRoot);

const real = (io: Vault & Partial<Io>): Io => ({
  root: home,
  smtp: GMAIL,
  api: RESEND,
  now: () => new Date(),
  ...io,
});

/** A connection as it is on the disk. `secret` is what the vault made of it, as base64. */
type Kept = Pick<Connection, 'address' | 'name' | 'added'> & { secret: string };
type Saved = Partial<Record<Service, Kept>>;

const serviceOf = (value: unknown) => SERVICES.find((one) => one === value) ?? null;

/**
 * The name beside an address, on one line, or null. A sign that ends the name or begins an
 * address in the line of the sender could put another sender there.
 */
function nameOf(value: unknown): string | null {
  const name = line(value, NAME);
  return /[<>"\\]/.test(name) ? null : name;
}

const fileOf = (root: string) => path.join(root, 'mail.json');

/**
 * The connections on the disk. The file can be changed by hand, so each one is read like text
 * from outside, and one that does not show is no connection: the owner can connect it again.
 */
function load(root: string): Saved {
  let read: unknown;
  try {
    read = JSON.parse(fs.readFileSync(fileOf(root), 'utf8'));
  } catch {
    return {};
  }
  const saved: Saved = {};
  for (const service of SERVICES) {
    const one = isRecord(read) ? read[service] : null;
    if (!isRecord(one)) continue;
    const address = addressOf(one['address']);
    const name = nameOf(one['name']);
    const { added, secret } = one;
    if (!address || name === null || !isDate(added)) continue;
    if (typeof secret !== 'string' || !secret) continue;
    saved[service] = { address, name, added, secret };
  }
  return saved;
}

function save(root: string, saved: Saved): void {
  if (!Object.keys(saved).length) {
    fs.rmSync(fileOf(root), { force: true });
    return;
  }
  fs.mkdirSync(root, { recursive: true });
  // Written whole or not at all, and only the user of this Mac reads it.
  const whole = `${fileOf(root)}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(whole, JSON.stringify(saved, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(whole, fileOf(root));
  } finally {
    // Gone already when the file got its name.
    fs.rmSync(whole, { force: true });
  }
}

/** The connections as the page may know them. Each field is named, so that no secret slips in. */
const shown = (saved: Saved): Connection[] =>
  SERVICES.flatMap((service) => {
    const one = saved[service];
    return one ? [{ service, address: one.address, name: one.name, added: one.added }] : [];
  });

/** The connections of the owner, without their secrets. */
export const known = (root = home): Connection[] => shown(load(root));

/** Deletes a connection and its secret from the disk. Returns the connections that are left. */
export function remove(service: unknown, root = home): Connection[] {
  const saved = load(root);
  const one = serviceOf(service);
  if (one && saved[one]) {
    delete saved[one];
    save(root, saved);
  }
  return shown(saved);
}

/**
 * True for the ways in which Node.js says that a connection did not prove where it leads. Such a
 * connection is closed before anything was said on it.
 */
const untrusted = (code: string) =>
  /CERT|SELF_SIGNED|UNABLE_TO|^ERR_(?:TLS|SSL)|^EPROTO/.test(code);

/** What nodemailer adds to an error: its own code, the one of Node.js, and the reply of the server. */
type SmtpError = Error & {
  code?: string;
  originalCode?: string;
  responseCode?: number;
  response?: string;
};

/** Why Gmail did not do what it was asked. `given` is true once it had taken a part of a letter. */
function refusedByGmail(error: SmtpError, given: boolean): Refusal {
  const { code = '', originalCode = '', responseCode = 0, response = '' } = error;
  if (responseCode >= 400) {
    // A 4 in front means "not now". The limit of a day has a 5 there, and a code of its own.
    if (responseCode < 500 || /\b5\.4\.5\b/.test(response)) return 'limit';
    return code === 'EAUTH' ? 'signin' : 'refused';
  }
  // No reply to a letter that was given: it can be on its way.
  if (given) return 'unsure';
  if (untrusted(originalCode)) return 'certificate';
  return /^E(?:CONNECTION|TIMEDOUT|SOCKET|DNS)$/.test(code) ? 'offline' : 'failed';
}

/**
 * Signs in to Gmail and gives it a letter, or only signs in when there is none. Null when Gmail
 * said yes. The sign-in goes over TLS from the first byte.
 */
function throughGmail(
  { host, port, ca }: Io['smtp'],
  user: string,
  pass: string,
  letter?: { to: string; text: Buffer },
): Promise<Refusal | null> {
  return new Promise((resolve) => {
    let given = false;
    const server = new SMTPConnection({
      host,
      port,
      secure: true,
      // Said here, or a variable of the environment could turn the check off.
      tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2', ca },
      // Without this the name of this Mac goes into the letter, and a Mac is often named after
      // its user.
      name: '[127.0.0.1]',
      dnsTimeout: 15_000,
      connectionTimeout: 20_000,
      greetingTimeout: 20_000,
      socketTimeout: 60_000,
    });
    const end = (error?: Error | null) => {
      resolve(error ? refusedByGmail(error, given) : null);
      server.close();
    };
    server.on('error', end);
    // A connection can also end without an error. Nothing would answer then.
    server.on('end', () => end(Object.assign(new Error('closed'), { code: 'ECONNECTION' })));
    server.connect((unready) => {
      if (unready) return end(unready);
      server.login({ user, pass }, (refused) => {
        if (refused || !letter) return end(refused);
        // The letter is asked for when Gmail has said that it takes one, and not before. That
        // moment is all that tells a line that broke too early from one that broke too late.
        const text = Readable.from(
          (function* () {
            given = true;
            yield letter.text;
          })(),
        );
        server.send({ from: user, to: [letter.to] }, text, (error) => end(error));
      });
    });
  });
}

/** Why a request did not get an answer of Resend. Only what surely ended before it is certain. */
function unanswered(error: unknown): Refusal {
  // `fetch` puts what happened behind an error of its own. One that tried several addresses
  // holds a list.
  const cause = isRecord(error) ? error['cause'] : null;
  const list = isRecord(cause) && Array.isArray(cause['errors']) ? cause['errors'] : [];
  const { code, syscall } = (list[0] ?? cause ?? {}) as NodeJS.ErrnoException;
  if (untrusted(code ?? '')) return 'certificate';
  const early = syscall === 'connect' || syscall === 'getaddrinfo';
  return early || code === 'UND_ERR_CONNECT_TIMEOUT' ? 'offline' : 'unsure';
}

/** Why Resend did not take an email: https://resend.com/docs/api-reference/errors */
function refusedByResend(status: number, answer: unknown): Refusal {
  const field = (name: string) => String((isRecord(answer) && answer[name]) || '');
  if (status === 401 || /api_key/.test(field('name')) || /API key/i.test(field('message'))) {
    return 'signin';
  }
  if (status === 403 && field('name') === 'validation_error') return 'sender';
  if (status === 429) return 'limit';
  // 409: the word of this draft was used before, so an earlier try is on its way or went out.
  if (status === 409 || status >= 500) return 'unsure';
  return status >= 400 ? 'refused' : 'failed';
}

/** Gives Resend an email. Null when Resend took it. */
async function throughResend(
  api: string,
  { address, name }: Kept,
  key: string,
  mail: Mail,
  once: string,
): Promise<Refusal | null> {
  // This variable has Node.js trust every server, and `fetch` cannot be told otherwise.
  if (process.env['NODE_TLS_REJECT_UNAUTHORIZED'] === '0') return 'certificate';
  const sender = /[^\p{L}\p{M}\p{N} '-]/u.test(name) ? `"${name}"` : name;
  try {
    const response = await fetch(api, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        // Resend sends nothing twice under one key within 24 hours.
        'Idempotency-Key': once,
        // Resend refuses a request without one.
        'User-Agent': 'GritShip',
      },
      body: JSON.stringify({
        from: sender ? `${sender} <${address}>` : address,
        to: [mail.to],
        subject: mail.subject,
        text: mail.body,
      }),
      // The key goes to the address in the code and to no other.
      redirect: 'manual',
      signal: AbortSignal.timeout(60_000),
    });
    if (response.ok) return null;
    return refusedByResend(response.status, await response.json().catch(() => null));
  } catch (error) {
    return unanswered(error);
  }
}

/**
 * Connects Gmail or Resend. For Gmail the app password is tried with a sign-in that sends
 * nothing. Resend has no call that would try a key without sending: a key that may only send is
 * refused by every other one. So its key is kept untried, and the first email shows whether it
 * works. The new connection takes the place of an older one of the same kind.
 */
export async function connect(form: unknown, io: Vault & Partial<Io>): Promise<Connected> {
  const at = real(io);
  const no = (why: Exclude<Connected, { ok: true }>['why']): Connected => ({ ok: false, why });
  const service = isRecord(form) ? serviceOf(form['service']) : null;
  if (!isRecord(form) || !service) return no('failed');
  const address = addressOf(form['address']);
  if (!address) return no('address');
  const name = nameOf(form['name']);
  if (name === null) return no('name');
  // Google shows an app password in four groups, and the spaces are no part of it.
  const typed = typeof form['secret'] === 'string' ? form['secret'].trim() : '';
  const secret = service === 'gmail' ? typed.replace(/\s/g, '') : typed;
  if (!SECRET[service].test(secret)) return no('form');
  // Before the sign-in: a secret that cannot be stored need not be tried.
  const sealed = await at.seal(secret).catch(() => null);
  if (!sealed) return no('keychain');
  try {
    const refused = service === 'gmail' ? await throughGmail(at.smtp, address, secret) : null;
    if (refused) return no(refused);
    const added = at.now().toISOString();
    // Read again now: the other connection may have changed during the sign-in.
    const saved = {
      ...load(at.root),
      [service]: { address, name, added, secret: sealed.toString('base64') },
    };
    save(at.root, saved);
    return { ok: true, connections: shown(saved) };
  } catch {
    // The error of a library can hold what it was given, so it is told to nobody.
    return no('failed');
  }
}

/** One email in plain text, to one person. */
export interface Mail {
  to: string;
  subject: string;
  body: string;
}

/**
 * True when an email can go out as it is. An AI wrote it from pages of strangers. So it is
 * looked at once more here, where nothing stands between it and the server. Nothing in it is
 * corrected: what goes out is what the owner read.
 */
function sendable({ to, subject, body }: Mail): boolean {
  if (addressOf(to) !== to) return false;
  // A line break in a subject would begin another line of the head, such as a second receiver.
  if (!subject.trim() || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(subject)) return false;
  if (!body.trim() || /[^\P{Cc}\n]|\p{Cs}/u.test(body)) return false;
  return [...subject].length <= SUBJECT && [...body].length <= BODY;
}

/**
 * Gives one email to the server of a connection. Null when the server took it. For every reason
 * but `unsure`, the email did not go out. `once` names this email among all others: Resend sends
 * nothing twice under one name. Gmail has nothing like it.
 */
export async function post(
  service: Service,
  mail: Mail,
  once: string,
  io: Vault & Partial<Io>,
): Promise<Unposted | null> {
  const at = real(io);
  const kept = load(at.root)[service];
  if (!kept) return 'none';
  if (!sendable(mail)) return 'draft';
  let secret: string;
  try {
    secret = await at.unseal(Buffer.from(kept.secret, 'base64'));
  } catch {
    return 'locked';
  }
  if (service === 'resend') return throughResend(at.api, kept, secret, mail, once);
  const { address, name } = kept;
  const text = await new MailComposer({
    from: { name, address },
    to: mail.to,
    subject: mail.subject,
    text: mail.body,
  })
    .compile()
    .build();
  return throughGmail(at.smtp, address, secret, { to: mail.to, text });
}
