// Takes secrets out of text that a program, a site or a model gave, before GritShip keeps it, shows
// it or hands it to an AI. It masks only what is surely a secret, by its form. Forge corrects a
// change from what a check printed, so a commit, a hash, an id and a test value stay as they are.
// What stands before a secret stays too: it says which key the owner has to replace.

/** The start of a key as its maker writes it, and what follows. No other word has this form. */
const KEYS: readonly (readonly [string, string])[] = [
  // GitHub, GitLab, npm and PyPI.
  ['gh[pousr]_|github_pat_', '\\w{30,}'],
  ['glpat-', '[\\w-]{20,}'],
  ['npm_', '[A-Za-z\\d]{36}'],
  ['pypi-AgE', '[\\w-]{50,}'],
  // Anthropic, OpenAI and others. Without a digit it is the class of a style sheet, as in sk-circle.
  ['sk-(?:ant|proj|svcacct|admin|or-v1)-', '[\\w-]{20,}'],
  ['sk-', '(?=[A-Za-z]*\\d)[A-Za-z\\d]{32,}'],
  ['hf_', '[A-Za-z\\d]{30,}'],
  ['gsk_', '[A-Za-z\\d]{40,}'],
  // Stripe. A key that begins with pk_ is public.
  ['[sr]k_(?:live|test)_', '[A-Za-z\\d]{16,}'],
  ['whsec_', '[A-Za-z\\d+/=]{24,}'],
  // Resend, SendGrid, Slack, Discord and Linear.
  // The look for a digit has an end: a text of such beginnings would be read to its end from each.
  ['re_', '(?=\\w{0,60}\\d)[A-Za-z\\d]{6,12}_[A-Za-z\\d]{20,}'],
  ['SG\\.', '[\\w-]{16,}\\.[\\w-]{16,}'],
  ['xox[abeoprs]-|xapp-', '[A-Za-z\\d-]{20,}'],
  ['https://hooks\\.slack\\.com/services/', '[\\w/]{20,}'],
  ['https://(?:\\w+\\.)?discord(?:app)?\\.com/api/webhooks/\\d+/', '[\\w-]{20,}'],
  ['lin_api_', '[A-Za-z\\d]{40}'],
  // Google, AWS, Vercel, Supabase, DigitalOcean and Shopify.
  ['AIza', '[\\w-]{35}'],
  ['GOCSPX-|ya29\\.', '[\\w-]{20,}'],
  ['(?:AKIA|ASIA)', '[A-Z\\d]{16}(?![A-Za-z\\d])'],
  ['vercel_blob_rw_', '\\w{20,}'],
  ['sb_secret_|sbp_', '[\\w-]{20,}'],
  ['do[opr]_v1_', '[a-f\\d]{64}'],
  ['shp(?:at|ca|pa|ss)_', '[A-Fa-f\\d]{32}'],
];

/**
 * A token that is signed: its first two parts are JSON. Without the other parts it is none, and it
 * is found all the same: the look then goes on behind it, and does not read the rest of the same
 * word once more from each `eyJ` in it.
 */
const SIGNED = /(?<![A-Za-z\d])eyJ[\w-]{8,}(\.eyJ[\w-]{8,}\.[\w-]{16,})?/g;

const LEADS = new RegExp(`^(?:${KEYS.map(([start]) => start).join('|')})`);
const KEY = new RegExp(
  `(?<![A-Za-z\\d])(?:${KEYS.map(([start, rest]) => `(?:${start})${rest}`).join('|')})`,
  'g',
);

/** A break in the text of a private key: a real one, or one that is written as \n in a string. */
const BREAK = '(?:\\s|\\\\[nr])';
const PRIVATE = '(?:[A-Z\\d]+ ){0,3}PRIVATE KEY(?: BLOCK)?-----';
/**
 * A private key: whole, without its end, and without its beginning, as a cut can leave it. Code that
 * puts one together has a variable in that place, and is none.
 */
const PEM = new RegExp(
  [
    `(-----BEGIN ${PRIVATE})(?:(?:[^-$<{]|-(?!----)){1,20000}-----END ${PRIVATE}|(?:${BREAK}*[A-Za-z\\d+/=]{24,})+)`,
    // It begins where a line of it begins, and has the lines of the longest key at most. Else a
    // long text of such letters is read again from each of them.
    `(?<![A-Za-z\\d+/=])(?:[A-Za-z\\d+/=]{24,}${BREAK}+){1,100}(?:[A-Za-z\\d+/=]{1,64}${BREAK}+)?-----END ${PRIVATE}`,
  ].join('|'),
  'g',
);

/** What stands before a secret in a header, an address and the settings of AWS, and the secret. */
const NAMED: readonly RegExp[] = [
  // Without a digit it is a word, such as "undefined".
  /(\bbearer\s+)(?=[A-Za-z._~+/=-]*\d)[\w.~+/=-]{20,}/gi,
  /(\bauthorization["']?\s*[:=]\s*["']?basic\s+)[A-Za-z\d+/=]{12,}/gi,
  // The password of an address. A variable in the code of the owner is none, and neither is a port.
  /(\b[a-z][a-z\d+.-]{0,30}:\/\/[^\s/:@?#"'`<>]*:)(?![$*{<[]|\d{1,5}[?#])[^\s/"'`<>]+(?=@)/gi,
  /((?<![A-Za-z])secret_?access_?key["']?\s*[:=]\s*["']?)[A-Za-z\d+/]{40}(?![A-Za-z\d+/])/gi,
];

const MASK = '[secret]';

function mask(text: string): string {
  // Asked for first: to look for a key without its beginning takes long in a text of such lines.
  const open = text.includes('PRIVATE KEY')
    ? text.replace(PEM, (_all, begins?: string) => `${begins ?? ''}${MASK}`)
    : text;
  const plain = open
    .replace(SIGNED, (all, rest?: string) => (rest ? `eyJ${MASK}` : all))
    .replace(KEY, (key) => `${LEADS.exec(key)?.[0] ?? ''}${MASK}`);
  return NAMED.reduce((left, form) => left.replace(form, `$1${MASK}`), plain);
}

/** A text without its secrets. */
export function redact(text: string): string {
  // Markdown writes a_b as a\_b, and a model that quotes a key does so too.
  const bare = text.replace(/\\([_-])/g, '$1');
  const clean = mask(bare);
  // Without a secret the text stays as it is, with each of its signs.
  return clean === bare ? text : clean;
}

/** The same for each text in a value that is JSON, such as the answer of a model. */
export const redacted = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value), (_name, one: unknown) =>
    typeof one === 'string' ? redact(one) : one,
  ) as T;
