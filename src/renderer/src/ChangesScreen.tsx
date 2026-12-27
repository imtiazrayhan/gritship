import type { ReactNode } from 'react';
import type { Forge } from '../../shared/forge';
import type { Release } from '../../shared/release';
import {
  changes,
  pushes,
  standing,
  steps,
  week,
  type ChangedTask,
  type Stage,
  type Standing,
} from './counting';
import type { Screen } from './desk';
import { refusal } from './forging';
import './overview.css';
import { Badge, Head, Panel, Rows, Said, Stats, Two } from './Parts';
import { to } from './route';
import { faults, landing, rests } from './surveying';
import { when } from './telling';

/** One step of a change in its column. `text` says more than the step does where the column has room. */
function At({ stage, text = stage.text }: { stage: Stage; text?: string }) {
  if (stage.state === 'now') return <Badge tone="violet">Running</Badge>;
  if (stage.state === 'bad') return <Badge tone="amber">{text}</Badge>;
  // A step that did not come yet is no news.
  return stage.text === 'Not yet' ? null : text;
}

/** The files, the checks, the second reading, and the pull request or the release of a change. */
function way(
  task: ChangedTask,
  forge: Forge,
  release: Release | null,
  beaconWork?: Forge | null,
): ReactNode[] {
  const [change, checked, read, pulled, shipped] = steps(task, forge, release, beaconWork) as [
    Stage,
    Stage,
    Stage,
    Stage,
    Stage,
  ];
  const { checks, opened, released } = task.forged;
  const ran = checks?.ran ? checks.steps : [];
  const failed = ran.find(({ ok }) => !ok)?.name;
  const out = shipped.state === 'now' || released?.ok;
  return [
    <At key="files" stage={change} />,
    <At
      key="checks"
      stage={checked}
      text={
        failed
          ? `${failed[0]?.toUpperCase()}${failed.slice(1)} failed`
          : ran.length
            ? `${ran.length} passed`
            : undefined
      }
    />,
    <At key="read" stage={read} />,
    out ? (
      <At
        key="out"
        stage={shipped}
        text={shipped.text === 'Failed' ? 'Release failed' : undefined}
      />
    ) : (
      <At key="pull" stage={pulled} text={opened?.ok ? String(opened.number) : undefined} />
    ),
  ];
}

/** The changes that Forge and Beacon made, and how far each one got. */
export function ChangesScreen({ desk, state }: Screen) {
  const { project } = desk;
  const { board, forge, beacon, log, release } = state.facts;
  const tasks = board?.tasks ?? [];
  const all = changes(tasks);
  const runningIds = [
    ...(forge.task !== null ? [forge.task] : []),
    ...(beacon?.work?.task != null && beacon.work.task !== forge.task ? [beacon.work.task] : []),
  ];
  const rest = (...kinds: Standing['kind'][]) =>
    all.flatMap((task) => {
      const stands = standing(task, state.facts);
      return stands && kinds.includes(stands.kind) ? [{ task, stands }] : [];
    });
  const waits = rest('change', 'question');
  const stopped = rest('check', 'release');
  const pushed = week(pushes(tasks, log));

  return (
    <>
      <Head title="Changes" sub="What Forge and Beacon changed, and how far each change got." />
      <Said line={faults(state, ['radar', 'log'])} />
      {board && project.repo && (
        <Stats
          items={[
            {
              name: 'Running',
              value: runningIds.length,
              words:
                runningIds.length === 0
                  ? 'Nothing now'
                  : runningIds.map((id) => `Task ${id}`).join(', '),
            },
            { name: 'Waiting for you', value: waits.length, words: rests(waits) },
            { name: 'Stopped', value: stopped.length, words: rests(stopped) },
            {
              name: 'Pushed this week',
              value: pushed.length,
              words: landing(pushed, tasks, log),
            },
          ]}
        />
      )}
      {board && (
        <Panel label="Changes">
          {all.length > 0 ? (
            typeof desk.acts?.pull === 'function' ? (
              <div
                className="list"
                style={
                  {
                    '--cols': 'minmax(0, 1fr) 76px 140px 130px 130px 90px',
                    '--narrow': 'minmax(0, 1fr) 140px 130px 90px',
                  } as React.CSSProperties
                }
              >
                <div className="names">
                  <span>Change</span>
                  <span className="wide">Files</span>
                  <span>Checks</span>
                  <span className="wide">Code review</span>
                  <span>Pull request</span>
                  <span>When</span>
                </div>
                <ul>
                  {all.map((task) => {
                    const pr = task.forged.opened?.ok ? task.forged.opened.number : null;
                    const [files, checks, read, prCell] = way(task, forge, release, beacon?.work);
                    return (
                      <li key={task.id} className="change-row-wrap">
                        <a className="line" href={to(project.name, { on: 'task', id: task.id })}>
                          <span>
                            <Two title={task.title} sub={`Task ${task.id}`} />
                          </span>
                          <span className="wide">{files}</span>
                          <span>{checks}</span>
                          <span className="wide">{read}</span>
                          <span>{prCell}</span>
                          <span className="about">{when(task.forged.at)}</span>
                          <span className="go" aria-hidden="true">
                            ›
                          </span>
                        </a>
                        {pr !== null && (
                          <button
                            type="button"
                            className="button quick-btn pr-btn"
                            onClick={() => desk.acts.pull(task.id)}
                          >
                            {`PR #${pr} ↗`}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              <Rows
                head={['Change', 'Files', 'Checks', 'Code review', 'Pull request', 'When']}
                cols="minmax(0, 1fr) 76px 140px 130px 130px 90px"
                narrow={{ cols: 'minmax(0, 1fr) 140px 130px 90px', hide: [1, 3] }}
                items={all.map((task) => ({
                  key: task.id,
                  href: to(project.name, { on: 'task', id: task.id }),
                  cells: [
                    <Two key="task" title={task.title} sub={`Task ${task.id}`} />,
                    ...way(task, forge, release, beacon?.work),
                    <span key="when" className="about">
                      {when(task.forged.at)}
                    </span>,
                  ],
                }))}
              />
            )
          ) : (
            <p className="body note">
              {project.repo ? 'No change has been made yet.' : refusal('repo', null)}
            </p>
          )}
        </Panel>
      )}
    </>
  );
}
