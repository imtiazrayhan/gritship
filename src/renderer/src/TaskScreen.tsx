import { useState, type ReactNode, type FormEvent } from 'react';
import { Compare } from './Compare';
import { cause, evidence as delivery, type ReviewItem } from './ReviewQueue';
import type { Priority, TaskKind } from '../../shared/board';
import { canWorkOnce, passed, waitingForStep } from '../../shared/initiative';
import { repairDependencies } from '../../shared/sentinel';
import { Evidence } from './Evidence';
import { Initiative } from './Initiative';
import { RelatedMail } from './InboxTools';
import {
  releaseIssue,
  standing,
  steps,
  waitsForYou,
  waitingDecisions,
  type Stage,
} from './counting';
import { working, type Desk, type Screen } from './desk';
import { named, plain, refusal, remedy, second, ship, stopped, watched } from './forging';
import { Icon } from './Icon';
import { By, Columns, Elapsed, Head, More, nameOf, Panel, Said, Stop, Two } from './Parts';
import {
  clock,
  doer,
  ending,
  filer,
  headed,
  kindOf,
  makerOf,
  paragraphs,
  rank,
  refused,
  verdict,
  workerOf,
} from './planning';
import { to } from './route';
import { passed as checkResult } from './running';
import { Standing } from './Standing';
import { hint, wait } from './steering';
import { began } from './surveying';
import { day } from './telling';
import { spot, useTyped, without } from './typed';
import { backToWork } from './TasksScreen';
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

