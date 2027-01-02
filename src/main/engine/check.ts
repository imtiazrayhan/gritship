// The checks of a project: its own lint, type check, tests and build, run on a copy of a change
// that Forge made. These commands come from the repo, and an AI has just written in that repo.
// So each one runs shut in by the sandbox of the Mac. It reads and writes the copy and nothing
// that belongs to the user, it reaches no network but the free ports of this Mac, and it can start
// nothing outside. The copy is thrown away afterwards. After a release, one script that the owner
// named can run in the same way against the live site. It reaches that site and nothing else.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { passedFiles, regressionId } from './regression';
import type { Checks, Mark, Step, Unchecked } from '../../shared/board';
import { isRecord } from './ask';
import { printed, PRINTED } from './board';
import { full } from './disk';
import { hasTests, ranNone } from './empty';
import { exec, halted, PLACES, type ExecResult } from './exec';
import { connect, Inner } from './outer';
import { short } from './profile';

/** The scripts of package.json that are checks, in the order in which they run. */
export const KNOWN = ['lint', 'typecheck', 'test', 'build'] as const;

/** Names of the checks in their own order, each once, as GritShip saves which ones GitHub ran. */
export function checkNames(names: unknown): names is string[] {
  if (!Array.isArray(names) || !names.length) return false;
  const known = KNOWN.filter((name) => names.includes(name));
  return names.every((name: unknown, i) => name === known[i]);
}

const SANDBOX = '/usr/bin/sandbox-exec';

/** Where node and npm are on this Mac. */
export interface Tools {
  /** The folder in which they were found. It leads the PATH of a check. */
  bin: string;
  /** The program itself, behind every link. */
  node: string;
  /** The script of npm, which node runs. */
  npm: string;
}

/** Where a tool is looked for: on the PATH of the app first, then in the usual places. */
const places = () => [...(process.env['PATH'] ?? '').split(':'), ...PLACES];

/** Finds node and npm. */
export function tools(dirs: readonly string[] = places()): Tools | null {
  for (const bin of dirs) {
    if (!path.isAbsolute(bin)) continue;
    try {
      const node = fs.realpathSync(path.join(bin, 'node'));
      const npm = fs.realpathSync(path.join(bin, 'npm'));
      // npm is a script that node runs. What a version manager puts in its place is a program
      // of its own, which node cannot run. fnm puts a link to the folder on the PATH, and a
      // check can read the folder of node, and no link to it in the home folder.
      if (/\.c?js$/.test(npm)) return { bin: fs.realpathSync(bin), node, npm };
    } catch {
      // Not in this folder.
    }
  }
  return null;
}

/**
 * What can install the packages of a repo. yarn 1 and the versions after it share a name, and
 * neither can use the lockfile of the other. The screen shows these names.
 */
export type Manager = 'npm' | 'pnpm' | 'yarn 1' | 'yarn 2 or later' | 'bun';
type Other = Exclude<Manager, 'npm'>;

/** A tool other than npm, as it is on this Mac. */
export interface Installer {
  name: Other;
  /** The folder in which it was found. A script of a repo finds it there by its name. */
  bin: string;
  /** What starts it: node and a script, or a program of its own. */
  cmd: readonly [string, ...string[]];
  /** What it is made of, behind every link: the folder of its package, or the program. */
  root: string;
  /** The first number of its version. null for a program of its own, which names none in a file. */
  major: number | null;
}

/** The start of a file. A lockfile can be long, and what tells them apart stands at the top. */
function head(file: string): string {
  const open = fs.openSync(file, 'r');
  try {
    const bytes = Buffer.alloc(4096);
    return bytes.toString('utf8', 0, fs.readSync(open, bytes));
  } finally {
    fs.closeSync(open);
  }
}

function majorOf(root: string): number | null {
  try {
    const own: unknown = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const version = isRecord(own) ? own['version'] : null;
    return typeof version === 'string' ? Number.parseInt(version, 10) || null : null;
  } catch {
    return null;
  }
}

/** Finds a tool other than npm. It is taken as it is, and nothing is downloaded. */
export function installer(
  name: Other,
  node: string,
  dirs: readonly string[] = places(),
): Installer | null {
  const { program } = HOW[name];
  for (const bin of dirs) {
    if (!path.isAbsolute(bin)) continue;
    try {
      let file = fs.realpathSync(path.join(bin, program));
      // Homebrew starts yarn 1 with a shell script, and keeps the script for node beside it.
      const brewed = path.join(path.dirname(path.dirname(file)), 'libexec', 'bin', 'yarn.js');
      if (program === 'yarn' && fs.existsSync(brewed)) file = fs.realpathSync(brewed);
      if (/\.[cm]?js$/.test(file)) {
        const root = path.dirname(path.dirname(file));
        const major = majorOf(root);
        // Corepack puts itself in the place of a tool, and downloads that tool when it starts.
        if (path.basename(root) === 'corepack') continue;
        if (program === 'yarn' && (!major || (name === 'yarn 1') !== (major === 1))) continue;
        return { name, bin, cmd: [node, file], root, major };
      }
      // What a version manager puts in the place of a tool has another name, or is a shell script.
      // npm leaves a script there too when it may run no install script. No script holds a zero
      // byte, and every program does.
      if (path.basename(file, '.exe') !== program || !head(file).includes('\0')) continue;
      // Such a yarn does not say which yarn it is.
      if (program === 'yarn') continue;
      return { name, bin, cmd: [file], root: file, major: null };
    } catch {
      // Not in this folder.
    }
  }
  return null;
}

/** What the command line and the settings of a tool are made from. */
interface At {
  /** Where it keeps what it downloads. */
  cache: string;
  major: number | null;
  /** The address of the gate, which the install takes for its proxy. */
  proxy: string;
}

interface How {
  /** What the tool is called on the PATH. Its downloads are kept in a folder of the same name. */
  program: string;
  /** The names by which a script of the repo can call it. */
  names: readonly string[];
  /**
   * How it installs exactly what the lockfile names, and runs no script and no other code of the
   * repo or of a package.
   */
  install: (at: Pick<At, 'cache' | 'major'>) => string[];
  /** Settings for the install, and for an audit, which the repo cannot change. */
  atInstall: (at: At) => Record<string, string>;
  /** Settings for each step. A script that calls the tool once more gets them too. */
  env: (at: Pick<At, 'cache'>) => Record<string, string>;
  /** What the install has to reach beside the registry of npm. */
  host?: string;
  /** True for a tool that reads the packages out of its folder of downloads when a script runs. */
  boxed?: boolean;
  /** True for a version that says nothing to a proxy but the name of the host. */
  mute?: (major: number | null) => boolean;
}

/** The name that yarn 1 has for the registry of npm. */
export const YARN_REGISTRY = 'registry.yarnpkg.com:443';

