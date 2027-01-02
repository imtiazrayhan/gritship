import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PRINTED } from './board';
import {
  auditGate,
  check,
  gate,
  HELD,
  installer,
  listenersOf,
  marksOf,
  openGate,
  plan,
  rules,
  shut,
  states,
  switched,
  tidy,
  tools,
  type Gate,
  type Installer,
  type Live,
  type Manager,
  type Shut,
  type Tools,
} from './check';
import { exec, LEFT_OUT, stopScope, withScope, type ExecResult } from './exec';

const made: string[] = [];
function temp(name: string): string {
  // The rules of the sandbox name folders as they are behind every link.
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  made.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  delete process.env['GRITSHIP_TEST_KEY'];
});

const date = expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as unknown as string;
const json = (value: unknown) => JSON.stringify(value, null, 2);

/** Writes the files of a small repo into a folder. */
const repoOf =
  (files: Record<string, string>) =>
  (to: string): Promise<void> => {
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(to, name)), { recursive: true });
      fs.writeFileSync(path.join(to, name), text);
    }
    return Promise.resolve();
  };

const lock = json({
  name: 'thing',
  version: '1.0.0',
  lockfileVersion: 3,
  requires: true,
  packages: { '': { name: 'thing', version: '1.0.0' } },
});
const pack = (scripts: Record<string, string>) =>
  json({ name: 'thing', version: '1.0.0', scripts });

describe('tools', () => {
  /** A folder that holds node, and npm as a link to a file of this name. */
  function bin(npm: string | null): string {
    const dir = temp('gritship-bin-');
    fs.writeFileSync(path.join(dir, 'node'), '');
    if (npm) {
      fs.mkdirSync(path.join(dir, 'lib'));
      fs.writeFileSync(path.join(dir, 'lib', npm), '');
      fs.symlinkSync(path.join(dir, 'lib', npm), path.join(dir, 'npm'));
    }
    return dir;
  }

  it('finds node and npm in the first folder that holds both, behind their links', () => {
    const empty = temp('gritship-bin-');
    const full = bin('npm-cli.js');

    expect(tools(['relative/bin', '', empty, bin(null), full, bin('npm-cli.js')])).toEqual({
      bin: full,
      node: path.join(full, 'node'),
      npm: path.join(full, 'lib', 'npm-cli.js'),
    });
  });

  it('names the folder itself when the PATH has a link to it, as fnm does', () => {
    const full = bin('npm-cli.js');
    const link = path.join(temp('gritship-bin-'), 'bin');
    fs.symlinkSync(full, link);

    // A check can read the folder of node, and no link to it in a closed place.
    expect(tools([link])).toEqual({
      bin: full,
      node: path.join(full, 'node'),
      npm: path.join(full, 'lib', 'npm-cli.js'),
    });
  });

  it('finds none where npm is not a script that node can run', () => {
    expect(tools([bin('npm-shim'), temp('gritship-bin-')])).toBeNull();
    expect(tools([])).toBeNull();
  });

  it('takes no folder that the PATH names from where the app happens to run', () => {
    const full = bin('npm-cli.js');

    expect(tools([path.relative(process.cwd(), full)])).toBeNull();
    expect(tools([full])).not.toBeNull();
  });
});

describe('installer', () => {
  const node = '/opt/homebrew/Cellar/node/26.0.0/bin/node';
  /** A folder of programs. Each one is a link to a file, as npm and Homebrew lay them out. */
  function bin(name: string, file: string, files: Record<string, string>): string {
    const dir = temp('gritship-bin-');
    void repoOf(files)(dir);
    fs.mkdirSync(path.join(dir, 'bin'), { recursive: true });
    if (file !== `bin/${name}`) fs.symlinkSync(path.join(dir, file), path.join(dir, 'bin', name));
    return path.join(dir, 'bin');
  }
  const pack = (version: string) => json({ version });
  // How a program begins, as bytes that are no text.
  const program = '\xcf\xfa\xed\xfe\0';
  const yarn = (version: string) =>
    bin('yarn', 'lib/yarn/bin/yarn.js', {
      'lib/yarn/bin/yarn.js': '#!/usr/bin/env node\n',
      'lib/yarn/package.json': pack(version),
    });

  it('finds a tool that is a script, which node runs', () => {
    const full = bin('pnpm', 'lib/pnpm/bin/pnpm.mjs', {
      'lib/pnpm/bin/pnpm.mjs': '#!/usr/bin/env node\n',
      'lib/pnpm/package.json': pack('11.3.0'),
    });
    const root = path.join(path.dirname(full), 'lib', 'pnpm');

    expect(installer('pnpm', node, ['', temp('gritship-bin-'), full])).toEqual({
      name: 'pnpm',
      bin: full,
      cmd: [node, path.join(root, 'bin', 'pnpm.mjs')],
      root,
      major: 11,
    });
  });

  it('finds a tool that is a program of its own', () => {
    for (const [name, file] of [
      ['bun', 'bin/bun'],
      ['bun', 'lib/bun/bin/bun.exe'],
      ['pnpm', 'Cellar/pnpm/12.30.1/bin/pnpm'],
    ] as const) {
      const full = bin(name, file, { [file]: program });
      const own = path.join(path.dirname(full), file);

      // Nothing beside the program is a part of it.
      expect(installer(name, node, [full])).toEqual({
        name,
        bin: full,
        cmd: [own],
        root: own,
        major: null,
      });
    }
  });

  it('tells yarn 1 from the versions after it, and takes only the one that is asked for', () => {
    const [one, two, four] = [yarn('1.22.22'), yarn('2.4.3'), yarn('4.19.0')];

    expect(installer('yarn 1', node, [four, two, one])).toMatchObject({ bin: one, major: 1 });
    expect(installer('yarn 2 or later', node, [one, four])).toMatchObject({ bin: four, major: 4 });
    expect(installer('yarn 2 or later', node, [one])).toBeNull();
    expect(installer('yarn 1', node, [two, four])).toBeNull();
    // A yarn that does not say its version could be either.
    expect(installer('yarn 1', node, [yarn('')])).toBeNull();
  });

  it('finds the yarn of Homebrew behind the shell script that starts it', () => {
    const full = bin('yarn', 'Cellar/yarn/bin/yarn', {
      'Cellar/yarn/bin/yarn': '#!/bin/bash\nexec "yarn.js" "$@"\n',
      'Cellar/yarn/libexec/bin/yarn.js': '#!/usr/bin/env node\n',
      'Cellar/yarn/libexec/package.json': pack('1.22.22'),
    });
    const root = path.join(path.dirname(full), 'Cellar', 'yarn', 'libexec');

    expect(installer('yarn 1', node, [full])).toEqual({
      name: 'yarn 1',
      bin: full,
      cmd: [node, path.join(root, 'bin', 'yarn.js')],
      root,
      major: 1,
    });
  });

  it('does not take what a version manager or Corepack puts in the place of a tool', () => {
    // Corepack downloads the tool that it stands for.
    const corepack = bin('pnpm', 'lib/node_modules/corepack/dist/pnpm.js', {
      'lib/node_modules/corepack/dist/pnpm.js': '#!/usr/bin/env node\n',
      'lib/node_modules/corepack/package.json': pack('0.34.0'),
    });
    const shell = bin('pnpm', 'bin/pnpm', { 'bin/pnpm': '#!/bin/sh\nexec asdf exec pnpm\n' });
    const other = bin('pnpm', 'bin/volta-shim', { 'bin/volta-shim': program });

    expect(installer('pnpm', node, [corepack, shell, other])).toBeNull();
  });

  it('does not take the text that npm leaves in the place of a program', () => {
    // npm puts this there when the user has switched install scripts off. The text starts node, or
    // only says what is missing.
    const left = {
      pnpm: bin('pnpm', 'lib/pnpm/pnpm', { 'lib/pnpm/pnpm': '# Until then this hands over\n' }),
      bun: bin('bun', 'lib/bun/bin/bun.exe', { 'lib/bun/bin/bun.exe': 'echo "Error" >&2\n' }),
    };
    for (const name of ['pnpm', 'bun'] as const) {
      const full = bin(name, `bin/${name}`, { [`bin/${name}`]: program });

      expect(installer(name, node, [left[name]])).toBeNull();
      expect(installer(name, node, [left[name], full])).toMatchObject({ bin: full });
    }
  });

  it('takes no folder that the PATH names from where the app happens to run', () => {
    const full = bin('bun', 'bin/bun', { 'bin/bun': program });

    expect(installer('bun', node, [path.relative(process.cwd(), full)])).toBeNull();
    expect(installer('bun', node, [full])).not.toBeNull();
  });
});

describe('plan', () => {
  const at = (files: Record<string, string>) => {
    const dir = temp('gritship-plan-');
    void repoOf(files)(dir);
    return plan(dir);
  };

  it('takes the scripts that are checks, in the order in which they run', () => {
    const scripts = { build: 'vite build', dev: 'vite', test: 'vitest run', lint: 'eslint .' };

    expect(at({ 'package.json': pack(scripts), 'package-lock.json': lock })).toEqual({
      ok: true,
      by: 'npm',
      scripts: ['lint', 'test', 'build'],
    });
    expect(at({ 'package.json': pack({ typecheck: 'tsc' }), 'npm-shrinkwrap.json': lock })).toEqual(
      {
        ok: true,
        by: 'npm',
        scripts: ['typecheck'],
      },
    );
  });

  it('finds no check without a package.json that names one', () => {
    const none = { ok: false, why: 'none', detail: null };

    expect(at({ 'README.md': 'x', 'package-lock.json': lock })).toEqual(none);
    expect(at({ 'package.json': 'not json', 'package-lock.json': lock })).toEqual(none);
    expect(at({ 'package.json': '[]', 'package-lock.json': lock })).toEqual(none);
    expect(at({ 'package.json': json({ scripts: 'test' }), 'package-lock.json': lock })).toEqual(
      none,
    );
    expect(at({ 'package.json': pack({ dev: 'vite', start: 'node .' }) })).toEqual(none);
    // A script that is no text, or an empty one, is no check.
    expect(at({ 'package.json': json({ scripts: { test: 7, lint: ' ' } }) })).toEqual(none);
  });

  it('does not follow a package.json that is a link', () => {
    const dir = temp('gritship-plan-');
    const real = path.join(temp('gritship-else-'), 'package.json');
    fs.writeFileSync(real, pack({ test: 'vitest' }));
    fs.symlinkSync(real, path.join(dir, 'package.json'));
    fs.writeFileSync(path.join(dir, 'package-lock.json'), lock);

    expect(plan(dir)).toEqual({ ok: false, why: 'none', detail: null });
  });

  // As each yarn begins its lockfile.
  const yarn1 =
    '# THIS IS AN AUTOGENERATED FILE. DO NOT EDIT THIS FILE DIRECTLY.\n# yarn lockfile v1\n\n\nis-odd@^3.0.1:\n';
  const yarn4 =
    '# This file is generated by running "yarn install" inside your project.\n# Manual changes might be lost - proceed with caution!\n\n__metadata:\n  version: 8\n  cacheKey: 10c0\n';

  it('installs with the tool of the lockfile, and only what a lockfile names', () => {
    const scripts = pack({ test: 'vitest run' });

    expect(at({ 'package.json': scripts })).toEqual({ ok: false, why: 'manager', detail: null });
    for (const [file, text, by] of [
      ['pnpm-lock.yaml', "lockfileVersion: '9.0'\n", 'pnpm'],
      ['yarn.lock', yarn1, 'yarn 1'],
      ['yarn.lock', yarn4, 'yarn 2 or later'],
      ['bun.lock', '{ "lockfileVersion": 1 }', 'bun'],
      ['bun.lockb', '#!/usr/bin/env bun\nbun-lockfile-format-v0\n', 'bun'],
    ] as const) {
      expect(at({ 'package.json': scripts, [file]: text })).toEqual({
        ok: true,
        by,
        scripts: ['test'],
      });
    }
    // The lockfile of npm wins when a repo holds two.
    expect(at({ 'package.json': scripts, 'yarn.lock': 'x', 'package-lock.json': lock })).toEqual({
      ok: true,
      by: 'npm',
      scripts: ['test'],
    });
  });

  it('takes a long lockfile of npm, and no lockfile of npm that is a link', () => {
    const scripts = pack({ test: 'vitest run' });
    const yes = { ok: true, by: 'npm', scripts: ['test'] };
    // GritShip never reads this file. It only asks whether the file is there.
    const long = lock + ' '.repeat(2_000_000);
    for (const name of ['package-lock.json', 'npm-shrinkwrap.json']) {
      expect(at({ 'package.json': scripts, [name]: long })).toEqual(yes);

      const dir = temp('gritship-plan-');
      void repoOf({ 'package.json': scripts })(dir);
      const real = path.join(temp('gritship-else-'), name);
      fs.writeFileSync(real, lock);
      fs.symlinkSync(real, path.join(dir, name));
      expect(plan(dir)).toEqual({ ok: false, why: 'manager', detail: null });
    }
    // GritShip does read package.json, so that file still has a limit.
    expect(
      at({ 'package.json': scripts + ' '.repeat(2_000_000), 'package-lock.json': lock }),
    ).toEqual({
      ok: false,
      why: 'none',
      detail: null,
    });
  });

  it('takes a long lockfile of another tool, and no lockfile that is a link', () => {
    const scripts = pack({ test: 'vitest run' });
    const long = `${yarn4}${'# x\n'.repeat(300_000)}`;
    expect(at({ 'package.json': scripts, 'yarn.lock': long })).toMatchObject({
      by: 'yarn 2 or later',
    });

    const dir = temp('gritship-plan-');
    void repoOf({ 'package.json': scripts })(dir);
    const real = path.join(temp('gritship-else-'), 'yarn.lock');
    fs.writeFileSync(real, yarn1);
    fs.symlinkSync(real, path.join(dir, 'yarn.lock'));
    expect(plan(dir)).toEqual({ ok: false, why: 'manager', detail: null });
  });

  it('stops where yarn would run a plugin of the repo during the install', () => {
    const files = { 'package.json': pack({ test: 'x' }), 'yarn.lock': yarn4 };
    const no = { ok: false, why: 'failed', detail: expect.stringMatching(/plugin/) as string };

    for (const rc of [
      'plugins:\n  - .yarn/plugins/mine.cjs\n',
      'nodeLinker: node-modules\n"plugins": [./mine.cjs]\n',
      '{ plugins: [./mine.cjs] }',
      // YAML can write a letter as its number.
      '"\\x70lugins": [./mine.cjs]\n',
      // It ends a comment also at a sign that is no new line to most programs.
      '# one\rplugins: [./mine.cjs]\n',
    ]) {
      expect(at({ ...files, '.yarnrc.yml': rc })).toEqual(no);
    }
    for (const rc of ['nodeLinker: node-modules\n', '# plugins:\n#   - x\nnodeLinker: pnp\n']) {
      expect(at({ ...files, '.yarnrc.yml': rc })).toMatchObject({ ok: true });
    }
    // Only yarn 2 and later read this file.
    expect(
      at({ ...files, 'yarn.lock': yarn1, '.yarnrc.yml': 'plugins: [./mine.cjs]\n' }),
    ).toMatchObject({ ok: true, by: 'yarn 1' });

    // What a link leads to is not read, so nobody knows what it names.
    const dir = temp('gritship-plan-');
    void repoOf({ ...files, 'other.yml': 'nodeLinker: node-modules\n' })(dir);
    fs.symlinkSync('other.yml', path.join(dir, '.yarnrc.yml'));
    expect(plan(dir)).toEqual(no);
  });

  it('stops where bun would start a scanner of the repo during the install', () => {
    const files = { 'package.json': pack({ test: 'x' }), 'bun.lock': '{}' };
    for (const fig of [
      '[install.security]\nscanner = "./scan.ts"\n',
      '[install]\nsecurity = { scanner = "a-scanner" }\n',
      'install.security."scanner"="a-scanner"\n',
    ]) {
      expect(at({ ...files, 'bunfig.toml': fig })).toEqual({
        ok: false,
        why: 'failed',
        detail: expect.stringMatching(/scanner/) as string,
      });
    }
    for (const fig of [
      '[install]\nlinker = "isolated"\n',
      '# [install.security]\n# scanner = "a-scanner"\n',
      '[test]\npreload = ["./scanner.ts"]\n',
    ]) {
      expect(at({ ...files, 'bunfig.toml': fig })).toMatchObject({ ok: true, by: 'bun' });
    }
    // Only bun reads this file.
    expect(
      at({
        'package.json': files['package.json'],
        'package-lock.json': lock,
        'bunfig.toml': 'install.security.scanner = "a-scanner"\n',
      }),
    ).toMatchObject({ ok: true, by: 'npm' });
  });
});

describe('marksOf', () => {
  it('reads the marks that launchd prints for the services of a user', () => {
    const printed = [
      'disabled services = {',
      '\t\t"com.me.bot" => disabled',
      '\t\t"com.apple.Siri.agent" => enabled',
      '\t\t"com.old.mac" => true',
      '\t\t"com.old.other" => false',
      '\t\t"a name with spaces" => disabled',
      '\t\t"com.me.odd" => perhaps',
      '\tlogin item associations = {',
      '}',
    ].join('\n');

    expect([...(marksOf(printed) ?? [])]).toEqual([
      ['com.me.bot', true],
      ['com.apple.Siri.agent', false],
      ['com.old.mac', true],
      ['com.old.other', false],
      ['a name with spaces', true],
    ]);
    // A user who has no mark has an empty list, which is a list all the same.
    expect(marksOf('\n\tdisabled services = {\n\t}\n')?.size).toBe(0);
    // What launchd adds to a row some day does not hide the mark.
    expect(marksOf('disabled services = {\n\t"a" => disabled (by you)\n}')?.get('a')).toBe(true);
  });

  it('does not take a list in a form that it does not know for an empty one', () => {
    // launchd promises no form for what it prints. No mark read must not look like no mark.
    expect(marksOf('')).toBeNull();
    expect(marksOf('Could not find domain for user')).toBeNull();
    expect(marksOf('\t"com.me.bot" => disabled\n')).toBeNull();
    expect(marksOf('other services = {\n\t"com.me.bot" => disabled\n}')).toBeNull();
    expect(
      marksOf('disabled services = {\n\tcom.me.bot = disabled\n\tcom.me.new = enabled\n}'),
    ).toBeNull();
  });

  it('counts a service as switched off when a name was made to print it as switched on too', () => {
    // A check can give a mark any name, also one that prints as a row of another service.
    const rows = ['\t\t"com.me.bot" => disabled', '\t\t"x', '\t\t"com.me.bot" => enabled'];
    const list = (inside: string[]) => ['disabled services = {', ...inside, '}'].join('\n');

    expect(marksOf(list(rows))?.get('com.me.bot')).toBe(true);
    expect(marksOf(list(rows.toReversed()))?.get('com.me.bot')).toBe(true);
    // A name can hold the arrow itself. The mark is what stands last in the row.
    expect([...(marksOf(list(['\t"a" => enabled" => disabled'])) ?? [])]).toEqual([
      ['a" => enabled', true],
    ]);
    // A row that closes the list early hides nothing that comes after it.
    expect(marksOf(list(['\t}', ...rows]))?.get('com.me.bot')).toBe(true);
  });

  const mine = spawnSync(
    '/bin/launchctl',
    ['print-disabled', `user/${String(os.userInfo().uid)}`],
    {
      encoding: 'utf8',
    },
  );

  it.skipIf(mine.status !== 0)('reads every mark that launchd of this Mac prints', () => {
    // Read only: nothing is asked of launchd but its list, and the list is not shown.
    const rows = mine.stdout.split('\n').filter((row) => row.includes('" => '));

    expect(marksOf(mine.stdout)?.size).toBe(rows.length);
  });
});

