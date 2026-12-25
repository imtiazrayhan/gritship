// The checks of a project: its own lint, type check, tests and build, run on a copy of a change
// that Forge made. These commands come from the repo, and an AI has just written in that repo.
// So each one runs shut in by the sandbox of the Mac. It reads and writes the copy and nothing
// that belongs to the user, it has no network, and it can start nothing outside. The copy is
// thrown away afterwards.
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Checks, Mark, Step, Unchecked } from '../../shared/board';
import { isRecord } from './ask';
import { printed, PRINTED } from './board';
import { exec, type ExecResult } from './exec';
import { short } from './profile';

/** The scripts of package.json that are checks, in the order in which they run. */
export const KNOWN = ['lint', 'typecheck', 'test', 'build'] as const;

const SANDBOX = '/usr/bin/sandbox-exec';

/** Where Homebrew and the installer of Node.js put node and npm. An app that the Finder started has neither on its PATH. */
const PLACES = ['/opt/homebrew/bin', '/usr/local/bin'];

/** Where node and npm are on this Mac. */
export interface Tools {
  /** The folder in which they were found. It leads the PATH of a check. */
  bin: string;
  /** The program itself, behind every link. */
  node: string;
  /** The script of npm, which node runs. */
  npm: string;
}

/** Finds node and npm: on the PATH of the app first, then in the usual places. */
export function tools(
  dirs: readonly string[] = [...(process.env['PATH'] ?? '').split(':'), ...PLACES],
): Tools | null {
  for (const bin of dirs) {
    if (!path.isAbsolute(bin)) continue;
    try {
      const node = fs.realpathSync(path.join(bin, 'node'));
      const npm = fs.realpathSync(path.join(bin, 'npm'));
      // npm is a script that node runs. What a version manager puts in its place is a program
      // of its own, which node cannot run.
      if (/\.c?js$/.test(npm)) return { bin, node, npm };
    } catch {
      // Not in this folder.
    }
  }
  return null;
}

/** Which checks a repo has, or why GritShip runs none. */
export type Plan =
  { ok: true; scripts: string[] } | { ok: false; why: 'none' | 'manager'; detail: string | null };

const LOCKS: readonly (readonly [string, string])[] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
];

/** Reads from a copy of a repo which of its scripts are checks, and whether npm can install its packages. */
export function plan(repo: string): Plan {
  // A link is not followed: it could lead to a file of the user, and GritShip is not shut in.
  const plain = (name: string) => {
    const file = fs.lstatSync(path.join(repo, name), { throwIfNoEntry: false });
    return file?.isFile() === true && file.size <= 1_000_000;
  };
  let scripts: unknown = null;
  try {
    const all: unknown = plain('package.json')
      ? JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'))
      : null;
    scripts = isRecord(all) ? all['scripts'] : null;
  } catch {
    // A package.json that cannot be read names no check.
  }
  const named = isRecord(scripts) ? scripts : {};
  const found = KNOWN.filter((name) => {
    const script = named[name];
    return typeof script === 'string' && script.trim() !== '';
  });
  if (!found.length) return { ok: false, why: 'none', detail: null };
  // Only what a lockfile names is installed: the same packages each time, and no newer ones.
  if (plain('package-lock.json') || plain('npm-shrinkwrap.json'))
    return { ok: true, scripts: found };
  return { ok: false, why: 'manager', detail: LOCKS.find(([file]) => plain(file))?.[1] ?? null };
}

/**
 * The places that a step may not read: the folders of the users, other disks, the keychains,
 * the temporary folders, where other programs keep their files, and where Homebrew keeps the
 * data of the databases that it runs.
 */
const CLOSED = [
  '/Users',
  '/Volumes',
  '/Network',
  '/private/tmp',
  '/private/var/tmp',
  '/private/var/folders',
  '/Library/Keychains',
  '/opt/homebrew/var',
  '/usr/local/var',
];

/** The only computer that the install reaches: the registry of npm. */
const REGISTRY = 'registry.npmjs.org:443';

export interface Gate {
  /** The port of this Mac that the gate listens on. */
  port: number;
  close: () => void;
}

/**
 * Opens a gate to the registry of npm on a port of this Mac. The install is shut in so that it
 * reaches this port and nothing else, and the gate passes https on, unread, to the registry and
 * to no other host. So nothing that a repo holds, such as an address in its lockfile, can have
 * the install talk to another computer.
 */
