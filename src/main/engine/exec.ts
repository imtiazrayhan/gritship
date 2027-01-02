import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { jobs } from './jobs';
import { redact } from './redact';

/**
 * Where Homebrew and many installers put programs, such as node and npm. An app that the Finder
 * started has neither folder on its PATH. An app that the Terminal started mostly has both.
 */
export const PLACES = ['/opt/homebrew/bin', '/usr/local/bin'];

/** Finds a program: on the PATH of the app first, then in the usual places. */
export function findProgram(
  name: string,
  dirs: readonly string[] = [...(process.env['PATH'] ?? '').split(':'), ...PLACES],
): string | null {
  for (const dir of dirs) {
    if (!path.isAbsolute(dir)) continue;
    const file = path.join(dir, name);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch {
      // Not in this folder.
    }
  }
  return null;
}

export interface ExecOptions {
  /** The folder the program runs in. */
  cwd?: string;
  /** Added to the app's own environment. */
  env?: Record<string, string>;
  /** Names taken out of the environment, such as an API key that would change who pays for a job. */
  unset?: readonly string[];
  /** Written to the program's standard input. */
  input?: string;
  /** For a line protocol, keep stdin open after input. A string sends the next request, null ends it. */
  nextInput?: (line: string) => string | null | undefined;
  /**
   * Milliseconds before the program, and everything that it started, is stopped. The time that
   * the Mac sleeps does not count.
   */
  timeout?: number;
  /**
   * Milliseconds that a program which is stopped gets to end by itself, before it is ended by
   * force. Without it, 3 seconds.
   */
  grace?: number;
  /** Return a failure as a result. Without it a failure is thrown. */
  soft?: boolean;
  /**
   * How many letters of each stream are kept, the newest ones. A program of a repo can print
   * without end, and only the end says how it went. Without this all are kept, and a program
   * that prints more than 64 MB is stopped: half of what it said must not pass for all of it.
   */
  last?: number;
  /**
   * How many letters of the beginning of each stream are kept beside the newest ones. The first
   * error that a check prints is there. A line says where the middle was left out.
   */
  first?: number;
  /**
   * Gets each whole line of the standard output as it comes. A tool that works for minutes
   * says in its lines what it does now. What this throws is dropped. A line of more than 64 MB
   * is left out, all of it: a part of it must not pass for the line.
   */
  heard?: (line: string) => void;
  /**
   * Stop what the program started when the program itself ends. A script of a repo can leave
   * a server behind. It would run on with nobody to stop it, and hold the step open.
   */
  sweep?: boolean;
}

export interface ExecResult {
  /** The exit code. 124: stopped for running too long. 127: the program could not start. */
  code: number;
  out: string;
  /** Without colors: it is read by people and by models, and never as data. */
  err: string;
}

/** The owner stopped the work. Nothing failed, so nothing is tried in its place. */
export class Stopped extends Error {
  constructor() {
    super('It was stopped.');
  }
}

/** One run of work in a scope, and how often the scope had been stopped when the run began. */
interface Run {
  scope: string;
  stops: number;
  /** The run in which this one began. */
  from: Run | undefined;
}

/** A program that runs, with what it started. */
interface Program {
  /** Tells it to end, and ends it by force when it has not ended in time. */
  stop: () => void;
  /** Ends it by force, now. */
  kill: () => void;
  /** True when nothing of it runs any more. */
  gone: () => boolean;
}

const running = new Set<Program>();
const scopeStore = new AsyncLocalStorage<Run>();
/** The runs that go on now. */
const runs = new Set<Run>();
const scoped = new Map<string, Set<() => void>>();
/** How often each scope was stopped since the app started. */
const stops = new Map<string, number>();
let quitting = false;

/**
 * Runs an async operation tagged with a scope (typically a project name) so every child
 * process started inside it can be stopped independently with `stopScope(scope)`. Each call
 * is one run of work: `halted()` says inside it whether the scope was stopped since.
 */
export function withScope<T>(scope: string, fn: () => T): T {
  const run: Run = { scope, stops: stops.get(scope) ?? 0, from: scopeStore.getStore() };
  const did = jobs.track(scopeStore.run(run, fn));
  if (did instanceof Promise) {
    runs.add(run);
    const end = () => runs.delete(run);
    void did.then(end, end);
  }
  return did;
}

