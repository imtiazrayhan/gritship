import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stand } from '../../../test/stand';
import { ask, type Handed } from './ask';
import { codex } from './codex';
import { Stopped } from './exec';

const made: string[] = [];
function temp() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-codex-')));
  made.push(dir);
  return dir;
}
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const job: Handed = {
  model: 'codex',
  prompt: 'private job',
  schema: {
    type: 'object',
    properties: { ok: { type: 'boolean' } },
    required: ['ok'],
    additionalProperties: false,
  },
};
const message = (text: string, phase = 'final_answer') => ({
  type: 'item.completed',
  item: { type: 'agent_message', text, phase },
});
const final = message('{"ok":true}');
const done = {
  type: 'turn.completed',
  usage: { input_tokens: 40, cached_input_tokens: 14, output_tokens: 8 },
};

function program(events: unknown[], code = 0) {
  const folder = temp();
  const bin = path.join(folder, 'codex');
  fs.writeFileSync(bin + '.events', events.map((e) => JSON.stringify(e)).join('\n'));
  stand(
    bin,
    [
      'pwd > "$0.dir"',
      'printf "%s\\n" "$@" > "$0.args"',
      'cat > "$0.prompt"',
      'printf "%s" "$OPENAI_API_KEY$CODEX_API_KEY$OPENAI_BASE_URL$SSH_AUTH_SOCK" > "$0.keys"',
      'cp answer.json "$0.schema"',
      'if test -e files.mjs; then cp files.mjs "$0.files"; fi',
      'echo "user@example.com: sensitive" >&2',
      'cat "$0.events"',
      'exit ' + code,
    ].join('\n'),
  );
  return { bin, read: (name: string) => fs.readFileSync(bin + '.' + name, 'utf8').trim() };
}

