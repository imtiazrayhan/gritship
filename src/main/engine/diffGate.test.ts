import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Held, Step } from '../../shared/board';
import {
  addressesOf,
  changesDatabase,
  few,
  generated,
  guarded,
  prose,
  RAW,
  stillHeld,
  testing,
  touches,
  weigh,
  type Touch,
} from './diffGate';
import { NEEDS_PASS } from './regression';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A repo with one commit, and what git says of the change that `edit` makes to it. */
function repo(
  before: Record<string, string | Buffer>,
  edit: (dir: string) => void,
  settings: string[] = [],
) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-gate-')));
  made.push(dir);
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' },
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  const write = (file: string, text: string | Buffer) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  git('init', '--quiet');
  for (const [file, text] of Object.entries(before)) write(file, text);
  git('add', '-A');
  git('commit', '--quiet', '--allow-empty', '-m', 'one');
  edit(dir);
  git('add', '-A');
  const set = settings.flatMap((one) => ['-c', one]);
  return git(...set, 'diff', '--cached', ...RAW, 'HEAD');
}

const texts = (lines: { text: string }[] | undefined) => lines?.map(({ text }) => text);

describe('touches', () => {
  it('names each file letter for letter, with its lines and their numbers', () => {
    const odd = 'we ird/"q"/naïve\ttab.ts';
    const out = repo(
      { 'a.ts': 'one\ntwo\nthree\nfour\nfive\nsix\nseven\n', 'gone.txt': 'x\n' },
      (dir) => {
        fs.writeFileSync(
          path.join(dir, 'a.ts'),
          'one\nTWO\nthree\nfour\nfive\nsix\nseven\neight\n',
        );
        fs.rmSync(path.join(dir, 'gone.txt'));
        fs.mkdirSync(path.join(dir, path.dirname(odd)), { recursive: true });
        fs.writeFileSync(path.join(dir, odd), 'new');
        fs.writeFileSync(path.join(dir, 'empty'), '');
      },
    );

    const all = touches(out);

    expect(all?.map(({ how, file }) => [how, file])).toEqual([
      ['M', 'a.ts'],
      ['A', 'empty'],
      ['D', 'gone.txt'],
      ['A', odd],
    ]);
    expect(all?.[0]).toMatchObject({
      was: '100644',
      mode: '100644',
      added: [
        { n: 2, text: 'TWO' },
        { n: 8, text: 'eight' },
      ],
      removed: [{ n: 2, text: 'two' }],
    });
    expect(all?.[1]).toMatchObject({ added: [], removed: [] });
    expect(all?.[2]).toMatchObject({ mode: '000000', removed: [{ n: 1, text: 'x' }] });
    expect(all?.[3]?.added).toEqual([{ n: 1, text: 'new' }]);
    expect(all?.[3]?.patch).toContain('+new\n');
  });

  it('reads a file and its patch as one also when a line looks like the head of another patch', () => {
    const lines = [
      '-- a/other.ts',
      '++ b/other.ts',
      'diff --git a/x b/x',
      '@@ -1,9 +1,9 @@',
      'old\rdiff --git a/y b/y',
      '\u2028diff --git a/z b/z',
      '',
    ];
    const out = repo({ 'a.txt': lines.join('\n') }, (dir) => {
      fs.rmSync(path.join(dir, 'a.txt'));
      fs.writeFileSync(path.join(dir, 'b.txt'), lines.join('\n'));
    });

    const all = touches(out);

    expect(all).toHaveLength(2);
    expect(texts(all?.[0]?.removed)).toEqual(lines.slice(0, -1));
    expect(texts(all?.[1]?.added)).toEqual(lines.slice(0, -1));
  });

  it('shows a file that the repo has git treat as no text, and one in another encoding', () => {
    const out = repo({ '.gitattributes': '*.ts -diff\n' }, (dir) => {
      fs.writeFileSync(path.join(dir, 'a.ts'), 'hidden\n');
      fs.writeFileSync(path.join(dir, 'b.txt'), Buffer.from('wide\n', 'utf16le'));
    });

    const all = touches(out);

    expect(texts(all?.[0]?.added)).toEqual(['hidden']);
    expect(all?.[1]?.added[0]?.text).toContain('w\0i\0d\0e');
  });

  it('keeps the files apart when one became a link, and tells a link', () => {
    const out = repo({ 'a.md': 'text\n', 'z.md': 'last\n' }, (dir) => {
      fs.rmSync(path.join(dir, 'a.md'));
      fs.symlinkSync('/etc/hosts', path.join(dir, 'a.md'));
      fs.writeFileSync(path.join(dir, 'z.md'), 'changed\n');
    });

    expect(touches(out)).toMatchObject([
      {
        how: 'T',
        was: '100644',
        mode: '120000',
        removed: [{ text: 'text' }],
        added: [{ text: '/etc/hosts' }],
      },
      { how: 'M', file: 'z.md', added: [{ text: 'changed' }] },
    ]);
  });

  it('does not depend on the settings that the user has for git', () => {
    const edit = (dir: string) => fs.writeFileSync(path.join(dir, 'a.ts'), 'one\n\nthree\n');
    const plain = touches(repo({ 'a.ts': 'one\n\ntwo\n' }, edit));
    const set = touches(
      repo({ 'a.ts': 'one\n\ntwo\n' }, edit, [
        'color.ui=always',
        'diff.noprefix=true',
        'diff.context=0',
        'diff.suppressBlankEmpty=true',
        'diff.external=true',
        'diff.renames=copies',
      ]),
    );

    expect(set?.[0]?.added).toEqual([{ n: 3, text: 'three' }]);
    expect(set?.[0]?.added).toEqual(plain?.[0]?.added);
    expect(set?.[0]?.removed).toEqual(plain?.[0]?.removed);
  });

  it('reads a lock file of 5 MB', () => {
    const long = Array.from(
      { length: 70_000 },
      (_, n) => `  "resolved-${n}": "${'x'.repeat(55)}",`,
    );
    const all = touches(
      repo({}, (dir) => fs.writeFileSync(path.join(dir, 'package-lock.json'), long.join('\n'))),
    );

    expect(all?.[0]?.added).toHaveLength(70_000);
  });

  it('gives nothing for an answer in another form, and an empty list for no change', () => {
    expect(touches('')).toEqual([]);
    const out = repo({ 'a.ts': 'one\n' }, (dir) =>
      fs.writeFileSync(path.join(dir, 'a.ts'), 'two\n'),
    );
    for (const other of [
      'error',
      out.slice(1),
      out.slice(0, 40),
      out.slice(0, -5),
      `${out}diff --git a/x b/x\n`,
      out.replace('diff --git', 'diff --cc'),
    ]) {
      expect(touches(other)).toBeNull();
    }
  });
});

