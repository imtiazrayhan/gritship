import { expect, it } from 'vitest';
import type { ExperimentData } from '../../shared/outcomes';
import { assess, evaluate, opportunities } from './experiment';

const control = { exposed: 1000, converted: 100, errors: 5 };
const variant = { exposed: 1000, converted: 160, errors: 5 };
const data: ExperimentData = { control, variant, complete: true };

it('waits for the full window even when conversion looks decisive', () => {
  expect(evaluate({ ...data, complete: false }, 100)).toMatchObject({
    decision: 'wait',
    reason: /window/i,
  });
});

it('requires the minimum in each arm when the window closes', () => {
  expect(evaluate({ ...data, variant: { ...variant, exposed: 999 } }, 1000)).toMatchObject({
    decision: 'inconclusive',
    reason: /1000/,
  });
  expect(evaluate(data, 1000).decision).toBe('winner');
});

it('does not infer a result without traffic or with sparse conversions or non-conversions', () => {
  const empty = { exposed: 0, converted: 0, errors: 0 };
  expect(evaluate({ ...data, control: empty, variant: empty }, 1).decision).toBe('inconclusive');
  for (const converted of [0, 9, 991, 1000]) {
    expect(evaluate({ ...data, control: { ...control, converted } }, 100).decision).toBe(
      'inconclusive',
    );
  }
});

it('holds a sample ratio mismatch even when both arms reached the minimum', () => {
  expect(evaluate({ ...data, control: { ...control, exposed: 1200 } }, 100)).toMatchObject({
    decision: 'hold',
    reason: /50\/50/,
  });
});

it('checks error rates before declaring a winner, including rare errors', () => {
  expect(
    evaluate(
      { ...data, control: { ...control, errors: 0 }, variant: { ...variant, errors: 1 } },
      100,
    ),
  ).toMatchObject({
    decision: 'hold',
    reason: /error rate/i,
  });
  expect(
    evaluate(
      {
        ...data,
        control: { ...control, errors: 10 },
        variant: { ...variant, exposed: 1100, errors: 11 },
      },
      100,
    ).decision,
  ).toBe('winner');
});

it('uses a two-sided pooled conversion test at 5% in both directions', () => {
  // Against 100/1000, 127/1000 gives z = 1.90 and 128/1000 gives z = 1.97.
  for (const converted of [100, 127]) {
    expect(evaluate({ ...data, variant: { ...variant, converted } }, 100).decision).toBe(
      'inconclusive',
    );
  }
  const better = { ...variant, converted: 128 };
  expect(evaluate({ ...data, variant: better }, 100)).toMatchObject({
    decision: 'winner',
    reason: /128/,
  });
  expect(evaluate({ ...data, control: better, variant: control }, 100)).toMatchObject({
    decision: 'loser',
    reason: /lower/i,
  });
});

it('holds invalid input without echoing provider values', () => {
  for (const patch of [
    { exposed: -1 },
    { converted: 1001 },
    { errors: 1001 },
    { errors: 1.5 },
    { converted: NaN },
    { exposed: Infinity },
    { exposed: 2 ** 53 },
    { errors: 'private' },
  ]) {
    const result = evaluate({ ...data, variant: { ...variant, ...patch } } as ExperimentData, 100);
    expect(result.decision).toBe('hold');
    expect(result.reason).not.toContain('private');
  }
  for (const minimum of [0, -1, NaN, 1.5]) expect(evaluate(data, minimum).decision).toBe('hold');
  expect(evaluate({ ...data, complete: 'false' } as unknown as ExperimentData, 100).decision).toBe(
    'hold',
  );
});

it('requires a meaningful lower bound for growth promotion and keeps manual comparisons unchanged', () => {
  const plan = {
    flag: 'test',
    start: '2026-01-01',
    days: 14,
    minimum: 100,
    control: 'control',
    variant: 'variant',
    startedAt: 1767225600,
  };
  const a = { exposed: 100000, converted: 20000, errors: 0 };
  const b = { ...a, converted: 21000 };
  const sample = {
    complete: true,
    control: a,
    variant: b,
    safety: { invalid: 0, control: a, variant: b },
  };
  expect(evaluate(sample, 100).decision).toBe('winner');
  expect(assess(sample, plan).decision).toBe('inconclusive');
  expect(assess({ ...sample, safety: undefined }, plan).decision).toBe('hold');
});

it('estimates audience needs from the current rate and excludes untestable extremes', () => {
  const rate = { total: 1200, success: 600 };
  const previous = { conversion: { ...rate, success: 690 }, activation: rate, retention: rate };
  const current = { ...previous, conversion: rate };
  const post = { source: 'posthog' as const, current, previous };
  const [choice] = opportunities(post, null, new Date());
  expect(choice!.minimum).toBeGreaterThan(1500);
  expect(choice!.days).toBe(Math.ceil((14 * choice!.minimum) / 1200));
  expect(choice!.feasible).toBe(true);
  current.conversion.success = 0;
  expect(opportunities(post, null, new Date())[0]!.feasible).toBe(false);
});
