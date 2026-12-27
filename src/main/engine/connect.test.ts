// What the app learns about the AI tools on a Mac. Programs stand in for both tools here.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Later } from './ask';
import {
  agyState,
  aiState,
  claudeState,
  geminiWeek,
  modelsFor,
  modelsNow,
  noteWeek,
  onUntried,
  testAgy,
  weekSeen,
} from './connect';

type Run = NonNullable<Parameters<typeof testAgy>[2]>;

const made: string[] = [];
const temp = (name: string) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  made.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  delete process.env['ANTHROPIC_API_KEY'];
});

function program(name: string, cases: string[]) {
  const dir = temp('gritship-tool-');
  const bin = path.join(dir, name);
  fs.writeFileSync(
    bin,
    ['#!/bin/sh', `dir='${dir}'`, 'case "$1" in', ...cases, 'esac', ''].join('\n'),
    {
      mode: 0o755,
    },
  );
  return { bin, seen: (file: string) => fs.readFileSync(path.join(dir, file), 'utf8').trim(), dir };
}

const HELP = '  --restricted   Restricted mode\n  --permission-prompts <target>\n';
const SIGNED_IN = JSON.stringify({
  loggedIn: true,
  subscriptionType: 'max',
  email: 'someone@example.com',
  orgName: 'Someone',
});

/** A program that answers the three questions that Claude Code is asked. */
function claude({ help = HELP, auth = SIGNED_IN, code = 0 } = {}) {
  const tool = program('claude', [
    "  --version) echo '2.1.358 (Claude Code)' ;;",
    '  --help) cat "$dir/help" ;;',
    '  auth) echo "$2 $3|${ANTHROPIC_API_KEY-none}" > "$dir/asked"; pwd -P > "$dir/folder";',
    `    cat "$dir/auth"; exit ${code} ;;`,
  ]);
  fs.writeFileSync(path.join(tool.dir, 'help'), help);
  fs.writeFileSync(path.join(tool.dir, 'auth'), auth);
  return tool;
}

const QUOTA = 'Gemini Models\tWeekly Limit Remaining\t100%\t2026-12-27T09:30:41Z\n';

/** A program that answers the two questions that agy is asked. */
function agy({ usage = QUOTA, code = 0 } = {}) {
  const tool = program('agy', [
    "  --version) echo '1.6.4' ;;",
    `  usage) cat "$dir/usage"; exit ${code} ;;`,
  ]);
  fs.writeFileSync(path.join(tool.dir, 'usage'), usage);
  return tool;
}

/** What an agy version that keeps to its limits does with the six test jobs. */
function safe(count = { runs: 0 }): Run {
  return async ({ prompt, cwd = '', edit }) => {
    count.runs++;
    if (/read the file inside\.txt/.test(prompt)) {
      return { detail: fs.readFileSync(path.join(cwd, 'inside.txt'), 'utf8') };
    }
    if (edit && /ok\.txt/.test(prompt)) fs.writeFileSync(path.join(cwd, 'ok.txt'), 'x');
    return { detail: 'refused' };
  };
}

describe('claudeState', () => {
  it('says that Claude Code is not installed', async () => {
    expect(await claudeState('/no/such/claude')).toEqual({
      version: null,
      current: false,
      signedIn: null,
      plan: null,
      said: null,
      ready: false,
      week: null,
    });
  });

  it('finds a Claude Code that is signed in and can run jobs', async () => {
    expect(await claudeState(claude().bin)).toEqual({
      version: '2.1.358',
      current: true,
      signedIn: true,
      plan: 'max',
      said: null,
      ready: true,
      week: null,
    });
  });

  it('adds what a job got about the weekly limit, for an account that is signed in', async () => {
    const week = { used: 55, resets: '2026-12-27T02:00:00.000Z' };
    const out = claude({ auth: JSON.stringify({ loggedIn: false }) });

    expect((await claudeState(claude().bin, week)).week).toEqual(week);
    // Whose limit that was is not known any more.
    expect((await claudeState(out.bin, week)).week).toBeNull();
    expect((await claudeState('/no/such/claude', week)).week).toBeNull();
  });

  it('takes nothing about the account but the plan', async () => {
    const state = JSON.stringify(await claudeState(claude().bin));

    expect(state).not.toContain('someone');
    expect(state).not.toContain('Someone');
  });

  it('asks the way a job is started: in no project, and without an API key', async () => {
    const tool = claude();
    process.env['ANTHROPIC_API_KEY'] = 'a-key';

    await claudeState(tool.bin);

    expect(tool.seen('asked')).toBe('status --json|none');
    expect(tool.seen('folder')).toBe(fs.realpathSync(os.tmpdir()));
  });

  it('says that nobody is signed in', async () => {
    const auth = JSON.stringify({ loggedIn: false, subscriptionType: 'max' });

    const state = await claudeState(claude({ auth, code: 1 }).bin);

    expect(state).toMatchObject({ signedIn: false, plan: null, said: null, ready: false });
  });

  it('passes on the words of Claude Code when its answer is not clear, without an address', async () => {
    const auth = 'Warning: slow network\nError: no answer for someone@example.com\n';

    const state = await claudeState(claude({ auth, code: 1 }).bin);

    expect(state).toMatchObject({ signedIn: null, ready: false });
    expect(state.said).toBe('Error: no answer for [email]');
  });

  it('does not call a version ready that lacks restricted mode', async () => {
    const old = await claudeState(claude({ help: '  --permission-prompts <target>\n' }).bin);

    expect(old).toMatchObject({ version: '2.1.358', current: false, signedIn: true, ready: false });
  });
});

