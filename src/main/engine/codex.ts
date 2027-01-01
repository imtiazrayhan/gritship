// OpenAI's CLI, signed in with ChatGPT. The CLI never starts in the clone: even a
// trusted project's .codex configuration must have no say in an unattended job.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Action } from '../../shared/acting';
import { inside } from './acting';
import {
  around,
  isRecord,
  Later,
  usageOf,
  type Handed,
  type Job,
  type Out,
  type Reply,
  type Schema,
} from './ask';
import { exec, findProgram, Stopped } from './exec';
import { effort, engineFor } from './models';

const files = import.meta.glob<string>('./codexFiles.mjs', {
  query: '?raw',
  import: 'default',
  eager: true,
})['./codexFiles.mjs'];

export const surroundings = () => around(['CODEX_HOME'], { NO_COLOR: '1' });

const FILE_TOOLS = ['Read', 'Glob', 'Grep', 'Edit', 'Write'];

export function unfit({ tools = [], sites, cwd, edit }: Job): string | null {
  if (sites || tools.some((name) => !FILE_TOOLS.includes(name)))
    return 'Codex only gets file tools';
  if (tools.length && (!cwd || !path.isAbsolute(cwd))) return 'Codex needs a project folder';
  if (!edit && tools.some((name) => name === 'Edit' || name === 'Write'))
    return 'this job only reads';
  return null;
}

// The CLI can use its normal account, but no personal servers, apps, web search,
// hooks or shell. Even for edits its own sandbox is read-only. Only the file
// helper below can change the worktree, and only with the tools that job names.
const CODEX_ARGS = [
  'exec',
  '--json',
  '--ephemeral',
  '--skip-git-repo-check',
  '--ignore-user-config',
  '--ignore-rules',
  '--no-subagents',
  '--no-read-memories',
  '--web-search',
  'disabled',
  '--sandbox',
  'read-only',
  '-c',
  'approval_policy="never"',
  '-c',
  'forced_login_method="chatgpt"',
  '-c',
  'skills.include_instructions=false',
  '-c',
  'project_doc_max_bytes=0',
  ...[
    'shell_tool',
    'unified_exec',
    'shell_snapshot',
    'hooks',
    'apps',
    'plugins',
    'multi_agent_v2',
    'view_image',
    'browser_use',
    'computer_use',
    'image_generation',
  ].flatMap((feature) => ['--disable', feature]),
];

function helper(
  dir: string,
  node: string,
  root: string,
  tools: readonly string[],
  dirs: readonly string[],
) {
  if (!files || !path.isAbsolute(node) || dirs.some((name) => !path.isAbsolute(name))) {
    throw new Later('Codex file tools are unavailable.');
  }
  const program = path.join(dir, 'files.mjs');
  fs.writeFileSync(program, files, { mode: 0o600 });
  const job = JSON.stringify({ root, guides: dirs, tools });
  // These are TOML strings. Nothing the model gave us becomes a command or a setting.
  return (
    'mcp_servers.gritship={command=' +
    JSON.stringify(node) +
    ',args=' +
    JSON.stringify([program, job]) +
    ',required=true,default_tools_approval_mode="approve"}'
  );
}

// Structured Outputs requires every property, including optional evidence in a
// project reading or a Radar run. Only Codex gets this version of the schema.
function strict(schema: Schema): object {
  if (schema.items) return { ...schema, items: strict(schema.items) };
  if (!schema.properties) return schema;
  const properties = Object.entries(schema.properties).map(([name, field]) => {
    const shape = strict(field);
    return [name, schema.required?.includes(name) ? shape : { anyOf: [shape, { type: 'null' }] }];
  });
  return {
    ...schema,
    properties: Object.fromEntries(properties),
    required: Object.keys(schema.properties),
    additionalProperties: false,
  };
}

// A required null still has to fail the normal checks in ask().
function restore(schema: Schema, value: unknown): unknown {
  if (schema.items && Array.isArray(value)) {
    for (const item of value) restore(schema.items, item);
  } else if (schema.properties && isRecord(value)) {
    for (const [name, field] of Object.entries(schema.properties)) {
      if (!Object.hasOwn(value, name)) continue;
      if (value[name] === null && !schema.required?.includes(name)) delete value[name];
      else restore(field, value[name]);
    }
  }
  return value;
}

/** Codex includes cache hits in input_tokens. GritShip keeps them apart. */
function counts(raw: unknown) {
  const usage = usageOf(raw, {
    input: ['input_tokens'],
    cached: 'cached_input_tokens',
    output: 'output_tokens',
  });
  if (!usage) return null;
  usage.cached = Math.min(usage.cached, usage.input);
  usage.input -= usage.cached;
  return usage;
}

