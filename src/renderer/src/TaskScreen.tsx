import { useState, type FormEvent } from 'react';
import type { Priority, TaskKind } from '../../shared/board';
import { steps, waitsForYou, type Stage } from './counting';
import { working, type Desk, type Screen } from './desk';
import { plain, stopped } from './forging';
import { Icon } from './Icon';
import { By, Columns, Elapsed, Head, nameOf, Panel, Said, Two } from './Parts';
import {
  clock,
  doer,
  ending,
  filer,
  headed,
  kindOf,
  paragraphs,
  rank,
  refused,
  verdict,
  workerOf,
} from './planning';
import { to } from './route';
import { Standing } from './Standing';
import { hint } from './steering';
import { day } from './telling';
import { Next, Work } from './Work';
import './tasks.css';

const PRIORITIES: readonly Priority[] = ['p1', 'p2', 'p3'];
const KINDS: readonly { value: TaskKind; label: string }[] = [
  { value: 'code', label: 'Code (Forge)' },
  { value: 'content', label: 'Content (Beacon)' },
];

/** The parts of a task, in the order shown. */
const PARTS = [
  ['why', 'Why it matters'],
  ['evidence', 'What was seen'],
  ['todo', 'What to do'],
  ['done', 'Done when'],
] as const;

const MARKS = { done: <Icon name="check" size={13} />, bad: <Icon name="warn" size={13} /> };

/** How far a change got. Each step says it in words too, so the marks are only for the eye. */
function Strip({ stages }: { stages: readonly Stage[] }) {
  return (
    <Panel label="How far the change got">
      <ol className="strip">
        {stages.map(({ name, text, state }) => (
          <li key={name} className={state}>
            <span className="mark" aria-hidden="true">
              {state === 'done' || state === 'bad' ? MARKS[state] : null}
            </span>
            <Two title={name} sub={text} />
          </li>
        ))}
      </ol>
    </Panel>
  );
}

/** The form for a comment. It empties when the comment was added. */
function Say({
  id,
  heard,
  locked,
  canLook,
  comment,
  look,
}: {
  id: number;
  /** Who reads the comment. */
  heard: string;
  locked: boolean;
  /** True when Helm can run a round right now. */
  canLook: boolean;
  comment: Desk['acts']['comment'];
  look?: Desk['acts']['look'];
}) {
  const [words, setWords] = useState('');
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (await comment(id, words)) setWords('');
  };
  const sendAndAsk = async () => {
    if (await comment(id, words)) {
      setWords('');
      look?.();
    }
  };
  return (
    <form className="body words" onSubmit={(event) => void send(event)}>
      <label htmlFor="comment">Your comment</label>
      <textarea
        id="comment"
        rows={2}
        maxLength={1200}
        value={words}
        onChange={(event) => setWords(event.target.value)}
      />
      <p className="hint">{heard}</p>
      <div className="row">
        <button type="submit" className="button" disabled={locked || !words.trim()}>
          Add the comment
        </button>
        {look && (
          <button
            type="button"
            className="button"
            disabled={locked || !canLook || !words.trim()}
            onClick={() => void sendAndAsk()}
          >
            Send &amp; Ask Helm now
          </button>
        )}
      </div>
    </form>
  );
}

/**
 * One task, with the change of Forge and the comments. Project.tsx draws this only while the task
 * is there, or while the app did not say yet what is there. `task` is missing only then.
 */