describe('Codex CLI', () => {
  it('encodes optional product evidence as nullable for Codex and restores omission for GritShip', async () => {
    const { bin, read } = program([message('{"ok":true,"intelligence":null}'), done]);
    const evidence = {
      type: 'object',
      properties: { stage: { type: 'string' } },
      required: ['stage'],
      additionalProperties: false,
    } as const;
    const schema = {
      ...job.schema,
      properties: { ...job.schema.properties, intelligence: evidence },
    };
    const result = await codex({ ...job, schema }, bin);
    const sent = JSON.parse(read('schema'));
    expect(sent.required).toEqual(['ok', 'intelligence']);
    expect(sent.properties.intelligence).toEqual({ anyOf: [evidence, { type: 'null' }] });
    expect(result.value).toEqual({ ok: true });
    expect(schema.required).toEqual(['ok']);
  });

  it('uses a private folder, no credentials from the environment and a restricted file helper', async () => {
    const { bin, read } = program([
      {
        type: 'item.started',
        item: {
          type: 'mcp_tool_call',
          server: 'gritship',
          tool: 'Read',
          arguments: { path: 'app.ts' },
        },
      },
      message('Not an answer', 'commentary'),
      final,
      done,
    ]);
    for (const key of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'OPENAI_BASE_URL', 'SSH_AUTH_SOCK'])
      vi.stubEnv(key, 'secret');
    const cwd = temp();
    const acts = vi.fn();
    expect(await codex({ ...job, cwd, tools: ['Read'], acts }, bin, process.execPath)).toEqual({
      value: { ok: true },
      usage: { input: 26, cached: 14, output: 8 },
    });
    expect(acts).toHaveBeenCalledWith({ does: 'reads', on: 'app.ts' });
    expect(read('prompt')).toContain(job.prompt);
    const args = read('args').split('\n');
    expect(args).toEqual(
      expect.arrayContaining([
        'exec',
        '--json',
        '--ephemeral',
        '--output-schema',
        '--ignore-user-config',
        '--ignore-rules',
        '--no-subagents',
        '--no-read-memories',
        'approval_policy="never"',
        'forced_login_method="chatgpt"',
      ]),
    );
    expect(args.at(-1)).toBe('-');
    expect(args[args.indexOf('--web-search') + 1]).toBe('disabled');
    expect(args[args.indexOf('--sandbox') + 1]).toBe('read-only');
    for (const name of ['shell_tool', 'apps', 'plugins', 'hooks', 'view_image', 'computer_use'])
      expect(args[args.indexOf(name) - 1]).toBe('--disable');
    expect(args.find((arg) => arg.startsWith('mcp_servers.gritship='))).toContain(
      'default_tools_approval_mode="approve"',
    );
    expect(read('args')).not.toContain(job.prompt);
    expect(read('args')).not.toContain('Write');
    expect(read('files')).toContain('tools/list');
    expect(read('keys')).toBe('');
    expect(JSON.parse(read('schema'))).toEqual(job.schema);
    expect(read('dir')).not.toBe(cwd);
    expect(fs.existsSync(read('dir'))).toBe(false);
  });

  it('does not let the CLI tell a job that edits that it can only read', async () => {
    const { bin, read } = program([final, done]);
    const silent = 'include_permissions_instructions=false';
    const readers = ['Read', 'Glob', 'Grep'];
    const sent = async (more: Partial<Handed>) => {
      await codex({ ...job, cwd: temp(), ...more }, bin, process.execPath);
      return read('args').split('\n');
    };
    const edits = await sent({ edit: true, tools: [...readers, 'Edit', 'Write'] });
    expect(edits).toContain(silent);
    expect(edits[edits.indexOf(silent) - 1]).toBe('-c');
    expect(edits[edits.indexOf('--sandbox') + 1]).toBe('read-only');
    expect(await sent({ tools: readers })).not.toContain(silent);
  });

  it.each([
    ['gpt-6-luna', 'low'],
    ['gpt-6.1-terra', 'medium'],
    ['gpt-6.3-astra', 'high'],
  ])('passes the selected %s and effort to the restricted job', async (model, level) => {
    const { bin, read } = program([final, done]);
    await codex({ ...job, model }, bin);
    const args = read('args').split('\n');
    expect(args[args.indexOf('--model') + 1]).toBe(model);
    expect(args).toContain('model_reasoning_effort="' + level + '"');
    expect(args).toContain('--ignore-user-config');
  });

  it('gives board-only jobs no file helper and accepts output without a phase', async () => {
    const { bin, read } = program([
      { type: 'item.completed', item: { type: 'agent_message', text: '{"ok":false}' } },
      done,
    ]);
    expect((await codex(job, bin)).value).toEqual({ ok: false });
    expect(read('args')).not.toContain('mcp_servers');
    expect(read('args')).not.toContain('--model');
    expect(read('args')).not.toContain('model_reasoning_effort');
    expect(fs.existsSync(bin + '.files')).toBe(false);
  });

  it('never grants a web tool, a shell, or writes to a reader', async () => {
    const { bin } = program([]);
    for (const tool of ['WebFetch', 'WebSearch', 'Bash', 'Edit', 'Write']) {
      await expect(codex({ ...job, cwd: temp(), tools: [tool] }, bin)).rejects.toThrow();
    }
    expect(fs.existsSync(bin + '.args')).toBe(false);
  });

  it('requires success and a complete, parseable final answer and never logs raw output', async () => {
    for (const events of [
      [final],
      [message('{"ok":true}', 'commentary'), done],
      [message('sensitive'), done],
      [final, { type: 'turn.failed' }, done],
    ]) {
      const { bin, read } = program(events);
      const err = await codex(job, bin).catch((e: Error) => e);
      expect(err).toBeInstanceOf(Error);
      expect(String(err)).not.toMatch(/sensitive|user@example/);
      expect(fs.existsSync(read('dir'))).toBe(false);
    }
    await expect(codex(job, program([final, done], 1).bin)).rejects.toMatchObject({
      usage: { input: 26 },
    });
    await expect(codex(job, program([final, done], 130).bin)).rejects.toBeInstanceOf(Stopped);
  });

  it('counts a rejected turn, backs off on quota and lets the next provider take over', async () => {
    const { bin } = program(
      [
        {
          type: 'turn.failed',
          error: { message: 'You have hit your usage limit.' },
          usage: done.usage,
        },
      ],
      1,
    );
    const onSpent = vi.fn();
    const onUsage = vi.fn();
    const answer = await ask(
      { ...job, model: ['codex', 'claude'] },
      {
        engines: {
          codex: (one) => codex(one, bin),
          claude: async () => ({ value: { ok: true }, usage: null }),
          agy: vi.fn(),
        },
        unfit: async () => null,
        log: vi.fn(),
        down: {},
        onSpent,
        onUsage,
      },
    );
    expect(answer.by).toBe('claude');
    expect(onUsage).toHaveBeenCalledWith('codex', { input: 26, cached: 14, output: 8 });
    expect(onSpent).toHaveBeenCalledWith('codex', expect.any(String));
    await expect(codex(job, program([message('quota exceeded'), done]).bin)).rejects.toMatchObject({
      message: 'Codex gave no final JSON answer.',
    });
  });
});

