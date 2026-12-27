import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stand as program } from '../../../test/stand';
import { Later, type Job } from './ask';
import { acted, claude } from './claude';

const made: string[] = [];
const temp = (name: string) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  made.push(dir);
  return dir;
};

/** The last line of what Claude Code prints for a job: how the job ended, and its answer. */
const ending = (answer: object) => JSON.stringify({ type: 'result', ...answer });

/** What Claude Code prints for a job: one line for each record, in the order given. */
const lines = (...records: object[]) => records.map((record) => JSON.stringify(record)).join('\n');

/** A line of Claude Code about the limits of the plan, as version 2.1.358 printed it. */
const limit = (windows: object, more: object = {}) => ({
  type: 'rate_limit_event',
  rate_limit_info: {
    status: 'allowed',
    resetsAt: 1798336800,
    rateLimitType: 'seven_day',
    unifiedWindows: windows,
    ...more,
  },
});

/**
 * A program that stands in for Claude Code. It writes down how it was started, then prints
 * the answer and ends with the exit code that the test set. No model is called. An answer
 * that is no text is printed as the last line of a job.
 */
function stand(answer: unknown = { is_error: false, structured_output: { ok: true } }, code = 0) {
  const dir = temp('gritship-stand-');
  const bin = path.join(dir, 'claude');
  const seen = (name: string) => fs.readFileSync(path.join(dir, name), 'utf8');
  fs.writeFileSync(
    path.join(dir, 'answer'),
    typeof answer === 'string' ? answer : ending(answer as object),
  );
  program(
    bin,
    [
      `dir='${dir}'`,
      'printf "%s\\n" "$@" > "$dir/args"',
      'cat > "$dir/input"',
      'pwd -P > "$dir/folder"',
      'ls -A > "$dir/files"',
      'echo "${ANTHROPIC_API_KEY-none}" > "$dir/key"',
      'env > "$dir/env"',
      'cat "$dir/answer"',
      `exit ${code}`,
      '',
    ].join('\n'),
  );
  return {
    bin,
    args: () => seen('args').split('\n').slice(0, -1),
    input: () => seen('input'),
    folder: () => seen('folder').trim(),
    files: () => seen('files'),
    key: () => seen('key').trim(),
    /**
     * What the program got in its environment under each of these names, where it got one. The
     * rest is not returned: a test that fails must not print the environment of a person.
     */
    env: (...names: string[]) =>
      Object.fromEntries(
        seen('env')
          .split('\n')
          .map((line) => [line.split('=')[0] ?? '', line.slice(line.indexOf('=') + 1)] as const)
          .filter(([name]) => names.includes(name)),
      ),
  };
}

const schema: Job['schema'] = {
  type: 'object',
  properties: { ok: { type: 'boolean' } },
  required: ['ok'],
};
const job: Job & { model: string } = { prompt: 'Is it done?', schema, model: 'claude-opus-5-6' };

/** A line of Claude Code for a tool that the model starts, as version 2.1.358 printed it. */
const uses = (name: string, input: object) => ({
  type: 'assistant',
  message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name, input }] },
});

describe('acted', () => {
  const at = '/work/task-1';
  const said = (name: string, input: object) => acted(JSON.stringify(uses(name, input)), at);

  it('says which file the tool reads, edits or writes, by its path from the folder', () => {
    expect(said('Read', { file_path: `${at}/src/a.ts` })).toEqual({
      does: 'reads',
      on: 'src/a.ts',
    });
    expect(said('Edit', { file_path: `${at}/src/a.ts`, old_string: 'a', new_string: 'b' })).toEqual(
      {
        does: 'edits',
        on: 'src/a.ts',
      },
    );
    expect(said('Write', { file_path: `${at}/NOTES.md`, content: 'x' })).toEqual({
      does: 'writes',
      on: 'NOTES.md',
    });
  });

  it('says that the tool searches, and names no one thing for that', () => {
    expect(said('Grep', { pattern: 'hello' })).toEqual({ does: 'searches', on: null });
    expect(said('Glob', { pattern: '**/*.ts' })).toEqual({ does: 'searches', on: null });
    expect(said('WebSearch', { query: 'a secret of the owner' })).toEqual({
      does: 'asks',
      on: null,
    });
  });

  it('names a page that the tool fetches by its host alone', () => {
    expect(said('WebFetch', { url: 'https://www.example.com/a?b=1', prompt: 'x' })).toEqual({
      does: 'opens',
      on: 'www.example.com',
    });
    expect(said('WebFetch', { url: 'no address' })).toBeNull();
  });

  it('says nothing of a file outside the folder, of the answer, and of any other line', () => {
    expect(said('Read', { file_path: '/skills/forge/guide.md' })).toBeNull();
    expect(said('StructuredOutput', { ok: true })).toBeNull();
    expect(said('Read', {})).toBeNull();
    expect(acted(JSON.stringify(limit({})), at)).toBeNull();
    expect(acted(ending({ is_error: false, result: 'a "tool_use" in passing' }), at)).toBeNull();
    expect(acted('{"type":"assistant","message":{"content":[{"type":"tool_use"', at)).toBeNull();
    expect(acted('', at)).toBeNull();
  });
});

