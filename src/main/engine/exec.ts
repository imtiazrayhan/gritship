import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn } from 'node:child_process';

/**
 * Where Homebrew and many installers put programs, such as node and npm. An app that the Finder
 * started has neither folder on its PATH. An app that the Terminal started mostly has both.
 */
export const PLACES = ['/opt/homebrew/bin', '/usr/local/bin'];

export interface ExecOptions {
  /** The folder the program runs in. */
  cwd?: string;
  /** Added to the app's own environment. */
  env?: Record<string, string>;
  /** Names taken out of the environment, such as an API key that would change who pays for a job. */
  unset?: readonly string[];
  /** Written to the program's standard input. */
  input?: string;
  /** Milliseconds before the program, and everything that it started, is stopped. */
  timeout?: number;
  /** Return a failure as a result. Without it a failure is thrown. */
  soft?: boolean;
  /**
   * How many letters of each stream are kept, the newest ones. Without it all are kept. A
   * program of a repo can print without end, and only the end says how it went.
   */
  last?: number;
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
}

// The programs that run now. Each entry stops one, and what that one started.
const running = new Set<() => void>();
const scopeStore = new AsyncLocalStorage<Run>();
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
  return scopeStore.run({ scope, stops: stops.get(scope) ?? 0 }, fn);
}

/** Returns the active project scope for the current async execution context, if any. */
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
  for (const stop of running) stop();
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
    timeout = 120_000,
    soft = false,
    last,
    sweep = false,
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
    const child = spawn(bin, args, { cwd, env: full, stdio: 'pipe', detached: true });
    const scope = scopeStore.getStore()?.scope;
    let out = '';
    let err = '';
    let late = false;
    let cancelled = false;
    const kept = (text: string) => (last === undefined ? text : text.slice(-last));
    const stop = () => {
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL');
      } catch {
        // It ended by itself in the same moment.
      }
    };
    const cancel = () => {
      cancelled = true;
      stop();
    };
    running.add(stop);
    if (scope) {
      let group = scoped.get(scope);
      if (!group) {
        group = new Set();
        scoped.set(scope, group);
      }
      group.add(cancel);
    }
    const release = () => {
      running.delete(stop);
      if (scope) {
        const group = scoped.get(scope);
        group?.delete(cancel);
        if (group?.size === 0) scoped.delete(scope);
      }
      clearTimeout(timer);
    };
    const timer = setTimeout(() => {
      late = true;
      stop();
    }, timeout);
    if (sweep) child.on('exit', stop);

    // Decoded as text by the stream, or a character that arrives in two pieces is lost.
    child.stdout.setEncoding('utf8').on('data', (text: string) => (out = kept(out + text)));
    child.stderr.setEncoding('utf8').on('data', (text: string) => (err = kept(err + text)));
    // A program that ends without reading its input is no failure of ours.
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');

    child.on('error', (error) => {
      release();
      if (quitting) return;
      if (soft) resolve({ code: 127, out, err: String(error) });
      else reject(error);
    });
    // Not at 'exit': what the program started can still run then, and holds its output open.
    child.on('close', (exit) => {
      release();
      if (quitting) return;
      if (cancelled) {
        if (soft) return resolve({ code: 130, out, err: err || 'Stopped by user.' });
        return reject(new Stopped());
      }
      // A program that a signal ended has no exit code. It still failed.
      const code = late ? 124 : (exit ?? 1);
      if (code === 0 || soft) return resolve({ code, out, err });
      const what = late ? 'timed out' : `failed (${code})`;
      reject(
        new Error(`${bin} ${args.slice(0, 3).join(' ')} ${what}: ${(err || out).slice(-600)}`),
      );
    });
  });
}
