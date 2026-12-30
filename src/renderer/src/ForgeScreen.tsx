import type { ReactNode } from 'react';
import type { Task } from '../../shared/board';
import type { Line } from './beaconing';
import { changes, pushes, standing, week } from './counting';
import type { Screen } from './desk';
import { refusal } from './forging';
import { Launch } from './Launch';
import { Give } from './Lead';
import { Now } from './Now';
import { Badge, Columns, Head, Panel, Rows, Said, Stats, Two, type Stat } from './Parts';
import { workerOf } from './planning';
import { to } from './route';
import { passed, stopped } from './running';
import { goes, spare } from './steering';

/** How many changes show here. The screen of the changes has all of them. */
const FIRST = 5;

/** The agent that changes the code: its latest changes, and what it does by itself. */
export function ForgeScreen({ desk, state }: Screen) {
  const { facts, doing, said } = state;
  const { board, helm, forge, log, release } = facts;
  const { project, acts } = desk;
  const head = (
    <Head
      title="Forge"
      dot="forge"
      sub="Changes the code for one code task on a branch of its own. GritShip then runs the checks."
    />
  );
  if (!project.repo) {
    return (
      <>
        {head}
        <p className="note">{refusal('repo', null)}</p>
      </>
    );
  }

  const tasks = board?.tasks ?? [];
  const faults = [
    // This is why the board, Helm and Forge are not known, or how a run of Radar failed.
    board ? null : said.radar,
    said.log,
    // A turn of the switch says nothing when it worked. Words about a look belong to Helm's screen.
    said.helm?.problem ? said.helm.text : null,
  ].flatMap((text): Line[] => (text ? [{ text, problem: true }] : []));

  const at = tasks.find(({ id }) => id === forge.task);
  // Beacon has a screen of its own for what it changed.
  const its = tasks.filter(({ forged }) => forged?.worker !== 'beacon');
  const made = changes(its).filter((one) => one !== at);
  const pushed = pushes(its, log?.filter(({ who }) => who !== 'beacon') ?? null);
  const list: Task[] = [...(at ? [at] : []), ...made].slice(0, FIRST);
  const checks = (task: Task): ReactNode => {
    if (task === at) return <Badge tone="violet">Running</Badge>;
    const [text, wrong] = passed(task.forged?.ok ? task.forged.checks : undefined);
    return wrong ? <Badge tone="amber">{text}</Badge> : text;
  };
  const pull = ({ forged }: Task) =>
    forged?.ok && forged.opened?.ok ? forged.opened.number : null;

  // Only code tasks count here, also the ones that stopped without a change. The screen of the changes
  // counts the content tasks of Beacon too, and no task without a change.
  const halted = tasks.filter(
    (task) =>
      workerOf(task) === 'forge' &&
      ['check', 'release', 'stopped'].includes(standing(task, facts)?.kind ?? ''),
  );
  const numbers: Stat[] =
    board && helm
      ? [
          {
            name: 'Working on',
            value: forge.task === null ? 'Nothing' : `Task ${forge.task}`,
            words: goes(forge.step),
          },
          {
            name: 'Tasks from Helm today',
            value: helm.forge.today,
            words: spare(helm, helm.forge.on),
          },
          // Without the log nobody can say how many it was.
          ...(log
            ? [
                {
                  name: 'Pushed this week',
                  value: week(pushed).length,
                  words: 'Since Monday',
                },
              ]
            : []),
          { name: 'Stopped', value: halted.length, words: stopped(halted) },
        ]
      : [];

  const latest = board && (
    <Panel title="Latest changes">
      {list.length > 0 ? (
        <>
          <Rows
            head={['Change', 'Checks', 'Pull request']}
            cols="minmax(0, 1fr) 144px 88px"
            items={list.map((task) => ({
              key: task.id,
              href: to(project.name, { on: 'task', id: task.id }),
              cells: [<Two title={task.title} sub={`Task ${task.id}`} />, checks(task), pull(task)],
            }))}
          />
          <a className="foot" href={to(project.name, { on: 'changes' })}>
            Show all changes
          </a>
        </>
      ) : (
        <p className="body note">Forge has changed nothing in this project yet.</p>
      )}
    </Panel>
  );

  return (
    <>
      {head}
      <Now state={state} only="forge" />
      <Said line={faults} />
      {numbers.length > 0 && <Stats items={numbers} />}
      <Columns
        ratio={[2, 1]}
        wide={latest}
        side={
          release && (
            <Panel title="What Forge does by itself">
              {helm && (
                <Give
                  helm={helm}
                  release={release}
                  doing={doing.helm ?? null}
                  smith={forge}
                  tasks={tasks}
                  give={(on) => acts.turn('give', on)}
                />
              )}
              {helm?.one ? (
                <p className="body">Automatic releases are off for this investigation.</p>
              ) : (
                <Launch
                  viaPull={helm?.sentinel?.requirePull}
                  // A new saved address is a new start for what the field shows.
                  key={release.url ?? ''}
                  release={release}
                  doing={doing.release === true}
                  said={said.release ?? null}
                  turn={acts.release}
                  saving={doing.script === true}
                  unnamed={said.script ?? null}
                  choose={acts.script}
                  settings={to(project.name, { on: 'settings' })}
                />
              )}
              <a className="foot" href={to(project.name, { on: 'pulls' })}>
                Manage PR routing and reviews with Sentinel
              </a>
            </Panel>
          )
        }
      />
    </>
  );
}
