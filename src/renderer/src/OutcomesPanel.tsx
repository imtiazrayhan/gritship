import { useEffect, useState } from 'react';
import type {
  Arm,
  Config,
  ExperimentMetric,
  Metric,
  Opportunity,
  OutcomeActions,
  Outcomes,
  Rate,
  Reading,
  Source,
} from '../../shared/outcomes';
import { looking } from './desk';
import { Badge, More, Panel } from './Parts';
import { to } from './route';
import './outcomes.css';

const providers = { posthog: 'PostHog', stripe: 'Stripe', sentry: 'Sentry' };
const labels = {
  conversion: 'Conversion',
  activation: 'Activation',
  retention: 'Retention',
  mrr: 'Monthly recurring revenue',
  churn: 'Churn',
  net: 'Net revenue',
  errors: 'Errors',
};
const keys = {
  posthog: 'PostHog personal API key',
  stripe: 'Stripe restricted read key',
  sentry: 'Sentry read token',
};
const today = () => new Date().toISOString().slice(0, 10);
const fresh = (reading: Reading) => !reading.stale && !reading.failed;
const percent = ({ total, success }: Rate) => (total ? (100 * success) / total : null);
const money = (metric: Metric) => metric === 'mrr' || metric === 'net';
const lower = (metric: Metric) => metric === 'errors' || metric === 'churn';
const field = (form: FormData, key: string) => String(form.get(key) ?? '').trim();

type Run = (work: (api: OutcomeActions) => Promise<Outcomes>) => void;
type Controls = { name: string; run: Run };

export function connection(source: Source, form: FormData): Config {
  const project = field(form, 'project');
  const region = field(form, 'region');
  switch (source) {
    case 'stripe':
      return { source, currency: field(form, 'currency').toLowerCase() };
    case 'sentry':
      return {
        source,
        project,
        organization: field(form, 'organization'),
        region: region === 'us' || region === 'eu' ? region : 'global',
      };
    case 'posthog':
      return {
        source,
        project,
        region: region === 'eu' ? 'eu' : 'us',
        visit: field(form, 'visit'),
        signup: field(form, 'signup'),
        activation: field(form, 'activation'),
      };
  }
}

function Connect({ name, run, available }: Controls & { available: Source[] }) {
  const [source, choose] = useState(available[0]!);
  return (
    <div>
      <h3>Connect a service</h3>
      <form
        key={source}
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = new FormData(form);
          const config = connection(source, data);
          if (
            config.source === 'posthog' &&
            new Set([config.visit, config.signup, config.activation]).size !== 3
          ) {
            const input = form.querySelector<HTMLInputElement>('input[name=activation]')!;
            input.setCustomValidity('Use three distinct event names.');
            input.reportValidity();
            input.setCustomValidity('');
            return;
          }
          const token = field(data, 'token');
          // Keep the selected provider and project intact if verification fails.
          form.querySelector<HTMLInputElement>('input[name=token]')!.value = '';
          run((api) => api.connect(name, config, token));
        }}
      >
        <div className="outcome-fields">
          <label>
            Service
            <select value={source} onChange={(event) => choose(event.target.value as Source)}>
              {available.map((s) => (
                <option key={s} value={s}>
                  {providers[s]}
                </option>
              ))}
            </select>
          </label>
          {source === 'stripe' ? (
            <label>
              Currency
              <input
                required
                name="currency"
                pattern="[A-Za-z]{3}"
                maxLength={3}
                defaultValue="USD"
              />
            </label>
          ) : (
            <>
              <label>
                Region
                <select name="region">
                  {source === 'sentry' && <option value="global">Global</option>}
                  <option value="us">US</option>
                  <option value="eu">EU</option>
                </select>
              </label>
              {source === 'sentry' ? (
                <>
                  <label>
                    Organization slug
                    <input required name="organization" pattern="[a-z0-9][a-z0-9_\-]{0,99}" />
                  </label>
                  <label>
                    Project slug
                    <input required name="project" pattern="[a-z0-9][a-z0-9_\-]{0,99}" />
                  </label>
                </>
              ) : (
                <>
                  <label>
                    Project ID
                    <input name="project" required inputMode="numeric" pattern="[1-9][0-9]{0,15}" />
                  </label>
                  <label>
                    Visit event
                    <input
                      name="visit"
                      pattern="[a-zA-Z0-9_$][a-zA-Z0-9_.$: \-]{0,99}"
                      required
                      defaultValue="$pageview"
                    />
                  </label>
                  <label>
                    Signup event
                    <input
                      name="signup"
                      pattern="[a-zA-Z0-9_$][a-zA-Z0-9_.$: \-]{0,99}"
                      required
                      defaultValue="signed_up"
                    />
                  </label>
                  <label>
                    Activation event
                    <input
                      name="activation"
                      pattern="[a-zA-Z0-9_$][a-zA-Z0-9_.$: \-]{0,99}"
                      required
                      defaultValue="activated"
                    />
                  </label>
                </>
              )}
            </>
          )}
        </div>
        {source === 'posthog' && (
          <p className="hint">Compare 7-day UTC cohorts. Retention counts returns on days 8–14.</p>
        )}
        <div className="row">
          <label>
            {keys[source]}
            <input
              type="password"
              name="token"
              required
              autoComplete="off"
              spellCheck={false}
              maxLength={4096}
              pattern="[!-~]+"
            />
          </label>
          <button className="button primary">Connect {providers[source]}</button>
        </div>
      </form>
    </div>
  );
}

