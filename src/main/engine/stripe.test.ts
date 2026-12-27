import { beforeEach, describe, expect, it, vi } from 'vitest';
import { request } from './outcomeRequest';
import { stripe } from './stripe';

vi.mock('./outcomeRequest', () => ({ request: vi.fn() }));
const read = vi.mocked(request);
const now = new Date('2026-12-27T12:00:00Z');
const midnight = Date.parse('2026-12-27T00:00:00Z') / 1000;
const period = 30 * 86400;
const start = midnight + 43200 - period;
const token = 'rk_test_' + 'x'.repeat(24);
const config = { source: 'stripe', currency: 'USD' } as const;
const page = (data: unknown[] = [], more = false) => ({ object: 'list', has_more: more, data });
const price = {
  currency: 'usd',
  unit_amount: 1200,
  billing_scheme: 'per_unit',
  transform_quantity: null,
  recurring: { interval: 'year', interval_count: 1, usage_type: 'licensed' },
};
const sub = {
  object: 'subscription',
  id: 'sub_one',
  currency: 'usd',
  status: 'active',
  start_date: start - 100,
  ended_at: null,
  items: page([{ price, quantity: 2 }]),
};
const charge = {
  object: 'charge',
  id: 'ch_one',
  currency: 'usd',
  status: 'succeeded',
  created: midnight - period,
  amount: 10000,
  amount_captured: 1234,
  amount_refunded: 800,
};
const refund = {
  object: 'refund',
  id: 're_one',
  currency: 'usd',
  status: 'succeeded',
  created: midnight - 1,
  amount: 400,
};

describe('stripe', () => {
  beforeEach(() => {
    read.mockReset().mockResolvedValue(page());
  });

  it('normalizes recurring items and counts only losses from the opening cohort as churn', async () => {
    const canceled = { ...sub, status: 'canceled', ended_at: start, canceled_at: start - 10 };
    const monthly = {
      ...price,
      recurring: { ...price.recurring, interval: 'month', interval_count: 3 },
    };
    read
      .mockResolvedValueOnce(
        page(
          [
            sub,
            {
              ...sub,
              id: 'sub_two',
              status: 'past_due',
              start_date: start + 1,
              items: page([
                { price: monthly, quantity: 1 },
                { price, quantity: 1 },
                { price: { ...price, recurring: { usage_type: 'metered' } } },
              ]),
            },
          ],
          true,
        ),
      )
      .mockResolvedValueOnce(
        page([
          { ...canceled, id: 'sub_three' },
          { ...canceled, id: 'sub_four', start_date: start + 1, ended_at: start + 2 },
          { ...canceled, id: 'sub_old', ended_at: start - 1 },
          { ...sub, id: 'sub_trial', status: 'trialing', start_date: start + 10 },
          { ...sub, id: 'sub_other', currency: 'eur' },
          { ...sub, id: 'sub_failed', status: 'incomplete_expired' },
        ]),
      );
    expect(await stripe(config, token, now)).toEqual({
      source: 'stripe',
      subscriptions: 2,
      mrr: 7,
      cancelled: 2,
      churn: { total: 2, success: 1 },
      net: 0,
      previousNet: 0,
    });
    expect(read.mock.calls[0]).toEqual([
      'https://api.stripe.com/v1/subscriptions?limit=100&status=all',
      { headers: { Authorization: 'Bearer ' + token } },
    ]);
    expect(new URL(read.mock.calls[1]![0]).searchParams.get('starting_after')).toBe('sub_two');
  });

  it('uses captured amounts and successful refunds by their own creation dates across complete UTC days', async () => {
    read
      .mockResolvedValueOnce(page())
      .mockResolvedValueOnce(
        page(
          [
            charge,
            { ...charge, id: 'ch_two', status: 'failed' },
            { ...charge, id: 'ch_other', currency: 'eur' },
          ],
          true,
        ),
      )
      .mockResolvedValueOnce(
        page([{ ...charge, id: 'ch_old', created: midnight - 2 * period, amount_captured: 100 }]),
      )
      .mockResolvedValueOnce(
        page([
          refund,
          { ...refund, id: 're_pending', status: 'pending' },
          { ...refund, id: 're_expired', reason: 'expired_uncaptured_charge' },
          { ...refund, id: 're_old', created: midnight - period - 1 },
        ]),
      );
    expect(await stripe(config, token, now)).toMatchObject({ net: 8.34, previousNet: -3 });
    expect(read.mock.calls.slice(1).map(([url]) => new URL(url).pathname)).toEqual([
      '/v1/charges',
      '/v1/charges',
      '/v1/refunds',
    ]);
    for (const [url] of read.mock.calls.slice(1)) {
      const query = new URL(url).searchParams;
      expect(query.get('created[gte]')).toBe(String(midnight - 2 * period));
      expect(query.get('created[lt]')).toBe(String(midnight));
    }
  });

  it.each([
    ['jpy', 1200],
    ['isk', 12],
    ['kwd', 1.2],
  ] as const)('uses Stripe charge units for %s', async (currency, major) => {
    read
      .mockResolvedValueOnce(
        page([
          { ...sub, currency, items: page([{ price: { ...price, currency }, quantity: 12 }]) },
        ]),
      )
      .mockResolvedValueOnce(page([{ ...charge, currency, amount_captured: 1200 }]));
    expect(await stripe({ ...config, currency }, token, now)).toMatchObject({
      mrr: major,
      net: major,
    });
  });

  it('rejects unsafe credentials and invalid inputs before any request', async () => {
    for (const key of [token.replace('rk_', 'sk_'), token + '\r\n', 'rk_live_']) {
      await expect(stripe(config, key, now)).rejects.toThrow('restricted');
    }
    await expect(stripe({ ...config, currency: 'zzz' }, token, now)).rejects.toThrow();
    await expect(stripe(config, token, new Date(NaN))).rejects.toThrow();
    expect(read).not.toHaveBeenCalled();
  });

  it('never returns a partial result for broken lists, unsupported prices or missing fields', async () => {
    for (const result of [
      { object: 'list', data: [] },
      page([], true),
      page([sub, sub]),
      page([{ ...sub, items: page([], true) }]),
      page([
        { ...sub, items: page([{ price: { ...price, billing_scheme: 'tiered' }, quantity: 1 }]) },
      ]),
      page([{ ...sub, status: 'canceled' }]),
    ]) {
      read.mockResolvedValueOnce(result);
      await expect(stripe(config, token, now)).rejects.toThrow('incomplete');
    }
    read
      .mockResolvedValueOnce(page())
      .mockResolvedValueOnce(page([{ ...charge, amount_captured: null }]));
    await expect(stripe(config, token, now)).rejects.toThrow('incomplete');
  });

  it('stops at the page limit and rejects truncated history', async () => {
    for (let i = 0; i < 10; i++)
      read.mockResolvedValueOnce(page([{ ...sub, id: 'sub_' + i }], true));
    await expect(stripe(config, token, now)).rejects.toThrow('Too many');
    expect(read).toHaveBeenCalledTimes(10);
  });

  it('keeps provider text and credentials out of errors', async () => {
    read.mockRejectedValueOnce(new Error('private ' + token));
    await expect(stripe(config, token, now)).rejects.toThrow(/^Could not read Stripe data\.$/);
  });
});
