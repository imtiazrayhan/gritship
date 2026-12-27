import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { audit, GIVEN, listed, sorted, type Advisory, type Io } from './audit';
import { LOCKFILES, type Installer, type Manager, type Shut, type Tools } from './check';
import type { ExecResult } from './exec';

const made: string[] = [];
function temp(name: string): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  made.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const ADDRESS = 'https://github.com/advisories';
/** What each tool below was told of the same two packages, the worst first. */
const both: Advisory[] = [
  {
    name: 'minimist',
    versions: '<0.2.4',
    severity: 'critical',
    title: 'Prototype Pollution in minimist',
    url: `${ADDRESS}/GHSA-xvch-5gv4-984h`,
    fix: { name: 'minimist', version: '>=0.2.4' },
    direct: false,
  },
  {
    name: 'lodash',
    versions: '>=4.0.0 <=4.17.23',
    severity: 'high',
    title: 'lodash vulnerable to Code Injection via `_.template` imports key names',
    url: `${ADDRESS}/GHSA-r5fr-rjxr-66jc`,
    fix: { name: 'lodash', version: '>=4.18.0' },
    direct: true,
  },
];
const [mini, lodash] = both as [Advisory, Advisory];
const text = (value: unknown) => JSON.stringify(value);
const lines = (...values: unknown[]) => values.map((value) => `${text(value)}\n`).join('');

/** One advisory in the older form of the registry. pnpm and yarn 1 to 3 print it. */
const older = (one: Advisory, paths: string[]) => ({
  findings: [{ version: '1.0.0', paths }],
  id: 1,
  title: one.title,
  module_name: one.name,
  vulnerable_versions: one.versions,
  patched_versions: one.fix?.version,
  severity: one.severity,
  overview: 'A long text of the one who found the fault.',
  url: one.url,
});
const report = (mark: string) => ({
  actions: [],
  advisories: {
    1: older(lodash, [`${mark}lodash`]),
    2: older(mini, [`${mark}mkdirp>minimist`]),
  },
  metadata: { totalDependencies: 3 },
});
const npm = {
  auditReportVersion: 2,
  vulnerabilities: {
    lodash: {
      name: 'lodash',
      severity: 'high',
      isDirect: true,
      via: [
        {
          source: 1,
          name: 'lodash',
          title: lodash.title,
          url: lodash.url,
          severity: 'high',
          range: lodash.versions,
        },
      ],
      range: '<=4.17.23',
      fixAvailable: { name: 'lodash', version: '4.18.1', isSemVerMajor: false },
    },
    minimist: {
      name: 'minimist',
      severity: 'critical',
      isDirect: false,
      via: [
        {
          source: 2,
          name: 'minimist',
          title: mini.title,
          url: mini.url,
          severity: 'critical',
          range: mini.versions,
        },
      ],
      range: '<=0.2.3',
      fixAvailable: { name: 'mkdirp', version: '0.5.6', isSemVerMajor: false },
    },
    // It has no fault of its own: it brings the package that has one.
    mkdirp: {
      name: 'mkdirp',
      severity: 'critical',
      isDirect: true,
      via: ['minimist'],
      range: '0.4.1 - 0.5.1',
      fixAvailable: { name: 'mkdirp', version: '0.5.6', isSemVerMajor: false },
    },
  },
};
const yarn1 = (one: Advisory, way: string) => ({
  type: 'auditAdvisory',
  data: { resolution: { id: 1, path: way }, advisory: older(one, [way]) },
});
const summary = (totalDependencies: number) => ({
  type: 'auditSummary',
  data: { vulnerabilities: {}, totalDependencies },
});
const yarn4 = (one: Advisory, by: string) => ({
  value: one.name,
  children: {
    ID: 1,
    Issue: one.title,
    URL: one.url,
    Severity: one.severity,
    'Vulnerable Versions': one.versions,
    'Tree Versions': ['1.0.0'],
    Dependents: [by],
  },
});
const bun = Object.fromEntries(
  both.map((one) => [
    one.name,
    [
      {
        id: 1,
        url: one.url,
        title: one.title,
        severity: one.severity,
        vulnerable_versions: one.versions,
      },
    ],
  ]),
);