const ok: Step = { name: 'test', ok: true, secs: 1, out: null };

type Files = Record<string, [was: string | null, is: string | null]>;
/** The change that takes each file from the first text to the second. */
function change(files: Files, more: Partial<Parameters<typeof weigh>[0]> = {}) {
  const rows = (text: string | null) => (text ?? '').split('\n');
  const touched = Object.entries(files).map(([file, [was, is]]): Touch => {
    const lines = (some: string | null, others: string | null) =>
      rows(some)
        .map((text, n) => ({ n: n + 1, text }))
        .filter(({ text }) => text && !rows(others).includes(text));
    return {
      how: was === null ? 'A' : is === null ? 'D' : 'M',
      file,
      was: was === null ? '000000' : '100644',
      mode: is === null ? '000000' : '100644',
      added: lines(is, was),
      removed: lines(was, is),
      patch: [...rows(was), ...rows(is)].join('\n'),
    };
  });
  return {
    touched,
    texts: new Map(Object.entries(files).map(([file, [was, is]]) => [file, { was, is }])),
    words: 'Fix the link in the footer.',
    steps: [ok],
    tests: true,
    secrets: '',
    read: 60_000,
    ...more,
  };
}
/** How far a change goes, and the first word that says why. */
const stops = (files: Files, more?: Partial<Parameters<typeof weigh>[0]>) =>
  weigh(change(files, more)).map((one) => one.stops);
const json = (all: object) => JSON.stringify(all, null, 2);

describe('addressesOf', () => {
  const hosts = (...lines: string[]) =>
    addressesOf(change({ 'docs/a.md': ['https://old.com', lines.join('\n')] }).touched).map(
      ({ host }) => host,
    );

  it('names the host of each web address that a change adds, however it is written', () => {
    expect(
      addressesOf(
        change({
          'docs/a.md': ['See https://old.com.', 'See https://old.com.\n[rent](https://a.com/x)'],
          'b.html': [null, '<a href="//b.com/">b</a> <a href="https://a.com">a</a>'],
          'gone.md': ['https://c.com', null],
        }).touched,
      ),
    ).toEqual([
      { host: 'a.com', file: 'docs/a.md' },
      { host: 'b.com', file: 'b.html' },
      { host: 'a.com', file: 'b.html' },
    ]);
    expect(
      hosts(
        'See https://a.com. And HTTP://WWW.B.com:8080/x?to=@example.com',
        '**https://c.com** https://d.com?to=@example.com',
        'https://someone:secret@e.com/x',
        String.raw`{ "page": "https:\/\/f.com\/x" }`,
        'Look at www.g.com, or not.',
        'https://münchen.de/',
      ),
    ).toEqual(['a.com', 'b.com', 'c.com', 'd.com', 'e.com', 'f.com', 'g.com', 'xn--mnchen-3ya.de']);
  });

  it('passes over what sends no reader anywhere', () => {
    expect(
      hosts(
        'https://example.com/a https://api.example.org https://shop.test http://a.invalid',
        'http://localhost:3000 http://127.0.0.1:8080/x http://printer.local/',
        'fetch(`https://${host}/x`); https://<your-domain>/ https://{site}/',
        // Names that a file writes for programs.
        '"@context": "https://schema.org"',
        '<svg xmlns="http://www.w3.org/2000/svg">',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        'Write to ada@mail.com. // not.an.address',
      ),
    ).toEqual([]);
    expect(addressesOf(change({ 'a.png': [null, 'a\0https://ns.adobe.com/'] }).touched)).toEqual(
      [],
    );
  });
});