/** True while other work goes on in the scope of this run. The runs in which this one began wait
 * for it, so they are none. */
export function besides(): boolean {
  const own = new Set<Run>();
  for (let run = scopeStore.getStore(); run; run = run.from) own.add(run);
  const scope = currentScope();
  return [...runs].some((run) => run.scope === scope && !own.has(run));
}

/** A command without a project scope can still be running, for instance while adding a repo. */
export const programsRunning = () => running.size > 0;

export function currentScope(): string | undefined {
  return scopeStore.getStore()?.scope;
}

/**
 * True when the scope of this run was stopped after the run began. A stop ends the programs
 * that run at that moment, and a run of several steps would start the next one in their place.
 * So a run asks this before it starts a step, and starts none after a stop.
 */
export function halted(): boolean {
  const run = scopeStore.getStore();
  return run !== undefined && (stops.get(run.scope) ?? 0) !== run.stops;
}

/**
 * Stops every running child process started inside `scope` without affecting other scopes
 * or putting the app into quitting mode. Returns true if any process was stopped.
 */
export function stopScope(scope: unknown): boolean {
  if (typeof scope !== 'string' || !scope) return false;
  // Counted also when no program runs now: a run can be between two of its programs.
  stops.set(scope, (stops.get(scope) ?? 0) + 1);
  const programs = scoped.get(scope);
  if (!programs || programs.size === 0) return false;
  for (const stop of [...programs]) stop();
  return true;
}

/**
 * Stops every program that runs, and starts none from then on. The app calls it when it
 * quits: nothing else would stop a script of a repo that does not end by itself. No program
 * reports how it ended afterwards. The quit is no failure of a job or of a check, so nothing
 * may be written down as one.
 */
export function stopAll(): void {
  quitting = true;
  const all = [...running];
  for (const { stop } of all) stop();
  // No timer of an app that quits comes due. So the app waits here, for half a second at most,
  // until each program has ended by itself, and then ends by force what still runs.
  const until = Date.now() + QUIT;
  const still = new Int32Array(new SharedArrayBuffer(4));
  while (Date.now() < until && all.some(({ gone }) => !gone())) Atomics.wait(still, 0, 0, 20);
  for (const { kill } of all) kill();
}

/** Stands in what a program printed where the middle of it was left out. */
export const LEFT_OUT = '[The middle is left out here.]';

/**
 * The letters of a stream that are kept when nobody said how many, and of a line that is handed
 * on. A text of more than 512 MB is an error in V8. It would come in the middle of the reading,
 * where nothing catches it, and end the app.
 */
const MOST = 64 * 1024 * 1024;

/** One stream of a program as it comes: `add` takes the next piece, and `text` gives what is kept. */
function keeper(first: number, last: number | undefined) {
  let head = '';
  let rest = '';
  let cut = false;
  return {
    /** False when all is to be kept and there is no more room for it. */
    add(piece: string): boolean {
      if (last === undefined) {
        if (rest.length + piece.length > MOST) return false;
        rest += piece;
        return true;
      }
      const room = first - head.length;
      if (room > 0) head += piece.slice(0, room);
      rest += room > 0 ? piece.slice(room) : piece;
      // Not at each piece: a cut copies all that is kept, and a program can print a line at a time.
      if (rest.length > 2 * last) {
        rest = rest.slice(-last);
        cut = true;
      }
      return true;
    },
    text(): string {
      if (last !== undefined && rest.length > last) {
        rest = rest.slice(-last);
        cut = true;
      }
      if (!cut) return head + rest;
      // A cut can fall into a letter of two parts. A model refuses a request with half of one.
      return (first ? `${head}\n${LEFT_OUT}\n${rest}` : rest).toWellFormed();
    },
  };
}

/**
 * The time of a program is counted in parts of this length, in milliseconds. The clock of the
 * timers goes on while the Mac sleeps, so one timer for the whole time would come due during the
 * sleep, and end a healthy program at the moment the Mac wakes. This way a sleep, however long,
 * takes one part at most.
 */
const PART = 10_000;

/** The time that a piece of work of many programs takes. */
export interface Stopwatch {
  /** The minutes since the start in which the Mac was awake. */
  minutes: () => number;
  stop: () => void;
}