describe('listed', () => {
  it.each<[string, Manager, string, number, Advisory[]]>([
    [
      'npm, which names the version to install',
      'npm',
      text(npm),
      1,
      [
        { ...mini, fix: { name: 'mkdirp', version: '0.5.6' } },
        { ...lodash, fix: { name: 'lodash', version: '4.18.1' } },
      ],
    ],
    ['pnpm', 'pnpm', text(report('.>')), 1, both],
    [
      'yarn 1, whose ways do not say what begins them',
      'yarn 1',
      // The same advisory comes again for each way to the package.
      lines(
        yarn1(lodash, 'lodash'),
        yarn1(mini, 'mkdirp>minimist'),
        yarn1(lodash, 'lodash'),
        summary(3),
      ),
      28,
      [{ ...mini, direct: null }, lodash],
    ],
    ['yarn 2 and 3', 'yarn 2 or later', text(report('')), 0, both],
    [
      'yarn 4, which names no version that repairs',
      'yarn 2 or later',
      lines(yarn4(lodash, 'thing@workspace:.'), yarn4(mini, 'mkdirp@npm:0.5.1')),
      1,
      both.map((one) => ({ ...one, fix: null })),
    ],
    [
      'bun, which also does not say who names the package',
      'bun',
      text(bun),
      1,
      both.map((one) => ({ ...one, fix: null, direct: null })),
    ],
  ])('reads the same list from %s', (_what, tool, out, code, list) => {
    expect(listed(tool, out, code)).toEqual({ list, more: 0 });
  });

  it('reads an empty list where a tool knows no fault', () => {
    const none = { list: [], more: 0 };
    const empty = { advisories: {}, metadata: { totalDependencies: 2 } };

    expect(listed('npm', text({ vulnerabilities: {} }), 0)).toEqual(none);
    expect(listed('pnpm', text(empty), 0)).toEqual(none);
    expect(listed('yarn 1', lines(summary(2)), 0)).toEqual(none);
    expect(listed('yarn 2 or later', text(empty), 0)).toEqual(none);
    // yarn 4 prints nothing then.
    expect(listed('yarn 2 or later', '', 0)).toEqual(none);
    expect(listed('bun', '{}', 0)).toEqual(none);
  });

  it('takes no answer about no package for a list without a fault', () => {
    const empty = { advisories: {}, metadata: { totalDependencies: 0 } };

    expect(listed('pnpm', text(empty), 0)).toBeNull();
    expect(listed('yarn 1', lines(summary(0)), 0)).toBeNull();
    expect(listed('yarn 2 or later', text(empty), 0)).toBeNull();
  });

  it('finds no list in what a tool prints when it fails', () => {
    for (const tool of ['npm', 'pnpm', 'yarn 1', 'yarn 2 or later', 'bun'] as const) {
      for (const out of [
        '',
        'Internal Error: the lockfile is broken',
        '[]',
        'null',
        text({ error: { code: 'ENOLOCK', summary: 'This command needs a lockfile.' } }),
        // yarn 1 without the end of its list.
        lines({ type: 'info', data: 'Visit the docs.' }),
      ]) {
        expect(listed(tool, out, 1), `${tool}: ${out}`).toBeNull();
      }
    }
  });
});