describe('weigh', () => {
  it('holds a page that links to an address which nobody gave it', () => {
    const files: Files = { 'docs/a.md': [null, 'https://a.com and https://b.com'] };
    const addresses = [
      { host: 'a.com', file: 'docs/a.md' },
      { host: 'b.com', file: 'docs/a.md' },
    ];

    expect(weigh(change(files, { addresses }))).toEqual([
      {
        stops: 'release',
        said: 'It links to a.com and b.com, in docs/a.md. That is no source of this page, and the repository did not name it before.',
      },
    ]);
    expect(weigh(change(files, { addresses: [] }))).toEqual([]);
    // Only a new page with sources is asked for them.
    expect(weigh(change(files))).toEqual([]);
  });

  it('holds an experiment missing its flag, strict variant check or tests of both arms', () => {
    const experiment = 'gritship-activation-0123456789abcdef';
    const use = "const show = posthog.getFeatureFlag('" + experiment + "') === 'variant'";
    const check = "for (const arm of ['control','variant']) assertWorks(arm)";
    const gate = (source: string, tests: string) =>
      stops({ 'src/app.ts': ['', source], 'src/app.test.ts': ['', tests] }, { experiment });
    expect(gate(use, check)).toEqual([]);
    for (const source of [
      use.replace(experiment, 'another'),
      use.replace('===', '!=='),
      use.split(' ===')[0]!,
    ])
      expect(gate(source, check)).toContain('push');
    expect(gate(use, 'test()')).toContain('push');
  });
  it('lets the usual work of an agent go all the way', () => {
    const page = (more = '') =>
      `<html>\n<link rel="canonical" href="https://example.com/a">\n<script type="application/ld+json">\n${json({ '@context': 'https://schema.org', '@type': 'Article', headline: 'A "b" & c' })}\n</script>${more}</html>`;
    const manifest = {
      scripts: { lint: 'eslint .', test: 'vitest run' },
      dependencies: { next: '16.0.0' },
    };
    for (const [why, files] of Object.entries<Files>({
      'a page with structured data, its canonical link and its entry in the sitemap': {
        'public/a.html': [null, page()],
        'public/sitemap.xml': ['<urlset>\n</urlset>', '<urlset>\n<url>\n</url>\n</urlset>'],
        'public/robots.txt': [
          'User-agent: *\nAllow: /',
          'User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml',
        ],
      },
      'structured data that a program fills in': {
        'app/a/page.tsx': [
          null,
          '<script type="application/ld+json">{JSON.stringify(data)}</script>',
        ],
        'src/a.vue': [null, '<script type="application/ld+json">{{ data }}</script>'],
        'src/a.astro': [
          null,
          '<script type="application/ld+json" set:html={JSON.stringify(schema)} />\n<p>{ [1] }</p>\n<script>let a = 1</script>',
        ],
        'a.liquid': [
          null,
          '<script type="application/ld+json">{ "name": "{{ product.title }}", }</script>',
        ],
      },
      'a newer version of a package': {
        'package.json': [json(manifest), json({ ...manifest, dependencies: { next: '^16.1.0' } })],
        'package-lock.json': ['{}', '{ "a": 1 }'],
      },
      'a new test, and one that it renames': {
        'src/a.test.ts': [
          "it('is a', () => {});",
          "it('is one a', () => {});\nit('is b', () => {});",
        ],
      },
      'a test that moves to another file': {
        'src/a.test.ts': ["it('is a', () => {});\nit('is b', () => {});", "it('is a', () => {});"],
        'src/b.test.ts': [null, "it('is b', () => {});"],
      },
      'a test that runs on a Mac only': {
        'src/a.test.ts': ["it('is a', () => {});", "it.skipIf(linux)('is a', () => {});"],
      },
      'a test that says that a call has the wrong type': {
        'src/a.test.ts': ['x', '// @ts-expect-error a number is no name\nx'],
      },
      'a sitemap that leaves out pages that are kept from search engines': {
        'app/sitemap.ts': ['a', 'a\npages.filter((page) => !page.noindex)'],
      },
      'a robots.txt that keeps one crawler out, and one folder': {
        'public/robots.txt': [
          'User-agent: *\nAllow: /',
          'User-agent: *\nDisallow: /admin\n\nUser-agent: GPTBot\nDisallow: /',
        ],
      },
      'the page that a site had with broken structured data before': {
        'a.html': [
          '<script type="application/ld+json">{ "a": }</script>',
          '<script type="application/ld+json">{ "a": }</script><p>',
        ],
      },
      'words in a text that only name a setting': {
        'docs/seo.md': ['a', 'a\nUse noindex to hide a page. it.skip and eslint-disable are bad.'],
      },
      'an example of the settings file with the secrets': {
        '.env.example': ['A=', 'A=\nAPI_KEY='],
      },
    })) {
      expect(weigh(change(files)), why).toEqual([]);
    }
  });

  it('pushes nothing that GitHub, git or an AI tool obeys, and no link', () => {
    for (const file of [
      '.github/workflows/ci.yml',
      '.GitHub/CODEOWNERS',
      '.npmrc',
      'packages/a/.NPMRC',
      'pnpm-workspace.yaml',
      '.pnpmfile.cjs',
      '.circleci/config.yml',
      '.gitlab-ci.yml',
      'azure-pipelines.yml',
      'ops/azure-pipelines-nightly.yaml',
      '.buildkite/pipeline.yml',
      '.travis.yml',
      'Jenkinsfile',
      'ops/Jenkinsfile.nightly',
      'cloudbuild.yaml',
      'bitbucket-pipelines.yml',
      '.gitattributes',
      '.gitmodules',
      '.husky/pre-commit',
      '.claude/settings.json',
      'a/.agents/skills/x/SKILL.md',
      '.gemini/settings.json',
      '.mcp.json',
      '.env',
      '.env.production',
      'certs/server.pem',
    ]) {
      expect(stops({ [file]: ['a', 'b'] }), file).toEqual(['push']);
    }
    const [link] = change({ 'a.md': ['a', '/etc/hosts'] }).touched;
    for (const how of [{ mode: '120000' }, { mode: '160000' }, { was: '120000', how: 'T' }]) {
      const touched = [{ ...(link as Touch), ...how }];
      expect(stops({}, { touched }), JSON.stringify(how)).toEqual(['push']);
    }
    // A secret file or a link that goes away is what the owner wants.
    expect(stops({ '.env': ['A=1', null] })).toEqual([]);
    expect(
      stops({}, { touched: [{ ...(link as Touch), how: 'D', was: '120000', mode: '000000' }] }),
    ).toEqual([]);
  });

  it('pushes no change of the scripts that the checks are, and lets the task repair the one that it names', () => {
    const scripts = { lint: 'eslint .', test: 'vitest run' };
    const to = (is: object | string | null): Files => ({
      'package.json': [json({ scripts }), typeof is === 'string' ? is : is && json(is)],
    });
    expect(stops(to({ scripts: { ...scripts, test: 'true' } }))).toEqual(['push']);
    expect(stops(to({ scripts: { lint: 'eslint .' } }))).toEqual(['push']);
    expect(stops(to({ scripts: { ...scripts, pretest: 'rm -r test' } }))).toEqual(['push']);
    expect(stops(to('{ scripts'))).toEqual(['push']);
    expect(stops(to(null))).toEqual(['push']);
    expect(stops(to({ scripts: { ...scripts, format: 'prettier .' } }))).toEqual([]);
    expect(stops({ 'Package.json': [json({ scripts }), json({ scripts })] })).toEqual(['push']);

    // It gets its pull request by itself. The main branch waits.
    const repairs = { repairs: 'test' };
    const mended = { scripts: { ...scripts, test: 'vitest run --pool forks', pretest: 'tsc' } };
    expect(weigh(change(to(mended), repairs))).toEqual([
      {
        stops: 'release',
        said: 'It changes the scripts test and pretest in package.json. The checks are such scripts.',
      },
    ]);
    expect(stops(to({ scripts: { lint: 'true', test: 'vitest' } }), repairs)).toEqual([
      'push',
      'release',
    ]);
  });

  it('pushes nothing that looks like a secret', () => {
    const secrets = 'a key of Google in src/a.ts, line 3';
    expect(weigh(change({ 'src/a.ts': ['a', 'b'] }, { secrets }))).toEqual([
      {
        stops: 'push',
        said: 'It has a key of Google in src/a.ts, line 3. Look whether that is secret.',
      },
    ]);
  });

  it('pushes no page with structured data that no program can read', () => {
    const block = (text: string): Files => ({
      'a.html': ['<html>', `<script type="application/ld+json">${text}</script>`],
    });
    expect(stops(block('{ "a": "</script><script>alert(1)</script>" }'))).toEqual(['push']);
    expect(stops(block('{ "a": "<!-- b" }'))).toEqual(['push']);
    expect(stops(block('{ "a": 1, }'))).toEqual(['push']);
    expect(stops(block('{ "a": 1 }'))).toEqual([]);
  });

  it('releases no change by itself that has the checks prove less', () => {
    for (const [why, files] of Object.entries<Files>({
      'a test that is left out': {
        'src/a.test.ts': ["it('is a', () => {", "it.skip('is a', () => {"],
      },
      'a test that has the others left out': {
        'src/a.test.ts': ["describe('a', () => {", "describe.only('a', () => {"],
      },
      'a test that is gone': { 'src/a.test.ts': ["it('is a', () => {});\nx", 'x'] },
      'a file with tests that is gone': { 'test/a.py': ['def test_a():\n  pass', null] },
      'a linter that looks away': { 'src/a.ts': ['a', '// eslint-disable-next-line\na'] },
      'a type check that looks away': { 'src/a.ts': ['a', '// @ts-expect-error later\na'] },
      'the settings of a linter': { 'eslint.config.mjs': ['a', 'b'] },
      'the settings of the type check': {
        'packages/a/tsconfig.json': ['{ "strict": true }', '{}'],
      },
      'the settings of the tests in package.json': {
        'package.json': [json({ jest: {} }), json({ jest: { testMatch: [] } })],
      },
    })) {
      expect(stops(files), why).toEqual(['release']);
    }
    // One that looked away before and is moved, or taken away.
    expect(
      stops({
        'src/a.ts': ['// eslint-disable-next-line x\na', 'a\n// eslint-disable-next-line y'],
      }),
    ).toEqual([]);
  });

  it('holds the settings of a check only outside full autonomy, and everything else in both', () => {
    const scripts = (test: string) => json({ scripts: { test } });
    for (const files of [
      { 'vitest.config.ts': ['a', 'b'] },
      { 'turbo.json': ['{}', '{ "a": 1 }'] },
      { 'package.json': [json({ jest: {} }), json({ jest: { testMatch: [] } })] },
    ] as Files[]) {
      expect(stops(files), json(files)).toEqual(['release']);
      expect(stops(files, { unattended: true }), json(files)).toEqual([]);
    }
    for (const [stop, files] of [
      ['push', { '.github/workflows/ci.yml': ['a', 'b'] }],
      ['push', { '.circleci/config.yml': ['a', 'b'] }],
      ['push', { 'package.json': [scripts('vitest run'), scripts('true')] }],
      ['push', { '.npmrc': [null, 'script-shell=/usr/bin/true'] }],
      ['release', { 'supabase/a.sql': [null, 'drop table users;'] }],
      ['release', { 'package.json': ['{}', json({ dependencies: { b: '1.0.0' } })] }],
      ['release', { 'src/a.test.ts': ["it('is a', () => {});\nx", 'x'] }],
      ['release', { 'src/a.test.ts': ["it('is a', () => {", "it.skip('is a', () => {"] }],
      ['release', { 'src/a.ts': ['a', '// eslint-disable-next-line\na'] }],
    ] as [string, Files][]) {
      expect(stops(files), json(files)).toEqual([stop]);
      expect(stops(files, { unattended: true }), json(files)).toEqual([stop]);
    }
  });

  // Boards on disk hold these texts.
  it('drops from the recorded holds only those on the checks, and only without an owner who looks', () => {
    const guards: Held[] = [
      'It changes the settings of a check, in a.config.ts, b.config.ts, c.config.ts and 2 more.',
      'An existing regression test changed. Review gritship-regression-1.test.ts before release.',
      'A previously released test is missing, changed or did not report a pass. Review gritship-regression-1.test.ts.',
    ].map((said) => ({ stops: 'release', said }));
    const others: Held[] = [
      ...weigh(change({ 'schema.sql': [null, 'x'], '.github/a.yml': [null, 'x'] })),
      ...guards.map(({ said }): Held => ({ stops: 'push', said })),
      { stops: 'release', said: NEEDS_PASS },
    ];
    expect(stillHeld([...guards, ...others], true)).toEqual(others);
    expect(stillHeld([...guards, ...others], false)).toEqual([...guards, ...others]);
    expect(stillHeld(undefined, true)).toEqual([]);
  });

  it('knows its hold on a change to the database, and takes no other one for it', () => {
    const database = weigh(
      change({ 'schema.sql': [null, 'x'], 'db/migrations/1.ts': [null, 'x'] }),
    );
    expect(database.map(changesDatabase)).toEqual([true]);
    expect(database.map(({ said }) => changesDatabase({ stops: 'push', said }))).toEqual([false]);
    // An agent chooses the names of its files, and the hold on the host begins with the same words.
    const host = weigh(change({ 'the database, in a/vercel.json': ['{}', '{ "a": 1 }'] }));
    expect(host.map(({ said }) => said)).toEqual([
      'It changes the database, in a/vercel.json, which the task does not name. The host of the site obeys it.',
    ]);
    expect(host.map(changesDatabase)).toEqual([false]);
  });

  it('releases no change by itself that no check proves', () => {
    const empty: Step = { ...ok, empty: true };
    const lint: Step = { ...ok, name: 'lint' };
    const alone: Step = { ...ok, ok: false, alone: true };
    const files: Files = { 'src/a.ts': ['a', 'b'] };
    expect(stops(files, { steps: [empty] })).toEqual(['push']);
    expect(stops(files, { steps: [lint, empty] })).toEqual(['release']);
    // A repo without a test has none to run.
    expect(stops(files, { steps: [lint, empty], tests: false })).toEqual([]);
    expect(stops(files, { steps: [lint, alone] })).toEqual(['release']);
    expect(weigh(change(files, { steps: [alone, { ...alone, name: 'e2e' }] }))).toEqual([
      {
        stops: 'release',
        said: 'The checks test and e2e fail without this change too, so they say nothing about it.',
      },
    ]);
  });

  it('releases no change by itself that the task does not name, and that reaches far', () => {
    const packages = (is: object): Files => ({
      'package.json': [json({ dependencies: { a: '1.0.0' } }), json({ dependencies: is })],
    });
    expect(stops(packages({ a: '1.0.0', b: '1.0.0' }))).toEqual(['release']);
    expect(stops(packages({ a: 'github:someone/a' }))).toEqual(['release']);
    expect(stops(packages({ a: 'npm:b@1.0.0' }))).toEqual(['release']);
    expect(stops(packages({ a: 'workspace:*' }))).toEqual([]);

    // Another package under the name of one that a package asks for. A version alone is none.
    const instead = (is: object, was: object = {}): Files => ({
      'package.json': [json({ name: 'a', ...was }), json({ name: 'a', ...is })],
    });
    for (const is of [
      { overrides: { b: 'npm:c@1.0.0' } },
      { overrides: { a: { '.': '1.0.0', b: 'https://example.com/b.tgz' } } },
      { resolutions: { '**/b': 'someone/b' } },
      { pnpm: { overrides: { 'a>b': 'link:../b' } } },
    ]) {
      expect(stops(instead(is)), json(is)).toEqual(['release']);
      expect(stops(instead(is, is)), json(is)).toEqual([]);
      expect(stops(instead({}, is)), json(is)).toEqual([]);
    }
    expect(weigh(change(instead({ overrides: { a: { b: 'npm:c@1.0.0' } } })))).toEqual([
      {
        stops: 'release',
        said: 'It brings in b, which the project did not use before.',
      },
    ]);
    for (const is of [
      { overrides: { b: '^1.2.0', c: '$c' } },
      { resolutions: { b: 'npm:1.2.0' } },
      { pnpm: { overrides: { b: 'workspace:*' } } },
    ]) {
      expect(stops(instead(is)), json(is)).toEqual([]);
    }

    for (const file of ['next.config.ts', 'vercel.json', 'Dockerfile', 'public/_redirects']) {
      expect(stops({ [file]: ['a', 'b'] }), file).toEqual(['release']);
      const words = `Change ${path.basename(file)}: the old address must lead to the new one.`;
      expect(stops({ [file]: ['a', 'b'] }, { words }), file).toEqual([]);
    }
    expect(stops({ 'AGENTS.md': ['a', 'b'] })).toEqual(['release']);
    expect(stops({ 'AGENTS.md': ['a', 'b'] }, { words: 'Correct AGENTS.md.' })).toEqual([]);
    expect(stops({ 'db/migrations/0002_drop.ts': [null, 'b'] })).toEqual(['release']);
    expect(stops({ 'supabase/a.sql': [null, 'drop table users;'] })).toEqual(['release']);
  });

  describe('a package that the owner approved', () => {
    const approve = (name: string, version: string, dev = false) => ({
      name,
      version,
      license: 'MIT',
      integrity: 'sha512-' + 'A'.repeat(86) + '==',
      dev,
    });
    const approved = [approve('b', '1.0.0'), approve('@c/d', '2.0.0', true)];
    /** What is held of a change that leaves package.json like this, without an owner who looks. */
    const held = (is: object, more: object = { unattended: true, approved }) =>
      weigh(
        change(
          { 'package.json': [json({ dependencies: { a: '1.0.0' } }), json({ name: 'x', ...is })] },
          more,
        ),
      );
    const brings = (names: string): Held[] => [
      {
        stops: 'release',
        said: `It brings in ${names}, which the project did not use before.`,
      },
    ];

    it('makes no hold in exactly the version and the place that GritShip writes', () => {
      expect(
        held({ dependencies: { a: '1.0.0', b: '1.0.0' }, devDependencies: { '@c/d': '2.0.0' } }),
      ).toEqual([]);
      // What replaces another package says nothing about this one.
      expect(
        held({ dependencies: { a: '1.0.0', b: '1.0.0' }, overrides: { left: '2.0.0' } }),
      ).toEqual([]);
    });

    it('leaves the hold on every package that the owner did not approve, and names only those', () => {
      expect(held({ dependencies: { b: '1.0.0', left: '1.0.0' } })).toEqual(brings('left'));
      expect(held({ dependencies: { b: '1.0.0' } }, { unattended: true })).toEqual(brings('b'));
      expect(held({ dependencies: { b: '1.0.0' } }, { approved })).toEqual(brings('b'));
    });

    it('keeps its hold below the root of the repo, where no lockfile was looked at', () => {
      const asks = json({ dependencies: { b: '1.0.0' } });
      const files: Files = { 'package.json': ['{}', asks], 'site/package.json': ['{}', asks] };
      expect(weigh(change(files, { unattended: true, approved }))).toEqual(brings('b'));
    });

    it.each([
      ['another version', { dependencies: { b: '1.0.1' } }],
      ['a range', { dependencies: { b: '^1.0.0' } }],
      ['a range that holds one version', { dependencies: { b: '=1.0.0' } }],
      ['a tag', { dependencies: { b: 'latest' } }],
      ['a repo', { dependencies: { b: 'github:someone/b#1.0.0' } }],
      ['a folder', { dependencies: { b: 'file:../b' } }],
      ['another package under its name', { dependencies: { b: 'npm:c@1.0.0' } }],
      ['another group', { devDependencies: { b: '1.0.0' } }],
      [
        'a second entry from elsewhere',
        { dependencies: { b: '1.0.0' }, optionalDependencies: { b: 'github:someone/b' } },
      ],
      ['an override', { dependencies: { b: '1.0.0' }, overrides: { b: '2.0.0' } }],
      [
        'an override below another package',
        { dependencies: { b: '1.0.0' }, overrides: { a: { 'b@1': '2.0.0' } } },
      ],
      [
        'an override of pnpm',
        { dependencies: { b: '1.0.0' }, pnpm: { overrides: { 'a>b@>=1': '2.0.0' } } },
      ],
      [
        'a resolution of yarn',
        { dependencies: { b: '1.0.0' }, resolutions: { '**/b': 'npm:2.0.0' } },
      ],
    ])('keeps its hold with %s', (_, is) => {
      expect(held(is)).toEqual(brings('b'));
    });
  });

  it('releases no change by itself that takes pages out of the search engines', () => {
    const robots = (is: string): Files => ({
      'public/robots.txt': ['User-agent: *\nAllow: /', is],
    });
    expect(stops(robots('User-agent: *\nDisallow: /'))).toEqual(['release']);
    expect(stops(robots('User-agent: a\nUser-agent: Googlebot\nDisallow: / # all'))).toEqual([
      'release',
    ]);
    expect(stops(robots('User-agent: *\nDisallow: /\nAllow: /'))).toEqual([]);
    expect(stops({ 'app/robots.ts': ['a', "rules: { userAgent: '*', disallow: '/' },"] })).toEqual([
      'release',
    ]);
    const hidden: Files = {
      'app/a/page.tsx': ['a', "export const metadata = { robots: 'noindex, nofollow' };"],
    };
    expect(stops(hidden)).toEqual(['release']);
    expect(stops(hidden, { words: 'Set noindex on the page of thanks.' })).toEqual([]);
    expect(
      stops({
        'app/a/page.tsx': ['a', 'export const metadata = {\nrobots: {\nindex: false,\n} };'],
      }),
    ).toEqual(['release']);
    expect(stops({ 'content/a.md': ['a', '---\nnoindex: true\n---\na'] })).toEqual(['release']);
  });

  it('releases no change by itself that is too long for the second reader, and counts no lock file', () => {
    const long = 'const a = 1;\n'.repeat(200);
    expect(stops({ 'src/a.ts': [null, long] }, { read: 1000 })).toEqual(['release']);
    expect(
      stops(
        {
          'pnpm-lock.yaml': [null, long],
          'docs/a.md': [null, long],
          'src/a.test.ts': [null, long],
        },
        { read: 1000 },
      ),
    ).toEqual([]);
    // Only its name says that a tool writes it. The AI typed what a change does in it.
    for (const file of ['src/vendor.min.js', 'src/__tests__/__snapshots__/a.snap']) {
      expect(stops({ [file]: [null, long] }, { read: 1000 }), file).toEqual(['release']);
    }
  });

  it('counts no picture of a command as a part of what the second reader had to read', () => {
    const big = `a\0${'b'.repeat(2000)}`;
    const long = 'It is too long for the second reader, who was given a part of it.';
    const said = (files: Files, more: Parameters<typeof change>[1]) =>
      weigh(change(files, { read: 1000, ...more })).map((one) => one.said);
    const file = 'public/a.png';

    expect(said({ [file]: [null, big] }, { made: [file] })).toEqual([]);
    expect(said({ [file]: [null, big] }, {})).toContain(long);
    // The reader gets a text that a command wrote, and each other file of the change.
    expect(said({ 'src/list.ts': [null, 'a\n'.repeat(600)] }, { made: ['src/list.ts'] })).toEqual([
      long,
    ]);
    const both: Files = { [file]: [null, big], 'src/a.ts': [null, 'a\n'.repeat(600)] };
    expect(said(both, { made: [file] })).toEqual([long]);
  });

  it('releases no file by itself that the second reader cannot be shown', () => {
    expect(weigh(change({ 'public/a.bin': ['a', 'a\0b'] }))).toEqual([
      {
        stops: 'release',
        said: 'It changes public/a.bin, which is no text. The second reader was not shown it.',
      },
    ]);
    expect(stops({ 'public/a.png': ['a\0b', null] })).toEqual([]);
  });

  it('lets a picture go that a command of the site wrote, and nothing else about it', () => {
    const files: Files = { 'public/a.png': [null, 'a\0b'], 'public/b.png': [null, 'c\0d'] };

    expect(weigh(change(files, { made: ['public/a.png', 'public/b.png'] }))).toEqual([]);
    // One that the command did not write, or that was changed since, waits as before.
    expect(weigh(change(files, { made: ['public/a.png'] }))).toEqual([
      {
        stops: 'release',
        said: 'It changes public/b.png, which is no text. The second reader was not shown it.',
      },
    ]);

    // Every other rule still sees such a file.
    for (const file of ['public/server.pem', '.github/a.png', '.npmrc', 'public/.env']) {
      expect(stops({ [file]: [null, 'a\0b'] }, { made: [file] }), file).toContain('push');
    }
    const linked = change({ 'public/a.png': [null, 'a\0b'] }, { made: ['public/a.png'] });
    const [one] = linked.touched;
    expect(
      weigh({ ...linked, touched: one ? [{ ...one, mode: '120000' }] : [] }).map((h) => h.stops),
    ).toEqual(['push']);
  });
});

