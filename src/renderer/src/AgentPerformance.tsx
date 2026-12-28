import { lower } from '../../shared/purpose';
import type { Performance } from '../../shared/helm';
import type { Draft } from '../../shared/signal';
import type { Strategy } from '../../shared/strategy';
import { Panel } from './Parts';
import './strategy.css';

const rate = (n: number, total: number) =>
  total ? n + ' of ' + total + ' · ' + Math.round((100 * n) / total) + '%' : '—';

export function AgentPerformance({
  performance: p,
  strategy,
  drafts,
}: {
  performance?: Performance;
  strategy?: Strategy;
  drafts: readonly Draft[];
}) {
  const decided = drafts.filter((d) => d.closed);
  const sent = decided.filter((d) => d.closed?.as === 'sent');
  const links = sent.filter(
    ({ backlink: b }) =>
      b?.before.result === 'absent' &&
      ['present', 'absent'].includes((b.month ?? b.week)?.result ?? ''),
  );
  const observed = strategy?.observations?.filter((r) => r.after !== undefined) ?? [];
  const gains = observed.filter(({ metric, after, baseline }) =>
    lower(metric) ? after! < baseline : after! > baseline,
  );
  const experiments =
    strategy?.lessons.filter(
      (r) => r.result === 'winner' || r.result === 'loser' || r.result === 'inconclusive',
    ) ?? [];
  if (!p && !decided.length && !observed.length && !experiments.length) return null;
  const metrics = [
    ...(p
      ? [
          ['Proposals closed as done', rate(p.accepted, p.decided)],
          ['First checks passed', rate(p.passedFirst, p.firstChecks)],
          ['Verified completions', rate(p.landed, p.attempts)],
          ['Confirmed deployments', rate(p.deployed, p.landed)],
          ['Behavior checks passed', rate(p.demonstrated, p.landed)],
          ['Repeated failures', rate(p.repeated, p.attempts)],
          ['Rollbacks', rate(p.rollbacks, p.releases)],
          ['Owner comments per completion', p.landed ? (p.comments / p.landed).toFixed(1) : '—'],
        ]
      : []),
    ...(decided.length ? [['Signal drafts sent', rate(sent.length, decided.length)]] : []),
    ...(links.length
      ? [
          [
            'New links observed',
            rate(
              links.filter(({ backlink: b }) => (b?.month ?? b?.week)?.result === 'present').length,
              links.length,
            ),
          ],
        ]
      : []),
    ...(observed.length
      ? [['Metrics moving toward improvement', rate(gains.length, observed.length)]]
      : []),
    ...(experiments.length
      ? [
          [
            'Recent experiments won',
            rate(experiments.filter((row) => row.result === 'winner').length, experiments.length),
          ],
        ]
      : []),
  ];
  const { landed = 0, runs, tokens } = p?.weekly ?? {};
  return (
    <Panel title="Agent performance">
      <div className="body strategy">
        {p && (
          <p>
            <strong>{p.landed} verified</strong> of {p.attempts} attempted tasks · {p.deployed}{' '}
            deployments confirmed
          </p>
        )}
        <details className="shut">
          <summary>Results and owner involvement</summary>
          <dl className="pairs">
            {metrics.map(([term, value]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="hint">
            Counts use the current board. Closed proposals include automatic closures. First checks
            cover recorded initial drafts only. A verified completion requires passing checks and a
            merge or confirmed deployment. Behavior checks require a browser workflow, reproduced
            regression or live script. Owner comments count only on verified tasks.
          </p>
          <p className="hint">
            Repeated failures count tasks with at least two recorded failures or corrections.
            Rollbacks count affected tasks once. Changes in metrics and links can have other causes.
          </p>
        </details>
        {p && (
          <details className="shut">
            <summary>AI usage and model selection</summary>
            <p>
              Last 7 days · {landed} verified {landed === 1 ? 'completion' : 'completions'}
              {runs !== undefined ? ' · ' + runs + ' AI runs' : ''}
            </p>
            <p className="hint">
              {landed && tokens
                ? Math.round(tokens / landed).toLocaleString('en-US') +
                  ' reported tokens per verified completion across all project jobs, including cached input.'
                : 'A per-completion estimate needs both reported tokens and a verified completion in the same week.'}
            </p>
            {p.models.length > 0 && (
              <table className="allocation">
                <thead>
                  <tr>
                    <th>Agent and model</th>
                    <th>First drafts delivered cleanly</th>
                  </tr>
                </thead>
                <tbody>
                  {p.models.map((r) => (
                    <tr key={r.worker + r.model}>
                      <th scope="row">
                        {r.worker === 'forge' ? 'Forge' : 'Beacon'} · {r.model}
                      </th>
                      <td>{rate(r.clean, r.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="hint">
              For routine drafts, GritShip compares up to 30 recent results per model and agent in
              this project over 90 days. A model needs at least five results on both sides and a
              lead of 25 percentage points to move ahead. Usage limits still apply. Corrections and
              reviews keep their usual order.
            </p>
          </details>
        )}
      </div>
    </Panel>
  );
}
