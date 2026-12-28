// The mail connections of the owner, the way an email goes out through one, and the way the mail
// of Gmail comes in: the newest mail for an agent, and the conversations of the Mailbox. These are
// the two secrets for mail: an app password of Gmail, and an API key of Resend.
// The page sends a secret here once. From then on it is on the disk, encrypted with a key that is
// in the keychain of the Mac. It is read again for one email, or for one look at the mail, and goes
// only to the service that it is for: an app password to the two servers of Gmail, one to send and
// one to read, and an API key to the one of Resend.
//
// No secret is in an answer, in a reason, in a log, or in a program that GritShip starts. What a
// server or a library says can hold anything, so none of it leaves this file: it becomes one of
// a fixed list of reasons.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import {
  ImapFlow,
  type FetchMessageObject,
  type FetchQueryObject,
  type ImapFlowError,
  type MessageEnvelopeObject,
  type MessageStructureObject,
  type SearchObject,
} from 'imapflow';
import MailComposer from 'nodemailer/lib/mail-composer';
import SMTPConnection from 'nodemailer/lib/smtp-connection';
import {
  ANSWER,
  type Answered,
  type Connected,
  type Connection,
  type Conversation,
  type Fetched,
  type Lack,
  type Listed,
  type Message,
  type Opened,
  type Received,
  type Refusal,
  type Service,
  type Sender,
  type Unanswered,
  type Unfetched,
  type Unopened,
  type Unposted,
} from '../../shared/mail';
import type { Sender as Selected } from '../../shared/autonomy';
import type { Draft } from '../../shared/signal';
import { sameSender } from './autonomy';
import { isRecord } from './ask';
import { write } from './atomic';
import { isDate, lines } from './board';
import { lacking } from './domain';
import { wordsOf } from './html';
import { line } from './profile';
import { list, projectsRoot } from './project';
import { addressOf, BODY, nameOf as pitchKey, SUBJECT } from './signal';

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
  /** Only Preferences uses the unscoped Resend entry. */
  project?: unknown;
  /** The Mailbox supplies the project's pitches. Reading for an agent never uses them. */
  pitches?: readonly Draft[];
  /** A fresh, single-contact check before preparing a follow-up. */
  followUp?: number;
  /** The folder of GritShip. */
  root: string;
  /** The mail server of Gmail. `ca` is a certificate to trust, which only a test has. */
  smtp: { host: string; port: number; ca?: string };
  /** The server of Gmail that gives out mail. */
  imap: Io['smtp'];
  /** The address of Resend that takes an email. */
  api: string;
  /** The DNS records that a domain lacks. It gets the domain of the sender, and no secret. */
  lacking: (domain: string) => Promise<Lack[]>;
  now: () => Date;
}

const home = path.dirname(projectsRoot);

