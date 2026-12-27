import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exec, halted, Stopped, stopScope, withScope } from './exec';

const sh = (script: string, options = {}) => exec('/bin/sh', ['-c', script], options);

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('exec', () => {
  afterEach(() => {
    delete process.env['GRITSHIP_TEST_KEY'];
    vi.unstubAllEnvs();
  });

  it('returns what the program wrote and its exit code', async () => {
    expect(await sh('echo out; echo err >&2')).toEqual({ code: 0, out: 'out\n', err: 'err\n' });
  });

  it('writes the input to the program', async () => {
    expect((await exec('/bin/cat', [], { input: 'hello' })).out).toBe('hello');
  });

  it('runs no shell, so an argument is never read as a command', async () => {
    const text = '$(id); `id` && echo no > /dev/null';

    expect((await exec('/bin/echo', [text])).out).toBe(text + '\n');
  });

  it('runs the program in the folder it is given', async () => {
    expect((await sh('pwd -P', { cwd: '/usr' })).out).toBe('/usr\n');
  });

  it('keeps a character whole when it arrives in two pieces', async () => {
    // The two bytes of the letter é, written a moment apart.
    expect((await sh('printf "\\303"; sleep 0.3; printf "\\251"')).out).toBe('é');
  });

  it('keeps only the end of what a program wrote when it is told how much', async () => {
    const did = await sh('printf 0123456789; printf abcdefghij >&2; printf XY; printf Z >&2', {
      last: 4,
    });

    expect(did).toEqual({ code: 0, out: '89XY', err: 'hijZ' });
    // Without a limit all of it is kept.
    expect((await sh('printf 0123456789')).out).toBe('0123456789');
  });

  it('throws when the program fails, with the end of what it wrote', async () => {
    await expect(sh('echo broken >&2; exit 3')).rejects.toThrow(/failed \(3\): broken/);
  });

  it('returns the failure when it is asked to', async () => {
    expect(await sh('echo broken >&2; exit 3', { soft: true })).toEqual({
      code: 3,
      out: '',
      err: 'broken\n',
    });
  });

  it('reports a program that does not exist', async () => {
    await expect(exec('/no/such/program', [])).rejects.toThrow(/ENOENT/);
    expect((await exec('/no/such/program', [], { soft: true })).code).toBe(127);
  });

  it('counts a program that a signal ended as failed', async () => {
    expect((await sh('kill -9 $$', { soft: true })).code).toBe(1);
  });

  it('stops a program that runs too long, and what that program started', async () => {
    const result = await sh('sleep 30 & echo $!; wait', { timeout: 300, soft: true });
    const started = Number(result.out);

    expect(result.code).toBe(124);
    expect(started).toBeGreaterThan(0);
    await expect.poll(() => alive(started)).toBe(false);
    await expect(sh('sleep 30', { timeout: 300 })).rejects.toThrow(/timed out/);
  });

  it('stops what a program left behind when it is told to', async () => {
    const began = Date.now();
    // The program ends at once. What it started holds its output open for 30 seconds.
    const result = await sh('sleep 30 & echo $!', { sweep: true, timeout: 20_000 });
    const started = Number(result.out);

    expect(result.code).toBe(0);
    expect(Date.now() - began).toBeLessThan(10_000);
    expect(started).toBeGreaterThan(0);
    await expect.poll(() => alive(started)).toBe(false);
  });

  it('stops every program, and what each one started, when the app quits, and reports nothing of them', async () => {
    // A copy of the module of its own: after a quit it starts nothing, for good.
    vi.resetModules();
    const quitting = await import('./exec');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-exec-'));
    const pids = path.join(dir, 'pids');
    const later = path.join(dir, 'later');
    let reported = 0;
    const count = () => reported++;

    try {
      void quitting
        .exec('/bin/sh', ['-c', `sleep 30 & echo $$ $! > "${pids}"; wait`], { soft: true })
        .then(count, count);
      await expect
        .poll(() => fs.existsSync(pids) && fs.readFileSync(pids, 'utf8'))
        .toMatch(/\d \d/);
      const [program, started] = fs.readFileSync(pids, 'utf8').trim().split(' ').map(Number);

      quitting.stopAll();
      void quitting.exec('/usr/bin/touch', [later], { soft: true }).then(count, count);

      await expect.poll(() => alive(program ?? 0) || alive(started ?? 0)).toBe(false);
      await new Promise((wait) => setTimeout(wait, 500));
      // The quit is no failure of a job or of a check, so neither hears of one.
      expect(reported).toBe(0);
      expect(fs.existsSync(later)).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('tells programs that nobody is there to answer', async () => {
    expect((await sh('echo "$CI|$GIT_TERMINAL_PROMPT"')).out).toBe('1|0\n');
  });

  // The Finder starts an app with these four folders and no more.
  it.each(['/usr/bin:/bin:/usr/sbin:/sbin', undefined])(
    'lets a program find the tools of Homebrew when the PATH of the app is %s',
    async (given) => {
      vi.stubEnv('PATH', given);

      const { out } = await sh('command -v ls; echo "$PATH"');

      const [ls, dirs = ''] = out.trim().split('\n');
      // The first of the folders that has it: /bin on a Mac, /usr/bin on Linux, where GitHub checks.
      expect(ls).toBe(['/usr/bin/ls', '/bin/ls'].find((file) => fs.existsSync(file)));
      expect(dirs.split(':')).toEqual(
        expect.arrayContaining(['/usr/bin', '/bin', '/opt/homebrew/bin', '/usr/local/bin']),
      );
    },
  );

  it('leaves the folders of the app before those of Homebrew', async () => {
    vi.stubEnv('PATH', '/first:/usr/bin:/bin');

    expect((await sh('echo "$PATH"')).out).toMatch(/^\/first:\/usr\/bin:\/bin:/);
  });

  it('adds the values it is given and removes the names it is told to', async () => {
    process.env['GRITSHIP_TEST_KEY'] = 'secret';

    expect((await sh('echo "$A|$GRITSHIP_TEST_KEY"', { env: { A: 'a' } })).out).toBe('a|secret\n');
    expect(
      (await sh('echo "$A|$GRITSHIP_TEST_KEY"', { env: { A: 'a' }, unset: ['GRITSHIP_TEST_KEY'] }))
        .out,
    ).toBe('a|\n');
  });

  it('stops only child processes belonging to one scope without touching other scopes', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-scope-'));
    const pidFile = path.join(dir, 'pid');
    try {
      const a = withScope('proj-a', () =>
        exec('/bin/sh', ['-c', `sleep 30 & echo $! > "${pidFile}"; wait`], { soft: true }),
      );
      const b = withScope('proj-b', () => exec('/bin/sh', ['-c', 'sleep 0.25; echo ok']));
      await expect
        .poll(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8'))
        .toMatch(/\d+/);
      const childPid = Number(fs.readFileSync(pidFile, 'utf8').trim());

      expect(stopScope('proj-a')).toBe(true);
      expect(stopScope('proj-none')).toBe(false);

      const resA = await a;
      expect(resA.code).toBe(130);
      expect(resA.err).toContain('Stopped by user.');
      await expect.poll(() => alive(childPid)).toBe(false);
      // Other scope completes normally.
      expect((await b).out).toBe('ok\n');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ends a stopped program with an error of its own, unless a failure is asked for as a result', async () => {
    const run = withScope('proj-hard', () => sh('sleep 30'));
    // The program has to be there before it can be stopped.
    await expect.poll(() => stopScope('proj-hard')).toBe(true);

    await expect(run).rejects.toBeInstanceOf(Stopped);
  });

  it('says to a run that its scope was stopped, from then on and to no other run', async () => {
    const seen: boolean[] = [];
    let go = () => {};
    const waiting = new Promise<void>((resolve) => (go = resolve));
    const run = withScope('proj-run', async () => {
      seen.push(halted());
      await waiting;
      // After the stop, also when no program of the run ran at that moment.
      seen.push(halted());
    });
    const other = withScope('proj-other', async () => {
      await waiting;
      seen.push(halted());
    });

    expect(stopScope('proj-run')).toBe(false);
    go();
    await Promise.all([run, other]);

    expect(seen).toEqual([false, true, false]);
    // A run that begins after the stop is not stopped, and neither is work outside any scope.
    expect(withScope('proj-run', () => halted())).toBe(false);
    expect(halted()).toBe(false);
  });
});