describe('the kinds of files', () => {
  it('are told by their names', () => {
    expect(['package-lock.json', 'a/yarn.lock', 'a/x.snap', 'b.min.js'].every(generated)).toBe(
      true,
    );
    expect(['package.json', 'src/lock.ts', 'admin.js'].some(generated)).toBe(false);
    expect(['test/a.ts', 'src/a.test.tsx', 'a/__tests__/b.js', 'test_a.py'].every(testing)).toBe(
      true,
    );
    expect(['src/latest.ts', 'src/contest/a.ts', 'src/testimonials.tsx'].some(testing)).toBe(false);
    expect(['README.md', 'a/b.mdx'].every(prose)).toBe(true);
    expect(['public/robots.txt', 'a.ts'].some(prose)).toBe(false);
    expect(['.env', 'a/.env.local', 'key.pem', '.dev.vars', 'id_rsa'].every(guarded)).toBe(true);
    expect(['.env.example', '.env.local.sample', 'env.ts', 'keys.ts'].some(guarded)).toBe(false);
  });
});

describe('few', () => {
  it('names three things at most, and counts the rest', () => {
    expect(few(['a'])).toBe('a');
    expect(few(['a', 'b', 'a'])).toBe('a and b');
    expect(few(['a', 'b', 'c'])).toBe('a, b and c');
    expect(few(['a', 'b', 'c', 'd', 'e'])).toBe('a, b, c and 2 more');
  });
});
