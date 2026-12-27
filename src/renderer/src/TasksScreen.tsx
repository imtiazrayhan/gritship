import { useState, type FocusEvent, type PointerEvent } from 'react';
import type { Task } from '../../shared/board';
import { standing, waitsForYou } from './counting';
import type { Screen } from './desk';
import { By, Head, nameOf, Panel, Said, Tabs, Two } from './Parts';
import { bare, filer, kindOf, load, paragraphs, rank, refused, split, tally } from './planning';
import { TASKS, to } from './route';
import { Standing } from './Standing';
import './tasks.css';

const TABS = { open: 'Open', waiting: 'Waiting for you', closed: 'Closed' };
const INITIAL_ROWS = 20;

type QuickFilter = 'all' | 'p1' | 'auto' | 'content' | 'needs-you' | `from:${string}`;

/** Filters a task list by search query and quick filter chip. Pure so it is easy to test. */
export function filterTasks(
  list: readonly Task[],
  allTasks: readonly Task[],
  facts: Screen['state']['facts'],
  query: string,
  filter: QuickFilter,
): Task[] {
  const q = query.trim().toLowerCase();
  return list.filter((task) => {
    if (filter === 'p1' && task.priority !== 'p1') return false;
    if (filter === 'auto' && !task.auto) return false;
    if (filter === 'content' && kindOf(task) !== 'content') return false;
    if (filter === 'needs-you') {
      const s = standing(task, facts);
      if (!s || s.kind === 'works') return false;
    }
    if (filter.startsWith('from:')) {
      const target = filter.slice(5);
      const who = filer(task, allTasks);
      const label = who === 'you' ? 'You' : nameOf(who);
      if (label !== target) return false;
    }
    if (!q) return true;
    const who = filer(task, allTasks);
    const label = who === 'you' ? 'you' : nameOf(who).toLowerCase();
    return (
      String(task.id).includes(q) ||
      task.title.toLowerCase().includes(q) ||
      task.todo.toLowerCase().includes(q) ||
      task.why.toLowerCase().includes(q) ||
      label.includes(q)
    );
  });
}

/** The same tasks in the order that their numbers had. One that was not there then comes last. */
export function steady(list: readonly Task[], order: readonly number[]): Task[] {
  const places = new Map(order.map((id, n) => [id, n]));
  const place = ({ id }: Task) => places.get(id) ?? order.length;
  return [...list].sort((a, b) => place(a) - place(b));
}

/** The tasks of a project. `tab` is the view that is open. */
export function TasksScreen({ desk, state, tab }: Screen & { tab: (typeof TASKS)[number] }) {
  const { name } = desk.project;
  const { facts, doing, said } = state;
  const { board } = facts;
  const tasks = board?.tasks ?? [];
  const { open, closed } = split(tasks);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<QuickFilter>('all');
  const [showAll, setShowAll] = useState(false);
  // The numbers of the rows while the pointer or the focus is on them. An agent can change the order
  // at any time, and a press must not get another task than the one that the user aimed at.
  const [order, setOrder] = useState<readonly number[] | null>(null);

  // What waits for the user comes first, and then what Forge works on.
  const place = (task: Task) => {
    const stands = standing(task, facts);
    return !stands ? 2 : stands.kind === 'works' ? 1 : 0;
  };
  const sorted = {
    open: open.sort((a, b) => place(a) - place(b)),
    waiting: waitsForYou(facts),
    closed,
  }[tab];
  const base = order ? steady(sorted, order) : sorted;
  const hold = () => setOrder((now) => now ?? sorted.map(({ id }) => id));
  const release = ({ currentTarget, relatedTarget }: FocusEvent | PointerEvent) => {
    if (relatedTarget instanceof Node && currentTarget.contains(relatedTarget)) return;
    if (!currentTarget.matches(':hover, :focus-within')) setOrder(null);
  };
  const shown = filterTasks(base, tasks, facts, query, filter);
  const visible = showAll ? shown : shown.slice(0, INITIAL_ROWS);
  const left = shown.length - visible.length;
  const why = [said.task && refused(said.task, null), board ? undefined : said.radar];

  const authors = [
    ...new Set(
      base.map((task) => {
        const who = filer(task, tasks);
        return who === 'you' ? 'You' : nameOf(who);
      }),
    ),
  ];
  const canQuickClose = tab !== 'closed' && typeof desk.acts?.close === 'function';
  const locked = doing.task !== undefined;

  const chips: { key: QuickFilter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'p1', label: 'P1' },
    ...(desk.project.repo
      ? [
          { key: 'auto' as const, label: 'Forge-ready' },
          { key: 'content' as const, label: 'Content' },
        ]
      : []),
    ...(tab === 'open' ? [{ key: 'needs-you' as const, label: 'Needs you' }] : []),
    ...(authors.length > 1
      ? authors.map((author) => ({ key: `from:${author}` as const, label: author }))
      : []),
  ];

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
      {board && base.length > 0 && (
        <div className="filters">
          <input
            type="search"
            aria-label="Filter tasks"
            placeholder="Search tasks by title, #, or agent…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setShowAll(false);
            }}
          />
          <div className="filter-chips" role="group" aria-label="Quick filters">
            {chips.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                className={filter === key ? 'chip active' : 'chip'}
                aria-pressed={filter === key}
                onClick={() => {
                  setFilter(key);
                  setShowAll(false);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      {tab === 'closed' && closed.length > 0 && <p className="note">{tally(closed.length)}</p>}
      {board && (
        <div onPointerEnter={hold} onPointerLeave={release} onFocus={hold} onBlur={release}>
          <Panel label={TABS[tab]}>
            {visible.length > 0 ? (
              <div
                className="list task-list"
                style={
                  {
                    '--cols': '28px minmax(0, 1fr) 140px 110px 150px',
                    '--narrow': '28px minmax(0, 1fr) 150px',
                  } as React.CSSProperties
                }
              >
                <div className="names">
                  <span></span>
                  <span>Task</span>
                  <span className="wide">Priority</span>
                  <span className="wide">From</span>
                  <span>State</span>
                </div>
                <ul>
                  {visible.map((task) => (
                    <li key={task.id} className={canQuickClose ? 'task-row-wrap' : undefined}>
                      <a className="line" href={to(name, { on: 'task', id: task.id })}>
                        <span className="about">{task.id}</span>
                        <span>
                          <Two title={task.title} sub={paragraphs(task.todo || task.why)[0]} />
                        </span>
                        <span className="wide">{rank(task.priority)}</span>
                        <span className="wide">
                          <By who={filer(task, tasks)} />
                        </span>
                        <span>
                          <Standing task={task} facts={facts} />
                        </span>
                        <span className="go" aria-hidden="true">
                          ›
                        </span>
                      </a>
                      {canQuickClose && (
                        <div
                          className="quick-acts"
                          aria-label={`Quick actions for task ${task.id}`}
                        >
                          <button
                            type="button"
                            className="button quick-btn"
                            disabled={locked}
                            onClick={() => desk.acts.close(task.id, 'done')}
                          >
                            Done
                          </button>
                          <button
                            type="button"
                            className="button quick-btn"
                            disabled={locked}
                            onClick={() => desk.acts.close(task.id, 'unwanted')}
                          >
                            Dismiss
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
                {left > 0 && (
                  <button type="button" className="foot" onClick={() => setShowAll(true)}>
                    {`Show ${left} more`}
                  </button>
                )}
              </div>
            ) : (
              <p className="body note">
                {base.length > 0 ? 'No tasks match this filter.' : bare(tab)}
              </p>
            )}
          </Panel>
        </div>
      )}
    </>
  );
}
