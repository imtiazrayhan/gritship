import { renderToStaticMarkup } from 'react-dom/server';
import { it, expect } from 'vitest';
import type {
  Opportunity,
  Outcomes,
  Reading,
  PostHogConfig,
  PostHogData,
} from '../../shared/outcomes';
import { OutcomesPanel, OutcomeContent, connection } from './OutcomesPanel';

const checked = '2026-12-20T00:00:00Z';
const status = { checked, stale: false, failed: false };
const config: PostHogConfig = {
  source: 'posthog',
  project: '123',
  region: 'eu',
  visit: '$pageview',
  signup: 'signed_up',
  activation: 'activated',
};
const current = {
  conversion: { total: 100, success: 20 },
  activation: { total: 20, success: 0 },
  retention: { total: 0, success: 0 },
};
const data: PostHogData = { source: 'posthog', current, previous: current };
const posthog: Reading = { config, data, ...status };
const stripe: Reading = {
  ...status,
  config: { source: 'stripe', currency: 'usd' },
  data: {
    source: 'stripe',
    mrr: 123.45,
    subscriptions: 20,
    cancelled: 1,
    churn: { total: 20, success: 1 },
    net: 100,
    previousNet: 95,
  },
};
const sentry: Reading = {
  ...status,
  config: { source: 'sentry', organization: 'demo', project: 'site', region: 'global' },
  data: { source: 'sentry', current: 0, previous: 12, unresolved: 100 },
};
const report: Outcomes = {
  readings: [posthog, stripe, sentry],
  goal: null,
  error: null,
  findings: [],
};
const draw = (changes: Partial<Outcomes> = {}, settings = false) =>
  renderToStaticMarkup(
    <OutcomeContent
      name="site"
      run={() => {}}
      settings={settings}
      report={{ ...report, ...changes }}
    />,
  );

it('leaves Overview empty before loading and renders one Settings heading with private setup', () => {
  expect(renderToStaticMarkup(<OutcomesPanel name="site" />)).toBe('');
  const html = renderToStaticMarkup(<OutcomesPanel name="site" settings />);
  expect(html.match(/Product outcomes/g)).toHaveLength(1);
  expect(html).toContain('numeric signals only');
  expect(html).toContain('type="password"');
  expect(html).toMatch(/autoComplete="off"/i);
  for (const value of ['PostHog', 'Stripe', 'Sentry', '$pageview', 'signed_up', 'activated'])
    expect(html).toContain(value);
  expect(html).not.toContain('Flag key');
});

it('keeps the credential and unrelated inputs out of every configuration', () => {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    ...config,
    token: 'private',
    currency: 'USD',
    organization: 'demo',
  }))
    form.set(key, String(value));
  expect(connection('posthog', form)).toEqual(config);
  expect(connection('stripe', form)).toEqual(stripe.config);
  expect(connection('sentry', form)).toEqual({ ...sentry.config, project: '123', region: 'eu' });
});

it('offers only disconnected services and fresh metrics with a denominator', () => {
  const html = draw({ readings: [posthog, { ...sentry, failed: true }] }, true);
  expect(html).toContain('Connect Stripe');
  expect(html).not.toContain('value="posthog"');
  expect(html).toContain('Refresh now');
  expect(html).toContain('Disconnect');
  expect(html).toContain('Activation · 0%');
  expect(html).not.toContain('value="retention"');
  expect(html).not.toContain('value="errors"');
  expect(html).toContain('max="100"');
  expect(draw({ readings: [{ ...stripe, stale: true }] }, true)).not.toContain('Set goal');
  expect(draw({}, true)).not.toContain('type="password"');
});

it('shows rates, major currency units and capped unresolved issues across environments', () => {
  const html = draw();
  for (const value of [
    '20%',
    '20 of 100',
    (123.45).toLocaleString() + ' USD',
    '5%',
    '100+ unresolved',
    'All environments',
    'Hourly',
  ])
    expect(html).toContain(value);
  expect(html).not.toContain('NaN');
  expect(html).not.toContain('signed_up');
});

it('measures progress in the right direction and withholds stale conclusions', () => {
  const goal = {
    metric: 'conversion' as const,
    target: 30,
    deadline: '2099-01-01',
    baseline: 10,
    at: checked,
  };
  expect(draw({ goal })).toContain('value="0.5"');
  expect(draw({ goal })).toContain('10 percentage points to go');
  expect(draw({ goal }, true)).toContain('Clear goal');
  expect(draw({ goal }, true)).not.toContain('Set goal');
  expect(draw({ goal: { ...goal, metric: 'errors', target: 0 } })).toContain('Target reached');
  const stale = draw({ goal, readings: [{ ...posthog, stale: true }] });
  expect(stale).toContain('Waiting for fresh data');
  expect(stale).not.toContain('<progress');
});

