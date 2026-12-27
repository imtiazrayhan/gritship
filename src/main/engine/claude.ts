import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Week } from '../../shared/ai';
import type { Action } from '../../shared/acting';
import { heardBy, hostOf, inside } from './acting';
import {
  around,
  isRecord,
  Later,
  usageOf,
  type Handed,
  type Out,
  type Reply,
  type Usage,
} from './ask';
import { exec } from './exec';

/** Where Claude Code's own installer puts the program. */
export const claudeBin = path.join(os.homedir(), '.local', 'bin', 'claude');

/**
 * Where a company sets the MCP servers of Claude Code for all who work on its Macs. Claude Code
 * ends at once when it is told to go by other servers alone while this file is there.
 */
const managedMcp = '/Library/Application Support/ClaudeCode/managed-mcp.json';

/**
 * What is allowed without a question. A web tool asks each time it is used, and nobody is there
 * to answer. With `sites`, a fetch from one of those hosts is allowed and nothing else of the
 * web is: every other address is refused, and so is a search.
 */
function allowed(tools: readonly string[], sites?: readonly string[]): string {
  if (!sites) return tools.join(',');
  for (const site of sites) {
    // A host becomes part of a rule, so only the letters of a host's name pass.
    if (!/^[a-z\d-]+(\.[a-z\d-]+)+$/.test(site)) {
      throw new Error(`Not the name of a website: ${site.slice(0, 80)}`);
    }
  }
  return [
    ...tools.filter((tool) => !tool.startsWith('Web')),
    ...(tools.includes('WebFetch') ? sites.map((site) => `WebFetch(domain:${site})`) : []),
  ].join(',');
}

/**
 * How much a model thinks before it answers. The names of the Gemini models hold their level, and
 * a model of Claude gets the level of the one that does the same work: Opus writes and reads
 * code, and Sonnet does the work on the board. Without a level both would think at `medium`, and
 * a later Claude Code can have another one.
 */
const effortOf = (model: string) => (model.includes('opus') ? 'high' : 'medium');

