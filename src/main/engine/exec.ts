import { spawn } from 'node:child_process';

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
}

export interface ExecResult {
  /** The exit code. 124: stopped for running too long. 127: the program could not start. */
  code: number;
  out: string;
  err: string;
}

/** Runs a program without a shell, so no argument is ever read as a command. */
export function exec(
  bin: string,
  args: readonly string[],
  { cwd, env = {}, unset = [], input, timeout = 120_000, soft = false }: ExecOptions = {},
): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    // Nobody watches a program that runs here, so none may wait for a person, and none
    // reports usage about a project.
    const full: NodeJS.ProcessEnv = {
      ...process.env,
      CI: '1',
      GIT_TERMINAL_PROMPT: '0',
      NEXT_TELEMETRY_DISABLED: '1',
      ASTRO_TELEMETRY_DISABLED: '1',
      ...env,
    };
    for (const name of unset) delete full[name];

    // Its own process group, so that a timeout stops what the program started as well.
    const child = spawn(bin, args, { cwd, env: full, stdio: 'pipe', detached: true });
    let out = '';
    let err = '';
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL');
      } catch {
        // It ended by itself in the same moment.
      }
    }, timeout);

    // Decoded as text by the stream, or a character that arrives in two pieces is lost.
    child.stdout.setEncoding('utf8').on('data', (text: string) => (out += text));
    child.stderr.setEncoding('utf8').on('data', (text: string) => (err += text));
    // A program that ends without reading its input is no failure of ours.
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');

    child.on('error', (error) => {
      clearTimeout(timer);
      if (soft) resolve({ code: 127, out, err: String(error) });
      else reject(error);
    });
    child.on('close', (exit) => {
      clearTimeout(timer);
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