interface Measure {
  metric: Metric;
  value: number | null;
  previous?: number | null;
  detail?: string;
}
function measures({ data }: Reading): Measure[] {
  switch (data.source) {
    case 'posthog':
      return (['conversion', 'activation', 'retention'] as const).map((metric) => {
        const rate = data.current[metric];
        return {
          metric,
          value: percent(rate),
          previous: percent(data.previous[metric]),
          detail: rate.success.toLocaleString() + ' of ' + rate.total.toLocaleString(),
        };
      });
    case 'stripe':
      return [
        {
          metric: 'mrr',
          value: data.mrr,
          detail: data.subscriptions.toLocaleString() + ' subscriptions',
        },
        {
          metric: 'churn',
          value: percent(data.churn),
          detail: data.cancelled.toLocaleString() + ' cancelled',
        },
        { metric: 'net', value: data.net, previous: data.previousNet },
      ];
    case 'sentry':
      return [
        {
          metric: 'errors',
          value: data.current,
          previous: data.previous,
          detail:
            (data.unresolved >= 100 ? '100+' : data.unresolved.toLocaleString()) + ' unresolved',
        },
      ];
  }
}

function format(metric: Metric, value: number | null, currency: string) {
  if (value === null) return '—';
  const amount = value.toLocaleString(undefined, { maximumFractionDigits: money(metric) ? 3 : 2 });
  return money(metric) ? amount + ' ' + currency : metric === 'errors' ? amount : amount + '%';
}

