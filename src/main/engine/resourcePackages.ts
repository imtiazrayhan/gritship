import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isRecord } from './ask';
import { box, drop, gate, LOCKFILES, shut, tools, type Io } from './check';
import { halted } from './exec';
import { write } from './atomic';

export interface ApprovedPackage {
  name: string;
  version: string;
  license: string;
  integrity: string;
  dev: boolean;
}

export function approvedPackage(value: unknown): ApprovedPackage | null {
  if (!isRecord(value)) return null;
  const { name, version, license, integrity, dev } = value;
  if (
    typeof name !== 'string' ||
    name.length > 150 ||
    !/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name) ||
    ['constructor', 'prototype', 'node_modules'].includes(name) ||
    typeof version !== 'string' ||
    !/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(version) ||
    typeof license !== 'string' ||
    !['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'OFL-1.1', '0BSD'].includes(
      license,
    ) ||
    typeof integrity !== 'string' ||
    !/^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity) ||
    (dev !== undefined && typeof dev !== 'boolean')
  )
    return null;
  return { name, version, license, integrity, dev: dev === true };
}

export type InstallIo = Pick<Io, 'tools' | 'gate' | 'shut'>;

const invalid =
  'The npm lockfile does not match the approved packages. Check their versions, license, integrity and any additional dependencies.';
const MOST = 8_000_000;
function plain(file: string) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > MOST)
    throw new Error('Expected a regular npm file.');
  return fs.readFileSync(file, 'utf8');
}

function object(text: string) {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // A parser error can quote private file contents in the task note.
    throw new Error('Invalid npm JSON. Check package.json and package-lock.json.');
  }
  if (!isRecord(value)) throw new Error(invalid);
  return value;
}

/** True for the entry of a lockfile that installs exactly the package that the owner approved. */
function exact(entry: unknown, { name, version, license, integrity }: ApprovedPackage): boolean {
  const file = path.posix.basename(name) + '-' + version + '.tgz';
  return (
    isRecord(entry) &&
    !entry.hasInstallScript &&
    !entry.link &&
    !entry.inBundle &&
    entry.resolved === 'https://registry.npmjs.org/' + name + '/-/' + file &&
    entry.version === version &&
    entry.license === license &&
    entry.integrity === integrity
  );
}

/** The entries of a lockfile of version 3. Null when the text is none, or too long to be one. */
function entriesOf(text: string | null): Record<string, unknown> | null {
  if (!text || text.length > MOST) return null;
  try {
    const lock: unknown = JSON.parse(text);
    return isRecord(lock) && lock.lockfileVersion === 3 && isRecord(lock.packages)
      ? lock.packages
      : null;
  } catch {
    return null;
  }
}

/**
 * The approved packages that a repo installs in exactly the approved form, by its package-lock.json
 * before a change and after it. `files` names the files of the repo. An agent can type a lockfile,
 * and nobody else compares it with what the owner approved.
 */
export function pinnedPackages(
  approved: readonly ApprovedPackage[],
  files: readonly string[],
  was: string | null,
  is: string | null,
): ApprovedPackage[] {
  const entries = entriesOf(is);
  // npm takes npm-shrinkwrap.json first, and another tool takes its own lockfile.
  const other = files.some(
    (file) => file !== 'package-lock.json' && LOCKFILES.some((name) => name === file.toLowerCase()),
  );
  if (!entries || other) return [];
  const old = entriesOf(was) ?? {};
  return approved.filter((pkg) => {
    const key = 'node_modules/' + pkg.name;
    const root = entries[''];
    const asked = isRecord(root) && root[pkg.dev ? 'devDependencies' : 'dependencies'];
    return (
      exact(entries[key], pkg) &&
      isRecord(asked) &&
      asked[pkg.name] === pkg.version &&
      Object.entries(entries).every(
        ([at, entry]) =>
          at === key ||
          !placeOf(at).endsWith('/' + key) ||
          JSON.stringify(entry) === JSON.stringify(old[at]),
      )
    );
  });
}

/**
 * Where npm puts an entry. It reads the key as a path and does not tell large letters from small
 * ones, so `node_modules/./left` and `node_modules/LEFT` take the place of `node_modules/left`.
 */
const placeOf = (key: string) => path.posix.resolve('/', key).normalize('NFKD').toLowerCase();

function verify(resolved: Record<string, unknown>, packages: ApprovedPackage[]) {
  // A new transitive dependency needs its own approval and integrity pin.
  if (
    Object.keys(resolved).some(
      (key) => key !== '' && !packages.some((p) => key === 'node_modules/' + p.name),
    )
  )
    throw new Error(invalid);
  if (!packages.every((pkg) => exact(resolved['node_modules/' + pkg.name], pkg)))
    throw new Error(invalid);
}

