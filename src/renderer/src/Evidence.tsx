import type { CriterionReview, Task } from '../../shared/board';
import { verified } from '../../shared/initiative';
import { daysAfter, verificationPlan, objective } from '../../shared/purpose';
import type { Strategy } from '../../shared/strategy';
import { deliveryOf, demonstrated } from '../../shared/verification';

export function Criteria({ rows }: { rows?: CriterionReview[] }) {
  if (!rows?.length) return null;
  return (
    <details className="shut" open={rows.some((r) => r.status !== 'supported')}>
      <summary>
        Reviewer assessment · {rows.filter((r) => r.status === 'supported').length} of {rows.length}{' '}
        supported
      </summary>
      <ol className="found">
        {rows.map(({ criterion, status, evidence }, i) => (
          <li key={i}>
            <strong>{criterion}</strong> · {status}
            <p>{evidence}</p>
          </li>
        ))}
      </ol>
      <p className="hint">These are the reviewer’s conclusions. Check results appear separately.</p>
    </details>
  );
}

export function Evidence({ task, strategy }: { task: Task; strategy?: Strategy }) {
  const aim = objective(task);
  const proof = demonstrated(task);
  const end = verified(task);
  const observed = strategy?.observations?.find((row) => row.task === task.id);
  const experiment = strategy?.lessons.find(
    (row) =>
      row.task === task.id &&
      ['winner', 'loser', 'inconclusive', 'hold', 'stopped'].includes(row.result),
  );
  const f = task.forged;
  return (
    <div className="note">
      <p>
        <strong>Objective · {aim}</strong> · {verificationPlan(task)}
      </p>
      {f?.ok && (
        <>
          <p>
            {end === 'deployed'
              ? 'Deployment confirmed'
              : end === 'merged'
                ? 'Merged · deployment unconfirmed'
                : f.released?.ok && f.released.undo?.ok
                  ? 'Release rolled back'
                  : deliveryOf(task) === 'direct'
                    ? 'Pushed to the default branch · deployment unconfirmed'
                    : 'Delivery unverified'}
          </p>
          <p>{proof ?? 'No passing workflow, defect reproduction or live script recorded.'}</p>
        </>
      )}
      {observed && (
        <p>
          <strong>Outcome follow-up</strong> · {observed.title} ·{' '}
          {observed.after === undefined ? (
            'Waiting for a reading at least ' +
            daysAfter[observed.metric] +
            (daysAfter[observed.metric] === 1 ? ' day' : ' days') +
            ' after the merge or release.'
          ) : (
            <>
              Baseline {observed.baseline} → {observed.after}. Other changes may have affected this
              result.
            </>
          )}
        </p>
      )}
      {experiment && (
        <p>
          <strong>Experiment · {experiment.result}</strong> · {experiment.detail}
        </p>
      )}
    </div>
  );
}