const real = (io: Vault & Partial<Io>): Io => ({
  root: home,
  smtp: GMAIL,
  imap: INBOX,
  api: RESEND,
  lacking,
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

/** Somebody else may have written the file of the connections. */
class Foreign extends Error {}

/**
 * The text of the file, or null when there is none. It throws for a file that somebody else may
 * have written: one that others may write, and one that a link leads to. A file that others may
 * only read is shut to them here, since the next save can be months away.
 */
function onDisk(root: string): string | null {
  let file: number;
  try {
    file = fs.openSync(fileOf(root), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === 'ENOENT') return null;
    // What O_NOFOLLOW gives for a link.
    throw code === 'ELOOP' ? new Foreign('The file mail.json is a link.') : error;
  }
  try {
    // Asked of the open file, so that no other one can take its place in between.
    const { mode } = fs.fstatSync(file);
    if (mode & 0o022) throw new Foreign('Others may write the file mail.json.');
    if (mode & 0o044) fs.fchmodSync(file, 0o600);
    return fs.readFileSync(file, 'utf8');
  } finally {
    fs.closeSync(file);
  }
}

/**
 * The connections on the disk. The file can be changed by hand, so each one is read like text
 * from outside, and one that does not show is no connection: the owner can connect it again.
 */
function load(root: string): Saved {
  let read: unknown;
  try {
    read = JSON.parse(onDisk(root) ?? 'null');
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
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  // Throws for a file that was not read. What is saved here knows nothing of what is in it.
  onDisk(root);
  write(fileOf(root), saved);
}

/**
 * What the last look at the DNS records of each domain missed. The owner can change them at any
 * time, so no file keeps it.
 */
const looks = new Map<string, Lack[]>();

const domainOf = (address: string) => address.slice(address.lastIndexOf('@') + 1);

/**
 * Looks which DNS records the domain of the connected Resend lacks. With Gmail the records are
 * those of Google, or of a company that sends through it.
 */
async function inspect({ resend }: Saved, lacking: Io['lacking']): Promise<void> {
  if (!resend) return;
  const domain = domainOf(resend.address);
  // It is advice. Whatever goes wrong with it, the connection stands.
  looks.set(domain, await lacking(domain).catch(() => []));
}

/** The connections as the page may know them. Each field is named, so that no secret slips in. */
const shown = (saved: Saved): Connection[] =>
  SERVICES.flatMap((service) => {
    const one = saved[service];
    if (!one) return [];
    const lacks = service === 'resend' ? looks.get(domainOf(one.address)) : [];
    return [
      {
        service,
        address: one.address,
        name: one.name,
        added: one.added,
        ...(one.signature ? { signature: one.signature } : {}),
        ...(lacks?.length ? { lacks } : {}),
      },
    ];
  });

// Only use directory names returned by the project registry, never an IPC path.
function folderOf(root: string, project: unknown): string | null {
  if (project === undefined) return root;
  const projects = path.join(root, 'projects');
  const found = list(projects).find((p) => p.name === project);
  if (!found) return null;
  const folder = path.join(projects, found.name);
  return fs.lstatSync(folder, { throwIfNoEntry: false })?.isDirectory() ? folder : null;
}

function active(root: string, project: unknown): Saved {
  const global = load(root);
  if (project === undefined) return global;
  const folder = folderOf(root, project);
  if (!folder) return {};
  const { resend } = load(folder);
  return { ...(global.gmail && { gmail: global.gmail }), ...(resend && { resend }) };
}

/** The key stays in the main process. Copies survive a different project's removal. */
export function senders(project: unknown, root = home): Sender[] {
  if (typeof project !== 'string' || !folderOf(root, project)) return [];
  const projects = path.join(root, 'projects');
  const sources = [null, ...list(projects).map((p) => p.name)];
  return sources.flatMap((source) => {
    const folder = source === null ? root : path.join(projects, source);
    if (!fs.lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) return [];
    const kept = load(folder).resend;
    if (!kept) return [];
    const { address, name, added } = kept;
    return [{ project: source, address, name, added }];
  });
}

/** Resend belongs to a project. Only the account explicitly selected at
 * onboarding gets the same encrypted copy offered by Mail & services. */
export function prepareSender(root: string, folder: string, sender: Selected) {
  const kept = load(root)[sender.service];
  if (!kept || !sameSender(sender, { ...kept, service: sender.service }))
    throw new Error('The selected sender changed. Select a connected account.');
  if (sender.service === 'resend') save(folder, { resend: kept });
}

export const known = (root = home, project?: unknown): Connection[] => shown(active(root, project));

/** The same, after a new look at the DNS records of the sender. That can take three seconds. */
export async function checked(io: Partial<Pick<Io, 'root' | 'lacking' | 'project'>> = {}) {
  const at = { root: home, lacking, ...io };
  await inspect(active(at.root, at.project), at.lacking);
  return known(at.root, at.project);
}

/** Saves or clears the optional default signature of an existing mail connection. */
export function setSignature(
  service: unknown,
  signature: unknown,
  root = home,
  project?: unknown,
): Connection[] {
  const folder = folderOf(root, project);
  if (!folder) return [];
  const target = service === 'resend' ? folder : root;
  const saved = load(target);
  const one = serviceOf(service);
  if (one && saved[one]) {
    const clean = signatureOf(signature);
    if (clean) saved[one] = { ...saved[one], signature: clean };
    else {
      const rest = { ...saved[one] };
      delete rest.signature;
      saved[one] = rest;
    }
    save(target, saved);
  }
  return known(root, project);
}

/** Deletes a connection and its secret from the disk. Returns the connections that are left. */
export function remove(service: unknown, root = home, project?: unknown): Connection[] {
  const folder = folderOf(root, project);
  if (!folder) return [];
  const target = service === 'resend' ? folder : root;
  const saved = load(target);
  const one = serviceOf(service);
  if (one && saved[one]) {
    delete saved[one];
    save(target, saved);
  }
  return known(root, project);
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

/** The most bytes that are read of one answer of Resend. A conversation can hold long mails. */
const SAID = 8 * 1024 * 1024;

/** What Resend answered as JSON, or null when it is none or longer than what is read. */
async function saidBy(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > SAID) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown;
  } catch {
    return null;
  }
}

/** What Resend said to one request. `took` is true for a yes. */
interface Said {
  took: boolean;
  status: number;
  /** Null for a yes to something that was given, which needs no reading. */
  said: unknown;
}

/**
 * Asks Resend one thing with the key of the owner. `path` is null for the address that takes an
 * email, and else a path beside it. `given` is what is given to Resend: without it the request
 * only reads. It throws when no answer came.
 */
async function ofResend(
  api: string,
  key: string,
  path: string | null,
  given?: { body: object; once: string },
): Promise<Said | 'certificate'> {
  // This variable has Node.js trust every server, and `fetch` cannot be told otherwise.
  if (process.env['NODE_TLS_REJECT_UNAUTHORIZED'] === '0') return 'certificate';
  const response = await fetch(path === null ? api : new URL(path, api), {
    method: given ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${key}`,
      // Resend refuses a request without one.
      'User-Agent': 'GritShip',
      ...(given && {
        'Content-Type': 'application/json',
        // Resend sends nothing twice under one key within 24 hours.
        'Idempotency-Key': given.once,
      }),
    },
    ...(given && { body: JSON.stringify(given.body) }),
    // The key goes to the address in the code and to no other.
    redirect: 'manual',
    signal: AbortSignal.timeout(60_000),
  });
  const { ok: took, status } = response;
  // After a yes to an email, a line that breaks must not read as a no. After a no the status says
  // enough. What was asked for and did not come to its end is no answer at all.
  const said =
    given && took
      ? null
      : await saidBy(response).catch((error: unknown) => {
          if (took) throw error;
          return null;
        });
  return { took, status, said };
}

/** Gives Resend an email. Null when Resend took it. */
async function throughResend(
  api: string,
  { address, name }: Kept,
  key: string,
  mail: Mail,
  once: string,
): Promise<Refusal | null> {
  const sender = /[^\p{L}\p{M}\p{N} '-]/u.test(name) ? `"${name}"` : name;
  const body = {
    from: sender ? `${sender} <${address}>` : address,
    to: [mail.to],
    subject: mail.subject,
    text: mail.body,
  };
  try {
    const got = await ofResend(api, key, null, { body, once });
    if (got === 'certificate' || got.took) return got === 'certificate' ? got : null;
    return refusedByResend(got.status, got.said);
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
  const folder = folderOf(at.root, at.project);
  if (!folder) return no('failed');
  const target = service === 'resend' ? folder : at.root;
  let encrypted: string;
  const reuse = form['reuse'];
  if (reuse !== undefined) {
    if (service !== 'resend' || typeof at.project !== 'string' || secret || !isRecord(reuse))
      return no('form');
    const source = reuse['project'];
    if (source !== null && typeof source !== 'string') return no('form');
    const origin = folderOf(at.root, source === null ? undefined : source);
    const previous = origin && load(origin).resend;
    if (
      !previous ||
      previous.added !== reuse['added'] ||
      previous.address !== reuse['address'] ||
      previous.name !== reuse['name']
    )
      return no('changed');
    encrypted = previous.secret;
  } else {
    if (!SECRET[service].test(secret)) return no('form');
    // Before the sign-in: a secret that cannot be stored need not be tried.
    const sealed = await at.seal(secret).catch(() => null);
    if (!sealed) return no('keychain');
    encrypted = sealed.toString('base64');
  }
  try {
    const refused = service === 'gmail' ? await throughGmail(at.smtp, address, secret) : null;
    if (refused) return no(refused);
    const added = at.now().toISOString();
    // Read again now: the other connection may have changed during the sign-in.
    if (folderOf(at.root, at.project) !== folder) return no('failed');
    const existing = load(target);
    const signature = existing[service]?.signature;
    const saved = {
      ...existing,
      [service]: {
        address,
        name,
        added,
        secret: encrypted,
        ...(signature ? { signature } : {}),
      },
    };
    save(target, saved);
    if (service === 'resend') await inspect(saved, at.lacking);
    return { ok: true, connections: known(at.root, at.project) };
  } catch (error) {
    // The error of a library can hold what it was given, so it is told to nobody.
    return no(error instanceof Foreign ? 'file' : 'failed');
  }
}

/** One email in plain text, to one person. */
export interface Mail {
  to: string;
  subject: string;
  body: string;
  /**
   * When this email was given to a server before, as an ISO date, where nobody can tell whether it
   * went out then. Not there for the first try.
   */
  tried?: string;
}

/** The mail that an email answers: its name among all mails, and the names of those before it. */
interface Answers {
  id: string;
  before: readonly string[];
}

// Keep the provider's idempotency key out of the message. The same saved pitch
// can be recognized again without writing a copy of the headers to disk.
const messageId = (once: string, from: string) =>
  '<' +
  crypto
    .createHash('sha256')
    .update('mail:' + once)
    .digest('hex') +
  '@' +
  domainOf(from) +
  '>';

/**
 * Writes one email as Gmail takes it, and gives it to Gmail. With `answers`, the mail programs of
 * both sides show it in the conversation of that mail.
 */
async function written(
  smtp: Io['smtp'],
  { address, name }: Kept,
  pass: string,
  mail: Mail,
  answers?: Answers,
  once?: string,
): Promise<Refusal | null> {
  const text = await new MailComposer({
    from: { name, address },
    to: mail.to,
    subject: mail.subject,
    text: mail.body,
    ...(once && { messageId: messageId(once, address) }),
    ...(answers && { inReplyTo: answers.id, references: [...answers.before, answers.id] }),
  })
    .compile()
    .build();
  return throughGmail(smtp, address, pass, { to: mail.to, text });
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
 * nothing twice under one name. Gmail has nothing like it. An email that was tried before goes only
 * to Resend, and only through the connection of that try: the account of another key does not know
 * the name, and would send the email again.
 */
export async function post(
  service: Service,
  mail: Mail,
  once: string,
  io: Vault & Partial<Io>,
): Promise<Unposted | null> {
  const at = real(io);
  const kept = active(at.root, at.project)[service];
  if (!kept) return 'none';
  if (!sendable(mail)) return 'draft';
  if (mail.tried !== undefined) {
    const same = Date.parse(kept.added) <= Date.parse(mail.tried);
    if (service !== 'resend' || !same) return 'unsure';
  }
  let secret: string;
  try {
    secret = await at.unseal(Buffer.from(kept.secret, 'base64'));
  } catch {
    return 'locked';
  }
  if (service === 'resend') return throughResend(at.api, kept, secret, mail, once);
  return written(at.smtp, kept, secret, mail, undefined, once);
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
/** The same for a page of HTML. Many begin with more styles than that, before their first word. */
const PAGE_BYTES = 128 * 1024;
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

/** What stands in place of the text of a mail that has no words, such as one with only a picture. */
export const NO_TEXT = 'This mail has no plain text.';

/** The days that the Mailbox goes back in the inbox, and the conversations that it lists. */
export const BOX_DAYS = 30;
export const TALKS = 30;
/** The mails of one conversation that the Mailbox shows: its newest ones. */
export const TALK = 20;
/**
 * The letters that are kept of the text of one mail of a conversation, and the bytes that are
 * asked for of it. The owner reads a mail there to answer it, so this is far more than an agent
 * gets, and still not what a stranger chose to send.
 */
const WHOLE = 20_000;
const WHOLE_BYTES = PAGE_BYTES;
/** The form of the number that Gmail gives a conversation. It becomes part of a command. */
const THREAD = /^[1-9]\d{0,19}$/;

/** A different account must not be searched for contacts of the previous one. */
function sentPitches(io: Io, service: Service, kept: Kept, now: Date): Draft[] {
  if (typeof io.project !== 'string') return [];
  const since = Math.max(Date.parse(kept.added), io.followUp ? 0 : now.getTime() - BOX_DAYS * DAY);
  return (io.pitches ?? [])
    .filter(
      ({ closed, id }) =>
        closed?.as === 'sent' &&
        closed.through === service &&
        Date.parse(closed.at) >= since &&
        (io.followUp === undefined || io.followUp === id),
    )
    .sort((a, b) => (b.closed?.at ?? '').localeCompare(a.closed?.at ?? ''))
    .slice(0, TALKS);
}

const bounce = (address: string, subject: string) =>
  /^(?:mailer-daemon|postmaster|bounces?)(?:[+.-][^@]*)?@/i.test(address) &&
  /delivery.*(?:fail|unsuccessful)|undeliver|failure notice|returned mail/i.test(subject);

/** A missing or truncated history is never evidence that nobody replied. */
function outcome(
  pitch: Draft,
  later: (Pick<Message, 'address' | 'own' | 'text'> & { subject: string })[],
  complete: boolean,
) {
  const replies = later.filter((m) => !m.own && !bounce(m.address, m.subject));
  return {
    pitch: pitch.id,
    replied: replies.length > 0,
    bounced: later.some((m) => !m.own && bounce(m.address, m.subject)),
    optedOut: replies.some(
      (m) =>
        m.address === pitch.email &&
        /^\s*(?:please\s+)?(?:unsubscribe\b|remove me\b|stop (?:emailing|contacting|sending)\b|(?:do not|don't|don’t) (?:email|contact)\b)/i.test(
          m.text,
        ),
    ),
    followedUp: later.some((m) => m.own),
    canFollowUp: complete && later.length === 0,
  };
}
/**
 * The form of the name that a mail has among all mails. It goes into the head of an answer, so
 * it is a word of a stranger that must not break a line there.
 */
const NAMED = /^<[\x21-\x3b\x3d\x3f-\x7e]{1,250}>$/;
/** How many names of older mails an answer carries, and the most letters of its subject. */
const BEFORE = 20;
const ABOUT = 250;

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
 * The text of a mail with its line breaks, cut to size. A letter that cannot be seen is left out,
 * and so is every sign that steers a screen. Empty lines that follow each other become one.
 */
const passage = (words: string, max: number) =>
  [
    ...words
      .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
      .replace(/\r\n?|[\v\f\u0085\u2028\u2029]/g, '\n')
      .replace(/\t/g, ' ')
      .replace(/[^\P{Cc}\n]/gu, '')
      .split('\n')
      // One pattern for this would look at each space again for each space before it, and a stranger
      // can send a mail of spaces.
      .map((row) => row.trimEnd())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
  ]
    .slice(0, max)
    .join('');

/**
 * The first part of a mail that has its text in one form, or null. A part with the name of a file
 * is an attachment, also where the mail shows it in place. So is a mail inside the mail.
 */
function partOf(
  part: MessageStructureObject | undefined,
  type: 'text/plain' | 'text/html',
): MessageStructureObject | null {
  if (part?.type === type) {
    const named = part.dispositionParameters?.['filename'] ?? part.parameters?.['name'];
    return part.disposition === 'attachment' || named ? null : part;
  }
  if (!part?.type.startsWith('multipart/')) return null;
  for (const child of part.childNodes ?? []) {
    const found = partOf(child, type);
    if (found) return found;
  }
  return null;
}

/** The bytes of a text as words. They can end in the middle of a letter. */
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

/**
 * The mails of the open mailbox that have a term in the subject or in the text, and that `more`
 * fits too. Not in the whole mail. That has the line that says to whom it went, and an owner whose
 * address is at the host of the product would get every mail of the inbox.
 */
async function named(
  client: ImapFlow,
  terms: readonly string[],
  more: SearchObject,
): Promise<number[]> {
  if (!terms.length) return [];
  const found = await client.search(
    { ...more, or: terms.flatMap((term) => [{ subject: term }, { body: term }]) },
    { uid: true, strict: true },
  );
  // The package says so when Gmail refused the search. That must not read as an empty inbox.
  if (!found) throw new Error('refused');
  return found;
}

/** Who a mail says that it is from. Both are words of a stranger. */
function sender(envelope: MessageEnvelopeObject | undefined): Pick<Received, 'name' | 'address'> {
  const [from] = envelope?.from ?? [];
  return { name: outside(from?.name, NAME), address: addressOf(from?.address) ?? '' };
}

/**
 * The start of the text of each mail, by its number: the plain text, and where a mail has none,
 * the words of its page of HTML. A mail without words is not in it. `most` is how many bytes of a
 * plain text are asked for.
 *
 * Gmail answers one command after the other, so the mails that hold their text in the part of the
 * same number are asked for in one. Most mails have one of three numbers.
 */
async function textsOf(
  client: ImapFlow,
  mails: readonly { uid: number; bodyStructure?: MessageStructureObject }[],
  most: number,
): Promise<Map<number, string>> {
  const texts = new Map<number, string>();
  for (const type of ['text/plain', 'text/html'] as const) {
    const html = type === 'text/html';
    const sought = new Map<string, Map<number, MessageStructureObject>>();
    for (const { uid, bodyStructure } of mails) {
      const part = texts.has(uid) ? null : partOf(bodyStructure, type);
      if (!part) continue;
      // A mail of one part has no number for it.
      const key = part.part ?? 'text';
      sought.set(
        key,
        (sought.get(key) ?? new Map<number, MessageStructureObject>()).set(uid, part),
      );
    }
    for (const [key, parts] of sought) {
      const bodies = await client.fetchAll(
        [...parts.keys()],
        { bodyParts: [{ key, start: 0, maxLength: html ? PAGE_BYTES : most }] },
        { uid: true },
      );
      for (const { uid, bodyParts } of bodies) {
        const [bytes, part] = [bodyParts?.get(key), parts.get(uid)];
        const said = bytes && part ? decoded(bytes, part) : '';
        const words = html ? wordsOf(said) : said;
        if (outside(words, 1)) texts.set(uid, words);
      }
    }
  }
  return texts;
}

/** The newest mails of a client that is signed in, of those with a term in the subject or the text. */
async function newest(client: ImapFlow, terms: readonly string[], now: Date): Promise<Received[]> {
  // Opened to read: Gmail then lets this connection change nothing, and marks no mail as read.
  await client.mailboxOpen('INBOX', { readOnly: true });
  const since = now.getTime() - DAYS * DAY;
  // A search knows days and no hours, and the days of a time zone of its own. So it starts one
  // day early, and the dates below decide.
  const found = await named(client, terms, { since: new Date(since - DAY) });
  if (!found.length) return [];
  // The numbers follow the order in which mails came into the inbox. An old mail that the owner
  // moved back there has a new one, so the date decides. It is Gmail's, and no word of the sender.
  const dated = await client.fetchAll(found.slice(-LOOKED), { internalDate: true }, { uid: true });
  const last = dated
    .map(({ uid, internalDate }) => ({ uid, date: new Date(internalDate ?? NaN) }))
    .filter(({ date }) => date.getTime() >= since)
    .sort((one, other) => other.date.getTime() - one.date.getTime())
    .slice(0, MAILS);
  if (!last.length) return [];
  const heads = await client.fetchAll(
    last.map(({ uid }) => uid),
    { envelope: true, bodyStructure: true },
    { uid: true },
  );
  const texts = await textsOf(client, heads, BYTES);
  return last.flatMap(({ uid, date }) => {
    const mail = heads.find((head) => head.uid === uid);
    // Deleted by the owner a moment ago.
    if (!mail) return [];
    return {
      ...sender(mail.envelope),
      subject: outside(mail.envelope?.subject, TITLE),
      date: date.toISOString(),
      text: outside(texts.get(uid), TEXT) || NO_TEXT,
    };
  });
}

function gmailPitches(project: unknown, own: string, pitches: Draft[]) {
  const sent = new Map<string, Draft>();
  if (typeof project === 'string') {
    for (const pitch of pitches) {
      const key = pitchKey({ name: project }, pitch, pitch.subject, pitch.body);
      sent.set(messageId(key, own), pitch);
    }
  }
  return sent;
}

/** A forged From or In-Reply-To header is not evidence of a message the owner sent. */
function original(mail: FetchMessageObject, pitches: Map<string, Draft>, own: string) {
  const { envelope, labels } = mail;
  const pitch = pitches.get(envelope?.messageId ?? '');
  if (
    pitch &&
    labels?.has('\\Sent') &&
    sender(envelope).address === own &&
    envelope?.to?.length === 1 &&
    addressOf(envelope.to[0]?.address) === pitch.email &&
    envelope.subject === pitch.subject
  )
    return pitch;
  return undefined;
}

/** Bound each IMAP command and the total number of message headers kept for a listing. */
async function scan(client: ImapFlow, criteria: SearchObject[], since: number, bodies = false) {
  const ids = new Set<number>();
  for (let start = 0; start < criteria.length; start += 15) {
    const match = await client.search(
      { since: new Date(since - DAY), draft: false, or: criteria.slice(start, start + 15) },
      { uid: true, strict: true },
    );
    if (!match) throw new Error('refused');
    for (const uid of match) ids.add(uid);
  }
  const recent = [...ids].sort((a, b) => a - b).slice(-LOOKED);
  const heads = recent.length
    ? await client.fetchAll(
        recent,
        {
          envelope: true,
          internalDate: true,
          threadId: true,
          labels: true,
          flags: true,
          bodyStructure: bodies,
        },
        { uid: true },
      )
    : [];
  const mails = heads
    .map((head) => ({ ...head, at: new Date(head.internalDate ?? NaN).getTime() }))
    .filter((m) => THREAD.test(m.threadId ?? '') && Number.isFinite(m.at) && m.envelope)
    .sort((a, b) => a.at - b.at || a.uid - b.uid);
  return { mails, complete: mails.length === ids.size };
}

/**
 * Match sent pitches in All Mail by the actual Message-ID. Other messages with that contact can
 * veto a follow-up, but their threads are never exposed just because an address matches.
 */
async function latest(
  client: ImapFlow,
  shown: string[],
  own: string,
  sent: Map<string, Draft>,
  since: number,
  followUp?: number,
) {
  const all = await openAll(client);
  const linked = new Map<string, Draft>();
  const ids = new Set(followUp ? [] : shown);
  // Check other correspondence with this person only for the explicit, single-pitch
  // follow-up check. For the usual refresh the two message headers are enough.
  const queries = all
    ? [...sent].flatMap(([id, pitch]): SearchObject[] => [
        { header: { 'Message-ID': id } },
        { header: { 'In-Reply-To': id } },
        ...(followUp ? [{ to: pitch.email }, { from: pitch.email }] : []),
      ])
    : [];
  const contacts = await scan(client, queries, since);
  for (const m of contacts.mails) {
    const pitch = original(m, sent, own);
    if (!pitch || !m.threadId) continue;
    linked.set(m.threadId, pitch);
    ids.add(m.threadId);
  }
  const history = await scan(
    client,
    [...ids].map((threadId) => ({ threadId })),
    since,
    linked.size > 0,
  );
  // Inspect the beginning of replies to tracked pitches only, for an explicit opt-out.
  const incoming = history.mails.filter((m) => linked.has(m.threadId ?? '') && !isOwn(m, own));
  const texts = await textsOf(client, incoming.slice(-TALKS), 2048);
  const rows: Conversation[] = [];
  for (const id of ids) {
    const mails = history.mails.filter((m) => m.threadId === id);
    const last = mails.at(-1);
    if (!last) continue;
    const mine = isOwn(last, own);
    const to = mine && last.envelope?.to?.[0];
    const row: Conversation = {
      id,
      ...sender(to ? { from: [to] } : last.envelope),
      subject: outside(last.envelope?.subject, TITLE),
      date: new Date(last.at).toISOString(),
      own: mine,
      ...(last.flags && { unread: !mine && !last.flags.has('\\Seen') }),
    };
    const pitch = linked.get(id);
    const first = pitch && mails.find((m) => original(m, sent, own) === pitch);
    if (pitch && first) {
      const same = mails.slice(mails.indexOf(first) + 1);
      const elsewhere = contacts.mails.filter(
        (m) =>
          m.threadId !== id &&
          m.at >= first.at &&
          (sender(m.envelope).address === pitch.email ||
            m.envelope?.to?.some((to) => addressOf(to.address) === pitch.email) ||
            m.envelope?.inReplyTo === first.envelope?.messageId),
      );
      const notices = elsewhere.filter(
        (m) =>
          m.envelope?.inReplyTo === first.envelope?.messageId &&
          bounce(sender(m.envelope).address, m.envelope?.subject ?? ''),
      );
      const later = [...same, ...notices].map((m) => ({
        own: isOwn(m, own),
        address: sender(m.envelope).address,
        subject: m.envelope?.subject ?? '',
        text: texts.get(m.uid) ?? '',
      }));
      rows.push({
        ...row,
        ...outcome(
          pitch,
          later,
          !!followUp &&
            contacts.complete &&
            history.complete &&
            mails.length === 1 &&
            !elsewhere.length,
        ),
      });
    } else if (!followUp && shown.includes(id)) rows.push(row);
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date)).slice(0, TALKS);
}

/**
 * The conversations in the inbox that name a term, the one with the newest mail first. Gmail
 * gives every mail the number of its conversation. For a project, use those numbers to find
 * newer messages too, including sent replies and the project's own verified pitches.
 */
async function talks(
  client: ImapFlow,
  terms: readonly string[],
  now: Date,
  details?: { own: string; sent: Map<string, Draft>; followUp?: number },
): Promise<Conversation[]> {
  await client.mailboxOpen('INBOX', { readOnly: true });
  const single = details?.followUp && [...details.sent.values()][0]?.closed;
  const since = single ? Date.parse(single.at) : now.getTime() - BOX_DAYS * DAY;
  // One day early, and the dates below decide: see `newest`.
  const found = details?.followUp
    ? []
    : await named(client, terms, { since: new Date(since - DAY) });
  const dated = found.length
    ? await client.fetchAll(
        found.slice(-LOOKED),
        { internalDate: true, threadId: true },
        { uid: true },
      )
    : [];
  const last = new Map<string, { uid: number; date: Date }>();
  for (const { uid, internalDate, threadId = '' } of dated) {
    const date = new Date(internalDate ?? NaN);
    if (!THREAD.test(threadId) || !(date.getTime() >= since)) continue;
    const newer = last.get(threadId);
    if (!newer || newer.date < date) last.set(threadId, { uid, date });
  }
  const shown = [...last]
    .map(([id, mail]) => ({ id, ...mail }))
    .sort((one, other) => other.date.getTime() - one.date.getTime())
    .slice(0, TALKS);
  if (!shown.length && !details?.sent.size) return [];
  if (details)
    return latest(
      client,
      shown.map((one) => one.id),
      details.own,
      details.sent,
      since,
      details.followUp,
    );
  const heads = await client.fetchAll(
    shown.map(({ uid }) => uid),
    { envelope: true },
    { uid: true },
  );
  return shown.map(({ id, uid, date }) => {
    // Without a head when the owner deleted the mail a moment ago.
    const { envelope } = heads.find((head) => head.uid === uid) ?? {};
    return {
      id,
      ...sender(envelope),
      subject: outside(envelope?.subject, TITLE),
      date: date.toISOString(),
    };
  });
}

/** Gmail gives the folder holding replies as well as received mail a localized name. */
async function openAll(client: ImapFlow) {
  const boxes = await client.list();
  const all = boxes.find((box) => box.specialUse === '\\All' && !box.flags.has('\\Noselect'));
  await client.mailboxOpen(all?.path ?? 'INBOX', { readOnly: true });
  return !!all;
}

/**
 * The newest mails of one conversation, the oldest of them first, each with what `more` asks of
 * it, or null without proof that it belongs to this project. It leaves open the mailbox
 * that holds them.
 */
async function mailsOf(
  client: ImapFlow,
  id: string,
  terms: readonly string[],
  more: FetchQueryObject,
  own: string,
  sent: Map<string, Draft>,
) {
  const all = await openAll(client);
  const namesProject = (await named(client, terms, { threadId: id })).length > 0;
  if (!namesProject) {
    // The original can be older than the twenty messages shown. Verify it before requesting
    // anything else from a thread identified only by a number from the page.
    if (!all || !sent.size) return null;
    const matches = await client.search(
      {
        threadId: id,
        draft: false,
        or: [...sent.keys()].map((key) => ({ header: { 'Message-ID': key } })),
      },
      { uid: true, strict: true },
    );
    if (!matches || !matches.length) return null;
    const proof = await client.fetchAll(
      matches.slice(-TALKS),
      { labels: true, envelope: true },
      { uid: true },
    );
    if (!proof.some((m) => original(m, sent, own))) return null;
  }
  // A draft is no mail yet: nobody got it. It must not take the place of one below.
  const found = await client.search({ threadId: id, draft: false }, { uid: true });
  if (!found) throw new Error('refused');
  if (!found.length) return null;
  const heads = await client.fetchAll(
    found.slice(-TALK),
    { internalDate: true, labels: true, envelope: true, ...more },
    { uid: true },
  );
  return heads
    .map((head) => ({ ...head, date: new Date(head.internalDate ?? NaN) }))
    .filter(({ date }) => !Number.isNaN(date.getTime()))
    .sort((one, other) => one.date.getTime() - other.date.getTime());
}

/**
 * Where an answer to a mail of another person goes: where that mail asks for it, and else to its
 * sender. Null when neither has the form of an address.
 */
const backTo = (envelope: MessageEnvelopeObject | undefined): string | null =>
  addressOf(envelope?.replyTo?.[0]?.address) ?? (sender(envelope).address || null);

/**
 * True for a mail of the owner. `own` is the address of the connection, and an account can send
 * from others too: Gmail puts the same label on all that it sent. A form on the site of the owner
 * can send through the account as well. Its mail asks for answers at the visitor, and is theirs.
 */
function isOwn(
  { envelope, labels }: Pick<FetchMessageObject, 'envelope' | 'labels'>,
  own: string,
): boolean {
  const from = sender(envelope).address;
  if (from === own) return true;
  return labels?.has('\\Sent') === true && [from, own].includes(backTo(envelope) ?? from);
}

/** One conversation as Gmail holds it: what the Mailbox shows of it. */
interface Whole {
  subject: string;
  messages: Message[];
  /** The address that an answer goes to, or null when no mail of another person gives one. */
  to: string | null;
}

/**
 * One conversation with the mails that the owner sent in it, or null when none of its mails
 * names a term: then it is no conversation of this project, whoever asks for it. `own` is the
 * address of the owner.
 */
async function whole(
  client: ImapFlow,
  id: string,
  terms: readonly string[],
  own: string,
  sent: Map<string, Draft>,
): Promise<Whole | null> {
  const mails = await mailsOf(client, id, terms, { bodyStructure: true }, own, sent);
  if (!mails) return null;
  const texts = await textsOf(client, mails, WHOLE_BYTES);
  const messages: Message[] = [];
  let to: string | null = null;
  for (const mail of mails) {
    const { uid, date, envelope } = mail;
    const mine = isOwn(mail, own);
    messages.push({
      own: mine,
      ...sender(envelope),
      date: date.toISOString(),
      text: passage(texts.get(uid) ?? '', WHOLE) || NO_TEXT,
    });
    if (!mine) to = backTo(envelope);
  }
  if (!messages.length) return null;
  return { subject: outside(mails.at(-1)?.envelope?.subject, TITLE), messages, to };
}

/** What an answer in a conversation needs: where it goes, its subject, and the mail it answers. */
interface Asked {
  /** Null when no mail of another person gives an address. */
  to: string | null;
  subject: string;
  /** Null when that mail has no name that can go into the head of an answer. */
  answers: Answers | null;
}

/**
 * What an answer in one conversation would be an answer to: the newest mail of another person.
 * Null when the conversation is none of this project. `own` is the address of the owner.
 */
async function askedIn(
  client: ImapFlow,
  id: string,
  terms: readonly string[],
  own: string,
  sent: Map<string, Draft>,
): Promise<Asked | null> {
  const mails = await mailsOf(client, id, terms, { headers: ['references'] }, own, sent);
  if (!mails?.length) return null;
  const last = mails.findLast((mail) => !isOwn(mail, own));
  // The subject is the one of the conversation, whoever wrote last.
  const about = outside((last ?? mails.at(-1))?.envelope?.subject, ABOUT).replace(/\p{Cs}/gu, '');
  const subject = /^re:/i.test(about) ? about : `Re: ${about}`.trim();
  const named = last?.envelope?.messageId?.trim() ?? '';
  // A head can be folded over several lines. The names in it have no space, so the folds do not
  // matter here.
  const before = (last?.headers?.toString('latin1').match(/<[^<>\s]+>/g) ?? [])
    .filter((one) => NAMED.test(one) && one !== named)
    .slice(-BEFORE);
  return {
    to: last ? backTo(last.envelope) : null,
    subject,
    answers: NAMED.test(named) ? { id: named, before } : null,
  };
}

/**
 * True when the owner's own words can go out as the text of an email. Nothing in them is
 * corrected: what goes out is what the owner wrote.
 */
export const writable = (text: string) =>
  text.trim() !== '' && !/[^\P{Cc}\n\t]|\p{Cs}/u.test(text) && [...text].length <= ANSWER;

/**
 * The secret of a connection, to read mail with, or null: the keychain refused, or nobody
 * answered its question in time.
 */
async function unsealed(at: Io, { secret }: Kept): Promise<string | null> {
  let asked: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      at.unseal(Buffer.from(secret, 'base64')),
      new Promise<never>((_, reject) => {
        asked = setTimeout(reject, ASK);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(asked);
  }
}

/**
 * What a look into Gmail gives: what was read, or why nothing was. `send` gives an email to the
 * same account. The app password stays in it, so that no caller holds one.
 */
type Looked<T> =
  | { ok: true; got: T; send: (mail: Mail, answers?: Answers) => Promise<Refusal | null> }
  | { ok: false; why: Unfetched };

/**
 * Signs in to the connected Gmail for one piece of reading, and closes the connection after it.
 * A look needs a product term or a saved pitch sent through this account.
 */
async function look<T>(
  terms: readonly string[],
  io: Vault & Partial<Io>,
  work: (
    client: ImapFlow,
    sought: readonly string[],
    own: string,
    now: Date,
    sent: Map<string, Draft>,
  ) => Promise<T>,
): Promise<Looked<T>> {
  const at = real(io);
  const no = (why: Unfetched): Looked<T> => ({ ok: false, why });
  const kept = load(at.root).gmail;
  if (!kept) return no('none');
  const now = at.now();
  const sent = gmailPitches(at.project, kept.address, sentPitches(at, 'gmail', kept, now));
  const sought = terms.filter((term) => TERM.test(term));
  if (!sought.length && !sent.size) return no('terms');
  const pass = await unsealed(at, kept);
  if (pass === null) return no('locked');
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
    // It asks for nothing that one look does not need.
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
    const got = await work(client, sought, kept.address, now, sent);
    return { ok: true, got, send: (mail, answers) => written(at.smtp, kept, pass, mail, answers) };
  } catch (error) {
    // What Gmail or the package says can hold anything, so only the reason leaves this file.
    return no(late ? 'late' : unfetched(error as ImapFlowError));
  } finally {
    clearTimeout(clock);
    client.close();
  }
}

/**
 * Reads the newest mail of the connected Gmail that names a product: at most 10 mails of the last
 * 14 days that have one of the terms in the subject or in the text, such as the name of the project
 * and the host of its site. A term that does not have the form of one is left out. It changes
 * nothing in the mailbox, fetches no attachment, and keeps nothing. Strangers wrote what comes
 * back: see `Received`.
 */
export async function read(terms: readonly string[], io: Vault & Partial<Io>): Promise<Fetched> {
  const looked = await look(terms, io, (client, sought, _, now) => newest(client, sought, now));
  return looked.ok ? { ok: true, mails: looked.got } : looked;
}

/**
 * Lists the 30 newest matching conversations, including verified sent pitches. A dedicated
 * follow-up check just looks for its original pitch and later activity.
 */
export async function conversations(
  terms: readonly string[],
  io: Vault & Partial<Io>,
): Promise<Listed> {
  const looked = await look(terms, io, (client, sought, own, now, sent) =>
    talks(client, sought, now, io.pitches ? { own, sent, followUp: io.followUp } : undefined),
  );
  return looked.ok ? { ok: true, conversations: looked.got } : looked;
}

/**
 * Reads one conversation of the connected Gmail, for the Mailbox: its 20 newest mails, with the
 * ones that the owner sent, each with its text. `id` is what `conversations` gave. A
 * conversation outside this project is not opened. It changes nothing in the mailbox, so
 * no mail is marked as read, fetches no attachment, and keeps nothing.
 */
export async function conversation(
  id: unknown,
  terms: readonly string[],
  io: Vault & Partial<Io>,
): Promise<Opened> {
  if (typeof id !== 'string' || !THREAD.test(id)) return { ok: false, why: 'gone' };
  let from = '';
  const looked = await look(terms, io, (client, sought, own, _, sent) => {
    from = own;
    return whole(client, id, sought, own, sent);
  });
  if (!looked.ok) return looked;
  return looked.got ? { ok: true, ...looked.got, from } : { ok: false, why: 'gone' };
}

/**
 * Sends the answer of the owner in one conversation of the connected Gmail, from the address of
 * the connection, to the person whom the newest mail of another person names. `id` is what
 * `conversations` gave, and `to` is the address that the owner saw for the answer: when a newer
 * mail made it another one, nothing is sent. A conversation outside this project gets no
 * answer. For every reason but `unsure`, the email did not go out.
 */
export async function answer(
  id: unknown,
  to: unknown,
  text: unknown,
  terms: readonly string[],
  io: Vault & Partial<Io>,
): Promise<Answered> {
  const no = (why: Unanswered): Answered => ({ ok: false, why });
  if (typeof id !== 'string' || !THREAD.test(id)) return no('gone');
  if (typeof text !== 'string' || !writable(text)) return no('draft');
  const looked = await look(terms, io, (client, sought, own, _, sent) =>
    askedIn(client, id, sought, own, sent),
  );
  if (!looked.ok) return looked;
  const asked = looked.got;
  if (!asked) return no('gone');
  if (!asked.to) return no('nobody');
  if (asked.to !== to) return no('changed');
  const mail = { to: asked.to, subject: asked.subject, body: text };
  const why = await looked.send(mail, asked.answers ?? undefined);
  return why ? no(why) : { ok: true };
}

/** The form of the name that Resend gives an inbox, a conversation and a mail. */
const ID = '[\\da-f]{8}-[\\da-f]{4}-[\\da-f]{4}-[\\da-f]{4}-[\\da-f]{12}';
const UUID = new RegExp(`^${ID}$`, 'i');
/** What names a conversation of Resend here: its inbox and itself. */
const PAIR = new RegExp(`^(${ID}):(${ID})$`, 'i');
/** How many inboxes of Resend one look goes through, and how many pages of one conversation. */
const INBOXES = 5;
const PAGES = 5;

/** Ends a look into Resend, with the reason for it. */
class Stopped extends Error {
  constructor(readonly why: Unopened) {
    super(why);
  }
}

/** Why Resend gave nothing to read: https://resend.com/docs/api-reference/errors */
function unreadByResend(status: number, answer: unknown): Unopened {
  const field = (name: string) => String((isRecord(answer) && answer[name]) || '');
  // A key that may only send. Resend says so with this status, and with another one for a key
  // that is switched off.
  if (status === 401 && field('name') === 'restricted_api_key') return 'restricted';
  if (status === 401 || /api_key/.test(field('name')) || /API key/i.test(field('message'))) {
    return 'signin';
  }
  if (status === 404) return 'gone';
  return status === 429 ? 'limit' : 'failed';
}

/** Reads one thing at Resend, as the rows of its answer. It ends the look when Resend said no. */
type Ask = (path: string) => Promise<{ rows: MailRow[]; more: boolean; valid: boolean }>;

/** What a look into Resend gives: what was read, or why nothing was. `send` gives an answer. */
type Peeked<T> =
  | {
      ok: true;
      got: T;
      send: (path: string, text: string, once: string) => Promise<Unanswered | null>;
    }
  | { ok: false; why: Unopened };

/**
 * Reads at Resend with the API key of the connection, for one piece of work. As for Gmail,
 * only product terms or a sent pitch can initiate a look.
 */
async function peek<T>(
  terms: readonly string[],
  io: Vault & Partial<Io>,
  work: (
    ask: Ask,
    inboxes: Box[],
    sought: readonly string[],
    now: Date,
    pitches: Draft[],
  ) => Promise<T>,
): Promise<Peeked<T>> {
  const at = real(io);
  const no = (why: Unopened): Peeked<T> => ({ ok: false, why });
  const kept = active(at.root, at.project).resend;
  if (!kept) return no('none');
  const now = at.now();
  const pitches = sentPitches(at, 'resend', kept, now);
  const sought = terms.filter((term) => TERM.test(term));
  if (!sought.length && !pitches.length) return no('terms');
  const key = await unsealed(at, kept);
  if (key === null) return no('locked');
  const ask: Ask = async (path) => {
    const got = await ofResend(at.api, key, path);
    if (got === 'certificate') throw new Stopped(got);
    if (!got.took) throw new Stopped(unreadByResend(got.status, got.said));
    // An answer that is no list must not read as an empty inbox.
    if (!isRecord(got.said) || !Array.isArray(got.said['data'])) throw new Stopped('failed');
    const rows = got.said['data'].filter(isRecord);
    const valid =
      rows.length === got.said['data'].length && typeof got.said['has_more'] === 'boolean';
    return { rows, more: got.said['has_more'] === true, valid };
  };
  const send = async (path: string, text: string, once: string): Promise<Unanswered | null> => {
    try {
      const got = await ofResend(at.api, key, path, { body: { text }, once });
      if (got === 'certificate' || got.took) return got === 'certificate' ? got : null;
      return got.status === 404 ? 'gone' : refusedByResend(got.status, got.said);
    } catch (error) {
      return unanswered(error);
    }
  };
  try {
    // Restrict the inboxes before listing, opening or replying, even for an explicit thread ID.
    const all = await boxes(ask);
    const inboxes =
      at.project === undefined ? all : all.filter((box) => box.address === kept.address);
    return { ok: true, got: await work(ask, inboxes, sought, now, pitches), send };
  } catch (error) {
    if (error instanceof Stopped) return no(error.why);
    if (error instanceof Error && error.name === 'TimeoutError') return no('late');
    const why = unanswered(error);
    // Nothing was given, so there is nothing that could have gone out.
    return no(why === 'unsure' ? 'failed' : (why as Unopened));
  }
}

/** What Resend gave as words, where it gave words. */
const wordOf = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** Who a mail of Resend says that it is from: `Name <address>`, or an address alone. */
function person(from: unknown): Pick<Received, 'name' | 'address'> {
  const said = wordOf(from) ?? '';
  const [, name = '', inside] = said.match(/^(.*)<([^<>]*)>\s*$/s) ?? [];
  return {
    name: outside(name.trim().replace(/^"(.*)"$/s, '$1'), NAME),
    address: addressOf(inside ?? said) ?? '',
  };
}

/** One inbox of Resend: its name there, and its address. */
interface Box {
  id: string;
  address: string;
}

/** The inboxes of the account, the newest first. */
async function boxes(ask: Ask): Promise<Box[]> {
  const { rows } = await ask('/inboxes?limit=100');
  return rows.flatMap((row) => {
    const id = wordOf(row['id']) ?? '';
    const address = addressOf(row['email_address']);
    return UUID.test(id) && address ? [{ id, address }] : [];
  });
}

/** The address under which Resend looks through one inbox for a term, word for word. */
const search = (box: Box, term: string, most: number) =>
  `/inboxes/${box.id}/threads/search?limit=${most}&query=${encodeURIComponent(`"${term}"`)}`;

type MailRow = Record<string, unknown>;

const recipient = (row: MailRow) =>
  Array.isArray(row.to) && row.to.length === 1 ? person(row.to[0]) : undefined;

/** Only the original outbound copy is proof. Another message from the same
 * person, even with the same subject, can be for a different project. */
function resendPitch(box: Box, mails: MailRow[], pitches: Draft[]) {
  const first = mails[0];
  if (
    !first ||
    !UUID.test(wordOf(first.id) ?? '') ||
    first.direction !== 'outbound' ||
    person(first.from).address !== box.address ||
    !isDate(first.received_at)
  )
    return undefined;
  const when = Date.parse(first.received_at);
  const text = wordOf(first.text)?.replace(/\r\n?/g, '\n').trimEnd();
  return pitches.find(
    (pitch) =>
      pitch.email === recipient(first)?.address &&
      pitch.subject === first.subject &&
      pitch.body.trimEnd() === text &&
      Math.abs(Date.parse(pitch.closed?.at ?? '') - when) < 5 * 60_000,
  );
}

function listedAt(box: Box, row: MailRow, details: boolean): Conversation | null {
  if (!UUID.test(wordOf(row.id) ?? '') || !isDate(row.received_at)) return null;
  const from = person(row.from);
  const own = from.address === box.address;
  const to = details && own && recipient(row);
  return {
    id: box.id + ':' + String(row.id),
    ...(to || from),
    subject: outside(wordOf(row.subject), TITLE),
    date: new Date(row.received_at).toISOString(),
    ...(details && from.address && { own }),
    ...(details && typeof row.read === 'boolean' && { unread: !own && !row.read }),
  };
}

function candidate(row: MailRow, pitches: Draft[]) {
  const from = person(row.from).address;
  const to = recipient(row)?.address;
  const subject = wordOf(row.subject)?.replace(/^(?:re:\s*)+/i, '');
  return pitches.some(
    (pitch) => pitch.email === from || pitch.email === to || pitch.subject === subject,
  );
}

/** Sent-only conversations are in a separate folder. On a follow-up check,
 * also look for activity outside the current inbox and fail closed on a partial list. */
async function trackedThreads(ask: Ask, box: Box, pitches: Draft[], followUp?: number) {
  const folders = followUp ? 'inbox,sent,archive,trash,spam' : 'inbox,sent';
  const { rows, more, valid } = await ask(
    '/inboxes/' + box.id + '/threads?limit=100&folders=' + folders,
  );
  const hits: Conversation[] = [];
  for (const row of rows.filter((row) => candidate(row, pitches)).slice(0, TALKS)) {
    const item = listedAt(box, row, true);
    if (!item || (followUp && row.folder && row.folder !== 'sent' && row.folder !== 'inbox'))
      continue;
    const { mails, complete } = await emailsOf(
      ask,
      '/inboxes/' + box.id + '/threads/' + String(row.id) + '/emails',
    );
    const pitch = resendPitch(box, mails, pitches);
    if (!pitch) continue;
    const last = mails.at(-1)!;
    const latest = listedAt(box, { ...last, id: row.id, read: row.read }, true);
    if (!latest) continue;
    const later = mails.slice(1).map((mail) => ({
      own: mail.direction === 'outbound',
      address: person(mail.from).address,
      text: wordOf(mail.text) ?? '',
      subject: wordOf(mail.subject) ?? '',
    }));
    const clear =
      !!followUp &&
      valid &&
      complete &&
      !more &&
      latest.date === item.date &&
      (row.email_count === undefined || row.email_count === mails.length) &&
      rows.every(
        (other) =>
          other === row ||
          (isDate(other.received_at) &&
            (Date.parse(other.received_at) < Date.parse(item.date) || !candidate(other, [pitch]))),
      );
    hits.push({ ...latest, own: last.direction === 'outbound', ...outcome(pitch, later, clear) });
  }
  return hits;
}

/**
 * The conversations of the inboxes of Resend that belong to a product: every one of an inbox for
 * which `whole` is true, and of another inbox those that name a term.
 */
async function threadsOf(
  ask: Ask,
  inboxes: Box[],
  terms: readonly string[],
  whole: (address: string) => boolean,
  now: Date,
  pitches?: Draft[],
  followUp?: number,
): Promise<Conversation[]> {
  const found = new Map<string, Conversation>();
  for (const box of inboxes.slice(0, INBOXES)) {
    const paths = followUp
      ? []
      : whole(box.address)
        ? [`/inboxes/${box.id}/threads?limit=${TALKS}`]
        : terms.map((term) => search(box, term, TALKS));
    for (const path of paths) {
      for (const row of (await ask(path)).rows) {
        const item = listedAt(box, row, pitches !== undefined);
        if (item && Date.parse(item.date) >= now.getTime() - BOX_DAYS * DAY)
          found.set(item.id, item);
      }
    }
    if (pitches?.length) {
      const linked = await trackedThreads(ask, box, pitches, followUp).catch((error: unknown) => {
        // Supplementary tracking must not hide an otherwise readable inbox.
        if (followUp) throw error;
        return [];
      });
      for (const row of linked) found.set(row.id, row);
    }
  }
  return [...found.values()]
    .sort((one, other) => other.date.localeCompare(one.date))
    .slice(0, TALKS);
}

/** One conversation of Resend: what the Mailbox shows of it, and the mail that an answer answers. */
interface Thread extends Whole {
  /** The address of the inbox. An answer goes out from it. */
  from: string;
  /** The path under which Resend takes an answer, or null when no mail can be answered. */
  answer: string | null;
}

async function emailsOf(ask: Ask, at: string) {
  const all: Record<string, unknown>[] = [];
  let complete = true;
  for (let page = 1, path = `${at}?limit=100`; ; page++) {
    // Resend gives the oldest mails first, a hundred at a time.
    const { rows, more, valid } = await ask(path);
    complete &&= valid;
    all.push(...rows);
    if (!more) break;
    const last = wordOf(rows.at(-1)?.['id']) ?? '';
    // Without its newest mail a conversation cannot be answered, so it is not shown in part.
    if (page === PAGES || !UUID.test(last)) throw new Stopped('failed');
    path = `${at}?limit=100&after=${last}`;
  }
  const when = (row: Record<string, unknown>) => new Date(String(row['received_at'])).getTime();
  // The newest mail decides where an answer goes, so the order is not taken on trust.
  const mails = all
    .filter((row) => isDate(row['received_at']))
    .sort((one, other) => when(one) - when(other));
  return { mails, complete: complete && mails.length === all.length };
}

/**
 * One conversation of Resend with its mails, the oldest first, or null: its inbox is not there,
 * or the conversation does not belong to the product, whoever asks for it.
 */
async function threadOf(
  ask: Ask,
  inboxes: Box[],
  [, inbox = '', id = '']: RegExpMatchArray,
  terms: readonly string[],
  whole: (address: string) => boolean,
  pitches: Draft[],
): Promise<Thread | null> {
  const box = inboxes.find((one) => one.id === inbox);
  if (!box) return null;
  let named = whole(box.address);
  for (const term of terms) {
    named ||= (await ask(search(box, term, 100))).rows.some((row) => row['id'] === id);
  }
  if (!named) {
    if (!pitches.length) return null;
    const { rows } = await ask('/inboxes/' + box.id + '/threads?limit=100&folders=inbox,sent');
    if (!rows.some((row) => row.id === id && candidate(row, pitches))) return null;
  }
  const at = `/inboxes/${box.id}/threads/${id}/emails`;
  const { mails } = await emailsOf(ask, at);
  if (!mails.length || (!named && !resendPitch(box, mails, pitches))) return null;
  const theirs = mails.findLast((row) => row['direction'] !== 'outbound');
  // Resend sends an answer to every address that the mail names for answers. The owner is
  // shown one address, so a mail that names several is not answered from here.
  const asks = Array.isArray(theirs?.['reply_to']) ? theirs['reply_to'] : [];
  const to = asks.length > 1 ? null : person(asks[0] ?? theirs?.['from']).address || null;
  const answers = wordOf(theirs?.['id']) ?? '';
  return {
    from: box.address,
    subject: outside(wordOf(mails.at(-1)?.['subject']), TITLE),
    messages: mails.slice(-TALK).map((row) => ({
      own: row['direction'] === 'outbound',
      ...person(row['from']),
      date: new Date(String(row.received_at)).toISOString(),
      text:
        passage(wordOf(row['text']) ?? '', WHOLE) ||
        passage(wordsOf(wordOf(row['html']) ?? ''), WHOLE) ||
        NO_TEXT,
    })),
    to,
    answer: to && UUID.test(answers) ? `${at}/${answers}/reply` : null,
  };
}

/**
 * Lists the conversations of the connected Resend that belong to a product, for the Mailbox: at
 * most 30, of the last 30 days, from the inboxes of the account. `whole` says for the address of
 * an inbox whether all its mail is mail of the product. Of another inbox, only the conversations
 * that have one of the terms show. It asks Resend only to read, and keeps nothing.
 */
export async function threads(
  terms: readonly string[],
  whole: (address: string) => boolean,
  io: Vault & Partial<Io>,
): Promise<Listed> {
  const peeked = await peek(terms, io, (ask, inboxes, sought, now, pitches) =>
    threadsOf(ask, inboxes, sought, whole, now, io.pitches && pitches, io.followUp),
  );
  if (peeked.ok) return { ok: true, conversations: peeked.got };
  // An inbox that is gone is no conversation that is gone: nothing was listed.
  return { ok: false, why: peeked.why === 'gone' ? 'failed' : peeked.why };
}

/**
 * Reads one conversation of the connected Resend, for the Mailbox: its 20 newest mails, with the
 * answers that went out from the inbox, each with its text. `id` is what `threads` gave.
 * A conversation that does not belong to the product is not opened.
 */
export async function thread(
  id: unknown,
  terms: readonly string[],
  whole: (address: string) => boolean,
  io: Vault & Partial<Io>,
): Promise<Opened> {
  const pair = typeof id === 'string' ? id.match(PAIR) : null;
  if (!pair) return { ok: false, why: 'gone' };
  const peeked = await peek(terms, io, (ask, inboxes, sought, _, pitches) =>
    threadOf(ask, inboxes, pair, sought, whole, pitches),
  );
  if (!peeked.ok) return peeked;
  if (!peeked.got) return { ok: false, why: 'gone' };
  const { subject, messages, from, to } = peeked.got;
  return { ok: true, subject, messages, from, to };
}

/**
 * Sends the answer of the owner in one conversation of the connected Resend, from the address of
 * its inbox, as an answer to the newest mail of another person. Resend decides from that mail to
 * whom it goes. `to` is the address that the owner saw for it: when a newer mail made it another
 * one, nothing is sent. For every reason but `unsure`, the email did not go out.
 */
export async function respond(
  id: unknown,
  to: unknown,
  words: unknown,
  terms: readonly string[],
  whole: (address: string) => boolean,
  io: Vault & Partial<Io>,
): Promise<Answered> {
  const no = (why: Unanswered): Answered => ({ ok: false, why });
  const pair = typeof id === 'string' ? id.match(PAIR) : null;
  if (!pair) return no('gone');
  if (typeof words !== 'string' || !writable(words)) return no('draft');
  const peeked = await peek(terms, io, (ask, inboxes, sought, _, pitches) =>
    threadOf(ask, inboxes, pair, sought, whole, pitches),
  );
  if (!peeked.ok) return peeked;
  const asked = peeked.got;
  if (!asked) return no('gone');
  if (!asked.to || !asked.answer) return no('nobody');
  if (asked.to !== to) return no('changed');
  // The same words to the same mail are one answer. Resend sends it once within 24 hours,
  // also when the owner tries again after a line that broke.
  const once = crypto
    .createHash('sha256')
    .update(JSON.stringify([asked.answer, words]))
    .digest('hex');
  const why = await peeked.send(asked.answer, words, once);
  return why ? no(why) : { ok: true };
}
