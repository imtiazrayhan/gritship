import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isRecord, Later, type Job } from './ask';
import { exec } from './exec';

/** Where Claude Code's own installer puts the program. */
export const claudeBin = path.join(os.homedir(), '.local', 'bin', 'claude');

/**
 * One job for Claude Code, on the user's own plan.
 *
 * It runs in restricted mode: no shell, no plugins, no MCP servers, no settings files, and
 * file tools only inside the job's folder. `tools` is the complete list that the model gets.
 */
export async function claude(job: Job & { model: string }, bin = claudeBin): Promise<unknown> {
  const { prompt, schema, model, tools = [], minutes = 15, edit = false } = job;
  // A job without a folder gets an empty one, so its file tools have nothing to read.
  const dir = job.cwd ?? fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-job-'));
  try {
    const names = tools.join(',');
    const args = [
      '-p',
      '--restricted',
      '--tools',
      names,
      '--strict-mcp-config',
      '--no-session-persistence',
      // Nobody is there to answer, so whatever would ask for permission is refused.
      '--permission-prompts',
      'none',
      ...(edit ? ['--permission-mode', 'acceptEdits'] : []),
      // A web tool asks each time it is used. Naming the tools as allowed is the answer.
      ...(tools.some((tool) => tool.startsWith('Web')) ? ['--allowedTools', names] : []),
      '--model',
      model,
      '--output-format',
      'json',
      '--json-schema',
      JSON.stringify(schema),
    ];
    const result = await exec(bin, args, {
      cwd: dir,
      // On standard input the prompt has no size limit and is in no process list.
      input: prompt,
      timeout: minutes * 60_000,
      soft: true,
      // With an API key in the environment, the job would be billed to that key.
      unset: ['ANTHROPIC_API_KEY'],
    });

    let out: unknown;
    try {
      out = JSON.parse(result.out);
    } catch {
      // Handled below, with every other output that is not an answer.
    }
    if (!isRecord(out)) {
      const said = (result.err || result.out).slice(0, 300);
      throw new Later(`Claude gave no answer (exit ${result.code}): ${said}`);
    }
    if (out['is_error'] || out['structured_output'] == null) {
      throw new Later(`Claude failed: ${String(out['result'] ?? out['subtype']).slice(0, 300)}`);
    }
    return out['structured_output'];
  } finally {
    if (!job.cwd) fs.rmSync(dir, { recursive: true, force: true });
  }
}