/** Only failure events of the CLI count. A model can write about any of these in an answer. */
function failure(message: string): Out | undefined {
  if (/usage limit|rate limit|quota exceeded|\b429\b|rate_limit_exceeded/i.test(message))
    return 'limit';
  if (/not logged in|unauthorized|authentication|sign in again|\b401\b/i.test(message))
    return 'account';
  if (/service unavailable|overloaded|failed to connect|\b50[0234]\b/i.test(message))
    return 'service';
  return undefined;
}

function action(item: Record<string, unknown>, root: string): Action | null {
  if (item['type'] !== 'mcp_tool_call' || item['server'] !== 'gritship') return null;
  const tool = item['tool'];
  if (tool === 'Glob' || tool === 'Grep') return { does: 'searches', on: null };
  const args = item['arguments'];
  const file = isRecord(args) ? args['path'] : null;
  const on = typeof file === 'string' && inside(root, path.resolve(root, file));
  if (!on) return null;
  if (tool === 'Read') return { does: 'reads', on };
  if (tool === 'Edit') return { does: 'edits', on };
  return tool === 'Write' ? { does: 'writes', on } : null;
}

/** One fresh turn. The prompt goes to stdin and only a completed final message can be an answer. */
export async function codex(
  job: Handed,
  bin = findProgram('codex'),
  node = findProgram('node'),
): Promise<Reply> {
  const why = unfit(job);
  if (why) throw new Later(why);
  if (!bin || !node) throw new Later('Codex CLI and Node.js are required.');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-job-'));
  try {
    const schema = path.join(dir, 'answer.json');
    fs.writeFileSync(schema, JSON.stringify(strict(job.schema)), { mode: 0o600 });
    const args = [...CODEX_ARGS, '--output-schema', schema];
    if (job.model !== 'codex' && engineFor(job.model) === 'codex') {
      args.push(
        '--model',
        job.model,
        '-c',
        'model_reasoning_effort=' + JSON.stringify(effort(job.model)),
      );
    }
    let frame = 'Use the request alone. You have no tools for this job.';
    if (job.cwd && job.tools?.length) {
      args.push('-c', helper(dir, node, job.cwd, job.tools, job.dirs ?? []));
      // The CLI tells the model that it can only read, as its sandbox is read-only. That is
      // false for a job that writes with the file helper, and a model that believes it never tries.
      if (job.edit) args.push('-c', 'include_permissions_instructions=false');
      frame =
        'Use only the gritship file tools (' +
        job.tools.join(', ') +
        ') for this job. Discover them if needed. Their relative paths start in the project, including "." for its root. Use absolute paths only for the guide files. You have no shell or web. Never use apply_patch.';
    }
    let final: string | undefined;
    let error = '';
    let failed = false;
    let done = false;
    let usage: Reply['usage'] = null;
    const result = await exec(bin, [...args, '-'], {
      cwd: dir,
      input: frame + '\n\n' + job.prompt,
      ...surroundings(),
      soft: true,
      timeout: (job.minutes ?? 15) * 60_000,
      heard(line) {
        let event: unknown;
        try {
          event = JSON.parse(line);
        } catch {
          return;
        }
        if (!isRecord(event) || done) return;
        const item = event['item'];
        switch (event['type']) {
          case 'item.started': {
            if (job.acts && job.cwd && isRecord(item)) {
              const now = action(item, job.cwd);
              if (now) job.acts(now);
            }
            break;
          }
          case 'item.completed':
            if (
              isRecord(item) &&
              item['type'] === 'agent_message' &&
              (item['phase'] == null || item['phase'] === 'final_answer') &&
              typeof item['text'] === 'string'
            ) {
              final = item['text'];
            }
            break;
          case 'turn.completed':
            done = true;
            usage = counts(event['usage']);
            break;
          case 'error':
            if (typeof event['message'] === 'string') error = event['message'];
            break;
          case 'turn.failed': {
            failed = true;
            const detail = event['error'];
            if (isRecord(detail) && typeof detail['message'] === 'string')
              error = detail['message'];
            usage = counts(event['usage']);
          }
        }
      },
    });
    if (result.code === 130) throw new Stopped();
    // Do not pass through stderr, model text, tool arguments or account details.
    if (result.code !== 0 || failed || !done) {
      const out = failure(error);
      const message =
        result.code === 124
          ? 'Codex timed out.'
          : out === 'limit'
            ? 'Codex reached its usage limit.'
            : out === 'account'
              ? 'Sign in to Codex with ChatGPT again.'
              : out === 'service'
                ? 'Codex could not reach its service.'
                : 'Codex did not finish the job (exit ' + result.code + ').';
      throw Object.assign(new Later(message), { out, usage: usage ?? undefined });
    }
    try {
      return { value: restore(job.schema, JSON.parse(final ?? '')), usage };
    } catch {
      throw Object.assign(new Later('Codex gave no final JSON answer.'), {
        usage: usage ?? undefined,
      });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
