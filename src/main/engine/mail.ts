// The mail connections of the owner, the way an email goes out through one, and the way the newest
// mail of Gmail comes in. These are the only two secrets that GritShip holds: an app password of
// Gmail, and an API key of Resend. The page sends a secret here once. From then on it is on the
// disk, encrypted with a key that is in the keychain of the Mac. It is read again for one email, or
// for one look into the inbox, and goes to one server.
//
// No secret is in an answer, in a reason, in a log, or in a program that GritShip starts. What a
// server or a library says can hold anything, so none of it leaves this file: it becomes one of
// a fixed list of reasons.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { ImapFlow, type ImapFlowError, type MessageStructureObject } from 'imapflow';
import MailComposer from 'nodemailer/lib/mail-composer';
import SMTPConnection from 'nodemailer/lib/smtp-connection';
import type {
  Connected,
  Connection,
  Fetched,
  Received,
  Refusal,
  Service,
  Unfetched,
  Unposted,
} from '../../shared/mail';
import { isRecord } from './ask';
import { isDate, lines } from './board';
import { line } from './profile';
import { projectsRoot } from './project';
import { addressOf, BODY, SUBJECT } from './signal';

/**
 * Where the secrets go. All are written here and nowhere else, and nothing outside the code
 * changes them: no setting, and no variable of the environment.
 */
export const GMAIL = { host: 'smtp.gmail.com', port: 465 } as const;
export const INBOX = { host: 'imap.gmail.com', port: 993 } as const;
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
/** The letters of an optional plain-text email signature. */
const SIGNATURE = 300;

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
  /** The server of Gmail that gives out mail. */
  imap: Io['smtp'];
  /** The address of Resend that takes an email. */
  api: string;
  now: () => Date;
}

const home = path.dirname(projectsRoot);

const real = (io: Vault & Partial<Io>): Io => ({
  root: home,
  smtp: GMAIL,
  imap: INBOX,
  api: RESEND,
  now: () => new Date(),
  ...io,
});

/** A connection as it is on the disk. `secret` is what the vault made of it, as base64. */
type Kept = Pick<Connection, 'address' | 'name' | 'added' | 'signature'> & { secret: string };
type Saved = Partial<Record<Service, Kept>>;

const serviceOf = (value: unknown) => SERVICES.find((one) => one === value) ?? null;

const signatureOf = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const clean = lines(value, SIGNATURE);
  return clean || undefined;
};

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
    const signature = signatureOf(one['signature']);
    saved[service] = { address, name, added, secret, ...(signature ? { signature } : {}) };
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
    return one
      ? [
          {
            service,
            address: one.address,
            name: one.name,
            added: one.added,
            ...(one.signature ? { signature: one.signature } : {}),
          },
        ]
      : [];
  });

/** The connections of the owner, without their secrets. */
export const known = (root = home): Connection[] => shown(load(root));

