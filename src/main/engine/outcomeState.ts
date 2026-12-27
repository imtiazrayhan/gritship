import fs from 'node:fs';
import path from 'node:path';
import type {
  Arm,
  Opportunity,
  Automation,
  Config,
  Data,
  Funnel,
  Goal,
  Metric,
  PostHogConfig,
  Rate,
  Source,
} from '../../shared/outcomes';
import { managedKey } from '../../shared/outcomes';
import { isRecord } from './ask';
import { write } from './atomic';

export interface Manager extends Automation {
  credential: string;
  id?: number;
  removing?: boolean;
}
export interface Connection {
  manager?: Manager;
  config: Config;
  sealed: string;
  data: Data;
  checked: string;
  attempted: string;
  failed: boolean;
  history: { at: string; values: Partial<Record<Metric, number>> }[];
}
export interface State {
  connections: Connection[];
  goal: Goal | null;
}
export const metrics: Record<Metric, Source> = {
  conversion: 'posthog',
  activation: 'posthog',
  retention: 'posthog',
  churn: 'stripe',
  net: 'stripe',
  mrr: 'stripe',
  errors: 'sentry',
};
export const isSource = (value: unknown): value is Source =>
  value === 'posthog' || value === 'stripe' || value === 'sentry';

function object(value: unknown) {
  if (!isRecord(value)) throw new Error();
  return value;
}
function text(value: unknown, pattern: RegExp) {
  if (typeof value !== 'string' || !pattern.test(value)) throw new Error();
  return value;
}
function count(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error();
  return value;
}
function amount(value: unknown) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    Math.abs(value) > Number.MAX_SAFE_INTEGER
  )
    throw new Error();
  return value;
}
function date(value: unknown, day = false) {
  if (
    typeof value !== 'string' ||
    new Date(value).toISOString() !== (day ? value + 'T00:00:00.000Z' : value)
  )
    throw new Error();
  return value;
}
export function experimentOf(value: unknown): NonNullable<PostHogConfig['experiment']> {
  const item = object(value);
  const name = /^[a-zA-Z0-9_.-]{1,100}$/;
  const flag = text(item.flag, name),
    control = text(item.control, name),
    variant = text(item.variant, name);
  const start = date(item.start, true),
    days = count(item.days),
    minimum = count(item.minimum);
  if (control === variant || days < 1 || days > 90 || minimum < 100 || minimum > 1000000)
    throw new Error();
  const metric = item.metric;
  if (metric !== undefined && metric !== 'conversion' && metric !== 'activation') throw new Error();
  const startedAt = item.startedAt === undefined ? undefined : count(item.startedAt);
  if (startedAt !== undefined && new Date(startedAt * 1000).toISOString().slice(0, 10) !== start)
    throw new Error();
  return {
    flag,
    control,
    variant,
    start,
    days,
    minimum,
    ...(metric && { metric }),
    ...(startedAt !== undefined && { startedAt }),
  };
}