const HOW: Record<Other, How> = {
  pnpm: {
    program: 'pnpm',
    names: ['pnpm', 'pnpx'],
    install: ({ cache }) => [
      'install',
      '--frozen-lockfile',
      '--ignore-scripts',
      // The file .pnpmfile.cjs is code of the repo.
      '--ignore-pnpmfile',
      `--store-dir=${cache}`,
      // pnpm can put a package into the box as a second name of the file in its store. A check
      // that writes to it would change the package for every other project.
      '--package-import-method=copy',
    ],
    // pnpm 12 locks its store while it installs. Without this the lock is in /tmp, where no step
    // can write, and pnpm ends there.
    atInstall: ({ cache }) => ({ XDG_RUNTIME_DIR: cache }),
    env: () => ({
      // A repo can name the version of pnpm that it wants, and pnpm would download it. The second
      // line says the same to pnpm 10 and older.
      pnpm_config_pm_on_fail: 'ignore',
      npm_config_manage_package_manager_versions: 'false',
      // pnpm would look before each script whether it has to install, and a check has no network.
      pnpm_config_verify_deps_before_run: 'false',
      // With this on, the packages stay in the store, where a check cannot read.
      pnpm_config_enable_global_virtual_store: 'false',
    }),
  },
  'yarn 1': {
    program: 'yarn',
    names: ['yarn'],
    // Forge and Beacon can install at the same moment. Two installs of yarn 1 break each other's
    // downloads, so the second one waits for the first. The other tools are made for that.
    install: ({ cache }) => [
      'install',
      '--frozen-lockfile',
      '--ignore-scripts',
      '--mutex',
      `file:${path.join(cache, '.turn')}`,
    ],
    atInstall: ({ cache }) => ({ YARN_CACHE_FOLDER: cache }),
    // The setting yarnPath names a yarn in the repo, which would run in the place of this one.
    env: () => ({ YARN_IGNORE_PATH: '1' }),
    // Its own name for the registry of npm. yarn 1 writes it into each address of the lockfile.
    host: YARN_REGISTRY,
  },
  'yarn 2 or later': {
    program: 'yarn',
    names: ['yarn'],
    // Without the last option, yarn runs the install scripts of the repo itself, whatever the
    // setting for scripts says. The option had another name in yarn 2.
    install: ({ major }) => [
      'install',
      '--immutable',
      major === 2 ? '--skip-builds' : '--mode=skip-build',
    ],
    atInstall: ({ major, proxy }) => ({
      YARN_ENABLE_SCRIPTS: 'false',
      YARN_NPM_REGISTRY_SERVER: 'https://registry.npmjs.org',
      // It reads no other name for a proxy.
      YARN_HTTPS_PROXY: proxy,
      // These are rules in a file of the repo, which yarn 4 can run after an install. An older
      // yarn ends at a setting that it does not know.
      ...((major ?? 0) >= 4 && { YARN_ENABLE_CONSTRAINTS_CHECKS: 'false' }),
    }),
    env: ({ cache }) => ({ YARN_IGNORE_PATH: '1', YARN_GLOBAL_FOLDER: cache }),
    boxed: true,
    // yarn learned it in one of its last versions before 4.
    mute: (major) => (major ?? 0) < 4,
  },
  bun: {
    program: 'bun',
    names: ['bun', 'bunx'],
    // A clone of a file is a file of its own, so a check cannot change what bun keeps.
    install: () => ['install', '--frozen-lockfile', '--ignore-scripts', '--backend=clonefile'],
    atInstall: ({ cache }) => ({
      BUN_INSTALL_CACHE_DIR: cache,
      // With this on, the packages stay among the downloads, where a check cannot read.
      BUN_INSTALL_GLOBAL_STORE: '0',
    }),
    env: () => ({}),
  },
};

/** Which checks a repo has, or why GritShip runs none. */
export type Plan =
  | {
      ok: true;
      by: Manager;
      scripts: string[];
      vitest?: 'default' | 'verbose';
      nodeTests?: string[];
    }
  | { ok: false; why: 'none' | 'manager' | 'failed'; detail: string | null };

const LOCKS: readonly (readonly [string, (text: string) => Other])[] = [
  ['pnpm-lock.yaml', () => 'pnpm'],
  ['yarn.lock', (text) => (/^__metadata:/m.test(text) ? 'yarn 2 or later' : 'yarn 1')],
  ['bun.lock', () => 'bun'],
  ['bun.lockb', () => 'bun'],
];

/** The names of the lockfiles that GritShip knows. The first two are of npm. */
export const LOCKFILES = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  ...LOCKS.map(([name]) => name),
] as const;

/**
 * A file of a copy of a repo, or null. A link is not followed: it could lead to a file of the
 * user, and GritShip is not shut in.
 */
function fileOf(repo: string, name: string): fs.Stats | null {
  const found = fs.lstatSync(path.join(repo, name), { throwIfNoEntry: false });
  return found?.isFile() === true ? found : null;
}

/** True for a file that is short enough for GritShip to read it. */
const plain = (repo: string, name: string) => (fileOf(repo, name)?.size ?? Infinity) <= 1_000_000;

/** The tool that the lockfile of a repo names. null when the repo has none that GritShip knows. */
export function managerOf(repo: string): Manager | null {
  // GritShip reads no lockfile of npm, so its size does not count.
  if (fileOf(repo, 'package-lock.json') || fileOf(repo, 'npm-shrinkwrap.json')) return 'npm';
  const lock = LOCKS.find(([name]) => fileOf(repo, name));
  return lock ? lock[1](head(path.join(repo, lock[0]))) : null;
}

/** The scripts of the package.json at the top of a repo. null when it has none that can be read. */
export function scriptsOf(repo: string): Record<string, unknown> | null {
  try {
    const all: unknown = plain(repo, 'package.json')
      ? JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'))
      : null;
    const scripts = isRecord(all) ? all['scripts'] : null;
    return isRecord(scripts) ? scripts : null;
  } catch {
    // A package.json that cannot be read names no check.
    return null;
  }
}

/** True for a script that has something to run. */
export const runs = (scripts: Record<string, unknown>, name: string): boolean => {
  const script = Object.hasOwn(scripts, name) ? scripts[name] : null;
  return typeof script === 'string' && script.trim() !== '';
};