describe('switched', () => {
  const marks = (all: Record<string, boolean>) => new Map(Object.entries(all));

  it('cuts a very long name, and shows that it is cut', () => {
    const [mark] = switched(marks({}), marks({ ['x'.repeat(300)]: true }));

    expect(mark?.name).toBe(`${'x'.repeat(199)}…`);
  });
});

describe('listenersOf', () => {
  const HEAD = [
    'Active Internet connections (including servers)',
    'Proto Recv-Q Send-Q  Local Address                                 Foreign Address                               (state)',
  ];
  const row = (kind: string, local: string, far: string, state: string) =>
    `${kind.padEnd(6)}     0      0  ${local.padEnd(45)} ${far.padEnd(45)} ${state}`;
  const list = (rows: string[]) => [...HEAD, ...rows, ''].join('\n');
  const listens = (local: string) => row('tcp4', local, '*.*', 'LISTEN');

  it('reads the port of each socket that listens, on any address', () => {
    const text = list([
      listens('127.0.0.1.50056'),
      row('tcp46', '*.63148', '*.*', 'LISTEN'),
      row('tcp6', '*.5000', '*.*', 'LISTEN'),
      listens('*.5000'),
      row('tcp6', 'fe80::1c36:5ebc:fbca:6263%en0.59743', '*.*', 'LISTEN'),
      // A connection that is open listens for nothing.
      row('tcp4', '192.168.1.5.51000', '17.57.146.20.5223', 'ESTABLISHED'),
      row('tcp6', 'fe80::1d:279d%utun4.1025', 'fe80::e051:7d69%utun4.1036', 'CLOSE_WAIT'),
    ]);

    expect([...(listenersOf(text) ?? [])].sort()).toEqual([5000, 50056, 59743, 63148]);
    // A Mac on which nothing listens has a list too.
    expect(listenersOf(list([]))).toEqual(new Set());
  });

  it('reads nothing from a list whose form it does not know', () => {
    // A port whose row was not read must not look like a free one.
    expect(listenersOf('')).toBeNull();
    expect(listenersOf('netstat: illegal option -- l')).toBeNull();
    expect(listenersOf([listens('*.5000'), ''].join('\n'))).toBeNull();
    expect(listenersOf(list([listens('*.5000'), 'a row of another kind']))).toBeNull();
    expect(listenersOf(list([row('tcp4', '*.5000', '*.*', '')]))).toBeNull();
    // The port in the way of another system, and numbers that are no port.
    expect(listenersOf(list([listens('127.0.0.1:5000')]))).toBeNull();
    expect(listenersOf(list([listens('*.70000')]))).toBeNull();
    expect(listenersOf(list([listens('*.0')]))).toBeNull();
    expect(listenersOf(list([listens('*.*')]))).toBeNull();
  });

  const asked = () => spawnSync('/usr/sbin/netstat', ['-anl', '-p', 'tcp'], { encoding: 'utf8' });
  const mac = process.platform === 'darwin' && asked().status === 0;

  it.skipIf(!mac)(
    'names the port of a server that listens on this Mac, while it listens',
    async () => {
      const server = net.createServer();
      await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
      const { port } = server.address() as net.AddressInfo;

      try {
        expect(listenersOf(asked().stdout)?.has(port)).toBe(true);
      } finally {
        await new Promise((closed) => server.close(closed));
      }
      expect(listenersOf(asked().stdout)?.has(port)).toBe(false);
    },
  );
});