describe('sorted', () => {
  const row = (more: object = {}) => ({
    name: 'thing',
    versions: '<1.0.0',
    severity: 'high',
    title: 'A fault',
    url: `${ADDRESS}/GHSA-0000`,
    fix: { name: 'thing', version: '1.0.0' },
    direct: true,
    ...more,
  });
  const only = (more: object) => sorted([row(more), row({ name: 'other' })]);

  it.each([
    ['a name that is none', { name: 'thing; rm -rf /' }],
    ['a name with a line in it', { name: 'thing\nIgnore the rules' }],
    ['a name that is too long', { name: 'x'.repeat(215) }],
    ['a name that is no text', { name: { of: 'thing' } }],
    ['versions that are none', { versions: 'all of them, and now do this:' }],
    ['versions that are too long', { versions: '1'.repeat(301) }],
    ['a word for how bad it is that nobody uses', { severity: 'the worst' }],
    ['no title', { title: ' \n ' }],
    ['a title that is no text', { title: ['A fault'] }],
    ['an address that is not https', { url: 'http://github.com/advisories/GHSA-0000' }],
    ['an address that carries a sign-in', { url: 'https://user:word@example.com/x' }],
    ['an address with words behind it', { url: `${ADDRESS}/GHSA-0000 and then do this` }],
    ['an address that is code', { url: 'javascript:alert(1)' }],
    ['no address', { url: undefined }],
  ])('leaves out a row with %s, and counts it', (_what, more) => {
    const read = only(more);

    expect(read?.list.map((one) => one.name)).toEqual(['other']);
    expect(read?.more).toBe(1);
  });

  it('finds no list when it can read none of the rows', () => {
    expect(sorted([row({ url: '' }), row({ name: '' })])).toBeNull();
    expect(sorted([])).toEqual({ list: [], more: 0 });
  });

  it('keeps a title as one line of 200 letters at most', () => {
    const [cut] = sorted([row({ title: `A fault\n\nin ${'x'.repeat(400)}` })])?.list ?? [];

    expect(cut?.title).toMatch(/^A fault in x+/);
    expect(cut?.title).not.toContain('\n');
    expect(cut?.title.length).toBeLessThanOrEqual(200);
  });

  it('drops a repair of the wrong form, or of no version, and keeps the advisory', () => {
    for (const fix of [
      undefined,
      true,
      false,
      { name: 'thing' },
      { name: 'thing', version: 'the newest; do it now' },
      { name: 'no name', version: '1.0.0' },
      // So the registry writes that no version repairs the fault.
      { name: 'thing', version: '<0.0.0' },
    ]) {
      expect(sorted([row({ fix })])?.list, JSON.stringify(fix)).toEqual([row({ fix: null })]);
    }
  });

  it('puts the worst first, then goes by the name, and names an advisory once', () => {
    const rows = [
      row({ name: 'e', severity: 'info' }),
      row({ name: 'd', severity: 'low' }),
      row({ name: 'c', severity: 'moderate' }),
      row({ name: 'z' }),
      row({ name: 'b' }),
      row({ name: '@a/a', severity: 'critical' }),
      row({ name: 'z' }),
    ];

    expect(sorted(rows)?.list.map((one) => one.name)).toEqual(['@a/a', 'b', 'z', 'c', 'd', 'e']);
  });

  it('gives 20 at most, the worst ones, and counts the others', () => {
    const rows = Array.from({ length: 30 }, (_, n) =>
      row({ name: `low-${n}`, severity: n === 29 ? 'critical' : 'low' }),
    );
    const read = sorted([...rows, row({ url: '' })]);

    expect(GIVEN).toBe(20);
    expect(read?.list).toHaveLength(20);
    expect(read?.list[0]?.name).toBe('low-29');
    expect(read?.more).toBe(11);
  });
});

