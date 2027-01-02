import { useEffect, useRef, useState, type FocusEvent, type PointerEvent } from 'react';
import { flushSync } from 'react-dom';
import { ONE_LIMIT } from '../../shared/one';
import type { Task } from '../../shared/board';
import { needsYou, standing, waitsForYou } from './counting';
import type { Screen } from './desk';
import { Icon } from './Icon';
import { By, focusRow, Head, nameOf, Panel, Said, Tabs, Two } from './Parts';
import { bare, filer, kindOf, load, paragraphs, rank, refused, split, tally } from './planning';
import { TASKS, to } from './route';
import { Standing } from './Standing';
import './tasks.css';

const TABS = { open: 'Open', waiting: 'Waiting for you', closed: 'Closed' };
const INITIAL_ROWS = 20;

type QuickFilter = 'all' | 'p1' | 'auto' | 'content' | 'needs-you' | `from:${string}`;

// Search terms may contain private information. Keep them off the URL and disk.
type Position = {
  tab: (typeof TASKS)[number];
  id: number;
  index: number;
  scroll: number;
  layout: 'list' | 'board';
  query: string;
  chosen: QuickFilter;
  filtering: boolean;
  whole: (typeof TASKS)[number] | false;
};
const positions = new WeakMap<Screen['desk'], Position>();
export function backToWork(desk: Screen['desk'], id: number) {
  const previous = positions.get(desk);
  const tab = previous?.id === id ? previous.tab : 'open';
  return {
    href: to(desk.project.name, { on: 'tasks', tab }),
    text: tab === 'open' ? 'Work' : TABS[tab],
  };
}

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
    if (filter === 'auto' && !(task.auto && !task.approval && kindOf(task) === 'code'))
      return false;
    if (filter === 'content' && kindOf(task) !== 'content') return false;
    if (filter === 'needs-you' && !needsYou(standing(task, facts))) return false;
    if (filter.startsWith('from:')) {
      const target = filter.slice(5);
      const who = filer(task, allTasks);
      const label = who === 'you' ? 'You' : nameOf(who);
      if (label !== target) return false;
    }
    if (!q) return true;
    const change = task.forged?.ok ? task.forged : undefined;
    if (
      change &&
      (change.branch.toLowerCase().includes(q) ||
        change.files.some((f) => f.path.toLowerCase().includes(q)) ||
        (change.opened?.ok &&
          [
            String(change.opened.number),
            '#' + change.opened.number,
            'pr #' + change.opened.number,
          ].includes(q)))
    )
      return true;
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

/**
 * The rows of a list that had the rows `kept`. Each of those stays in its place, also one that left
 * the list since: without it the next row would move up to where the pointer is. It is shown as
 * the board has it now. A task that was not there then comes last.
 */
export function steady(
  list: readonly Task[],
  kept: readonly Task[],
  board: readonly Task[],
): Task[] {
  const now = new Map(board.map((task) => [task.id, task]));
  const had = new Set(kept.map(({ id }) => id));
  return [
    ...kept.map((task) => now.get(task.id) ?? task),
    ...list.filter(({ id }) => !had.has(id)),
  ];
}

function Board({
  tasks,
  facts,
  name,
  remember,
}: {
  remember: (id: number) => void;
  tasks: Task[];
  facts: Screen['state']['facts'];
  name: string;
}) {
  const lanes = new Map(
    ['Up next', 'In progress', 'Needs review', 'Set aside', 'Done', 'Dismissed'].map(
      (label) => [label, [] as Task[]] as const,
    ),
  );
  for (const task of tasks) {
    const state = standing(task, facts);
    const lane = task.closed
      ? task.closed.as === 'done'
        ? 'Done'
        : 'Dismissed'
      : !state
        ? 'Up next'
        : state.kind === 'works'
          ? 'In progress'
          : state.kind === 'aside'
            ? 'Set aside'
            : 'Needs review';
    lanes.get(lane)!.push(task);
  }
  return (
    <div className="task-board">
      {[...lanes].map(
        ([label, cards]) =>
          cards.length > 0 && (
            <section key={label}>
              <h2>
                {label} <small>{cards.length}</small>
              </h2>
              {cards.map((task) => (
                <a
                  key={task.id}
                  onClick={() => remember(task.id)}
                  href={to(name, { on: 'task', id: task.id })}
                >
                  <div>
                    #{task.id}
                    <span className={task.priority} title={rank(task.priority)}>
                      {task.priority.toUpperCase()}
                    </span>
                  </div>
                  <h3>{task.title}</h3>
                  <div>
                    <By who={filer(task, facts.board?.tasks ?? [])} />
                    <Standing task={task} facts={facts} />
                  </div>
                </a>
              ))}
            </section>
          ),
      )}
    </div>
  );
}