/** A line of what Claude Code printed, when it is a record. */
function record(line: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(line);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

/** A time in seconds since 1970 as an ISO date. Null for a number that is far from any date. */
const dateOf = (at: unknown): string | null =>
  typeof at === 'number' && at > 0 && at < 1e11 ? new Date(at * 1000).toISOString() : null;

/**
 * What a line of Claude Code says of the weekly limit of the plan, or null. Claude Code prints
 * such a line with a job, and its docs do not describe it for a job that is started this way.
 * So every part counts only in the form that version 2.1.358 printed, and a line in another
 * form says nothing.
 */
function weekIn(line: Record<string, unknown>): Week | null {
  if (line['type'] !== 'rate_limit_event') return null;
  const info = line['rate_limit_info'];
  if (!isRecord(info)) return null;
  const windows = info['unifiedWindows'];
  const week = isRecord(windows)
    ? windows['seven_day']
    : info['rateLimitType'] === 'seven_day'
      ? info
      : null;
  if (!isRecord(week)) return null;
  const share = week['utilization'];
  if (typeof share !== 'number' || !(share >= 0)) return null;
  return { used: Math.min(100, Math.round(share * 100)), resets: dateOf(week['resetsAt']) };
}

/**
 * When the limit starts again that is used up, by the last line about the limits, or null. The
 * plan has one for five hours and one for the week. A third kind holds for one family of models
 * and leaves the others, and a warning refuses nothing, so neither counts here.
 */
function untilOf(printed: Record<string, unknown>[]): string | null {
  const info = printed.findLast((line) => line['type'] === 'rate_limit_event')?.['rate_limit_info'];
  if (!isRecord(info) || info['status'] !== 'rejected') return null;
  const which = info['rateLimitType'];
  return which === 'five_hour' || which === 'seven_day' ? dateOf(info['resetsAt']) : null;
}

/** The classes of an error with which Claude Code can do no other job either. */
const CLASSES: Record<string, Out> = {
  rate_limit: 'limit',
  billing_error: 'limit',
  authentication_failed: 'account',
  oauth_org_not_allowed: 'account',
  account_on_hold: 'account',
  overloaded: 'service',
  server_error: 'service',
};

/**
 * Why Claude Code can do no job now, or null. The turn that met an error names its class, and the
 * last line the number that the service answered with. The words of the last line do not count:
 * they are for a person, and the ones of a model stand in the same place.
 */
function outOf(out: Record<string, unknown>, printed: Record<string, unknown>[]): Out | null {
  if (!out['is_error']) return null;
  const named = printed.findLast((line) => line['type'] === 'assistant')?.['error'];
  if (typeof named === 'string' && Object.hasOwn(CLASSES, named)) return CLASSES[named] ?? null;
  const code = out['api_error_status'];
  if (code === 402 || code === 429) return 'limit';
  if (code === 401) return 'account';
  return typeof code === 'number' && code >= 500 ? 'service' : null;
}

/**
 * The environment of Claude Code. What would have it leave the plan that the owner is signed in
 * to is not in it: a key or a token that the job would be billed to, another address to send it
 * to, and the switch for another provider. Neither is what a session of Claude Code gives the
 * programs that it starts, for the app can have been started in one.
 */
export const surroundings = () =>
  around(
    [
      // Where the owner keeps the settings and the sign-in of Claude Code, when it is another
      // place, and a sign-in to the plan that is given in this way.
      'CLAUDE_CONFIG_DIR',
      'CLAUDE_CODE_OAUTH_TOKEN',
      // How it reaches the internet through the network of a company.
      'CLAUDE_CODE_CERT_STORE',
      'CLAUDE_CODE_CLIENT_CERT',
      'CLAUDE_CODE_CLIENT_KEY',
      'CLAUDE_CODE_CLIENT_KEY_PASSPHRASE',
      'CLAUDE_CODE_PROXY_RESOLVES_HOSTS',
    ],
    {
      // A job gets no servers, so there is no use in asking the account of the owner for them.
      ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
      // What the owner had Claude Code remember in a folder is no part of a job, and a job
      // leaves nothing there.
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    },
  );

/** The names of Claude Code for what a job took. What it wrote into its cache the model got new as well. */
const COUNTS = {
  input: ['input_tokens', 'cache_creation_input_tokens'],
  cached: 'cache_read_input_tokens',
  output: 'output_tokens',
};

/**
 * What the turns of a job took, added up, or null when no line says it. A job that ran out of
 * time or that was stopped has no last line with the sum, and each turn has a line with its own
 * numbers. Version 2.1.358 printed what a turn got in full there, and what it wrote only in
 * part: so this is the least that the job took. A turn of several parts has one line for each,
 * with the same numbers.
 */
function turnsOf(printed: Record<string, unknown>[]): Usage | null {
  const turns = new Map<unknown, unknown>();
  for (const line of printed) {
    const message = line['type'] === 'assistant' ? line['message'] : null;
    if (isRecord(message)) turns.set(message['id'], message['usage']);
  }
  const sum: Usage = { input: 0, cached: 0, output: 0 };
  for (const said of turns.values()) {
    const usage = usageOf(said, COUNTS);
    sum.input += usage?.input ?? 0;
    sum.cached += usage?.cached ?? 0;
    sum.output += usage?.output ?? 0;
  }
  return sum.input || sum.cached || sum.output ? sum : null;
}

/**
 * Why a job has no answer, in the words of Claude Code. A job can count as done and still have
 * none: the model refused it, or the request was too long. Then only the name of its end says so.
 */
function whyNot(out: Record<string, unknown>): string {
  const errors: unknown[] = Array.isArray(out['errors']) ? out['errors'] : [];
  const words = [...errors, out['result']]
    .filter((said) => typeof said === 'string')
    // A line with this mark is for the makers of Claude Code.
    .filter((said) => !said.includes('[ede_diagnostic]'))
    .join(' ')
    .trim();
  if (out['is_error'] && words) return words;
  const end =
    out['stop_reason'] === 'refusal'
      ? 'refusal'
      : [out['terminal_reason'], out['subtype']].find(
          (name) => typeof name === 'string' && name !== 'completed' && name !== 'success',
        );
  return [end ?? 'it ended without an answer', words].filter(Boolean).join(': ');
}

/**
 * What a line of Claude Code says that the tool does now, or null: Claude Code prints a line
 * for each tool that the model starts. `cwd` is the folder of the job. Of a search only that it
 * is one is kept, and of a page only its host: what is looked for can be anything.
 */
export function acted(line: string, cwd: string): Action | null {
  // Most lines are no tool, and some are long.
  if (!line.includes('"tool_use"')) return null;
  const said = record(line);
  const message = said?.['type'] === 'assistant' ? said['message'] : null;
  const content: unknown = isRecord(message) ? message['content'] : null;
  const use = Array.isArray(content)
    ? content.findLast((part) => isRecord(part) && part['type'] === 'tool_use')
    : null;
  if (!isRecord(use) || !isRecord(use['input'])) return null;
  const file = inside(cwd, use['input']['file_path']);
  switch (use['name']) {
    case 'Read':
      return file ? { does: 'reads', on: file } : null;
    case 'Edit':
      return file ? { does: 'edits', on: file } : null;
    case 'Write':
      return file ? { does: 'writes', on: file } : null;
    case 'Glob':
    case 'Grep':
      return { does: 'searches', on: null };
    case 'WebSearch':
      return { does: 'asks', on: null };
    case 'WebFetch': {
      const host = hostOf(use['input']['url']);
      return host ? { does: 'opens', on: host } : null;
    }
    default:
      return null;
  }
}

/**
 * One job for Claude Code, on the user's own plan.
 *
 * It runs in restricted mode: no shell, no plugins, no MCP servers, no settings files, and
 * file tools only inside the job's folder and the folders that the job names beside it.
 * `tools` is the complete list that the model gets.
 */
export async function claude(job: Handed, bin = claudeBin, managed = managedMcp): Promise<Reply> {
  const { prompt, schema, model, tools = [], sites, minutes = 15, edit = false, dirs = [] } = job;
  for (const dir of dirs) {
    // A folder becomes a word of the command, and one that begins with a dash would be an option.
    if (!path.isAbsolute(dir))
      throw new Error(`Not the full path of a folder: ${dir.slice(0, 80)}`);
  }
  // A job without a folder gets an empty one, so its file tools have nothing to read.
  const dir = job.cwd ?? fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-job-'));
  try {
    const names = tools.join(',');
    const args = [
      '-p',
      '--restricted',
      '--tools',
      names,
      // The servers of a company start with every job. Their tools are taken out by name.
      ...(fs.existsSync(managed) ? ['--disallowedTools', 'mcp__*'] : ['--strict-mcp-config']),
      '--no-session-persistence',
      // A request is a request, also when its first letter is a slash.
      '--disable-slash-commands',
      // Nobody is there to answer, so whatever would ask for permission is refused.
      '--permission-prompts',
      'none',
      ...(edit ? ['--permission-mode', 'acceptEdits'] : []),
      ...(tools.some((tool) => tool.startsWith('Web'))
        ? ['--allowedTools', allowed(tools, sites)]
        : []),
      ...dirs.flatMap((dir) => ['--add-dir', dir]),
      '--model',
      model,
      '--effort',
      effortOf(model),
      // A line for each step, and the answer as the last one. Only this form has the line
      // about the limits of the plan. Claude Code gives it to a job only together with --verbose.
      '--output-format',
      'stream-json',
      '--verbose',
      '--json-schema',
      JSON.stringify(schema),
    ];
    const result = await exec(bin, args, {
      cwd: dir,
      // On standard input the prompt has no size limit and is in no process list.
      input: prompt,
      timeout: minutes * 60_000,
      soft: true,
      ...surroundings(),
      ...(job.acts ? { heard: heardBy(job.acts, dir, acted) } : {}),
    });

    const printed = result.out
      .split('\n')
      .map(record)
      .filter((line) => line !== null);
    // The newest word: a job of many turns gets more than one.
    const week =
      printed
        .map(weekIn)
        .filter((said) => said !== null)
        .at(-1) ?? null;
    const out = printed.findLast((line) => line['type'] === 'result');
    // A job that failed takes its word on the limit along: a limit that is used up is one
    // cause of a failure, and then the number counts most. It takes along what it took as well.
    const failed = (message: string) => {
      const usage = usageOf(out?.['usage'], COUNTS) ?? turnsOf(printed);
      const why = out ? outOf(out, printed) : null;
      const until = why === 'limit' ? untilOf(printed) : null;
      return Object.assign(
        new Later(message),
        week ? { week } : {},
        usage ? { usage } : {},
        why ? { out: why } : {},
        until ? { until } : {},
      );
    };
    if (!out) {
      // The lines of a job that was cut short name its folder, and say nothing to a person.
      const said = (result.err || (printed.length ? '' : result.out)).slice(0, 300);
      throw failed(`Claude gave no answer (exit ${result.code}): ${said}`);
    }
    if (out['is_error'] || out['structured_output'] == null) {
      throw failed(`Claude failed: ${whyNot(out).slice(0, 300)}`);
    }
    return {
      value: out['structured_output'],
      usage: usageOf(out['usage'], COUNTS),
      week,
    };
  } finally {
    if (!job.cwd) fs.rmSync(dir, { recursive: true, force: true });
  }
}
