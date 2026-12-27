import { isDeepStrictEqual } from 'node:util';
import { managedKey, type PostHogConfig } from '../../shared/outcomes';
import { isRecord } from './ask';
import { request } from './outcomeRequest';
import { configOf } from './outcomeState';

const invalid = () => new Error('Cannot verify the GritShip flag. Check its settings in PostHog.');
const validId = (id: unknown): id is number =>
  typeof id === 'number' && Number.isSafeInteger(id) && id > 0;

function split(percent: number) {
  return {
    variants: [
      { key: 'control', rollout_percentage: 100 - percent },
      { key: 'variant', rollout_percentage: percent },
    ],
  };
}

// Preserve server-assigned rule IDs and reject additional targeting or payloads.
function inspect(value: unknown, key: string, name: string, id?: number) {
  if (
    !isRecord(value) ||
    !validId(value.id) ||
    (id !== undefined && value.id !== id) ||
    value.key !== key ||
    value.name !== name ||
    typeof value.active !== 'boolean' ||
    typeof value.version !== 'number' ||
    !Number.isSafeInteger(value.version) ||
    value.version < 0 ||
    value.deleted !== false ||
    value.archived !== false ||
    (value.evaluation_runtime ?? 'all') !== 'all' ||
    (value.bucketing_identifier ?? 'distinct_id') !== 'distinct_id' ||
    value.ensure_experience_continuity ||
    value.is_remote_configuration ||
    value.has_encrypted_payloads ||
    !isDeepStrictEqual(value.evaluation_contexts ?? [], []) ||
    !isDeepStrictEqual(value.experiment_set ?? [], []) ||
    !isDeepStrictEqual(value.replicate_to ?? [], []) ||
    !isRecord(value.filters)
  )
    throw invalid();

  const { groups, multivariate, payloads, aggregation_group_type_index, ...extra } = value.filters;
  if (
    !Array.isArray(groups) ||
    groups.length !== 1 ||
    !isRecord(groups[0]) ||
    aggregation_group_type_index != null ||
    !isDeepStrictEqual(payloads ?? {}, {}) ||
    Object.keys(extra).length
  )
    throw invalid();
  const { id: rule, variant, ...condition } = groups[0];
  if (
    (rule !== undefined && typeof rule !== 'string') ||
    variant != null ||
    !isDeepStrictEqual(condition, { properties: [], rollout_percentage: 100 })
  )
    throw invalid();
  const winner = isDeepStrictEqual(multivariate, split(100));
  if (!winner && !isDeepStrictEqual(multivariate, split(50))) throw invalid();
  if (winner && !value.active) throw invalid();
  return {
    id: value.id,
    version: value.version,
    filters: value.filters,
    state: !value.active ? 'control' : winner ? 'variant' : 'launch',
  };
}

export async function managedFlag(
  config: PostHogConfig,
  token: string,
  key: string,
  action: 'launch' | 'control' | 'variant' | 'check',
  id?: number,
): Promise<number> {
  const input = configOf(config);
  if (
    input.source !== 'posthog' ||
    typeof token !== 'string' ||
    !/^[!-~]{1,1024}$/.test(token) ||
    !['check', 'launch', 'control', 'variant'].includes(action) ||
    (action !== 'check' && (typeof key !== 'string' || !managedKey.test(key))) ||
    (id !== undefined && !validId(id)) ||
    (action === 'variant' && id === undefined)
  )
    throw new Error('Invalid PostHog flag settings.');

  const url = `https://${input.region}.posthog.com/api/projects/${input.project}/feature_flags/`;
  const name = `Managed by GritShip (${key})`;
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  async function send(path: string, body?: object) {
    return request(url + path, {
      headers,
      ...(body && { body: JSON.stringify(body) }),
      ...(body && path && { method: 'PATCH' as const }),
    }).catch(() => {
      throw new Error('PostHog flag request failed.');
    });
  }

  if (action === 'check' || id === undefined) {
    const page = await send(action === 'check' ? '?limit=1' : `?key=${key}&limit=2`);
    if (!isRecord(page) || !Array.isArray(page.results)) throw invalid();
    if (action === 'check') return 0;
    if (
      page.next != null ||
      page.results.length > 1 ||
      (page.count !== undefined && page.count !== page.results.length)
    )
      throw invalid();
    if (!page.results.length) {
      if (action === 'control') return 0;
      if (action !== 'launch') throw invalid();
      // Confirm the server retained the exact rules before exposing anyone.
      const created = await send('', {
        key,
        name,
        active: false,
        filters: {
          groups: [{ properties: [], rollout_percentage: 100 }],
          multivariate: split(50),
        },
      });
      const flag = inspect(created, key, name);
      if (flag.state !== 'control') throw invalid();
      const enabled = await send(flag.id + '/', { active: true, version: flag.version });
      if (inspect(enabled, key, name, flag.id).state !== 'launch') throw invalid();
      return flag.id;
    }
    const found = inspect(page.results[0], key, name);
    if (found.state === action) return found.id;
    if (found.state !== 'launch' || action !== 'control') throw invalid();
    id = found.id;
  }

  const path = `${id}/`;
  const flag = inspect(await send(path), key, name, id);
  if (flag.state === action) return flag.id;
  // A completed rollout or a manual shutdown must never be reversed by a retry.
  if (flag.state !== 'launch' || action === 'launch') throw invalid();
  const updated = await send(path, {
    version: flag.version,
    ...(action === 'control'
      ? { active: false }
      : { filters: { ...flag.filters, multivariate: split(100) } }),
  });
  if (inspect(updated, key, name, id).state !== action) throw invalid();
  return flag.id;
}