describe('claude', () => {
  afterEach(() => {
    for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
    delete process.env['ANTHROPIC_API_KEY'];
    vi.unstubAllEnvs();
  });

  it('says what the tool does while it works on a job', async () => {
    const cwd = temp('gritship-work-');
    const program = stand(
      lines(
        uses('Read', { file_path: path.join(cwd, 'src', 'a.ts') }),
        uses('Grep', { pattern: 'hello' }),
        uses('Edit', { file_path: path.join(cwd, 'src', 'a.ts') }),
        { type: 'result', is_error: false, structured_output: { ok: true } },
      ),
    );
    const heard: unknown[] = [];

    const reply = await claude({ ...job, cwd, acts: (action) => heard.push(action) }, program.bin);

    expect(reply.value).toEqual({ ok: true });
    expect(heard).toEqual([
      { does: 'reads', on: 'src/a.ts' },
      { does: 'searches', on: null },
      { does: 'edits', on: 'src/a.ts' },
    ]);
  });

  it.each([
    ['claude-haiku-5-5', 'low'],
    ['claude-sonnet-5-6', 'medium'],
  ])('chooses effort for %s without changing the tools', async (model, level) => {
    const program = stand();
    await claude({ ...job, model }, program.bin);
    const args = program.args();
    expect(args[args.indexOf('--effort') + 1]).toBe(level);
    expect(args[args.indexOf('--model') + 1]).toBe(model);
  });

  it('starts Claude Code in restricted mode, with the tools of the job and no others', async () => {
    const program = stand();

    await claude({ ...job, tools: ['Read', 'Glob'] }, program.bin);

    expect(program.args()).toEqual([
      '-p',
      '--restricted',
      '--tools',
      'Read,Glob',
      '--strict-mcp-config',
      '--no-session-persistence',
      '--disable-slash-commands',
      '--permission-prompts',
      'none',
      '--model',
      'claude-opus-5-6',
      '--effort',
      'medium',
      '--output-format',
      'stream-json',
      '--verbose',
      '--json-schema',
      JSON.stringify(schema),
    ]);
  });

  it('says why there is no answer without the colors for a terminal', async () => {
    const program = stand('\u001b[31mnetwork is down\u001b[0m', 1);

    await expect(claude(job, program.bin)).rejects.toThrow(
      /^Claude gave no answer \(exit 1\): network is down$/,
    );
  });

  it('starts where a company set the servers of Claude Code, and gives the job none of them', async () => {
    const program = stand();
    const managed = path.join(temp('gritship-managed-'), 'managed-mcp.json');
    fs.writeFileSync(managed, '{"mcpServers":{}}');

    await claude(job, program.bin, managed);

    // Claude Code ends at once when it gets this one beside such a file.
    expect(program.args()).not.toContain('--strict-mcp-config');
    const at = program.args().indexOf('--disallowedTools');
    expect(program.args()[at + 1]).toBe('mcp__*');
  });

  it('gives a job that names no tools none at all', async () => {
    const program = stand();

    await claude(job, program.bin);

    expect(program.args().slice(2, 4)).toEqual(['--tools', '']);
  });

  it('writes the prompt to the program, and keeps it out of the process list', async () => {
    const program = stand();

    await claude(job, program.bin);

    expect(program.input()).toBe('Is it done?');
    expect(program.args().join(' ')).not.toContain('Is it done?');
  });

  it('lets only a job that may change files accept its own edits', async () => {
    const reader = stand();
    const editor = stand();

    await claude({ ...job, tools: ['Read'] }, reader.bin);
    await claude({ ...job, tools: ['Read', 'Edit'], edit: true }, editor.bin);

    expect(reader.args()).not.toContain('--permission-mode');
    expect(editor.args().join(' ')).toContain('--permission-mode acceptEdits');
  });

  it('answers for the web tools, because nobody is there to do it', async () => {
    const reader = stand();
    const web = stand();

    await claude({ ...job, tools: ['Read'] }, reader.bin);
    await claude({ ...job, tools: ['Read', 'WebSearch', 'WebFetch'] }, web.bin);

    expect(reader.args()).not.toContain('--allowedTools');
    expect(web.args().join(' ')).toContain('--allowedTools Read,WebSearch,WebFetch');
  });

  it('lets a job with named websites fetch from those, and allows nothing else of the web', async () => {
    const program = stand();
    const sites = ['example.com', 'www.example.com'];

    await claude({ ...job, tools: ['Read', 'WebSearch', 'WebFetch'], sites }, program.bin);

    const args = program.args();
    expect(args[args.indexOf('--allowedTools') + 1]).toBe(
      'Read,WebFetch(domain:example.com),WebFetch(domain:www.example.com)',
    );
  });

  it('allows no fetch at all when the list of websites is empty', async () => {
    const program = stand();

    await claude({ ...job, tools: ['Read', 'WebFetch'], sites: [] }, program.bin);

    const args = program.args();
    expect(args[args.indexOf('--allowedTools') + 1]).toBe('Read');
  });

  it('does not start for a website whose name is not the name of a host', async () => {
    const program = stand();
    const names = ['*', 'example.com)', 'a.com,Bash', 'https://example.com', 'Example.com', ''];

    for (const name of names) {
      await expect(
        claude({ ...job, tools: ['WebFetch'], sites: ['example.com', name] }, program.bin),
      ).rejects.toThrow('Not the name of a website');
    }
    expect(fs.existsSync(path.join(path.dirname(program.bin), 'args'))).toBe(false);
  });

  it('works in the folder of the job, and leaves that folder there', async () => {
    const program = stand();
    const cwd = temp('gritship-work-');

    await claude({ ...job, cwd }, program.bin);

    expect(program.folder()).toBe(cwd);
    expect(fs.existsSync(cwd)).toBe(true);
  });

  it('lets a job read in the folders that it names beside its own', async () => {
    const program = stand();
    const plain = stand();

    await claude({ ...job, tools: ['Read'], dirs: ['/lent/radar-1', '/lent/more'] }, program.bin);
    await claude({ ...job, tools: ['Read'] }, plain.bin);

    const args = program.args();
    const at = args.indexOf('--add-dir');
    expect(args.slice(at, at + 5)).toEqual([
      '--add-dir',
      '/lent/radar-1',
      '--add-dir',
      '/lent/more',
      '--model',
    ]);
    expect(plain.args()).not.toContain('--add-dir');
  });

  it('does not start for a folder that is not named by its full path', async () => {
    const program = stand();

    for (const dir of ['--dangerously-skip-permissions', 'lent', './lent', '']) {
      await expect(claude({ ...job, tools: ['Read'], dirs: [dir] }, program.bin)).rejects.toThrow(
        'Not the full path of a folder',
      );
    }
    expect(fs.existsSync(path.join(path.dirname(program.bin), 'args'))).toBe(false);
  });

  it('gives a job without a folder an empty one, and removes it afterwards', async () => {
    const program = stand();

    await claude({ ...job, tools: ['WebSearch', 'WebFetch'] }, program.bin);

    const prefix = path.join(fs.realpathSync(os.tmpdir()), 'gritship-job-');
    expect(program.folder().startsWith(prefix)).toBe(true);
    expect(program.files()).toBe('');
    expect(fs.existsSync(program.folder())).toBe(false);
    // A job on the web has no tool for files.
    expect(program.args().slice(2, 4)).toEqual(['--tools', 'WebSearch,WebFetch']);
  });

  it('removes that folder after a failure too', async () => {
    const program = stand('no answer', 1);

    await expect(claude(job, program.bin)).rejects.toThrow(Later);

    expect(fs.existsSync(program.folder())).toBe(false);
  });

  it('keeps an API key in the environment away from Claude Code', async () => {
    const program = stand();
    process.env['ANTHROPIC_API_KEY'] = 'a-key';

    await claude(job, program.bin);

    expect(program.key()).toBe('none');
  });

  it('keeps away what would have another account or another provider pay for the job', async () => {
    const program = stand();
    // Each of these has Claude Code leave the plan that the owner is signed in to.
    const others = [
      'ANTHROPIC_AUTH_TOKEN',
      'ANTHROPIC_BASE_URL',
      'CLAUDE_CODE_USE_BEDROCK',
      'CLAUDE_CODE_USE_VERTEX',
      // A provider that a later version of Claude Code added. The next one has no name here yet.
      'CLAUDE_CODE_USE_FOUNDRY',
    ];
    for (const name of others) vi.stubEnv(name, '1');

    await claude(job, program.bin);

    expect(program.env(...others)).toEqual({});
  });

  it('gives Claude Code only what it needs of the environment, and none of the secrets there', async () => {
    const program = stand();
    const away = [
      'AWS_SECRET_ACCESS_KEY',
      'GITHUB_TOKEN',
      'SSH_AUTH_SOCK',
      // These have Claude Code take the job for a part of the session that the app was started in.
      'CLAUDECODE',
      'CLAUDE_CODE_ENTRYPOINT',
      // This would win over the level that the job is started with.
      'CLAUDE_CODE_EFFORT_LEVEL',
      'NODE_OPTIONS',
      'NODE_TLS_REJECT_UNAUTHORIZED',
    ];
    for (const name of away) vi.stubEnv(name, 'x');
    const kept = {
      HOME: process.env['HOME'] ?? '',
      USER: 'someone',
      LANG: 'de_DE.UTF-8',
      LC_ALL: 'de_DE.UTF-8',
      XDG_CONFIG_HOME: '/somewhere/config',
      // An address with a name and a password is how such a proxy lets a program through.
      HTTPS_PROXY: 'http://someone:word@proxy.example.com:8080',
      no_proxy: 'localhost',
      NODE_EXTRA_CA_CERTS: '/somewhere/company.pem',
      CLAUDE_CONFIG_DIR: '/somewhere/claude',
      CLAUDE_CODE_OAUTH_TOKEN: 'of-the-plan',
    };
    for (const [name, value] of Object.entries(kept)) vi.stubEnv(name, value);

    await claude(job, program.bin);

    expect(program.env(...Object.keys(kept))).toEqual(kept);
    expect(program.env('PATH')['PATH']).toContain('/usr/bin');
    expect(program.env(...away)).toEqual({});
  });

  it('starts Claude Code without the servers of the account and without its memory', async () => {
    const program = stand();
    vi.stubEnv('ENABLE_CLAUDEAI_MCP_SERVERS', 'true');

    await claude(job, program.bin);

    const set = { ENABLE_CLAUDEAI_MCP_SERVERS: 'false', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' };
    expect(program.env(...Object.keys(set))).toEqual(set);
  });

  it('returns the answer in the shape that was asked for', async () => {
    const program = stand({ is_error: false, result: 'Done.', structured_output: { ok: false } });

    expect(await claude(job, program.bin)).toEqual({
      value: { ok: false },
      usage: null,
      week: null,
    });
  });

  it('reads the answer from the last line, after the lines of the work', async () => {
    const program = stand(
      lines(
        { type: 'system', subtype: 'init', cwd: '/somewhere' },
        { type: 'assistant', message: { content: [{ type: 'text', text: '{"ok":false}' }] } },
        { type: 'result', is_error: false, structured_output: { ok: false } },
        { type: 'result', is_error: false, structured_output: { ok: true } },
      ) + '\n',
    );

    expect((await claude(job, program.bin)).value).toEqual({ ok: true });
  });

  it('returns what Claude Code said of the weekly limit of the plan', async () => {
    const program = stand(
      lines(
        { type: 'system', subtype: 'init' },
        limit({ seven_day: { utilization: 0.55, resetsAt: 1798336800, status: 'allowed' } }),
        { type: 'result', is_error: false, structured_output: { ok: true } },
      ),
    );

    expect((await claude(job, program.bin)).week).toEqual({
      used: 55,
      resets: '2026-12-27T02:00:00.000Z',
    });
  });

  it('takes the newest word on the limit when a job got several, and the week only', async () => {
    const program = stand(
      lines(
        limit({ seven_day: { utilization: 0.4, resetsAt: 1798336800 } }),
        limit({
          five_hour: { utilization: 0.9, resetsAt: 1798000000 },
          seven_day: { utilization: 0.412, resetsAt: 1798336800 },
        }),
        { type: 'result', is_error: false, structured_output: { ok: true } },
      ),
    );

    expect((await claude(job, program.bin)).week).toEqual({
      used: 41,
      resets: '2026-12-27T02:00:00.000Z',
    });
  });

  it('reads a limit that is named without a list of windows', async () => {
    const week = { type: 'rate_limit_event', rate_limit_info: { rateLimitType: 'seven_day' } };
    const said = (info: object) =>
      stand(
        lines(
          { ...week, rate_limit_info: { ...week.rate_limit_info, ...info } },
          { type: 'result', is_error: false, structured_output: { ok: true } },
        ),
      );

    expect((await claude(job, said({ utilization: 1.3, resetsAt: 1798336800 }).bin)).week).toEqual({
      used: 100,
      resets: '2026-12-27T02:00:00.000Z',
    });
    expect((await claude(job, said({ utilization: 0 }).bin)).week).toEqual({
      used: 0,
      resets: null,
    });
  });

  it('takes nothing from a line about a limit that is not in a form it knows', async () => {
    const odd = [
      limit(
        { five_hour: { utilization: 0.9, resetsAt: 1798000000 } },
        { rateLimitType: 'five_hour' },
      ),
      limit({ seven_day: { utilization: '0.5', resetsAt: 1798336800 } }),
      limit({ seven_day: { utilization: -0.1 } }),
      limit({ seven_day: { utilization: Number.NaN } }),
      limit({ seven_day: 'half' }),
      { type: 'rate_limit_event', rate_limit_info: 'none' },
      { type: 'rate_limit_event' },
    ];

    for (const line of odd) {
      const program = stand(
        lines(line, { type: 'result', is_error: false, structured_output: { ok: true } }),
      );
      expect((await claude(job, program.bin)).week).toBeNull();
    }
    // Each case starts a stand-in of its own, and macOS looks at a new program before its first start.
  }, 30_000);

  it('names no time for a limit whose time is no time', async () => {
    for (const resetsAt of ['tomorrow', -5, 0, 1e300, Number.NaN]) {
      const program = stand(
        lines(limit({ seven_day: { utilization: 0.2, resetsAt } }), {
          type: 'result',
          is_error: false,
          structured_output: { ok: true },
        }),
      );
      expect((await claude(job, program.bin)).week).toEqual({ used: 20, resets: null });
    }
  });

  it('returns what the job took, with what went into the cache counted as new', async () => {
    const program = stand({
      is_error: false,
      structured_output: { ok: true },
      num_turns: 3,
      total_cost_usd: 0.0015,
      usage: {
        input_tokens: 4,
        cache_creation_input_tokens: 5677,
        cache_read_input_tokens: 9948,
        output_tokens: 631,
      },
    });

    expect((await claude(job, program.bin)).usage).toEqual({
      input: 5681,
      cached: 9948,
      output: 631,
    });
  });

  it('reports the failure that Claude Code names', async () => {
    const limit = stand({ is_error: true, result: 'Claude AI usage limit reached' });
    const shapeless = stand({ is_error: false, subtype: 'error_max_turns' });
    const wrong = stand({ is_error: true, result: 'x', structured_output: { ok: true } }, 1);

    await expect(claude(job, limit.bin)).rejects.toThrow(/Claude failed: Claude AI usage limit/);
    await expect(claude(job, shapeless.bin)).rejects.toThrow(/Claude failed: error_max_turns/);
    await expect(claude(job, wrong.bin)).rejects.toThrow(/Claude failed: x/);
    await expect(claude(job, limit.bin)).rejects.toThrow(Later);
  });

  it('reports the errors that Claude Code lists, without the lines for its makers', async () => {
    const program = stand({
      is_error: true,
      subtype: 'error_during_execution',
      errors: ['[ede_diagnostic] result_type=user', 'The connection was closed.', 7],
    });
    const none = stand({ is_error: true, subtype: 'error_during_execution', errors: [] });

    await expect(claude(job, program.bin)).rejects.toThrow(
      /^Claude failed: The connection was closed\.$/,
    );
    await expect(claude(job, none.bin)).rejects.toThrow(/^Claude failed: error_during_execution$/);
  });

  it('says how a job ended that counts as done and has no answer', async () => {
    const done = { is_error: false, subtype: 'success' };
    const ends: [object, string][] = [
      [{ ...done, result: '', terminal_reason: 'prompt_too_long' }, 'prompt_too_long'],
      [
        { ...done, result: 'I cannot help.', stop_reason: 'refusal', terminal_reason: 'completed' },
        'refusal: I cannot help.',
      ],
      [{ ...done, result: '', terminal_reason: 'completed' }, 'it ended without an answer'],
      [{ ...done, result: 'All good.' }, 'it ended without an answer: All good.'],
    ];

    for (const [end, why] of ends) {
      const error = await claude(job, stand(end).bin).catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(Later);
      expect((error as Later).message).toBe(`Claude failed: ${why}`);
    }
  });

  it('passes on what a job that failed got about the weekly limit', async () => {
    // A limit that is used up is why a job fails, and then the number counts most.
    const program = stand(
      lines(
        limit(
          { seven_day: { utilization: 1.02, resetsAt: 1798336800, status: 'rejected' } },
          { status: 'rejected' },
        ),
        { type: 'result', is_error: true, result: 'Usage limit reached' },
      ),
      1,
    );

    const error = await claude(job, program.bin).catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(Later);
    expect((error as Later).message).toMatch(/Usage limit reached/);
    expect((error as Later).week).toEqual({ used: 100, resets: '2026-12-27T02:00:00.000Z' });
  });

  /** The failure of a job that printed these lines. */
  const failure = async (...printed: object[]) => {
    const error = await claude(job, stand(lines(...printed), 1).bin).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Later);
    return error as Later;
  };
  const refused = {
    type: 'result',
    subtype: 'success',
    is_error: true,
    result: "You've hit your session limit",
  };

  it('knows by the class of an error that Claude Code can do no job now, and why', async () => {
    const named = (error: string) => ({ type: 'assistant', error, message: { content: [] } });

    expect((await failure(named('rate_limit'), refused)).out).toBe('limit');
    expect((await failure(named('billing_error'), refused)).out).toBe('limit');
    expect((await failure(named('authentication_failed'), refused)).out).toBe('account');
    expect((await failure(named('server_error'), refused)).out).toBe('service');
    // Without a class, the number that the service answered with says it.
    expect((await failure({ ...refused, api_error_status: 429 })).out).toBe('limit');
    expect((await failure({ ...refused, api_error_status: 401 })).out).toBe('account');
    expect((await failure({ ...refused, api_error_status: 529 })).out).toBe('service');
    // These are about the one job, and the next one can go well.
    expect((await failure(named('invalid_request'), refused)).out).toBeUndefined();
    expect((await failure({ ...refused, api_error_status: 400 })).out).toBeUndefined();
    // Each case starts a stand-in of its own, and macOS looks at a new program before its first start.
  }, 30_000);

  it('takes nothing of that from words, which can be the ones of a model', async () => {
    const wrote = 'The page says "usage limit reached", error 429.';
    const done = { type: 'result', subtype: 'success', is_error: false, result: wrote };

    expect((await failure(done)).out).toBeUndefined();
    expect((await failure({ ...done, is_error: true })).out).toBeUndefined();
  });

  it('says when a limit starts again over which Claude Code refused the job', async () => {
    const over = { ...refused, api_error_status: 429 };
    const until = '2026-12-27T02:00:00.000Z';
    const said = async (more: object, end: object = over) =>
      (await failure(limit({}, more), end)).until;

    expect(await said({ status: 'rejected', rateLimitType: 'five_hour' })).toBe(until);
    expect(await said({ status: 'rejected', rateLimitType: 'seven_day' })).toBe(until);
    // Another family of models has a limit of its own, which leaves the one of the job.
    expect(await said({ status: 'rejected', rateLimitType: 'seven_day_opus' })).toBeUndefined();
    // A warning refuses nothing.
    expect(await said({ status: 'allowed_warning', rateLimitType: 'five_hour' })).toBeUndefined();
    expect(
      await said({ status: 'rejected', rateLimitType: 'five_hour', resetsAt: 'soon' }),
    ).toBeUndefined();
    // The limit is used up and the owner pays for more, so what failed was something else.
    const other = { ...refused, result: 'x', api_error_status: 400 };
    expect(await said({ status: 'rejected', rateLimitType: 'five_hour' }, other)).toBeUndefined();
  });

  it('says what a job took that failed', async () => {
    const program = stand(
      {
        is_error: true,
        result: 'No',
        usage: {
          input_tokens: 4,
          cache_creation_input_tokens: 96,
          cache_read_input_tokens: 9948,
          output_tokens: 631,
        },
      },
      1,
    );

    const error = await claude(job, program.bin).catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(Later);
    expect((error as Later).usage).toEqual({ input: 100, cached: 9948, output: 631 });
  });

  it('adds up the turns of a job that was cut short, each turn once', async () => {
    // The lines of a job with two turns, as version 2.1.358 printed them. A job that ran out of
    // time, or that was stopped, never gets the last line with the sum.
    const turn = (id: string, usage: object) => ({
      type: 'assistant',
      message: { id, content: [{ type: 'text', text: 'On it.' }], usage },
    });
    const first = {
      input_tokens: 2,
      cache_creation_input_tokens: 2361,
      cache_read_input_tokens: 1701,
      output_tokens: 16,
    };
    const second = {
      input_tokens: 2,
      cache_creation_input_tokens: 122,
      cache_read_input_tokens: 4062,
      output_tokens: 1,
    };
    const program = stand(
      lines(
        turn('msg_1', first),
        // A turn with two parts is printed as two lines with the same numbers.
        turn('msg_1', first),
        { type: 'user', message: { content: [] } },
        turn('msg_2', second),
        { type: 'assistant', message: { id: 'msg_3', content: [], usage: 'a lot' } },
      ),
      124,
    );

    const error = await claude(job, program.bin).catch((thrown: unknown) => thrown);

    expect((error as Later).message).toMatch(/Claude gave no answer \(exit 124\)/);
    expect((error as Later).usage).toEqual({ input: 2487, cached: 5763, output: 17 });
  });

  it('names no usage with a failure of a job that said none', async () => {
    const error = await claude(job, stand({ is_error: true, result: 'No' }).bin).catch(
      (thrown: unknown) => thrown,
    );

    expect(error).toBeInstanceOf(Later);
    expect((error as Later).usage).toBeUndefined();
  });

  it('names no limit with a failure of a job that got none', async () => {
    const error = await claude(job, stand({ is_error: true, result: 'No' }).bin).catch(
      (thrown: unknown) => thrown,
    );

    expect(error).toBeInstanceOf(Later);
    expect((error as Later).week).toBeUndefined();
  });

  it('reports output that is no answer', async () => {
    const text = stand("error: unknown option '--restricted'", 1);

    await expect(claude(job, text.bin)).rejects.toThrow(
      /Claude gave no answer \(exit 1\): error: unknown option/,
    );
    await expect(claude(job, stand('null').bin)).rejects.toThrow(/Claude gave no answer/);
    await expect(claude(job, stand('[1]').bin)).rejects.toThrow(/Claude gave no answer/);
    await expect(claude(job, text.bin)).rejects.toThrow(Later);
  });

  it('does not quote the lines of its work when the answer never came', async () => {
    const cut = stand(lines({ type: 'system', subtype: 'init', cwd: '/Users/someone/work' }), 1);

    const failed = await claude(job, cut.bin).catch((error: unknown) => String(error));

    expect(failed).toMatch(/Claude gave no answer \(exit 1\)/);
    expect(failed).not.toContain('someone');
  });

  it('reports a Claude Code that is not installed', async () => {
    await expect(claude(job, '/no/such/claude')).rejects.toThrow(/gave no answer \(exit 127\)/);
  });

  it('stops a job that runs longer than its minutes', async () => {
    const dir = temp('gritship-slow-');
    const slow = path.join(dir, 'claude');
    fs.writeFileSync(slow, '#!/bin/sh\nsleep 30\n', { mode: 0o755 });

    await expect(claude({ ...job, minutes: 0.005 }, slow)).rejects.toThrow(/exit 124/);
  });
});