describe('the file tools attached to one Codex job', () => {
  const program = fileURLToPath(new URL('./codexFiles.mjs', import.meta.url));
  const read = ['Read', 'Glob', 'Grep'];
  const write = [...read, 'Edit', 'Write'];
  const call = (name: string, path: string, more: object = {}) => ({
    method: 'tools/call',
    params: { name, arguments: { path, offset: 0, ...more } },
  });
  function run(root: string, tools: string[], requests: object[], guides: string[] = []) {
    const input = requests
      .map((request, id) => JSON.stringify({ jsonrpc: '2.0', id, ...request }))
      .join('\n');
    const out = execFileSync(process.execPath, [program, JSON.stringify({ root, tools, guides })], {
      input,
      encoding: 'utf8',
    });
    return out
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line).result);
  }

  it('lists the exact tools, finds text, edits a unique passage and creates a new file once', () => {
    const root = temp();
    fs.writeFileSync(path.join(root, 'app.ts'), 'before');
    const result = run(root, write, [
      { method: 'tools/list' },
      call('Glob', '.'),
      call('Grep', '.', { query: 'fore' }),
      call('Read', 'app.ts', { offset: 2 }),
      call('Edit', 'app.ts', { before: 'before', after: 'new new' }),
      call('Edit', 'app.ts', { before: 'new', after: 'lost' }),
      call('Write', 'dir/one', { text: 'hello' }),
      call('Write', 'dir/one', { text: 'overwrite' }),
    ]);
    expect(result[0].tools.map((tool: { name: string }) => tool.name).sort()).toEqual(
      [...write].sort(),
    );
    expect(result[1].content[0].text).toContain('app.ts');
    expect(result[2].content[0].text).toContain('app.ts at offset 2');
    expect(result[3].content[0].text).toBe('fore');
    expect(result.slice(4).map((r) => r.isError)).toEqual([false, true, false, true]);
    expect(fs.readFileSync(path.join(root, 'app.ts'), 'utf8')).toBe('new new');
    expect(fs.readFileSync(path.join(root, 'dir/one'), 'utf8')).toBe('hello');
  });

  it('rejects traversal, links, credential files, repository control files and writes into guides', () => {
    const root = temp();
    const outside = temp();
    const guide = temp();
    const file = path.join(outside, 'secret');
    const reference = path.join(guide, 'guide.md');
    fs.writeFileSync(file, 'secret');
    fs.writeFileSync(reference, 'guide');
    fs.writeFileSync(path.join(root, '.env'), 'secret');
    fs.symlinkSync(outside, path.join(root, 'link'));
    fs.linkSync(file, path.join(root, 'alias'));
    const requests = [
      call('Read', file),
      call('Read', '../secret'),
      call('Read', 'link/secret'),
      call('Read', 'alias'),
      call('Read', '.env'),
      call('Write', 'link/new', { text: 'x' }),
      call('Write', '.GiT/hooks/start', { text: 'x' }),
      call('Write', '.codex/config.toml', { text: 'x' }),
      call('Edit', reference, { before: 'guide', after: 'changed' }),
      call('Bash', '.'),
      call('Read', reference),
    ];
    const result = run(root, write, requests, [guide]);
    expect(result.slice(0, -1).every((r) => r.isError)).toBe(true);
    expect(result.at(-1).content[0].text).toBe('guide');
    expect(fs.readdirSync(outside)).toEqual(['secret']);
    expect(fs.readFileSync(reference, 'utf8')).toBe('guide');
    expect(run(root, read, [call('Write', 'forbidden', { text: 'x' })])[0].isError).toBe(true);
    expect(fs.existsSync(path.join(root, 'forbidden'))).toBe(false);
  });
});