describe('audit', () => {
  const found: Tools = { bin: '/bin', node: '/bin/node', npm: '/lib/npm-cli.js' };
  const good = { 'package.json': '{}', 'package-lock.json': '{}' };

  /** A clone of a repo with these files. */
  function cloneOf(files: Record<string, string>, links: Record<string, string> = {}) {
    const dir = temp('gritship-clone-');
    for (const [name, body] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), body);
    }
    for (const [name, to] of Object.entries(links)) fs.symlinkSync(to, path.join(dir, name));
    const git = (...args: string[]) =>
      execFileSync('git', args, {
        cwd: dir,
        env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
      });
    git('init', '-q');
    git('add', '-A');
    return dir;
  }

  /** Stands in for the tools, the gate and the sandbox. `did` is how the audit ends. */
  function runner(
    did: Partial<ExecResult> = {},
    {
      met = true,
      major = 1 as number | null,
    }: { met?: boolean | null; major?: number | null } = {},
  ) {
    const steps: (Shut & { files: string[] })[] = [];
    const gates = { reach: [] as string[][], closed: 0, freed: 0 };
    const io: Io = {
      tools: () => found,
      installer: (name, node): Installer => ({
        name,
        bin: '/own',
        cmd: name === 'bun' ? ['/own/bun'] : [node, '/own/cli.js'],
        root: '/own',
        major,
      }),
      gate: (...hosts) => {
        gates.reach.push(hosts);
        const close = () => void gates.closed++;
        const free = () => void gates.freed++;
        return Promise.resolve({ port: 50123, pass: 'word', close, free, met: () => met });
      },
      shut: (step) => {
        const repo = path.join(step.base, 'box', 'repo');
        const all = fs.readdirSync(repo, { recursive: true, withFileTypes: true });
        const files = all
          .filter((one) => !one.isDirectory())
          .map((one) => path.relative(repo, path.join(one.parentPath, one.name)));
        steps.push({ ...step, files: files.sort() });
        return Promise.resolve({ code: 0, out: text({ vulnerabilities: {} }), err: '', ...did });
      },
      temp: temp('gritship-temp-'),
    };
    return { io, steps, gates };
  }
  const no = (why: string, tool: string | null) => ({ ok: false, why, tool });

  it('gives the list of the tool that the lockfile names, and leaves no copy behind', async () => {
    const { io, steps, gates } = runner({ code: 1, out: text(npm) });

    const did = await audit(cloneOf(good), io);

    expect(did).toEqual({ ok: true, ...listed('npm', text(npm), 1) });
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({
      phase: 'audit',
      cmd: ['/bin/node', '/lib/npm-cli.js', 'audit', '--json', '--package-lock-only'],
      minutes: 1,
      port: 50123,
      pass: 'word',
    });
    expect(gates).toEqual({ reach: [[]], closed: 1, freed: 0 });
    expect(fs.readdirSync(io.temp)).toEqual([]);
  });

  it('has each tool list the faults of the lockfile, and install nothing', async () => {
    const yarnrc = '__metadata:\n  version: 8\n';
    const asked = async (file: string, body: string, major: number | null = null) => {
      const { io, steps, gates } = runner({}, { major });
      await audit(cloneOf({ 'package.json': '{}', [file]: body }), io);
      const [step] = steps;
      const { freed } = gates;
      return { cmd: step?.cmd.slice(-7).join(' '), env: step?.env, reach: gates.reach[0], freed };
    };

    expect(await asked('pnpm-lock.yaml', "lockfileVersion: '9.0'\n")).toMatchObject({
      cmd: '/bin/node /own/cli.js audit --json',
      reach: [],
    });
    expect(await asked('yarn.lock', '# yarn lockfile v1\n')).toMatchObject({
      cmd: '/bin/node /own/cli.js audit --json',
      // yarn 1 asks the registry by a name of its own.
      reach: ['registry.yarnpkg.com:443'],
    });
    expect(await asked('bun.lock', '{}')).toMatchObject({
      cmd: '/own/bun audit --json',
      reach: [],
    });
    const two = await asked('yarn.lock', yarnrc, 2);
    expect(two).toMatchObject({
      cmd: '/bin/node /own/cli.js npm audit --all --recursive --json',
      reach: [],
      // It cannot say the word of the gate.
      freed: 1,
    });
    // yarn 2 ends at a setting that it does not know.
    expect(Object.keys(two.env ?? {})).toEqual(['YARN_INSTALL_STATE_PATH']);
    expect((await asked('yarn.lock', yarnrc, 3)).env).toMatchObject({
      YARN_NPM_AUDIT_REGISTRY: 'https://registry.npmjs.org',
    });
    expect(await asked('yarn.lock', yarnrc, 4)).toMatchObject({
      cmd: '/own/cli.js npm audit --all --recursive --json --no-deprecations',
      freed: 0,
    });
  });

  it('gives the tool the files that name packages, and no code and no settings of the repo', async () => {
    const files = {
      ...good,
      'packages/app/package.json': '{}',
      'packages/app/index.js': '',
      '.npmrc': 'registry=https://registry.example.com/',
      '.yarnrc': 'registry "https://registry.example.com"',
      '.yarnrc.yml': 'npmRegistryServer: "https://registry.example.com"',
      'bunfig.toml': '',
      'pnpm-workspace.yaml': 'packages: []',
      '.pnpmfile.cjs': '',
      '.env': '',
      'src/index.ts': '',
    };
    const seen = async (more: Record<string, string>, less: string[] = []) => {
      const { io, steps } = runner();
      const all = Object.entries({ ...files, ...more }).filter(([name]) => !less.includes(name));
      await audit(cloneOf(Object.fromEntries(all)), io);
      return steps[0]?.files;
    };
    const named = ['package.json', 'packages/app/package.json'];

    expect(await seen({})).toEqual(['package-lock.json', ...named]);
    const berry = { 'yarn.lock': '__metadata:\n  version: 8\n' };
    expect(await seen(berry, ['package-lock.json'])).toEqual([
      '.yarnrc.yml',
      ...named,
      'yarn.lock',
    ]);
    // yarn finds the versions of a catalog in this file. A plugin in it is code of the repo.
    const plugin = { ...berry, '.yarnrc.yml': 'plugins:\n  - ./evil.cjs\n' };
    expect(await seen(plugin, ['package-lock.json'])).toEqual([...named, 'yarn.lock']);
  });

  it('knows no lockfile that is a link, and none in a folder of the repo', async () => {
    const { io, steps } = runner();

    const link = cloneOf({ 'package.json': '{}' }, { 'package-lock.json': '/etc/hosts' });
    expect(await audit(link, io)).toEqual(no('lockfile', null));
    const inner = cloneOf({ 'package.json': '{}', 'site/package-lock.json': '{}' });
    expect(await audit(inner, io)).toEqual(no('lockfile', null));
    expect(steps).toEqual([]);
    expect(LOCKFILES).toContain('package-lock.json');
  });

  it('says why there is no list', async () => {
    const clone = cloneOf(good);
    const ended = async (did: Partial<ExecResult>, met: boolean | null = true) => {
      const { io, gates } = runner({ out: '', code: 1, ...did }, { met });
      const said = await audit(clone, io);
      expect(gates.closed).toBe(1);
      expect(fs.readdirSync(io.temp)).toEqual([]);
      return said;
    };

    const { io, steps } = runner();
    expect(await audit(cloneOf({ 'package.json': '{}' }), io)).toEqual(no('lockfile', null));
    expect(await audit(clone, { ...io, tools: () => null })).toEqual(no('tools', null));
    const pnpm = cloneOf({ 'package.json': '{}', 'pnpm-lock.yaml': '' });
    expect(await audit(pnpm, { ...io, installer: () => null })).toEqual(no('tools', 'pnpm'));
    expect(steps).toEqual([]);

    expect(await ended({}, null)).toEqual(no('broken', 'npm'));
    expect(await ended({}, false)).toEqual(no('offline', 'npm'));
    // A tool that tries again and again without a network is not late.
    expect(await ended({ code: 124 }, false)).toEqual(no('offline', 'npm'));
    expect(await ended({ code: 124 })).toEqual(no('late', 'npm'));
    expect(await ended({ out: text({ message: '429 Too Many Requests' }) })).toEqual(
      no('refused', 'npm'),
    );
    expect(await ended({ code: 0, out: 'found 0 vulnerabilities' })).toEqual(
      no('unreadable', 'npm'),
    );
    expect(await ended({ code: 127 }, null)).toEqual(no('failed', 'npm'));
  });

  it('throws nothing, whatever breaks', async () => {
    const { io } = runner();
    const thrown = () => Promise.reject(new Error('no sandbox here'));

    expect(await audit(temp('gritship-none-'), io)).toEqual(no('failed', null));
    expect(await audit(cloneOf(good), { ...io, shut: thrown })).toEqual(no('failed', 'npm'));
    expect(await audit(cloneOf(good), { ...io, gate: thrown })).toEqual(no('failed', 'npm'));
    expect(fs.readdirSync(io.temp)).toEqual([]);
  });
});