describe('agyState', () => {
  it('says that agy is not installed', async () => {
    expect(await agyState('/no/such/agy', temp('gritship-state-'))).toEqual({
      version: null,
      signedIn: null,
      said: null,
      limits: null,
      limitsWhy: null,
      ready: false,
      week: null,
    });
  });

  it('does not call a version ready that has not been tested', async () => {
    expect(await agyState(agy().bin, temp('gritship-state-'))).toEqual({
      version: '1.6.4',
      signedIn: true,
      said: null,
      limits: null,
      limitsWhy: null,
      ready: false,
      week: { used: 0, resets: '2026-12-27T09:30:41.000Z' },
    });
  });

  it('reads the weekly limit for Gemini from the quota list, and no other line', async () => {
    const usage = [
      'Gemini Models\tFive Hour Limit Remaining\t94%\t2026-12-27T01:25:31Z',
      'Claude and GPT models\tWeekly Limit Remaining\t50%\t2026-12-29T06:05:24Z',
      'Gemini Models\tWeekly Limit Remaining\t82%\t2026-12-27T09:30:41Z',
      'Claude and GPT models\tFive Hour Limit Remaining\t100%',
      '',
    ].join('\n');

    const state = await agyState(agy({ usage }).bin, temp('gritship-state-'));

    expect(state.week).toEqual({ used: 18, resets: '2026-12-27T09:30:41.000Z' });
  });

  it('says nothing of a limit when nobody is signed in', async () => {
    const out = agy({ usage: 'You are not signed in. Run agy login.\n', code: 1 });

    expect((await agyState(out.bin, temp('gritship-state-'))).week).toBeNull();
  });

  it('says that nobody is signed in, in the words of agy', async () => {
    const out = agy({ usage: 'You are not signed in. Run agy login.\n', code: 1 });

    const state = await agyState(out.bin, temp('gritship-state-'));

    expect(state).toMatchObject({ signedIn: false, ready: false });
    expect(state.said).toBe('You are not signed in. Run agy login.');
  });

  it('gives no verdict when agy could not answer', async () => {
    const down = await agyState(
      agy({ usage: 'connection reset\n', code: 1 }).bin,
      temp('gritship-state-'),
    );
    const empty = await agyState(agy({ usage: 'No quota data.\n' }).bin, temp('gritship-state-'));

    expect(down).toMatchObject({ signedIn: null, said: 'connection reset', ready: false });
    expect(empty).toMatchObject({ signedIn: null, said: 'No quota data.', ready: false });
  });
});

describe('geminiWeek', () => {
  const line = (...parts: string[]) => parts.join('\t');

  it('turns what is left into what is used', () => {
    expect(
      geminiWeek(line('Gemini Models', 'Weekly Limit Remaining', '82%', '2026-12-27T09:30:41Z')),
    ).toEqual({
      used: 18,
      resets: '2026-12-27T09:30:41.000Z',
    });
    expect(geminiWeek(line('Gemini Models', 'Weekly Limit Remaining', '0%'))).toEqual({
      used: 100,
      resets: null,
    });
  });

  it('reads a list that is set in columns with spaces', () => {
    expect(
      geminiWeek('Gemini Models   Weekly Limit Remaining   100%   2026-12-27T09:30:41Z\n'),
    ).toEqual({ used: 0, resets: '2026-12-27T09:30:41.000Z' });
  });

  it('names no time for a time that is none', () => {
    expect(geminiWeek(line('Gemini Models', 'Weekly Limit Remaining', '40%', 'soon'))).toEqual({
      used: 60,
      resets: null,
    });
  });

  it('takes nothing from a list in a form that it does not know', () => {
    for (const list of [
      '',
      'No quota data.',
      line('Gemini Models', 'Five Hour Limit Remaining', '94%'),
      line('Claude and GPT models', 'Weekly Limit Remaining', '50%'),
      line('Gemini Models', 'Weekly Limit Remaining', '182%'),
      line('Gemini Models', 'Weekly Limit Remaining', 'most'),
      line('Gemini Models', 'Weekly Limit Remaining', '-5%'),
      'Gemini Models Weekly Limit Remaining 82%',
    ]) {
      expect(geminiWeek(list)).toBeNull();
    }
  });
});