/** A part of a task that the user can write in place of the agent. */
type Part = 'title' | 'why' | 'todo' | 'done';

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
  at,
  id,
  heard,
  locked,
  canLook,
  comment,
  look,
}: {
  /** Where what is typed is kept. */
  at: string;
  id: number;
  /** Who reads the comment. */
  heard: string;
  locked: boolean;
  /** True when Helm can run a round right now. */
  canLook: boolean;
  comment: Desk['acts']['comment'];
  look?: Desk['acts']['look'];
}) {
  const [words, setWords] = useTyped(at, '');
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (await comment(id, words)) setWords(without(words, ''));
  };
  const sendAndAsk = async () => {
    if (await comment(id, words)) {
      setWords(without(words, ''));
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
export function TaskScreen({
  desk,
  state,
  ai,
  id,
  studio,
}: Screen & { id: number; studio?: { queue: ReactNode; item: ReviewItem } }) {
  const [tab, setTab] = useState<'summary' | 'preview' | 'files' | 'checks' | 'task' | null>(null);
  const { project, acts } = desk;
  const { facts, doing, said } = state;
  const { board, forge, beacon, helm, release } = facts;
  const task = board?.tasks.find((one) => one.id === id);
  const back = backToWork(desk, id);
  // Null while the form is shut. It holds only the parts that the user changed: Helm can have
  // changed another part since the form was opened, and saving must not undo that.
  const [edit, setEdit] = useTyped<Partial<Record<Part, string>> | null>(
    spot(project.name, 'task', id, 'edit'),
    null,
  );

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
  const base = task.repairs?.base;
  const output =
    base && (base.passed || !base.commit) ? 'Previous failure output' : 'What the check printed';
  const affected =
    task.repairs &&
    board?.tasks.findLast((t) => t.repairs?.script === task.repairs?.script) === task
      ? repairDependencies(board.tasks, helm?.sentinel?.work).affected.get(task.repairs.script)
      : undefined;
  const kind = kindOf(task);
  const worker = workerOf(task);
  const who = worker === 'beacon' ? 'Beacon' : 'Forge';
  // Beacon content work and Forge code work run in independent slots so neither blocks the other.
  // A change stays with the agent that made it, also when its task became one for the other.
  const maker = task.forged?.ok ? makerOf(task) : worker;
  const atWork = beacon?.work?.task === id ? 'beacon' : forge.task === id ? 'forge' : maker;
  const active = atWork === 'beacon' ? (beacon?.work ?? { task: null, step: null }) : forge;
  // A change of the user is quick, and one goes on at a time.
  const locked = doing.task !== undefined;
  const busy = working(state);
  const issue = standing(task, facts)?.kind;
  const approval = issue === 'approval';
  const dependency = waitingForStep(board?.tasks ?? [], id);
  const investigation = helm?.one?.task === id ? helm.one : undefined;
  const smith = {
    task,
    project,
    worker,
    one: investigation,
    at: active.task,
    workerAt: worker === 'beacon' ? busy.beaconWork : busy.forge,
    stop: dependency ?? stopped(ai, busy.reading, worker),
    locked: locked || !!dependency || (approval && edit !== null),
    start: () => (worker === 'beacon' ? acts.beaconWork(id) : acts.forge(id, 'code')),
  };

  const approvalNote = () => {
    if (locked) return 'Saving changes to the board…';
    if (edit) return 'Save or cancel your edits before approving.';
    if (smith.stop) return smith.stop;
    if (smith.workerAt !== null) return refusal('busy', String(smith.workerAt), worker);
    return (
      `Review the proposal first. Approval starts ${who} on this task only. ` +
      (release?.on
        ? 'Auto-deploy is on. A change that passes all release checks can go live.'
        : 'Your usual checks and release settings apply.')
    );
  };

  // The one after this task in the list, and after the last one the first.
  const waits = waitsForYou(facts);
  const after = waits[(waits.findIndex((one) => one.id === id) + 1) % waits.length];
  const nextWaiting = after?.id === id ? undefined : after;

  const { title, why, todo, done } = { ...task, ...edit };
  const change = (more: Partial<Record<Part, string>>) => setEdit((now) => ({ ...now, ...more }));
  const saveEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (edit && (await acts.editTask(id, edit))) setEdit(without(edit, null));
  };

  const canLook = Boolean(ai.models) && !busy.helm && !busy.reading;

  // The question of Helm that waits for the user. Forge or Beacon can have written since then.
  const question =
    !task.closed && wait(task, helm?.waits ?? []) === 'you'
      ? task.notes?.findLast((note) => note.by === 'helm')
      : undefined;

  const saved = task.by === 'you' && !task.forged && !approval && active.task !== id;
  const evidence = !task.outside && <Evidence task={task} strategy={helm?.strategy} />;
  const description = (
    <>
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
        {!!task.sources?.length && (
          <div>
            <dt>Sources from the web</dt>
            <dd>
              {/* The page of the app gives no address to open, so each one is text to copy. */}
              {task.sources.map(({ claim, source, checked }, n) => (
                <p key={n}>
                  {claim}
                  <br />
                  <bdi className="hint">{`${source} · Checked ${day(checked + 'T12:00')}`}</bdi>
                </p>
              ))}
            </dd>
          </div>
        )}
        {affected && (
          <div>
            <dt>{base?.passed ? 'Tasks to recheck' : 'Affected tasks'}</dt>
            <dd>
              {affected.map((other) => (
                <p key={other.id}>
                  <a href={to(project.name, { on: 'task', id: other.id })}>
                    #{other.id} {other.title}
                  </a>
                </p>
              ))}
            </dd>
          </div>
        )}
        {base && (
          <div>
            <dt>Default branch check</dt>
            <dd>
              {base.commit
                ? `${base.passed ? 'Passed' : 'Failed'} on ${base.commit.slice(0, 8)}`
                : 'No conclusive result'}
              {` · ${day(base.at)}, ${clock(base.at)}`}
            </dd>
          </div>
        )}
        {task.repairs?.out && (
          <div>
            <dt>{output}</dt>
            <dd>
              {/* What a check printed is shown as text. Nothing in it is run or read as a page. */}
              <pre tabIndex={0} aria-label={output}>
                {plain(task.repairs.out)}
              </pre>
            </dd>
          </div>
        )}
      </dl>
      {saved && evidence ? <More title="How to check this task">{evidence}</More> : evidence}
      <p className="about">{task.closed ? ending(task.closed) : doer(task)}</p>
    </>
  );
  const permission = !helm?.one && project.repo && !task.outside && (
    <label className="check">
      <input
        type="checkbox"
        checked={task.auto}
        disabled={locked}
        onChange={(event) => void acts.editTask(id, { auto: event.target.checked })}
      />
      <span>{saved ? 'Ready for Autopilot' : who + ' can do this alone'}</span>
    </label>
  );
  const made = task.forged?.ok ? task.forged : undefined;
  const checks = made?.checks;
  const hold = watched(made);
  const review = second(made);
  const pushing = Boolean(ship(made));
  const failed =
    issue === 'check' || (made?.checks?.ran && made.checks.workflow?.status === 'failed');
  const existing = checks?.ran && !failed && checks.steps.some((step) => !step.ok && step.alone);
  const manual = !helm?.one && !!project.repo && canWorkOnce(task);
  const correct = !helm?.one && pushing && issue === 'check' && remedy(task, project, manual);
  const once = manual && !made && active.task !== id && !question;
  const effects = manual ? (
    'Uses your AI plan and keeps the change on this Mac for review. Automatic assignment stays off.'
  ) : (
    <>
      Uses your AI plan and can push changes to GitHub.
      {release?.on ? ' Automatic releases are on.' : ' You control the merge.'}
    </>
  );
  const sharing = (
    <>
      Pushing sends the change to a separate branch on GitHub.{' '}
      {helm?.sentinel?.requirePull && 'GritShip will also try to open a pull request. '}
      {release?.on ? 'Automatic releases are on.' : 'It leaves the main branch unchanged.'}
    </>
  );
  const secondary = pushing && (!passed(checks) || !!hold || !!review?.open || !!failed);
  const next = (
    <Next
      {...smith}
      secondary={secondary}
      one={helm?.one}
      requirePull={helm?.sentinel?.requirePull}
      push={() => acts.forge(id, 'push')}
      page={() => acts.pull(id)}
    />
  );
  const decision =
    investigation?.phase === 'stopped' && !task.closed ? (
      <a href={to(project.name, { on: 'overview' })} className="button primary">
        Resume in Today
      </a>
    ) : (
      <>
        {once && (
          <button
            type="button"
            className="button primary"
            disabled={smith.locked || !!smith.stop || active.task !== null || !!edit}
            onClick={() =>
              worker === 'beacon' ? acts.beaconWork(id, 'local') : acts.forge(id, 'code', 'local')
            }
          >
            Start now
          </button>
        )}
        {correct && (
          <button
            type="button"
            className="button primary"
            disabled={smith.locked || !!smith.stop || active.task !== null}
            onClick={() => (manual ? acts.forge(id, 'fix', 'local') : acts.forge(id, 'fix'))}
          >
            Fix and recheck
          </button>
        )}
        {secondary && !helm?.one ? (
          <details className="push-override">
            <summary>More actions</summary>
            <div>
              <p>
                {failed && <strong>Review the failed checks before pushing. </strong>}
                {sharing}
              </p>
              {next}
            </div>
          </details>
        ) : (
          next
        )}
      </>
    );
  const prompt = (once || (pushing && active.task !== id && !helm?.one)) && !task.closed;
  const action = !prompt && decision;
  const blockedBy =
    active.task !== null && active.task !== id ? (
      <p>
        <a href={to(project.name, { on: 'task', id: active.task })}>
          {nameOf(atWork)} is working on task {active.task}
        </a>
        . {once ? 'You can start when it finishes.' : 'You can push when it finishes.'}
      </p>
    ) : null;
  const feedback = (
    <>
      <Said
        line={[
          ...(said.task ? [{ text: refused(said.task, id), problem: true }] : []),
          ...(said.helm ? [said.helm] : []),
        ]}
      />
      <RelatedMail project={project.name} state={state} task={task} />
      {prompt && (
        <section className="task-decision" aria-label="Next step">
          <div className="decision-copy">
            <strong>
              {once
                ? 'Start this task once'
                : made?.pushed && !made.pushed.ok
                  ? 'Push unsuccessful · Check GitHub before retrying'
                  : existing
                    ? 'Existing check failure · Only on this Mac'
                    : failed
                      ? 'Check failed · Only on this Mac'
                      : hold || review?.open
                        ? 'Review needed · Only on this Mac'
                        : !passed(checks)
                          ? 'Checks incomplete · Only on this Mac'
                          : 'Checks passed · Only on this Mac'}
            </strong>
            {failed && cause(task) && <p>{cause(task)}</p>}
            {existing && (
              <p>
                This check also failed without this change. Review the original failure before
                pushing.
              </p>
            )}
            {blockedBy ??
              (once && edit ? (
                <p>Save or cancel your edits before starting.</p>
              ) : (once || correct) && smith.stop ? (
                <p>{smith.stop}</p>
              ) : null)}
            <p className="hint">{correct || once ? effects : sharing}</p>
          </div>
          <div className="row">{decision}</div>
        </section>
      )}
      {made?.pushed?.ok && (
        <p className="delivery-note">
          {delivery(task)}
          {made.opened && !made.opened.ok && ' · Couldn’t open the pull request'}
        </p>
      )}
      {investigation?.phase === 'review' &&
        !task.closed &&
        task.forged?.ok &&
        !task.forged.pushed?.ok &&
        !task.forged.cleared && (
          <p className="note">
            <strong>Open PR</strong> sends this branch to GitHub for review in a pull request. You
            decide whether to merge the changes.
          </p>
        )}
      {approval && (
        <p className="note" role="status">
          {approvalNote()}
        </p>
      )}
    </>
  );
  const comments = (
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
              {note === question && note.choices && (
                <div className="answers" role="group" aria-label="Answers to choose from">
                  {note.choices.map((answer) => (
                    // What the user began to write below stays: the click did not send it.
                    <button
                      key={answer}
                      type="button"
                      className="button"
                      disabled={locked}
                      onClick={() => void acts.comment(id, answer)}
                    >
                      {answer}
                    </button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      <Say
        at={spot(project.name, 'task', id, 'comment')}
        id={id}
        heard={hint(helm?.on === true, worker)}
        locked={locked}
        canLook={canLook}
        comment={acts.comment}
        look={acts.look}
      />
    </Panel>
  );
  const pictures = made?.pictures;
  const selected = tab === 'preview' && !pictures?.ok ? null : tab;
  const view =
    studio && made
      ? (selected ??
        (releaseIssue(issue) || failed || (made.pushed && !made.pushed.ok)
          ? 'checks'
          : question
            ? 'task'
            : pictures?.ok
              ? 'preview'
              : 'summary'))
      : 'task';
  const work = (
    <Work
      view={view === 'files' || view === 'checks' ? view : undefined}
      {...smith}
      maker={atWork}
      step={active.step}
      live={release?.on ? (release.url ?? '') : null}
      script={release?.script}
      check={() => acts.forge(id, 'checks')}
      mend={!correct ? () => acts.forge(id, 'fix') : undefined}
      discard={() => acts.discard(id)}
      patch={(path) => acts.patch(id, path)}
      reveal={typeof acts?.reveal === 'function' ? () => acts.reveal(id) : undefined}
      openFolder={typeof acts?.openFolder === 'function' ? () => acts.openFolder(id) : undefined}
      pictures={acts.pictures}
      preview={acts.preview}
      visit={acts.visit}
      revise={
        typeof acts?.comment === 'function' && typeof acts?.reveal === 'function'
          ? async (note) => {
              const ok = await acts.comment(id, note);
              if (ok) acts.forge(id, 'revise');
              return ok;
            }
          : undefined
      }
    />
  );
  if (studio) {
    const { queue, item } = studio;
    const [result, problem] = checkResult(checks);
    const update =
      made &&
      task.notes?.findLast((note) => note.by === (made.worker ?? 'forge') && note.at >= made.at);
    const fileCount = made ? made.files.length + made.more : 0;
    return (
      <div className="studio">
        <aside>
          {queue}
          {!question && (
            <details className="shut review-comment">
              <summary>
                {task.notes?.length ? 'Comments (' + task.notes.length + ')' : 'Leave a comment'}
              </summary>
              {comments}
            </details>
          )}
        </aside>
        <section className="review-pane">
          <div className="review-head">
            <div>
              <h1 tabIndex={-1}>{task.title}</h1>
              <div className="review-tag">
                <By who={item.who} /> · {item.subtitle} · {item.status}
              </div>
            </div>
            <div className="row">
              <a className="button" href={to(project.name, { on: 'task', id })}>
                Open task
              </a>
              {action}
            </div>
          </div>
          {feedback}
          {hold && view !== 'checks' && (
            <div className="review-hold">
              <p>{hold.said}</p>
              <ul className="found">
                {hold.list.map((note, i) => (
                  <li key={i}>{note}</li>
                ))}
              </ul>
            </div>
          )}
          {made && (
            <div className="tabs" role="group" aria-label="Review change">
              <button
                type="button"
                aria-pressed={view === 'summary'}
                onClick={() => setTab('summary')}
              >
                Summary
              </button>
              {pictures?.ok && (
                <button
                  type="button"
                  aria-pressed={view === 'preview'}
                  onClick={() => setTab('preview')}
                >
                  <Icon name="eye" /> Preview
                </button>
              )}
              <button type="button" aria-pressed={view === 'files'} onClick={() => setTab('files')}>
                <Icon name="code" /> Files {made.files.length + made.more}
              </button>
              <button
                type="button"
                aria-pressed={view === 'checks'}
                onClick={() => setTab('checks')}
              >
                <Icon name={problem ? 'warn' : 'check'} /> Checks{' '}
                {checks?.ran && checks.steps.length}
              </button>
              <button type="button" aria-pressed={view === 'task'} onClick={() => setTab('task')}>
                <Icon name="tasks" /> Task
              </button>
            </div>
          )}
          {view === 'summary' && made ? (
            <div className="review-summary">
              {update && (
                <div>
                  <h2>From {nameOf(made.worker ?? 'forge')}</h2>
                  <p>{update.text}</p>
                </div>
              )}
              {(task.why || task.todo) && (
                <div>
                  <h2>{task.why ? 'Why this matters' : 'What was requested'}</h2>
                  <p>{task.why || task.todo}</p>
                </div>
              )}
              {task.done && (
                <div>
                  <h2>What to verify</h2>
                  <p>{task.done}</p>
                </div>
              )}
              <button type="button" onClick={() => setTab('checks')}>
                <Icon name={problem ? 'warn' : 'list'} />
                <span>
                  Project checks<small className={problem ? 'bad' : undefined}>{result}</small>
                </span>
                <Icon name="right" />
              </button>
              {review?.open && (
                <p className="note problem">{review.said} See Checks for details.</p>
              )}
              <button type="button" onClick={() => setTab('files')}>
                <Icon name="code" />
                <span>
                  {fileCount === 1 ? '1 file changed' : fileCount + ' files changed'}
                  <small>
                    {made.files
                      .slice(0, 3)
                      .map((file) => named(file.path))
                      .join(', ')}
                    {fileCount > 3 && '…'}
                  </small>
                </span>
                <Icon name="right" />
              </button>
            </div>
          ) : view === 'preview' && pictures?.ok ? (
            <Compare
              studio
              key={pictures.at}
              id={id}
              pictures={pictures}
              taking={false}
              ask={acts.pictures}
            />
          ) : view === 'task' ? (
            <>
              {question && comments}
              <Panel title="Task">
                <div className="body">{description}</div>
              </Panel>
              {!made && work}
            </>
          ) : (
            work
          )}
        </section>
      </div>
    );
  }
  return (
    <>
      <Head title={task.title} sub={headed(task, from === 'you' ? from : nameOf(from))} back={back}>
        {waitingDecisions(facts).some((one) => one.task.id === id) && (
          <a
            className="button"
            href={to(project.name, { on: 'studio', item: { kind: 'task', id } })}
          >
            <Icon name="studio" /> Review queue
          </a>
        )}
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
          <details className="push-override close-task">
            <summary>Close task</summary>
            <div>
              <p>
                Close this item on the board. This won’t publish any changes.
                {task.forged?.ok &&
                  (task.forged.pushed?.ok
                    ? ' The copy on GitHub stays available. GritShip can remove the work folder if it holds no other changes.'
                    : ' Your unpublished changes stay on this Mac until you discard them.')}
              </p>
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
            </div>
          </details>
        )}
        {active.task === id && typeof acts?.stop === 'function' && (
          <>
            <Elapsed since={began(atWork, id, facts.log)} />
            <Stop stop={acts.stop} />
          </>
        )}
        {action}
      </Head>
      {feedback}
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
                  {!task.closed && !edit && (
                    <button
                      type="button"
                      className="button"
                      disabled={locked}
                      onClick={() => setEdit({})}
                    >
                      Edit
                    </button>
                  )}
                </div>
              }
            >
              {edit && !task.closed ? (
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
                    onChange={(event) => change({ title: event.target.value })}
                    disabled={locked}
                  />
                  <label htmlFor="edit-why">Why it matters</label>
                  <textarea
                    id="edit-why"
                    rows={2}
                    maxLength={1200}
                    value={why}
                    onChange={(event) => change({ why: event.target.value })}
                    disabled={locked}
                  />
                  <label htmlFor="edit-todo">What to do</label>
                  <textarea
                    id="edit-todo"
                    rows={4}
                    maxLength={1200}
                    value={todo}
                    onChange={(event) => change({ todo: event.target.value })}
                    disabled={locked}
                  />
                  <label htmlFor="edit-done">Done when</label>
                  <textarea
                    id="edit-done"
                    placeholder="Put each requirement on a separate line."
                    rows={2}
                    maxLength={1200}
                    value={done}
                    onChange={(event) => change({ done: event.target.value })}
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
                    <button type="button" className="button" onClick={() => setEdit(null)}>
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div className="body">
                  {description}
                  {!task.closed && (
                    <>
                      {saved && permission && (
                        <div className="saved-task">
                          {permission}
                          <p className="hint">
                            {task.auto
                              ? 'You can start ' + who + ' now or let Autopilot assign this task.'
                              : 'Select this to let Autopilot start the task automatically. You can also start it once without selecting this.'}
                          </p>
                        </div>
                      )}
                      <details className="shut task-settings">
                        <summary>Task settings</summary>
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
                                  const next = KINDS.find(
                                    (k) => k.value === event.target.value,
                                  )?.value;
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
                          {!saved && permission}
                        </div>
                      </details>
                    </>
                  )}
                </div>
              )}
            </Panel>
            <Initiative
              key={id}
              task={task}
              tasks={board?.tasks ?? []}
              desk={desk}
              locked={locked || active.task === id}
            />
            {work}
          </>
        }
        side={comments}
      />
    </>
  );
}