// Resolve only the approved specs. Repo files, settings, credentials and scripts
// never enter this online step. The ordinary sandbox installs and tests the result.
async function resolve(
  manifest: Record<string, unknown>,
  packages: ApprovedPackage[],
  io: Partial<InstallIo>,
  validate: () => void,
) {
  const found = (io.tools ?? tools)();
  if (!found || halted()) throw new Error('Node and npm must be available.');
  const base = box(os.tmpdir(), 'gritship-resolve-');
  try {
    const repo = path.join(base, 'box', 'repo');
    fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify(manifest));
    fs.writeFileSync(
      path.join(repo, 'package-lock.json'),
      JSON.stringify({ lockfileVersion: 3, packages: { '': {} } }),
    );
    const door = await (io.gate ?? gate)();
    try {
      if (!door.pass || halted()) throw new Error('npm is unavailable.');
      const step = (...args: string[]) =>
        (io.shut ?? shut)({
          base,
          phase: 'install',
          tools: found,
          minutes: 2,
          cache: path.join(base, 'box', 'home', 'cache'),
          port: door.port,
          pass: door.pass,
          cmd: [
            found.node,
            found.npm,
            ...args,
            '--ignore-scripts',
            '--no-audit',
            '--no-fund',
            '--registry=https://registry.npmjs.org',
            '--lockfile-version=3',
          ],
        });
      validate();
      const result = await step('install', '--package-lock-only');
      if (result.code !== 0 || halted())
        throw new Error('npm could not resolve the approved packages.');
      const lock = object(plain(path.join(repo, 'package-lock.json')));
      if (lock.lockfileVersion !== 3 || !isRecord(lock.packages)) throw new Error(invalid);
      verify(lock.packages, packages);
      validate();
      // npm verifies the archive against the approved integrity in the lock.
      // Reject a package that describes itself differently after unpacking.
      if ((await step('ci')).code !== 0 || halted())
        throw new Error('npm could not install the approved packages.');
      for (const pkg of packages) {
        const dir = path.join(repo, 'node_modules', pkg.name);
        if (fs.realpathSync(dir) !== dir) throw new Error(invalid);
        const installed = object(plain(path.join(dir, 'package.json')));
        const scripts = installed.scripts;
        if (
          installed.name !== pkg.name ||
          installed.version !== pkg.version ||
          installed.license !== pkg.license ||
          (isRecord(scripts) &&
            ['preinstall', 'install', 'postinstall'].some((key) => Object.hasOwn(scripts, key)))
        )
          throw new Error(invalid);
      }
      return lock.packages;
    } finally {
      door.close();
    }
  } finally {
    await drop(base);
  }
}

export async function installPackages(
  work: string,
  packages: ApprovedPackage[],
  io: Partial<InstallIo>,
  validate: () => void,
) {
  const file = path.join(work, 'package.json');
  const lockfile = path.join(work, 'package-lock.json');
  const original = plain(file);
  const saved = plain(lockfile);
  const manifest = object(original),
    lock = object(saved);
  const root = isRecord(lock.packages) && lock.packages[''];
  if (
    lock.lockfileVersion !== 3 ||
    !isRecord(lock.packages) ||
    !isRecord(root) ||
    manifest.workspaces ||
    manifest.overrides ||
    LOCKFILES.some(
      (name) =>
        name !== 'package-lock.json' &&
        fs.lstatSync(path.join(work, name), { throwIfNoEntry: false }),
    )
  )
    throw new Error(
      'Approved installs need a standalone root npm project with package-lock.json version 3.',
    );
  const entries = lock.packages;
  const specs: Record<string, Record<string, string>> = {};
  for (const pkg of packages) {
    const { name, version, dev } = pkg;
    const group = dev ? 'devDependencies' : 'dependencies';
    for (const target of [root, manifest]) {
      for (const key of [
        'dependencies',
        'devDependencies',
        'peerDependencies',
        'optionalDependencies',
      ]) {
        const existing = target[key];
        if (existing !== undefined && (!isRecord(existing) || Object.hasOwn(existing, name)))
          throw new Error('Refused to replace an existing package.');
      }
      target[group] = { ...(target[group] as object | undefined), [name]: version };
    }
    (specs[group] ??= {})[name] = version;
  }
  const resolved = await resolve(specs, packages, io, validate);
  for (const { name } of packages) {
    const key = 'node_modules/' + name;
    if (Object.hasOwn(entries, key)) throw new Error(invalid);
    entries[key] = resolved[key];
  }
  return () => {
    if (plain(file) !== original || plain(lockfile) !== saved)
      throw new Error('The npm files changed while resolving the request.');
    write(file, manifest);
    write(lockfile, lock);
  };
}
