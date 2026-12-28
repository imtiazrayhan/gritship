import type { Task } from '../../shared/board';
import type { Profile } from '../../shared/profile';
import type { Strategy } from '../../shared/strategy';
import { More, Panel, Switch } from './Parts';
import { to } from './route';
import './strategy.css';

const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const day = (value: string) => date.format(new Date(value));

export function StrategyPanel({
  name,
  strategy,
  profile,
  tasks,
  toggleBudget,
  locked,
}: {
  toggleBudget?: (on: boolean) => void;
  locked?: boolean;
  name: string;
  strategy: Strategy;
  profile?: Profile | null;
  tasks: Task[];
}) {
  const budget = strategy.budget;
  const first = budget?.on ? budget.discovery[0]?.name : strategy.lead;
  const board = new Map(tasks.map((task) => [task.id, task]));
  const insight = profile?.intelligence;
  const fields = [
    ['Product', profile?.about],
    ['Audience', profile?.audience],
    ['Core workflow', profile?.brief?.workflow],
    ['Features', profile?.brief?.features],
    ['Customer pain points', profile?.brief?.friction],
    ['Constraints', profile?.brief?.constraints],
    ['Decisions', profile?.brief?.decisions],
    ['Stage', insight?.stage],
    ['Value', insight?.value],
    ['Market', insight?.market],
    ['Advantage', insight?.advantage],
    ['Alternatives', insight?.alternatives],
    ['Evidence', insight?.evidence],
  ].filter(([, value]) => value);

  return (
    <Panel
      title="30-day plan"
      right={
        <span className="hint">
          {strategy.start} to {strategy.end} UTC
        </span>
      }
    >
      <div className="body strategy">
        <p>
          <strong>Focus · {strategy.focus}</strong> — {strategy.reason}
        </p>
        {first && (
          <p className="note">
            {first} goes first among discovery agents when enabled and due. Owner requests come
            first.
          </p>
        )}
        {strategy.warning && <p className="note problem">{strategy.warning}</p>}
        {budget && (
          <>
            {toggleBudget && (
              <Switch
                label="Weekly work budget"
                title="Weekly work budget"
                on={budget.on}
                locked={locked}
                turn={toggleBudget}
                words="Favor work below its target share. Turn off to use the plan’s usual priorities. This never raises a usage limit."
              />
            )}
            {budget.on && (
              <details className="shut">
                <summary>Allocation since {budget.start} · UTC</summary>
                <p className="hint">
                  Each task start counts once. Urgent fixes take precedence. Every tenth start
                  favors the oldest eligible task outside the focus at the same priority.
                </p>
                <p>
                  {budget.stage === 'unknown'
                    ? 'Using the default mix until the project stage is known.'
                    : 'Starting from the ' + budget.stage + ' mix.'}{' '}
                  {budget.moved} of 10 percentage points allocated for changes this week.
                </p>
                {budget.measured && (
                  <p className="hint">A current measurement favors {budget.measured}.</p>
                )}
                {budget.proven && (
                  <p className="hint">A recent experiment win favors {budget.proven}.</p>
                )}
                {budget.limited && (
                  <p className="hint">
                    The weekly limit keeps part of the previous allocation in place. Helm can adjust
                    again on Monday UTC.
                  </p>
                )}
                {budget.explore && <p className="note">The next task favors exploration.</p>}
                {[
                  { title: 'Task starts', rows: budget.tasks },
                  { title: 'Discovery runs', rows: budget.discovery },
                ].map(({ title, rows }) => {
                  const total = rows.reduce((sum, row) => sum + row.used, 0);
                  return (
                    <table key={title} className="allocation">
                      <thead>
                        <tr>
                          <th>{title}</th>
                          {rows === budget.tasks && <th>Start</th>}
                          <th>Target</th>
                          <th>Used</th>
                          <th>Share</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row) => (
                          <tr key={row.name}>
                            <th scope="row">{row.name}</th>
                            {rows === budget.tasks && <td>{row.baseline}%</td>}
                            <td>{row.target}%</td>
                            <td>{row.used}</td>
                            <td>{total ? Math.round((100 * row.used) / total) + '%' : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  );
                })}
                <p className="hint">
                  Discovery priorities adjust when a measured opportunity is available. These
                  targets guide the order of work. Unused capacity stays available to other eligible
                  work.
                </p>
              </details>
            )}
          </>
        )}
        {fields.length > 0 && (
          <details className="shut">
            <summary>Project profile</summary>
            <dl className="pairs">
              {fields.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </details>
        )}
        <More title="Objectives and weekly plan">
          <p className="hint">
            Helm plans locally without integrations. Timing and task counts are estimates. Your
            existing limits, quiet hours and approval settings still apply.
          </p>
          <ol className="strategy-priorities" aria-label="Objectives in priority order">
            {strategy.objectives.map(({ objective, count, action, measure }) => (
              <li key={objective}>
                <strong>{objective}</strong> · {count} {count === 1 ? 'task' : 'tasks'}
                <p>{action}</p>
                <p className="hint">Measure · {measure}</p>
              </li>
            ))}
          </ol>
          {strategy.weeks.map((week, index) => {
            const scheduled = week.tasks.flatMap(({ id, objective, why, assessment }) => {
              const task = board.get(id);
              return task
                ? [
                    <li key={id}>
                      <a href={to(name, { on: 'task', id })}>
                        #{id} {task.title}
                      </a>
                      <p className="hint">
                        {objective} · {why}
                      </p>
                      {assessment && <p className="hint">Estimate · {assessment}</p>}
                    </li>,
                  ]
                : [];
            });
            return (
              <details className="shut" key={week.start}>
                <summary>
                  Week {index + 1} · {day(week.start)} – {day(week.end)} · {week.aim}
                </summary>
                {scheduled.length ? (
                  <ul>{scheduled}</ul>
                ) : (
                  <p className="hint">No current board tasks for this week.</p>
                )}
              </details>
            );
          })}
        </More>
        {strategy.history?.some((row) => row.files.length) && (
          <details className="shut">
            <summary>Files changed in related work</summary>
            <ul>
              {strategy.history
                .filter((row) => row.files.length)
                .map((row) => (
                  <li key={row.id}>
                    <a href={to(name, { on: 'task', id: row.id })}>
                      #{row.id} · {row.workflow}
                    </a>
                    <p className="hint">{row.files.join(', ')}</p>
                  </li>
                ))}
            </ul>
          </details>
        )}
        {strategy.lessons.length > 0 && (
          <details className="shut">
            <summary>Lessons from past work · {strategy.lessons.length}</summary>
            <ul>
              {strategy.lessons.map(({ at, task, objective, result, detail }, index) => (
                <li key={index}>
                  <p className="hint">
                    <time dateTime={at}>{at.slice(0, 10)}</time> · {objective} · {result}
                    {task > 0 && ` · #${task}`}
                  </p>
                  {detail}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Panel>
  );
}