/** Saves or clears the optional default signature of an existing mail connection. */
export function setSignature(service: unknown, signature: unknown, root = home): Connection[] {
  const saved = load(root);
  const one = serviceOf(service);
  if (one && saved[one]) {
    const clean = signatureOf(signature);
    if (clean) saved[one] = { ...saved[one], signature: clean };
    else {
      const rest = { ...saved[one] };
      delete rest.signature;
      saved[one] = rest;
    }
    save(root, saved);
  }
  return shown(saved);
}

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
    const existing = load(at.root);
    const signature =
      form['signature'] !== undefined
        ? signatureOf(form['signature'])
        : existing[service]?.signature;
    const saved = {
      ...existing,
      [service]: {
        address,
        name,
        added,
        secret: sealed.toString('base64'),
        ...(signature ? { signature } : {}),
      },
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

/** The days that a look into the inbox goes back, and the mails that it brings. */
export const DAYS = 14;
export const MAILS = 10;
/** The letters that are kept of the text of a mail. Its subject may have as many as `TITLE`. */
const TEXT = 600;
const TITLE = 150;
/**
 * The bytes that are asked for of a text: more than twice what its letters need when each one is
 * written as codes. A stranger decides how long a mail is, so the rest of it stays with Google.
 */
const BYTES = 16 * 1024;
/** The mails whose dates are compared: the ones that came last. More do not fit into one command. */
const LOOKED = 500;
/** How long a look into the inbox may take in all. */
const TIME = 30_000;
/**
 * How long the Mac may take to open the app password. It can ask the owner first, and Helm starts
 * a run also when nobody is there to answer.
 */
const ASK = 120_000;
const DAY = 24 * 60 * 60 * 1000;

/** What stands in place of the text of a mail that has only a page of HTML, or nothing. */
export const NO_TEXT = 'This mail has no plain text.';

/**
 * The form of a word to look for: the name of a project, or a host. It becomes part of a command,
 * so no letter passes that could end the word or begin another command.
 */
const TERM = /^[a-z\d][\w. -]{1,252}$/i;

/**
 * Words of a stranger, on one line and cut to size. A letter that cannot be seen is left out: it
 * could hide words from the owner, and many senders fill the start of a mail with such letters.
 */
const outside = (words: string | undefined, max: number) =>
  line((words ?? '').replace(/\p{Default_Ignorable_Code_Point}/gu, ''), max);

/**
 * The part of a mail that is its plain text, or null. A part with the name of a file is an
 * attachment, also where the mail shows it in place. So is a mail inside the mail.
 */
function plainOf(part: MessageStructureObject | undefined): MessageStructureObject | null {
  if (part?.type === 'text/plain') {
    const named = part.dispositionParameters?.['filename'] ?? part.parameters?.['name'];
    return part.disposition === 'attachment' || named ? null : part;
  }
  if (!part?.type.startsWith('multipart/')) return null;
  for (const child of part.childNodes ?? []) {
    const plain = plainOf(child);
    if (plain) return plain;
  }
  return null;
}

/** The bytes of a plain text as words. They can end in the middle of a letter. */
function decoded(bytes: Buffer, { encoding, parameters }: MessageStructureObject): string {
  let raw = bytes;
  const coded = bytes.toString('latin1');
  if (encoding === 'base64') raw = Buffer.from(coded, 'base64');
  if (encoding === 'quoted-printable') {
    const letters = coded
      .replace(/=\r?\n/g, '')
      .replace(/=([\dA-F]{2})/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16)));
    raw = Buffer.from(letters, 'latin1');
  }
  const words = (alphabet?: string) => new TextDecoder(alphabet).decode(raw, { stream: true });
  try {
    return words(parameters?.['charset']);
  } catch {
    // The mail names an alphabet that does not exist.
    return words();
  }
}

/** Why Gmail gave no mail. */
function unfetched(error: ImapFlowError): Unfetched {
  const { code = '', serverResponseCode = '', responseText = '' } = error;
  // "Not now", at the sign-in or later.
  if (/^(?:UNAVAILABLE|LIMIT|INUSE|OVERQUOTA|THROTTLED)$/i.test(serverResponseCode)) return 'limit';
  if (/too many|temporar/i.test(responseText)) return 'limit';
  if (error.authenticationFailed) {
    // Google has no code for an account that may not use IMAP. It says it in words.
    const shut = /\bIMAP\b/.test(responseText) && /enabled|disabled/i.test(responseText);
    return shut ? 'imap' : 'signin';
  }
  if (untrusted(code)) return 'certificate';
  // The names that Node.js has for a line that did not come about or broke, and the package's own.
  const broken = /^E(?:CONN|HOST|NET|PIPE|TIMEDOUT|NOTFOUND|AI_)|^(?:No|E|ClosedAfter)Connect/;
  return broken.test(code) || code === 'CONNECT_TIMEOUT' ? 'offline' : 'failed';
}

