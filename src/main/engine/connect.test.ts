// What the app learns about the AI tools on a Mac. Programs stand in for both tools here.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stand } from '../../../test/stand';
import { proven } from './agy';
import { Later } from './ask';
import {
  agyState,
  aiState,
  bySelf,
  claudeState,
  codexState,
  geminiWeek,
  heldRun,
  heldTask,
  lookedAt,
  modelsFor,
  modelsNow,
  noteReady,
  noteSpent,
  noteWeek,
  onUntried,
  spare,
  spent,
  testAgy,
  weekSeen,
} from './connect';
import { stopScope, withScope } from './exec';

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
  stand(bin, [`dir='${dir}'`, 'case "$1" in', ...cases, 'esac', ''].join('\n'));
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
    '    echo "${ANTHROPIC_AUTH_TOKEN-none} ${CLAUDE_CODE_USE_BEDROCK-none}" > "$dir/others";',
    `    cat "$dir/auth"; exit ${code} ;;`,
  ]);
  fs.writeFileSync(path.join(tool.dir, 'help'), help);
  fs.writeFileSync(path.join(tool.dir, 'auth'), auth);
  return tool;
}

const QUOTA = 'Gemini Models\tWeekly Limit Remaining\t100%\t2026-12-27T09:30:41Z\n';

/**
 * A program that answers the two questions that agy is asked. The quota list is asked for as
 * JSON, and as text when that JSON says nothing. With a `code`, agy fails and says `usage`.
 */
function agy({ usage = QUOTA, code = 0, json = '' } = {}) {
  const tool = program('agy', [
    "  --version) echo '1.6.4' ;;",
    '  usage) if [ "$2" = --json ]; then',
    `      echo asked >> "$dir/asks"; cat "$dir/json"; [ ${code} = 0 ] || cat "$dir/usage" >&2`,
    '    else',
    '      echo asked >> "$dir/texts"; cat "$dir/usage"',
    `    fi; exit ${code} ;;`,
  ]);
  fs.writeFileSync(path.join(tool.dir, 'usage'), usage);
  fs.writeFileSync(path.join(tool.dir, 'json'), json);
  fs.writeFileSync(path.join(tool.dir, 'texts'), '');
  return tool;
}

/** The quota list of agy as JSON, in the form that version 1.5.22 printed. */
const quotas = (...groups: object[]) =>
  JSON.stringify({
    conversation_id: '',
    status: 'SUCCESS',
    response: 'the list as text',
    command: { name: 'usage', data: { groups } },
  });
