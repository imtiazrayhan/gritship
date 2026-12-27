// The account's model list and usage come from Codex itself. No thread, turn,
// project, account profile or credentials are requested.
import os from 'node:os';
import type { Week } from '../../shared/ai';
import { isRecord } from './ask';
import { surroundings } from './codex';
import { exec } from './exec';
import { CODEX, effort } from './models';

export interface CodexPlan {
  available: string[];
  plan: string | null;
  /** An unavailable reply must not cancel a previously reported weekly reserve. */
  week?: Week | null;
  until: string | null;
}

function offered(result: unknown): string[] {
  const list: unknown[] = isRecord(result) && Array.isArray(result['data']) ? result['data'] : [];
  return Object.values(CODEX).filter((model) =>
    list.some((one) => {
      if (!isRecord(one) || one['hidden'] !== false || one['model'] !== model) return false;
      const options = one['supportedReasoningEfforts'];
      return (
        Array.isArray(options) &&
        options.some(
          (level: unknown) => isRecord(level) && level['reasoningEffort'] === effort(model),
        )
      );
    }),
  );
}

const PLANS = ['free', 'go', 'plus', 'pro', 'prolite', 'team', 'business', 'enterprise', 'edu'];

/** The week can be in either slot. A five-hour limit can block work but is never a weekly share. */
function limits(result: unknown, now: number): Omit<CodexPlan, 'available'> {
  const all = isRecord(result) ? result['rateLimitsByLimitId'] : null;
  const single = isRecord(result) ? result['rateLimits'] : null;
  const bucket = isRecord(all) ? all['codex'] : single;
  const out: Omit<CodexPlan, 'available'> = { plan: null, week: null, until: null };
  if (!isRecord(bucket) || (bucket['limitId'] != null && bucket['limitId'] !== 'codex')) {
    return { plan: null, until: null };
  }
  const name = bucket['planType'];
  if (typeof name === 'string' && PLANS.includes(name)) out.plan = name;
  for (const window of [bucket['primary'], bucket['secondary']]) {
    if (!isRecord(window)) continue;
    const used = window['usedPercent'];
    const at = window['resetsAt'];
    if (typeof used !== 'number' || !Number.isInteger(used) || used < 0 || used > 100) continue;
    if (
      at != null &&
      (typeof at !== 'number' || !Number.isSafeInteger(at) || at * 1000 <= now || at > 8.64e12)
    )
      continue;
    const resets = typeof at === 'number' ? new Date(at * 1000).toISOString() : null;
    if (window['windowDurationMins'] === 7 * 24 * 60) out.week = { used, resets };
    if (used === 100 && resets && (!out.until || resets > out.until)) out.until = resets;
  }
  return out;
}

const line = (data: object) => JSON.stringify(data) + '\n';

/**
 * Codex drops pending replies when stdin closes. Wait for initialization and then
 * both replies, in either order. Only fixed model names and usage fields leave here.
 */
export async function codexPlan(bin: string): Promise<CodexPlan | null> {
  let ready = false;
  let models: string[] | undefined;
  let usage: Omit<CodexPlan, 'available'> | undefined;
  const result = await exec(
    bin,
    [
      'app-server',
      '--listen',
      'stdio://',
      '--forced-login-method',
      'chatgpt',
      '-c',
      'model_provider="openai"',
    ],
    {
      ...surroundings(),
      cwd: os.tmpdir(),
      timeout: 5000,
      soft: true,
      input: line({
        id: 1,
        method: 'initialize',
        params: { clientInfo: { name: 'gritship', title: 'GritShip', version: '1' } },
      }),
      nextInput: (text) => {
        let message: unknown;
        try {
          message = JSON.parse(text);
        } catch {
          return;
        }
        if (!isRecord(message) || 'method' in message) return;
        const answer = message['result'];
        if (!ready) {
          if (message['id'] !== 1) return;
          if (!isRecord(answer)) return null;
          ready = true;
          return (
            line({ method: 'initialized' }) +
            line({ id: 2, method: 'account/rateLimits/read', params: {} }) +
            line({ id: 3, method: 'model/list', params: { includeHidden: false } })
          );
        }
        if (message['id'] === 2) usage = limits(answer, Date.now());
        if (message['id'] === 3) models = offered(answer);
        return models && usage ? null : undefined;
      },
    },
  );
  return result.code === 0 && usage && models ? { ...usage, available: models } : null;
}