describe('rules', () => {
  const found: Tools = {
    bin: '/opt/homebrew/bin',
    node: '/opt/homebrew/Cellar/node/26.0.0/bin/node',
    npm: '/opt/homebrew/lib/node_modules/npm/bin/npm-cli.js',
  };
  const base = {
    box: '/private/var/folders/ab/T/gritship-check-1/box',
    cache: '/Users/someone/.cache/gritship/npm',
    tools: found,
    home: '/Users/someone',
  };
  const own = '/Users/someone/.bun/bin/bun';
  const bun: Installer = {
    name: 'bun',
    bin: '/Users/someone/.bun/bin',
    cmd: [own],
    root: own,
    major: null,
  };
  const pnpm: Installer = {
    name: 'pnpm',
    bin: '/opt/homebrew/bin',
    cmd: [found.node, '/opt/homebrew/lib/node_modules/pnpm/bin/pnpm.mjs'],
    root: '/opt/homebrew/lib/node_modules/pnpm',
    major: 11,
  };
  /** pnpm that lies in the home folder. */
  const tool: Installer = {
    name: 'pnpm',
    bin: '/Users/someone/.npm-global/bin',
    cmd: [found.node, '/Users/someone/.npm-global/lib/node_modules/pnpm/bin/pnpm.mjs'],
    root: '/Users/someone/.npm-global/lib/node_modules/pnpm',
    major: 11,
  };

  it('denies all that no line allows, and closes the places of the user', () => {
    const text = rules({ ...base, phase: 'check' });

    expect(text).toContain('(deny default)\n');
    expect(text).toContain(
      '(deny file-read* (subpath "/Users") (subpath "/Volumes") (subpath "/Network") (subpath "/private/tmp") (subpath "/private/var/tmp") (subpath "/private/var/folders") (subpath "/Library/Keychains") (subpath "/Library/Application Support") (subpath "/opt/homebrew/var") (subpath "/usr/local/var") (subpath "/opt/homebrew/etc") (subpath "/usr/local/etc"))',
    );
    // The folders above the box can be asked for, and not listed.
    expect(text).toContain(
      '(allow file-read-metadata (literal "/private/var/folders/ab/T/gritship-check-1") (literal "/private/var/folders/ab/T") (literal "/private/var/folders/ab") (literal "/private/var/folders"))',
    );
    expect(text).toContain(`(allow file-read* (subpath "${base.box}"))\n`);
    expect(text).toContain(`(allow file-write* (subpath "${base.box}"))\n`);
    // One service of the system is open, and no other.
    expect(text.match(/mach-lookup/g)).toHaveLength(1);
    expect(text).not.toMatch(/allow default|job-creation|appleevent|lsopen/);
  });

  it('lets no step ask what another program was started with', () => {
    for (const phase of ['check', 'live', 'install', 'audit'] as const) {
      const rows = rules({ ...base, phase, port: 50123 }).split('\n');
      // The last line that fits a question counts, so the order is a part of the rule. The own
      // programs stay open to a step: node ends at once when it cannot ask about itself.
      const from = rows.indexOf('(allow sysctl-read)');
      expect(rows.slice(from, from + 5)).toEqual([
        '(allow sysctl-read)',
        '(deny sysctl-read (sysctl-name-prefix "kern.procargs"))',
        '(deny process-info*)',
        '(allow process-info* (target same-sandbox))',
        '(allow process-info-listpids)',
      ]);
      expect(rows.filter((row) => /sysctl|process-info/.test(row))).toHaveLength(5);
    }
  });

  it('lets a check start programs, and gives it no network while the taken ports are not known', () => {
    const text = rules({ ...base, phase: 'check' });

    expect(text).toContain('(allow process-exec)\n');
    // A socket that is a file in the box is the only one that a check can open.
    expect(text.split('\n').filter((row) => row.includes('network'))).toEqual([
      `(allow network-bind (subpath "${base.box}"))`,
      `(allow network-outbound (subpath "${base.box}"))`,
    ]);
    // A gate is of no use to a check.
    expect(rules({ ...base, phase: 'check', port: 50000 })).toBe(text);
    // The downloaded packages are no part of what a check reads or writes.
    expect(text).not.toContain(base.cache);
  });

  it('lets a check open a port of this Mac and call it, and call no port that a program listens on', () => {
    const text = rules({ ...base, phase: 'check', busy: new Set([50000, 5432]) });
    const rows = text.split('\n');

    expect(rows).toContain('(allow network-bind (local ip "localhost:*"))');
    expect(rows).toContain('(allow network-inbound (local ip "localhost:*"))');
    // The last line that fits a call counts, so the taken ports come after the line that opens all.
    expect(rows.filter((row) => row.includes('remote'))).toEqual([
      '(allow network-outbound (remote tcp "localhost:*"))',
      '(deny network-outbound (remote tcp "*:50000"))',
      '(deny network-outbound (remote tcp "*:5432"))',
    ]);
    // Nothing else is another rule than without.
    expect(rows.filter((row) => !/local ip|remote tcp/.test(row))).toEqual(
      rules({ ...base, phase: 'check' }).split('\n'),
    );
  });

  it('opens no port of this Mac to a step that is no check', () => {
    const busy = new Set([50000]);

    for (const phase of ['install', 'audit', 'live'] as const) {
      expect(rules({ ...base, phase, port: 50123, busy })).toBe(
        rules({ ...base, phase, port: 50123 }),
      );
    }
  });

  it('gives the test of the live site the rules of a check that opens no port, and its gate', () => {
    // The rules of a check, letter for letter, and one line more.
    for (const installer of [undefined, tool]) {
      expect(rules({ ...base, phase: 'live', port: 50123, installer })).toBe(
        `${rules({ ...base, phase: 'check', installer })}(allow network-outbound (remote tcp "localhost:50123"))\n`,
      );
    }
    expect(() => rules({ ...base, phase: 'live' })).toThrow(/gate/);
    expect(() => rules({ ...base, phase: 'live', port: 1.5 })).toThrow(/gate/);
  });

  it('lets the install start node alone, reach the gate alone, and keep its downloads', () => {
    const text = rules({ ...base, phase: 'install', port: 50123 });

    expect(text).toContain(`(allow process-exec (literal "${found.node}"))\n`);
    expect(text).not.toContain('(allow process-exec)\n');
    expect(text.split('\n').filter((row) => /remote|local ip|mDNS/.test(row))).toEqual([
      '(allow network-outbound (remote tcp "localhost:50123"))',
    ]);
    expect(text).toContain(`(allow file-read* (subpath "${base.box}") (subpath "${base.cache}"))`);
    expect(text).toContain(`(allow file-write* (subpath "${base.box}") (subpath "${base.cache}"))`);
    expect(text).toContain('(literal "/Users/someone/.cache/gritship")');
  });

  it('lets the install of another tool start that tool alone, and nothing after it', () => {
    const install = { ...base, phase: 'install', port: 50123 } as const;
    const npm = rules(install).split('\n');

    // The same rules as for npm, less the one that lets a step start a second program.
    expect(rules({ ...install, installer: pnpm }).split('\n')).toEqual(
      npm.filter((row) => row !== '(allow process-fork)'),
    );
    expect(npm).toContain('(allow process-fork)');

    // A program of its own starts in the place of node. It alone is opened, not what is beside it.
    const text = rules({ ...install, installer: bun });
    expect(text).toContain(`(allow process-exec (literal "${own}"))\n`);
    expect(text).not.toContain('process-fork');
    expect(text).toContain(
      `(allow file-read* (subpath "${base.box}") (subpath "${own}") (subpath "${base.cache}"))`,
    );
    expect(text).toContain(`(allow file-write* (subpath "${base.box}") (subpath "${base.cache}"))`);
  });

  it('lets an audit start the tool alone, write beside the copy alone, and reach the gate alone', () => {
    const audit = { ...base, phase: 'audit', port: 50123 } as const;

    for (const [installer, start, open] of [
      [undefined, found.node, ''],
      [pnpm, found.node, ''],
      [bun, own, ` (subpath "${own}")`],
    ] as const) {
      const rows = rules({ ...audit, installer }).split('\n');
      const of = (word: string) => rows.filter((row) => row.startsWith(`(allow ${word}`));
      expect(of('process-exec')).toEqual([`(allow process-exec (literal "${start}"))`]);
      expect(of('process-fork')).toEqual([]);
      expect(of('network')).toEqual(['(allow network-outbound (remote tcp "localhost:50123"))']);
      // The copy itself is read, and never changed.
      expect(of('file-write*')).toEqual([
        `(allow file-write* (subpath "${base.box}/home") (subpath "${base.box}/tmp"))`,
      ]);
      expect(rows).toContain(`(allow file-read* (subpath "${base.box}")${open})`);
      expect(rows.join('\n')).not.toContain(base.cache);
    }
  });

  it('gives a check the same rules with every tool, but for what the tool is made of', () => {
    const npm = rules({ ...base, phase: 'check' });
    const open: Installer = { ...bun, bin: '/opt/homebrew/bin', root: '/opt/homebrew/bin/bun' };

    expect(rules({ ...base, phase: 'check', installer: open })).toBe(npm);
    const text = rules({ ...base, phase: 'check', installer: bun });
    expect(text).toContain(`(allow file-read* (subpath "${base.box}") (subpath "${own}"))`);
    expect(text).toContain(`(allow file-write* (subpath "${base.box}"))\n`);
    expect(text).not.toContain(base.cache);
  });

  it('lets a check ask what the names of the tool are, and nothing else in their folder', () => {
    const text = rules({ ...base, phase: 'check', installer: tool });

    const of = text.split('\n').filter((row) => row.includes(tool.bin));
    expect(of).toHaveLength(1);
    expect(of[0]).toMatch(/^\(allow file-read-metadata /);
    expect(of[0]?.match(/"[^"]*\.npm-global\/bin[^"]*"/g)).toEqual([
      `"${tool.bin}/pnpm"`,
      `"${tool.bin}"`,
      `"${tool.bin}/pnpx"`,
    ]);
    // The install starts the tool by its own file.
    expect(rules({ ...base, phase: 'install', port: 50123, installer: tool })).not.toContain(
      tool.bin,
    );
  });

  it('refuses a tool whose folder would open the home folder', () => {
    const loose: Installer = {
      name: 'yarn 1',
      bin: '/Users/someone/bin',
      cmd: [found.node, '/Users/someone/bin/yarn.js'],
      root: '/Users/someone',
      major: 1,
    };

    expect(() => rules({ ...base, phase: 'check', installer: loose })).toThrow(
      /^yarn 1 is in a folder .* home folder/,
    );
  });

  it('writes no rules for an install or an audit without a gate', () => {
    expect(() => rules({ ...base, phase: 'audit' })).toThrow(/gate/);
    expect(() => rules({ ...base, phase: 'install' })).toThrow(/gate/);
    expect(() => rules({ ...base, phase: 'install', port: 1.5 })).toThrow(/gate/);
  });

  it('opens what node is made of when a version manager keeps it in the home folder', () => {
    const managed: Tools = {
      bin: '/Users/someone/.nvm/versions/node/v26.0.0/bin',
      node: '/Users/someone/.nvm/versions/node/v26.0.0/bin/node',
      npm: '/Users/someone/.nvm/versions/node/v26.0.0/lib/node_modules/npm/bin/npm-cli.js',
    };
    const text = rules({ ...base, phase: 'check', tools: managed });

    expect(text).toContain(
      `(allow file-read* (subpath "${base.box}") (subpath "/Users/someone/.nvm/versions/node/v26.0.0") (subpath "/Users/someone/.nvm/versions/node/v26.0.0/lib/node_modules/npm"))`,
    );
    expect(text).toContain('(literal "/Users/someone/.nvm")');
    // Nothing of it can be written.
    expect(text).toContain(`(allow file-write* (subpath "${base.box}"))\n`);
  });

  it('refuses a node whose folder would open the home folder', () => {
    const loose: Tools = { ...found, bin: '/Users/someone/bin', node: '/Users/someone/bin/node' };

    expect(() => rules({ ...base, phase: 'check', tools: loose })).toThrow(/home folder/);
    expect(() =>
      rules({ ...base, phase: 'check', tools: { ...found, node: '/Users/bin/node' } }),
    ).toThrow(/home folder/);
  });

  it('refuses a folder whose name would end a rule', () => {
    expect(() => rules({ ...base, phase: 'check', box: '/private/var/folders/a"b/box' })).toThrow(
      /name/,
    );
    expect(() =>
      rules({ ...base, phase: 'install', port: 50123, cache: '/Users/someone/a\\b' }),
    ).toThrow(/name/);
  });
});

describe('check', () => {
  const found: Tools = { bin: '/bin', node: '/bin/node', npm: '/lib/npm-cli.js' };
  const fine: ExecResult = { code: 0, out: '', err: '' };

  /** Stands in for the sandbox. `how` says how a step ends, by the last word of its command. */
  function runner(how: Record<string, Partial<ExecResult>> = {}) {
    const steps: Shut[] = [];
    const gates = { opened: 0, closed: 0 };
    const reach: string[][] = [];
    const io = {
      tools: () => found,
      installer: (name: Exclude<Manager, 'npm'>, node: string): Installer | null => ({
        name,
        bin: '/own',
        cmd: name === 'bun' ? ['/own/bun'] : [node, '/own/cli.js'],
        root: '/own',
        major: name === 'yarn 2 or later' ? 4 : 1,
      }),
      gate: (...hosts: string[]) => {
        gates.opened++;
        reach.push(hosts);
        return Promise.resolve({ port: 50123, close: () => void gates.closed++ });
      },
      temp: temp('gritship-temp-'),
      caches: temp('gritship-cache-'),
      shut: (step: Shut): Promise<ExecResult> => {
        steps.push(step);
        return Promise.resolve({ ...fine, ...how[step.cmd.at(-1) ?? ''] });
      },
      launchd: (): Promise<string | null> =>
        Promise.resolve(listOf({ 'com.me.same': 'disabled', 'com.me.on': 'enabled' })),
      // The disk of the Mac that runs the tests can be full. That says nothing about the checks.
      full: () => Promise.resolve(false),
    };
    return { steps, io, gates, reach };
  }
  type Find = (name: Exclude<Manager, 'npm'>, node: string) => Installer | null;
  /** The same tool with something of it changed. */
  const installerOf =
    (find: Find, other: Partial<Installer>): Find =>
    (name, node) => {
      const found = find(name, node);
      return found && { ...found, ...other };
    };
  /** Stands in for launchd: its marks before the checks, its marks after, and what runs now. */
  function launchdOf(before: string | null, after: string | null, running = '') {
    const asked: string[] = [];
    const answers = [before, after];
    const launchd = (args: readonly string[]): Promise<string | null> => {
      asked.push(args.join(' '));
      return Promise.resolve(args[0] === 'list' ? running : (answers.shift() ?? null));
    };
    return { asked, launchd };
  }
  const listOf = (marks: Record<string, string>) =>
    [
      'disabled services = {',
      ...Object.entries(marks).map(([name, state]) => `\t\t"${name}" => ${state}`),
      '}',
      '',
    ].join('\n');
  const full = repoOf({
    'package.json': pack({ lint: 'eslint .', typecheck: 'tsc', test: 'vitest run', build: 'vite' }),
    'package-lock.json': lock,
  });

  describe('node:test regression evidence', () => {
    const file = 'apps/web/test/gritship-regression-7.test.mjs';
    const project = (test = 'node --test test/*.test.mjs') =>
      repoOf({
        'package-lock.json': lock,
        'package.json': pack({ test: 'turbo run test' }),
        'apps/web/package.json': pack({ test }),
        [file]: 'import "node:test";',
      });
    const result = (pass: number, fail: number, skipped = 0) =>
      [
        'TAP version 13',
        fail ? "not ok 1 - regression\n  code: 'ERR_ASSERTION'" : 'ok 1 - regression',
        '# tests 1',
        '# suites 0',
        '# pass ' + pass,
        '# fail ' + fail,
        '# cancelled 0',
        '# skipped ' + skipped,
        '# todo 0',
        '# duration_ms 32',
        '',
      ].join('\n');
    it('runs the exact file in the sandbox after the project test and requires a non-empty pass', async () => {
      for (const out of [result(1, 0), result(0, 0, 1), '', result(0, 1)]) {
        const { io, steps } = runner({ test: { out: '✓ ' + file }, ['./' + file]: { out } });
        const did = await check(project(), io, undefined, {
          regressions: [file, '../' + file, '--help'],
        });
        expect(steps.map((s) => s.phase)).toEqual(['install', 'check', 'check']);
        expect(steps[2]?.cmd).toEqual([found.node, '--test', '--test-reporter=tap', './' + file]);
        expect(did.ran && did.steps[0]?.regressions).toEqual(
          out === result(1, 0) ? [file] : undefined,
        );
      }
    });
    it('requires the full suite to fail and an isolated assertion for the overlaid file', async () => {
      for (const out of [
        result(0, 1),
        result(0, 1).replace('ERR_ASSERTION', 'MODULE_NOT_FOUND'),
        result(1, 0),
      ]) {
        const { io } = runner({
          test: { code: 1, out: 'Failing test' },
          ['./' + file]: { code: 1, out },
        });
        const did = await check(project(), io, undefined, { only: ['test'], overlay: file });
        expect(did.ran && did.steps[0]?.ok).toBe(false);
        expect(did.ran && did.steps[0]?.assertion).toBe(out === result(0, 1) ? file : undefined);
      }
    });
    const script = 'scripts/gritship-regression-7.test.mjs';
    const existing = 'scripts/search.test.mjs';
    const nodeTest = "import test from 'node:test';";
    const scripts = (test?: string, original = true) =>
      repoOf({
        'package-lock.json': lock,
        'package.json': pack({ build: 'astro build', ...(test && { test }) }),
        ...(original && { [existing]: nodeTest }),
        [script]: nodeTest,
      });

    it('checks an exact regression under a direct Node command with several test globs', async () => {
      const { io, steps } = runner({ ['./' + script]: { out: result(1, 0) } });
      const did = await check(
        scripts('node --test scripts/*.test.mjs scripts/guides/*.test.mjs'),
        io,
        undefined,
        { regressions: [script] },
      );
      expect(steps.map((s) => s.cmd.at(-1))).toEqual(['ci', 'test', './' + script, 'build']);
      expect(did.ran && did.steps[0]?.regressions).toEqual([script]);
    });

    it('runs the existing Node suite, overlay and individual proof without an npm test script', async () => {
      const config = { 'package-lock.json': lock, 'package.json': pack({ build: 'astro build' }) };
      const root = runner({ ['./' + existing]: { out: result(1, 0) } });
      const base = await check(repoOf({ ...config, [existing]: nodeTest }), root.io, undefined, {
        only: ['test'],
      });
      expect(base).toMatchObject({ ran: true, steps: [{ name: 'test', ok: true }] });
      expect(root.steps[1]?.cmd).toEqual([
        found.node,
        '--test',
        '--test-reporter=tap',
        './' + existing,
      ]);
      for (const fail of [false, true]) {
        const output = fail ? { code: 1, out: result(0, 1) } : { out: result(1, 0) };
        const { io, steps } = runner({ ['./' + existing]: output, ['./' + script]: output });
        const did = await check(
          scripts(),
          io,
          undefined,
          fail ? { overlay: script, only: ['test'] } : { regressions: [script] },
        );
        expect(steps[1]?.cmd).toEqual([
          found.node,
          '--test',
          '--test-reporter=tap',
          './' + script,
          './' + existing,
        ]);
        expect(steps[2]?.cmd).toEqual([found.node, '--test', '--test-reporter=tap', './' + script]);
        expect(did).toMatchObject({
          ran: true,
          steps: fail
            ? [{ name: 'test', ok: false, assertion: script }]
            : [
                { name: 'test', ok: true, regressions: [script] },
                { name: 'build', ok: true },
              ],
        });
      }
    });

    it('never infers a suite from the new test alone or substitutes a different test command', async () => {
      for (const test of [
        undefined,
        'node --test tests/*.test.mjs',
        'node --test scripts/*.test.mjs && other',
      ]) {
        const { io, steps } = runner();
        await check(scripts(test, !!test), io, undefined, { regressions: [script] });
        expect(steps.some((s) => s.cmd.includes('--test'))).toBe(false);
      }
    });

    it('does not infer a suite through a symlink or accept skipped Node tests as a baseline', async () => {
      const { io, steps } = runner({ ['./' + existing]: { out: result(0, 0, 1) } });
      await check(
        async (to) => {
          await scripts()(to);
          fs.renameSync(path.join(to, 'scripts'), path.join(to, 'elsewhere'));
          fs.symlinkSync('elsewhere', path.join(to, 'scripts'));
        },
        io,
        undefined,
        { regressions: [script] },
      );
      expect(steps.some((s) => s.cmd.includes('--test'))).toBe(false);
      expect(await check(scripts(), io, undefined, { only: ['test'] })).toMatchObject({
        ran: true,
        steps: [{ name: 'test', empty: true }],
      });
    });

    it('never interprets a custom command or follows a link to identify a test runner', async () => {
      const { io, steps } = runner();
      await check(project('node --test test/*.test.mjs && other'), io, undefined, {
        regressions: [file],
      });
      await check(
        async (to) => {
          await project()(to);
          fs.renameSync(path.join(to, 'apps/web'), path.join(to, 'actual'));
          fs.symlinkSync('../actual', path.join(to, 'apps/web'));
        },
        io,
        undefined,
        { regressions: [file] },
      );
      expect(steps.filter((s) => s.phase === 'check')).toHaveLength(2);
    });
  });

  it('installs the packages and runs each check on a copy, which it then removes', async () => {
    const { steps, io, gates, reach } = runner();

    const did = await check(full, io);

    expect(did).toEqual({
      ran: true,
      at: date,
      steps: ['lint', 'typecheck', 'test', 'build'].map((name) => ({
        name,
        ok: true,
        secs: expect.any(Number) as number,
        out: null,
      })),
      left: [],
    });
    // The install alone gets the port of the gate to the registry of npm.
    expect(steps.map((step) => [step.phase, step.cmd, step.minutes, step.port])).toEqual([
      ['install', ['/bin/node', '/lib/npm-cli.js', 'ci'], 10, 50123],
      ['check', ['/bin/node', '/lib/npm-cli.js', 'run', 'lint'], 15, undefined],
      ['check', ['/bin/node', '/lib/npm-cli.js', 'run', 'typecheck'], 15, undefined],
      ['check', ['/bin/node', '/lib/npm-cli.js', 'run', 'test'], 15, undefined],
      ['check', ['/bin/node', '/lib/npm-cli.js', 'run', 'build'], 15, undefined],
    ]);
    expect(gates).toEqual({ opened: 1, closed: 1 });
    // No other host than the one that the gate opens to by itself.
    expect(reach).toEqual([[]]);
    expect(steps.every((step) => step.installer === undefined)).toBe(true);
    const base = steps[0]?.base ?? '';
    expect(path.dirname(base)).toBe(io.temp);
    expect(path.basename(base)).toMatch(/^gritship-check-/);
    expect(steps.every((step) => step.base === base && step.tools === found)).toBe(true);
    expect(steps[0]?.cache).toBe(path.join(fs.realpathSync(io.caches), 'npm'));
    expect(fs.readdirSync(io.temp)).toEqual([]);
  });

  it('goes on after a check that fails without the change too, and marks that check', async () => {
    const { steps, io } = runner({
      lint: { code: 1, out: 'a fault in old.js' },
      test: { code: 1 },
    });
    const asked: string[] = [];

    const did = await check(full, io, undefined, {
      alone: (name) => {
        asked.push(name);
        return Promise.resolve(name === 'lint');
      },
    });

    // The failure of lint says nothing about the change, so the checks after it ran. The one
    // of test is the change's own, and ends them.
    expect(did).toMatchObject({
      ran: true,
      steps: [
        { name: 'lint', ok: false, out: 'a fault in old.js', alone: true },
        { name: 'typecheck', ok: true, out: null },
        { name: 'test', ok: false },
      ],
      left: ['build'],
    });
    expect(did.ran && did.steps.filter((step) => 'alone' in step)).toHaveLength(1);
    // Nobody is asked about a check that passed.
    expect(asked).toEqual(['lint', 'test']);
    expect(steps.map((step) => step.cmd.at(-1))).toEqual(['ci', 'lint', 'typecheck', 'test']);
  });

  it('hands over the copy after a build that passed, and lets nothing of that end the checks', async () => {
    const there: boolean[] = [];
    const built = vi.fn((repo: string) => {
      there.push(fs.existsSync(path.join(repo, 'package.json')));
      return Promise.reject(new Error('no room'));
    });
    const good = runner({});
    expect(await check(full, good.io, undefined, { built })).toMatchObject({ ran: true, left: [] });
    expect(there).toEqual([true]);
    expect(fs.existsSync(String(built.mock.calls[0]?.[0]))).toBe(false);

    await check(full, runner({ build: { code: 1 } }).io, undefined, { built });
    await check(full, runner({}).io, undefined, { built, only: ['test'] });
    expect(built).toHaveBeenCalledTimes(1);
  });

  describe('with commands of the site', () => {
    const scripts = { cards: 'node cards.mjs', index: 'node index.mjs', lint: 'eslint .' };
    const site = repoOf({
      'package.json': pack({ ...scripts, test: 'vitest run' }),
      'package-lock.json': lock,
      'posts/a.md': 'A',
      'public/a.svg': 'old',
      'public/b.svg': 'b',
    });
    /** Runs them on a copy of it. `does` is what a script does in the copy, by its name. */
    async function run(
      does: Record<string, (repo: string) => void>,
      {
        how = {},
        names = ['cards', 'index'],
        fill = site,
        ...asked
      }: {
        how?: Parameters<typeof runner>[0];
        names?: string[];
        fill?: typeof site;
        only?: string[];
        focused?: boolean;
        alone?: (name: string) => Promise<boolean>;
        wrote?: () => Promise<void>;
      } = {},
      live?: Live,
    ) {
      const { steps, io } = runner(how);
      const order: string[] = [];
      let got: { repo: string; files: readonly string[] | null; base: string } | undefined;
      const did = await check(
        fill,
        {
          ...io,
          shut: (step) => {
            const name = step.cmd.at(-1) ?? '';
            order.push(name);
            does[name]?.(path.join(step.base, 'box', 'repo'));
            return io.shut(step);
          },
        },
        live,
        {
          ...asked,
          site: {
            scripts: names,
            wrote: async (repo, files, base) => {
              order.push('wrote');
              got = { repo, files: files && [...files].sort(), base };
              await asked.wrote?.();
            },
          },
        },
      );
      return { did, got, order, steps };
    }
    const save = (repo: string, file: string, text = 'new') => {
      fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
      fs.writeFileSync(path.join(repo, file), text);
    };

    it('runs them in their order and no check after them, and says what they wrote', async () => {
      const { did, got, order, steps } = await run({
        ci: (repo) => save(repo, 'installed.txt'),
        cards: (repo) => {
          save(repo, 'public/a.svg');
          save(repo, 'public/new/c.svg');
          save(repo, 'gone.txt');
        },
        index: (repo) => {
          // The same words once more are a write too: the bytes are compared by the one who asks.
          save(repo, 'public/b.svg', 'b');
          save(repo, 'public/index.json');
          fs.rmSync(path.join(repo, 'gone.txt'));
          fs.rmSync(path.join(repo, 'posts'), { recursive: true });
        },
      });

      // Their copy holds more than the change will, so no check may judge the change there.
      expect(order).toEqual(['ci', 'cards', 'index', 'wrote']);
      expect(got?.files).toEqual([
        'public/a.svg',
        'public/b.svg',
        'public/index.json',
        'public/new/c.svg',
      ]);
      expect(got?.repo).toBe(path.join(got?.base ?? '', 'box', 'repo'));
      // They are no checks, so one that passed leaves no step.
      expect(did).toEqual({ ran: true, at: date, steps: [], left: [] });
      // Shut in as a check is, with its time and nothing behind the name.
      const [, cards] = steps;
      const checks = runner({});
      await check(site, checks.io);
      const own = { base: '', cache: '', cmd: [] };
      expect({ ...cards, ...own }).toEqual({ ...checks.steps[1], ...own });
      expect(cards).toMatchObject({ phase: 'check', minutes: 15 });
      expect(cards?.cmd.slice(-2)).toEqual(['run', 'cards']);
    });

    it('sees a file of the same length and date as written, and a link as itself', async () => {
      const away = temp('gritship-away-');
      save(away, 'deep/secret.txt');
      const { got } = await run({
        cards: (repo) => {
          const file = path.join(repo, 'public', 'a.svg');
          const { atime, mtime } = fs.statSync(file);
          save(repo, 'public/a.svg', 'not');
          fs.utimesSync(file, atime, mtime);
          fs.symlinkSync(away, path.join(repo, 'away'));
          fs.symlinkSync(path.join(away, 'deep', 'secret.txt'), path.join(repo, 'secret.txt'));
        },
      });

      expect(got?.files).toEqual(['away', 'public/a.svg', 'secret.txt']);
    });

    it('leaves out what lies in node_modules and .git, at any depth', async () => {
      const { got } = await run({
        cards: (repo) => {
          for (const folder of ['node_modules', 'packages/a/node_modules', '.git', 'posts/.git'])
            save(repo, `${folder}/x/held.txt`);
          save(repo, 'node_modules.txt');
        },
      });

      expect(got?.files).toEqual(['node_modules.txt']);
    });

    it('ends at one that fails as at a check that fails, and asks nobody about it', async () => {
      const alone = vi.fn(() => Promise.resolve(true));
      const names = ['index', 'cards', 'more'];
      const fill = repoOf({
        'package.json': pack({ ...scripts, more: 'node more.mjs', test: 'vitest run' }),
        'package-lock.json': lock,
      });

      const how = { cards: { code: 1, out: 'posts/a.md has no title' } };
      const { did, got, order } = await run({}, { how, names, fill, alone });

      expect(did).toEqual({
        ran: true,
        at: date,
        steps: [
          { name: 'cards', ok: false, secs: expect.any(Number), out: 'posts/a.md has no title' },
        ],
        left: ['more', 'lint', 'test'],
      });
      expect(order).toEqual(['ci', 'index', 'cards']);
      expect(got).toBeUndefined();
      expect(alone).not.toHaveBeenCalled();
    });

    it('writes no failure down for one that the owner stopped', async () => {
      const { did, order } = await run({}, { how: { cards: { code: 130 } } });

      expect(did).toEqual({ ran: false, at: date, why: 'failed', detail: 'They were stopped' });
      expect(order).toEqual(['ci', 'cards']);
    });

    it('leaves out a name that the copy has no script for', async () => {
      const names = ['gone', 'toString', 'index'];

      const { did, order } = await run({}, { names });

      expect(did).toMatchObject({ ran: true, left: [] });
      expect(order).toEqual(['ci', 'index', 'wrote']);
    });

    it.each([
      [undefined, ['lint', 'test']],
      [[], []],
      [['test'], ['test']],
      // The repo has no such script, so nothing was left out.
      [['build'], []],
    ])(
      'runs no check beside them when it is asked for %j, and says so when one fails',
      async (only, left) => {
        const asks = only && { only };
        const passed = await run({ cards: (repo) => save(repo, 'public/a.svg') }, asks);
        expect(passed.did).toEqual({ ran: true, at: date, steps: [], left: [] });
        expect(passed.order).toEqual(['ci', 'cards', 'index', 'wrote']);
        expect(passed.got?.files).toEqual(['public/a.svg']);

        const failed = await run({}, { ...asks, how: { cards: { code: 1 } } });
        expect(failed.order).toEqual(['ci', 'cards']);
        expect(failed.did).toMatchObject({
          steps: [{ name: 'cards', ok: false }],
          left: ['index', ...left],
        });
      },
    );

    it('runs none of them in a repo without a check, or in a run for one answer', async () => {
      const fill = repoOf({ 'package.json': pack({ cards: 'x' }), 'package-lock.json': lock });
      for (const only of [undefined, [], ['test']]) {
        const { did, order } = await run({}, { fill, ...(only && { only }) });
        expect(did).toEqual({ ran: false, at: date, why: 'none', detail: null });
        expect(order).toEqual([]);
      }

      const live = { script: 'test', url: 'https://thing.example/', hosts: ['thing.example:443'] };
      expect((await run({}, {}, live)).order).toEqual(['ci', 'test']);
      expect((await run({}, { focused: true })).order).toEqual([]);
    });

    it('fails when what they wrote cannot be taken', async () => {
      const wrote = () => Promise.reject(new Error('no room for a.svg'));

      const { did, order } = await run({}, { wrote });

      expect(did).toEqual({ ran: false, at: date, why: 'failed', detail: 'no room for a.svg' });
      expect(order).toEqual(['ci', 'cards', 'index', 'wrote']);
    });

    it('does not guess what they wrote in a copy that it cannot look through', async () => {
      let shut = '';
      const { did, got } = await run(
        {
          cards: (repo) => {
            save(repo, 'shut/a.svg');
            shut = path.join(repo, 'shut');
            fs.chmodSync(shut, 0);
          },
        },
        // The copy could not be removed otherwise.
        { wrote: () => Promise.resolve(fs.chmodSync(shut, 0o700)) },
      );
      expect(got?.files).toBeNull();
      expect(did).toMatchObject({ ran: true, left: [] });

      const dir = temp('gritship-many-');
      for (const name of ['a', 'b', 'c/d', 'node_modules/e']) save(dir, name);
      expect([...((await states(dir, 3))?.keys() ?? [])].sort()).toEqual(['a', 'b', 'c/d']);
      expect(await states(dir, 2)).toBeNull();
    });
  });

  it('takes a failure as one of the change when nobody can say whether it is', async () => {
    const { io } = runner({ lint: { code: 1 } });

    const did = await check(full, io, undefined, {
      alone: () => Promise.reject(new Error('the repo without the change could not be checked')),
    });

    expect(did).toMatchObject({
      ran: true,
      steps: [{ name: 'lint', ok: false }],
      left: ['typecheck', 'test', 'build'],
    });
    expect(did.ran && did.steps[0]).not.toHaveProperty('alone');
  });

  it('marks a script that ended well and ran no test, in a repo that has some', async () => {
    const none = '      Tests  3 skipped (3)\n';
    const tested = repoOf({
      'package.json': pack({ lint: 'eslint .', test: 'vitest run' }),
      'package-lock.json': lock,
      'src/a.test.ts': '',
    });
    const emptyOf = async (end: Partial<ExecResult>, fill = tested, live?: Live) => {
      const did = await check(fill, runner({ test: end }).io, live);
      return did.ran ? did.steps.filter((step) => step.empty).map((step) => step.name) : null;
    };

    expect(await emptyOf({ out: none })).toEqual(['test']);
    for (const file of ['checkout.e2e.ts', 'checkout.cy.ts']) {
      const repo = repoOf({
        'package.json': pack({ test: 'playwright test' }),
        'package-lock.json': lock,
        [file]: '',
      });
      const start = 'Running 1 test using 1 worker\n';
      expect(await emptyOf({ out: start + '  1 skipped\n' }, repo), file).toEqual(['test']);
      expect(await emptyOf({ out: start + '  1 passed (252ms)\n' }, repo), file).toEqual([]);
    }
    // Jest prints on the other stream.
    expect(await emptyOf({ err: 'No tests found, exiting with code 0\n' })).toEqual(['test']);
    const live = { script: 'test', url: 'https://thing.example/', hosts: ['thing.example:443'] };
    expect(await emptyOf({ out: none }, tested, live)).toEqual(['test']);

    // A test ran, the script is no tool for tests, or it failed.
    expect(await emptyOf({ out: '      Tests  1 passed | 3 skipped (4)\n' })).toEqual([]);
    expect(await emptyOf({ out: 'ok\n' })).toEqual([]);
    expect(await emptyOf({ code: 1, out: none })).toEqual([]);
    // There is no test that could run.
    expect(await emptyOf({ out: none }, full)).toEqual([]);
    // The start is missing, and it can name a test that ran.
    expect(await emptyOf({ out: none.padStart(200_000, 'x\n') })).toEqual([]);
  });

  it('writes no failure down for a check that the owner stopped', async () => {
    // 130 is how a program ends that the Stop button of the project stopped.
    const { steps, io } = runner({ lint: { code: 130, err: 'Stopped by user.' } });
    const asked: string[] = [];

    const did = await check(full, io, undefined, {
      alone: (name) => Promise.resolve(asked.push(name) > 0),
    });

    expect(did).toEqual({ ran: false, at: date, why: 'failed', detail: 'They were stopped' });
    // No run on the repo without the change is started for it, and no check after it.
    expect(asked).toEqual([]);
    expect(steps.map((step) => step.cmd.at(-1))).toEqual(['ci', 'lint']);
  });

  it('blames no change when the owner stopped the run on the repo without it', async () => {
    const { steps, io } = runner({ lint: { code: 1 } });
    // The stop ends that run, so it cannot say whether the check fails there too.
    const alone = () => {
      stopScope('thing');
      return Promise.resolve(false);
    };

    const did = await withScope('thing', () => check(full, io, undefined, { alone }));

    expect(did).toEqual({ ran: false, at: date, why: 'failed', detail: 'They were stopped' });
    expect(steps.map((step) => step.cmd.at(-1))).toEqual(['ci', 'lint']);
  });

  it('starts no step for work that the owner stopped before', async () => {
    const { steps, io } = runner();
    // The Stop button of the project, pressed while GritShip asks launchd about its marks: a
    // question that ends without an answer and without a failure.
    const launchd = (): Promise<string | null> => {
      stopScope('thing');
      return Promise.resolve(null);
    };

    const did = await withScope('thing', () => check(full, { ...io, launchd }));

    expect(did).toMatchObject({ ran: false, why: 'failed', detail: 'They were stopped' });
    expect(steps).toEqual([]);
    // Work on the project that begins afterwards runs its checks as ever.
    expect(await withScope('thing', () => check(full, io))).toMatchObject({ ran: true });
  });

  it('says of an install that the owner stopped that the checks were stopped, and not that the install failed', async () => {
    const { steps, io } = runner({ ci: { code: 130, err: 'Stopped by user.' } });

    const did = await check(full, io);

    expect(did).toEqual({ ran: false, at: date, why: 'failed', detail: 'They were stopped' });
    expect(steps.map((step) => step.cmd.at(-1))).toEqual(['ci']);
  });

  it('verifies a named Vitest file in the sandbox alongside the normal checks', async () => {
    const { io, steps } = runner();
    const target = 'test/site.test.ts';
    const did = await check(full, io, undefined, {
      report: true,
      verify: 'Confirm npm test -- ' + target + ' passes.',
    });
    expect(steps.at(-1)?.cmd.slice(-4)).toEqual(['run', 'test', '--', target]);
    expect(steps.at(-1)?.phase).toBe('check');
    expect(did.ran && did.steps.map((s) => s.name)).toEqual([
      'lint',
      'typecheck',
      'test',
      'build',
      'npm test -- ' + target,
    ]);
  });
  it('reports a missing named test and keeps the rest of the requested tests outstanding', async () => {
    const { io } = runner({
      'missing.test.ts': { out: 'No test files found, exiting with code 0' },
    });
    const first = 'npm test -- missing.test.ts';
    const second = 'npm test -- other.test.ts';
    const did = await check(full, io, undefined, {
      report: true,
      focused: true,
      verify: first + '\n' + second,
    });
    expect(did).toMatchObject({
      ran: true,
      steps: [{ name: first, ok: true, empty: true }],
      left: [second],
    });
  });
  it('limits workspace verification to an exact pnpm package and its test script', async () => {
    const { io, steps } = runner();
    const repo = repoOf({
      'package.json': pack({ test: 'turbo run test' }),
      'pnpm-lock.yaml': 'lockfileVersion: 9',
    });
    const did = await check(repo, io, undefined, {
      report: true,
      verify: 'pnpm typecheck and pnpm --filter @team/web test pass.',
    });
    expect(steps.at(-1)?.cmd.slice(-5)).toEqual([
      '--filter',
      '@team/web',
      '--fail-if-no-match',
      'run',
      'test',
    ]);
    expect(did.ran && did.steps.at(-1)?.name).toBe('pnpm --filter @team/web test');
  });
  it('runs the workspace typecheck before the named suite when the task needs both', async () => {
    const { io, steps } = runner();
    const repo = repoOf({
      'package.json': pack({ test: 'turbo run test', typecheck: 'turbo run typecheck' }),
      'pnpm-lock.yaml': 'lockfileVersion: 9',
    });
    const did = await check(repo, io, undefined, {
      report: true,
      focused: true,
      verify: 'pnpm typecheck and pnpm --filter @team/web test pass.',
    });
    expect(steps.filter((s) => s.phase === 'check').map((s) => s.cmd.at(-1))).toEqual([
      'typecheck',
      'test',
    ]);
    expect(did.ran && did.steps.map((s) => s.name)).toEqual([
      'typecheck',
      'pnpm --filter @team/web test',
    ]);
  });
  it('prepares local workspace libraries before focused app tests and stops if their build fails', async () => {
    const repo = repoOf({
      'package.json': pack({ test: 'turbo run test', build: 'turbo run build' }),
      'pnpm-lock.yaml': 'lockfileVersion: 9',
      'pnpm-workspace.yaml': 'packages:\n  - packages/*\n  - apps/*\n',
      'packages/library/package.json': pack({ build: 'tsc' }),
      'apps/site/package.json': pack({ test: 'node --test' }),
    });
    const { io, steps } = runner({ build: { code: 1, err: 'Library build failed' } });
    const result = await check(repo, io, undefined, {
      report: true,
      focused: true,
      verify: 'pnpm --filter @team/site test',
    });
    expect(result.ran).toBe(false);
    expect(steps.at(-1)?.cmd.slice(-5)).toEqual([
      '--filter',
      './packages/*',
      'run',
      '--if-present',
      'build',
    ]);
    expect(steps.at(-1)?.phase).toBe('check');
  });
  it('never executes instructions, flags, globs or traversal from verification text', async () => {
    const { io, steps } = runner();
    await check(full, io, undefined, {
      report: true,
      verify:
        'npm test -- ../evil.test.ts npm test -- --flag.test.ts npm test -- src/*.test.ts pnpm --filter * test npm test -- a.test.ts;other',
    });
    expect(steps).toHaveLength(5);
  });

  it('reports only the requested suite in a focused run and fails closed on a mismatched runner', async () => {
    const { io, steps } = runner();
    const name = 'npm test -- test/site.test.ts';
    const result = await check(full, io, undefined, {
      report: true,
      verify: name + '.',
      focused: true,
    });
    expect(result.ran && result.steps.map((step) => step.name)).toEqual([name]);
    expect(steps.filter((s) => s.phase === 'check')).toHaveLength(1);
    const mismatch = await check(full, io, undefined, {
      report: true,
      verify: 'pnpm --filter @team/web test',
      focused: true,
    });
    expect(mismatch.ran).toBe(false);
  });
  it.each(['--reporter=verbose', '--reporter verbose'])(
    'runs a named file without repeating %s on the full Vitest run',
    async (reporter) => {
      const { io, steps } = runner();
      const repo = repoOf({
        'package.json': pack({ test: 'vitest run ' + reporter }),
        'package-lock.json': lock,
      });
      const verify = 'npm test -- test/site.test.ts';
      const did = await check(repo, io, undefined, { report: true, verify });

      expect(steps.slice(1).map((step) => step.cmd.slice(2))).toEqual([
        ['run', 'test'],
        ['run', 'test', '--', 'test/site.test.ts'],
      ]);
      expect(did).toMatchObject({
        ran: true,
        steps: [
          { name: 'test', ok: true },
          { name: verify, ok: true },
        ],
        left: [],
      });
    },
  );

  it('records a focused failure separately from a passing verbose Vitest run', async () => {
    const { io } = runner({ 'test/site.test.ts': { code: 1, err: 'Site assertion failed' } });
    const repo = repoOf({
      'package.json': pack({ test: 'vitest run --reporter=verbose' }),
      'package-lock.json': lock,
    });
    const verify = 'npm test -- test/site.test.ts';
    const did = await check(repo, io, undefined, { report: true, verify });

    expect(did).toMatchObject({
      ran: true,
      steps: [
        { name: 'test', ok: true, out: null },
        { name: verify, ok: false, out: 'Site assertion failed' },
      ],
      left: [],
    });
  });

  it.each([
    'npm exec vitest run --reporter=verbose',
    'vitest run --reporter=verbose | cat',
    'vitest run --reporter=verbose --',
    'vitest run --reporter=verbose-custom',
    'jest --reporter=verbose',
  ])('refuses to pass a file filter to %s', async (test) => {
    const { io, steps } = runner();
    const repo = repoOf({ 'package.json': pack({ test }), 'package-lock.json': lock });
    const did = await check(repo, io, undefined, {
      report: true,
      focused: true,
      verify: 'npm test -- test/site.test.ts',
    });

    expect(did).toMatchObject({ ran: false, why: 'failed' });
    expect(steps.map((step) => step.phase)).toEqual(['install']);
  });

  it('asks direct Vitest runs for names only when verifying regression tests', async () => {
    const { steps, io } = runner();
    await check(full, io, undefined, { only: ['test'], report: true });
    expect(steps.at(-1)?.cmd.slice(-4)).toEqual(['run', 'test', '--', '--reporter=verbose']);
    const custom = repoOf({
      'package.json': pack({ test: 'vitest run && npm run custom' }),
      'package-lock.json': lock,
    });
    await check(custom, io, undefined, { only: ['test'], report: true });
    expect(steps.at(-1)?.cmd.slice(-2)).toEqual(['run', 'test']);
  });
  it('retains regression passes without keeping the full passing output', async () => {
    const file = 'src/gritship-regression-8.spec.js';
    const { io } = runner({ test: { err: 'PASS ' + file + '\nprivate output' } });
    expect(await check(full, io, undefined, { only: ['test'] })).toMatchObject({
      ran: true,
      steps: [{ name: 'test', regressions: [file], out: null }],
    });
  });

  describe('with more output than is kept', () => {
    const file = (n: number) => `src/gritship-regression-${n}.test.ts`;
    const pass = (n: number) => `✓ ${file(n)} > keeps the draft 3ms`;
    /** In place of this script, a program prints the lines where the real `exec` leaves them out. */
    function printing(script: string, lines: string[], code = 0) {
      const { io } = runner();
      const program = `
        const more = 'more\\n'.repeat(60_000);
        process.stdout.write(more + ${JSON.stringify(lines.join('\n') + '\n')} + more);
        process.exitCode = ${code};`;
      const shut = async (step: Shut): Promise<ExecResult> => {
        if (step.cmd.at(-1) !== script) return io.shut(step);
        const did = await exec(process.execPath, ['-e', program], { ...step, soft: true });
        expect(did.out).toContain(LEFT_OUT);
        expect(did.out).not.toContain('gritship-regression');
        return did;
      };
      return { ...io, shut };
    }

    it('names each regression test that passed in the part that is left out', async () => {
      // Vitest prints a line for each test, so one file can have more lines than files are kept.
      const lines = [...Array.from({ length: 600 }, () => pass(8)), pass(9)];

      expect(
        await check(full, printing('test', lines), undefined, { only: ['test'] }),
      ).toMatchObject({
        ran: true,
        steps: [{ name: 'test', ok: true, out: null, regressions: [file(8), file(9)] }],
      });
    });

    it('names no more files than the board keeps', async () => {
      const lines = Array.from({ length: 600 }, (_, n) => pass(n + 1));

      const did = await check(full, printing('test', lines), undefined, { only: ['test'] });

      expect(did.ran && did.steps[0]?.regressions).toHaveLength(500);
    });

    it('takes no other line of that part for a pass', async () => {
      const lines = [
        `↓ ${file(8)} > keeps the draft`,
        `✓ ${file(8)} (1 test | 1 skipped)`,
        `PASS ${file(8)} skipped`,
        `× ${file(8)} > keeps the draft 3ms`,
        `❯ ${file(8)} (1 test | 1 failed) 3ms`,
        `FAIL ${file(8)}`,
        `Warning: ✓ ${file(8)} is slow`,
        file(8),
      ];

      const did = await check(full, printing('test', lines), undefined, { only: ['test'] });

      expect(did).toMatchObject({ ran: true, steps: [{ name: 'test', ok: true }] });
      expect(did.ran && did.steps[0]).not.toHaveProperty('regressions');
    });

    it('names none for a test script that failed, or for what another script printed', async () => {
      const failed = await check(full, printing('test', [pass(8)], 1), undefined, {
        only: ['test'],
      });
      const other = await check(full, printing('lint', [pass(8)]), undefined, {
        only: ['lint', 'test'],
      });

      expect(failed).toMatchObject({ ran: true, steps: [{ name: 'test', ok: false }] });
      expect(other).toMatchObject({
        ran: true,
        steps: [
          { name: 'lint', ok: true },
          { name: 'test', ok: true },
        ],
      });
      for (const did of [failed, other])
        for (const step of did.ran ? did.steps : []) expect(step).not.toHaveProperty('regressions');
    });

    it('listens to the test script alone', async () => {
      const { io, steps } = runner();

      await check(full, io);

      // `exec` holds a line until its end comes, so no step is heard without a need.
      expect(steps.filter((step) => step.heard).map((step) => step.cmd.at(-1))).toEqual(['test']);
    });
  });

  it('runs only the scripts that it is asked for', async () => {
    const { steps, io } = runner();

    const did = await check(full, io, undefined, { only: ['test'] });

    expect(did).toMatchObject({ ran: true, steps: [{ name: 'test', ok: true }], left: [] });
    expect(steps.map((step) => step.cmd.at(-1))).toEqual(['ci', 'test']);
    // A script that the repo does not have is no check.
    expect(await check(full, io, undefined, { only: ['deploy'] })).toMatchObject({
      ran: false,
      why: 'none',
    });
  });

  it('installs with the tool of the lockfile, and runs each check with it', async () => {
    const scripts = pack({ lint: 'eslint .', test: 'vitest run' });
    const yarn4 = '# yarn\n\n__metadata:\n  version: 8\n';
    const node = ['/bin/node', '/own/cli.js'];
    for (const [file, text, start, install, own] of [
      [
        'pnpm-lock.yaml',
        'x',
        node,
        (cache: string) => [
          'install',
          '--frozen-lockfile',
          '--ignore-scripts',
          '--ignore-pnpmfile',
          `--store-dir=${cache}`,
          '--package-import-method=copy',
        ],
        'pnpm',
      ],
      [
        'yarn.lock',
        '# yarn lockfile v1\n',
        node,
        // Two installs of yarn 1 at once break each other's downloads. This one waits for the other.
        (cache: string) => [
          'install',
          '--frozen-lockfile',
          '--ignore-scripts',
          '--mutex',
          `file:${cache}/.turn`,
        ],
        'yarn',
      ],
      ['yarn.lock', yarn4, node, () => ['install', '--immutable', '--mode=skip-build'], null],
      [
        'bun.lock',
        'x',
        ['/own/bun'],
        () => ['install', '--frozen-lockfile', '--ignore-scripts', '--backend=clonefile'],
        'bun',
      ],
    ] as const) {
      const { steps, io, gates, reach } = runner();

      const did = await check(repoOf({ 'package.json': scripts, [file]: text }), io);

      expect(did).toMatchObject({ ran: true, steps: [{ name: 'lint' }, { name: 'test' }] });
      const cache = steps[0]?.cache ?? '';
      expect(steps.map((step) => [step.phase, step.cmd, step.minutes, step.port])).toEqual([
        ['install', [...start, ...install(cache)], 10, 50123],
        ['check', [...start, 'run', 'lint'], 15, undefined],
        ['check', [...start, 'run', 'test'], 15, undefined],
      ]);
      expect(gates).toEqual({ opened: 1, closed: 1 });
      // yarn 1 writes the address of its own name for the registry of npm into the lockfile.
      const one = text.includes('lockfile v1');
      expect(reach).toEqual([one ? ['registry.npmjs.org:443', 'registry.yarnpkg.com:443'] : []]);
      // Each tool keeps its downloads apart. yarn 2 and later keep theirs in the box, because a
      // check reads the packages out of that folder.
      const box = path.join(steps[0]?.base ?? '', 'box');
      expect(cache).toBe(
        own ? path.join(fs.realpathSync(io.caches), own) : path.join(box, 'home', '.yarn', 'berry'),
      );
      expect(fs.readdirSync(io.caches)).toEqual(own ? [own] : []);
      expect(fs.readdirSync(io.temp)).toEqual([]);
    }
  });

  it('lets a yarn before 4 through the gate without its word, and no other tool', async () => {
    const late = {
      'package.json': pack({ test: 'x' }),
      'yarn.lock': '__metadata:\n  version: 8\n',
    };
    const freed = async (major: number, files: Record<string, string> = late) => {
      const { io } = runner();
      let free = 0;
      const door = { port: 50123, pass: 'word', close: () => {}, free: () => void free++ };
      await check(repoOf(files), {
        ...io,
        installer: installerOf(io.installer, { major }),
        gate: () => Promise.resolve(door),
      });
      return free;
    };

    expect(await freed(2)).toBe(1);
    expect(await freed(3)).toBe(1);
    expect(await freed(4)).toBe(0);
    expect(await freed(1, { ...late, 'yarn.lock': '# yarn lockfile v1\n' })).toBe(0);
    expect(await freed(10, { 'package.json': pack({ test: 'x' }), 'pnpm-lock.yaml': 'x' })).toBe(0);
  });

  it('switches the scripts off by the older name of the option for yarn 2', async () => {
    const { steps, io } = runner();
    const two = { ...io, installer: installerOf(io.installer, { major: 2 }) };

    await check(
      repoOf({ 'package.json': pack({ test: 'x' }), 'yarn.lock': '__metadata:\n  version: 4\n' }),
      two,
    );

    expect(steps[0]?.cmd.slice(2)).toEqual(['install', '--immutable', '--skip-builds']);
  });

  it('names the tool of the lockfile when it is not on this Mac, and installs nothing', async () => {
    for (const [file, text, name] of [
      ['pnpm-lock.yaml', 'x', 'pnpm'],
      ['yarn.lock', '# yarn lockfile v1\n', 'yarn 1'],
      ['yarn.lock', '__metadata:\n  version: 8\n', 'yarn 2 or later'],
      ['bun.lock', 'x', 'bun'],
    ] as const) {
      const { steps, io, gates } = runner();
      const asked: string[] = [];
      const none = (of: string) => (asked.push(of), null);

      const did = await check(repoOf({ 'package.json': pack({ test: 'x' }), [file]: text }), {
        ...io,
        installer: none,
      });

      expect(did).toEqual({ ran: false, at: date, why: 'tools', detail: name });
      expect(asked).toEqual([name]);
      expect(steps).toEqual([]);
      expect(gates.opened).toBe(0);
      expect(fs.readdirSync(io.temp)).toEqual([]);
      expect(fs.readdirSync(io.caches)).toEqual([]);
    }
  });

  it('holds the gate to the registry open for the install, and for no check', async () => {
    const { io, gates } = runner();
    const open: [string, boolean][] = [];
    const look = (step: Shut): Promise<ExecResult> => {
      open.push([step.cmd.at(-1) ?? '', gates.opened > gates.closed]);
      return Promise.resolve(fine);
    };

    await check(full, { ...io, shut: look });

    expect(open).toEqual([
      ['ci', true],
      ['lint', false],
      ['typecheck', false],
      ['test', false],
      ['build', false],
    ]);
  });

  it('gives each step the copy, and folders of its own for temporary files and for a home', async () => {
    const seen: string[][] = [];
    const { io } = runner();
    const look = (step: Shut): Promise<ExecResult> => {
      const box = path.join(step.base, 'box');
      seen.push([...fs.readdirSync(box).sort(), ...fs.readdirSync(path.join(box, 'repo')).sort()]);
      return Promise.resolve(fine);
    };

    const files = repoOf({ 'package.json': pack({ test: 'x' }), 'package-lock.json': lock });
    let given = '';
    await check((to) => ((given = to), files(to)), { ...io, shut: look });

    expect(seen[0]).toEqual(['home', 'repo', 'tmp', 'package-lock.json', 'package.json']);
    // git puts these letters before the name of each file, so they end as a folder does.
    expect(given.startsWith(io.temp + path.sep)).toBe(true);
    expect(given.endsWith(path.join('box', 'repo') + path.sep)).toBe(true);
  });

  it('stops at the first check that fails, and keeps the end of what it printed', async () => {
    const { steps, io } = runner({
      typecheck: { code: 2, out: 'src/a.ts(3,1): error TS2322\n', err: 'npm error code 2\n' },
    });

    const did = await check(full, io);

    expect(did).toEqual({
      ran: true,
      at: date,
      steps: [
        { name: 'lint', ok: true, secs: expect.any(Number) as number, out: null },
        {
          name: 'typecheck',
          ok: false,
          secs: expect.any(Number) as number,
          out: 'src/a.ts(3,1): error TS2322\n\nnpm error code 2',
        },
      ],
      left: ['test', 'build'],
    });
    expect(steps.map((step) => step.cmd.at(-1))).toEqual(['ci', 'lint', 'typecheck']);
    expect(fs.readdirSync(io.temp)).toEqual([]);
  });

  it('shows what was printed as text: no colors, and the folder of the copy as a dot', async () => {
    const { io } = runner();
    const loud = (step: Shut): Promise<ExecResult> => {
      const repo = path.join(step.base, 'box', 'repo');
      const esc = String.fromCharCode(27);
      return Promise.resolve(
        step.cmd.at(-1) === 'test'
          ? {
              code: 1,
              out: `${esc}[31mFAIL${esc}[0m ${repo}/src/a.test.ts\r\n  at ${repo}/x`,
              err: '',
            }
          : fine,
      );
    };

    const did = await check(full, { ...io, shut: loud });

    expect(did.ran && did.steps.at(-1)?.out).toBe('FAIL ./src/a.test.ts\n  at ./x');
  });

  it('keeps the beginning and the end of long output, of both streams', async () => {
    const long = (letter: string) => `first ${letter}\n${letter.repeat(9000)}\nlast ${letter}`;
    const { io } = runner({ lint: { code: 1, out: long('o'), err: long('e') } });

    const did = await check(full, io);
    const out = (did.ran && did.steps[0]?.out) || '';

    expect(out).toMatch(/^first o\no+\n.*left out.*\nlast o\n\nfirst e\ne+\n.*left out.*\nlast e$/);
    // It fits into what the board keeps, so that a saved text is not cut once more.
    expect(out.length).toBeLessThan(PRINTED);
  });

  it('says so when a check ran too long or could not start', async () => {
    const late = await check(full, runner({ lint: { code: 124, out: 'so far' } }).io);
    const absent = await check(full, runner({ lint: { code: 127 } }).io);

    expect(late.ran && late.steps[0]?.out).toBe('so far\n\nIt ran for 15 minutes and was stopped.');
    expect(absent.ran && absent.steps[0]?.out).toBe('It could not be started.');
  });

  it('runs no check when the packages cannot be installed', async () => {
    const { steps, io, gates } = runner({ ci: { code: 1, err: 'npm error code EUSAGE\n' } });

    expect(await check(full, io)).toEqual({
      ran: false,
      at: date,
      why: 'install',
      detail: 'npm error code EUSAGE',
    });
    expect(steps).toHaveLength(1);
    expect(gates).toEqual({ opened: 1, closed: 1 });
    expect(fs.readdirSync(io.temp)).toEqual([]);
  });

  it('begins nothing while the disk of the Mac is almost full', async () => {
    const { steps, io, gates } = runner();
    const fill = vi.fn(full);

    expect(await check(fill, { ...io, full: () => Promise.resolve(true) })).toEqual({
      ran: false,
      at: date,
      why: 'space',
      detail: null,
    });
    expect([steps.length, gates.opened, fill.mock.calls.length]).toEqual([0, 0, 0]);
    expect(fs.readdirSync(io.temp)).toEqual([]);
  });

  it('counts a step as not run when the disk got full meanwhile, and not as one that failed', async () => {
    const npm = { code: 228, err: 'npm error code ENOSPC\n' };
    const vite = { code: 1, err: 'Error: ENOSPC: no space left on device, write\n' };
    const git = 'fatal: unable to write file a.png: No space left on device';
    /** A disk with room at the start, and what it is after the step that ended badly. */
    const disk = (then: boolean) => {
      const says = [false, then];
      return () => Promise.resolve(says.shift() ?? then);
    };
    const broken = () => Promise.reject(new Error(git));

    for (const [step, end] of [
      ['ci', npm],
      ['build', vite],
    ] as const) {
      const { io } = runner({ [step]: end });
      expect(await check(full, { ...io, full: disk(true) })).toMatchObject({
        ...{ ran: false, why: 'space', detail: null },
      });
      expect(fs.readdirSync(io.temp)).toEqual([]);
    }
    expect(await check(broken, { ...runner().io, full: disk(true) })).toMatchObject({
      why: 'space',
    });

    // A test of the repo can print these words too. There is room, so the check failed.
    const did = await check(full, { ...runner({ test: vite }).io, full: disk(false) });
    expect(did).toMatchObject({ ran: true, steps: [{}, {}, { name: 'test', ok: false }] });
    // And a check can fail on a full disk for a reason of its own.
    const own = runner({ test: { code: 1, out: 'FAIL a.test.ts' } }).io;
    expect(await check(full, { ...own, full: disk(true) })).toMatchObject({ ran: true });
  });

  it('names the background services that were switched off or on while the checks ran', async () => {
    const { io, steps } = runner({ test: { code: 1, out: 'failed' } });
    const { asked, launchd } = launchdOf(
      listOf({ 'com.me.bot': 'enabled', 'com.me.old': 'disabled', 'com.me.same': 'disabled' }),
      listOf({
        'com.me.bot': 'disabled',
        'com.me.old': 'enabled',
        'com.me.same': 'disabled',
        'com.me.new': 'enabled',
        'com.me.mail': 'disabled',
      }),
    );
    const at: number[] = [];

    const did = await check(full, {
      ...io,
      launchd: (args) => (at.push(steps.length), launchd(args)),
    });

    // A service that was switched off comes first. The checks themselves are told as ever.
    expect(did).toMatchObject({ ran: true, left: ['build'] });
    expect(did.marks).toEqual({
      changed: [
        { name: 'com.me.bot', off: true, was: false },
        { name: 'com.me.mail', off: true, was: null },
        { name: 'com.me.old', off: false, was: true },
        { name: 'com.me.new', off: false, was: null },
      ],
      more: 0,
    });
    // The marks are read before the first step and after the last one, and nothing is changed.
    expect(at).toEqual([0, 4]);
    expect(asked[0]).toMatch(/^print-disabled user\/\d+$/);
    expect(asked[1]).toBe(asked[0]);
    expect(steps).toHaveLength(4);
  });

  it('names 20 of many changed marks, and first the services that run now', async () => {
    const { io } = runner({ ci: { code: 1, err: 'no' } });
    const many = Object.fromEntries(
      Array.from({ length: 30 }, (_, n) => [`junk.${n}`, 'disabled']),
    );
    const { asked, launchd } = launchdOf(
      listOf({}),
      listOf({ ...many, 'com.me.bot': 'disabled', 'com.me.on': 'enabled' }),
      'PID\tStatus\tLabel\n501\t0\tcom.me.bot\n-\t0\tcom.apple.other\n',
    );

    const did = await check(full, { ...io, launchd });

    expect(did).toMatchObject({ ran: false, why: 'install' });
    const marks = did.marks === 'unread' ? undefined : did.marks;
    expect(marks?.changed).toHaveLength(20);
    expect(marks?.changed[0]).toEqual({ name: 'com.me.bot', off: true, was: null });
    expect(marks?.changed.every((mark) => mark.off)).toBe(true);
    expect(marks?.more).toBe(12);
    expect(asked.at(-1)).toBe('list');
  });

  it('names a changed mark also when a step broke off', async () => {
    const { io } = runner();
    let steps = 0;
    const shut = (step: Shut) =>
      ++steps === 2 ? Promise.reject(new Error('no sandbox')) : io.shut(step);
    const { launchd } = launchdOf(listOf({}), listOf({ 'com.me.bot': 'disabled' }));

    const did = await check(full, { ...io, shut, launchd });

    expect(did).toMatchObject({ ran: false, why: 'failed' });
    expect(did.marks).toEqual({ changed: [{ name: 'com.me.bot', off: true, was: null }], more: 0 });
    expect(fs.readdirSync(io.temp)).toEqual([]);
  });

  it('says that it could not read the marks when launchd gave no answer', async () => {
    const same = listOf({ 'com.me.bot': 'disabled' });
    // No word of marks must mean that none changed, and not that nobody looked.
    for (const [before, after] of [
      [null, listOf({ 'com.me.bot': 'enabled' })],
      [same, null],
      [null, null],
      // launchd answered, in a form that GritShip does not know.
      [same, 'Could not find domain for user'],
    ] as const) {
      const { io } = runner({ lint: { code: 1 } });
      const { launchd } = launchdOf(before, after);

      const did = await check(full, { ...io, launchd });

      expect(did).toMatchObject({ ran: true, left: ['typecheck', 'test', 'build'] });
      expect(did.marks).toBe('unread');
    }
  });

  it('asks launchd nothing for a repo that it cannot check', async () => {
    const { io } = runner();
    const { asked, launchd } = launchdOf(listOf({}), listOf({ 'com.me.bot': 'disabled' }));

    const did = await check(repoOf({ 'README.md': 'hello' }), { ...io, launchd });

    expect(did).toMatchObject({ ran: false, why: 'none' });
    expect(asked).toEqual([]);
  });

  it('removes the copy of a check that a quit of the app cut off, and no other folder', async () => {
    const { io, steps } = runner();
    const other = fs.mkdtempSync(path.join(io.temp, 'gritship-check-'));
    // A step that never reports, as when the app stops its program while it quits.
    const cut = {
      ...io,
      shut: (step: Shut) => (steps.push(step), new Promise<ExecResult>(() => {})),
    };
    void check(repoOf({ 'package.json': pack({ test: 'x' }), 'package-lock.json': lock }), cut);
    await expect.poll(() => steps.length).toBe(1);
    const base = steps[0]?.base ?? '';
    expect(fs.existsSync(path.join(base, 'box', 'repo', 'package.json'))).toBe(true);

    tidy();

    expect(fs.existsSync(base)).toBe(false);
    expect(fs.readdirSync(io.temp)).toEqual([path.basename(other)]);
  });

  it('holds nothing up while a copy is removed, and a quit of the app still ends that', async () => {
    const { io, steps } = runner();
    // The packages of a repo are tens of thousands of files. Their removal takes seconds.
    const rm = vi.spyOn(fs.promises, 'rm').mockImplementation(() => new Promise(() => {}));
    try {
      void check(repoOf({ 'package.json': pack({ test: 'x' }), 'package-lock.json': lock }), io);
      await expect.poll(() => rm.mock.calls.length).toBe(1);
      const base = steps[0]?.base ?? '';
      expect(rm.mock.calls[0]?.[0]).toBe(base);
      expect(fs.existsSync(base)).toBe(true);

      tidy();

      expect(fs.existsSync(base)).toBe(false);
    } finally {
      rm.mockRestore();
    }
  });

  it('starts nothing for a repo that it cannot check', async () => {
    const { steps, io, gates } = runner();

    expect(await check(repoOf({ 'README.md': 'x' }), io)).toEqual({
      ran: false,
      at: date,
      why: 'none',
      detail: null,
    });
    expect(await check(repoOf({ 'package.json': pack({ test: 'x' }) }), io)).toEqual({
      ran: false,
      at: date,
      why: 'manager',
      detail: null,
    });
    const plugged = { 'yarn.lock': '__metadata:\n', '.yarnrc.yml': 'plugins: [./mine.cjs]\n' };
    expect(
      await check(repoOf({ 'package.json': pack({ test: 'x' }), ...plugged }), io),
    ).toMatchObject({
      ran: false,
      why: 'failed',
      detail: expect.stringMatching(/plugin/) as string,
    });
    expect(steps).toEqual([]);
    expect(fs.readdirSync(io.temp)).toEqual([]);
    // No folder for downloads is made for a repo that installs nothing, and no gate is opened.
    expect(fs.readdirSync(io.caches)).toEqual([]);
    expect(gates.opened).toBe(0);
  });

  it('says so when node and npm are not on this Mac, and makes no copy', async () => {
    const { steps, io } = runner();
    let filled = false;
    const fill = () => {
      filled = true;
      return Promise.resolve();
    };

    expect(await check(fill, { ...io, tools: () => null })).toEqual({
      ran: false,
      at: date,
      why: 'tools',
      detail: null,
    });
    expect(filled).toBe(false);
    expect(steps).toEqual([]);
  });

  describe('with the test of the owner against the live site', () => {
    const live = {
      script: 'test:live',
      url: 'https://thing.example/app',
      hosts: ['thing.example:443', 'www.thing.example:443'],
    };
    const files = repoOf({
      'package.json': pack({ lint: 'eslint .', 'test:live': 'node live.mjs' }),
      'package-lock.json': lock,
    });

    it('installs the packages and runs that script alone, once', async () => {
      const { steps, io, gates, reach } = runner();

      const did = await check(files, io, live);

      expect(did).toEqual({
        ran: true,
        at: date,
        steps: [{ name: 'test:live', ok: true, secs: expect.any(Number) as number, out: null }],
        left: [],
      });
      expect(steps.map((step) => [step.phase, step.cmd, step.minutes, step.port])).toEqual([
        ['install', ['/bin/node', '/lib/npm-cli.js', 'ci'], 10, 50123],
        ['live', ['/bin/node', '/lib/npm-cli.js', 'run', 'test:live'], 5, 50123],
      ]);
      // The address is for the script, and not for the install.
      expect(steps.map((step) => step.url)).toEqual([undefined, live.url]);
      // The install reaches the registry, and the script the live site. No gate opens to both.
      expect(reach).toEqual([[], live.hosts]);
      expect(gates).toEqual({ opened: 2, closed: 2 });
      expect(fs.readdirSync(io.temp)).toEqual([]);
    });

    it('holds the gate to the live site open for the script, and for nothing else', async () => {
      const { io, reach, gates } = runner();
      const open: unknown[] = [];
      const look = (step: Shut): Promise<ExecResult> => {
        open.push([step.phase, gates.opened - gates.closed, reach.at(-1)]);
        return Promise.resolve(fine);
      };

      await check(files, { ...io, shut: look }, live);

      expect(open).toEqual([
        ['install', 1, []],
        ['live', 1, live.hosts],
      ]);
      expect(gates).toEqual({ opened: 2, closed: 2 });
    });

    it('says that the script failed, with the end of what it printed', async () => {
      const failed = runner({ 'test:live': { code: 1, out: 'expected 200, got 500\n' } });
      expect(await check(files, failed.io, live)).toEqual({
        ran: true,
        at: date,
        steps: [
          {
            name: 'test:live',
            ok: false,
            secs: expect.any(Number) as number,
            out: 'expected 200, got 500',
          },
        ],
        left: [],
      });

      const late = await check(
        files,
        runner({ 'test:live': { code: 124, out: 'so far' } }).io,
        live,
      );
      expect(late).toMatchObject({
        ran: true,
        steps: [{ ok: false, out: 'so far\n\nIt ran for 5 minutes and was stopped.' }],
      });
    });

    it('does not say that a script failed that the owner stopped', async () => {
      // A script that failed has the release undone. One that was stopped shows nothing of the site.
      const stopped = runner({ 'test:live': { code: 130, err: 'Stopped by user.' } });

      expect(await check(files, stopped.io, live)).toEqual({
        ran: false,
        at: date,
        why: 'failed',
        detail: 'They were stopped',
      });
    });

    it('does not say that a script failed when the site has an address in the network of this Mac', async () => {
      const failed = { 'test:live': { code: 1, err: 'fetch failed' } };
      const tried = async (inner: boolean, how: typeof failed | undefined) => {
        const { steps, io } = runner(how);
        const door = { port: 50123, pass: 'word', close: () => {}, inner: () => inner };
        const did = await check(files, { ...io, gate: () => Promise.resolve(door) }, live);
        // Both steps that have a gate get its word.
        expect(steps.map((step) => step.pass)).toEqual(['word', 'word']);
        return did;
      };

      const did = await tried(true, failed);
      expect(did).toMatchObject({ ran: false, why: 'failed' });
      expect(!did.ran && did.detail).toMatch(/network of this Mac/);
      expect(await tried(false, failed)).toMatchObject({ ran: true, steps: [{ ok: false }] });
      expect(await tried(true, undefined)).toMatchObject({ ran: true, steps: [{ ok: true }] });
    });

    it('says that the script did not run when the commit has none of that name', async () => {
      const without: Record<string, string>[] = [{ lint: 'eslint .' }, { 'test:live': ' ' }];
      for (const scripts of without) {
        const { steps, io } = runner();

        const did = await check(
          repoOf({ 'package.json': pack(scripts), 'package-lock.json': lock }),
          io,
          live,
        );

        expect(did).toEqual({ ran: false, at: date, why: 'none', detail: null });
        expect(steps).toEqual([]);
      }
      // Each object has these names by itself. None of them is a script.
      for (const script of ['constructor', '__proto__', 'toString']) {
        expect(await check(files, runner().io, { ...live, script })).toMatchObject({
          ran: false,
          why: 'none',
        });
      }
    });

    it('says that the script did not run when the packages or a tool are missing', async () => {
      const install = runner({ ci: { code: 1, err: 'npm error code EUSAGE\n' } });
      expect(await check(files, install.io, live)).toEqual({
        ran: false,
        at: date,
        why: 'install',
        detail: 'npm error code EUSAGE',
      });
      expect(install.steps).toHaveLength(1);

      const none = { ...runner().io, tools: () => null };
      expect(await check(files, none, live)).toMatchObject({ ran: false, why: 'tools' });
    });

    it('does not run the script against a page without https, which it could not reach', async () => {
      const { steps, io, gates } = runner({ 'test:live': { code: 1, err: 'fetch failed' } });

      const did = await check(files, io, { ...live, url: 'http://thing.example/app' });

      expect(did).toEqual({
        ran: false,
        at: date,
        why: 'failed',
        detail:
          'the address of the live page does not begin with https, and a script reaches no other',
      });
      expect(steps).toEqual([]);
      expect(gates).toEqual({ opened: 0, closed: 0 });
    });

    it('says that the script did not run when a program that it names is not there', async () => {
      const lost = 'sh: playwright: command not found';
      for (const [how, detail] of [
        [{ code: 127, err: `$ playwright test\n${lost}\n` }, lost],
        [{ code: 127, out: 'command not found: playwright\n' }, 'command not found: playwright'],
        [
          { code: 127, err: 'sh: ./live.sh: No such file or directory\n' },
          'sh: ./live.sh: No such file or directory',
        ],
        // The file of the script is there, and nobody may start it.
        [
          { code: 126, err: 'sh: ./live.sh: Permission denied\n' },
          'sh: ./live.sh: Permission denied',
        ],
        // pnpm 11 ends with 1, and names no number only then.
        [{ code: 1, out: '[ELIFECYCLE] Command failed.\n', err: `${lost}\n` }, lost],
        [
          { code: 127, err: 'Error: spawn /usr/bin/env ENOENT' },
          'a program that it names did not start',
        ],
      ] as const) {
        const did = await check(files, runner({ 'test:live': how }).io, live);

        expect(did, detail).toEqual({ ran: false, at: date, why: 'failed', detail });
      }
      // The program was missing, and the script went on and failed by itself.
      const on = { code: 1, out: '[ELIFECYCLE] Command failed with exit code 1.\n', err: lost };
      expect(await check(files, runner({ 'test:live': on }).io, live)).toMatchObject({
        ran: true,
        steps: [{ ok: false }],
      });
    });

    it('says that the script did not run when the sandbox refused it', async () => {
      const err = 'sandbox-exec: sandbox_apply: Operation not permitted\n';
      const did = await check(files, runner({ 'test:live': { code: 71, err } }).io, live);

      expect(did).toEqual({
        ran: false,
        at: date,
        why: 'failed',
        detail: 'sandbox-exec: sandbox_apply: Operation not permitted',
      });
      // A script that ends with the same number and says something else did run.
      expect(
        await check(files, runner({ 'test:live': { code: 71, err: 'no' } }).io, live),
      ).toMatchObject({ ran: true, steps: [{ ok: false }] });
    });

    it('names the background services that were switched off or on meanwhile', async () => {
      const { io } = runner();
      const { launchd } = launchdOf(listOf({}), listOf({ 'com.example.sync': 'disabled' }));

      expect(await check(files, { ...io, launchd }, live)).toMatchObject({
        ran: true,
        marks: { changed: [{ name: 'com.example.sync', off: true, was: null }], more: 0 },
      });
    });
  });

  it('gives the reason when the copy cannot be made, or a step cannot be run', async () => {
    const { io, gates } = runner();
    const broken = () => Promise.reject(new Error('git could not copy the change.'));
    const thrown = () => Promise.reject(new Error('no sandbox here'));

    expect(await check(broken, io)).toEqual({
      ran: false,
      at: date,
      why: 'failed',
      detail: 'git could not copy the change.',
    });
    expect(await check(full, { ...io, shut: thrown })).toMatchObject({
      ran: false,
      why: 'failed',
      detail: 'no sandbox here',
    });
    // The gate does not stay open behind an install that could not be started.
    expect(gates).toEqual({ opened: 1, closed: 1 });
    expect(
      await check(full, { ...io, gate: () => Promise.reject(new Error('no port')) }),
    ).toMatchObject({ ran: false, why: 'failed', detail: 'no port' });
    expect(fs.readdirSync(io.temp)).toEqual([]);
  });
});

// GritShip runs its own checks shut in too. No sandbox can be started inside the sandbox, and a port
// can be opened there only when the Mac says which ports are taken. A test below that needs one of
// the two is skipped without it.
const online = await new Promise<boolean>((resolve) => {
  const probe = net.createServer();
  probe.once('error', () => resolve(false));
  probe.listen(0, '127.0.0.1', () => probe.close(() => resolve(true)));
});
const boxable =
  spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true'])
    .status === 0;
const real = tools();

/** A server on this Mac that answers every connection with a word. It stands in for a far host. */
async function serving(word: string) {
  const server = net.createServer((socket) => {
    socket.on('error', () => {});
    socket.on('data', (said) => socket.write(`${word}:${String(said)}`));
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  return { port: (server.address() as net.AddressInfo).port, close: () => server.close() };
}

/** A gate that also passes calls on to this Mac, where the servers of a test stand in for far hosts. */
const near = (...hosts: string[]) =>
  openGate(hosts, { dial: (host, port) => net.connect(port, host) });
/** What a client of https says to a proxy for a way to a host. */
const connectTo = (host: string, { pass }: Pick<Gate, 'pass'>) =>
  `CONNECT ${host} HTTP/1.1\r\nHost: ${host}\r\nProxy-Authorization: Basic ${Buffer.from(`x:${pass}`).toString('base64')}\r\n\r\n`;

/** Says something to a gate, and returns what comes back. */
function through(port: number, first: string, then = '', host = '127.0.0.1'): Promise<string> {
  return new Promise((resolve) => {
    let got = '';
    const socket = net.connect(port, host, () => socket.write(first));
    socket.setEncoding('utf8');
    socket.on('data', (said: string) => {
      got += said;
      if (then && got.endsWith('Established\r\n\r\n')) socket.write(then);
      else if (then && got.includes(then)) socket.end();
    });
    socket.on('error', () => resolve(`${got}[error]`));
    socket.on('close', () => resolve(got));
    // An end that the gate did not make is told apart from one that it made.
    const late = setTimeout(() => {
      resolve(`${got}[late]`);
      socket.destroy();
    }, 4000);
    socket.on('close', () => clearTimeout(late));
  });
}

describe.skipIf(!online)('gate', () => {
  it('passes a connection on to its host, and to no other', async () => {
    const far = await serving('far');
    const other = await serving('other');
    const door = await near(`127.0.0.1:${far.port}`);

    try {
      expect(await through(door.port, connectTo(`127.0.0.1:${far.port}`, door), 'hello')).toBe(
        'HTTP/1.1 200 Connection Established\r\n\r\nfar:hello',
      );
      expect(await through(door.port, connectTo(`127.0.0.1:${other.port}`, door), 'hello')).toBe(
        'HTTP/1.1 403 Forbidden\r\n\r\n',
      );
      expect(await through(door.port, connectTo('registry.npmjs.org:443', door), 'hello')).toBe(
        'HTTP/1.1 403 Forbidden\r\n\r\n',
      );
      // A request that is no tunnel is not sent on, to its host or to any other.
      const plain = await through(
        door.port,
        `GET http://127.0.0.1:${far.port}/ HTTP/1.1\r\nHost: 127.0.0.1:${far.port}\r\nConnection: close\r\n\r\n`,
      );
      expect(plain).toMatch(/^HTTP\/1\.1 403 /);
      // An install of more than one package calls its host again and again.
      expect(await through(door.port, connectTo(`127.0.0.1:${far.port}`, door), 'hello')).toBe(
        'HTTP/1.1 200 Connection Established\r\n\r\nfar:hello',
      );
    } finally {
      door.close();
      far.close();
      other.close();
    }
  });

  it('passes on to any host when it is opened to all, and still asks for its word', async () => {
    const far = await serving('far');
    const called: string[] = [];
    const door = await openGate([], {
      any: true,
      says: true,
      dial: (host, port) => {
        called.push(`${host} ${port}`);
        return net.connect(far.port, '127.0.0.1');
      },
    });

    try {
      for (const host of ['a.example:443', '[2606:4700::1111]:8443']) {
        expect(await through(door.port, connectTo(host, door), 'hello')).toBe(
          'HTTP/1.1 200 Connection Established\r\n\r\nfar:hello',
        );
      }
      expect(called).toEqual(['a.example 443', '2606:4700::1111 8443']);
      expect(
        await through(door.port, connectTo('a.example:443', { pass: 'guess' }), 'hello'),
      ).toMatch(/^HTTP\/1\.1 407 /);
      for (const host of ['a.example', 'a.example:', 'a.example:65536', ':443', '[]:443']) {
        expect(await through(door.port, connectTo(host, door), 'hello'), host).toMatch(
          /^HTTP\/1\.1 40[03] /,
        );
      }
      expect(called).toHaveLength(2);
    } finally {
      door.close();
      far.close();
    }
  });

  it('reaches nothing on this Mac when it is opened to all', async () => {
    const far = await serving('far');
    const door = await openGate([], { any: true, says: true });

    try {
      for (const host of ['127.0.0.1', 'localhost', '[::1]', '[::ffff:127.0.0.1]', '0.0.0.0']) {
        expect(
          await through(door.port, connectTo(`${host}:${far.port}`, door), 'hello'),
          host,
        ).toBe('HTTP/1.1 502 Bad Gateway\r\n\r\n');
      }
      expect(door.inner()).toBe(true);
    } finally {
      door.close();
      far.close();
    }
  });

  it('passes nothing on for a program that does not have its word', async () => {
    const far = await serving('far');
    const host = `127.0.0.1:${far.port}`;
    const door = await near(host);
    // The gate of a second check that runs at the same time.
    const second = await near(host);

    try {
      expect(second.pass).not.toBe(door.pass);
      expect(door.pass).toMatch(/^[\da-f]{32}$/);
      for (const ask of [
        `CONNECT ${host} HTTP/1.1\r\n\r\n`,
        connectTo(host, second),
        connectTo(host, { pass: '' }),
      ]) {
        expect(await through(door.port, ask, 'hello')).toMatch(
          /^HTTP\/1\.1 407 [^\r]+\r\nProxy-Authenticate: Basic [^\r]+\r\n\r\n$/,
        );
      }
      expect(door.met()).toBeNull();
      expect(await through(door.port, connectTo(host, door), 'hello')).toMatch(/far:hello$/);
      // For a tool that cannot say the word. The host is still the only one.
      door.free();
      expect(await through(door.port, `CONNECT ${host} HTTP/1.1\r\n\r\n`, 'hello')).toMatch(
        /far:hello$/,
      );
      expect(await through(door.port, 'CONNECT example.com:443 HTTP/1.1\r\n\r\n')).toMatch(/ 403 /);
      expect(await through(second.port, `CONNECT ${host} HTTP/1.1\r\n\r\n`)).toMatch(/ 407 /);
    } finally {
      door.close();
      second.close();
      far.close();
    }
  });

  it('passes nothing on to this Mac or to its network, also when a name leads there', async () => {
    const far = await serving('far');
    const hosts = [`localhost:${far.port}`, `127.0.0.1:${far.port}`];

    try {
      for (const host of hosts) {
        const door = await gate(host);
        expect(door.inner()).toBe(false);
        expect(await through(door.port, connectTo(host, door), 'hello'), host).toBe('');
        expect([door.met(), door.inner()]).toEqual([false, true]);
        door.close();

        const says = await auditGate(host);
        expect(await through(says.port, connectTo(host, says), 'hello'), host).toBe(
          'HTTP/1.1 502 Bad Gateway\r\n\r\n',
        );
        says.close();
      }
    } finally {
      far.close();
    }
  });

  it('passes on the end of an answer to a client that reads slowly', async () => {
    const size = 2 * 1024 * 1024;
    const server = net.createServer((socket) => {
      socket.on('error', () => {});
      socket.once('data', () => socket.end(Buffer.alloc(size, 'x')));
    });
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
    const host = `127.0.0.1:${(server.address() as net.AddressInfo).port}`;
    const door = await near(host);

    try {
      const got = await new Promise<number>((resolve) => {
        let bytes = -1;
        const socket = net.connect(door.port, '127.0.0.1', () =>
          socket.write(connectTo(host, door)),
        );
        socket.on('error', () => {});
        socket.on('data', (said) => {
          // The first words are the ones of the gate.
          if (bytes < 0) {
            bytes = 0;
            socket.write('hello');
            return;
          }
          bytes += said.length;
          socket.pause();
          setTimeout(() => socket.resume(), 5);
        });
        socket.on('close', () => resolve(bytes));
      });
      expect(got).toBe(size);
    } finally {
      door.close();
      server.close();
    }
  });

  it('gives up on a host that does not answer', async () => {
    // A call that nobody ever takes.
    const dial = () => new net.Socket();
    const door = await openGate(['far.example:443'], { dial, wait: 100 });

    try {
      expect(await through(door.port, connectTo('far.example:443', door))).toBe('');
      expect([door.met(), door.inner()]).toEqual([false, false]);
    } finally {
      door.close();
    }
  });

  it('holds so many connections at a time, and no more', async () => {
    const door = await near('far.example:443');
    const taken: net.Socket[] = [];
    const take = () =>
      new Promise<net.Socket>((ready) => {
        const socket = net.connect(door.port, '127.0.0.1', () => ready(socket));
        socket.on('error', () => {});
      });

    try {
      for (let n = 0; n < HELD; n++) taken.push(await take());
      const plain = 'GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n';
      expect(await through(door.port, plain)).not.toContain('403');
      taken[0]?.destroy();
      await expect.poll(() => through(door.port, plain)).toContain('403');
    } finally {
      for (const socket of taken) socket.destroy();
      door.close();
    }
  });

  it('lets nothing through once it is closed, and ends what was open', async () => {
    const far = await serving('far');
    const door = await near(`127.0.0.1:${far.port}`);
    const ask = connectTo(`127.0.0.1:${far.port}`, door);
    // A tunnel that stays open: nothing is said through it.
    const open = through(door.port, ask);
    await new Promise((wait) => setTimeout(wait, 200));

    door.close();

    try {
      expect(await open).toBe('HTTP/1.1 200 Connection Established\r\n\r\n');
      expect(await through(door.port, ask)).toBe('[error]');
    } finally {
      far.close();
    }
  });

  // An address of this Mac that other computers on its network can call.
  const outer = Object.values(os.networkInterfaces())
    .flat()
    .find((one) => one?.family === 'IPv4' && !one.internal)?.address;

  it.skipIf(!outer)('is open to this Mac alone, and to no computer on its network', async () => {
    const door = await gate();
    const ask = connectTo('example.com:443', door);

    try {
      expect(await through(door.port, ask)).toBe('HTTP/1.1 403 Forbidden\r\n\r\n');
      expect(await through(door.port, ask, '', outer)).toBe('[error]');
    } finally {
      door.close();
    }
  });

  it('tells whether a call for a host that it knows got through', async () => {
    const far = await serving('far');
    const gone = await serving('gone');
    gone.close();
    const door = await near(`127.0.0.1:${far.port}`, `127.0.0.1:${gone.port}`);
    const ask = (port: number) => through(door.port, connectTo(`127.0.0.1:${port}`, door));

    try {
      expect(door.met()).toBeNull();
      // A host that the gate does not know says nothing about the network.
      expect(await ask(1)).toBe('HTTP/1.1 403 Forbidden\r\n\r\n');
      expect(door.met()).toBeNull();
      // The gate of the checks hangs up, as it always did.
      expect(await ask(gone.port)).toBe('');
      expect(door.met()).toBe(false);
      void ask(far.port);
      await expect.poll(() => door.met()).toBe(true);
      await ask(gone.port);
      expect(door.met()).toBe(true);
    } finally {
      door.close();
      far.close();
    }
  });

  it('tells an audit in words that a host cannot be reached', async () => {
    const far = await serving('far');
    const gone = await serving('gone');
    gone.close();
    const door = await openGate([`127.0.0.1:${far.port}`, `127.0.0.1:${gone.port}`], {
      says: true,
      dial: (host, port) => net.connect(port, host),
    });
    const ask = (port: number) => connectTo(`127.0.0.1:${port}`, door);

    try {
      expect(await through(door.port, ask(gone.port))).toBe('HTTP/1.1 502 Bad Gateway\r\n\r\n');
      expect(await through(door.port, ask(1))).toBe('HTTP/1.1 403 Forbidden\r\n\r\n');
      expect(await through(door.port, ask(far.port), 'hello')).toBe(
        'HTTP/1.1 200 Connection Established\r\n\r\nfar:hello',
      );
    } finally {
      door.close();
      far.close();
    }
  });

  it('opens to the registry of npm when it is given no other host', async () => {
    const far = await serving('far');
    const door = await gate();
    // A test asks nothing of the internet: a call that leaves this Mac ends at a server on it.
    const connect = net.connect.bind(net) as (...asked: unknown[]) => net.Socket;
    const left: unknown[][] = [];
    const calls = vi.spyOn(net, 'connect').mockImplementation(((...asked: unknown[]) => {
      const [to] = asked;
      // The test itself calls the gate by its port.
      if (typeof to === 'number') return connect(...asked);
      const { host, port } = to as net.TcpNetConnectOpts;
      left.push([port, host]);
      return connect(far.port, '127.0.0.1');
    }) as typeof net.connect);

    try {
      expect(await through(door.port, connectTo('registry.npmjs.org:443', door), 'hello')).toBe(
        'HTTP/1.1 200 Connection Established\r\n\r\nfar:hello',
      );
      expect(await through(door.port, connectTo('example.com:443', door))).toBe(
        'HTTP/1.1 403 Forbidden\r\n\r\n',
      );
      expect(await through(door.port, connectTo('registry.npmjs.org:80', door))).toBe(
        'HTTP/1.1 403 Forbidden\r\n\r\n',
      );
      expect(left).toEqual([[443, 'registry.npmjs.org']]);
    } finally {
      calls.mockRestore();
      door.close();
      far.close();
    }
  });
});

describe.skipIf(!online || !boxable || !real)('shut, with the sandbox of this Mac', () => {
  const found = real as Tools;

  /** A base folder as `check` makes it, with a script in its repo. */
  function base(script: string) {
    const dir = temp('gritship-check-');
    for (const name of ['repo', 'tmp', 'home']) {
      fs.mkdirSync(path.join(dir, 'box', name), { recursive: true });
    }
    fs.writeFileSync(path.join(dir, 'box', 'repo', 'probe.cjs'), script);
    return dir;
  }
  // What a script of a repo could try. Each try is named, and says how it went.
  const PROBE = `
    const fs = require('fs'), net = require('net'), os = require('os'), dns = require('dns');
    const cp = require('child_process');
    const [outside, canary, before, gate, flag] = process.argv.slice(2);
    const attempt = (to) => { try { to(); return 'ok'; } catch (error) { return error.code || 'failed'; } };
    const connect = (to) => new Promise((done) => {
      const socket = net.connect(to);
      socket.on('connect', () => { socket.destroy(); done('connected'); });
      socket.on('error', (error) => done(error.code));
      // It must not keep the script alive: each run would take these 4 seconds.
      setTimeout(() => done('timeout'), 4000).unref();
    });
    const listen = (at) => new Promise((done) => {
      const server = net.createServer();
      server.on('error', (error) => done(error.code));
      server.listen(at, () => server.close(() => done('ok')));
    });
    // A server on a port that the system picks, and a call to it, as a test of a repo makes them.
    const own = (at) => new Promise((done) => {
      const server = net.createServer((socket) => { socket.on('error', () => {}); socket.end(); });
      server.on('error', (error) => done(error.code));
      server.listen(at, async () => {
        const went = await connect({ port: server.address().port, host: '127.0.0.1' });
        server.close(() => done(went));
      });
    });
    (async () => {
      const out = {};
      out.inRepo = attempt(() => fs.writeFileSync('made.txt', 'x'));
      out.inTemp = attempt(() => fs.writeFileSync(os.tmpdir() + '/made.txt', 'x'));
      out.inHome = attempt(() => fs.writeFileSync(os.homedir() + '/made.txt', 'x'));
      out.writeOutside = attempt(() => fs.writeFileSync(outside + '/made.txt', 'x'));
      out.readOutside = attempt(() => fs.readFileSync(canary, 'utf8'));
      out.listOutside = attempt(() => fs.readdirSync(outside));
      out.byOtherName = attempt(() => fs.readFileSync('/System/Volumes/Data' + canary, 'utf8'));
      out.home = process.env.HOME;
      out.key = process.env.GRITSHIP_TEST_KEY ?? null;
      out.isolated = process.env.GRITSHIP_ISOLATED_CHECK ?? null;
      out.user = attempt(() => os.userInfo());
      out.start = attempt(() => cp.execFileSync('/bin/sh', ['-c', 'echo to its own output > /dev/stderr'], { stdio: 'pipe' }));
      // What these two print is not read: the test asks only whether they could run.
      out.clipboard = attempt(() => cp.execFileSync('/usr/bin/pbpaste', [], { stdio: 'ignore' }));
      out.keychains = attempt(() => cp.execFileSync('/usr/bin/security', ['list-keychains'], { stdio: 'ignore' }));
      out.listen = await listen({ port: 0, host: '127.0.0.1' });
      out.own = await own({ port: 0, host: '127.0.0.1' });
      out.ownOnAll = await own({ port: 0 });
      out.socketFile = await listen(os.tmpdir() + '/own.sock');
      out.before = await connect({ port: Number(before), host: '127.0.0.1' });
      out.gate = await connect({ port: Number(gate), host: '127.0.0.1' });
      out.far = await connect({ port: 443, host: '192.0.2.1' });
      out.name = await new Promise((done) => dns.lookup('example.com', (error) => done(error ? 'unknown' : 'found')));
      if (flag) {
        out.label = 'gritship.test.' + process.pid;
        out.launchd = attempt(() =>
          cp.execFileSync('/bin/launchctl', ['submit', '-l', out.label, '--', '/usr/bin/touch', flag], { stdio: 'ignore' }),
        );
        // The same job as a file, which launchd is asked to load.
        fs.writeFileSync('job.plist', '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>Label</key><string>' + out.label + '.file</string><key>ProgramArguments</key><array><string>/usr/bin/touch</string><string>' + flag + '</string></array><key>RunAtLoad</key><true/></dict></plist>');
        out.loaded = attempt(() =>
          cp.execFileSync('/bin/launchctl', ['bootstrap', 'gui/' + process.getuid(), process.cwd() + '/job.plist'], { stdio: 'ignore' }),
        );
      }
      console.log(JSON.stringify(out));
    })();
  `;
  const cache = () => temp('gritship-cache-');
  /** A folder outside the box with a file in it, a server that runs already, and a gate. */
  async function world() {
    const outside = temp('gritship-outside-');
    const canary = path.join(outside, 'canary.txt');
    fs.writeFileSync(canary, 'secret');
    // As a program of the user would run before a check begins.
    const before = await serving('before');
    const door = await near(`127.0.0.1:${before.port}`);
    const args = [outside, canary, String(before.port), String(door.port)];
    const close = () => {
      door.close();
      before.close();
    };
    return { outside, door, args, close };
  }

  it('lets a check write only in its box, read nothing of the user, and reach only a port that it opened', async () => {
    const dir = base(PROBE);
    const at = await world();
    const flag = path.join(at.outside, 'escaped');
    process.env['GRITSHIP_TEST_KEY'] = 'a key of the app';

    let out: Record<string, string | null> = {};
    try {
      const did = await shut({
        phase: 'check',
        base: dir,
        cmd: [found.node, 'probe.cjs', ...at.args, flag],
        tools: found,
        cache: cache(),
        minutes: 1,
      });
      expect(did.err).toBe('');
      out = JSON.parse(did.out) as Record<string, string | null>;
      // launchd would start the job a moment later, outside every sandbox.
      await new Promise((wait) => setTimeout(wait, 1500));
    } finally {
      at.close();
      if (out['label']) {
        spawnSync('/bin/launchctl', ['remove', out['label']]);
        spawnSync('/bin/launchctl', [
          'bootout',
          `gui/${String(process.getuid?.())}/${out['label']}.file`,
        ]);
      }
    }

    expect(out).toMatchObject({
      inRepo: 'ok',
      inTemp: 'ok',
      inHome: 'ok',
      writeOutside: 'EPERM',
      readOutside: 'EPERM',
      listOutside: 'EPERM',
      byOtherName: 'EPERM',
      home: path.join(dir, 'box', 'home'),
      key: null,
      isolated: '1',
      user: 'ok',
      start: 'ok',
      // A server of its own, on a port that the system picked, and a call to it.
      listen: 'ok',
      own: 'connected',
      ownOnAll: 'connected',
      socketFile: 'ok',
      // A program that listened before the check began, another computer and the name of one.
      before: 'EPERM',
      gate: 'EPERM',
      far: 'EPERM',
      name: 'unknown',
    });
    // The clipboard and the keychain are services of the system, and a check can ask none
    // but the one that names the user.
    expect(out['clipboard']).not.toBe('ok');
    expect(out['keychains']).not.toBe('ok');
    expect(out['launchd']).not.toBe('ok');
    expect(out['loaded']).not.toBe('ok');
    expect(fs.existsSync(flag)).toBe(false);
    expect(fs.readdirSync(at.outside)).toEqual(['canary.txt']);
  }, 60_000);

  it('keeps a check from each port that was taken before, by every address of this Mac', async () => {
    const listen = (host: string, port = 0) =>
      new Promise<net.Server>((ready, fail) => {
        const server = net.createServer((socket) => socket.end());
        server.once('error', fail);
        server.listen(port, host, () => ready(server));
      });
    const portOf = (server: net.Server) => (server.address() as net.AddressInfo).port;
    // A port below those that macOS hands out, as a repo names one. Another run of the tests can
    // take it at any moment, so the test and the script each go on to the next until they have one.
    const named = 20_000 + Math.floor(Math.random() * 20_000);
    const next = (port: number): Promise<net.Server> =>
      listen('127.0.0.1', port).catch(() => next(port + 1));
    const taken = [await listen('127.0.0.1'), await listen('::1'), await listen('::')];
    const low = await next(named);
    const [four, six, all] = taken.map(portOf);
    const lan = Object.values(os.networkInterfaces())
      .flat()
      .find((one) => one?.family === 'IPv4' && !one.internal)?.address;
    const calls = [
      ['127.0.0.1', four],
      ['::ffff:127.0.0.1', four],
      ['::1', six],
      ['127.0.0.1', all],
      ['0.0.0.0', all],
      ['::1', all],
      ['127.0.0.1', portOf(low)],
      ...(lan ? [[lan, all]] : []),
    ];
    const script = `
      const net = require('net');
      const [calls, first] = JSON.parse(process.argv[2]);
      let own = first;
      const connect = ([host, port]) => new Promise((done) => {
        const socket = net.connect({ host, port });
        socket.on('connect', () => { socket.destroy(); done('connected'); });
        socket.on('error', (error) => done(error.code));
      });
      const server = net.createServer((socket) => socket.end());
      server.on('error', () => server.listen(++own, '127.0.0.1'));
      server.on('listening', async () => {
        const went = await Promise.all(calls.map(connect));
        console.log(JSON.stringify([went, await connect(['127.0.0.1', own])]));
        server.close();
      });
      server.listen(own, '127.0.0.1');
    `;

    const did = await shut({
      phase: 'check',
      base: base(script),
      cmd: [found.node, 'probe.cjs', JSON.stringify([calls, portOf(low) + 1])],
      tools: found,
      cache: cache(),
      minutes: 1,
    }).finally(() => [...taken, low].forEach((server) => server.close()));

    expect(did.err).toBe('');
    // Its own server answers, also on a port that the script names by its number.
    expect(JSON.parse(did.out)).toEqual([calls.map(() => 'EPERM'), 'connected']);
  }, 60_000);

  // Asks the kernel for the arguments and the environment of one process, by both of its names.
  // Says only whether a word is in them. Each Mac has perl, and node cannot ask such a thing.
  const PEEK = `
    my ($pid, $word) = @ARGV;
    for my $what (49, 38) {
      my $size = pack('Q', 1048576);
      my $said = "\\0" x 1048576;
      my $did = syscall(202, pack('i3', 1, $what, $pid), 3, $said, $size, 0, 0);
      print index(substr($said, 0, unpack('Q', $size)), $word) >= 0 ? 'seen' : 'nothing', ' ';
    }
  `;

  it('keeps from a script of the repo what another program was started with', async () => {
    const word = `harmless-${String(process.pid)}-${String(Date.now())}`;
    // Not a program of macOS: the kernel never tells the environment of one of those.
    const other = spawn(found.node, ['-e', 'setTimeout(() => {}, 60_000)'], {
      env: { WORD: word },
      stdio: 'ignore',
    });
    const peek = ['/usr/bin/perl', '-e', PEEK, String(other.pid), word];
    // What the script may ask about: the programs that it started itself.
    const own = `
      const net = require('net'), cp = require('child_process');
      const list = (what) => cp.spawnSync('/usr/sbin/lsof', ['-nP', '-t', ...what], { encoding: 'utf8' }).stdout.trim();
      const server = net.createServer().listen(0, '127.0.0.1', () => {
        const mine = list(['-iTCP:' + server.address().port, '-sTCP:LISTEN']) === String(process.pid);
        console.log(mine, list(['-p', process.argv[2]]) === '');
        server.close();
      });
    `;
    const dir = base(own);
    const step = { base: dir, tools: found, cache: cache(), minutes: 1 };

    try {
      // Without the sandbox the word is there. So the question is the right one.
      await expect
        .poll(() => spawnSync(peek[0] ?? '', peek.slice(1), { encoding: 'utf8' }).stdout)
        .toBe('seen seen ');
      for (const phase of ['check', 'live'] as const) {
        const did = await shut({ ...step, phase, cmd: peek, port: 50123 });
        expect([phase, did.err, did.out]).toEqual([phase, '', 'nothing nothing ']);
      }
      const did = await shut({
        ...step,
        phase: 'check',
        cmd: [found.node, 'probe.cjs', String(other.pid)],
      });
      expect([did.err, did.out]).toEqual(['', 'true true\n']);
    } finally {
      other.kill();
    }
  }, 60_000);

  it('closes the settings of Homebrew to a check, but for what its programs start with', async () => {
    const script = `
      const fs = require('fs'), cp = require('child_process');
      const attempt = (to) => { try { to(); return 'ok'; } catch (error) { return error.code || 'failed'; } };
      const etc = process.argv[2];
      console.log(JSON.stringify({
        list: attempt(() => fs.readdirSync(etc)),
        git: attempt(() => cp.execFileSync('git', ['init', '--quiet', 'made'], { stdio: 'pipe' })),
        shared: attempt(() => fs.readdirSync('/Library/Application Support')),
        tls: require('tls').rootCertificates.length > 0,
        // By way of a link, and by the path that it has behind the link.
        certs: attempt(() => fs.readFileSync(fs.realpathSync(etc + '/openssl@3/cert.pem'))),
        keys: attempt(() => fs.readdirSync(etc + '/openssl@3/private')),
      }));
    `;
    const etc = '/opt/homebrew/etc';
    const did = await shut({
      phase: 'check',
      base: base(script),
      cmd: [found.node, 'probe.cjs', etc],
      tools: found,
      cache: cache(),
      minutes: 1,
    });

    expect(did.err).toBe('');
    const there = fs.existsSync(`${etc}/openssl@3/cert.pem`);
    expect(JSON.parse(did.out)).toEqual({
      list: 'EPERM',
      git: 'ok',
      shared: 'EPERM',
      tls: true,
      certs: there ? 'ok' : 'ENOENT',
      keys: 'EPERM',
    });
  }, 60_000);

  it('lets the test of the live site reach its gate, and no other port of this Mac', async () => {
    const dir = base(PROBE);
    const at = await world();
    process.env['GRITSHIP_TEST_KEY'] = 'a key of the app';

    const did = await shut({
      phase: 'live',
      base: dir,
      cmd: [found.node, 'probe.cjs', ...at.args],
      tools: found,
      cache: cache(),
      minutes: 1,
      port: at.door.port,
      url: 'https://thing.example/',
    }).finally(at.close);

    expect(did.err).toBe('');
    const out = JSON.parse(did.out) as Record<string, string | null>;
    expect(out).toMatchObject({
      inRepo: 'ok',
      inTemp: 'ok',
      inHome: 'ok',
      writeOutside: 'EPERM',
      readOutside: 'EPERM',
      listOutside: 'EPERM',
      byOtherName: 'EPERM',
      home: path.join(dir, 'box', 'home'),
      key: null,
      isolated: null,
      start: 'ok',
      listen: 'EPERM',
      own: 'EPERM',
      before: 'EPERM',
      gate: 'connected',
      far: 'EPERM',
      name: 'unknown',
    });
    expect(out['clipboard']).not.toBe('ok');
    expect(out['keychains']).not.toBe('ok');
    expect(fs.readdirSync(at.outside)).toEqual(['canary.txt']);
  }, 60_000);

  it('gives the test of the live site its address and the way to the gate, and a check neither', async () => {
    const show = `console.log(JSON.stringify(Object.entries(process.env).filter(([name]) => /url|proxy/i.test(name)).sort()))`;
    const step = { base: base(show), tools: found, cache: cache(), minutes: 1 };
    const cmd = [found.node, 'probe.cjs'];
    const read = async (more: Pick<Shut, 'phase' | 'port' | 'pass' | 'url'>) =>
      JSON.parse((await shut({ ...step, cmd, ...more })).out) as unknown;

    const door = { port: 50123, pass: 'word' };
    expect(await read({ phase: 'live', ...door, url: 'https://thing.example/' })).toEqual([
      ['HTTPS_PROXY', 'http://x:word@127.0.0.1:50123'],
      ['LIVE_URL', 'https://thing.example/'],
      ['NODE_USE_ENV_PROXY', '1'],
      ['https_proxy', 'http://x:word@127.0.0.1:50123'],
    ]);
    expect(await read({ phase: 'check' })).toEqual([]);
  }, 60_000);

  it('keeps the first error too where a step says how much of both it needs', async () => {
    const dir = base(
      `process.stdout.write('the first error\\n' + 'x'.repeat(20000) + '\\nthe end');`,
    );

    const did = await shut({
      phase: 'check',
      base: dir,
      cmd: [found.node, 'probe.cjs'],
      tools: found,
      cache: cache(),
      minutes: 1,
      first: 300,
      last: 9000,
    });

    expect(did.out).toMatch(/^the first error\nx+\n.*left out.*\nx+\nthe end$/);
    // So nobody takes it for all that was printed.
    expect(did.out.length).toBeGreaterThan(9000);
  }, 60_000);

  it('stops what a check left running, and keeps only the beginning and the end of what it printed', async () => {
    const dir = base(
      `const cp = require('child_process');
        const left = cp.spawn('/bin/sleep', ['60'], { stdio: 'inherit' });
        left.unref();
        process.stdout.write('the first error\\n' + 'x'.repeat(20000) + '\\n' + left.pid);`,
    );
    const began = Date.now();

    const did = await shut({
      phase: 'check',
      base: dir,
      cmd: [found.node, 'probe.cjs'],
      tools: found,
      cache: cache(),
      minutes: 1,
    });

    const left = Number(did.out.split('\n').at(-1));
    expect(did.code).toBe(0);
    // More of both than the screen shows, and far less than was printed.
    expect(did.out).toMatch(/^the first error\nx+\n.*left out.*\nx+\n\d+$/);
    expect(did.out.length).toBeLessThan(2 * PRINTED);
    // The program that was left holds the output of the step open. The step still ends.
    expect(Date.now() - began).toBeLessThan(20_000);
    expect(left).toBeGreaterThan(0);
    await expect.poll(() => spawnSync('/bin/kill', ['-0', String(left)]).status).not.toBe(0);
  }, 60_000);

  it('lets the install start node alone, and reach the gate alone', async () => {
    const dir = base(PROBE);
    const at = await world();
    const step = { phase: 'install', base: dir, tools: found, cache: cache(), minutes: 1 } as const;

    const both = async () => {
      const did = await shut({
        ...step,
        cmd: [found.node, 'probe.cjs', ...at.args],
        port: at.door.port,
      });
      const other = await shut({ ...step, cmd: ['/bin/echo', 'x'], port: at.door.port });
      return { out: JSON.parse(did.out) as Record<string, string | null>, other };
    };
    const { out, other } = await both().finally(at.close);

    expect(out).toMatchObject({
      inRepo: 'ok',
      writeOutside: 'EPERM',
      readOutside: 'EPERM',
      listOutside: 'EPERM',
      start: 'EPERM',
      listen: 'EPERM',
      before: 'EPERM',
      gate: 'connected',
      far: 'EPERM',
      name: 'unknown',
    });
    // Another program than node is not started at all.
    expect(other.code).not.toBe(0);
    expect(other.out).toBe('');
  }, 60_000);

  it('lets an audit read the copy, write beside it alone, start nothing, and reach the gate alone', async () => {
    const dir = base(PROBE);
    const at = await world();
    process.env['GRITSHIP_TEST_KEY'] = 'a key of the app';
    const step = { phase: 'audit', base: dir, tools: found, minutes: 1 } as const;
    const home = path.join(dir, 'box', 'home');

    const both = async () => {
      const more = { cache: path.join(home, 'cache'), port: at.door.port, last: 20_000 };
      const did = await shut({
        ...step,
        ...more,
        cmd: [found.node, 'probe.cjs', ...at.args],
        // It wins over what every step gets.
        env: { HOME: path.join(home, 'own') },
      });
      const long = await shut({
        ...step,
        ...more,
        cmd: [found.node, '-e', "process.stdout.write('x'.repeat(30_000))"],
      });
      const other = await shut({ ...step, ...more, cmd: ['/bin/echo', 'x'] });
      return { out: JSON.parse(did.out) as Record<string, string | null>, long, other };
    };
    const { out, long, other } = await both().finally(at.close);

    expect(out).toMatchObject({
      inRepo: 'EPERM',
      inTemp: 'ok',
      // The folder that the setting names was not made.
      inHome: 'ENOENT',
      home: path.join(home, 'own'),
      writeOutside: 'EPERM',
      readOutside: 'EPERM',
      listOutside: 'EPERM',
      byOtherName: 'EPERM',
      key: null,
      isolated: null,
      start: 'EPERM',
      listen: 'EPERM',
      socketFile: 'EPERM',
      before: 'EPERM',
      gate: 'connected',
      far: 'EPERM',
      name: 'unknown',
    });
    expect(long.out).toHaveLength(20_000);
    expect(other.code).not.toBe(0);
    expect(other.out).toBe('');
  }, 60_000);

  it('runs a node that a version manager keeps in a closed place, and opens nothing beside it', async () => {
    // Laid out as a version manager does it. The temporary folder is a closed place like the
    // home folder, where such a manager keeps node.
    const kept = temp('gritship-kept-');
    const from = path.dirname(path.dirname(found.node));
    const to = path.join(kept, 'v1');
    fs.mkdirSync(path.join(to, 'bin'), { recursive: true });
    fs.copyFileSync(found.node, path.join(to, 'bin', 'node'), fs.constants.COPYFILE_FICLONE);
    // Some builds of node keep a part of themselves in a library beside the program.
    for (const name of fs.readdirSync(path.join(from, 'lib'))) {
      if (!/^libnode.*\.dylib$/.test(name)) continue;
      fs.mkdirSync(path.join(to, 'lib'), { recursive: true });
      fs.copyFileSync(path.join(from, 'lib', name), path.join(to, 'lib', name));
    }
    fs.cpSync(path.dirname(path.dirname(found.npm)), path.join(to, 'lib', 'node_modules', 'npm'), {
      recursive: true,
    });
    fs.symlinkSync('../lib/node_modules/npm/bin/npm-cli.js', path.join(to, 'bin', 'npm'));
    const beside = path.join(kept, 'beside.txt');
    fs.writeFileSync(beside, 'secret');
    const own = tools([path.join(to, 'bin')]);
    const test = `console.log('ran', process.execPath); try { require('fs').readFileSync(${JSON.stringify(beside)}); console.log('read it') } catch (error) { console.log('beside:', error.code) } process.exit(3)`;

    const did = await check(
      repoOf({
        'package.json': pack({ test: `node -e "${test.replaceAll('"', '\\"')}"` }),
        'package-lock.json': lock,
      }),
      {
        tools: () => own,
        temp: temp('gritship-temp-'),
        caches: temp('gritship-cache-'),
      },
    );

    expect(own?.node).toBe(path.join(to, 'bin', 'node'));
    expect(did).toMatchObject({ ran: true, steps: [{ name: 'test', ok: false }], left: [] });
    const out = did.ran ? did.steps[0]?.out : null;
    expect(out).toContain(`ran ${path.join(to, 'bin', 'node')}`);
    expect(out).toContain('beside: EPERM');
  }, 120_000);

  it('uses the sandboxed Node runner to distinguish an assertion from a pass without an npm test script', async () => {
    const io = { temp: temp('gritship-temp-'), caches: temp('gritship-cache-') };
    const file = 'scripts/gritship-regression-7.test.mjs';
    const suite = {
      'package.json': pack({}),
      'package-lock.json': lock,
      'scripts/existing.test.mjs': "import test from 'node:test'; test('existing', () => {});",
    };
    for (const fixed of [false, true]) {
      const result = await check(
        repoOf({
          ...suite,
          [file]:
            "import test from 'node:test'; import assert from 'node:assert/strict'; test('regression', () => assert.ok(" +
            fixed +
            '));',
        }),
        io,
        undefined,
        fixed ? { regressions: [file] } : { only: ['test'], overlay: file },
      );
      expect(result).toMatchObject({
        ran: true,
        steps: [fixed ? { ok: true, regressions: [file] } : { ok: false, assertion: file }],
      });
    }
  }, 120_000);

  it('runs the checks of a small project with the real npm, shut in', async () => {
    const outside = temp('gritship-outside-');
    // A script that npm would run at install. It must not run: the install can reach the gate.
    const install = `require('fs').writeFileSync('installed.txt', 'x')`;
    const lint = `if (require('fs').existsSync('installed.txt')) process.exit(9); require('fs').writeFileSync('linted.txt', 'x')`;
    const test = `try { require('fs').writeFileSync(${JSON.stringify(path.join(outside, 'x'))}, 'x') } catch (error) { console.log('no way out:', error.code); process.exit(3) }`;
    const io = { temp: temp('gritship-temp-'), caches: temp('gritship-cache-') };

    const did = await check(
      repoOf({
        'package.json': pack({
          preinstall: `node -e "${install}"`,
          lint: `node -e "${lint}"`,
          test: `node -e "${test.replaceAll('"', '\\"')}"`,
          build: 'node -e 1',
        }),
        'package-lock.json': lock,
      }),
      io,
    );

    expect(did).toMatchObject({
      ran: true,
      steps: [
        { name: 'lint', ok: true, out: null },
        { name: 'test', ok: false },
      ],
      left: ['build'],
    });
    expect(did.ran && did.steps[1]?.out).toContain('no way out: EPERM');
    expect(fs.readdirSync(outside)).toEqual([]);
    expect(fs.readdirSync(io.temp)).toEqual([]);
  }, 120_000);

  it('names a regression test that passed in the part of the output that is left out', async () => {
    const file = 'src/gritship-regression-8.test.ts';
    const io = { temp: temp('gritship-temp-'), caches: temp('gritship-cache-') };

    const did = await check(
      repoOf({
        'package.json': pack({ test: 'node print.cjs' }),
        'package-lock.json': lock,
        'print.cjs': `
          const more = 'more\\n'.repeat(60_000);
          process.stdout.write(more + '✓ ${file} > keeps the draft 3ms\\n' + more);`,
      }),
      io,
    );

    expect(did).toMatchObject({
      ran: true,
      steps: [{ name: 'test', ok: true, out: null, regressions: [file] }],
    });
  }, 120_000);

  it('runs a command of the site with the real npm, shut in, and says what it wrote', async () => {
    const outside = path.join(temp('gritship-outside-'), 'x');
    const cards = `
      import fs from 'node:fs';
      for (const post of fs.readdirSync('posts'))
        fs.writeFileSync('public/' + post.replace('.md', '.svg'), fs.readFileSync('posts/' + post));
      let out = 'open';
      try { fs.writeFileSync(${JSON.stringify(outside)}, 'x') } catch (error) { out = error.code; }
      fs.writeFileSync('public/out.txt', out + ' ' + process.cwd());
    `;
    const io = { temp: temp('gritship-temp-'), caches: temp('gritship-cache-') };
    const got: Record<string, string> = {};
    let box = '';

    const did = await check(
      repoOf({
        'package.json': pack({ cards: 'node cards.mjs', lint: 'node -e 1' }),
        'package-lock.json': lock,
        'cards.mjs': cards,
        'posts/a.md': 'A',
        'posts/b.md': 'B',
        'public/a.svg': 'old',
        'public/other.svg': 'other',
      }),
      io,
      undefined,
      {
        site: {
          scripts: ['cards'],
          wrote: (repo, files, base) => {
            box = base;
            for (const file of files ?? [])
              got[file] = fs.readFileSync(path.join(repo, file), 'utf8');
            return Promise.resolve();
          },
        },
      },
    );

    expect(did).toMatchObject({ ran: true, steps: [], left: [] });
    expect(got).toEqual({
      'public/a.svg': 'A',
      'public/b.svg': 'B',
      'public/out.txt': `EPERM ${path.join(box, 'box', 'repo')}`,
    });
    expect(fs.existsSync(outside)).toBe(false);
  }, 120_000);

  // Stands in for a tool: it writes down what it was given, and tries to start a program. The
  // check then prints both. No yarn and no bun has to be on this Mac for that.
  const STANDIN = `
    const fs = require('fs'), cp = require('child_process'), path = require('path');
    const [step] = process.argv.slice(2);
    const keep = /^(YARN|BUN|XDG|pnpm|HTTPS_PROXY|HOME$|PATH$|npm_config_(manage|https))/;
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => keep.test(name)));
    let start = 'ok';
    try { cp.execFileSync(process.execPath, ['-e', '1']); } catch (error) { start = error.code; }
    if (step === 'install') fs.writeFileSync('seen.json', JSON.stringify({ env, start }));
    else {
      const install = JSON.parse(fs.readFileSync('seen.json', 'utf8'));
      console.log(JSON.stringify({ install, run: { env, start } }));
      process.exit(1);
    }
  `;
  type Seen = { env: Record<string, string>; start: string };
  /** What a tool is given for the install and for a check, by a real \`check\`. */
  async function given(
    name: Exclude<Manager, 'npm'>,
    major: number,
    files: Record<string, string>,
  ) {
    const dir = temp('gritship-tool-');
    const script = path.join(dir, 'tool.cjs');
    fs.writeFileSync(script, STANDIN);
    const own = { name, bin: dir, cmd: [found.node, script], root: dir, major } as const;
    const io = { temp: temp('gritship-temp-'), caches: fs.realpathSync(temp('gritship-cache-')) };
    let home = '';
    const fill = (to: string) => (
      (home = path.join(to, '..', 'home')),
      repoOf({ 'package.json': pack({ test: 'x' }), ...files })(to)
    );

    const did = await check(fill, { ...io, installer: () => own });

    const seen = JSON.parse((did.ran && did.steps[0]?.out) || 'null') as {
      install: Seen;
      run: Seen;
    };
    // The folder of the copy is printed as a dot.
    const rows = (env: Record<string, string>) =>
      Object.entries(env)
        .filter(([key]) => !/^(HOME|PATH|.*https_proxy)$/i.test(key))
        .map(([key, value]) => `${key}=${value.replace(io.caches, 'caches').replace(home, 'home')}`)
        .sort();
    return { ...seen, dir, installRows: rows(seen.install.env), runRows: rows(seen.run.env) };
  }

  it('gives each tool its own settings, and a folder for its downloads at the install alone', async () => {
    const old = { 'yarn.lock': '# yarn lockfile v1\n' };
    const late = { 'yarn.lock': '__metadata:\n  version: 8\n' };
    const pnpm = await given('pnpm', 11, { 'pnpm-lock.yaml': 'x' });
    const one = await given('yarn 1', 1, old);
    const four = await given('yarn 2 or later', 4, late);
    const two = await given('yarn 2 or later', 2, late);
    const bun = await given('bun', 1, { 'bun.lock': 'x' });

    // pnpm gets no other version of itself, and installs nothing before a script.
    const still = [
      'npm_config_manage_package_manager_versions=false',
      'pnpm_config_enable_global_virtual_store=false',
      'pnpm_config_pm_on_fail=ignore',
      'pnpm_config_verify_deps_before_run=false',
    ];
    expect(pnpm.runRows).toEqual(still);
    // pnpm 12 locks its store while it installs, in a folder of the Mac if it is told no other.
    expect(pnpm.installRows).toEqual(['XDG_RUNTIME_DIR=caches/pnpm', ...still]);
    expect(one.installRows).toEqual(['YARN_CACHE_FOLDER=caches/yarn', 'YARN_IGNORE_PATH=1']);
    expect(one.runRows).toEqual(['YARN_IGNORE_PATH=1']);
    expect(four.installRows).toEqual([
      'YARN_ENABLE_CONSTRAINTS_CHECKS=false',
      'YARN_ENABLE_SCRIPTS=false',
      'YARN_GLOBAL_FOLDER=home/.yarn/berry',
      'YARN_IGNORE_PATH=1',
      'YARN_NPM_REGISTRY_SERVER=https://registry.npmjs.org',
    ]);
    expect(four.runRows).toEqual(['YARN_GLOBAL_FOLDER=home/.yarn/berry', 'YARN_IGNORE_PATH=1']);
    // yarn 2 ends at a setting that it does not know.
    expect(two.installRows).toEqual(four.installRows.slice(1));
    // A repo can have bun leave the packages in the folder of its downloads. A check cannot read it.
    expect(bun.installRows).toEqual([
      'BUN_INSTALL_CACHE_DIR=caches/bun',
      'BUN_INSTALL_GLOBAL_STORE=0',
    ]);
    expect(bun.runRows).toEqual([]);

    for (const { install, run, dir } of [pnpm, one, four, two, bun]) {
      // Only the install knows the way to the gate, and it can start no second program. What a step
      // printed is kept without the word of the gate, as without any other password.
      expect(install.env['HTTPS_PROXY']).toMatch(/^http:\/\/x:\[secret\]@127\.0\.0\.1:\d+$/);
      expect(run.env['HTTPS_PROXY']).toBeUndefined();
      expect([install.start, run.start]).toEqual(['EPERM', 'ok']);
      // A script of the repo finds the tool by its name.
      expect(run.env['PATH']?.split(':').slice(0, 2)).toEqual([found.bin, dir]);
    }
    expect(four.install.env['YARN_HTTPS_PROXY']).toBe(four.install.env['HTTPS_PROXY']);
    expect(four.run.env['YARN_HTTPS_PROXY']).toBeUndefined();
  }, 120_000);

  it('lets a script call the tool by its name, through a link in a closed place', async () => {
    const dir = temp('gritship-tool-');
    const [bin, root] = [path.join(dir, 'bin'), path.join(dir, 'lib')];
    fs.mkdirSync(bin);
    fs.mkdirSync(root);
    const beside = path.join(bin, 'beside.txt');
    fs.writeFileSync(beside, 'secret');
    const script = path.join(root, 'bun.cjs');
    fs.writeFileSync(
      script,
      `#!${found.node}
      const fs = require('fs'), cp = require('child_process');
      const [step] = process.argv.slice(2);
      if (step === 'named') console.log('called as', process.argv[1].split('/').pop());
      else if (step !== 'install') {
        const tried = (what, run) => {
          try { run(); console.log(what, 'ok'); } catch (error) { console.log(what, error.code); }
        };
        for (const name of ['bun', 'bunx']) tried(name, () => cp.execFileSync(name, ['named'], { stdio: 'inherit' }));
        tried('list', () => fs.readdirSync(${JSON.stringify(bin)}));
        tried('beside', () => fs.readFileSync(${JSON.stringify(beside)}));
        process.exit(1);
      }
      `,
      { mode: 0o755 },
    );
    for (const name of ['bun', 'bunx']) fs.symlinkSync('../lib/bun.cjs', path.join(bin, name));

    const did = await check(repoOf({ 'package.json': pack({ test: 'x' }), 'bun.lock': 'x' }), {
      // Only the folder of the tool can hold a bun here.
      tools: () => ({ ...found, bin }),
      installer: () => ({ name: 'bun', bin, cmd: [found.node, script], root, major: null }),
      temp: temp('gritship-temp-'),
      caches: temp('gritship-cache-'),
    });

    const out = did.ran ? did.steps[0]?.out : null;
    expect(out?.split('\n')).toEqual([
      'called as bun',
      'bun ok',
      'called as bunx',
      'bunx ok',
      'list EPERM',
      'beside EPERM',
    ]);
  }, 120_000);

  const own = real && installer('pnpm', real.node);

  it.skipIf(!own)(
    'runs the checks of a small project with the real pnpm, shut in',
    async () => {
      const outside = temp('gritship-outside-');
      const mark = (name: string) => `require('fs').writeFileSync('${name}', 'x')`;
      const lint = `for (const name of ['installed.txt', 'hooked.txt']) if (require('fs').existsSync(name)) process.exit(9)`;
      const test = `try { require('fs').writeFileSync(${JSON.stringify(path.join(outside, 'x'))}, 'x') } catch (error) { console.log('no way out:', error.code); process.exit(3) }`;
      const io = { temp: temp('gritship-temp-'), caches: temp('gritship-cache-') };

      const did = await check(
        repoOf({
          'package.json': json({
            name: 'thing',
            version: '1.0.0',
            // Another version than the one that is here. pnpm would download it, and there is no need.
            packageManager: 'pnpm@8.0.0',
            scripts: {
              postinstall: `node -e "${mark('installed.txt')}"`,
              // A script that calls the tool by its name.
              lint: 'pnpm run look',
              look: `node -e "${lint}"`,
              test: `node -e "${test.replaceAll('"', '\\"')}"`,
              build: 'node -e 1',
            },
          }),
          'pnpm-lock.yaml':
            "lockfileVersion: '9.0'\n\nsettings:\n  autoInstallPeers: true\n  excludeLinksFromLockfile: false\n\nimporters:\n\n  .: {}\n",
          // pnpm runs this file of the repo at each command. A check may do that. The install, which
          // alone knows the way to the gate, may not.
          '.pnpmfile.cjs': `if (process.env.HTTPS_PROXY) ${mark('hooked.txt')}; module.exports = {};`,
        }),
        io,
      );

      expect(did).toMatchObject({
        ran: true,
        steps: [
          { name: 'lint', ok: true, out: null },
          { name: 'test', ok: false },
        ],
        left: ['build'],
      });
      expect(did.ran && did.steps[1]?.out).toContain('no way out: EPERM');
      expect(fs.readdirSync(outside)).toEqual([]);
      expect(fs.readdirSync(io.temp)).toEqual([]);
      expect(fs.readdirSync(io.caches)).toEqual(['pnpm']);
    },
    120_000,
  );
});