const bucket = (id: string, window: string, left: unknown, at?: string) => ({
  id,
  name: 'Limit Remaining',
  window,
  remaining_fraction: left,
  ...(at ? { reset_time: at } : {}),
});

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

  it('asks about the plan, and not about a token or another provider that the environment names', async () => {
    const tool = claude();
    process.env['ANTHROPIC_AUTH_TOKEN'] = 'a-token';
    process.env['CLAUDE_CODE_USE_BEDROCK'] = '1';

    try {
      await claudeState(tool.bin);
    } finally {
      delete process.env['ANTHROPIC_AUTH_TOKEN'];
      delete process.env['CLAUDE_CODE_USE_BEDROCK'];
    }

    // A job gets neither, so an answer with them would be about something that no job works on.
    expect(tool.seen('others')).toBe('none none');
  });

  it('asks both tools in the environment of a job, with none of the secrets in it', async () => {
    const line = (name: string) =>
      `  *) echo "\${AWS_SECRET_ACCESS_KEY-none} \${${name}-none}" > "$dir/$1" ;;`;
    const one = program('claude', [line('ENABLE_CLAUDEAI_MCP_SERVERS')]);
    const other = program('agy', [line('AGY_CLI_DISABLE_AUTO_UPDATE')]);
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'a-key');

    try {
      await claudeState(one.bin);
      await agyState(other.bin, temp('gritship-state-'));
    } finally {
      vi.unstubAllEnvs();
    }

    expect(['--version', '--help', 'auth'].map(one.seen)).toEqual(Array(3).fill('none false'));
    expect(['--version', 'usage'].map(other.seen)).toEqual(Array(2).fill('none true'));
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
    // The question for JSON ends well and says nothing, so the text counts, and that one fails.
    const out = program('agy', [
      "  --version) echo '1.6.4' ;;",
      `  usage) [ "$2" = --json ] || { echo '${QUOTA}You are not signed in.'; exit 1; } ;;`,
    ]);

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

describe('agyState, with an agy that gives its quota list as JSON', () => {
  const WEEKLY = '2030-01-08T09:30:41Z';
  const HOURS = '2030-01-02T05:00:00Z';
  const during = Date.parse('2030-01-02T01:00:00Z');
  const look = async (tool: ReturnType<typeof agy>) => ({
    ...(await agyState(tool.bin, temp('gritship-state-'))),
    texts: tool.seen('texts'),
  });

  afterEach(() => noteSpent('agy', null));

  it('reads the weekly limit for Gemini from it, and does not ask for the text', async () => {
    const json = quotas(
      { name: 'Claude and GPT models', buckets: [bucket('3p-weekly', 'weekly', 0.5, WEEKLY)] },
      {
        name: 'Gemini Models',
        buckets: [
          bucket('gemini-5h', '5h', 0.94, HOURS),
          bucket('gemini-weekly', 'weekly', 0.43, WEEKLY),
        ],
      },
    );

    expect(await look(agy({ json }))).toMatchObject({
      signedIn: true,
      said: null,
      week: { used: 57, resets: '2030-01-08T09:30:41.000Z' },
      texts: '',
    });
    expect(spent('agy', during)).toBe(false);
  });

  it('names no time for a limit that nothing was used of yet, and no limit without a share', async () => {
    const group = (...buckets: object[]) => quotas({ name: 'Gemini Models', buckets });
    const untouched = group(bucket('gemini-weekly', 'weekly', 1, '1970-01-01T00:00:00Z'));
    const none = group({ id: 'gemini-weekly', window: 'weekly' });
    const wrong = group(bucket('gemini-weekly', 'weekly', 43, WEEKLY));

    expect((await look(agy({ json: untouched }))).week).toEqual({ used: 0, resets: null });
    expect(await look(agy({ json: none }))).toMatchObject({ signedIn: true, week: null });
    expect(await look(agy({ json: wrong }))).toMatchObject({ signedIn: true, week: null });
  });

  it('takes an account of a company, whose limits agy does not name, for signed in', async () => {
    const json = quotas({
      name: 'Gemini Models',
      description: 'Contact your administrator for usage details.',
      buckets: [],
    });

    expect(await look(agy({ json }))).toMatchObject({
      signedIn: true,
      said: null,
      week: null,
      texts: '',
    });
  });

  it('knows until when a limit for Gemini is used up, and forgets it when it is not', async () => {
    const list = (hours: number, weekly: number) =>
      quotas({
        name: 'Gemini Models',
        buckets: [
          bucket('gemini-5h', '5h', hours, HOURS),
          bucket('gemini-weekly', 'weekly', weekly, WEEKLY),
        ],
      });

    await look(agy({ json: list(0, 0.4) }));
    expect(spent('agy', during)).toBe(true);
    expect(spent('agy', Date.parse(HOURS))).toBe(false);
    // With both used up, agy works again when the later one starts anew.
    await look(agy({ json: list(0, 0) }));
    expect(spent('agy', Date.parse(HOURS))).toBe(true);
    await look(agy({ json: list(0.2, 0.4) }));
    expect(spent('agy', during)).toBe(false);
  });

  it('asks for the text when the JSON is not in a form that it knows', async () => {
    for (const json of ['{"groups":[]}', 'not json', '', quotas()]) {
      expect(await look(agy({ json }))).toMatchObject({
        signedIn: true,
        week: { used: 0, resets: '2026-12-27T09:30:41.000Z' },
        texts: 'asked',
      });
    }
  });

  it('asks once when it fails, and says it in the words of agy and never as JSON', async () => {
    const usage = 'Please sign in to view account usage.\n';
    const json = '{"status":"ERROR"}';

    expect(await look(agy({ json, usage, code: 1 }))).toMatchObject({
      signedIn: false,
      said: 'Please sign in to view account usage.',
      week: null,
      texts: '',
    });
    expect(await look(agy({ json, usage: '', code: 1 }))).toMatchObject({
      signedIn: null,
      said: null,
    });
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

describe('a limit that is used up', () => {
  const at = (text: string) => Date.parse(text);

  it('is known until the time that the tool named, and for that tool alone', () => {
    noteSpent('claude', '2020-01-02T05:00:00.000Z');

    expect(spent('claude', at('2020-01-02T04:59:59Z'))).toBe(true);
    expect(spent('agy', at('2020-01-02T04:59:59Z'))).toBe(false);
    expect(spent('claude', at('2020-01-02T05:00:00Z'))).toBe(false);
  });

  it('is forgotten when the tool gave an answer, or named a time that is none', () => {
    for (const after of [null, 'soon']) {
      noteSpent('claude', '2020-01-02T05:00:00.000Z');
      noteSpent('claude', after);

      expect(spent('claude', at('2020-01-02T01:00:00Z'))).toBe(false);
    }
  });
});

describe('Codex readiness', () => {
  const flags =
    '--json --output-schema --sandbox --ephemeral --ignore-user-config --ignore-rules --no-read-memories --no-subagents --web-search --disable';
  function bins(login = 'Logged in using ChatGPT', help = flags, script: string[] = []) {
    const { bin } = program('codex', [
      ...script,
      '--version) echo codex-cli 0.180.0;;',
      'exec) test "$2" = "--help" && echo "' + help + '";;',
      'login) test "$2" = status && echo "' + login + '" >&2;;',
    ]);
    return {
      claude: '/no/claude',
      agy: '/no/agy',
      codex: bin,
      node: process.execPath,
      enabled: true,
    };
  }

  const offer = (model: string, level: string, hidden = false) => ({
    model,
    hidden,
    supportedReasoningEfforts: [{ reasoningEffort: level }],
  });
  function account(usage: unknown, data: object[], login?: string) {
    return bins(login, flags, [
      'app-server)',
      '  echo "$*" >> "$dir/sent"',
      '  read -r init; echo "$init" >> "$dir/sent"',
      '  echo warning; echo \'{"id":1,"result":{}}\'',
      '  for i in 1 2 3; do read -r request; echo "$request" >> "$dir/sent"; done',
      '  echo \'{"method":"account/updated","params":{"email":"private@example.org"}}\'',
      "  echo '" + JSON.stringify({ id: 3, result: { data } }) + "'",
      "  echo '" + JSON.stringify({ id: 2, result: usage }) + "'",
      '  cat >> "$dir/sent";;',
    ]);
  }

  it('asks only opted-in ChatGPT accounts about limits and model access, never for a turn', async () => {
    const api = account({}, [], 'Logged in using an API key');
    await codexState(api);
    expect(fs.existsSync(path.join(path.dirname(api.codex), 'sent'))).toBe(false);
    const reset = Math.floor(Date.now() / 1000) + 3600;
    const info = account(
      {
        rateLimitsByLimitId: {
          codex: {
            planType: 'plus',
            primary: { usedPercent: 90, windowDurationMins: 300, resetsAt: reset },
            secondary: { usedPercent: 86, windowDurationMins: 10080, resetsAt: reset },
          },
        },
      },
      [
        offer('gpt-6-luna', 'low'),
        offer('gpt-6.1-terra', 'medium'),
        offer('gpt-6.3-astra', 'high'),
      ],
    );
    const sent = path.join(path.dirname(info.codex), 'sent');
    const state = temp('gritship-state-');
    await aiState({ ...info, enabled: false }, state);
    expect(fs.existsSync(sent)).toBe(false);
    const ai = await aiState(info, state);
    expect(ai.codex).toMatchObject({
      plan: 'plus',
      week: { used: 86, resets: new Date(reset * 1000).toISOString() },
    });
    expect(ai.models).toEqual({
      quick: ['gpt-6-luna'],
      board: ['codex'],
      draft: ['gpt-6.1-terra'],
      coder: ['gpt-6.3-astra'],
      reviewer: ['gpt-6.3-astra'],
    });
    expect(await modelsNow(info, state)).toEqual(ai.models);
    expect(heldRun(['codex'], new Date())?.plans).toEqual([{ tool: 'codex', used: 86 }]);
    expect(heldTask(new Date())).not.toBeNull();
    expect(JSON.stringify(ai)).not.toContain('private@');
    const lines = fs.readFileSync(sent, 'utf8').trim().split('\n');
    expect(lines[0]).toContain('--listen stdio:// --forced-login-method chatgpt');
    expect(lines.slice(1).map((l) => JSON.parse(l).method)).toEqual([
      'initialize',
      'initialized',
      'account/rateLimits/read',
      'model/list',
    ]);
    await codexState({ ...info, enabled: false });
    expect(weekSeen(Date.now(), 'codex')).toBeNull();
  });

  it('ignores unknown or hidden models, unsupported efforts, invalid windows and plan text', async () => {
    const info = account(
      {
        rateLimits: {
          planType: 'private@example.org',
          primary: { usedPercent: 92, windowDurationMins: 10080, resetsAt: 12 },
          secondary: { usedPercent: 102, windowDurationMins: 10080 },
        },
      },
      [
        offer('gpt-6-luna', 'low', true),
        offer('gpt-6.1-terra', 'high'),
        offer('gpt-6.3-astra', 'high'),
        offer('--flag', 'low'),
      ],
    );
    const ai = await aiState(info, temp('gritship-state-'));
    expect(ai.codex).toMatchObject({ plan: null, week: null, ready: true });
    expect(ai.models).toEqual({
      quick: ['codex'],
      board: ['codex'],
      coder: ['gpt-6.3-astra'],
      reviewer: ['gpt-6.3-astra'],
    });
    expect(JSON.stringify(ai)).not.toMatch(/--flag|private@/);
  });

  it('moves off a busy plan at 70%, keeping its strong model available as a fallback', async () => {
    const info = {
      ...account({ rateLimits: { primary: { usedPercent: 70, windowDurationMins: 10080 } } }, [
        offer('gpt-6.3-astra', 'high'),
      ]),
      claude: claude().bin,
    };
    const state = temp('gritship-state-');
    const ai = await aiState(info, state);
    expect(ai.models?.coder).toEqual(['claude-opus-5-6', 'gpt-6.3-astra']);
    expect(await modelsNow(info, state)).toEqual(ai.models);
    expect(heldRun(['codex'], new Date())).toBeNull();
    await codexState({ ...info, enabled: false });
  });

  it('keeps an existing reserve through an unavailable status reply and expires it on reset', async () => {
    const expires = new Date(Date.now() + 60000).toISOString();
    noteWeek({ used: 89, resets: expires }, Date.now(), 'codex');
    const info = account({}, [offer('gpt-6-luna', 'low')]);
    const state = temp('gritship-state-');
    const ai = await aiState(info, state);
    expect(ai.codex?.week?.used).toBe(89);
    expect(heldRun(['codex'], new Date())).not.toBeNull();
    expect(heldRun(['codex'], new Date(expires))).toBeNull();
    await codexState({ ...info, enabled: false });
  });

  it('moves exhausted short windows behind other tools without counting them as weeks', async () => {
    const reset = Math.floor(Date.now() / 1000) + 600;
    const info = account(
      {
        rateLimits: {
          primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: reset },
        },
      },
      [],
    );
    const ai = await aiState({ ...info, claude: claude().bin }, temp('gritship-state-'));
    expect(ai.codex?.week).toBeNull();
    expect(ai.models?.board).toEqual(['claude-sonnet-5-6', 'codex']);
    expect(spent('codex', reset * 1000)).toBe(false);
    noteSpent('codex', null);
  });

  it('requires an explicit choice and rechecks it for a job', async () => {
    const open = bins();
    const off = { ...open, enabled: false };
    const state = temp('gritship-state-');
    expect((await aiState(off, state)).codex).toMatchObject({
      enabled: false,
      ready: false,
      signedIn: true,
    });
    expect(await modelsNow(off, state)).toBeNull();
    const now = await aiState(open, state);
    expect(now.codex).toMatchObject({ enabled: true, ready: true, version: '0.180.0' });
    expect(now.models).toEqual({
      quick: ['codex'],
      board: ['codex'],
      coder: ['codex'],
      reviewer: ['codex'],
    });
    expect(await modelsNow(open, state)).toEqual(now.models);
    expect(await modelsNow(off, state)).toBeNull();
  });

  it('refuses an API login, an unknown answer, old flags and missing programs without showing private output', async () => {
    const api = await codexState(bins('Logged in using an API key - sensitive'));
    expect(api).toMatchObject({ signedIn: false, ready: false, said: null });
    expect(JSON.stringify(api)).not.toContain('sensitive');
    expect(await codexState(bins('unknown account'))).toMatchObject({
      signedIn: null,
      ready: false,
    });
    expect(await codexState(bins('Not logged in'))).toMatchObject({
      signedIn: false,
      ready: false,
    });
    expect(await codexState(bins(undefined, '--json'))).toMatchObject({
      current: false,
      ready: false,
    });
    expect((await codexState({ ...bins(), node: null })).ready).toBe(false);
    expect((await codexState({ ...bins(), codex: null })).version).toBeNull();
  });

  it('uses Codex first and prefers a separate reviewer', () => {
    expect(modelsFor(true, true, true)).toEqual({
      quick: ['codex', 'gemini-helium-low', 'claude-haiku-5-5'],
      board: ['codex', 'gemini-4-neon-medium', 'claude-sonnet-5-6'],
      coder: ['codex', 'gemini-4-neon-high', 'claude-opus-5-6'],
      reviewer: ['claude-opus-5-6', 'gemini-4-neon-high', 'codex'],
    });
    expect(modelsFor(false, true, true)?.reviewer).toEqual(['gemini-4-neon-high', 'codex']);
    expect(modelsFor(true, false, true)?.reviewer).toEqual(['claude-opus-5-6', 'codex']);
  });
});

describe('modelsFor', () => {
  it('gives no models while no tool is ready', () => {
    expect(modelsFor(false, false)).toBeNull();
  });

  it('prefers spare capacity without treating unknown usage as exhaustion or dropping any plan', () => {
    const normal = modelsFor(true, true, true, { used: { codex: 69, agy: 35 } });
    expect(normal).toEqual(modelsFor(true, true, true));
    const busy = modelsFor(true, true, true, { used: { codex: 93, claude: 74, agy: 70 } });
    expect(busy?.board).toEqual(['gemini-4-neon-medium', 'claude-sonnet-5-6', 'codex']);
    expect(busy?.reviewer).toEqual(['claude-opus-5-6', 'codex', 'gemini-4-neon-high']);
    const spent = modelsFor(true, true, true, {
      used: { claude: 95 },
      spent: (tool) => tool === 'codex',
    });
    expect(spent?.quick).toEqual(['gemini-helium-low', 'claude-haiku-5-5', 'codex']);
    expect(modelsFor(false, false, false, { available: ['gpt-6-luna'] })).toBeNull();
  });

  it('shows an independent reviewer even when the writer has more quota than every alternative', () => {
    const choices = modelsFor(true, true, true, { used: { codex: 2, agy: 76, claude: 90 } });
    expect(choices?.coder[0]).toBe('codex');
    expect(choices?.reviewer).toEqual(['gemini-4-neon-high', 'claude-opus-5-6', 'codex']);
  });

  it('lets Gemini go first with both tools, but not for the second reading', () => {
    const models = modelsFor(true, true);

    expect(models?.board).toEqual(['gemini-4-neon-medium', 'claude-sonnet-5-6']);
    expect(models?.coder).toEqual(['gemini-4-neon-high', 'claude-opus-5-6']);
    expect(models?.reviewer).toEqual(['claude-opus-5-6', 'gemini-4-neon-high']);
  });

  it('gives one tool all the work when it is the only one', () => {
    expect(modelsFor(true, false)).toEqual({
      quick: ['claude-haiku-5-5'],
      board: ['claude-sonnet-5-6'],
      coder: ['claude-opus-5-6'],
      reviewer: ['claude-opus-5-6'],
    });
    expect(modelsFor(false, true)).toEqual({
      quick: ['gemini-helium-low'],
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
});

describe('modelsNow', () => {
  const OUT = 'You are not signed in. Run agy login.\n';
  const gemini = modelsFor(false, true);

  afterEach(() => {
    vi.useRealTimers();
  });

  /** An agy whose version has kept to its limits, as the only tool on the Mac. */
  async function alone(tool = agy()) {
    const state = temp('gritship-state-');
    await proven(state, tool.bin, safe());
    const bins = { claude: '/no/claude', agy: tool.bin };
    return {
      bin: tool.bin,
      models: () => modelsNow(bins, state),
      page: () => aiState(bins, state),
      test: () => testAgy(bins, state, safe()),
      says: (usage: string) => fs.writeFileSync(path.join(tool.dir, 'usage'), usage),
      /** How often agy was asked for its quota list, which is its answer about the sign-in. */
      asks: () => {
        const file = path.join(tool.dir, 'asks');
        // Each question ends its line. One that was stopped can leave the file without a line.
        return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').length - 1 : 0;
      },
    };
  }

  it('uses a yes of agy again for 5 minutes, counted from the question', async () => {
    const start = Date.parse('2026-12-26T12:00:00Z');
    const minute = 60_000;
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    const one = await alone();

    const first = one.models();
    // The answer takes its time, and the yes is no younger for it.
    vi.setSystemTime(start + 4 * minute);
    expect(await first).toEqual(gemini);
    vi.setSystemTime(start + 5 * minute - 1);
    expect(await one.models()).toEqual(gemini);
    expect(one.asks()).toBe(1);

    vi.setSystemTime(start + 5 * minute);
    expect(await one.models()).toEqual(gemini);
    expect(one.asks()).toBe(2);
  });

  it.each([
    ['a no', { usage: OUT, code: 1 }],
    ['an error', { usage: 'connection reset\n', code: 1 }],
    ['an answer that is not clear', { usage: 'No quota data.\n' }],
  ])('asks again after %s', async (_, answer) => {
    const one = await alone(agy(answer));

    expect(await one.models()).toBeNull();
    expect(await one.models()).toBeNull();
    expect(one.asks()).toBe(2);
  });

  it('asks again after a question that the Stop button ended', async () => {
    const one = await alone();

    const stopped = withScope('shop', one.models);
    expect(stopScope('shop')).toBe(true);
    expect(await stopped).toBeNull();

    const before = one.asks();
    expect(await one.models()).toEqual(gemini);
    expect(one.asks()).toBe(before + 1);
  });

  it('does not call agy ready for a job that was stopped, also after a yes', async () => {
    const one = await alone();
    await one.models();

    const stopped = withScope('shop', one.models);
    expect(stopScope('shop')).toBe(true);

    expect(await stopped).toBeNull();
    expect(await one.models()).toEqual(gemini);
    expect(one.asks()).toBe(1);
  });

  it('gives agy no job once its program has changed or is gone', async () => {
    const one = await alone();
    expect(await one.models()).toEqual(gemini);

    fs.appendFileSync(one.bin, '# a new version\n');
    expect(await one.models()).toBeNull();
    fs.rmSync(one.bin);
    expect(await one.models()).toBeNull();
    // The yes still counts. It is the version that was looked at again.
    expect(one.asks()).toBe(1);
  });

  it('looks at Claude Code each time', async () => {
    const own = claude();
    const bins = { claude: own.bin, agy: '/no/agy' };
    const state = temp('gritship-state-');
    expect(await modelsNow(bins, state)).toEqual(modelsFor(true, false));

    fs.writeFileSync(path.join(own.dir, 'auth'), JSON.stringify({ loggedIn: false }));

    expect(await modelsNow(bins, state)).toBeNull();
  });

  it('leaves the page and the limits test with a new question each time', async () => {
    const one = await alone();
    await one.models();

    one.says('Gemini Models\tWeekly Limit Remaining\t40%\n');
    expect((await one.page()).agy.week).toEqual({ used: 60, resets: null });
    expect(one.asks()).toBe(2);
    await one.page();
    expect(one.asks()).toBe(3);
    await one.test();
    expect(one.asks()).toBe(4);
  });

  it('forgets the yes when the page gets another answer', async () => {
    const one = await alone();
    await one.models();
    one.says(OUT);
    expect(await one.models()).toEqual(gemini);

    expect((await one.page()).agy.signedIn).toBe(false);

    expect(await one.models()).toBeNull();
    expect(one.asks()).toBe(3);
  });

  it('does not take a yes from a question that is older than a no', async () => {
    // The first answer is held back until the test lets it go.
    const slow = program('agy', [
      "  --version) echo '1.6.4' ;;",
      '  usage) said=$(cat "$dir/usage")',
      '    if mkdir "$dir/held" 2>/dev/null; then',
      '      while [ ! -f "$dir/go" ]; do sleep 0.02; done',
      '    fi',
      '    echo "$said" ;;',
    ]);
    const list = quotas({ name: 'Gemini Models', buckets: [bucket('gemini-5h', '5h', 1)] });
    fs.writeFileSync(path.join(slow.dir, 'usage'), list);
    const one = await alone(slow);

    const older = one.models();
    await vi.waitFor(() => expect(fs.existsSync(path.join(slow.dir, 'held'))).toBe(true), 5_000);
    one.says(OUT);
    expect((await one.page()).agy.signedIn).toBe(false);
    fs.writeFileSync(path.join(slow.dir, 'go'), '');
    expect(await older).toEqual(gemini);

    expect(await one.models()).toBeNull();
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
      throw Object.assign(new Later('agy failed: RESOURCE_EXHAUSTED'), { out: 'limit' });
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

  afterEach(() => {
    vi.useRealTimers();
    onUntried(() => {});
  });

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
      /** How often agy was asked for its quota list, which is its answer about the sign-in. */
      asks: () => fs.readFileSync(path.join(tool.dir, 'asks'), 'utf8').split('\n').length - 1,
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

  it('is the same word when the yes about the sign-in is a remembered one', async () => {
    const { job, update, heard, asks } = await mac();
    // The look after the limits test asked, and that yes counts for 5 minutes.
    expect(asks()).toBe(1);

    update();
    expect(await Promise.all([job(), job()])).toEqual(Array(2).fill(modelsFor(true, false)));
    expect(heard).toEqual([true]);
    update();
    await job();
    expect(heard).toEqual([true, true]);
    expect(asks()).toBe(1);

    // And when agy is asked again.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 5 * 60_000 });
    update();
    await job();
    expect(heard).toEqual([true, true, true]);
    expect(asks()).toBe(2);
  });

  it('is one word when two jobs get their answers in the same step', async () => {
    // Two real programs never end that close together, so nothing is started here.
    const says: Record<string, string> = { '--help': HELP, auth: SIGNED_IN, usage: QUOTA };
    vi.resetModules();
    vi.doMock('./exec', () => ({
      halted: () => false,
      exec: (_: string, [asked = '']: string[]) =>
        Promise.resolve({ code: 0, out: says[asked] ?? '1.6.4', err: '' }),
    }));
    try {
      const fresh = await import('./connect');
      const state = temp('gritship-state-');
      fs.writeFileSync(path.join(state, 'agy-limits.json'), '{"version":"1-1","ok":true}');
      const bins = { claude: claude().bin, agy: agy().bin };
      const heard: boolean[] = [];
      fresh.onUntried((ready) => heard.push(ready));

      await Promise.all([fresh.modelsNow(bins, state), fresh.modelsNow(bins, state)]);

      expect(heard).toEqual([true]);
    } finally {
      vi.doUnmock('./exec');
      vi.resetModules();
    }
  });

  it.each([
    ['agy', '--version'],
    ['claude', '--help'],
    ['claude', 'auth'],
  ] as const)('is nothing when Stop ended the question "%s %s"', async (tool, question) => {
    const { bins, job, update, heard } = await mac();
    update();
    const script = `${bins[tool]}.sh`;
    const whole = fs.readFileSync(script, 'utf8');
    const held = path.join(path.dirname(bins[tool]), 'held');
    fs.writeFileSync(
      script,
      whole.replace('case', `[ "$1" = ${question} ] && { : > "$dir/held"; sleep 30; }\ncase`),
    );

    const stopped = withScope('shop', job);
    await vi.waitFor(() => expect(fs.existsSync(held)).toBe(true), 5_000);
    // The other questions get their answers meanwhile.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(stopScope('shop')).toBe(true);
    await stopped;
    expect(heard).toEqual([]);

    // The next job says it.
    fs.writeFileSync(script, whole);
    await job();
    expect(heard).toEqual([true]);
  });

  it('is nothing until Claude Code gives a clear answer too', async () => {
    const own = claude({ auth: 'Error: slow network\n', code: 1 });
    const { job, update, heard } = await mac({ claude: own.bin });
    update();
    await job();
    expect(heard).toEqual([]);

    fs.writeFileSync(path.join(own.dir, 'auth'), JSON.stringify({ loggedIn: false }));
    await job();
    expect(heard).toEqual([false]);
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

describe('the part of a weekly limit that is left to the owner', () => {
  const now = new Date('2026-12-27T12:00:00.000Z');
  const on = (day: number) => `2026-12-${day}T09:00:00.000Z`;
  /** Has each tool say how much of its week is used. One that is not named is not ready. */
  const say = (
    plans: { claude?: number | null; agy?: number | null },
    resets: { claude?: string | null; agy?: string | null } = {},
  ) => {
    for (const tool of ['claude', 'agy'] as const) {
      const used = plans[tool];
      // A week that is over says nothing any more.
      noteWeek({ used: 0, resets: '2020-01-01T00:00:00.000Z' }, 0, tool);
      if (typeof used !== 'number') continue;
      const at = resets[tool];
      noteWeek({ used, resets: at === undefined ? on(28) : at }, now.getTime(), tool);
    }
    noteReady(plans.claude !== undefined, plans.agy !== undefined, now.getTime());
  };
  const both = ['claude', 'agy'] as const;

  it('can spare a third plan when two tools can still write and review', () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    say({ claude: 90, agy: 10 });
    noteReady(true, true, now.getTime(), true);
    expect(heldTask(now)).toBeNull();
    expect(bySelf(() => spare(['codex', 'gemini-a', 'claude-b']))).toEqual(['codex', 'gemini-a']);
    say({ claude: 90, agy: 88 }, { claude: on(30), agy: on(29) });
    noteReady(true, true, now.getTime(), true);
    expect(heldTask(now)?.until).toBe(on(29));
    expect(heldRun(['claude', 'agy', 'codex'], now)).toBeNull();
  });

  afterEach(() => {
    say({});
    vi.useRealTimers();
  });

  it('begins at 85 percent, with one tool on the Mac', () => {
    for (const tool of both) {
      say({ [tool]: 84 });
      expect(heldRun(both, now)).toBeNull();
      expect(heldTask(now)).toBeNull();
      for (const used of [85, 100]) {
        say({ [tool]: used });
        const saves = { plans: [{ tool, used }], until: on(28) };
        expect(heldRun(both, now)).toEqual(saves);
        expect(heldTask(now)).toEqual(saves);
      }
    }
  });

  it('holds back a run only when each tool that could do it is there', () => {
    say({ claude: 85, agy: 84 });
    expect(heldRun(both, now)).toBeNull();
    // agy cannot search the web, so it is no way out for such a run.
    expect(heldRun(['claude'], now)).toMatchObject({ plans: [{ tool: 'claude', used: 85 }] });

    say({ claude: 84, agy: 85 });
    expect(heldRun(both, now)).toBeNull();
    expect(heldRun(['claude'], now)).toBeNull();
  });

  it('holds back a task when one of the two plans is there: a change needs a writer and a reader', () => {
    say({ claude: 85, agy: 20 });
    expect(heldTask(now)?.plans).toEqual([{ tool: 'claude', used: 85 }]);
    say({ claude: 20, agy: 85 });
    expect(heldTask(now)?.plans).toEqual([{ tool: 'agy', used: 85 }]);
  });

  it('ends for a run when the first of two plans starts again, and for a task when the last does', () => {
    say({ claude: 90, agy: 86 }, { claude: on(30), agy: on(29) });

    const plans = [
      { tool: 'agy', used: 86 },
      { tool: 'claude', used: 90 },
    ];
    expect(heldRun(both, now)).toEqual({ plans, until: on(29) });
    expect(heldTask(now)).toEqual({ plans, until: on(30) });

    // Of a limit without a time nobody can say when it starts again.
    say({ claude: 90, agy: 86 }, { claude: null, agy: on(29) });
    expect(heldRun(both, now)?.until).toBe(on(29));
    expect(heldTask(now)?.until).toBeNull();
  });

  it('is over once the limit has started again', () => {
    say({ claude: 100 });

    expect(heldRun(both, new Date(Date.parse(on(28)) - 1))).not.toBeNull();
    expect(heldRun(both, new Date(on(28)))).toBeNull();
    expect(heldTask(new Date(on(28)))).toBeNull();
  });

  it('holds back nothing where nobody knows the share, or which tools are ready', () => {
    say({ claude: null, agy: 90 });
    expect(heldRun(both, now)).toBeNull();
    expect(heldRun(['claude'], now)).toBeNull();

    say({ claude: 90 });
    noteReady(false, false, now.getTime());
    expect(heldRun(both, now)).toBeNull();
    expect(heldTask(now)).toBeNull();
  });

  it('does not count a tool that is not ready', () => {
    say({ claude: 20, agy: 90 });
    noteReady(true, false);

    expect(heldRun(both, now)).toBeNull();
    expect(heldTask(now)).toBeNull();
  });

  it('keeps the models of such a plan from work that nobody asked for, also as the second ones', () => {
    vi.useFakeTimers({ toFake: ['Date'], now });
    const board = modelsFor(true, true)?.board ?? [];
    say({ claude: 85, agy: 20 });

    expect(bySelf(() => spare(board))).toEqual(['gemini-4-neon-medium']);
    // What the owner starts gets all of them.
    expect(spare(board)).toEqual(board);
    say({ claude: 84, agy: 85 });
    expect(bySelf(() => spare(board))).toEqual(['claude-sonnet-5-6']);
    // That no AI is ready would not be true.
    say({ claude: 85, agy: 85 });
    expect(bySelf(() => spare(board))).toEqual(board);
  });

  it('chooses once for a run, so that a run of two jobs that has begun goes to its end', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now });
    const board = modelsFor(true, true)?.board ?? [];
    say({ claude: 84, agy: 20 });

    const jobs = await bySelf(async () => {
      const first = spare(board);
      await Promise.resolve();
      say({ claude: 86, agy: 20 });
      return [first, spare(board)];
    });

    expect(jobs).toEqual([board, board]);
    expect(bySelf(() => spare(board))).toEqual(['gemini-4-neon-medium']);
  });

  it('knows the week of agy and which tools are ready from the question of a job', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now });
    const own = agy({
      json: quotas({
        name: 'Gemini Models',
        buckets: [bucket('gemini-weekly', 'weekly', 0.14, on(29))],
      }),
    });
    const state = temp('gritship-state-');
    await proven(state, own.bin, safe());

    await modelsNow({ claude: '/no/claude', agy: own.bin }, state);

    expect(lookedAt()).toBe(now.getTime());
    expect(heldRun(both, now)).toEqual({ plans: [{ tool: 'agy', used: 86 }], until: on(29) });
    // The page asks too. An account without a weekly limit holds nothing back.
    const free = quotas({ name: 'Gemini Models', buckets: [bucket('gemini-5h', '5h', 1)] });
    fs.writeFileSync(path.join(own.dir, 'json'), free);
    await aiState({ claude: '/no/claude', agy: own.bin }, state);
    expect(heldRun(both, now)).toBeNull();
  });

  it('learns nothing from questions that the Stop button ended', async () => {
    say({ claude: 90 });
    const own = claude();

    const stopped = withScope('shop', () =>
      modelsNow({ claude: own.bin, agy: '/no/agy' }, temp('gritship-state-')),
    );
    expect(stopScope('shop')).toBe(true);
    await stopped;

    expect(heldRun(both, now)).not.toBeNull();
  });
});
