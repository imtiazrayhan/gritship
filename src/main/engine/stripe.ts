import type { Revenue, StripeConfig } from '../../shared/outcomes';
import { request } from './outcomeRequest';

const DAY = 86_400;
const PERIOD = 30 * DAY;
// Stripe's charge units differ from display precision, notably for ISK and UGX.
// https://docs.stripe.com/currencies#zero-decimal
const zero = 'bif clp djf gnf jpy kmf krw mga pyg rwf vnd vuv xaf xof xpf'.split(' ');
const three = 'bhd jod kwd omr tnd'.split(' ');

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Stripe data is incomplete or unsupported.');
}

function record(value: unknown): Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value));
  return value as Record<string, unknown>;
}

function count(value: unknown): number {
  check(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);
  return value;
}

type List = 'subscriptions' | 'charges' | 'refunds';

async function* rows(list: List, token: string, end: number) {
  const query = new URLSearchParams({ limit: '100' });
  if (list === 'subscriptions') query.set('status', 'all');
  else {
    query.set('created[gte]', String(end - 2 * PERIOD));
    query.set('created[lt]', String(end));
  }
  const seen = new Set<string>();
  // Bound work even for an account with years of canceled subscriptions.
  for (let page = 0; page < 10; page++) {
    const result = record(
      await request(`https://api.stripe.com/v1/${list}?${query}`, {
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {
        throw new Error('Could not read Stripe data.');
      }),
    );
    const { data, has_more: more } = result;
    check(
      result.object === 'list' &&
        Array.isArray(data) &&
        data.length <= 100 &&
        typeof more === 'boolean',
    );
    check(data.length || (!more && !page));
    for (const value of data) {
      const row = record(value);
      const { id, currency } = row;
      check(
        row.object === list.slice(0, -1) &&
          typeof id === 'string' &&
          /^[a-zA-Z0-9_]{1,255}$/.test(id) &&
          !seen.has(id),
      );
      check(typeof currency === 'string' && /^[a-z]{3}$/.test(currency));
      seen.add(id);
      query.set('starting_after', id);
      yield row;
    }
    if (!more) return;
  }
  throw new Error('Too many Stripe records to calculate a complete result.');
}

// Gross recurring list prices, before discounts. Usage has no fixed monthly value.
function monthly(items: unknown, currency: string): number {
  const { data, has_more: more } = record(items);
  check(more === false && Array.isArray(data) && data.length);
  let sum = 0;
  for (const value of data) {
    const item = record(value);
    const price = record(item.price);
    const recurring = record(price.recurring);
    check(price.currency === currency);
    if (recurring.usage_type === 'metered') continue;
    check(
      recurring.usage_type === 'licensed' &&
        price.billing_scheme === 'per_unit' &&
        price.transform_quantity === null,
    );
    const unit = count(price.unit_amount);
    check(price.unit_amount_decimal == null || price.unit_amount_decimal === String(unit));
    const every = count(recurring.interval_count);
    const { interval } = recurring;
    check(
      every > 0 &&
        (interval === 'day' || interval === 'week' || interval === 'month' || interval === 'year'),
    );
    const perYear = { day: 365, week: 52, month: 12, year: 1 }[interval];
    sum += (count(unit * count(item.quantity)) * perYear) / (12 * every);
  }
  return sum;
}

export async function stripe(config: StripeConfig, token: string, now: Date): Promise<Revenue> {
  if (typeof token !== 'string' || !/^rk_(live|test)_[A-Za-z0-9]{16,255}$/.test(token))
    throw new Error('Use a restricted Stripe key.');
  check(
    config?.source === 'stripe' &&
      typeof config.currency === 'string' &&
      /^[A-Za-z]{3}$/.test(config.currency),
  );
  const currency = config.currency.toLowerCase();
  check(Intl.supportedValuesOf('currency').includes(currency.toUpperCase()));
  const scale = zero.includes(currency) ? 1 : three.includes(currency) ? 1000 : 100;
  const time = count(Math.floor(now.getTime() / 1000));
  const end = time - (time % DAY);
  check(end >= 2 * PERIOD);
  const start = time - PERIOD;
  const churn = { total: 0, success: 0 };
  let cancelled = 0;
  let subscriptions = 0;
  let mrr = 0;
  for await (const sub of rows('subscriptions', token, end)) {
    if (sub.currency !== currency) continue;
    const { status } = sub;
    if (status === 'incomplete' || status === 'incomplete_expired') continue;
    check(
      status === 'active' ||
        status === 'past_due' ||
        status === 'trialing' ||
        status === 'unpaid' ||
        status === 'paused' ||
        status === 'canceled',
    );
    const began = count(sub.start_date);
    // canceled_at may be the day the customer scheduled a later cancellation.
    const ended = status === 'canceled' ? count(sub.ended_at) : null;
    check(
      began <= time && (ended === null ? sub.ended_at === null : ended >= began && ended <= time),
    );
    if (ended !== null && ended < start) continue;
    if (ended !== null) cancelled++;
    // Only subscriptions already open at the start can churn out of that cohort.
    if (began < start) {
      churn.total++;
      if (ended !== null) churn.success++;
    }
    if (status === 'active' || status === 'past_due') {
      subscriptions++;
      mrr += monthly(sub.items, currency);
      check(mrr <= Number.MAX_SAFE_INTEGER);
    }
  }

  let net = 0;
  let previousNet = 0;
  // Refunds can belong to charges made before either window.
  for (const list of ['charges', 'refunds'] as const) {
    for await (const row of rows(list, token, end)) {
      if (row.currency !== currency) continue;
      const created = count(row.created);
      check(created >= end - 2 * PERIOD && created < end);
      if (row.status === 'pending' || row.status === 'failed') continue;
      if (
        list === 'refunds' &&
        (row.status === 'canceled' ||
          row.status === 'requires_action' ||
          row.reason === 'expired_uncaptured_charge')
      )
        continue;
      check(row.status === 'succeeded');
      const amount = list === 'charges' ? count(row.amount_captured) : -count(row.amount);
      if (created >= end - PERIOD) net += amount;
      else previousNet += amount;
      check(Number.isSafeInteger(net) && Number.isSafeInteger(previousNet));
    }
  }
  return {
    source: 'stripe',
    mrr: Math.round(mrr) / scale,
    subscriptions,
    cancelled,
    churn,
    net: net / scale,
    previousNet: previousNet / scale,
  };
}
