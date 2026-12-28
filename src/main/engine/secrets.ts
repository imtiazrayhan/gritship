// Looks for secrets in what is about to go to GitHub. What it finds is named by its kind, its
// file and its line, and never by its text: the board, the log and a pull request show that name.
// It starts no program, and it asks nobody whether a key works.
import { few, generated, prose, testing, type Line, type Touch } from './diffGate';

/** Something in a text that is, or looks like, a secret. */
export interface Leak {
  /** What it is, in words that fit after "holds". */
  what: string;
  line: number;
  /** True for one that has the form of a real key. It is never pushed. False: the owner looks. */
  sure: boolean;
}

/** The part of a key after its fixed beginning says whether it is a real one. So each has one group. */
const KEYS: readonly (readonly [what: string, form: RegExp])[] = [
  ['a token of GitHub', /\bgh[pousr]_([A-Za-z0-9]{36,255})\b/g],
  ['a token of GitHub', /\bgithub_pat_([A-Za-z0-9_]{70,255})\b/g],
  ['a token of GitLab', /\bglpat-([\w-]{20,255})/g],
  ['a token of Slack', /\bxox[abeoprs]-([\w-]{20,255})/g],
  ['the address of a Slack webhook', /hooks\.slack\.com\/services\/([\w/]{30,100})/g],
  [
    'the address of a Discord webhook',
    /discord(?:app)?\.com\/api\/webhooks\/\d+\/([\w-]{60,100})/g,
  ],
  ['a live key of Stripe or Clerk', /\b[sr]k_live_([A-Za-z0-9]{20,255})/g],
  ['the secret of a webhook', /\bwhsec_([A-Za-z0-9+/=]{24,255})/g],
  ['a key of OpenAI', /\bsk-(?:proj|svcacct|admin)-([\w-]{40,255})/g],
  ['a key of OpenAI', /\bsk-([A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20})\b/g],
  ['a key of Anthropic', /\bsk-ant-([\w-]{40,255})/g],
  ['a key of OpenRouter', /\bsk-or-v1-([a-f0-9]{64})\b/g],
  ['a key of Groq', /\bgsk_([A-Za-z0-9]{50,60})\b/g],
  ['a key of Resend', /\bre_([A-Za-z0-9]{6,12}_[A-Za-z0-9]{20,40})\b/g],
  ['a key of SendGrid', /\bSG\.([\w-]{16,32}\.[\w-]{32,64})/g],
  ['a token of npm', /\bnpm_([A-Za-z0-9]{36})\b/g],
  ['a token of PyPI', /\bpypi-AgEIcHlwaS5vcmc([\w-]{50,255})/g],
  ['a secret key of Supabase', /\bsb_secret_([\w-]{20,255})/g],
  ['a token of Shopify', /\bshp(?:at|ca|pa|ss)_([a-fA-F0-9]{32})\b/g],
  ['a token of Vercel Blob', /\bvercel_blob_rw_(\w{20,255})/g],
  ['a client secret of Google', /\bGOCSPX-([\w-]{28})/g],
  ['a token of Hugging Face', /\bhf_([A-Za-z0-9]{34})\b/g],
  ['a token of DigitalOcean', /\bdo[opr]_v1_([a-f0-9]{64})\b/g],
  ['a key of Linear', /\blin_api_([A-Za-z0-9]{40})\b/g],
];

/**
 * What can be a secret, and can be public as well. The key of Google that begins so stands in
 * the page of each app with Firebase, and the name of an access key of AWS is not its secret.
 */
const MAYBE: typeof KEYS = [
  ['the name of an access key of AWS', /\b(?:AKIA|ASIA)([A-Z2-7]{16})\b/g],
  ['a key of Google', /\bAIza([\w-]{35})/g],
  ['a test key of Stripe or Clerk', /\b[sr]k_test_([A-Za-z0-9]{20,255})/g],
];

/**
 * An address with a password in it. The host has a dot: `db` and `localhost` are names on the
 * computer itself.
 */
