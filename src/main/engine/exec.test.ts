import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stand } from '../../../test/stand';
import { exec, halted, LEFT_OUT, Stopped, stopScope, stopwatch, withScope } from './exec';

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

  it('says why a program failed without a secret that it printed', async () => {
    const key = `ghp_${'a1B2'.repeat(9)}`;

    // The cut at 600 letters goes through the key.
    const failed = sh(`echo 'Refused: ${key} ${'x'.repeat(580)}' >&2; exit 3`);

    await expect(failed).rejects.toThrow('[secret]');
    await expect(failed).rejects.not.toThrow('a1B2');
  });

  it('writes the input to the program', async () => {
    expect((await exec('/bin/cat', [], { input: 'hello' })).out).toBe('hello');
  });

  it('keeps input open for a line protocol until its last reply', async () => {
    const result = await sh('read first; echo ready; echo "$first"; read next; echo "$next"; cat', {
      input: 'one\n',
      nextInput: (line: string) => (line === 'one' ? 'two\n' : line === 'two' ? null : undefined),
      timeout: 2000,
    });
    expect(result.out).toBe('ready\none\ntwo\n');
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
    const all = { code: 0, out: '0123456789', err: 'broken\n' };
    expect(await sh('printf 0123456789; echo broken >&2')).toEqual(all);
  });

  it('keeps the beginning too when it is told how much, and says where the middle is missing', async () => {
    const script = 'printf 0123456789; printf abcdefghij >&2; printf XY; printf Z >&2';

    expect(await sh(script, { first: 3, last: 4 })).toEqual({
      code: 0,
      out: `012\n${LEFT_OUT}\n89XY`,
      err: `abc\n${LEFT_OUT}\nhijZ`,
    });
    // Nothing is missing here: both parts together hold all of it.
    expect((await sh('printf 0123456', { first: 3, last: 4 })).out).toBe('0123456');
    expect((await sh('printf 01', { first: 3, last: 4 })).out).toBe('01');
  });

  it('keeps both parts of an output that comes in many pieces', async () => {
    const { out } = await sh(
      'n=0; while [ $n -lt 3000 ]; do n=$((n+1)); echo "line $n"; done; echo the end',
      { first: 20, last: 34 },
    );

    // 20 letters from the beginning and 34 from the end.
    expect(out).toBe(`line 1\nline 2\nline 3\n${LEFT_OUT}\n 2998\nline 2999\nline 3000\nthe end\n`);
  });

  it('leaves no half of a letter where it cuts', async () => {
    // Each of these is two units of the text. Half of one makes a request to a model fail.
    const script = 'printf 😀😀😀😀; printf 😀😀😀😀 >&2; exit 3';

    const cut = await sh(script, { first: 1, last: 3, soft: true });
    expect(cut.out).toBe(`\uFFFD\n${LEFT_OUT}\n\uFFFD😀`);
    expect(cut.err).toBe(cut.out);
    // Where nothing is left out, both parts together are the text again.
    expect((await sh('printf 😀😀', { first: 1, last: 3 })).out).toBe('😀😀');
    // The error holds the last 600 units, and the cut falls into the first letter.
    const long = "{ printf 😀; printf 'x%.0s' $(seq 1 599); } >&2; exit 3";
    await expect(sh(long)).rejects.toThrow(/: \uFFFDx{599}$/);
  });

  it('ends a program that prints without end when all of it would be kept', async () => {
    // Text of more than 512 MB is an error in V8, and it would come where nobody catches it.
    const did = await exec('/usr/bin/yes', [], { soft: true, timeout: 60_000 });

    expect(did.code).toBe(1);
    expect(did.err).toBe('It printed more than 64 MB and was stopped.');
    await expect(exec('/usr/bin/yes', [], { timeout: 60_000 })).rejects.toThrow(/more than 64 MB/);
  });

  it('throws when the program fails, with the end of what it wrote', async () => {
    await expect(sh('echo broken >&2; exit 3')).rejects.toThrow(/failed \(3\): broken/);
  });

  it('takes the colors for a terminal out of what went wrong, and out of nothing else', async () => {
    const red = (text: string) => `printf '\\033[31m${text}\\033[0m'`;

    // The output can be a file that is read with git, and such a file can hold colors.
    expect(await sh(`${red('data')}; ${red('broken')} >&2; exit 3`, { soft: true })).toEqual({
      code: 3,
      out: '\u001b[31mdata\u001b[0m',
      err: 'broken',
    });
    // Some tools say on the standard output what went wrong.
    await expect(sh(`${red('broken')}; exit 3`)).rejects.toThrow(/failed \(3\): broken$/);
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

  it('returns a failure when soft is set and starting the program throws at once', async () => {
    const error = Object.assign(new Error('spawn EPERM'), { code: 'EPERM' });
    vi.resetModules();
    vi.doMock('node:child_process', () => ({
      spawn: () => {
        throw error;
      },
    }));
    try {
      const mocked = await import('./exec');
      expect(await mocked.exec('/bin/ps', [], { soft: true })).toEqual({
        code: 127,
        out: '',
        err: 'Error: spawn EPERM',
      });
      await expect(mocked.exec('/bin/ps', [])).rejects.toThrow('spawn EPERM');
    } finally {
      vi.doUnmock('node:child_process');
      vi.resetModules();
    }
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

  it('does not count the sleep of the Mac against the time of a program', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-exec-'));
    const go = path.join(dir, 'go');
    // The clock of the timers goes on while the Mac sleeps. When it wakes, a timer that came due
    // in the meantime runs at once, however long the sleep was.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const sleep = () => vi.advanceTimersToNextTimer();
    try {
      const script = `while [ ! -f "${go}" ]; do /bin/sleep 0.05; done; echo done`;
      const run = sh(script, { timeout: 20 * 60_000, soft: true });
      for (let nights = 0; nights < 5; nights++) sleep();
      fs.writeFileSync(go, '');

      expect(await run).toEqual({ code: 0, out: 'done\n', err: '' });

      // Awake, the time ends as before.
      const long = sh('exec /bin/sleep 30', { timeout: 20 * 60_000, soft: true });
      let ended = false;
      void long.then(() => (ended = true));
      sleep();
      vi.advanceTimersByTime(19 * 60_000);
      await new Promise((wait) => setImmediate(wait));
      expect(ended).toBe(false);
      vi.advanceTimersByTime(60_000);
      expect((await long).code).toBe(124);
    } finally {
      vi.useRealTimers();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('counts the time of the work of many programs, and a sleep of the Mac as one part of it', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const time = stopwatch();
      expect(time.minutes()).toBe(0);
      vi.advanceTimersByTime(3 * 60_000);
      expect(time.minutes()).toBe(3);
      // A night: the timer that came due in it runs once when the Mac wakes.
      vi.advanceTimersToNextTimer();
      expect(time.minutes()).toBeLessThan(3.2);

      const before = time.minutes();
      time.stop();
      vi.advanceTimersByTime(60_000);
      expect(time.minutes()).toBe(before);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('hands on each whole line of the output as it comes', async () => {
    const lines: string[] = [];
    const run = sh('echo one; sleep 1; echo two; printf three', {
      heard: (line: string) => lines.push(line),
    });

    // While the program still runs: a tool that works for minutes says what it does now.
    await expect.poll(() => lines).toEqual(['one']);
    const result = await run;

    expect(lines).toEqual(['one', 'two', 'three']);
    expect(result.out).toBe('one\ntwo\nthree');
  });

  it('goes on when the one that hears the lines fails', async () => {
    const result = await sh('echo one; echo two', {
      heard: () => {
        throw new Error('no');
      },
    });

    expect(result).toMatchObject({ code: 0, out: 'one\ntwo\n' });
  });

  it('hands on a long line whole when it comes in many pieces', async () => {
    const long = Array.from({ length: 50_000 }, (_, n) => n).join(' ');
    const lines: string[] = [];

    await exec('/bin/cat', [], {
      input: `${long}\nend`,
      heard: (line: string) => lines.push(line),
    });

    // Not with `toEqual` on the lines: a failed test would print all of them.
    expect(lines.map((line) => (line === long ? 'the long one' : line.slice(0, 20)))).toEqual([
      'the long one',
      'end',
    ]);
  });

  describe('a line of more than 64 MB, when only the end of the output is kept', () => {
    const MOST = 64 * 1024 * 1024;
    /** Prints so many letters, without a line break. */
    const letters = (count: number) => `head -c ${count} /dev/zero`;
    /** What was heard, with the length in place of a long line: a failed test prints all of it. */
    async function told(script: string) {
      const lines: (string | number)[] = [];
      const heard = (line: string) => lines.push(line.length > 20 ? line.length : line);
      const { code, out } = await sh(script, { last: 10, heard, timeout: 60_000 });
      return { code, out, lines };
    }

    it('is not handed on, and each line after it is', async () => {
      expect(await told(`${letters(MOST + 1_000_000)}; echo; echo two; echo three`)).toEqual({
        code: 0,
        out: 'two\nthree\n',
        lines: ['two', 'three'],
      });
    }, 60_000);

    it('is not handed on when the program ends before the line does', async () => {
      const { code, lines } = await told(`echo one; ${letters(MOST + 1_000_000)}; printf end`);

      expect(code).toBe(0);
      expect(lines).toEqual(['one']);
    }, 60_000);

    it('is counted to the letter, also when its last piece holds the line break too', async () => {
      const { lines } = await told(`${letters(MOST)}; echo; ${letters(MOST)}; echo x; echo two`);

      expect(lines).toEqual([MOST, 'two']);
    }, 60_000);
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

  describe('what a program left behind in a group of its own', () => {
    /** Starts a sleep that no signal to the program reaches and that has its output, and says its number. */
    const leaves = (then: string) =>
      `const { spawn } = require('node:child_process');
       const left = spawn('/bin/sleep', ['30'], { detached: true, stdio: 'inherit' });
       left.unref();
       process.stdout.write(left.pid + '\\n', () => { ${then} });`;
    const node = (then: string, options: object) =>
      exec(process.execPath, ['-e', leaves(then)], { soft: true, ...options });
    /** Ends the sleep, and says how long the program was waited for. */
    async function timed(run: Promise<{ code: number; out: string }>) {
      const began = Date.now();
      const { code, out } = await run;
      const secs = (Date.now() - began) / 1000;
      const left = Number(out);
      expect(left).toBeGreaterThan(1);
      process.kill(left, 'SIGKILL');
      return { code, secs };
    }

    it('holds up nothing after the program ended, and takes away nothing that it printed', async () => {
      const { code, secs } = await timed(node('process.exit(0)', { sweep: true }));

      expect(code).toBe(0);
      expect(secs).toBeLessThan(10);
    });

    it('holds up no program that ran too long', async () => {
      const { code, secs } = await timed(node('process.exit(0)', { timeout: 1500, grace: 100 }));

      expect(code).toBe(124);
      expect(secs).toBeLessThan(10);
    });

    it('holds up no Stop of the owner', async () => {
      const run = withScope('proj-group', () => node('process.exit(0)', { grace: 100 }));
      setTimeout(() => stopScope('proj-group'), 1500);
      const { code, secs } = await timed(run);

      expect(code).toBe(130);
      expect(secs).toBeLessThan(10);
    });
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
      expect((await b).out).toBe('ok\n');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // What a program does when it is told to end: git removes its lock files, and a tool can write
  // down where it was. A program that is ended by force does none of it.
  const TOLD = 'trap "echo told; exit 0" TERM; while :; do sleep 0.1; done';
  // It is deaf to the request, and so is what it starts.
  const DEAF = 'trap "" TERM; sleep 30';

  it('tells a program to end when the owner stops it, and lets it end by itself', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-exec-'));
    const set = path.join(dir, 'set');
    try {
      const script = `trap "echo told; exit 0" TERM; touch "${set}"; while :; do sleep 0.1; done`;
      const run = withScope('proj-told', () => sh(script, { soft: true }));
      // Not before the program can hear it.
      await expect.poll(() => fs.existsSync(set)).toBe(true);

      expect(stopScope('proj-told')).toBe(true);

      expect(await run).toMatchObject({ code: 130, out: 'told\n' });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('tells a program to end when it ran too long, and lets it end by itself', async () => {
    expect(await sh(TOLD, { soft: true, timeout: 1000 })).toMatchObject({
      code: 124,
      out: 'told\n',
    });
  });

  it('ends by force a program that does not end when it is told to', async () => {
    const began = Date.now();
    const run = withScope('proj-deaf', () => sh(DEAF, { soft: true, grace: 200 }));
    await expect.poll(() => stopScope('proj-deaf')).toBe(true);

    expect((await run).code).toBe(130);
    expect(Date.now() - began).toBeLessThan(4000);
  });

  it('ends by force what a program left running that ended when it was told to', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-exec-'));
    const pidFile = path.join(dir, 'left.pid');
    try {
      // What it starts is deaf, and holds no output open: nothing but force ends it.
      const script = `(trap "" TERM; exec sleep 30) > /dev/null 2>&1 & echo $! > "${pidFile}"; wait`;
      const run = withScope('proj-left', () => sh(script, { soft: true }));
      await expect
        .poll(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8'))
        .toMatch(/\d+/);
      const left = Number(fs.readFileSync(pidFile, 'utf8').trim());

      expect(stopScope('proj-left')).toBe(true);

      expect((await run).code).toBe(130);
      await expect.poll(() => alive(left)).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('tells each program to end when the app quits, and ends by force what does not', async () => {
    vi.resetModules();
    const quitting = await import('./exec');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-exec-'));
    const told = path.join(dir, 'told');
    const pidFile = path.join(dir, 'deaf.pid');
    try {
      const tidy = `trap 'touch "${told}"; exit 0' TERM; while :; do sleep 0.1; done`;
      void quitting.exec('/bin/sh', ['-c', tidy], { soft: true });
      void quitting.exec('/bin/sh', ['-c', `echo $$ > "${pidFile}"; ${DEAF}`], { soft: true });
      await expect
        .poll(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8'))
        .toMatch(/\d+/);
      const deaf = Number(fs.readFileSync(pidFile, 'utf8').trim());
      // The first program has to have set its trap.
      await new Promise((wait) => setTimeout(wait, 300));

      quitting.stopAll();

      // Both at once, with no wait: the app is gone after this.
      expect(fs.existsSync(told)).toBe(true);
      await expect.poll(() => alive(deaf)).toBe(false);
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

describe('what an earlier start of the app left running', () => {
  // macOS refuses setuid `/bin/ps` with EPERM inside a sandbox. Outside one, the real `/bin/ps`
  // runs; inside one, a stand-in prints the same columns for the processes the test started.
  const realPs =
    spawnSync('/bin/ps', ['-A', '-o', 'pid=,pgid=,lstart='], { stdio: 'ignore' }).status === 0;
  const DAYS = 'Sun Mon Tue Wed Thu Fri Sat'.split(' ');
  const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
  const lstart = (at: number) => {
    const date = new Date(at);
    const two = (n: number) => String(n).padStart(2, '0');
    const dow = DAYS[date.getUTCDay()] ?? '';
    const mon = MONTHS[date.getUTCMonth()] ?? '';
    const day = String(date.getUTCDate()).padStart(2, ' ');
    const h = two(date.getUTCHours());
    const m = two(date.getUTCMinutes());
    const s = two(date.getUTCSeconds());
    return `${dow} ${mon} ${day} ${h}:${m}:${s} ${date.getUTCFullYear()}`;
  };
  const made: string[] = [];
  const left: number[] = [];
  const started: { pid: number; pgid: number; at: number }[] = [];
  const temp = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-reap-'));
    made.push(dir);
    return dir;
  };
  const psPath = (): string | undefined => {
    if (realPs) return undefined;
    const dir = temp();
    const bin = path.join(dir, 'ps');
    const rows = [
      { pid: process.pid, pgid: process.pid, at: Date.now() - 60_000 },
      ...started.filter(({ pid }) => alive(pid)),
    ];
    fs.writeFileSync(
      `${bin}.txt`,
      rows.map(({ pid, pgid, at }) => `${pid} ${pgid} ${lstart(at)}\n`).join(''),
    );
    stand(
      bin,
      [
        '[ "$LC_ALL" = C ] && [ "$TZ" = UTC0 ] || exit 2',
        '[ "$*" = "-A -o pid=,pgid=,lstart=" ] || exit 2',
        'cat "$0.txt"',
        '',
      ].join('\n'),
    );
    return bin;
  };
  /** A program in a group of its own, as `exec` starts one, that nobody waits for. */
  const lone = () => {
    const child = spawn('/bin/sleep', ['30'], { stdio: 'ignore', detached: true });
    child.unref();
    const pid = child.pid ?? 0;
    left.push(pid);
    started.push({ pid, pgid: pid, at: Date.now() });
    return pid;
  };
  /**
   * A program that started another one in its own group and then ended, as npm can end when the
   * app that reads its output is gone. Gives the number of the group and of what is left in it.
   */
  const orphan = async () => {
    const leader = spawn('/bin/sh', ['-c', 'sleep 30 >/dev/null 2>&1 & echo $!'], {
      stdio: ['ignore', 'pipe', 'ignore'],
      detached: true,
    });
    let out = '';
    leader.stdout.on('data', (text: Buffer) => (out += String(text)));
    await new Promise((done) => leader.on('close', done));
    const group = leader.pid ?? 0;
    const member = Number(out);
    left.push(group);
    started.push({ pid: member, pgid: group, at: Date.now() });
    return { group, member };
  };
  /** The number of a process that ended: of a start of the app that is gone. */
  const gone = () => spawnSync('/usr/bin/true').pid;
  /** Writes down that a start of the app has a program run, the way `exec` does. */
  const noted = (dir: string, app: number, program: number) => {
    fs.mkdirSync(path.join(dir, String(app)), { recursive: true });
    const file = path.join(dir, String(app), String(program));
    fs.writeFileSync(file, '');
    return file;
  };
  /** A copy of the module of its own: where it writes programs down is set once, for good. */
  const fresh = async () => {
    vi.resetModules();
    return import('./exec');
  };

  afterEach(() => {
    started.splice(0);
    for (const pid of left.splice(0)) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        // Ended already.
      }
    }
    for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('is ended when the app starts, with what it started', async () => {
    const dir = temp();
    const program = lone();
    noted(dir, gone(), program);
    const { reap } = await fresh();

    expect(await reap(dir, psPath())).toBe(1);

    await expect.poll(() => alive(program)).toBe(false);
    // Only the folder of this start is left, for the programs that it starts.
    expect(fs.readdirSync(dir)).toEqual([String(process.pid)]);
  });

  it('is left alone when the start of the app that began it still runs', async () => {
    const dir = temp();
    // Only one GritShip runs for a home folder. If a second one ever started, it must leave
    // the work of the first alone.
    const app = lone();
    const program = lone();
    const file = noted(dir, app, program);
    const { reap } = await fresh();

    expect(await reap(dir, psPath())).toBe(0);

    expect(alive(program)).toBe(true);
    expect(fs.existsSync(file)).toBe(true);
  });

  it('is ended when another process only got the number of the app that began it', async () => {
    const dir = temp();
    const app = lone();
    const program = lone();
    noted(dir, app, program);
    // The folder was last written an hour before that process began: it is of an app that ended.
    const before = new Date(Date.now() - 3_600_000);
    fs.utimesSync(path.join(dir, String(app)), before, before);
    const { reap } = await fresh();

    expect(await reap(dir, psPath())).toBe(1);

    await expect.poll(() => alive(program)).toBe(false);
    expect(alive(app)).toBe(true);
  });

  it('is ended also when something else in the folder says nothing', async () => {
    const dir = temp();
    const program = lone();
    // A file where the folder of a start belongs, and a folder with a name that is no number.
    fs.writeFileSync(path.join(dir, String(gone())), '');
    fs.mkdirSync(path.join(dir, 'other'));
    noted(dir, gone(), program);
    const { reap } = await fresh();

    expect(await reap(dir, psPath())).toBe(1);

    await expect.poll(() => alive(program)).toBe(false);
  });

  it('is left alone, and stays written down, when ps cannot be asked', async () => {
    const dir = temp();
    const program = lone();
    const file = noted(dir, gone(), program);
    const { reap } = await fresh();

    expect(await reap(dir, path.join(dir, 'no-ps'))).toBe(0);

    expect(alive(program)).toBe(true);
    // The next start can still end it.
    expect(fs.existsSync(file)).toBe(true);
  });

  it('is ended also when the program that led its group is gone', async () => {
    const dir = temp();
    const { group, member } = await orphan();
    expect(alive(group)).toBe(false);
    expect(alive(member)).toBe(true);
    noted(dir, gone(), group);
    const { reap } = await fresh();

    expect(await reap(dir, psPath())).toBe(1);

    await expect.poll(() => alive(member)).toBe(false);
  });

  it('is left alone when its group has no leader and began after the app was last heard of', async () => {
    const dir = temp();
    const app = gone();
    const { group, member } = await orphan();
    noted(dir, app, group);
    // The app wrote its folder last an hour before this group began: the number of the group
    // was of another one then, which ended.
    const before = new Date(Date.now() - 3_600_000);
    fs.utimesSync(path.join(dir, String(app)), before, before);
    const { reap } = await fresh();

    expect(await reap(dir, psPath())).toBe(0);

    expect(alive(member)).toBe(true);
  });

  it('is not taken for a process that only got the number of a program that ended', async () => {
    const dir = temp();
    const program = lone();
    const file = noted(dir, gone(), program);
    // Written down an hour before this process began: the number was another program's then.
    const before = new Date(Date.now() - 3_600_000);
    fs.utimesSync(file, before, before);
    const { reap } = await fresh();

    expect(await reap(dir, psPath())).toBe(0);

    expect(alive(program)).toBe(true);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('is nothing when the folder is not there yet, and each program is written down from then on while it runs', async () => {
    const dir = path.join(temp(), 'pids');
    const { exec: run, reap } = await fresh();

    expect(await reap(dir)).toBe(0);

    const own = path.join(dir, String(process.pid));
    const going = run('/bin/sh', ['-c', 'echo $$; sleep 0.5']);
    await expect.poll(() => fs.readdirSync(own).length).toBe(1);
    const { out } = await going;
    expect(fs.readdirSync(own)).toEqual([]);
    // The name was the number of the program.
    expect(Number(out)).toBeGreaterThan(0);
  });

  it('writes down the number of the program that runs', async () => {
    const dir = temp();
    const { exec: run, reap } = await fresh();
    await reap(dir);
    const own = path.join(dir, String(process.pid));

    const going = run('/bin/sh', ['-c', 'echo $$; sleep 0.5']);
    await expect.poll(() => fs.readdirSync(own).length).toBe(1);
    const [name] = fs.readdirSync(own);

    expect((await going).out.trim()).toBe(name);
  });
});
