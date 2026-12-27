import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Touch } from './diffGate';
import { leaks, leaksIn } from './secrets';

// Every key here is made when the test runs, from a beginning and letters that mean nothing. As
// one text in this file it would stop a push of this repo at GitHub.
const SIGNS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const random = (length: number, signs = SIGNS, seed = 'a') => {
  let out = '';
  for (let n = 0; out.length < length; n += 1) {
    for (const byte of createHash('sha256').update(`${seed}${n}`).digest()) {
      out += signs[byte % signs.length] ?? '';
    }
  }
  return out.slice(0, length);
};
const hex = '0123456789abcdef';
const part = (all: object) => Buffer.from(JSON.stringify(all)).toString('base64url');
const jwt = (role?: string) =>
  [part({ alg: 'HS256', typ: 'JWT' }), part({ iss: 'some', role }), random(43)].join('.');

const file = (name: string, ...rows: string[]): Touch => ({
  how: 'A',
  file: name,
  was: '000000',
  mode: '100644',
  added: rows.map((text, n) => ({ n: n + 1, text })),
  removed: [],
  patch: '',
});
const inFile = (name: string, ...rows: string[]) =>
  leaks([file(name, ...rows)]).map(({ what, line, sure }) => [what, line, sure]);

/** One key of each kind that has a form of its own. */
const KEYS: [string, string][] = [
  ['a token of GitHub', ['gh', 'p_', random(36)].join('')],
  ['a token of GitHub', ['github', '_pat_', random(82)].join('')],
  ['a token of GitLab', ['gl', 'pat-', random(20)].join('')],
  ['a token of Slack', ['xo', 'xb-', random(12, hex), '-', random(24)].join('')],
  [
    'the address of a Slack webhook',
    ['https://hooks.sl', 'ack.com/services/T', random(8), '/B', random(8), '/', random(24)].join(
      '',
    ),
  ],
  ['a live key of Stripe or Clerk', ['sk', '_live_', random(24)].join('')],
  ['the secret of a webhook', ['wh', 'sec_', random(32)].join('')],
  ['a key of OpenAI', ['sk', '-proj-', random(48)].join('')],
  ['a key of Anthropic', ['sk', '-ant-', 'api03-', random(90)].join('')],
  ['a key of Resend', ['re', '_', random(8), '_', random(24)].join('')],
  ['a key of SendGrid', ['S', 'G.', random(22), '.', random(43)].join('')],
  ['a token of npm', ['np', 'm_', random(36)].join('')],
  ['a secret key of Supabase', ['sb', '_secret_', random(31)].join('')],
  ['a token of Shopify', ['shp', 'at_', random(32, hex)].join('')],
  ['a client secret of Google', ['GOC', 'SPX-', random(28)].join('')],
  ['the service key of Supabase', jwt('service_role')],
];
const head = (kind = '') => ['-----BEGIN ', kind, 'PRIVATE', ' KEY-----'].join('');
const pem = (length = 1600) => random(length, `${SIGNS}+/`).match(/.{1,64}/g) ?? [];

