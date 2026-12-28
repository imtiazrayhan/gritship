import { useState } from 'react';
import type { Task } from '../../shared/board';
import { initiativeOf, maxSteps, prerequisite, verified } from '../../shared/initiative';
import type { Desk } from './desk';
import { More, Panel } from './Parts';
import { to } from './route';

const rule =
  'Each step needs passing checks and a confirmed deployment or merge. Closing a task alone keeps later steps on hold. Each task keeps its own permissions.';

export function Initiative({
  task,
  tasks,
  desk,
  locked,
}: {
  task: Task;
  tasks: readonly Task[];
  desk: Desk;
  locked: boolean;
}) {
  const [title, setTitle] = useState('');
  const [acceptance, setAcceptance] = useState('');
  const [steps, setSteps] = useState([task.id]);
  const [unlink, setUnlink] = useState(false);
  const group = initiativeOf(tasks, task.id);
  const member = (id: number) => tasks.find((t) => t.id === id);
  if (group)
    return (
      <Panel title="Initiative">
        <div className="body">
          <strong>{group.title}</strong>
          <p>{group.acceptance}</p>
          <ol className="found">
            {group.steps.map((id) => {
              const step = member(id);
              if (!step) return null;
              const waiting = prerequisite(tasks, id);
              const status = waiting
                ? 'waiting for #' + waiting
                : (verified(step) ??
                  (step.closed || step.forged?.ok ? 'awaiting verification' : 'next step'));
              return (
                <li key={id}>
                  <a
                    aria-current={task.id === id ? 'step' : undefined}
                    href={to(desk.project.name, { on: 'task', id })}
                  >
                    #{id} {step.title}
                  </a>{' '}
                  · {status}
                </li>
              );
            })}
          </ol>
          {group.review && (
            <div className="note" role="status">
              <strong>
                Radar ·{' '}
                {
                  {
                    pending: 'Check queued',
                    incomplete: 'Check incomplete',
                    met: 'Shared goal met',
                    unmet: 'Shared goal unmet',
                  }[group.review.state]
                }
              </strong>
              {group.review.evidence && <p>{group.review.evidence}</p>}
              <p className="hint">Repository assessment · {group.review.at.slice(0, 10)}</p>
            </div>
          )}
          <p className="hint">{rule}</p>
          {task.initiative &&
            (unlink ? (
              <>
                <p className="note problem">
                  Unlinking lets Helm start any eligible step independently. The tasks and their
                  work stay on the board.
                </p>
                <div className="row">
                  <button
                    className="button"
                    type="button"
                    disabled={locked}
                    onClick={() => void desk.acts.editTask(task.id, { initiative: null })}
                  >
                    Unlink all steps
                  </button>
                  <button
                    className="button"
                    type="button"
                    disabled={locked}
                    onClick={() => setUnlink(false)}
                  >
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                className="button"
                disabled={locked}
                onClick={() => setUnlink(true)}
              >
                Unlink steps…
              </button>
            ))}
        </div>
      </Panel>
    );
  const eligible = (one: Task) =>
    !one.closed && !one.forged && !one.outside && !initiativeOf(tasks, one.id);
  if (!desk.project.repo || !eligible(task)) return null;
  const available = tasks.filter((t) => eligible(t) && !steps.includes(t.id));
  if (!available.length && steps.length === 1) return null;
  const valid =
    !!title.trim() &&
    !!acceptance.trim() &&
    steps.length >= 2 &&
    steps.every((id) => {
      const step = member(id);
      return step && eligible(step);
    });
  return (
    <Panel label="Coordinate tasks">
      <div className="body">
        <More title="Start an initiative">
          <form
            className="words"
            onSubmit={(event) => {
              event.preventDefault();
              if (valid && !locked)
                void desk.acts.editTask(task.id, { initiative: { title, acceptance, steps } });
            }}
          >
            <p className="hint">
              Link up to {maxSteps} open tasks in order. {rule}
            </p>
            <label htmlFor="initiative-title">Initiative name</label>
            <input
              id="initiative-title"
              value={title}
              disabled={locked}
              maxLength={120}
              onChange={(event) => setTitle(event.target.value)}
            />
            <label htmlFor="acceptance">Shared acceptance criteria</label>
            <textarea
              id="acceptance"
              rows={3}
              maxLength={1200}
              value={acceptance}
              disabled={locked}
              onChange={(event) => setAcceptance(event.target.value)}
            />
            <p className="hint">
              Agents and reviewers receive these criteria and the previous step’s title and changed
              filenames. Leave out private information.
            </p>
            <ol className="found">
              {steps.map((id) => (
                <li key={id}>
                  #{id} {member(id)?.title ?? 'Missing task'}{' '}
                  {id !== task.id && (
                    <button
                      type="button"
                      className="button"
                      disabled={locked}
                      aria-label={'Remove task #' + id}
                      onClick={() => setSteps(steps.filter((n) => n !== id))}
                    >
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ol>
            <label htmlFor="next-task">Add the next step</label>
            <select
              id="next-task"
              value=""
              disabled={locked || !available.length || steps.length >= maxSteps}
              onChange={(event) => {
                const id = Number(event.target.value);
                if (available.some((t) => t.id === id)) setSteps([...steps, id]);
              }}
            >
              <option value="">Choose an unstarted task</option>
              {available.map((t) => (
                <option key={t.id} value={t.id}>
                  #{t.id} {t.title}
                </option>
              ))}
            </select>
            <div className="row">
              <button type="submit" className="button primary" disabled={locked || !valid}>
                Link steps
              </button>
            </div>
          </form>
        </More>
      </div>
    </Panel>
  );
}
