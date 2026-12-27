import type {
  Arm,
  ExperimentData,
  Goal,
  PostHogData,
  Opportunity,
  PostHogConfig,
} from '../../shared/outcomes';

function valid(arm: Arm): boolean {
  return (
    !!arm &&
    [arm.exposed, arm.converted, arm.errors].every(
      (count) => Number.isSafeInteger(count) && count >= 0 && count <= arm.exposed,
    )
  );
}

export function evaluate(
  data: ExperimentData,
  minimum: number,
): {
  decision: 'wait' | 'inconclusive' | 'hold' | 'winner' | 'loser';
  reason: string;
} {
  if (!Number.isSafeInteger(minimum) || minimum < 1)
    return {
      decision: 'hold',
      reason: 'Set a positive whole number for the minimum sample per group.',
    };
  if (typeof data?.complete !== 'boolean' || !valid(data.control) || !valid(data.variant))
    return {
      decision: 'hold',
      reason: 'Check the experiment counts and window status. The data is invalid.',
    };
  if (!data.complete)
    return {
      decision: 'wait',
      reason: 'Wait for the experiment window to close before comparing conversions.',
    };

  const { control, variant } = data;
  const total = control.exposed + variant.exposed;
  const samples = control.exposed + ' in control and ' + variant.exposed + ' in the variant.';
  // Pearson's chi-square for a 50/50 split, one degree of freedom, p < 0.001.
  if (total >= 10 && (control.exposed - variant.exposed) ** 2 / total > 10.828)
    return {
      decision: 'hold',
      reason:
        'Check assignment and tracking. The expected 50/50 split looks unlikely with ' + samples,
    };
  if (control.exposed < minimum || variant.exposed < minimum)
    return {
      decision: 'inconclusive',
      reason:
        'The window closed with ' +
        samples +
        ' Each group needed at least ' +
        minimum +
        ' exposures.',
    };

  // No error tolerance is configured. A rise triggers review without claiming significance.
  if (variant.errors / variant.exposed > control.errors / control.exposed)
    return {
      decision: 'hold',
      reason: `Review the higher observed error rate in the variant (${variant.errors}/${variant.exposed}) compared with control (${control.errors}/${control.exposed}).`,
    };

  // Avoid the normal approximation near either boundary.
  if ([control, variant].some((arm) => arm.converted < 10 || arm.exposed - arm.converted < 10))
    return {
      decision: 'inconclusive',
      reason:
        'Each group needs at least 10 people who converted and 10 who did not for this comparison.',
    };

  const pooled = (control.converted + variant.converted) / total;
  const standardError = Math.sqrt(
    pooled * (1 - pooled) * (1 / control.exposed + 1 / variant.exposed),
  );
  const difference = variant.converted / variant.exposed - control.converted / control.exposed;
  const counts = `Variant conversions (${variant.converted}/${variant.exposed}) compared with control (${control.converted}/${control.exposed})`;
  // One fixed-window, two-sided test of equal conversion rates at 5%.
  if (Math.abs(difference) <= 1.96 * standardError)
    return {
      decision: 'inconclusive',
      reason: counts + ' show no statistically significant difference at the 5% level.',
    };
  return {
    decision: difference > 0 ? 'winner' : 'loser',
    reason:
      counts +
      ' show a significantly ' +
      (difference > 0 ? 'higher' : 'lower') +
      ' conversion rate at the 5% level.',
  };
}

// A funnel denominator is an upper bound on eligible exposures. Never substitute it
// for the measured sample when deciding whether to ship.
export function opportunities(data: PostHogData, goal: Goal | null, now: Date): Opportunity[] {
  const choices: Opportunity[] = [];
  for (const metric of ['conversion', 'activation'] as const) {
    const current = data.current[metric],
      previous = data.previous[metric];
    if (current.total < 30) continue;
    const baseline = (100 * current.success) / current.total;
    const aimed =
      goal?.metric === metric &&
      goal.deadline >= now.toISOString().slice(0, 10) &&
      goal.target > baseline;
    const decline = previous.total >= 30 ? (100 * previous.success) / previous.total - baseline : 0;
    if (!aimed && decline < 3) continue;
    const gap = aimed ? goal.target - baseline : decline;
    // Equal arms, two-sided 5% test, approximate 80% power for a five-point lift.
    const p = baseline / 100,
      q = Math.min(1, p + 0.05),
      mid = (p + q) / 2;
    const minimum = Math.max(
      100,
      Math.ceil(
        ((1.96 * Math.sqrt(2 * mid * (1 - mid)) + 0.84 * Math.sqrt(p * (1 - p) + q * (1 - q))) /
          0.05) **
          2,
      ),
    );
    const days = Math.max(14, Math.ceil((14 * minimum) / current.total));
    choices.push({
      metric,
      baseline,
      weekly: current.total,
      minimum,
      days: Math.min(42, days),
      feasible: days <= 42 && baseline > 0 && baseline < 95,
      goal: aimed,
      gap,
    });
  }
  return choices.sort(
    (a, b) =>
      Number(b.feasible) - Number(a.feasible) ||
      Number(b.goal) - Number(a.goal) ||
      b.gap * b.weekly - a.gap * a.weekly,
  );
}

export function assess(data: ExperimentData, plan: NonNullable<PostHogConfig['experiment']>) {
  if (plan.startedAt === undefined) return evaluate(data, plan.minimum);
  const safety = data.safety;
  if (
    !safety ||
    safety.invalid ||
    safety.control.exposed < data.control.exposed ||
    safety.variant.exposed < data.variant.exposed ||
    safety.control.errors < data.control.errors ||
    safety.variant.errors < data.variant.errors
  )
    return {
      decision: 'hold' as const,
      reason: 'Exposure data is missing, inconsistent, or includes mixed or unknown assignments.',
    };
  const a = safety.control,
    b = safety.variant;
  if (
    a.exposed >= 30 &&
    b.exposed >= 30 &&
    b.errors >= 5 &&
    b.errors / b.exposed > a.errors / a.exposed
  )
    return {
      decision: 'hold' as const,
      reason: 'The variant has a higher early exception rate. Restore control.',
    };
  const result = evaluate(data, plan.minimum);
  if (result.decision !== 'winner' && result.decision !== 'loser') return result;
  const rate = (arm: Arm) => arm.converted / arm.exposed;
  const variance = (arm: Arm) => (rate(arm) * (1 - rate(arm))) / arm.exposed;
  const lift = 100 * (rate(data.variant) - rate(data.control));
  const margin = 100 * 1.96 * Math.sqrt(variance(data.control) + variance(data.variant));
  const lower = lift - margin;
  const reason =
    'Observed lift ' +
    lift.toFixed(2) +
    ' percentage points. Approximate 95% interval ' +
    lower.toFixed(2) +
    ' to ' +
    (lift + margin).toFixed(2) +
    ' points.';
  if (result.decision === 'winner' && lower < 2)
    return {
      decision: 'inconclusive' as const,
      reason: reason + ' The lower bound must reach 2 points to roll out.',
    };
  return { ...result, reason };
}