export function gate(host = REGISTRY): Promise<Gate> {
  const open = new Set<net.Socket>();
  const hold = (socket: net.Socket) => {
    open.add(socket);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => open.delete(socket));
  };
  // A request that asks for no tunnel is not passed on.
  const server = http.createServer((_ask, answer) => answer.writeHead(403).end());
  server.on('connect', (ask, near: net.Socket, head: Buffer) => {
    hold(near);
    if (ask.url !== host) {
      near.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const [name, port] = host.split(':');
    const far = net.connect(Number(port), name);
    hold(far);
    far.on('connect', () => {
      near.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      far.write(head);
      far.pipe(near);
      near.pipe(far);
    });
    far.on('close', () => near.destroy());
    near.on('close', () => far.destroy());
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const close = () => {
        server.close();
        for (const socket of open) socket.destroy();
      };
      resolve({ port: (server.address() as net.AddressInfo).port, close });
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
  /** install: the packages are downloaded, and no code of the repo runs. check: one script of the repo runs. */
  phase: 'install' | 'check';
  /** The only folder that the step may write to. It may read it too. */
  box: string;
  /** The folder of downloaded packages. Only the install reads and writes it. */
  cache: string;
  tools: Tools;
  /** The port of the gate to the registry of npm. Only the install has one. */
  port?: number;
  /** The home folder of the user. */
  home: string;
}

/**
 * The rules of the sandbox for one step, in the language of `sandbox-exec`. Everything is
 * denied that no line allows. So a step cannot ask the keychain, cannot have launchd or another
 * app start a program, and cannot read what another program shows or copies.
 */
export function rules({ phase, box, cache, tools, port, home }: Rules): string {
  // What node and npm are made of, where that lies in a closed place: a version manager keeps
  // them in the home folder.
  const open = [
    path.dirname(path.dirname(tools.node)),
    path.dirname(path.dirname(tools.npm)),
  ].filter((root) => CLOSED.some((closed) => inside(closed, root)));
  if (open.some((root) => inside(root, home))) {
    throw new Error(
      'node is in a folder that GritShip cannot open to a check without the home folder.',
    );
  }
  const readable = [box, ...open, ...(phase === 'install' ? [cache] : [])];
  const writable = [box, ...(phase === 'install' ? [cache] : [])];
  const way = [...new Set(readable.flatMap(above))].filter((dir) =>
    CLOSED.some((closed) => inside(closed, dir)),
  );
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
    '(allow process-fork)',
    // The install starts node and nothing else. A check starts what its script names, and
    // each program that it starts is shut in by these same rules.
    phase === 'install'
      ? `(allow process-exec ${each('literal', [tools.node])})`
      : '(allow process-exec)',
    '(allow signal (target same-sandbox))',
    '(allow sysctl-read)',
    // The names of the users of the Mac, which many tools ask for. No other service of the
    // system is open.
    '(allow mach-lookup (global-name "com.apple.system.opendirectoryd.libinfo"))',
    '(allow file-read*)',
    `(deny file-read* ${each('subpath', CLOSED)})`,
    // A program asks what the folders above its own are. It gets no list of what is in them.
    `(allow file-read-metadata ${each('literal', way)})`,
    `(allow file-read* ${each('subpath', readable)})`,
    `(allow file-write* ${each('subpath', writable)})`,
    // A script may write to its own output by name.
    '(allow file-write-data (literal "/dev/null") (literal "/dev/stdout") (literal "/dev/stderr") (subpath "/dev/fd"))',
    // Tools talk to their own helpers over a socket that is a file in the box. No other
    // network is open to a check.
    `(allow network-bind ${each('subpath', [box])})`,
    `(allow network-outbound ${each('subpath', [box])})`,
  ];
  if (phase === 'install') {
    if (typeof port !== 'number' || !Number.isInteger(port)) {
      throw new Error('The install has no gate to the registry of npm.');
    }
    // The gate, and through it the registry of npm. No code of the repo runs in this step.
    lines.push(`(allow network-outbound (remote tcp "localhost:${port}"))`);
  }
  return lines.join('\n') + '\n';
}

export interface Shut {
  phase: Rules['phase'];
  /** A folder of GritShip's own. `box` in it is what the step may read and write: repo, tmp and home. */
  base: string;
  /** The program and its arguments. */
  cmd: readonly string[];
  tools: Tools;
  cache: string;
  /** How long the step may run. */
  minutes: number;
  /** The port of the gate to the registry of npm, for the install. */
  port?: number;
}

/** Runs one program shut in, in the copy of the repo. Returns how it ended and the end of what it printed. */
export function shut({ phase, base, cmd, tools, cache, minutes, port }: Shut): Promise<ExecResult> {
  const box = path.join(base, 'box');
  const home = path.join(box, 'home');
  // The rules are beside the box and not in it, where the step could write.
  const file = path.join(base, `${phase}.sb`);
  fs.writeFileSync(file, rules({ phase, box, cache, tools, port, home: os.homedir() }));
  const env: Record<string, string> = {
    PATH: [tools.bin, '/usr/bin', '/bin', '/usr/sbin', '/sbin', ...PLACES].join(':'),
    // An empty home folder: no settings of the user and none of their sign-ins.
    HOME: home,
    TMPDIR: path.join(box, 'tmp'),
    LANG: 'en_US.UTF-8',
    CI: '1',
    NO_COLOR: '1',
    NEXT_TELEMETRY_DISABLED: '1',
    ASTRO_TELEMETRY_DISABLED: '1',
    npm_config_cache: phase === 'install' ? cache : path.join(home, '.npm'),
    npm_config_userconfig: path.join(home, '.npmrc'),
    npm_config_globalconfig: path.join(home, 'npmrc'),
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
  };
  if (phase === 'install') {
    // No package runs a script of its own at install, and npm starts no git. These win over
    // an .npmrc in the repo.
    env['npm_config_ignore_scripts'] = 'true';
    env['npm_config_git'] = '/usr/bin/false';
    env['npm_config_proxy'] = env['npm_config_https_proxy'] = `http://127.0.0.1:${String(port)}`;
    env['npm_config_noproxy'] = '';
  }
  // `env -i` gives the step these values and nothing of the app's own environment, which can
  // hold keys.
  const values = Object.entries(env).map(([name, value]) => `${name}=${value}`);
  return exec('/usr/bin/env', ['-i', ...values, SANDBOX, '-f', file, ...cmd], {
    cwd: path.join(box, 'repo'),
    timeout: minutes * 60_000,
    soft: true,
    last: PRINTED,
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
  gate: () => Promise<Gate>;
  shut: (step: Shut) => Promise<ExecResult>;
  /** Runs launchctl with these arguments and returns what it printed, or null. */
  launchd: (args: readonly string[]) => Promise<string | null>;
  /** Where the copy is made. */
  temp: string;
  /** Where downloaded packages are kept from one install to the next. */
  cache: string;
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The end of what a step printed, with the folder of the copy as a dot. */
function said(did: ExecResult, repo: string, minutes: number): string | null {
  // Half of the room for each of the two streams, less the room for a line of GritShip's own.
  const room = PRINTED / 2 - 50;
  const parts = [did.out, did.err].map((part) => printed(part.replaceAll(repo, '.'), room));
  if (did.code === 124) parts.push(`It ran for ${minutes} minutes and was stopped.`);
  if (did.code === 127) parts.push('It could not be started.');
  return parts.filter(Boolean).join('\n\n') || null;
}

/**
 * Runs the checks of a project on a copy of a change. `fill` writes the copy into the folder
 * that it is given. The packages are installed first, as the lockfile names them, and then the
 * checks run one after the other until one fails.
 */
// The copies that a check uses now.
const copies = new Set<string>();

/**
 * Removes the copy of each check that still runs. The app calls it when it quits, after it
 * stopped the programs: such a check is never told that its step ended, so it removes nothing
 * itself.
 */
export function tidy(): void {
  for (const base of copies) {
    try {
      fs.rmSync(base, { recursive: true, force: true });
    } catch {
      // What cannot be removed stays in the temporary folder, which the Mac empties by itself.
    }
  }
  copies.clear();
}

export async function check(
  fill: (to: string) => Promise<void>,
  io: Partial<Io> = {},
): Promise<Checks> {
  const at: Io = {
    tools,
    gate,
    shut,
    launchd,
    temp: os.tmpdir(),
    cache: path.join(os.homedir(), '.cache', 'gritship', 'npm'),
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
  let base: string | null = null;
  try {
    // The rules of the sandbox name folders as they are behind every link.
    base = fs.realpathSync(fs.mkdtempSync(path.join(at.temp, 'gritship-check-')));
    copies.add(base);
    const repo = path.join(base, 'box', 'repo');
    for (const dir of ['repo', 'tmp', 'home']) {
      fs.mkdirSync(path.join(base, 'box', dir), { recursive: true });
    }
    await fill(repo + path.sep);
    const todo = plan(repo);
    if (!todo.ok) return no(todo.why, todo.detail);
    fs.mkdirSync(at.cache, { recursive: true });
    const cache = fs.realpathSync(at.cache);
    const step = (phase: Shut['phase'], args: string[], minutes: number, port?: number) =>
      at.shut({
        phase,
        base: base ?? '',
        cmd: [found.node, found.npm, ...args],
        tools: found,
        cache,
        minutes,
        port,
      });

    const run = async (): Promise<Checks> => {
      // The gate is open for the install and for no check.
      const door = await at.gate();
      const installed = await step('install', ['ci'], 10, door.port).finally(door.close);
      if (installed.code !== 0) return no('install', said(installed, repo, 10));
      const steps: Step[] = [];
      for (const [n, name] of todo.scripts.entries()) {
        const began = Date.now();
        const did = await step('check', ['run', name], 15);
        const ok = did.code === 0;
        const secs = Math.round((Date.now() - began) / 1000);
        steps.push({ name, ok, secs, out: ok ? null : said(did, repo, 15) });
        if (!ok) return { ran: true, at: now(), steps, left: todo.scripts.slice(n + 1) };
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
    const done = await run().catch((error: unknown) => no('failed', short(reason(error))));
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
    return no('failed', short(reason(error)));
  } finally {
    try {
      if (base) {
        copies.delete(base);
        fs.rmSync(base, { recursive: true, force: true });
      }
    } catch {
      // What cannot be removed stays in the temporary folder, which the Mac empties by itself.
    }
  }
}