it('links the finding to its task and preserves zero in the comparison', () => {
  const html = draw({
    findings: [
      {
        metric: 'errors',
        title: 'Errors increased',
        key: 'errors',
        detail: 'Check release',
        task: 42,
        priority: 'p1',
        baseline: 12,
        after: 0,
        event: 'merge',
      },
    ],
  });
  expect(html).toContain('/tasks/42');
  expect(html).toContain('Baseline 12 · After merge 0');
});

it('bounds the experiment plan and reports both arms and the automatic decision until cleared', () => {
  const setup = draw({}, true);
  expect(setup).toContain('Flag key');
  expect(setup).toContain('max="90"');
  expect(setup).toContain('min="100"');
  expect(setup).toContain('max="1000000"');
  const plan = {
    flag: 'signup',
    control: 'old',
    variant: 'new',
    days: 7,
    minimum: 100,
    start: '2026-12-01',
  };
  const control = { exposed: 200, converted: 20, errors: 0 };
  const reading: Reading = {
    ...status,
    config: { ...config, experiment: plan },
    data: {
      ...data,
      experiment: { complete: true, control, variant: { ...control, converted: 80 } },
    },
  };
  const experiment = { decision: 'winner' as const, reason: 'Higher conversion' };
  const html = draw({ readings: [reading], experiment });
  expect(html).toContain('winner');
  expect(html).toContain('Higher conversion');
  expect(html).toContain('10%');
  expect(html).toContain('40%');
  const manual = draw({ readings: [reading], experiment }, true);
  expect(manual).toContain('Stop tracking');
  expect(manual).not.toContain('feature_flag:write');
  const managed = draw(
    {
      readings: [reading],
      experiment,
      automation: { phase: 'running', flag: plan.flag, history: [] },
    },
    true,
  );
  expect(managed).toContain('Running');
  expect(managed).toContain('Higher conversion');
  expect(managed).not.toContain('Stop tracking');
  expect(managed).not.toContain('Manual tracking');
  expect(managed).not.toContain('>Disconnect<');
  expect(draw({ readings: [{ ...reading, failed: true }], experiment })).not.toContain('winner');
});

it('accepts event punctuation and restricts feature flag keys and project IDs', () => {
  const html = renderToStaticMarkup(<OutcomesPanel name="site" settings />) + draw({}, true);
  function accepts(name: string, value: string) {
    const pattern = html.match(
      new RegExp('<input(?=[^>]*name="' + name + '")[^>]*pattern="([^"]+)"'),
    )?.[1];
    expect(pattern).toBeDefined();
    return new RegExp('^(?:' + pattern + ')$', 'v').test(value);
  }
  expect(accepts('visit', '$pageview')).toBe(true);
  expect(accepts('activation', 'signup: step-2')).toBe(true);
  expect(accepts('signup', 'a'.repeat(101))).toBe(false);
  expect(accepts('flag', 'test-v1.0')).toBe(true);
  expect(accepts('control', 'two words')).toBe(false);
  expect(accepts('project', '12a')).toBe(false);
  expect(accepts('project', '123')).toBe(true);
});

it('offers opt-in management only in Settings for connected PostHog without a manual plan', () => {
  const setup = draw({}, true);
  expect(setup).toContain('separate PostHog personal API key');
  expect(setup).toContain('feature_flag:read');
  expect(setup).toContain('feature_flag:write');
  expect(setup).toContain('50/50');
  expect(setup).toContain('verified release');
  expect(setup).toContain('control or variant');
  expect(setup).toContain('I authorize GritShip to choose signup or activation');
  expect(setup).toContain('95% confidence interval');
  expect(setup).toContain('at least 2 percentage points');
  expect(setup).toMatch(/type="checkbox"[^>]*required/);
  expect(setup).not.toContain('checked=""');
  expect(draw()).not.toContain('feature_flag:write');
  expect(draw({ readings: [stripe] }, true)).not.toContain('feature_flag:write');
});