function GoalEditor({
  name,
  run,
  choices,
  currency,
}: Controls & { choices: Measure[]; currency: string }) {
  const [metric, select] = useState(choices[0]!.metric);
  const unit = money(metric) ? currency : metric === 'errors' ? 'count' : '%';
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const target = Number(field(data, 'target'));
        const deadline = field(data, 'deadline');
        run((api) => api.goal(name, { metric, target, deadline }));
      }}
    >
      <div className="outcome-fields">
        <label>
          Metric
          <select value={metric} onChange={(event) => select(event.target.value as Metric)}>
            {choices.map((m) => (
              <option key={m.metric} value={m.metric}>
                {labels[m.metric]} · {format(m.metric, m.value, currency)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {lower(metric) ? 'At most' : 'At least'} ({unit})
          <input
            key={metric}
            name="target"
            type="number"
            required
            min={0}
            max={unit === '%' ? 100 : undefined}
            step={metric === 'errors' ? 1 : 'any'}
          />
        </label>
        <label>
          Deadline (UTC)
          <input name="deadline" type="date" required min={today()} />
        </label>
      </div>
      <div className="row">
        <button className="button">Set goal</button>
      </div>
    </form>
  );
}

function ArmValues({
  sample,
  plan,
}: {
  sample: { control: Arm; variant: Arm };
  plan?: { control: string; variant: string };
}) {
  return (
    <dl className="outcome-values">
      {(['control', 'variant'] as const).map((side) => {
        const { exposed, converted, errors } = sample[side];
        return (
          <div key={side}>
            <dt>
              {side === 'control' ? 'Control' : 'Variant'}
              {plan && ' · ' + plan[side]}
            </dt>
            <dd>{format('conversion', percent({ total: exposed, success: converted }), '')}</dd>
            <dd>
              {converted.toLocaleString()} converted of {exposed.toLocaleString()} exposed ·{' '}
              {errors.toLocaleString()} errors
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

const experimentLabels = { conversion: 'Signup', activation: 'Activation' };
const promotion =
  'Promotion requires the lower bound of the 95% confidence interval for lift to be at least 2 percentage points.';

function Estimate({ target }: { target: Opportunity }) {
  const { metric, baseline, gap, goal, weekly, minimum, days, feasible } = target;
  return (
    <>
      {experimentLabels[metric]} · {format(metric, baseline, '')} baseline · {gap.toLocaleString()}{' '}
      pp {goal ? 'below goal' : 'drop'}
      <p className="hint">
        {weekly.toLocaleString()} {metric === 'conversion' ? 'visitors' : 'signups'} last week ·{' '}
        {minimum.toLocaleString()} per arm · {days} days
        {!feasible &&
          (baseline <= 0 || baseline >= 95
            ? ' · Too few conversions or non-conversions to plan a five-point lift'
            : ' · Insufficient traffic to reach the minimum in 42 days')}
      </p>
    </>
  );
}

function Authorize({ name, run }: Controls) {
  const [consent, setConsent] = useState(false);
  return (
    <More title="Automate PostHog experiments">
      <form
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          if (!consent) return;
          const form = event.currentTarget;
          const token = field(new FormData(form), 'managementKey');
          form.querySelector<HTMLInputElement>('input[name=managementKey]')!.value = '';
          run((api) => api.automation(name, token, 'growth'));
        }}
      >
        <p className="hint">
          Use a separate PostHog personal API key with feature_flag:read and feature_flag:write.
          Keep GritShip and Helm running. Quiet hours, sleep and quitting delay automatic stops.
          Stopping automation restores control for any active test and removes authorization.
          Completed rollouts stay in place.
        </p>
        <p className="hint">
          GritShip selects signup or activation when fresh PostHog data shows a drop or a missed
          goal and traffic supports a 14–42 day test. {promotion}
        </p>
        <label className="outcome-consent">
          <input
            type="checkbox"
            required
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
          />
          I authorize GritShip to choose signup or activation, launch 50/50 tests automatically
          after a verified release and automatically choose control or variant for everyone.
        </label>
        {consent && (
          <div className="row">
            <label>
              PostHog management key
              <input
                type="password"
                name="managementKey"
                required
                autoComplete="off"
                spellCheck={false}
                maxLength={4096}
                pattern="[!-~]+"
              />
            </label>
            <button className="button primary">Authorize automation</button>
          </div>
        )}
      </form>
    </More>
  );
}

const phases = {
  ready: 'Seven-day cooldown',
  design: 'Waiting for eligible work or release',
  launching: 'Launching',
  running: 'Running',
  stopping: 'Stopping',
  promoting: 'Promoting variant',
  paused: 'Paused',
};

function Automation({
  name,
  run,
  automation,
}: Controls & { automation: NonNullable<Outcomes['automation']> }) {
  const { phase, flag, error, history, growth, target } = automation;
  return (
    <>
      <div className="outcome-line">
        <p>
          <Badge tone={error || phase === 'paused' ? 'amber' : 'blue'}>{phases[phase]}</Badge>{' '}
          {growth ? 'Signup and activation' : 'Activation only'}
          {flag && ' · ' + flag}
        </p>
        <button className="button" onClick={() => run((api) => api.automation(name, null))}>
          Stop automation
        </button>
      </div>
      {growth && target && (
        <div>
          Current target · <Estimate target={target} />
        </div>
      )}
      {growth && <p className="hint">{promotion}</p>}
      <p className="hint">
        Stopping restores control for any active test and removes authorization. Completed rollouts
        stay in place. Automatic decisions wait during quiet hours or while Helm or the Mac is
        offline.
      </p>
      {error && (
        <p className="note problem" role="alert">
          {error}
        </p>
      )}
      {history.length > 0 && (
        <More title="Experiment history">
          {history.map((entry) => (
            <article className="outcome-history" key={entry.flag + entry.at}>
              <p>
                <strong>{entry.flag}</strong> ·{' '}
                {experimentLabels[entry.target?.metric ?? 'activation']} · {entry.decision} ·{' '}
                {new Date(entry.at).toLocaleString()}
                {entry.task !== undefined && (
                  <>
                    {' · '}
                    <a href={to(name, { on: 'task', id: entry.task })}>Task {entry.task}</a>
                  </>
                )}
              </p>
              {entry.reason && <p className="hint">{entry.reason}</p>}
              <ArmValues sample={entry} />
            </article>
          ))}
        </More>
      )}
    </>
  );
}

function Experiment({
  name,
  run,
  reading,
  result,
  automation,
  settings,
}: Controls & {
  reading: Reading;
  result: Outcomes['experiment'];
  automation: Outcomes['automation'];
  settings: boolean;
}) {
  const { config, data } = reading;
  if (config.source !== 'posthog' || data.source !== 'posthog') return null;
  const plan = config.experiment;
  if (!plan && !settings && !automation) return null;
  const sample = data.experiment;
  return (
    <div>
      <h3>{automation ? 'Automatic PostHog experiments' : 'PostHog experiment'}</h3>
      {automation ? (
        <Automation {...{ name, run, automation }} />
      ) : (
        !plan && <Authorize key={name} {...{ name, run }} />
      )}
      <p className="hint">
        GritShip compares the selected metric and error rates within 24 hours of first exposure.{' '}
        {!automation &&
          'Manual tracking leaves the feature flag unchanged and continues until you stop tracking.'}
      </p>
      {plan ? (
        <>
          <p>
            {experimentLabels[plan.metric ?? 'activation']} · {plan.flag} · {plan.days} days from{' '}
            {plan.start} UTC · Minimum {plan.minimum.toLocaleString()} per arm
          </p>
          {plan.startedAt !== undefined && (
            <p className="hint">
              Earliest decision after the last 24-hour follow-up ·{' '}
              {new Date((plan.startedAt + (plan.days + 1) * 86400) * 1000)
                .toISOString()
                .slice(0, 16)
                .replace('T', ' ')}{' '}
              UTC. Safety checks can stop the test earlier.
            </p>
          )}
          {sample && <ArmValues sample={sample} plan={plan} />}
          {fresh(reading) && result ? (
            <p>
              <Badge tone={result.decision === 'hold' ? 'amber' : 'blue'}>{result.decision}</Badge>{' '}
              {result.reason}
            </p>
          ) : (
            <p className="hint">Waiting for fresh experiment results.</p>
          )}
          {settings && !automation && (
            <div className="row">
              <button className="button" onClick={() => run((api) => api.experiment(name, null))}>
                Stop tracking
              </button>
            </div>
          )}
        </>
      ) : (
        !automation && (
          <More title="Track an existing feature flag">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                const metric: ExperimentMetric =
                  field(form, 'metric') === 'conversion' ? 'conversion' : 'activation';
                const plan = {
                  metric,
                  flag: field(form, 'flag'),
                  control: field(form, 'control'),
                  variant: field(form, 'variant'),
                  start: field(form, 'start'),
                  days: Number(field(form, 'days')),
                  minimum: Number(field(form, 'minimum')),
                };
                if (plan.control === plan.variant) {
                  const input =
                    event.currentTarget.querySelector<HTMLInputElement>('input[name=variant]')!;
                  input.setCustomValidity('Use different control and variant keys.');
                  input.reportValidity();
                  input.setCustomValidity('');
                  return;
                }
                run((api) => api.experiment(name, plan));
              }}
            >
              <div className="outcome-fields">
                <label>
                  Experiment metric
                  <select name="metric" defaultValue="activation">
                    <option value="activation">Activation</option>
                    <option value="conversion">Signup</option>
                  </select>
                </label>
                <label>
                  Flag key
                  <input name="flag" pattern="[a-zA-Z0-9_.\-]{1,100}" required />
                </label>
                <label>
                  Control key
                  <input
                    name="control"
                    pattern="[a-zA-Z0-9_.\-]{1,100}"
                    defaultValue="control"
                    required
                  />
                </label>
                <label>
                  Variant key
                  <input
                    name="variant"
                    pattern="[a-zA-Z0-9_.\-]{1,100}"
                    defaultValue="test"
                    required
                  />
                </label>
                <label>
                  Start (UTC)
                  <input type="date" name="start" required min={today()} defaultValue={today()} />
                </label>
                <label>
                  Days
                  <input type="number" name="days" min={1} max={90} defaultValue={7} required />
                </label>
                <label>
                  Minimum per arm
                  <input
                    type="number"
                    name="minimum"
                    min={100}
                    max={1000000}
                    defaultValue={100}
                    required
                  />
                </label>
              </div>
              <div className="row">
                <button className="button">Track experiment</button>
              </div>
            </form>
          </More>
        )
      )}
    </div>
  );
}

function Service({
  name,
  run,
  reading,
  settings,
  currency,
  managed,
}: Controls & { reading: Reading; settings: boolean; currency: string; managed: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const { config, checked, failed, stale } = reading;
  const { source } = config;
  return (
    <div>
      <div className="outcome-line">
        <h3>
          {providers[source]}{' '}
          {failed ? (
            <Badge tone="amber">Refresh failed</Badge>
          ) : stale ? (
            <Badge tone="amber">Out of date</Badge>
          ) : null}
        </h3>
        {settings && (
          <div className="row">
            <button className="button" onClick={() => run((api) => api.refresh(name, source))}>
              Refresh now
            </button>
            {!managed && (
              <button className="button" onClick={() => setConfirm(!confirm)}>
                {confirm ? 'Cancel' : 'Disconnect'}
              </button>
            )}
          </div>
        )}
      </div>
      <p className="hint">
        {source === 'sentry'
          ? 'All environments · Last 24 hours vs. prior 24 hours · Hourly'
          : source === 'stripe'
            ? '30-day churn and net revenue · Daily'
            : '7-day UTC cohorts · Return on days 8–14 · Daily'}{' '}
        · Checked {new Date(checked).toLocaleString()}
      </p>
      {!managed && confirm && (
        <div className="row">
          <p>
            Disconnect {providers[source]}? This removes its saved credential and any goal or
            experiment for this service. Revoke access separately in {providers[source]}.
          </p>
          <button className="button" onClick={() => run((api) => api.disconnect(name, source))}>
            Remove connection
          </button>
        </div>
      )}
      {!settings && (
        <dl className="outcome-values">
          {measures(reading).map(({ metric, value, previous, detail }) => (
            <div key={metric}>
              <dt>{labels[metric]}</dt>
              <dd>{format(metric, value, currency)}</dd>
              <dd>
                {detail}
                {previous !== undefined && (
                  <>
                    {detail ? ' · ' : ''}Previously {format(metric, previous, currency)}
                  </>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

export function OutcomeContent({
  preferred,
  name,
  settings,
  report,
  run,
}: Controls & { settings: boolean; report: Outcomes; preferred?: Source | undefined }) {
  const { readings, goal, findings, opportunities } = report;
  const available = (Object.keys(providers) as Source[]).filter(
    (source) => !readings.some((r) => r.config.source === source),
  );
  const selected = preferred && available.includes(preferred);
  if (selected) available.sort((a, b) => Number(b === preferred) - Number(a === preferred));
  const choices = readings
    .filter(fresh)
    .flatMap(measures)
    .filter((m) => m.value !== null);
  const current = choices.find((m) => m.metric === goal?.metric)?.value;
  const stripe = readings.find((r) => r.config.source === 'stripe')?.config;
  const currency = stripe?.source === 'stripe' ? stripe.currency.toUpperCase() : '';
  const posthog = readings.find((r) => r.config.source === 'posthog');
  const reached =
    goal &&
    current != null &&
    (lower(goal.metric) ? current <= goal.target : current >= goal.target);
  return (
    <>
      {!settings && readings.length > 0 && (
        <p className="hint">Observed metrics · Changes alone do not establish cause.</p>
      )}
      {goal && (
        <div>
          <div className="outcome-line">
            <h3>{labels[goal.metric]} goal</h3>
            {settings && (
              <button className="button" onClick={() => run((api) => api.goal(name, null))}>
                Clear goal
              </button>
            )}
          </div>
          <p>
            {lower(goal.metric) ? 'At most' : 'At least'}{' '}
            <strong>{format(goal.metric, goal.target, currency)}</strong> by {goal.deadline} UTC
          </p>
          <p className="hint">
            Baseline {format(goal.metric, goal.baseline, currency)} ·{' '}
            {current == null ? (
              'Waiting for fresh data'
            ) : (
              <>
                Now {format(goal.metric, current, currency)} ·{' '}
                {reached
                  ? 'Target reached'
                  : goal.deadline < today()
                    ? 'Deadline passed'
                    : format(goal.metric, Math.abs(goal.target - current), currency).replace(
                        /%$/,
                        ' percentage points',
                      ) + ' to go'}
              </>
            )}
          </p>
          {current != null && (
            <progress
              aria-label="Goal progress"
              max={1}
              value={
                reached
                  ? 1
                  : (
                        lower(goal.metric)
                          ? goal.target >= goal.baseline
                          : goal.target <= goal.baseline
                      )
                    ? 0
                    : Math.max(
                        0,
                        Math.min(1, (current - goal.baseline) / (goal.target - goal.baseline)),
                      )
              }
            />
          )}
        </div>
      )}
      {readings.map((reading) => (
        <Service
          managed={reading.config.source === 'posthog' && !!report.automation}
          key={reading.config.source}
          {...{ name, run, reading, settings, currency }}
        />
      ))}
      {settings && available.length > 0 && (
        <details className="shut" open={!!selected}>
          <summary>Optional · Measure activation, revenue or errors</summary>
          <p className="hint">
            Choose only what you need. Connecting starts monitoring daily, or hourly for Sentry and
            managed experiments. Radar receives numeric signals only for metrics, never raw events.
            Managed experiments also share flag keys and decisions. Disconnect before replacing a
            service.
          </p>
          <Connect key={available.join()} {...{ name, run, available }} />
        </details>
      )}
      {settings && !goal && readings.length > 0 && (
        <div>
          <h3>Project goal</h3>
          {choices.length ? (
            <GoalEditor
              key={choices.map((m) => m.metric).join()}
              {...{ name, run, choices, currency }}
            />
          ) : (
            <p className="hint">Refresh a service with measurable activity to set a goal.</p>
          )}
        </div>
      )}
      {posthog && fresh(posthog) && !!opportunities?.length && (
        <div>
          <h3>Experiment opportunities</h3>
          <p className="hint">
            Ranked by PostHog drops and missed goals. Minimum samples assume a lift of 5 percentage
            points (pp) over 14–42 days.
          </p>
          <ol>
            {opportunities.map((target) => (
              <li key={target.metric}>
                <Estimate target={target} />
              </li>
            ))}
          </ol>
        </div>
      )}
      {posthog && (
        <Experiment
          {...{ name, run, settings }}
          reading={posthog}
          result={report.experiment}
          automation={report.automation}
        />
      )}
      {!settings && findings.length > 0 && (
        <div>
          <h3>Findings</h3>
          {findings.map((f) => (
            <article key={f.key}>
              <div className="outcome-line">
                <strong>{f.title}</strong>
                {f.task !== undefined && (
                  <a href={to(name, { on: 'task', id: f.task })}>Task {f.task}</a>
                )}
              </div>
              <p className="hint">{f.detail}</p>
              {f.baseline !== undefined && (
                <p>
                  Baseline {format(f.metric, f.baseline, currency)} · After{' '}
                  {f.event ? f.event + ' ' : ''}
                  {f.after === undefined ? 'pending' : format(f.metric, f.after, currency)}
                </p>
              )}
            </article>
          ))}
        </div>
      )}
    </>
  );
}

export function OutcomesPanel({
  name,
  settings = false,
  preferred,
}: {
  name: string;
  settings?: boolean;
  preferred?: Source | undefined;
}) {
  const [report, setReport] = useState<Outcomes | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (busy) return;
    let live = true;
    async function read() {
      try {
        const next = await window.gritship.outcomes.known(name);
        if (live) {
          setReport(next);
          setUnavailable(false);
        }
      } catch {
        if (live) setUnavailable(true);
      }
    }
    void read();
    const stop = looking(() => void read());
    return () => {
      live = false;
      stop();
    };
  }, [name, busy]);
  const run: Run = async (work) => {
    setBusy(true);
    setError(null);
    try {
      const next = await work(window.gritship.outcomes);
      setReport(next);
      setError(next.error);
    } catch {
      setError('Could not update product outcomes. Check the settings and try again.');
    } finally {
      setBusy(false);
    }
  };
  if (!settings && !report?.readings.length) return null;
  return (
    <Panel
      title="Product outcomes"
      right={!settings && <a href={to(name, { on: 'settings', tab: 'metrics' })}>Settings</a>}
    >
      <div className="body">
        {unavailable && (
          <p className="note problem" role="alert">
            Could not read outcomes. Retrying…
          </p>
        )}
        {busy && (
          <p role="status" className="hint">
            Updating…
          </p>
        )}
        {(error || report?.error) && (
          <p role="alert" className="note problem">
            {error || report?.error}
          </p>
        )}
        <fieldset disabled={busy || !report || unavailable} className="outcomes">
          <OutcomeContent
            preferred={preferred}
            name={name}
            settings={settings}
            run={run}
            report={report ?? { goal: null, findings: [], readings: [], error: null }}
          />
        </fieldset>
      </div>
    </Panel>
  );
}