/** The newest mails of a client that is signed in, of those with a term in the subject or the text. */
async function newest(client: ImapFlow, terms: readonly string[], now: Date): Promise<Received[]> {
  // Opened to read: Gmail then lets this connection change nothing, and marks no mail as read.
  await client.mailboxOpen('INBOX', { readOnly: true });
  const since = now.getTime() - DAYS * DAY;
  const found = await client.search(
    {
      // A search knows days and no hours, and the days of a time zone of its own. So it starts one
      // day early, and the dates below decide.
      since: new Date(since - DAY),
      // Not in the whole mail. That has the line that says to whom it went, and an owner whose
      // address is at the host of the product would get every mail of the inbox.
      or: terms.flatMap((term) => [{ subject: term }, { body: term }]),
    },
    { uid: true, strict: true },
  );
  // The package says so when Gmail refused the search. That must not read as an empty inbox.
  if (!found) throw new Error('refused');
  if (!found.length) return [];
  // The numbers follow the order in which mails came into the inbox. An old mail that the owner
  // moved back there has a new one, so the date decides. It is Gmail's, and no word of the sender.
  const dated = await client.fetchAll(found.slice(-LOOKED), { internalDate: true }, { uid: true });
  const last = dated
    .map(({ uid, internalDate }) => ({ uid, date: new Date(internalDate ?? NaN) }))
    .filter(({ date }) => date.getTime() >= since)
    .sort((one, other) => other.date.getTime() - one.date.getTime())
    .slice(0, MAILS);
  const mails: Received[] = [];
  for (const { uid, date } of last) {
    const one = `${uid}`;
    const mail = await client.fetchOne(one, { envelope: true, bodyStructure: true }, { uid: true });
    // Deleted by the owner a moment ago.
    if (!mail) continue;
    const plain = plainOf(mail.bodyStructure);
    // A mail of one part has no number for it.
    const key = plain?.part ?? 'text';
    const body =
      plain &&
      (await client.fetchOne(
        one,
        { bodyParts: [{ key, start: 0, maxLength: BYTES }] },
        { uid: true },
      ));
    const bytes = body ? body.bodyParts?.get(key) : null;
    const [from] = mail.envelope?.from ?? [];
    mails.push({
      name: outside(from?.name, NAME),
      address: addressOf(from?.address) ?? '',
      subject: outside(mail.envelope?.subject, TITLE),
      date: date.toISOString(),
      text: (plain && bytes && outside(decoded(bytes, plain), TEXT)) || NO_TEXT,
    });
  }
  return mails;
}

/**
 * Reads the newest mail of the connected Gmail that names a product: at most 10 mails of the last
 * 14 days that have one of the terms in the subject or in the text, such as the name of the project
 * and the host of its site. A term that does not have the form of one is left out. It changes
 * nothing in the mailbox, fetches no attachment, and keeps nothing. Strangers wrote what comes
 * back: see `Received`.
 */
export async function read(terms: readonly string[], io: Vault & Partial<Io>): Promise<Fetched> {
  const at = real(io);
  const no = (why: Unfetched): Fetched => ({ ok: false, why });
  const kept = load(at.root).gmail;
  if (!kept) return no('none');
  const sought = terms.filter((term) => TERM.test(term));
  if (!sought.length) return no('terms');
  let pass: string;
  let asked: NodeJS.Timeout | undefined;
  try {
    pass = await Promise.race([
      at.unseal(Buffer.from(kept.secret, 'base64')),
      new Promise<never>((_, reject) => {
        asked = setTimeout(reject, ASK);
      }),
    ]);
  } catch {
    return no('locked');
  } finally {
    clearTimeout(asked);
  }
  const { host, port, ca } = at.imap;
  const client = new ImapFlow({
    host,
    port,
    secure: true,
    // Said here, or a variable of the environment could turn the check off.
    tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2', ca },
    auth: { user: kept.address, pass },
    // The package would write each step of a connection to the output of the app.
    logger: false,
    // Without this it tells the server the version of macOS.
    clientInfo: { name: 'GritShip', version: '', vendor: '', 'support-url': '', os: '' },
    // It asks for nothing that this one look does not need.
    disableAutoIdle: true,
    disableAutoEnable: true,
    disableCompression: true,
    connectionTimeout: 20_000,
    greetingTimeout: TIME,
  });
  // An error that nobody listens for ends the app. The call that waits gets the same one.
  client.on('error', () => {});
  let late = false;
  const clock = setTimeout(() => {
    late = true;
    client.close();
  }, TIME);
  try {
    await client.connect();
    return { ok: true, mails: await newest(client, sought, at.now()) };
  } catch (error) {
    // What Gmail or the package says can hold anything, so only the reason leaves this file.
    return no(late ? 'late' : unfetched(error as ImapFlowError));
  } finally {
    clearTimeout(clock);
    client.close();
  }
}