it('keeps reading controls and shows automation status, history and stop on both screens', () => {
  const automation: NonNullable<Outcomes['automation']> = {
    phase: 'paused',
    flag: 'next-signup',
    error: 'Could not restore control',
    history: [
      {
        flag: 'previous-signup',
        at: checked,
        decision: 'winner',
        control: { exposed: 200, converted: 24, errors: 2 },
        variant: { exposed: 200, converted: 62, errors: 1 },
      },
    ],
  };
  for (const settings of [true, false]) {
    const html = draw({ automation }, settings);
    expect(html).toContain('Activation only');
    expect(html).toContain('previous-signup</strong> · Activation');
    expect(html).not.toContain('95% confidence interval');
    for (const text of [
      'Paused',
      'next-signup',
      'Could not restore control',
      'Stop automation',
      'previous-signup',
      'winner',
      '12%',
      '31%',
      '24 converted',
      '62 converted',
    ])
      expect(html).toContain(text);
    expect(html).not.toContain('Track experiment');
    expect(html).not.toContain('feature_flag:write');
    if (settings) {
      expect(html.match(/>Refresh now</g)).toHaveLength(3);
      expect(html.match(/>Disconnect</g)).toHaveLength(2);
    }
  }
});

it('defaults manual tracking to activation and identifies signup results', () => {
  const setup = draw({}, true);
  expect(setup).toContain('<option value="activation" selected="">Activation</option>');
  expect(setup).toContain('<option value="conversion">Signup</option>');
  const experiment = {
    metric: 'conversion' as const,
    flag: 'intro',
    control: 'a',
    variant: 'b',
    days: 7,
    minimum: 100,
    start: '2026-12-01',
  };
  const html = draw({ readings: [{ ...posthog, config: { ...config, experiment } }] });
  expect(html).toContain('Signup · intro');
  const timed = draw({
    readings: [
      {
        ...posthog,
        config: {
          ...config,
          experiment: { ...experiment, startedAt: Date.parse('2026-12-01T13:30:00Z') / 1000 },
        },
      },
    ],
  });
  expect(timed).toContain('2026-12-09 13:30 UTC');
  expect(html).not.toContain('people who activated');
});

const signup: Opportunity = {
  metric: 'conversion',
  baseline: 20,
  weekly: 800,
  minimum: 960,
  days: 17,
  feasible: true,
  goal: true,
  gap: 4,
};

it('preserves fresh opportunity rankings and distinguishes low traffic from a viable test', () => {
  const opportunities: Opportunity[] = [
    signup,
    { ...signup, metric: 'activation', goal: false, weekly: 20, days: 42, feasible: false },
  ];
  for (const settings of [true, false]) {
    const html = draw({ opportunities }, settings);
    expect(html).toMatch(/<ol>.*Signup.*4 pp below goal.*Activation.*4 pp drop.*<\/ol>/);
    expect(html).toContain('20% baseline');
    expect(html).toContain('800 visitors last week');
    expect(html).toContain('20 signups last week');
    expect(html).toContain('960 per arm · 17 days');
    expect(html.match(/Insufficient traffic/g)).toHaveLength(1);
  }
  for (const reading of [
    { ...posthog, stale: true },
    { ...posthog, failed: true },
  ]) {
    expect(draw({ opportunities, readings: [reading] })).not.toContain('Experiment opportunities');
  }
  expect(draw({ opportunities: [] })).not.toContain('Experiment opportunities');
});

it('shows the selected growth target and links each decision to its own metric and task', () => {
  const arm = { exposed: 200, converted: 40, errors: 0 };
  const html = draw({
    automation: {
      growth: true,
      target: signup,
      phase: 'design',
      flag: 'intro',
      history: [
        {
          flag: 'tour',
          at: checked,
          target: { ...signup, metric: 'activation' },
          decision: 'hold',
          reason: 'Too many errors',
          task: 23,
          control: arm,
          variant: arm,
        },
      ],
    },
  });
  expect(html).toContain('Current target · Signup');
  expect(html).toContain('95% confidence interval');
  expect(html).toContain('tour</strong> · Activation');
  expect(html).toContain('Too many errors');
  expect(html).toContain('/tasks/23');
});

it('keeps unused setup collapsed and selects the requested provider on a contextual link', () => {
  const setup = renderToStaticMarkup(<OutcomesPanel name="site" settings />);
  expect(setup).toContain('<details class="shut"><summary>Optional');
  const linked = renderToStaticMarkup(<OutcomesPanel name="site" settings preferred="stripe" />);
  expect(linked).toContain('<details class="shut" open=""><summary>Optional');
  expect(linked).toContain('Connect Stripe');
  expect(draw({}, false)).toContain('Observed metrics');
});
