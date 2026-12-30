import { useEffect, useState } from 'react';
import { confirmed } from '../../shared/deployment';
import { passed } from '../../shared/initiative';
import type { Task } from '../../shared/board';
import { Badge, Panel, Rows, Two } from './Parts';
import { ordered } from './planning';
import { to, type Measurement } from './route';

const providers = {
  search: ['Search Console', 'Compare weekly clicks and impressions for your site.'],
  posthog: ['PostHog', 'See how many people sign up, reach first use and return.'],
  stripe: ['Stripe', 'Follow collections, recurring revenue and cancellations.'],
  sentry: ['Sentry', 'Check whether reported errors fall after the release.'],
} as const;

function relevant(task: Task): Measurement | undefined {
  const words = task.title + ' ' + task.key;
  if (/\b(crash(?:es|ing)?|exceptions?|unhandled|500 errors?)\b/i.test(words)) return 'sentry';
  if (/\b(checkout|payments?|subscriptions?|billing|refunds?)\b/i.test(words)) return 'stripe';
  if (/\b(sign[ -]?ups?|registration|onboarding|activation|first[ -]use|retention)\b/i.test(words))
    return 'posthog';
  if (
    /\b(seo|sitemap|canonical|meta description|indexing|organic search)\b/i.test(words) ||
    task.kind === 'content'
  )
    return 'search';
}

export function progress(tasks: readonly Task[], now: number) {
  const opportunities: Task[] = [];
  let tested = 0,
    available = 0,
    revisions = 0,
    live = 0;
  let suggestion: { source: Measurement; id: number; at: string } | undefined;
  for (const task of tasks) {
    const f = task.forged;
    if (!f?.ok) {
      if (
        !task.closed &&
        !task.outside &&
        task.by !== 'you' &&
        (!task.agent || task.agent === 'growth') &&
        task.evidence?.trim()
      )
        opportunities.push(task);
      continue;
    }
    if (passed(f.checks) && f.checks?.ran && f.checks.steps.some((s) => s.name === 'test'))
      tested++;
    const r = f.released;
    if (r?.ok && r.test === 'held' && !r.undo) {
      available++;
      if (confirmed(r)) revisions++;
    }
    if (
      !r?.ok ||
      r.test !== 'held' ||
      r.undo ||
      !confirmed(r) ||
      ((r.trial || r.expectsTrial) && !passed(r.trial?.end))
    )
      continue;
    live++;
    const age = now - Date.parse(r.at);
    if (task.outside || task.closed?.as === 'unwanted' || !(age >= 0 && age < 14 * 86400000))
      continue;
    const source = relevant(task);
    if (source && (!suggestion || r.at > suggestion.at))
      suggestion = { source, id: task.id, at: r.at };
  }
  return {
    tested,
    live,
    available,
    revisions,
    opportunities: ordered(opportunities).slice(0, 3),
    suggestion,
  };
}

function Suggestion({ name, source, id }: { name: string; source: Measurement; id: number }) {
  const [show, setShow] = useState(false);
  const key = 'gritship.measure.' + encodeURIComponent(name) + '.' + source;
  useEffect(() => {
    let active = true;
    async function check() {
      try {
        const hidden = Number(window.localStorage.getItem(key));
        if (Date.now() < hidden) return;
        const missing =
          source === 'search'
            ? await window.gritship.pulse.known(name).then((r) => !r.error && !r.report)
            : await window.gritship.outcomes
                .known(name)
                .then((r) => !r.error && !r.readings.some((x) => x.config.source === source));
        if (active) setShow(missing);
      } catch {
        /* A failed read tells us nothing about an existing connection. */
      }
    }
    void check();
    return () => {
      active = false;
    };
  }, [name, source, key]);
  if (!show) return null;
  const [provider, why] = providers[source];
  return (
    <div className="body measure-next">
      <p className="note">
        Optional after shipping <a href={to(name, { on: 'task', id })}>task #{id}</a> · {why}
      </p>
      <div className="row">
        <a className="button" href={to(name, { on: 'settings', connect: source })}>
          Connect {provider}
        </a>
        <button
          className="button"
          onClick={() => {
            setShow(false);
            try {
              window.localStorage.setItem(key, String(Date.now() + 30 * 86400000));
            } catch {
              /* This view still stays dismissed. */
            }
          }}
        >
          Maybe later
        </button>
      </div>
    </div>
  );
}

export function ProjectProgress({ name, tasks }: { name: string; tasks: readonly Task[] }) {
  const { tested, available, revisions, opportunities, suggestion } = progress(tasks, Date.now());
  if (!tested && !available && !opportunities.length) return null;
  return (
    <Panel
      title="Project progress"
      right={<a href={to(name, { on: 'tasks', tab: 'open' })}>All tasks</a>}
    >
      {(tested > 0 || available > 0) && (
        <div className="body">
          <p className="note">
            <strong>Checks</strong> · {tested} {tested === 1 ? 'change' : 'changes'} passed tests ·{' '}
            {available} available · {revisions} {revisions === 1 ? 'revision' : 'revisions'}{' '}
            confirmed
          </p>
          {available > revisions && (
            <p className="note">
              To verify a version, return the full deployed commit in the{' '}
              <code>X-GritShip-Commit</code> header on the monitored HTTPS page.
            </p>
          )}
        </div>
      )}
      {opportunities.length > 0 && (
        <>
          <p className="body note">
            Prioritized opportunities · Impact on users is still an estimate.
          </p>
          <Rows
            first={3}
            cols="minmax(0, 1fr) auto"
            items={opportunities.map((task) => ({
              key: String(task.id),
              href: to(name, { on: 'task', id: task.id }),
              cells: [
                <Two key="what" title={task.title} sub={task.why || task.evidence} />,
                <Badge key="priority" tone={task.priority === 'p1' ? 'amber' : 'blue'}>
                  {task.priority.toUpperCase()}
                </Badge>,
              ],
            }))}
          />
        </>
      )}
      {suggestion && (
        <Suggestion key={name + suggestion.source + suggestion.at} name={name} {...suggestion} />
      )}
    </Panel>
  );
}