/** Reads from a copy of a repo which of its scripts are to run, and what installs its packages. */
export function plan(repo: string, wanted: readonly string[] = KNOWN, inspectTest = false): Plan {
  const scripts = scriptsOf(repo);
  const nodeTests =
    inspectTest && wanted.includes('test') && scripts && !Object.hasOwn(scripts, 'test')
      ? standaloneTests(repo)
      : undefined;
  const found = wanted.filter(
    (name) => (name === 'test' && nodeTests) || (scripts && runs(scripts, name)),
  );
  if (!found.length) return { ok: false, why: 'none', detail: null };
  // Only what a lockfile names is installed: the same packages each time, and no newer ones.
  const by = managerOf(repo);
  if (!by) return { ok: false, why: 'manager', detail: null };
  if (by === 'yarn 2 or later' && plugged(repo)) {
    return {
      ok: false,
      why: 'failed',
      detail:
        'The file .yarnrc.yml of the repo seems to name a plugin. yarn runs a plugin while it installs the packages, and GritShip runs no code of a repo then',
    };
  }
  if (
    by === 'bun' &&
    plain(repo, 'bunfig.toml') &&
    rows(path.join(repo, 'bunfig.toml')).some((row) => /\bscanner["']?\s*=/.test(row))
  ) {
    // The sandbox stops the scanner by itself, but bun then says only "EPERM".
    return {
      ok: false,
      why: 'failed',
      detail:
        'The file bunfig.toml of the repo names a security scanner. bun starts it while it installs the packages, and GritShip lets the install start no other program',
    };
  }
  const result: Plan = { ok: true, by, scripts: found, ...(nodeTests && { nodeTests }) };
  // Only a direct Vitest run can take a file filter. Leave wrappers, pipelines and
  // scripts with an argument separator or a different reporter alone.
  const test = scripts?.['test'];
  if (
    inspectTest &&
    typeof test === 'string' &&
    /^vitest run(?: +[a-zA-Z0-9_./*'=-]+)*$/.test(test) &&
    !test.split(' ').includes('--')
  ) {
    const reporters = test.match(/--reporter/g);
    if (!reporters) result.vitest = 'default';
    else if (reporters.length === 1 && / --reporter(?:=| +)verbose(?: |$)/.test(test))
      result.vitest = 'verbose';
  }
  return result;
}

/** The rows of a settings file that are no comment. YAML ends a comment at each of these signs. */
const rows = (file: string) =>
  fs
    .readFileSync(file, 'utf8')
    .split(/[\n\r\u0085\u2028\u2029]/)
    .filter((row) => !/^\s*#/.test(row));

/**
 * True when yarn 2 or later could load a plugin of the repo, which no setting of yarn prevents.
 * GritShip cannot read YAML. So the word is enough, and so is a backslash: YAML can write a
 * letter as its number behind one.
 */
export function plugged(repo: string): boolean {
  const rc = path.join(repo, '.yarnrc.yml');
  if (!fs.lstatSync(rc, { throwIfNoEntry: false })) return false;
  if (!plain(repo, '.yarnrc.yml')) return true;
  return rows(rc).some((row) => /plugins|\\/.test(row));
}

/**
 * The places that a step may not read: the folders of the users, other disks, the keychains,
 * the temporary folders, where other programs keep their files, what the programs of the Mac
 * keep for all users, and where Homebrew keeps the data and the settings of what it runs. Such
 * settings can hold a password, and those of npm a sign-in.
 */
const CLOSED = [
  '/Users',
  '/Volumes',
  '/Network',
  '/private/tmp',
  '/private/var/tmp',
  '/private/var/folders',
  '/Library/Keychains',
  '/Library/Application Support',
  '/opt/homebrew/var',
  '/usr/local/var',
  '/opt/homebrew/etc',
  '/usr/local/etc',
];

/**
 * The settings of Homebrew that stay open, for its programs read them at their start. The node of
 * Homebrew ends at once when it finds the settings of openssl and cannot read them. The keys that
 * openssl keeps beside them stay closed.
 */
const BREWED =
  '^/(opt/homebrew|usr/local)/etc/(ca-certificates|fonts|php|openssl@[^/]+/(openssl[.]cnf|cert[.]pem|certs))(/|$)';
/** The folders on the way to them, which a program asks about when it follows a link. */
const BREWED_WAY = '^/(opt/homebrew|usr/local)/etc(/openssl@[^/]+)?$';

/** The computer that the install reaches: the registry of npm. */
const REGISTRY = 'registry.npmjs.org:443';

export interface Gate {
  /** The port of this Mac that the gate listens on. */
  port: number;
  /** The word that a program has to say to the gate. Only the step that the gate is for gets it. */
  pass: string;
  close: () => void;
  /**
   * What became of the calls for a host that the gate passes on. null: there was none. false:
   * no such host could be reached.
   */
  met: () => boolean | null;
  /**
   * Passes on what comes without the word too, for a tool that cannot say it. Another check that
   * runs at the same time could then reach the registry, but no other host.
   */
  free: () => void;
  /** True when a host was asked for that this Mac finds in its own network, and not on the internet. */
  inner: () => boolean;
}

interface Opening {
  /** Passes on to each host of the internet. `dial` refuses this Mac and its network. */
  any?: boolean;
  /** Says in words that a host cannot be reached, where the gate would only hang up. */
  says?: boolean;
  /** Connects to a host. */
  dial?: (host: string, port: number) => net.Socket;
  /** How long a host may take to answer the call, in milliseconds. */
  wait?: number;
}

/**
 * The connections that a gate holds at a time. pnpm 12 opened 103 for 589 packages, more than any
 * other tool. Code of a repo could open so many that the app itself could open no file any more.
 */
export const HELD = 256;

/** True for a tool that cannot say the word of a gate. */
export const mute = (tool: Pick<Installer, 'name' | 'major'> | undefined): boolean =>
  !!tool && HOW[tool.name].mute?.(tool.major) === true;

/**
 * Opens a gate to the registry of npm on a port of this Mac. The install is shut in so that it
 * reaches this port and nothing else, and the gate passes https on, unread, to the registry and
 * to no other host. So nothing that a repo holds, such as an address in its lockfile, can have
 * the install talk to another computer. Hosts that are given take the place of the registry.
 */
export const gate = (...hosts: string[]): Promise<Gate> => openGate(hosts);

/**
 * The gate of an audit. Where the gate of an install only hangs up, this one says that it cannot
 * reach a host. Without that word pnpm 11 calls again and again, thousands of times in a second.
 */
export const auditGate = (...hosts: string[]): Promise<Gate> => openGate(hosts, { says: true });

export function openGate(
  hosts: readonly string[],
  { any = false, says = false, dial = connect, wait = 10_000 }: Opening = {},
): Promise<Gate> {
  const known = hosts.length ? hosts : [REGISTRY];
  const open = new Set<net.Socket>();
  let met: boolean | null = null;
  let inner = false;
  // Each program of this Mac can call the port, also a check of another task that runs at the
  // same time. So the gate passes on only what comes with its word.
  const pass = crypto.randomBytes(16).toString('hex');
  let word: string | null = `Basic ${Buffer.from(`x:${pass}`).toString('base64')}`;
  const hold = (socket: net.Socket) => {
    open.add(socket);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => open.delete(socket));
  };
  // A request that asks for no tunnel is not passed on.
  const server = http.createServer((_ask, answer) => answer.writeHead(403).end());
  server.maxConnections = HELD;
  server.on('connect', (ask, near: net.Socket, head: Buffer) => {
    hold(near);
    if (word !== null && ask.headers['proxy-authorization'] !== word) {
      near.end(
        'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="gate"\r\n\r\n',
      );
      return;
    }
    const host = any ? ask.url : known.find((one) => one === ask.url);
    // An address of IPv6 stands in brackets.
    const [, name, port] = /^\[?([^[\]]+)\]?:(\d{1,5})$/.exec(host ?? '') ?? [];
    if (!name || Number(port) > 65535) {
      near.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    met ??= false;
    const far = dial(name, Number(port));
    hold(far);
    // macOS itself goes on for more than a minute.
    const late = setTimeout(() => far.destroy(), wait);
    far.on('error', (error) => {
      if (error instanceof Inner) inner = true;
    });
    far.on('connect', () => {
      clearTimeout(late);
      met = true;
      through = true;
      near.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      far.write(head);
      far.pipe(near);
      near.pipe(far);
    });
    let through = false;
    far.on('close', () => {
      clearTimeout(late);
      if (says && !through) near.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
      // The far side can be done before the client has read all that it sent.
      else if (through) near.destroySoon();
      else near.destroy();
    });
    near.on('close', () => far.destroy());
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const close = () => {
        server.close();
        for (const socket of open) socket.destroy();
      };
      const { port } = server.address() as net.AddressInfo;
      const free = () => void (word = null);
      resolve({ port, pass, close, free, met: () => met, inner: () => inner });
    });
  });
}

const inside = (root: string, file: string) => file === root || file.startsWith(root + path.sep);

function above(folder: string): string[] {
  const all: string[] = [];
  for (let dir = path.dirname(folder); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    all.push(dir);
  }
  return all;
}

export interface Rules {
  /**
   * install: the packages are downloaded, and no code of the repo runs. check: one script of the
   * repo runs. audit: the tool asks which packages of the lockfile have a known fault, and
   * nothing is installed. live: one script of the repo runs, and reaches the live site.
   */
  phase: 'install' | 'check' | 'audit' | 'live';
  /**
   * The only folder that the step may write to. It may read it too. An audit writes only to
   * `home` and `tmp` in it.
   */
  box: string;
  /** The folder of downloaded packages. Only the install reads and writes it. */
  cache: string;
  tools: Tools;
  /** The tool that installs the packages and runs the scripts. Not there when that is npm. */
  installer?: Installer;
  /**
   * The port of the gate: to the registry of npm for the install and for an audit, and to the
   * live site for its test. A check has none.
   */
  port?: number;
  /** The home folder of the user. */
  home: string;
  /**
   * The ports of this Mac on which a program listens now. With it, a check can open a port of
   * this Mac and call it, and these ports stay shut to it. Without it, a check can open none.
   */
  busy?: ReadonlySet<number>;
}

/**
 * Reads what netstat prints of the TCP sockets of this Mac: the ports on which a program
 * listens. null when the list has a form that GritShip does not know: a port that was not read
 * must not look like a free one.
 */
export function listenersOf(text: string): Set<number> | null {
  const rows = text.split('\n');
  const head = rows.findIndex((row) => /^Proto\s+Recv-Q\s+Send-Q\s+Local Address\s/.test(row));
  if (head < 0) return null;
  const ports = new Set<number>();
  for (const row of rows.slice(head + 1)) {
    if (!row.trim()) continue;
    const [, local, state] = /^tcp\S*\s+\d+\s+\d+\s+(\S+)\s+\S+\s+([A-Z_\d]+)\s*$/.exec(row) ?? [];
    if (!local || !state) return null;
    if (state !== 'LISTEN') continue;
    // The port stands behind the last dot of the address.
    const port = Number(/\.(\d+)$/.exec(local)?.[1]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    ports.add(port);
  }
  return ports;
}

/** The ports on which a program of this Mac listens now. null when the Mac does not say. */
async function listeners(): Promise<Set<number> | null> {
  // -l: an address of IPv6 is printed whole, so that its port is not cut off.
  const did = await exec('/usr/sbin/netstat', ['-anl', '-p', 'tcp'], {
    soft: true,
    timeout: 20_000,
  });
  return did.code === 0 ? listenersOf(did.out) : null;
}

/**
 * The rules of the sandbox for one step, in the language of `sandbox-exec`. Everything is
 * denied that no line allows. So a step cannot ask the keychain, cannot have launchd or another
 * app start a program, and cannot read what another program shows or copies.
 */
export function rules({ phase, box, cache, tools, installer, port, home, busy }: Rules): string {
  // What node, npm and the tool of the repo are made of, where that lies in a closed place: a
  // version manager keeps them in the home folder.
  const open = [
    path.dirname(path.dirname(tools.node)),
    path.dirname(path.dirname(tools.npm)),
    ...(installer ? [installer.root] : []),
  ].filter((root) => CLOSED.some((closed) => inside(closed, root)));
  const wide = open.find((root) => inside(root, home));
  if (wide) {
    const name = installer?.root === wide ? installer.name : 'node';
    throw new Error(
      `${name} is in a folder that GritShip cannot open to a check without the home folder.`,
    );
  }
  // A check and the test of the live site run a script of the repo. The two other steps ask the
  // registry of npm, and no code of the repo runs in them.
  const scripted = phase === 'check' || phase === 'live';
  const readable = [box, ...open, ...(phase === 'install' ? [cache] : [])];
  const writable =
    phase === 'audit'
      ? [path.join(box, 'home'), path.join(box, 'tmp')]
      : [box, ...(phase === 'install' ? [cache] : [])];
  // A script of the repo can call the tool by its name. That is a link most of the time, and to
  // follow a link a step has to ask what it is.
  const names =
    scripted && installer
      ? HOW[installer.name].names.map((name) => path.join(installer.bin, name))
      : [];
  const asked = [...readable.flatMap(above), ...names.flatMap((file) => [file, ...above(file)])];
  const way = [...new Set(asked)].filter((dir) => CLOSED.some((closed) => inside(closed, dir)));
  for (const file of [...readable, ...way, tools.node]) {
    // A path stands in the rules between quotes.
    if (/["\\\p{Cc}]/u.test(file))
      throw new Error('A folder has a name that the sandbox cannot take.');
  }
  const each = (kind: string, files: readonly string[]) =>
    files.map((file) => `(${kind} "${file}")`).join(' ');

  const lines = [
    '(version 1)',
    '(deny default)',
    // The install of another tool than npm starts no second program. A repo could name one: bun
    // runs the scanner that the settings of a repo name, also with install scripts off. An audit
    // starts none with any tool.
    ...(phase === 'audit' || (phase === 'install' && installer) ? [] : ['(allow process-fork)']),
    // The install and the audit start node, or the tool that is a program of its own, and
    // nothing else. A check and the test of the live site start what their script names, and
    // each program that it starts is shut in by these same rules.
    scripted
      ? '(allow process-exec)'
      : `(allow process-exec ${each('literal', [installer?.cmd[0] ?? tools.node])})`,
    '(allow signal (target same-sandbox))',
    '(allow sysctl-read)',
    // The kernel tells each program of a user what the others of that user were started with:
    // their arguments, and their environment with the keys in it. It has two ways to ask, and
    // each needs a line of its own. A step may ask about its own programs, and node ends at once
    // when it cannot. The list of the numbers is open for `lsof`, which a script can use to find
    // its own server. It then learns nothing about the others.
    '(deny sysctl-read (sysctl-name-prefix "kern.procargs"))',
    '(deny process-info*)',
    '(allow process-info* (target same-sandbox))',
    '(allow process-info-listpids)',
    // The names of the users of the Mac, which many tools ask for. No other service of the
    // system is open.
    '(allow mach-lookup (global-name "com.apple.system.opendirectoryd.libinfo"))',
    '(allow file-read*)',
    `(deny file-read* ${each('subpath', CLOSED)})`,
    `(allow file-read* (regex #"${BREWED}"))`,
    `(allow file-read-metadata (regex #"${BREWED_WAY}"))`,
    // A program asks what the folders above its own are. It gets no list of what is in them.
    `(allow file-read-metadata ${each('literal', way)})`,
    `(allow file-read* ${each('subpath', readable)})`,
    `(allow file-write* ${each('subpath', writable)})`,
    // A script may write to its own output by name.
    '(allow file-write-data (literal "/dev/null") (literal "/dev/stdout") (literal "/dev/stderr") (subpath "/dev/fd"))',
  ];
  if (phase !== 'audit') {
    // Tools talk to their own helpers over a socket that is a file in the box. An audit starts no
    // helper.
    lines.push(
      `(allow network-bind ${each('subpath', [box])})`,
      `(allow network-outbound ${each('subpath', [box])})`,
    );
  }
  if (phase === 'check' && busy) {
    // A test starts a server on a port of this Mac and calls it. A port on which a program
    // listens stays shut: a database or a browser there would take orders from a check. The last
    // line that fits a call counts, so these lines come after the one that opens all. They hold
    // because the rules deny everything first: under `(allow default)` macOS 26 lets a call to
    // some of the refused ports through.
    // The free ports are not named one by one: the sandbox then needs seconds to read its rules,
    // each time that a check starts.
    lines.push(
      '(allow network-bind (local ip "localhost:*"))',
      '(allow network-inbound (local ip "localhost:*"))',
      '(allow network-outbound (remote tcp "localhost:*"))',
      ...[...busy].map((one) => `(deny network-outbound (remote tcp "*:${String(one)}"))`),
    );
  }
  if (phase === 'install' || phase === 'audit') {
    if (typeof port !== 'number' || !Number.isInteger(port)) {
      throw new Error(`The ${phase} has no gate to the registry of npm.`);
    }
    // The gate, and through it the registry of npm. No code of the repo runs in this step.
    lines.push(`(allow network-outbound (remote tcp "localhost:${port}"))`);
  }
  if (phase === 'live') {
    if (typeof port !== 'number' || !Number.isInteger(port)) {
      throw new Error('The test of the live site has no gate to it.');
    }
    // The gate, and through it the live site. Code of the repo runs in this step, so the gate is
    // all that keeps it from every other computer.
    lines.push(`(allow network-outbound (remote tcp "localhost:${port}"))`);
  }
  return lines.join('\n') + '\n';
}

export interface Shut extends Pick<Rules, 'phase' | 'cache' | 'tools' | 'installer' | 'port'> {
  /** A folder of GritShip's own. `box` in it is what the step may read and write: repo, tmp and home. */
  base: string;
  /** The program and its arguments. */
  cmd: readonly string[];
  /** How long the step may run. */
  minutes: number;
  /** The word of the gate at `port`. */
  pass?: string;
  /** The address of the live page, for the test of the live site. */
  url?: string;
  /** Settings of this step alone. They win over what each step gets. */
  env?: Record<string, string>;
  /**
   * How many letters of what it prints are kept: of the beginning, and the newest ones. Without
   * both, more of each than the screen shows.
   */
  first?: number;
  last?: number;
  /** Gets each whole line of the standard output as it comes, also one that is not kept. */
  heard?: (line: string) => void;
}

/** Runs one program shut in, in the copy of the repo. Returns how it ended and what is kept of what it printed. */
export async function shut({
  phase,
  base,
  cmd,
  tools,
  installer,
  cache,
  minutes,
  port,
  pass,
  url,
  env: extra = {},
  last,
  // Alone, `last` is all that a step gets: an audit reads what it kept as data.
  first = last === undefined ? PRINTED / 2 : 0,
  heard,
}: Shut): Promise<ExecResult> {
  const box = path.join(base, 'box');
  const home = path.join(box, 'home');
  // The rules are beside the box and not in it, where the step could write.
  const file = path.join(base, `${phase}.sb`);
  // Asked anew for each check: a program can begin to listen between two of them. When the Mac
  // does not say which ports are taken, a check gets none.
  const busy = phase === 'check' ? ((await listeners()) ?? undefined) : undefined;
  fs.writeFileSync(
    file,
    rules({ phase, box, cache, tools, installer, port, home: os.homedir(), busy }),
  );
  const own = installer ? [installer.bin] : [];
  const env: Record<string, string> = {
    PATH: [tools.bin, ...own, '/usr/bin', '/bin', '/usr/sbin', '/sbin', ...PLACES].join(':'),
    // An empty home folder: no settings of the user and none of their sign-ins.
    HOME: home,
    TMPDIR: path.join(box, 'tmp'),
    LANG: 'en_US.UTF-8',
    CI: '1',
    // Distinguish this offline, script-free install from a normal CI runner.
    ...(phase === 'check' && { GRITSHIP_ISOLATED_CHECK: '1' }),
    NO_COLOR: '1',
    NEXT_TELEMETRY_DISABLED: '1',
    ASTRO_TELEMETRY_DISABLED: '1',
    npm_config_cache: phase === 'install' ? cache : path.join(home, '.npm'),
    npm_config_userconfig: path.join(home, '.npmrc'),
    npm_config_globalconfig: path.join(home, 'npmrc'),
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
    // The git of Homebrew ends when it finds its settings for all users and cannot read them.
    GIT_CONFIG_NOSYSTEM: '1',
  };
  const proxy = `http://${pass ? `x:${pass}@` : ''}127.0.0.1:${String(port)}`;
  // The two steps that ask the registry of npm, and run no code of the repo.
  const asks = phase === 'install' || phase === 'audit';
  if (asks) {
    // No package runs a script of its own at install, and npm starts no git. These win over
    // an .npmrc in the repo.
    env['npm_config_ignore_scripts'] = 'true';
    env['npm_config_git'] = '/usr/bin/false';
    env['npm_config_proxy'] = env['npm_config_https_proxy'] = proxy;
    env['npm_config_noproxy'] = '';
  }
  if (installer) {
    const how = HOW[installer.name];
    Object.assign(env, how.env({ cache }));
    if (asks) {
      Object.assign(
        env,
        { HTTPS_PROXY: proxy },
        how.atInstall({ cache, major: installer.major, proxy }),
      );
    }
  }
  if (phase === 'live') {
    // Some programs read one name of the proxy, and some the other. node reads neither before the
    // last line tells it to. The gate passes on https alone, so there is no proxy for http: the
    // refusal of the gate would look like an answer of the site.
    Object.assign(env, {
      LIVE_URL: url ?? '',
      HTTPS_PROXY: proxy,
      https_proxy: proxy,
      NODE_USE_ENV_PROXY: '1',
    });
  }
  Object.assign(env, extra);
  // `env -i` gives the step these values and nothing of the app's own environment, which can
  // hold keys.
  const values = Object.entries(env).map(([name, value]) => `${name}=${value}`);
  return exec('/usr/bin/env', ['-i', ...values, SANDBOX, '-f', file, ...cmd], {
    cwd: path.join(box, 'repo'),
    timeout: minutes * 60_000,
    soft: true,
    // More of both parts than the screen shows: `printed` takes out what is no text, and cuts then.
    first,
    last: last ?? PRINTED,
    heard,
    sweep: true,
  });
}

/**
 * Reads what launchd prints as its marks for the services of the user. true: the service is
 * marked as switched off. null when the list has a form that GritShip does not know: launchd
 * promises no form for what it prints, and no mark read must not look like no mark.
 */
export function marksOf(text: string): Map<string, boolean> | null {
  const rows = text.split('\n');
  const head = rows.findIndex((row) => row.trim() === 'disabled services = {');
  if (head < 0) return null;
  const marks = new Map<string, boolean>();
  let unread = 0;
  // A name can be made to print as a row that closes the list. So every row after the head counts.
  for (const row of rows.slice(head + 1)) {
    const [, name, state] = /"(.+)" => (\w+)/.exec(row) ?? [];
    // An older macOS prints true and false.
    const off = state === 'disabled' || state === 'true';
    if (!name || (!off && state !== 'enabled' && state !== 'false')) {
      if (row.trim() && row.trim() !== '}') unread++;
      continue;
    }
    // A name can be made to print as a row of its own. The mark that does harm counts then.
    marks.set(name, off || marks.get(name) === true);
  }
  return marks.size === 0 && unread > 0 ? null : marks;
}

/** The services whose mark is another one now than before. */
export function switched(before: Map<string, boolean>, now: Map<string, boolean>): Mark[] {
  const all: Mark[] = [];
  for (const [label, off] of now) {
    const was = before.get(label) ?? null;
    // A name that is cut can stand in no command, and the three dots say that it is cut.
    const name = label.length > 200 ? `${label.slice(0, 199)}…` : label;
    if (was !== off) all.push({ name, off, was });
  }
  return all;
}

/** How many changed marks are named one by one. */
const NAMED = 20;

/** Asks launchd, as GritShip itself and outside every box. null when it gave no answer. */
async function launchd(args: readonly string[]): Promise<string | null> {
  const did = await exec('/bin/launchctl', args, { soft: true, timeout: 20_000 });
  return did.code === 0 ? did.out : null;
}

export interface Io {
  tools: () => Tools | null;
  installer: (name: Other, node: string) => Installer | null;
  gate: (...hosts: string[]) => Promise<Pick<Gate, 'port' | 'close'> & Partial<Gate>>;
  shut: (step: Shut) => Promise<ExecResult>;
  /** Runs launchctl with these arguments and returns what it printed, or null. */
  launchd: (args: readonly string[]) => Promise<string | null>;
  /** True while too little is free on the disk for a copy and its packages. */
  full: () => Promise<boolean>;
  /** Where the copy is made. */
  temp: string;
  /** Where downloaded packages are kept from one install to the next, in a folder for each tool. */
  caches: string;
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** What is shown of what a step printed, with the folder of the copy as a dot. */
function said(did: ExecResult, repo: string, minutes: number): string | null {
  // Half of the room for each of the two streams, less the room for a line of GritShip's own.
  const room = PRINTED / 2 - 50;
  const parts = [did.out, did.err].map((part) => printed(part.replaceAll(repo, '.'), room));
  if (did.code === 124) parts.push(`It ran for ${minutes} minutes and was stopped.`);
  if (did.code === 127) parts.push('It could not be started.');
  return parts.filter(Boolean).join('\n\n') || null;
}

/** The test of the owner: a script of the repo that runs against the live site. */
export interface Live {
  /** The name of the script in package.json. */
  script: string;
  /** The address of the live page. The script gets it, and nothing else that it could not read. */
  url: string;
  /** The hosts that the script can reach, each with its port. */
  hosts: readonly string[];
}

/**
 * How much of the output of a script is read for how many tests ran. Of more than that, the part
 * that is missing could name the tests that did.
 */
const READ = 200_000;

/** A named test is expected even if its file is missing from the checkout. */
const isEmpty = async (did: ExecResult, repo: string, named = false): Promise<boolean> =>
  did.code === 0 &&
  did.out.length < READ &&
  did.err.length < READ &&
  ranNone(`${did.out}\n${did.err}`) &&
  (named || (await hasTests(repo)));

/** What a program prints that found no room on the disk. */
const NO_ROOM = /ENOSPC|no space left on device/i;

/** How many minutes the test of the live site may run. A release that does harm stays for as long. */
const LIVE = 5;

/**
 * Why the test of the live site did not run, although it was started, or null when it did. A test
 * that did not run says nothing about the site, so it must not look like one that failed.
 */
function unstarted(did: ExecResult): string | null {
  // The sandbox says so in these words when it does not take the step.
  if (did.code && did.err.startsWith('sandbox-exec: ')) return did.err;
  // The shell ends with 127 when a program is not there, and with 126 when it may not start it.
  // pnpm 11 makes a 1 of a 127. It then prints no number, and it prints one for every other end.
  const lost = did.out.trimEnd().endsWith('[ELIFECYCLE] Command failed.');
  if (did.code !== 126 && did.code !== 127 && !lost) return null;
  const said = /^.*(?:command not found|No such file or directory|Permission denied).*$/m;
  return (
    said.exec(did.err)?.[0] ?? said.exec(did.out)?.[0] ?? 'a program that it names did not start'
  );
}

// The copies that a check or an audit uses now.
const copies = new Set<string>();

/** Makes a folder of GritShip's own with a box in it for a copy of a repo. `drop` removes it. */
export function box(temp: string, name: string): string {
  // The rules of the sandbox name folders as they are behind every link.
  const base = fs.realpathSync(fs.mkdtempSync(path.join(temp, name)));
  copies.add(base);
  for (const dir of ['repo', 'tmp', 'home']) {
    fs.mkdirSync(path.join(base, 'box', dir), { recursive: true });
  }
  return base;
}

/**
 * Removes such a folder. With the packages of a repo it holds tens of thousands of files, and the
 * app must not stand still for that. It is forgotten only when it is gone: a quit of the app in
 * between leaves the rest to `tidy`.
 */
export async function drop(base: string): Promise<void> {
  try {
    await fs.promises.rm(base, { recursive: true, force: true });
    copies.delete(base);
  } catch {
    // `tidy` tries it once more. What cannot be removed at all stays in the temporary folder.
  }
}

/**
 * Removes the copy of each check and of each audit that still runs. The app calls it when it
 * quits, after it stopped the programs: such a check is never told that its step ended, so it
 * removes nothing itself.
 */
export function tidy(): void {
  for (const base of copies) {
    try {
      fs.rmSync(base, { recursive: true, force: true });
    } catch {
      // What cannot be removed stays in the temporary folder. A later start tries it again.
    }
  }
  copies.clear();
}

/** Recognize only fixed test forms from a task's acceptance criteria. Never run its text. */
function requestedTests(done: string) {
  const tests = new Map<string, { name: string; by: 'npm' | 'pnpm'; args: string[] }>();
  for (const match of done.matchAll(
    /\b(?:npm test -- ([\w./-]*\w)|pnpm --filter ([\w@./-]+) test)(?=$|\s|[`),]|\.(?:\s|$))/g,
  )) {
    const [name, file, pkg] = match;
    // The board keeps 64 characters per step. A truncated name cannot serve as evidence.
    if (name.length > 64) continue;
    if (file && /^(?:\w[\w.-]*\/)*\w[\w.-]*\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file))
      tests.set(name, { name, by: 'npm', args: ['run', 'test', '--', file] });
    if (pkg && /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(pkg))
      tests.set(name, {
        name,
        by: 'pnpm',
        args: ['--filter', pkg, '--fail-if-no-match', 'run', 'test'],
      });
    if (tests.size === 2) break;
  }
  return [...tests.values()];
}

export function focusedSteps(done: string) {
  const tests = requestedTests(done);
  const names = tests.map((t) => t.name);
  // A workspace typecheck can build the local packages imported by the named tests.
  if (tests.some((t) => t.by === 'pnpm') && /\bpnpm typecheck\b/.test(done))
    names.unshift('typecheck');
  return names;
}

/** What a run of the checks is told beside the copy. */
export interface Asked {
  report?: boolean;
  /** Exact regression files from the change and previous releases. */
  regressions?: readonly string[];
  /** The only file added to the clean baseline during reproduction. */
  overlay?: string;
  /** Task criteria for the change or a Sentinel merge preview. */
  verify?: string;
  /** Evidence only. Never replace the task's full checks with this result. */
  focused?: boolean;
  /** The scripts to run. Without it, each check that the repo has. */
  only?: readonly string[];
  /**
   * Asked when a script failed. True when it fails on the repo without the change too: the
   * step is marked so, and the checks go on. Without it, the checks end at the first failure.
   */
  alone?: (name: string) => Promise<boolean>;
  /** Gets the copy of the repo after its build passed, before the copy goes. */
  built?: (repo: string) => Promise<void>;
  /**
   * Scripts of the repo that are no check: commands of a site that make or test a part of a page.
   * They run in this order, each shut in as a check is, and no check runs in their copy: it holds
   * all that they wrote, and a change gets only a part of that. One that fails ends the run as a
   * check that fails does, and `alone` is not asked about it. The checks that were asked for
   * stand in `left` then, since none of them ran. One that the copy does not have is left out.
   * When all ended well, `wrote` gets the copy and the files that they wrote in it, and `base`,
   * the folder of GritShip that holds the copy: a file with its path in it is of use on this Mac
   * alone. A link that they made is in the list as itself. null: the copy holds too many files to
   * tell, or a folder that cannot be read. One that passed leaves no step in the result, since it
   * is no check, so the result of such a run has none. A repo without a check still ends as one,
   * whatever `only` says, and runs none of them: nothing could judge what they wrote. `live`,
   * `focused` and `overlay` are runs for one answer, and leave them out.
   */
  site?: {
    scripts: readonly string[];
    wrote: (repo: string, files: readonly string[] | null, base: string) => Promise<void>;
  };
}

/** A copy with more files than this is not looked through: it would hold the checks up for too long. */
const LOOKED = 60_000;

/**
 * What tells each file of a copy from the same file after something wrote it, by its path. Only
 * asked of the disk, so no file is opened. `node_modules` is left out at any depth, since a tool
 * keeps its cache there, and so is `.git`. null when nobody can say.
 */
export async function states(repo: string, most = LOOKED): Promise<Map<string, string> | null> {
  const all = new Map<string, string>();
  const folders = [''];
  try {
    for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
      const entries = await fs.promises.readdir(path.join(repo, folder), { withFileTypes: true });
      const files: string[] = [];
      for (const entry of entries) {
        const file = path.join(folder, entry.name);
        // A link counts as itself and is never followed.
        if (entry.isFile() || entry.isSymbolicLink()) files.push(file);
        else if (entry.isDirectory() && !['node_modules', '.git'].includes(entry.name))
          folders.push(file);
      }
      if (all.size + files.length > most) return null;
      await Promise.all(
        files.map(async (file) => {
          const { size, mtimeMs, ctimeMs } = await fs.promises.lstat(path.join(repo, file));
          all.set(file, [size, mtimeMs, ctimeMs].join());
        }),
      );
    }
  } catch {
    // A command can leave a folder that nobody may read, and a program that it left can still write.
    return null;
  }
  return all;
}

// A scripts directory can contain unrelated tools. Require an established Node suite
// and capture its complete file list before the installer or any check can change it.
function standaloneTests(repo: string) {
  const dir = path.join(repo, 'scripts');
  if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
  const files = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.test.mjs'))
    .sort();
  if (!files.some((name) => !regressionId(name))) return;
  for (const name of files) {
    if (!/^[\w.-]+$/.test(name) || !plain(dir, name)) return;
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    if (!/^import[ \t]+(?:[^\n;]+\s+from\s+)?['"]node:test['"]/m.test(text)) return;
  }
  return files.map((name) => 'scripts/' + name);
}

// Node's default reporter names individual tests, not their files. Check exact
// membership in a simple glob list without interpreting shell commands.
function nodeSuite(repo: string, file: string) {
  if (!regressionId(file) || !file.endsWith('.test.mjs')) return false;
  try {
    const target = path.join(repo, file);
    const folder = path.dirname(path.dirname(target));
    if (fs.realpathSync(target) !== target || !plain(repo, file) || !plain(folder, 'package.json'))
      return false;
    const manifest: unknown = JSON.parse(
      fs.readFileSync(path.join(folder, 'package.json'), 'utf8'),
    );
    const test = isRecord(manifest) && isRecord(manifest.scripts) && manifest.scripts.test;
    if (typeof test !== 'string') return false;
    const [node, flag, ...patterns] = test.trim().split(/[ \t]+/);
    return (
      node === 'node' &&
      flag === '--test' &&
      patterns.every((p) => /^(?:[\w-]+\/)+\*\.test\.mjs$/.test(p)) &&
      patterns.includes(path.basename(path.dirname(file)) + '/*.test.mjs')
    );
  } catch {
    return false;
  }
}

function nodeEvidence({ code, out }: ExecResult) {
  if (!out.startsWith('TAP version 13\n') || out.length >= READ) return;
  const counts =
    /\n# tests (\d+)\n# suites \d+\n# pass (\d+)\n# fail (\d+)\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms [\d.]+\s*$/.exec(
      out,
    );
  if (!counts || !Number(counts[1]) || Number(counts[2]) + Number(counts[3]) !== Number(counts[1]))
    return;
  if (code === 0 && counts[1] === counts[2] && counts[3] === '0') return 'passed';
  if (code === 1 && counts[3] === '1' && /^\s+code: 'ERR_ASSERTION'$/m.test(out))
    return 'assertion';
  return;
}

/**
 * Runs the checks of a project on a copy of a change. `fill` writes the copy into the folder
 * that it is given. The packages are installed first, as the lockfile names them, and then the
 * checks run one after the other until one fails because of the change.
 */
export async function check(
  fill: (to: string) => Promise<void>,
  io: Partial<Io> = {},
  live?: Live,
  asked: Asked = {},
): Promise<Checks> {
  const at: Io = {
    tools,
    installer,
    gate,
    shut,
    launchd,
    full,
    temp: os.tmpdir(),
    caches: path.join(os.homedir(), '.cache', 'gritship'),
    ...io,
  };
  const now = () => new Date().toISOString();
  const no = (why: Unchecked, detail: string | null = null): Checks => ({
    ran: false,
    at: now(),
    why,
    detail,
  });
  const found = at.tools();
  if (!found) return no('tools');
  if (await at.full()) return no('space');
  /**
   * True when a step ended because the disk got full. That says nothing about the change. The words
   * alone do not tell: a test of the repo can print them on a disk with room.
   */
  const crowded = async (...said: string[]) => NO_ROOM.test(said.join('\n')) && (await at.full());
  const broke = async (error: unknown): Promise<Checks> =>
    (await crowded(reason(error))) ? no('space') : no('failed', short(reason(error)));
  let base: string | null = null;
  try {
    base = box(at.temp, 'gritship-check-');
    const repo = path.join(base, 'box', 'repo');
    await fill(repo + path.sep);
    const extra = requestedTests(asked.verify ?? '');
    const inspectTest =
      !live &&
      (asked.report || extra.length > 0 || !!asked.regressions || asked.only?.includes('test'));
    const site = live || asked.focused || asked.overlay ? undefined : asked.site;
    // Of the checks that were asked for, such a run only says that they did not run. And asked with
    // none of them, a repo without a check could not be told from any other.
    const todo = plan(repo, live ? [live.script] : site ? undefined : asked.only, inspectTest);
    if (!todo.ok) return no(todo.why, todo.detail);
    const named = scriptsOf(repo) ?? {};
    const makers = site?.scripts.filter((name) => runs(named, name)) ?? [];
    const suites = [...new Set(asked.overlay ? [asked.overlay] : asked.regressions)].filter(
      (file) => (regressionId(file) && todo.nodeTests?.includes(file)) || nodeSuite(repo, file),
    );
    if (asked.focused && !extra.length) return no('failed', 'No supported focused tests.');
    // The gate passes on https alone. A script would fail there and say nothing about the site.
    if (live && !live.url.startsWith('https:')) {
      return no(
        'failed',
        'the address of the live page does not begin with https, and a script reaches no other',
      );
    }
    const own = todo.by === 'npm' ? undefined : at.installer(todo.by, found.node);
    if (own === null) return no('tools', todo.by);
    const how = own && HOW[own.name];
    const kept = how?.boxed
      ? path.join(base, 'box', 'home', '.yarn', 'berry')
      : path.join(at.caches, how?.program ?? 'npm');
    fs.mkdirSync(kept, { recursive: true });
    const cache = fs.realpathSync(kept);
    const start = own?.cmd ?? [found.node, found.npm];
    const install = how?.install({ cache, major: own?.major ?? null }) ?? ['ci'];
    const hosts = how?.host ? [REGISTRY, how.host] : [];
    const step = (
      phase: Shut['phase'],
      args: string[],
      minutes: number,
      door?: Partial<Pick<Gate, 'port' | 'pass'>>,
      program: readonly string[] = start,
      heard?: Shut['heard'],
    ): Promise<ExecResult> => {
      // The owner stopped the project before this step. A stop ends the program that runs, and
      // it can find the checks where none does. The step ends like one that was stopped.
      if (halted()) return Promise.resolve({ code: 130, out: '', err: 'Stopped by user.' });
      return at.shut({
        phase,
        base: base ?? '',
        cmd: [...program, ...args],
        tools: found,
        installer: own,
        cache,
        minutes,
        port: door?.port,
        pass: door?.pass,
        url: phase === 'live' ? live?.url : undefined,
        ...(phase === 'install' ? {} : { first: PRINTED / 2, last: READ }),
        heard,
      });
    };

    const nodeTests = (files: string[], minutes: number) =>
      step(
        'check',
        ['--test', '--test-reporter=tap', ...files.map((file) => './' + file)],
        minutes,
        undefined,
        [found.node],
      );

    const run = async (): Promise<Checks> => {
      // The gate is open for the install and for no check.
      const door = await at.gate(...hosts);
      if (mute(own)) door.free?.();
      const installed = await step('install', install, 10, door).finally(door.close);
      // The owner stopped the step. A step that did not end has neither passed nor failed, so
      // nothing is written down as a failure, and nothing follows from one: nobody is asked to
      // correct the change, and no release is undone.
      const stopped = () => no('failed', 'They were stopped');
      if (installed.code === 130) return stopped();
      if (installed.code !== 0) {
        if (await crowded(installed.out, installed.err)) return no('space');
        return no('install', said(installed, repo, 10));
      }
      if (live) {
        // A gate of its own: the script cannot reach the registry, and no install the live site.
        const way = await at.gate(...live.hosts);
        const began = Date.now();
        const did = await step('live', ['run', live.script], LIVE, way).finally(way.close);
        if (did.code === 130) return stopped();
        if (did.code !== 0 && (await crowded(did.out, did.err))) return no('space');
        const why = unstarted(did);
        if (why) return no('failed', short(why));
        const ok = did.code === 0;
        // In a private network with names of its own the site can have an address of that network.
        // The gate passes nothing on there, so the script never saw the site.
        if (!ok && way.inner?.()) {
          return no(
            'failed',
            'the site has an address in the network of this Mac, and the script reaches the internet alone',
          );
        }
        const secs = Math.round((Date.now() - began) / 1000);
        const one: Step = {
          name: live.script,
          ok,
          secs,
          out: ok ? null : said(did, repo, LIVE),
          ...((await isEmpty(did, repo)) ? { empty: true } : {}),
        };
        return { ran: true, at: now(), steps: [one], left: [] };
      }
      const extras = extra.map((t) => t.name);
      if (site) {
        const before = await states(repo);
        for (const [n, name] of makers.entries()) {
          const began = Date.now();
          const did = await step('check', ['run', name], 15);
          if (did.code === 130 || halted()) return stopped();
          if (did.code === 0) continue;
          if (await crowded(did.out, did.err)) return no('space');
          const secs = Math.round((Date.now() - began) / 1000);
          return {
            ran: true,
            at: now(),
            steps: [{ name, ok: false, secs, out: said(did, repo, 15) }],
            left: [
              ...makers.slice(n + 1),
              ...todo.scripts.filter((script) => asked.only?.includes(script) ?? true),
              ...extras,
            ],
          };
        }
        const after = before && (await states(repo));
        const wrote =
          after && [...after].flatMap(([file, as]) => (before.get(file) === as ? [] : file));
        await site.wrote(repo, wrote, base ?? '');
        return halted() ? stopped() : { ran: true, at: now(), steps: [], left: [] };
      }
      const steps: Step[] = [];
      // A filtered app test bypasses the root build graph. Prepare libraries in
      // conventional pnpm workspaces without running the blocked application build.
      if (
        asked.focused &&
        todo.by === 'pnpm' &&
        extra.some((t) => t.by === 'pnpm') &&
        todo.scripts.includes('build') &&
        ['pnpm-workspace.yaml', 'packages', 'apps'].every((file) =>
          fs.existsSync(path.join(repo, file)),
        )
      ) {
        const built = await step(
          'check',
          ['--filter', './packages/*', 'run', '--if-present', 'build'],
          15,
        );
        if (built.code === 130 || halted()) return stopped();
        if (built.code !== 0)
          return no('failed', 'Workspace libraries could not be built for the focused test.');
      }
      const scripts = asked.focused
        ? todo.scripts.filter(
            (s) => s === 'typecheck' && focusedSteps(asked.verify ?? '').includes(s),
          )
        : todo.scripts;
      for (const [n, name] of scripts.entries()) {
        const began = Date.now();
        const flags =
          asked.report && todo.vitest === 'default' && name === 'test'
            ? [...(todo.by === 'npm' ? ['--'] : []), '--reporter=verbose']
            : [];
        const standalone = name === 'test' && todo.nodeTests;
        // A reporter that prints a line for each test prints more than is kept, so the pass of a
        // file is read as it comes too. The room counts files and not lines, or the tests of one
        // file could fill it.
        const passed = new Set<string>();
        const read = (text: string) => {
          for (const file of passedFiles(text)) if (passed.size < 500) passed.add(file);
        };
        const did = standalone
          ? await nodeTests(standalone, 15)
          : await step(
              'check',
              ['run', name, ...flags],
              15,
              undefined,
              undefined,
              name === 'test' ? read : undefined,
            );
        if (did.code === 130) return stopped();
        const ok = did.code === 0;
        if (!ok && (await crowded(did.out, did.err))) return no('space');
        const secs = Math.round((Date.now() - began) / 1000);
        // What is made of the build is no part of the checks, and must not end them.
        if (ok && name === 'build') await asked.built?.(repo).catch(() => {});
        // A script that fails without the change too says nothing about the change. When that
        // cannot be learned, the failure counts as one of the change.
        const alone = !ok && (await asked.alone?.(name).catch(() => false)) === true;
        // The stop ended that run too, so nobody knows whether the change broke the check.
        if (halted()) return stopped();
        if (ok && name === 'test') read(did.out + '\n' + did.err);
        const regressions =
          ok && name === 'test' ? [...passed].filter((file) => !suites.includes(file)) : [];
        let assertion: string | undefined;
        if (name === 'test' && (ok || asked.overlay)) {
          const deadline = Date.now() + 3 * 60_000;
          for (const file of suites) {
            if (Date.now() >= deadline || halted()) break;
            const single = await nodeTests([file], 1);
            if (single.code === 130 || halted()) return stopped();
            const evidence = nodeEvidence(single);
            if (ok && evidence === 'passed') regressions.push(file);
            if (did.code === 1 && file === asked.overlay && evidence === 'assertion')
              assertion = file;
          }
        }
        steps.push({
          ...(assertion && { assertion }),
          ...(regressions.length && { regressions }),
          name,
          ok,
          secs,
          out: ok ? null : said(did, repo, 15),
          ...(alone ? { alone: true as const } : {}),
          ...((standalone && ok ? nodeEvidence(did) !== 'passed' : await isEmpty(did, repo))
            ? { empty: true as const }
            : {}),
        });
        if (!ok && !alone) {
          return {
            ran: true,
            at: now(),
            steps,
            left: [...scripts.slice(n + 1), ...extras],
          };
        }
      }
      for (const [n, test] of extra.entries()) {
        if (test.by !== todo.by || (test.by === 'npm' && !todo.vitest))
          return no('failed', 'Cannot confirm this test with the project’s test runner.');
        const began = Date.now();
        const did = await step('check', test.args, 15);
        if (did.code === 130 || halted()) return stopped();
        const ok = did.code === 0;
        const empty = await isEmpty(did, repo, true);
        steps.push({
          name: test.name,
          ok,
          secs: Math.round((Date.now() - began) / 1000),
          out: ok ? null : said(did, repo, 15),
          ...(empty && { empty: true as const }),
        });
        if (!ok || empty)
          return { ran: true, at: now(), steps, left: extra.slice(n + 1).map((t) => t.name) };
      }
      return { ran: true, at: now(), steps, left: [] };
    };

    // The sandbox does not keep a step from one thing outside its box: it can ask launchd to
    // mark a background service of the user as switched off or on. So GritShip reads the
    // marks before and after, and says which ones changed. It changes none itself.
    const marks = async () => {
      const text = await at.launchd(['print-disabled', `user/${String(os.userInfo().uid)}`]);
      return text === null ? null : marksOf(text);
    };
    const before = await marks();
    const done = await run().catch(broke);
    const after = await marks();
    // No word of marks must mean that none changed, and not that nobody could look.
    if (!before || !after) return { ...done, marks: 'unread' };
    const all = switched(before, after);
    if (!all.length) return done;
    // Of many, a service that runs now and was switched off is named before the others.
    const listed = all.length > NAMED ? ((await at.launchd(['list'])) ?? '') : '';
    const loaded = new Set(listed.split('\n').map((row) => row.split('\t')[2] ?? ''));
    const rank = (mark: Mark) => (mark.off ? 0 : 2) + (loaded.has(mark.name) ? 0 : 1);
    all.sort((one, other) => rank(one) - rank(other));
    return {
      ...done,
      marks: { changed: all.slice(0, NAMED), more: Math.max(0, all.length - NAMED) },
    };
  } catch (error) {
    return await broke(error);
  } finally {
    if (base) await drop(base);
  }
}