/** Starts to count the time of such work, in the same parts and for the same reason. */
export function stopwatch(): Stopwatch {
  let parts = 0;
  const timer = setInterval(() => parts++, PART).unref();
  return { minutes: () => (parts * PART) / 60_000, stop: () => clearInterval(timer) };
}

/** How long a program that is stopped has to end by itself, in milliseconds. */
const GRACE = 3000;
/** How long the output of a program may stay open after the program was ended by force, in milliseconds. */
const LINGER = 1000;
/** The same for all programs together when the app quits: the owner waits for that. */
const QUIT = 500;

/** Where the app writes down which programs run, in a folder for each start of the app. */
export const ledgerRoot = path.join(os.homedir(), '.cache', 'gritship', 'pids');

/**
 * The folder in which each program that runs has a file with its number as the name, or null
 * while nobody asked for that. It is the folder of this start of the app alone.
 */
let ledger: string | null = null;

/** Writes down that a program runs, or with `false` that it ended. Never a reason to fail. */
function note(pid: number | undefined, runs: boolean): void {
  if (!ledger || !pid) return;
  try {
    const file = path.join(ledger, String(pid));
    if (runs) fs.writeFileSync(file, '');
    else fs.rmSync(file, { force: true });
  } catch {
    // Without the file the program is not ended after a crash of the app. It runs all the same.
  }
}

/** A process started this long after something was written down is another one with the same number. */
const SLACK = 2000;

/**
 * Ends the programs that an earlier start of the app left running, and from now on writes down
 * in `dir` each program that this start has run. Returns how many it ended.
 *
 * `stopAll` ends every program when the app quits. An app that crashed, or that was forced to
 * quit, ends none: each program runs in a group of its own, so that it outlives the app. An AI
 * tool then goes on to work on the plan of the owner for an answer that nobody reads, and a
 * script of a repo that does not end by itself runs for good.
 *
 * `dir` holds one folder for each start of the app, named by the number of its process. A start
 * that still runs is left alone, with all it wrote down. Only one GritShip runs for a home
 * folder, and if a second one ever started, it must not end the work of the first.
 *
 * macOS gives a number to another process once the first one ended, so a number alone proves
 * nothing. A start still runs when its process began before its folder was last written. A
 * program was started here when it leads its own group, as every program does that `exec`
 * starts, and began no later than its file was written. The program can be gone while what it
 * started still runs in its group: npm ends when nobody reads its output, and its test runner
 * goes on. The number of a group is given to no other process while the group has one. So such a
 * group is the one that was started here when a process in it began before the folder was last
 * written, which is when the app still had the group written down. A date that cannot be read
 * ends nothing.
 */
