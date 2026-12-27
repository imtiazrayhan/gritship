// Every secret here is made up. Each is put together when the test runs, so that no tool that looks
// for secrets in a repo takes one for real.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { redact, redacted } from './redact';

/** Letters and digits as a key has them, the same at each run. */
const random = (
  length: number,
  of = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz0123456789',
) => Array.from({ length }, (_, n) => of[(n * n * 7 + n * 13 + 5) % of.length]).join('');
const hex = (length: number) => random(length, '0123456789abcdef');
const lines = (count: number) => Array.from({ length: count }, () => random(64));

describe('redact', () => {
  it('masks a key by its form, and leaves what says whose it is', () => {
    for (const [start, rest] of [
      ['ghp_', random(36)],
      ['ghs_', random(36)],
      ['github_pat_', `${random(22)}_${random(59)}`],
      ['glpat-', random(20)],
      ['npm_', random(36)],
      ['sk-ant-', `api03-${random(80)}-${random(8)}AA`],
      ['sk-proj-', random(48)],
      ['sk-', random(48)],
      ['hf_', random(34)],
      ['sk_live_', random(24)],
      ['rk_test_', random(24)],
      ['whsec_', random(32)],
      ['re_', `${random(8)}_${random(24)}`],
      ['SG.', `${random(22)}.${random(43)}`],
      ['xoxb-', `${random(12)}-${random(12)}-${random(24)}`],
      ['https://hooks.slack.com/services/', `T${random(8)}/B${random(8)}/${random(24)}`],
      ['https://discord.com/api/webhooks/1234567890/', random(68)],
      ['AIza', random(35)],
      ['GOCSPX-', random(28)],
      ['AKIA', random(16, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567')],
      ['vercel_blob_rw_', `${random(16)}_${random(30)}`],
      ['sb_secret_', random(31)],
      ['dop_v1_', hex(64)],
      ['shpat_', hex(32)],
      ['gsk_', random(52)],
      ['lin_api_', random(40)],
      ['pypi-AgE', `IcHlwaS5vcmc${random(120)}`],
      ['eyJ', `${random(20)}.eyJ${random(60)}.${random(43)}`],
    ] as const) {
      const masked = `${start}[secret]`;
      expect(redact(`KEY="${start}${rest}" is not valid.`), start).toBe(
        `KEY="${masked}" is not valid.`,
      );
      // In an address and after an underscore too, and a second time in the text.
      expect(redact(`?k=${start}${rest}&a=1\nX_${start}${rest}`), start).toBe(
        `?k=${masked}&a=1\nX_${masked}`,
      );
      // What was masked once is not touched again.
      expect(redact(masked), start).toBe(masked);
    }
  });

  it('masks what a header, an address and the settings of AWS hold', () => {
    const token = hex(40);
    expect(redact(`{ authorization: 'Bearer ${token}' }`)).toBe(
      "{ authorization: 'Bearer [secret]' }",
    );
    const pair = Buffer.from('owner:pass word').toString('base64');
    expect(redact(`Authorization: Basic ${pair}\nHost: a.example`)).toBe(
      'Authorization: Basic [secret]\nHost: a.example',
    );
    expect(redact('at postgres://app:p@ss#1@db.example:5432/main failed')).toBe(
      'at postgres://app:[secret]@db.example:5432/main failed',
    );
    expect(redact('redis://:hunter22@localhost:6379')).toBe('redis://:[secret]@localhost:6379');
    expect(redact(`AWS_SECRET_ACCESS_KEY=${random(40)}`)).toBe('AWS_SECRET_ACCESS_KEY=[secret]');
    expect(redact(`"secretAccessKey": "${random(40)}",`)).toBe('"secretAccessKey": "[secret]",');
  });

  it('masks a private key, also one that a cut went through', () => {
    const [begin, end] = ['BEGIN', 'END'].map((one) => `-----${one} RSA PRIVATE KEY-----`);
    const body = [...lines(20), random(30)];

    expect(redact(`Read:\n${begin}\n${body.join('\n')}\n${end}\nDone.`)).toBe(
      `Read:\n${begin}[secret]\nDone.`,
    );
    // As one text of a string, and as one line.
    expect(redact(`"${begin}\\n${body.join('\\n')}\\n${end}\\n"`)).toBe(`"${begin}[secret]\\n"`);
    expect(redact(`${begin} ${body.join(' ')} ${end}`)).toBe(`${begin}[secret]`);
    // Without its end, and without its beginning.
    expect(redact(`${begin}\n${body.slice(0, 9).join('\n')}\nIt ran for 5 minutes.`)).toBe(
      `${begin}[secret]\nIt ran for 5 minutes.`,
    );
    expect(redact(`${body.slice(9).join('\n')}\n${end}\nDone.`)).toBe('[secret]\nDone.');
  });

  it('finds a key that a model wrote with the signs of Markdown', () => {
    expect(redact(`The key sk\\_live\\_${random(24)} is in src/pay.ts.`)).toBe(
      'The key sk_live_[secret] is in src/pay.ts.',
    );
    // Without a secret the signs stay.
    expect(redact('The file a\\_b.ts and /[\\w\\-]+/')).toBe('The file a\\_b.ts and /[\\w\\-]+/');
  });

  it('leaves alone what a check prints and Forge needs', () => {
    for (const text of [
      `commit ${hex(40)}`,
      `${hex(7)}..${hex(7)}  sha256:${hex(64)}`,
      '3f2b8c1e-7d4a-4e1b-9c55-0a1b2c3d4e5f',
      `"integrity": "sha512-${random(86)}=="`,
      `index-${random(8)}.js   142.10 kB`,
      `const digest = '${hex(128)}';`,
      // A class of a style sheet, a name of the code, and a key that everybody may see.
      '<div class="sk-folding-cube sk-circle-fade-dot-container-12">',
      're_compile_pattern_2 npm_config_registry hf_model sk_live_ whsec_ ghp_',
      `pk_live_${random(24)}`,
      // Values of a test, and code that has no secret in it.
      "expected { token: 'abc123', password: 'secret' } to equal { token: undefined }",
      'expected "Bearer undefined" to be "Bearer test-token"',
      'Authorization: Bearer ${token}',
      '`https://${user}:${pass}@${host}/`',
      'Bearer authentication is off. Basic authentication is on.',
      'http://localhost:5173/@vite/client http://127.0.0.1:3000/a@b.example',
      'http://localhost:3000?at=10:30&mail=a@b.example',
      'git@github.com:owner/thing.git https://a.example:8443/@scope/name',
      'at file:///repo/src/a.test.ts:12:5',
      '`-----BEGIN PRIVATE KEY-----\\n${body}\\n-----END PRIVATE KEY-----`',
      `-----BEGIN CERTIFICATE-----\n${lines(3).join('\n')}\n-----END CERTIFICATE-----`,
      `-----BEGIN PUBLIC KEY-----\n${lines(3).join('\n')}\n-----END PUBLIC KEY-----`,
    ]) {
      expect(redact(text), text).toBe(text);
    }
    const lock = fs.readFileSync('package-lock.json', 'utf8');
    expect(redact(lock) === lock).toBe(true);
  });

  it('finds a secret behind the start of a signed token that is none', () => {
    const token = `eyJ${random(20)}.eyJ${random(40)}.${random(43)}`;

    expect(redact(`id-${token}`)).toBe('id-eyJ[secret]');
    expect(redact(`eyJ-${random(9)} ${token}`)).toMatch(/^eyJ-\w{9} eyJ\[secret\]$/);
    expect(redact(`eyJ-${random(9)}-ghp_${random(36)}`)).toMatch(/-ghp_\[secret\]$/);
  });

  it('takes no longer for a text that is made of the start of secrets', () => {
    const began = performance.now();
    for (const one of [
      `${random(64)}\n`,
      '-----BEGIN PRIVATE KEY-----a',
      `-----END PRIVATE KEY-----\n${random(64)}\n`,
      'http://a:',
      'eyJaaaaaaaaaa.',
      'eyJ-',
      'eyJaaaaaaaa.eyJ-',
      're_',
      'bearer ',
      'a.',
    ]) {
      redact(one.repeat(100_000 / one.length));
    }
    expect(performance.now() - began).toBeLessThan(1000);
  });
});

describe('redacted', () => {
  it('masks each text in a value, and changes nothing else in it', () => {
    const value = { a: [`ghp_${random(36)}`, 7, null, true], b: { c: 'x' } };

    expect(redacted(value)).toEqual({ a: ['ghp_[secret]', 7, null, true], b: { c: 'x' } });
    expect(value.a[0]).toHaveLength(40);
  });
});