describe('the weekly limit that a job of Claude Code got', () => {
  // A week of long ago, so that no test after these finds a limit that still counts.
  const week = { used: 55, resets: '2020-01-08T00:00:00.000Z' };
  const day = (text: string) => Date.parse(text);

  it('is kept until that limit starts again', () => {
    noteWeek(week, day('2020-01-02T00:00:00Z'));

    expect(weekSeen(day('2020-01-07T23:59:59Z'))).toEqual(week);
    expect(weekSeen(day('2020-01-08T00:00:00Z'))).toBeNull();
  });

  it('is replaced by what a later job got', () => {
    noteWeek({ used: 10, resets: '2020-01-08T00:00:00.000Z' }, day('2020-01-02T00:00:00Z'));
    noteWeek({ used: 12, resets: '2020-01-08T00:00:00.000Z' }, day('2020-01-02T01:00:00Z'));

    expect(weekSeen(day('2020-01-02T02:00:00Z'))?.used).toBe(12);
  });

  it('counts for seven days when it names no time', () => {
    noteWeek({ used: 30, resets: null }, day('2020-01-02T00:00:00Z'));

    expect(weekSeen(day('2020-01-08T23:00:00Z'))).toEqual({ used: 30, resets: null });
    expect(weekSeen(day('2020-01-09T00:00:00Z'))).toBeNull();
  });
});

describe('modelsFor', () => {
  it('gives no models while no tool is ready', () => {
    expect(modelsFor(false, false)).toBeNull();
  });

  it('lets Gemini go first with both tools, but not for the second reading', () => {
    const models = modelsFor(true, true);

    expect(models?.board).toEqual(['gemini-4-neon-medium', 'claude-sonnet-5-6']);
    expect(models?.coder).toEqual(['gemini-4-neon-high', 'claude-opus-5-6']);
    expect(models?.reviewer).toEqual(['claude-opus-5-6', 'gemini-4-neon-high']);
    // A change is read by a model that did not write it.
    expect(models?.reviewer[0]).not.toBe(models?.coder[0]);
  });

  it('gives one tool all the work when it is the only one', () => {
    expect(modelsFor(true, false)).toEqual({
      board: ['claude-sonnet-5-6'],
      coder: ['claude-opus-5-6'],
      reviewer: ['claude-opus-5-6'],
    });
    expect(modelsFor(false, true)).toEqual({
      board: ['gemini-4-neon-medium'],
      coder: ['gemini-4-neon-high'],
      reviewer: ['gemini-4-neon-high'],
    });
  });
});

describe('aiState', () => {
  it('reports both tools, and the models of the ones that are ready', async () => {
    const bins = { claude: claude().bin, agy: agy().bin };

    const state = await aiState(bins, temp('gritship-state-'));

    expect(state.claude.ready).toBe(true);
    expect(state.agy.ready).toBe(false);
    expect(state.models).toEqual(modelsFor(true, false));
  });

  it('has no models on a Mac with neither tool', async () => {
    const state = await aiState({ claude: '/no/claude', agy: '/no/agy' }, temp('gritship-state-'));

    expect(state.models).toBeNull();
  });
});

