import type { ReactNode } from 'react';
import type { Task } from '../../shared/board';
import { projectType } from '../../shared/product';
import { automatic } from '../../shared/autonomy';
import { EditorialPanel } from './EditorialPanel';
import { AgentScreen } from './AgentScreen';
import { halt, offer, told, type Line, type Now } from './beaconing';
import { changes } from './counting';
import { working, type Screen } from './desk';
import { Every, Give } from './Lead';
import { Badge, Panel, Rows, Two, type Stat } from './Parts';
import { PulsePanel } from './PulsePanel';
import { blocked } from './reading';
import { to } from './route';
import { listed, nextOf, parted, passed } from './running';
import { goes } from './steering';
import { when } from './telling';

const FIRST = 5;

/** The agent that finds search improvements and proposes new pages: its runs, its switch, and the button that has it run. */
export function BeaconScreen({ desk, state, ai }: Screen) {
  const { facts, doing, said } = state;
  const { board, helm, beacon } = facts;
  const { project, acts } = desk;
  const profile = facts.profile?.found;
  const publishing = !!project.repo && projectType(profile) === 'publishing';
  const works = working(state);
  const now: Now | null = board &&
    beacon && {
      project,
      ai,
      board,
      last: beacon.last,
      topics: beacon.topics,
      research: publishing && !!profile?.research,
      automaticSEO: !!project.repo && !!helm?.autonomy && automatic(helm.autonomy, 'seo'),
      full: !!project.repo && helm?.autonomy?.mode === 'full',
      limits: beacon.limits,
      atWork: works.beacon,
      radar: works.radar,
      signal: works.signal,
      own: works.own[0]?.name ?? null,
      reading: works.reading,
      fault: said.beacon ?? null,
    };
  const stop = now && halt(now);
  const faults = [
    now ? null : said.beacon,
    // A turn of the switch says nothing when it worked. Words about a look belong to Helm's screen.
    said.helm?.problem ? said.helm.text : null,
  ].flatMap((text): Line[] => (text ? [{ text, problem: true }] : []));
  const { open, more } = now
    ? parted(told(now), { ran: now.last !== null, atWork: now.atWork, stop })
    : { open: [], more: [] };

  const last = beacon?.last;
  const topics = beacon?.topics;
  // A look for new pages belongs to the last run when it came after the check of that run.
  const pages = last?.ok && topics?.ok && topics.at >= last.at ? topics.added : 0;
  const tasks = board?.tasks ?? [];
  const theirs = tasks.filter(({ agent, closed }) => agent === 'growth' && !closed);
  const work = beacon?.work ?? null;
  const workingTask = work?.task != null ? tasks.find(({ id }) => id === work.task) : undefined;
  const made = changes(tasks).filter(
    (one) => one !== workingTask && one.forged.worker === 'beacon',
  );
  const contentList: Task[] = [...(workingTask ? [workingTask] : []), ...made].slice(0, FIRST);
  const checks = (task: Task): ReactNode => {
    if (task === workingTask) return <Badge tone="violet">Running</Badge>;
    const [text, wrong] = passed(task.forged?.ok ? task.forged.checks : undefined);
    return wrong ? <Badge tone="amber">{text}</Badge> : text;
  };
  const pull = ({ forged }: Task) =>
    forged?.ok && forged.opened?.ok ? forged.opened.number : null;

  const numbers: Stat[] = now
    ? [
        ...(work?.task != null
          ? [
              {
                name: 'Working on',
                value: `Task ${work.task}`,
                words: goes(work.step, 'beacon'),
              },
            ]
          : []),
        {
          name: 'Last run',
          value: last ? when(last.at) : 'Never',
          words: helm ? nextOf(helm) : '',
        },
        {
          name: 'Tasks added',
          value: last?.ok ? last.added + pages : 0,
          words: !last ? 'It has not run yet' : last.ok ? 'In its last run' : 'Its last run failed',
        },
        {
          name: 'Open tasks from Beacon',
          value: theirs.length,
          words: listed(theirs.map(({ id }) => id)),
        },
      ]
    : [];

  /** What both switches are told. */
  const given = { release: project.repo ? facts.release : null, doing: doing.helm ?? null };

  return (
    <AgentScreen
      desk={desk}
      state={state}
      who="beacon"
      name="Beacon"
      sub={
        publishing
          ? 'Reviews the archive, checks search visibility and edits articles.'
          : 'Checks search visibility, suggests new pages and edits content.'
      }
      numbers={numbers}
      beforeFirstRun={!!now && !last && !now.atWork && !stop}
      said={[...open, ...faults]}
      more={more}
      below={
        <>
          {publishing && (
            <EditorialPanel name={project.name} key={'archive-' + project.name} last={last?.at} />
          )}
          <PulsePanel name={project.name} key={project.name} tasks={tasks} />
          {contentList.length > 0 && (
            <Panel title="Latest content changes">
              <Rows
                head={['Change', 'Checks', 'Pull request']}
                cols="minmax(0, 1fr) 144px 88px"
                items={contentList.map((task) => ({
                  key: task.id,
                  href: to(project.name, { on: 'task', id: task.id }),
                  cells: [
                    <Two key="change" title={task.title} sub={`Task ${task.id}`} />,
                    checks(task),
                    pull(task),
                  ],
                }))}
              />
              <a className="foot" href={to(project.name, { on: 'changes' })}>
                Show all changes
              </a>
            </Panel>
          )}
        </>
      }
      action={
        <button
          type="button"
          className="button primary"
          disabled={!now || now.atWork || stop !== null}
          onClick={acts.beacon}
        >
          {offer(works.beacon)}
        </button>
      }
      switches={
        helm && (
          <>
            <Every
              which="beacon"
              {...given}
              helm={helm}
              works={{ atWork: works.beacon, stop: blocked(project, ai) }}
              run={acts.turn}
            />
            {helm.beacon.on && (
              <Give
                worker="beacon"
                {...given}
                helm={helm}
                smith={beacon?.work ?? { task: null, step: null }}
                tasks={facts.board?.tasks ?? []}
                give={(on) => acts.turn('content', on)}
              />
            )}
          </>
        )
      }
    />
  );
}