export async function reap(dir = ledgerRoot, ps = '/bin/ps'): Promise<number> {
  const starts: { app: number; folder: string; written: number; programs: Map<number, number> }[] =
    [];
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    // No folder yet: no earlier start wrote anything down.
  }
  for (const name of names) {
    const app = Number(name);
    if (!Number.isSafeInteger(app) || app < 1) continue;
    const folder = path.join(dir, name);
    try {
      const programs = new Map<number, number>();
      for (const file of fs.readdirSync(folder)) {
        const pid = Number(file);
        if (!Number.isSafeInteger(pid) || pid < 2) continue;
        programs.set(pid, fs.statSync(path.join(folder, file)).mtimeMs);
      }
      starts.push({ app, folder, written: fs.statSync(folder).mtimeMs, programs });
    } catch {
      // No folder, or one that cannot be read: it says nothing, and the others still do.
    }
  }
  const own = path.join(dir, String(process.pid));
  try {
    // A folder with our own number is of an earlier process that had it. It was read above.
    fs.rmSync(own, { recursive: true, force: true });
    fs.mkdirSync(own, { recursive: true });
    ledger = own;
  } catch {
    // Without the folder nothing is written down, and the next start ends nothing.
  }
  if (!starts.length) return 0;

  // Every process, since what a program started is found by its group. The dates come in the
  // form of no language and of no place: a local time is said twice in the night in which the
  // clocks go back.
  const said = await exec(ps, ['-A', '-o', 'pid=,pgid=,lstart='], {
    soft: true,
    env: { LC_ALL: 'C', TZ: 'UTC0' },
  });
  // Without an answer nothing is ended and nothing is forgotten: the next start asks again.
  if (said.code !== 0) return 0;
  /** When each process began, and when the first process that is left of each group began. */
  const began = new Map<number, number>();
  const leads = new Map<number, number>();
  const first = new Map<number, number>();
  for (const line of said.out.split('\n')) {
    const [, pid, group, date] = /^\s*(\d+)\s+(\d+)\s+(\S.*?)\s*$/.exec(line) ?? [];
    if (!pid || !group) continue;
    const at = Date.parse(`${date ?? ''} UTC`);
    began.set(Number(pid), at);
    leads.set(Number(pid), Number(group));
    const known = first.get(Number(group));
    // A date that cannot be read is before nothing, so it must not take the place of one that can.
    if (known === undefined || Number.isNaN(known) || at < known) first.set(Number(group), at);
  }
  let ended = 0;
  for (const { app, folder, written, programs } of starts) {
    // Our own number is of this start, whatever the folder said. Any other process with the
    // number of a start is that start, unless it began after the folder was last written.
    const now = began.get(app);
    if (app !== process.pid && now !== undefined && !(now > written + SLACK)) continue;
    for (const [pid, noted] of programs) {
      const leader = began.get(pid);
      const ours =
        leader !== undefined
          ? leads.get(pid) === pid && leader <= noted + SLACK
          : (first.get(pid) ?? NaN) <= written + SLACK;
      if (!ours) continue;
      try {
        process.kill(-pid, 'SIGKILL');
        ended++;
      } catch {
        // It ended by itself in the same moment.
      }
    }
    try {
      if (folder !== own) fs.rmSync(folder, { recursive: true, force: true });
    } catch {
      // It stays, and the next start reads it again: by then its programs are gone.
    }
  }
  return ended;
}