describe('leaks', () => {
  it('names each kind of key by its line, and never says the key itself', () => {
    for (const [what, key] of KEYS) {
      expect(inFile('src/a.ts', 'const a = 1;', `const b = '${key}';`), what).toEqual([
        [what, 2, true],
      ]);
      expect(JSON.stringify(leaks([file('src/a.ts', key)])), what).not.toContain(key.slice(-12));
      // In a lock file, a text to read and the settings of the app as well.
      for (const name of ['yarn.lock', 'README.md', '.env', '.env.example']) {
        expect(inFile(name, `KEY=${key}`), `${what} in ${name}`).toEqual([[what, 1, true]]);
      }
      // In a test it can be there on purpose, so the owner says.
      expect(inFile('test/a.test.ts', `key('${key}')`), what).toEqual([[what, 1, false]]);
    }
  });

  it('finds a private key whole, in one text, and split into parts', () => {
    const rows = pem();
    const one = [['a private key', 1, true]];
    expect(inFile('key.txt', head('RSA '), ...rows)).toEqual(one);
    expect(inFile('a.json', `{ "private_key": "${head()}\\n${rows.join('\\n')}" }`)).toEqual(one);
    expect(
      inFile(
        'a.ts',
        `const key = '-----BEGIN ' +`,
        `  'PRIVATE' + ' KEY-----' +`,
        ...rows.map((row) => `  '${row}' +`),
      ),
    ).toEqual(one);
    // Only the head, as a program looks for one, and a key that somebody typed.
    expect(inFile('a.ts', `if (text.includes('${head()}')) return;`, 'const a = 1;')).toEqual([]);
    expect(inFile('a.ts', head(), 'x'.repeat(64), 'x'.repeat(64), 'x'.repeat(64))).toEqual([]);
  });

  it('finds a key in a file in UTF-16', () => {
    const [what, key] = KEYS[0] ?? ['', ''];
    const wide = [...`KEY=${key}`].join('\0');
    expect(inFile('a.txt', wide)).toEqual([[what, 1, true]]);
  });

  it('leaves to the owner what can be public, or only looks like a secret', () => {
    for (const [what, row] of [
      [
        'the name of an access key of AWS',
        `id: '${['AK', 'IA', random(16, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567')].join('')}'`,
      ],
      ['a key of Google', `x: '${['AI', 'za', random(35)].join('')}'`],
      ['a test key of Stripe or Clerk', `x: '${['sk', '_test_', random(24)].join('')}'`],
      [
        'an address with a password in it',
        `url('postgres://app:${random(16)}@db.some-host.com/app')`,
      ],
      ['a token (JWT)', `x: '${jwt('admin')}'`],
      ['what looks like a secret', `const apiKey = '${random(32)}';`],
      ['what looks like a secret', `"client_secret": "${random(40, hex)}"`],
      ['what looks like a secret', `SESSION_SECRET=${random(44, `${SIGNS}+/`)}`],
    ] as const) {
      expect(inFile('src/a.ts', row), what).toEqual([[what, 1, false]]);
    }
  });

  it('says nothing of an example, of a name, and of what is public', () => {
    for (const row of [
      `const key = '${['gh', 'p_', 'x'.repeat(36)].join('')}';`,
      `const key = '${['gh', 'p_', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('')}';`,
      `const key = '${['sk', '_live_', 'your_key_here_your_key_here'].join('')}';`,
      `const key = '${['AK', 'IA', 'IOSFODNN7EXAMPLE'].join('')}';`,
      `const apiKey = process.env.RESEND_API_KEY ?? '';`,
      'const apiKey = `${prefix}${process.env.SOME_LONG_NAME_1}`;',
      "const token = 'auth.errors.token.expired2.message';",
      "const tokenUrl = 'https://example.com/oauth2/v2.0/token1234567890abc';",
      "const tokenPath = '/api/v2/auth/tokens/refresh/1234abcd5678';",
      "secret: 'changeme-changeme-1234',",
      `token: '${['123e4567', 'e89b', '12d3', 'a456', '426614174000'].join('-')}',`,
      'const passwordResetTokenLifetimeInSeconds = 60 * 60 * 24;',
      'const accessKey = createAccessKeyFrom(someValue1, someOtherValue2);',
      'DATABASE_URL=postgres://postgres:postgres@localhost:5432/app',
      'DATABASE_URL=postgres://app:${DB_PASSWORD}@db.some-host.com/app',
      `url = 'postgres://app:${random(16)}@db:5432/app'`,
      `const anon = '${jwt('anon')}';`,
      `"integrity": "sha512-${random(86)}=="`,
      `const commit = '${random(40, hex)}';`,
      '--color-token-primary: oklch(0.7 0.1 200);',
    ]) {
      expect(inFile('src/a.ts', row), row.slice(0, 30)).toEqual([]);
    }
    // By its name alone a value counts in code only.
    for (const name of ['src/a.test.ts', 'docs/a.md', '.env.example', 'pnpm-lock.yaml']) {
      const url = `postgres://app:${random(16)}@db.some-host.com/app`;
      expect(inFile(name, `const apiKey = '${random(32)}';`, url), name).toEqual([]);
    }
  });

  it('says nothing of what a change takes away', () => {
    const [, key = ''] = KEYS[0] ?? [];
    const gone = { ...file('a.ts'), removed: [{ n: 1, text: key }] };
    expect(leaks([gone])).toEqual([]);
  });

  it('reads a lock file of 5 MB, and one long line, in a moment', () => {
    const rows = Array.from(
      { length: 40_000 },
      (_, n) => `      "integrity": "sha512-${random(8, SIGNS, String(n))}${'aB3+'.repeat(20)}==",`,
    );
    const long = random(2_000_000, `${SIGNS}+/`);
    const began = performance.now();
    expect(inFile('package-lock.json', ...rows)).toEqual([]);
    inFile('dist.js', `a="${long}"`, `token: ${'a'.repeat(500_000)}`, `://${'a:'.repeat(200_000)}`);
    // It takes a part of a second. The limit leaves room for a slow computer.
    expect(performance.now() - began).toBeLessThan(5000);
  });
});

describe('leaksIn', () => {
  it('finds a key in the words of a task or of a commit', () => {
    const [what, key] = KEYS[5] ?? ['', ''];
    expect(leaksIn(`Remove the key\n\nsrc/a.ts holds ${key} in line 3.`)).toEqual([
      { what, line: 3, sure: true },
    ]);
    expect(
      leaksIn('Read the key of Stripe from STRIPE_SECRET_KEY, and not from the code.'),
    ).toEqual([]);
  });
});