/** The tasks of a project. `tab` is the view that is open. */
export function TasksScreen({ desk, state, tab }: Screen & { tab: (typeof TASKS)[number] }) {
  const { name } = desk.project;
  const { facts, doing, said } = state;
  const { board } = facts;
  const results = facts.helm?.results;
  const tasks = board?.tasks ?? [];
  const { open, closed } = split(tasks);
  const old = positions.get(desk);
  const saved = old?.tab === tab ? old : undefined;
  const [layout, setLayout] = useState<'list' | 'board'>(saved?.layout ?? 'list');
  const [query, setQuery] = useState(saved?.query ?? '');
  const [chosen, setChosen] = useState<QuickFilter>(saved?.chosen ?? 'all');
  const [filtering, setFiltering] = useState(saved?.filtering ?? false);
  const search = useRef<HTMLInputElement>(null);
  // The view in which the user asked for all rows.
  const [whole, setWhole] = useState<typeof tab | false>(saved?.whole ?? false);
  const showAll = whole === tab;
  // The rows from when the pointer or the focus came to them, and the list that they are of. A task
  // can be closed or change its place at any time, and a press must not get another task than the
  // one that the user aimed at.
  const [kept, setKept] = useState<{
    of: string;
    tab: string;
    rows: readonly Task[];
  } | null>(null);
  const rows = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // A button that is switched off loses the focus, and the browser tells nobody.
  useEffect(() => {
    if (kept && !rows.current?.matches(':hover, :focus-within')) setKept(null);
  });

  // What waits for the user comes first, and then what Forge works on. What is set aside is last.
  const place = (task: Task) => {
    const stands = standing(task, facts);
    return !stands ? 2 : stands.kind === 'works' ? 1 : stands.kind === 'aside' ? 3 : 0;
  };
  const groups = {
    open: open.sort((a, b) => place(a) - place(b)),
    waiting: waitsForYou(facts),
    closed,
  };
  const sorted = groups[tab];
  // A row that stays only so that no other one takes its place counts here too: else the button of
  // the filter that shows it could go away, and the list with it.
  const base = [...sorted, ...(kept?.tab === tab ? kept.rows : [])];
  const authors = [
    ...new Set(
      base.map((task) => {
        const who = filer(task, tasks);
        return who === 'you' ? 'You' : nameOf(who);
      }),
    ),
  ];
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
  // Another view can lack the button of the filter that was chosen.
  const selected = chips.find(({ key }) => key === chosen);
  const filter = selected?.key ?? 'all';
  const of = JSON.stringify([name, tab, filter, query, showAll]);
  const found = filterTasks(sorted, tasks, facts, query, filter);
  const shown = kept?.of === of ? steady(found, kept.rows, tasks) : found;
  const visible = showAll ? shown : shown.slice(0, INITIAL_ROWS);
  const remember = (id: number) =>
    positions.set(desk, {
      tab,
      id,
      query,
      chosen,
      filtering,
      layout,
      whole,
      index: found.findIndex((t) => t.id === id),
      scroll: globalThis.scrollY ?? 0,
    });
  useEffect(() => {
    if (!saved) return;
    // Restore after the normal screen arrival has focused the title.
    const frame = requestAnimationFrame(() => {
      if (positions.get(desk) !== saved) return;
      positions.delete(desk);
      const links = Array.from(
        document.querySelectorAll<HTMLAnchorElement>('main .task-table a.line, main .task-board a'),
      );
      const link =
        links.find((a) => a.hash === to(name, { on: 'task', id: saved.id })) ??
        links[Math.min(saved.index, links.length - 1)];
      if (!link) return;
      window.scrollTo(0, saved.scroll);
      link.focus({ preventScroll: true });
      link.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [desk, name, saved]);
  const hold = () => setKept((now) => (now?.of === of ? now : { of, tab, rows: visible }));
  const release = ({ currentTarget, relatedTarget }: FocusEvent | PointerEvent) => {
    if (relatedTarget instanceof Node && currentTarget.contains(relatedTarget)) return;
    if (!currentTarget.matches(':hover, :focus-within')) setKept(null);
  };
  const left = shown.length - visible.length;
  const why = [said.task && refused(said.task, null), board ? undefined : said.radar];

  const canQuickClose = tab !== 'closed' && typeof desk.acts?.close === 'function';
  const locked = doing.task !== undefined;
  /** False for a row that stays only so that no other one takes its place. */
  const isOpen = (task: Task) => !task.closed && tasks.includes(task);
  const more = () => {
    flushSync(() => setWhole(tab));
    // The button is gone now. Without this the next Tab would begin at the top of the page.
    focusRow(list.current, INITIAL_ROWS);
  };

  return (
    <>
      <Head
        title="Work"
        sub={board && open.length ? load(open.length, board.limits.open) : undefined}
      >
        <a className="button primary" href={to(name, { on: 'new-task' })}>
          Add task
        </a>
      </Head>
      <Said line={why.flatMap((text) => (text ? [{ text, problem: true }] : []))} />
      {tab === 'open' && results?.length ? (
        <details className="shut scan-results" open={tasks.length === 0}>
          <summary>Scan results · {results.length}</summary>
          {results.map(({ at, goal, detail, used }) => (
            <article key={at + goal}>
              <h3>{goal}</h3>
              <p>{detail}</p>
              <p className="hint">
                <time dateTime={at}>{new Date(at).toLocaleString()}</time> · {used} of {ONE_LIMIT}{' '}
                AI tool starts · Code check only
              </p>
            </article>
          ))}
        </details>
      ) : null}
      <div className="task-toolbar">
        <Tabs
          items={TASKS.map((one) => ({
            text: TABS[one],
            count: board ? groups[one].length : undefined,
            href: to(name, { on: 'tasks', tab: one }),
            on: one === tab,
          }))}
        />
        {board && base.length > 0 && (
          <>
            <div className="task-search">
              <Icon name="search" />
              <input
                ref={search}
                type="search"
                aria-label="Filter tasks"
                placeholder="Search tasks, files or PRs…"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setWhole(false);
                }}
              />
            </div>
            <button
              type="button"
              className="button task-filter"
              aria-expanded={filtering}
              aria-controls="task-filters"
              onClick={() => setFiltering(!filtering)}
            >
              <Icon name="settings" />
              {filter === 'all'
                ? 'Filter'
                : filter.startsWith('from:')
                  ? `From ${selected?.label}`
                  : selected?.label}
            </button>
            <div className="segmented" role="group" aria-label="Task layout">
              {(['list', 'board'] as const).map((option) => (
                <label key={option}>
                  <input
                    type="radio"
                    name="layout"
                    checked={option === layout}
                    onChange={() => {
                      setKept(null);
                      setLayout(option);
                    }}
                  />
                  {option === 'list' ? 'List' : 'Board'}
                </label>
              ))}
            </div>
            <div
              id="task-filters"
              className="filter-chips"
              role="group"
              aria-label="Quick filters"
              hidden={!filtering}
            >
              {chips.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  className={filter === key ? 'chip active' : 'chip'}
                  aria-pressed={filter === key}
                  onClick={() => {
                    setChosen(key);
                    setWhole(false);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      {tab === 'closed' && closed.length > 0 && <p className="note">{tally(closed.length)}</p>}
      {board && layout === 'board' && found.length > 0 ? (
        <Board remember={remember} name={name} tasks={found} facts={facts} />
      ) : (
        board && (
          <div
            className="task-table"
            ref={rows}
            onPointerEnter={hold}
            onPointerMove={hold}
            onPointerLeave={release}
            onFocus={hold}
            onBlur={release}
          >
            <Panel label={TABS[tab]}>
              {visible.length > 0 ? (
                <div
                  className={canQuickClose ? 'list acted' : 'list'}
                  style={
                    {
                      '--cols': '48px minmax(0, 1fr) 85px 120px 164px',
                      '--narrow': '48px minmax(0, 1fr) 148px',
                      '--acts': '150px',
                    } as React.CSSProperties
                  }
                >
                  <div className="names">
                    <span>ID</span>
                    <span>Task</span>
                    <span className="wide">Priority</span>
                    <span className="wide">From</span>
                    <span>State</span>
                  </div>
                  <ul ref={list}>
                    {visible.map((task) => (
                      <li key={task.id}>
                        <a
                          className="line"
                          onClick={() => remember(task.id)}
                          href={to(name, { on: 'task', id: task.id })}
                        >
                          <span className="about">{task.id}</span>
                          <span>
                            <Two title={task.title} sub={paragraphs(task.todo || task.why)[0]} />
                          </span>
                          <span
                            className={`wide priority ${task.priority}`}
                            data-rank={task.priority.toUpperCase()}
                            title={rank(task.priority)}
                          >
                            <span className="visually-hidden">{rank(task.priority)}</span>
                          </span>
                          <span className="wide">
                            <By who={filer(task, tasks)} />
                          </span>
                          <span className="task-state">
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
                            {isOpen(task) &&
                            (task.forged?.ok || standing(task, facts)?.kind === 'approval') ? (
                              <a
                                onClick={() => remember(task.id)}
                                className="button quick-btn"
                                href={to(name, { on: 'task', id: task.id })}
                                aria-label={
                                  task.forged?.ok
                                    ? `Review changes for task ${task.id}`
                                    : `Review task ${task.id} for approval`
                                }
                              >
                                Review
                              </a>
                            ) : (
                              <button
                                type="button"
                                className="button quick-btn"
                                disabled={locked || !isOpen(task)}
                                onClick={() => desk.acts.close(task.id, 'done')}
                              >
                                Close task
                              </button>
                            )}
                            {!task.forged?.ok && (
                              <button
                                type="button"
                                className="button quick-btn"
                                disabled={locked || !isOpen(task)}
                                onClick={() => desk.acts.close(task.id, 'unwanted')}
                              >
                                Dismiss
                              </button>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                  {left > 0 && (
                    <button type="button" className="foot" onClick={more}>
                      {`Show ${left} more`}
                    </button>
                  )}
                </div>
              ) : base.length > 0 ? (
                <div className="body">
                  <p className="note">No tasks match this filter.</p>
                  <div className="row">
                    <button
                      type="button"
                      className="button"
                      onClick={() => {
                        setQuery('');
                        setChosen('all');
                        setWhole(false);
                        search.current?.focus();
                      }}
                    >
                      Clear filters
                    </button>
                  </div>
                </div>
              ) : (
                <p className="body note">{bare(tab)}</p>
              )}
            </Panel>
          </div>
        )
      )}
    </>
  );
}
