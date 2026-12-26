import { useState, type FormEvent } from 'react';
import { steps, type Stage } from './counting';
import { working, type Desk, type Screen } from './desk';
import { stopped } from './forging';
import { Icon } from './Icon';
import { By, Columns, Head, nameOf, Panel, Said, Two } from './Parts';
import { clock, doer, ending, filer, headed, paragraphs, refused, verdict } from './planning';
import { to } from './route';
import { Standing } from './Standing';
import { hint } from './steering';
import { day } from './telling';
import { Next, Work } from './Work';
import './tasks.css';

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
  comment,
}: {
  id: number;
  /** Who reads the comment. */
  heard: string;
  locked: boolean;
  comment: Desk['acts']['comment'];
}) {
  const [words, setWords] = useState('');
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (await comment(id, words)) setWords('');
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
  const { board, forge, helm, release } = facts;
  const task = board?.tasks.find((one) => one.id === id);
  const back = { href: to(project.name, { on: 'tasks', tab: 'open' }), text: 'Tasks' };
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
  // A change of the user is quick, and one goes on at a time.
  const locked = doing.task !== undefined;
  const smith = {
    task,
    project,
    at: forge.task,
    stop: stopped(ai, working(state).reading),
    locked,
    start: () => acts.forge(id, 'code'),
  };

  return (
    <>
      <Head title={task.title} sub={headed(task, from === 'you' ? from : nameOf(from))} back={back}>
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
        <Next {...smith} push={() => acts.forge(id, 'push')} page={() => acts.pull(id)} />
      </Head>
      <Said line={said.task ? { text: refused(said.task, id), problem: true } : null} />
      {(task.forged?.ok || forge.task === id) && <Strip stages={steps(task, forge, release)} />}
      <Columns
        wide={
          <>
            <Panel title="Task" right={<Standing task={task} facts={facts} />}>
              <div className="body">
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
                </dl>
                <p className="about">{task.closed ? ending(task.closed) : doer(task)}</p>
              </div>
            </Panel>
            <Work
              {...smith}
              step={forge.step}
              live={release?.on ? release.url : null}
              script={release?.script}
              check={() => acts.forge(id, 'checks')}
              discard={() => acts.discard(id)}
              patch={(path) => acts.patch(id, path)}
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
            <Say id={id} heard={hint(helm?.on === true)} locked={locked} comment={acts.comment} />
          </Panel>
        }
      />
    </>
  );
}