const ADDRESS =
  /:\/\/[^\s:@/'"`]{1,100}:([^\s@/'"`]{8,200})@(?!(?:127\.|0\.0|[\w.-]*example\.))[\w-]{1,100}\.[\w.-]{2,200}/g;

/** A value that is given to a name such as `apiKey` or `DB_PASSWORD`. */
const NAMED =
  /(?:secret|passw(?:or)?d|token|api_?key|private_?key|access_?key|credential)[\w-]{0,40}["'`]?\s{0,4}[:=]\s{0,4}(?:["'`]([^\s"'`]{16,400})["'`]|([^\s"'`;,(){}[\]<>$]{16,400})(?=\s|$))/gi;

/** How many different letters a text has, weighed by how often each one comes. In bits for a letter. */
function mixed(text: string): number {
  const often = new Map<string, number>();
  for (const one of text) often.set(one, (often.get(one) ?? 0) + 1);
  let bits = 0;
  for (const times of often.values()) {
    const share = times / text.length;
    bits -= share * Math.log2(share);
  }
  return bits;
}

/**
 * True for a text that somebody typed to stand for a secret, and that no computer made. A real
 * key is an even mix of letters. An example names itself, repeats a few letters, or counts up.
 */
function typed(text: string): boolean {
  if (
    /example|sample|dummy|fake|placeholder|change-?_?me|your[-_]|redacted|x{4}|\*{3}|\.{3}/i.test(
      text,
    )
  ) {
    return true;
  }
  // 16 signs of a computer have about 3.2 bits each when they are digits and the letters to f.
  if (mixed(text) < Math.min(3.5, 2.8 + text.length / 100)) return true;
  let steps = 0;
  for (let n = 1; n < text.length; n += 1) {
    if (Math.abs(text.charCodeAt(n) - text.charCodeAt(n - 1)) <= 1) steps += 1;
  }
  return steps / text.length > 0.4;
}

/** What the middle part of a JSON Web Token says of whose it is. */
function roleOf(part: string): unknown {
  try {
    const all: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return all && typeof all === 'object' && 'role' in all ? all.role : null;
  } catch {
    return undefined;
  }
}

/** How the text of a file counts. In a test and in a text to read, a key is an example more often. */
type Kind = 'code' | 'test' | 'prose' | 'generated';

/** The secrets in a few lines. `lines` can leave some out: each has its own number. */
function search(lines: readonly Line[], kind: Kind): Leak[] {
  // A file in UTF-16 has an empty byte after each letter.
  const texts = lines.map(({ text }) => text.replaceAll('\0', ''));
  const text = texts.join('\n');
  const found: Leak[] = [];
  const starts: number[] = [];
  let from = 0;
  for (const one of texts) {
    starts.push(from);
    from += one.length + 1;
  }
  const lineAt = (index: number) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const half = Math.ceil((low + high) / 2);
      if ((starts[half] ?? 0) <= index) low = half;
      else high = half - 1;
    }
    return lines[low]?.n ?? 1;
  };
  const add = (what: string, index: number, sure: boolean) => {
    const line = lineAt(index);
    // One line can hold a value that two rules know. The first one names it better.
    if (found.some((one) => one.line === line)) return;
    found.push({ what, line, sure: sure && kind !== 'test' });
  };

  // A key can be split over lines and over parts of a text that a program joins. Without the
  // signs that split it, its head and its body stand together.
  if (/PRIVATE/.test(text)) {
    const joined = text.replace(/\\[nr]|[\s"'`+,]/g, '');
    const body = /-----BEGIN[A-Z]{0,20}PRIVATEKEY(?:BLOCK)?-----([A-Za-z0-9/=:-]{100,400})/.exec(
      joined,
    )?.[1];
    if (body && !typed(body)) add('a private key', text.search(/BEGIN|PRIVATE/), true);
  }
  for (const [rules, sure] of [
    [KEYS, true],
    // A test and a text to read are full of addresses that nobody can sign in to.
    [
      kind === 'code' ? [...MAYBE, ['an address with a password in it', ADDRESS] as const] : MAYBE,
      false,
    ],
  ] as const) {
    for (const [what, form] of rules) {
      for (const one of text.matchAll(form)) {
        if (one[1] && !typed(one[1]) && !/\$\{|\{\{|%[A-Z_]+%/.test(one[1])) {
          add(what, one.index, sure);
        }
      }
    }
  }
  for (const one of text.matchAll(/\beyJ[\w-]{10,2000}\.(eyJ[\w-]{10,4000})\.[\w-]{20,}/g)) {
    const role = roleOf(one[1] ?? '');
    // The key of Supabase for everybody has this role, and stands in each page.
    if (role === 'anon' || role === undefined) continue;
    if (role === 'service_role') add('the service key of Supabase', one.index, true);
    else add('a token (JWT)', one.index, false);
  }
  // By its name alone a value is a secret only in code. A test, a text to read and a lock file
  // are full of such names.
  if (kind === 'code') {
    for (const one of text.matchAll(NAMED)) {
      const value = one[1] ?? one[2] ?? '';
      // A run of letters and digits, and no path, address, name of a variable or words in a row.
      const run = /[A-Za-z0-9+/=]{16,}/.exec(value)?.[0] ?? '';
      if (/:\/\/|^\.{0,2}\/|\$\{|\{\{|^process\.|^import\./.test(value)) continue;
      if (!/\d/.test(run) || !/[a-z]/i.test(run) || typed(run) || mixed(run) < 3.4) continue;
      add('what looks like a secret', one.index, false);
    }
  }
  return found.sort((a, b) => a.line - b.line);
}

/** The secrets that a change adds to its files. What it takes away was on GitHub before. */
export function leaks(touched: readonly Touch[]): (Leak & { file: string })[] {
  return touched.flatMap(({ file, added }) => {
    const kind = generated(file)
      ? 'generated'
      : testing(file)
        ? 'test'
        : // The file that shows which secrets the app wants has them empty, or with an example.
          prose(file) || /\.(example|sample|template)$/i.test(file)
          ? 'prose'
          : 'code';
    return search(added, kind).map((one) => ({ ...one, file }));
  });
}

/** The places of a few secrets in a sentence. */
export const places = (found: readonly (Leak & { file: string })[]): string =>
  few(found.map(({ what, file, line }) => `${what} in ${file}, line ${line}`));

/** Source excerpts also need the checks for credentials assigned to named variables. */
export const leaksIn = (words: string, kind: 'prose' | 'code' = 'prose'): Leak[] =>
  search(
    words.split('\n').map((text, n) => ({ n: n + 1, text })),
    kind,
  );