/** Runs a program without a shell, so no argument is ever read as a command. */
export function exec(
  bin: string,
  args: readonly string[],
  {
    cwd,
    env = {},
    unset = [],
    input,
    nextInput,
    timeout = 120_000,
    grace = GRACE,
    soft = false,
    first = 0,
    last,
    sweep = false,
    heard,
  }: ExecOptions = {},
): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    if (quitting) return;
    // Nobody watches a program that runs here, so none may wait for a person, and none
    // reports usage about a project.
    const full: NodeJS.ProcessEnv = {
      ...process.env,
      // A program looks here for the programs that it starts itself: git starts git-lfs, and gpg.
      PATH: [process.env['PATH'] ?? '/usr/bin:/bin', ...PLACES].join(':'),
      CI: '1',
      GIT_TERMINAL_PROMPT: '0',
      NEXT_TELEMETRY_DISABLED: '1',
      ASTRO_TELEMETRY_DISABLED: '1',
      ...env,
    };
    for (const name of unset) delete full[name];

    // Its own process group, so that a timeout stops what the program started as well.
    const start = () => spawn(bin, args, { cwd, env: full, stdio: 'pipe', detached: true });
    let child: ReturnType<typeof start>;
    try {
      child = start();
    } catch (error) {
      if (soft) resolve({ code: 127, out: '', err: String(error) });
      else reject(error);
      return;
    }
    note(child.pid, true);
    const scope = scopeStore.getStore()?.scope;
    const printed = { out: keeper(first, last), err: keeper(first, last) };
    let late = false;
    let cancelled = false;
    let flooded = false;
    /** True when the signal reached a program of the group. */
    const signal = (how: NodeJS.Signals | 0) => {
      try {
        return child.pid !== undefined && process.kill(-child.pid, how);
      } catch {
        // It ended by itself in the same moment.
        return false;
      }
    };
    let timer: NodeJS.Timeout | undefined;
    let forced: NodeJS.Timeout | undefined;
    let deaf: NodeJS.Timeout | undefined;
    const kill = () => {
      clearTimeout(forced);
      signal('SIGKILL');
      // What the program started can have a group of its own, where no signal of ours reaches it.
      // It then holds the output open for as long as it likes, and the wait for its end would have
      // no end either: no time limit and no Stop could free it. What is written until now is
      // there to be read, so it is read first.
      deaf ??= setTimeout(
        () =>
          setImmediate(() => {
            child.stdout.destroy();
            child.stderr.destroy();
          }),
        LINGER,
      );
    };
    // A program is told to end before it is ended by force. git then removes its lock files,
    // which would block the repo for each later git, and a tool can end what it started.
    const stop = () => {
      if (forced) return;
      signal('SIGTERM');
      forced = setTimeout(kill, grace);
    };
    const cancel = () => {
      cancelled = true;
      stop();
    };
    const program: Program = { stop, kill, gone: () => !signal(0) };
    running.add(program);
    if (scope) {
      let group = scoped.get(scope);
      if (!group) {
        group = new Set();
        scoped.set(scope, group);
      }
      group.add(cancel);
    }
    const release = () => {
      note(child.pid, false);
      // What a stopped program started can run on without its output: it is ended with it.
      if (forced) kill();
      running.delete(program);
      if (scope) {
        const group = scoped.get(scope);
        group?.delete(cancel);
        if (group?.size === 0) scoped.delete(scope);
      }
      clearTimeout(timer);
      clearTimeout(deaf);
    };
    const count = (left: number) => {
      timer = setTimeout(
        () => {
          if (left > PART) return count(left - PART);
          late = true;
          stop();
        },
        Math.min(left, PART),
      );
    };
    count(timeout);
    // By force: the program has ended by itself, and what it left behind was not asked to stay.
    if (sweep) child.on('exit', kill);

    const take = (stream: 'out' | 'err', piece: string) => {
      // What still comes until the program has ended is read and dropped.
      if (flooded || printed[stream].add(piece)) return;
      flooded = true;
      stop();
    };
    // The end of the output that is no whole line yet. Null from where that line is too long until
    // its end comes.
    let open: string | null = '';
    const hear = (line: string) => {
      try {
        heard?.(line);
        if (nextInput && !child.stdin.writableEnded) {
          const next = nextInput(line);
          if (next === null) child.stdin.end();
          else if (next !== undefined) child.stdin.write(next);
        }
      } catch {
        // The one that listens failed. The program and its result are not its to end.
      }
    };
    // Decoded as text by the stream, or a character that arrives in two pieces is lost.
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      take('out', text);
      if ((!heard && !nextInput) || flooded) return;
      // A long line comes in many pieces. It is put together once, at its end, or each piece
      // would copy all of the line that came before it.
      text.split('\n').forEach((part, n) => {
        // A line break stands before each part but the first.
        if (n > 0) {
          if (open !== null) hear(open);
          open = '';
        }
        open = open === null || open.length + part.length > MOST ? null : open + part;
      });
    });
    child.stderr.setEncoding('utf8').on('data', (text: string) => take('err', text));
    // A program that ends without reading its input is no failure of ours.
    child.stdin.on('error', () => {});
    if (nextInput) child.stdin.write(input ?? '');
    else child.stdin.end(input ?? '');

    child.on('error', (error) => {
      release();
      if (quitting) return;
      if (soft) resolve({ code: 127, out: printed.out.text(), err: String(error) });
      else reject(error);
    });
    // Not at 'exit': what the program started can still run then, and holds its output open.
    child.on('close', (exit) => {
      // A last line that no line break ended.
      if (open) hear(open);
      release();
      if (quitting) return;
      const out = printed.out.text();
      const err = flooded
        ? `It printed more than ${MOST / 1024 / 1024} MB and was stopped.`
        : stripVTControlCharacters(printed.err.text());
      if (cancelled) {
        if (soft) return resolve({ code: 130, out, err: err || 'Stopped by user.' });
        return reject(new Stopped());
      }
      // A program that a signal ended has no exit code. It still failed.
      const code = late ? 124 : flooded ? 1 : (exit ?? 1);
      if (code === 0 || soft) return resolve({ code, out, err });
      const what = late ? 'timed out' : `failed (${code})`;
      // An argument can be an address with a password in it. The words are cut after the secrets
      // are out: a part of one has no form that shows what it is.
      const ran = redact(`${bin} ${args.slice(0, 3).join(' ')}`);
      const said = redact(err || stripVTControlCharacters(out));
      reject(new Error(`${ran} ${what}: ${said.slice(-600).toWellFormed()}`));
    });
  });
}