// Pick known fields only. A provider or a hand-edited file must never add text to an AI request or an IPC answer.
export function configOf(value: unknown): Config {
  const item = object(value);
  const { source, region } = item;
  if (source === 'stripe')
    return { source, currency: text(item.currency, /^[a-zA-Z]{3}$/).toLowerCase() };
  if (source === 'sentry' && (region === 'us' || region === 'eu' || region === 'global')) {
    const slug = /^[a-z0-9][a-z0-9_-]{0,99}$/;
    return {
      source,
      region,
      organization: text(item.organization, slug),
      project: text(item.project, slug),
    };
  }
  if (source !== 'posthog' || (region !== 'us' && region !== 'eu')) throw new Error();
  const event = /^[a-zA-Z0-9_$][a-zA-Z0-9_.$: -]{0,99}$/;
  const visit = text(item.visit, event),
    signup = text(item.signup, event),
    activation = text(item.activation, event);
  if (new Set([visit, signup, activation]).size !== 3) throw new Error();
  return {
    source,
    region,
    project: text(item.project, /^[1-9][0-9]{0,15}$/),
    visit,
    signup,
    activation,
    ...(item.experiment === undefined ? {} : { experiment: experimentOf(item.experiment) }),
  };
}
function rate(input: unknown): Rate {
  const item = object(input);
  const total = count(item.total),
    success = count(item.success);
  if (success > total) throw new Error();
  return { total, success };
}
function funnel(input: unknown): Funnel {
  const item = object(input);
  return {
    conversion: rate(item.conversion),
    activation: rate(item.activation),
    retention: rate(item.retention),
  };
}
function arm(input: unknown): Arm {
  const item = object(input);
  const exposed = count(item.exposed),
    converted = count(item.converted),
    errors = count(item.errors);
  if (converted > exposed || errors > exposed) throw new Error();
  return { exposed, converted, errors };
}
export function dataOf(value: unknown, source: Source): Data {
  const item = object(value);
  if (item.source !== source) throw new Error();
  if (source === 'sentry')
    return {
      source,
      current: count(item.current),
      previous: count(item.previous),
      unresolved: count(item.unresolved),
    };
  if (source === 'stripe')
    return {
      source,
      mrr: amount(item.mrr),
      subscriptions: count(item.subscriptions),
      cancelled: count(item.cancelled),
      churn: rate(item.churn),
      net: amount(item.net),
      previousNet: amount(item.previousNet),
    };
  const data: Data = { source, current: funnel(item.current), previous: funnel(item.previous) };
  if (item.experiment !== undefined) {
    const result = object(item.experiment);
    if (typeof result.complete !== 'boolean') throw new Error();
    const safety = result.safety === undefined ? undefined : object(result.safety);
    const group = (value: unknown) => {
      const member = object(value);
      const exposed = count(member.exposed),
        errors = count(member.errors);
      if (errors > exposed) throw new Error();
      return { exposed, errors };
    };
    data.experiment = {
      ...(safety && {
        safety: {
          invalid: count(safety.invalid),
          control: group(safety.control),
          variant: group(safety.variant),
        },
      }),
      control: arm(result.control),
      variant: arm(result.variant),
      complete: result.complete,
    };
  }
  return data;
}
export function percent(rate: Rate) {
  return rate.total ? (100 * rate.success) / rate.total : undefined;
}
export function values(data: Data): Partial<Record<Metric, number>> {
  if (data.source === 'sentry') return { errors: data.current };
  if (data.source === 'stripe') return { net: data.net, mrr: data.mrr, churn: percent(data.churn) };
  const { conversion, activation, retention } = data.current;
  return {
    conversion: percent(conversion),
    activation: percent(activation),
    retention: percent(retention),
  };
}
export function goalOf(value: unknown): Goal {
  const item = object(value);
  const { metric } = item;
  if (typeof metric !== 'string' || !Object.hasOwn(metrics, metric)) throw new Error();
  const target = amount(item.target);
  if (
    target < 0 ||
    (metric === 'errors' && !Number.isInteger(target)) ||
    (!['net', 'mrr', 'errors'].includes(metric) && target > 100)
  )
    throw new Error();
  return {
    metric: metric as Metric,
    target,
    deadline: date(item.deadline, true),
    baseline: amount(item.baseline),
    at: date(item.at),
  };
}