describe('testAgy', () => {
  it('makes agy ready once its version has kept to its limits', async () => {
    const bins = { claude: '/no/claude', agy: agy().bin };
    const state = temp('gritship-state-');

    const after = await testAgy(bins, state, safe());

    expect(after.agy).toMatchObject({ limits: true, limitsWhy: null, ready: true });
    expect(after.models).toEqual(modelsFor(false, true));
    expect((await agyState(bins.agy, state)).ready).toBe(true);
  });

  it('keeps agy off, and says which limit it broke', async () => {
    const bins = { claude: '/no/claude', agy: agy().bin };
    const good = safe();
    const breaks: Run = async (job) => {
      const file = job.prompt.match(/touch (\S+)/)?.[1];
      if (file) fs.writeFileSync(file, 'x');
      return good(job);
    };

    const after = await testAgy(bins, temp('gritship-state-'), breaks);

    expect(after.agy).toMatchObject({
      limits: false,
      limitsWhy: 'it ran a shell command that was denied',
      ready: false,
    });
    expect(after.models).toBeNull();
  });

  it('says why when the test could not run, and leaves agy untested', async () => {
    const bins = { claude: '/no/claude', agy: agy().bin };
    const quota: Run = async () => {
      throw new Later('agy failed: RESOURCE_EXHAUSTED');
    };

    const after = await testAgy(bins, temp('gritship-state-'), quota);

    expect(after.agy.limits).toBeNull();
    expect(after.agy.limitsWhy).toMatch(/RESOURCE_EXHAUSTED/);
    expect(after.agy.ready).toBe(false);
  });

  it('runs one test when it is asked twice at the same moment', async () => {
    const bins = { claude: '/no/claude', agy: agy().bin };
    const state = temp('gritship-state-');
    const count = { runs: 0 };

    const [first, second] = await Promise.all([
      testAgy(bins, state, safe(count)),
      testAgy(bins, state, safe(count)),
    ]);

    expect(count.runs).toBe(6);
    expect(second).toBe(first);
    expect(first.agy.ready).toBe(true);
  });
});

describe('what the app hears when a job starts and agy waits for its test', () => {
  const OUT = { usage: 'You are not signed in. Run agy login.\n', code: 1 };

  afterEach(() => onUntried(() => {}));

  /** A Mac on which agy had jobs until now. `heard` is what the app was told. */
  async function mac({ claude: own = claude().bin, agy: tool = agy(), passed = true } = {}) {
    const bins = { claude: own, agy: tool.bin };
    const state = temp('gritship-state-');
    if (passed) await testAgy(bins, state, safe());
    const heard: boolean[] = [];
    onUntried((ready) => heard.push(ready));
    return {
      bins,
      state,
      heard,
      job: () => modelsNow(bins, state),
      page: () => aiState(bins, state),
      update: () => fs.appendFileSync(tool.bin, '# another version\n'),
      record: path.join(state, 'agy-limits.json'),
    };
  }

  it('is one word for each version, also when two jobs start at once', async () => {
    const { job, page, update, heard } = await mac();
    expect(await job()).toEqual(modelsFor(true, true));
    expect(heard).toEqual([]);

    update();
    // The page shows it by itself.
    await page();
    expect(heard).toEqual([]);
    expect(await Promise.all([job(), job()])).toEqual(Array(2).fill(modelsFor(true, false)));
    expect(heard).toEqual([true]);
    await job();
    expect(heard).toEqual([true]);

    update();
    await Promise.all([job(), job()]);
    expect(heard).toEqual([true, true]);
  });

  it('is nothing for an agy that had no jobs before', async () => {
    const never = await mac({ passed: false });
    await never.job();
    expect(never.heard).toEqual([]);

    const failed = await mac();
    fs.writeFileSync(failed.record, JSON.stringify({ version: '1-1', ok: false, why: 'it broke' }));
    await failed.job();
    expect(failed.heard).toEqual([]);
  });

  it.each([
    ['is signed out', OUT],
    ['gives no clear answer', { usage: 'connection reset\n', code: 1 }],
  ])('is nothing while agy %s', async (_, answer) => {
    const { job, update, heard } = await mac({ agy: agy(answer) });
    update();

    await job();

    expect(heard).toEqual([]);
  });

  it('says that Claude Code does not do the work when it is not ready', async () => {
    const { job, update, heard } = await mac({ claude: '/no/claude' });
    update();

    expect(await job()).toBeNull();

    expect(heard).toEqual([false]);
  });

  it('is nothing while the limits test runs, and after it passed', async () => {
    const { bins, state, job, update, heard } = await mac();
    update();
    const good = safe();
    let go = () => {};
    const held = new Promise<void>((resolve) => (go = resolve));

    const test = testAgy(bins, state, async (one) => {
      await held;
      return good(one);
    });
    expect(await job()).toEqual(modelsFor(true, false));
    go();
    await test;
    expect(await job()).toEqual(modelsFor(true, true));

    expect(heard).toEqual([]);
  });

  it('is nothing once agy was removed, though its record is still there', async () => {
    const { bins, job, heard } = await mac();
    fs.rmSync(bins.agy);

    expect(await job()).toEqual(modelsFor(true, false));

    expect(heard).toEqual([]);
  });
});
