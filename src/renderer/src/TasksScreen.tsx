import type { Task } from '../../shared/board';
import { standing, waitsForYou } from './counting';
import type { Screen } from './desk';
import { By, Head, Panel, Rows, Said, Tabs, Two } from './Parts';
import { bare, filer, load, paragraphs, rank, refused, split, tally } from './planning';
import { TASKS, to } from './route';
import { Standing } from './Standing';
import './tasks.css';

const TABS = { open: 'Open', waiting: 'Waiting for you', closed: 'Closed' };

/** The tasks of a project. `tab` is the view that is open. */
export function TasksScreen({ desk, state, tab }: Screen & { tab: (typeof TASKS)[number] }) {
  const { name } = desk.project;
  const { facts, said } = state;
  const { board } = facts;
  const tasks = board?.tasks ?? [];
  const { open, closed } = split(tasks);
  // What waits for the user comes first, and then what Forge works on. Only the first rows show.
  const place = (task: Task) => {
    const stands = standing(task, facts);
    return !stands ? 2 : stands.kind === 'works' ? 1 : 0;
  };
  const shown = {
    open: open.sort((a, b) => place(a) - place(b)),
    waiting: waitsForYou(facts),
    closed,
  }[tab];
  const why = [said.task && refused(said.task, null), board ? undefined : said.radar];

  return (
    <>
      <Head title="Tasks" sub={board ? load(open.length, board.limits.open) : undefined}>
        <a className="button primary" href={to(name, { on: 'new-task' })}>
          Add task
        </a>
      </Head>
      <Said line={why.flatMap((text) => (text ? [{ text, problem: true }] : []))} />
      <Tabs
        items={TASKS.map((one) => ({
          text: TABS[one],
          href: to(name, { on: 'tasks', tab: one }),
          on: one === tab,
        }))}
      />
      {tab === 'closed' && closed.length > 0 && <p className="note">{tally(closed.length)}</p>}
      {board && (
        <Panel label={TABS[tab]}>
          {shown.length > 0 ? (
            <Rows
              // Each view begins with its first rows.
              key={tab}
              cols="28px minmax(0, 1fr) 140px 110px 150px"
              narrow={{ cols: '28px minmax(0, 1fr) 150px', hide: [2, 3] }}
              head={['', 'Task', 'Priority', 'From', 'State']}
              items={shown.map((task) => ({
                key: task.id,
                href: to(name, { on: 'task', id: task.id }),
                cells: [
                  <span key="id" className="about">
                    {task.id}
                  </span>,
                  <Two key="task" title={task.title} sub={paragraphs(task.todo || task.why)[0]} />,
                  rank(task.priority),
                  <By key="from" who={filer(task, tasks)} />,
                  <Standing key="state" task={task} facts={facts} />,
                ],
              }))}
            />
          ) : (
            <p className="body note">{bare(tab)}</p>
          )}
        </Panel>
      )}
    </>
  );
}