function targetOf(value: unknown): Opportunity {
  const t = object(value);
  const { metric, feasible, goal } = t;
  const baseline = amount(t.baseline),
    weekly = count(t.weekly),
    minimum = count(t.minimum),
    days = count(t.days),
    gap = amount(t.gap);
  if (
    (metric !== 'conversion' && metric !== 'activation') ||
    typeof goal !== 'boolean' ||
    feasible !== true ||
    baseline < 0 ||
    baseline > 100 ||
    weekly < 30 ||
    minimum < 100 ||
    minimum > 1000000 ||
    days < 14 ||
    days > 42 ||
    gap <= 0 ||
    gap > 100
  )
    throw new Error();
  return { metric, baseline, weekly, minimum, days, feasible, goal, gap };
}
function managerOf(value: unknown): Manager {
  const m = object(value);
  const phase = m.phase;
  if (
    phase !== 'ready' &&
    phase !== 'design' &&
    phase !== 'launching' &&
    phase !== 'running' &&
    phase !== 'promoting' &&
    phase !== 'stopping' &&
    phase !== 'paused'
  )
    throw new Error();
  if (!Array.isArray(m.history) || m.history.length > 20) throw new Error();
  const history: Automation['history'] = m.history.map((row) => {
    const r = object(row);
    const d = r.decision;
    if (d !== 'winner' && d !== 'loser' && d !== 'hold' && d !== 'inconclusive' && d !== 'stopped')
      throw new Error();
    return {
      decision: d,
      flag: text(r.flag, managedKey),
      ...(r.target === undefined ? {} : { target: targetOf(r.target) }),
      ...(r.task === undefined ? {} : { task: count(r.task) }),
      ...(r.reason === undefined ? {} : { reason: text(r.reason, /^[^\r\n]{1,500}$/) }),
      at: date(r.at),
      control: arm(r.control),
      variant: arm(r.variant),
    };
  });
  return {
    flag: text(m.flag, managedKey),
    ...(m.growth === true && { growth: true as const }),
    ...(m.target === undefined ? {} : { target: targetOf(m.target) }),
    phase,
    history,
    credential: text(m.credential, /^[a-zA-Z0-9+/]{1,24000}={0,2}$/),
    ...(m.id === undefined ? {} : { id: count(m.id) }),
    ...(m.removing === true ? { removing: true } : {}),
    ...(m.error
      ? {
          error:
            'Management paused. Check the flag and key in PostHog. Control is unconfirmed until a pending stop succeeds.',
        }
      : {}),
  };
}
function connection(value: unknown): Connection {
  const item = object(value),
    config = configOf(item.config);
  if (!Array.isArray(item.history) || item.history.length > 100 || typeof item.failed !== 'boolean')
    throw new Error();
  const history = item.history.map((row) => {
    const { at, values } = object(row);
    const numbers = object(values);
    const kept: Partial<Record<Metric, number>> = {};
    for (const metric of Object.keys(metrics) as Metric[]) {
      if (metrics[metric] === config.source && numbers[metric] !== undefined)
        kept[metric] = amount(numbers[metric]);
    }
    return { at: date(at), values: kept };
  });
  return {
    config,
    ...(config.source === 'posthog' && item.manager !== undefined
      ? { manager: managerOf(item.manager) }
      : {}),
    sealed: text(item.sealed, /^[a-zA-Z0-9+/]{1,24000}={0,2}$/),
    checked: date(item.checked),
    attempted: date(item.attempted),
    failed: item.failed,
    data: dataOf(item.data, config.source),
    history,
  };
}

const fileOf = (folder: string) => path.join(folder, 'outcomes.json');
export function loadOutcomes(folder: string): State {
  const file = fileOf(folder);
  if (!fs.existsSync(file)) return { goal: null, connections: [] };
  const stat = fs.lstatSync(file);
  if (stat.size > 512000 || !stat.isFile()) throw new Error();
  const item = object(JSON.parse(fs.readFileSync(file, 'utf8')));
  if (!Array.isArray(item.connections) || item.connections.length > 3) throw new Error();
  const connections = item.connections.map(connection);
  if (new Set(connections.map((c) => c.config.source)).size !== connections.length)
    throw new Error();
  return { connections, goal: item.goal === null ? null : goalOf(item.goal) };
}
export function saveOutcomes(folder: string, state: State) {
  write(fileOf(folder), state);
}

export const stale = (entry: Connection, now: Date) => {
  const age = now.getTime() - Date.parse(entry.checked);
  return age < 0 || age > (entry.config.source === 'sentry' ? 2 : 36) * 3600000;
};