export function TaskScreen({ desk, state, ai, id }: Screen & { id: number }) {
  const { project, acts } = desk;
  const { facts, doing, said } = state;
  const { board, forge, beacon, helm, release } = facts;
  const task = board?.tasks.find((one) => one.id === id);
  const back = { href: to(project.name, { on: 'tasks', tab: 'open' }), text: 'Tasks' };
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task?.title ?? '');
  const [why, setWhy] = useState(task?.why ?? '');
  const [todo, setTodo] = useState(task?.todo ?? '');
  const [done, setDone] = useState(task?.done ?? '');

  if (!task) {
    return (
      <>
        <Head title={`Task ${id}`} back={back} />
        <Said
          line={
            said.radar ? { text: said.radar, problem: true } : { text: 'Looking…', problem: false }
          }
        />
      </>
    );
  }

  const from = filer(task, board?.tasks ?? []);
  const kind = kindOf(task);
  const worker = workerOf(task);
  const who = worker === 'beacon' ? 'Beacon' : 'Forge';
  // Beacon content work and Forge code work run in independent slots so neither blocks the other.
  const active = worker === 'beacon' ? (beacon?.work ?? { task: null, step: null }) : forge;
  // A change of the user is quick, and one goes on at a time.
  const locked = doing.task !== undefined;
  const busy = working(state);
  const smith = {
    task,
    project,
    worker,
    at: active.task,
    stop: stopped(ai, busy.reading, worker),
    locked,
    start: () => (worker === 'beacon' ? acts.beaconWork(id) : acts.forge(id, 'code')),
  };

  // Offer quick jump to the next task waiting on the user.
  const waiting = waitsForYou(facts).filter((one) => one.id !== task.id);
  const nextWaiting = waiting[0] ?? null;

  const openEdit = () => {
    setTitle(task.title);
    setWhy(task.why);
    setTodo(task.todo);
    setDone(task.done);
    setEditing(true);
  };

  const saveEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (await acts.editTask(id, { title, why, todo, done })) setEditing(false);
  };

  const canLook = Boolean(ai.models) && !busy.helm && !busy.reading;

  return (
    <>
      <Head title={task.title} sub={headed(task, from === 'you' ? from : nameOf(from))} back={back}>
        {nextWaiting && (
          <a className="button" href={to(project.name, { on: 'task', id: nextWaiting.id })}>
            Next waiting →
          </a>
        )}
        {task.closed ? (
          <button
            type="button"
            className="button"
            disabled={locked}
            onClick={() => acts.reopen(id)}
          >
            Open again
          </button>
        ) : (
          <div className="row" role="group" aria-label="Close the task">
            {(['done', 'unwanted'] as const).map((as) => (
              <button
                key={as}
                type="button"
                className="button"
                disabled={locked}
                onClick={() => acts.close(id, as)}
              >
                {verdict(as)}
              </button>
            ))}
          </div>
        )}
        {active.task === id && typeof acts?.stop === 'function' && (
          <>
            <Elapsed />
            <button type="button" className="button" onClick={acts.stop}>
              Stop
            </button>
          </>
        )}
        <Next {...smith} push={() => acts.forge(id, 'push')} page={() => acts.pull(id)} />
      </Head>
      <Said line={said.task ? { text: refused(said.task, id), problem: true } : null} />
      {(task.forged?.ok || active.task === id) && (
        <Strip stages={steps(task, forge, release, beacon?.work)} />
      )}
      <Columns
        wide={
          <>
            <Panel
              title="Task"
              right={
                <div className="row">
                  <Standing task={task} facts={facts} />
                  {!task.closed && !editing && (
                    <button type="button" className="button" disabled={locked} onClick={openEdit}>
                      Edit
                    </button>
                  )}
                </div>
              }
            >
              {editing && !task.closed ? (
                <form
                  className="body words"
                  aria-label="Edit task"
                  onSubmit={(e) => void saveEdit(e)}
                >
                  <label htmlFor="edit-title">Title</label>
                  <input
                    id="edit-title"
                    maxLength={120}
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    disabled={locked}
                  />
                  <label htmlFor="edit-why">Why it matters</label>
                  <textarea
                    id="edit-why"
                    rows={2}
                    maxLength={1200}
                    value={why}
                    onChange={(event) => setWhy(event.target.value)}
                    disabled={locked}
                  />
                  <label htmlFor="edit-todo">What to do</label>
                  <textarea
                    id="edit-todo"
                    rows={4}
                    maxLength={1200}
                    value={todo}
                    onChange={(event) => setTodo(event.target.value)}
                    disabled={locked}
                  />
                  <label htmlFor="edit-done">Done when</label>
                  <textarea
                    id="edit-done"
                    rows={2}
                    maxLength={1200}
                    value={done}
                    onChange={(event) => setDone(event.target.value)}
                    disabled={locked}
                  />
                  <div className="row">
                    <button
                      type="submit"
                      className="button primary"
                      disabled={locked || !title.trim()}
                    >
                      Save changes
                    </button>
                    <button type="button" className="button" onClick={() => setEditing(false)}>
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div className="body">
                  {!task.closed && (
                    <div className="task-controls">
                      <label className="inline-field">
                        <span>Priority</span>
                        <select
                          aria-label="Priority"
                          value={task.priority}
                          disabled={locked}
                          onChange={(event) => {
                            const priority = PRIORITIES.find((p) => p === event.target.value);
                            if (priority) void acts.editTask(id, { priority });
                          }}
                        >
                          {PRIORITIES.map((one) => (
                            <option key={one} value={one}>
                              {rank(one)}
                            </option>
                          ))}
                        </select>
                      </label>
                      {project.repo && (
                        <label className="inline-field">
                          <span>Type</span>
                          <select
                            aria-label="Task type"
                            value={kind}
                            disabled={locked}
                            onChange={(event) => {
                              const next = KINDS.find((k) => k.value === event.target.value)?.value;
                              if (next) void acts.editTask(id, { kind: next });
                            }}
                          >
                            {KINDS.map((one) => (
                              <option key={one.value} value={one.value}>
                                {one.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {project.repo && !task.outside && (
                        <label className="check">
                          <input
                            type="checkbox"
                            checked={task.auto}
                            disabled={locked}
                            onChange={(event) =>
                              void acts.editTask(id, { auto: event.target.checked })
                            }
                          />
                          <span>{`${who} can do this alone`}</span>
                        </label>
                      )}
                    </div>
                  )}
                  <dl className="parts">
                    {/* A task of the user has a title and perhaps what to do, and no other part. */}
                    {PARTS.filter(([part]) => task[part]).map(([part, label]) => (
                      <div key={part}>
                        <dt>{label}</dt>
                        <dd>
                          {paragraphs(task[part]).map((text, n) => (
                            <p key={n}>{text}</p>
                          ))}
                        </dd>
                      </div>
                    ))}
                    {task.repairs?.out && (
                      <div>
                        <dt>What the check printed</dt>
                        <dd>
                          {/* What a check printed is shown as text. Nothing in it is run or read as a page. */}
                          <pre tabIndex={0} aria-label="The end of what the check printed">
                            {plain(task.repairs.out)}
                          </pre>
                        </dd>
                      </div>
                    )}
                  </dl>
                  <p className="about">{task.closed ? ending(task.closed) : doer(task)}</p>
                </div>
              )}
            </Panel>
            <Work
              {...smith}
              step={active.step}
              live={release?.on ? release.url : null}
              script={release?.script}
              check={() => acts.forge(id, 'checks')}
              mend={() => acts.forge(id, 'fix')}
              discard={() => acts.discard(id)}
              patch={(path) => acts.patch(id, path)}
              reveal={typeof acts?.reveal === 'function' ? () => acts.reveal(id) : undefined}
              openFolder={
                typeof acts?.openFolder === 'function' ? () => acts.openFolder(id) : undefined
              }
              revise={
                typeof acts?.comment === 'function' && typeof acts?.reveal === 'function'
                  ? async (note) => {
                      const ok = await acts.comment(id, note);
                      if (ok) {
                        if (worker === 'beacon') acts.beaconWork(id);
                        else acts.forge(id, 'code');
                      }
                      return ok;
                    }
                  : undefined
              }
            />
          </>
        }
        side={
          <Panel title="Comments">
            {task.notes && (
              <ol className="notes">
                {task.notes.map((note, n) => (
                  <li key={n} className="said">
                    <By who={note.by ?? 'you'} />
                    <span className="hint">{`${day(note.at)}, ${clock(note.at)}`}</span>
                    {paragraphs(note.text).map((text, m) => (
                      <p key={m}>{text}</p>
                    ))}
                  </li>
                ))}
              </ol>
            )}
            <Say
              id={id}
              heard={hint(helm?.on === true, worker)}
              locked={locked}
              canLook={canLook}
              comment={acts.comment}
              look={acts.look}
            />
          </Panel>
        }
      />
    </>
  );
}
