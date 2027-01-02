import { useEffect, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import type { Filed, Task, Worker } from '../../shared/board';
import type { Forge, Pair, Patch, Preview } from '../../shared/forge';
import { Criteria } from './Evidence';
import { Compare } from './Compare';
import type { Project } from '../../shared/project';
import {
  able,
  amiss,
  launched,
  mended,
  named,
  next,
  offer,
  outcome,
  plain,
  pledge,
  printout,
  pulled,
  recheck,
  refusal,
  remedy,
  rest,
  rows,
  second,
  shipped,
  shown,
  sited,
  switched,
  tally,
  unmade,
  unrevised,
  verdict,
  watched,
} from './forging';
import { to } from './route';
import { Lines, NOTE, quoted } from './Lines';
import { Bullets, More, Panel } from './Parts';
import { makerOf } from './planning';
import { watchPreview } from './previewing';
import { spot, useTyped, without } from './typed';

/** Shows the end of what a check printed first: the end says how it went. */
const toEnd = (box: HTMLPreElement | null) => {
  if (box) box.scrollTop = box.scrollHeight;
};

/** The button of a preview. There is none for a website whose host makes no previews. */
export function Visit({ preview, visit }: { preview: Preview; visit: () => void }) {
  if (!preview) return null;
  return (
    <button
      type="button"
      className="button"
      title={
        preview === 'build'
          ? 'The page of Vercel for this build. “Visit” there opens your website with this change'
          : 'Your website with this change, as its host built it from the branch'
      }
      disabled={preview === 'building'}
      onClick={visit}
    >
      {preview === 'building' && 'The preview is being built'}
      {preview === 'build' && 'Open the preview on Vercel'}
      {preview === 'ready' && 'Open the preview'}
    </button>
  );
}

/** Asks for the preview of the change that was pushed at `pushed`, and draws its button. */
function Previewed({
  id,
  pushed,
  ask,
  visit,
}: {
  id: number;
  pushed: string;
  ask: (id: number) => Promise<Preview>;
  visit: (id: number) => void;
}) {
  const [preview, setPreview] = useState<Preview>(null);
  useEffect(() => watchPreview(() => ask(id), pushed, setPreview), [ask, id, pushed]);
  return <Visit preview={preview} visit={() => visit(id)} />;
}

/** One changed file. Its changes are asked for when the row is opened, and not before. */
function File({
  file,
  ask,
  alone,
  worker = 'forge',
  quote,
}: {
  file: Filed;
  /** Gives the changes to a file while its work folder is still here. */
  ask: ((path: string) => Promise<Patch>) | undefined;
  /** True for the only file of a change. Its row is open from the start. */
  alone: boolean;
  worker?: Worker;
  /** Puts the place of a line in the note for the agent. */
  quote: ((path: string, line: number) => void) | undefined;
}) {
  const [patch, setPatch] = useState<Patch | 'asked' | null>(null);
  const summary = (
    <>
      <span className="path mono">{named(file.path)}</span>
      <span className="lines">{tally(file)}</span>
    </>
  );
  if (!ask) return <li className="row">{summary}</li>;

  const open = async () => {
    setPatch('asked');
    setPatch(await ask(file.path));
  };
  const said = patch && patch !== 'asked' ? shown(patch, worker) : null;

  return (
    <li>
      <details
        open={alone}
        onToggle={(event) => event.currentTarget.open && patch === null && void open()}
      >
        <summary>{summary}</summary>
        <div aria-live="polite">
          {patch === 'asked' && <p className="about">GritShip asks git what changed…</p>}
          {patch && patch !== 'asked' && patch.ok && patch.text && (
            <Lines text={patch.text} quote={quote && ((line) => quote(named(file.path), line))} />
          )}
          {said && <p className="about">{said}</p>}
        </div>
      </details>
    </li>
  );
}

/** What the button of the head and the parts under it both need. */
interface Smith {
  one?: import('../../shared/one').OneRun;
  task: Task;
  project: Project;
  /** Which agent handles this task: Forge for code, Beacon for content. Defaults to Forge. */
  worker?: Worker;
  /** This task while either agent works on it, otherwise the maker's current task. */
  at: number | null;
  /** The current task of the agent that would start over. Defaults to at for a single agent. */
  workerAt?: number | null;
  /** Why that agent cannot begin now, or null when it can. */
  stop: string | null;
  /** True while a change of the user is on its way. */
  locked: boolean;
  start: () => void;
}

/** The main task action stays available when a review calls for attention first. */
export function Next({
  task,
  project,
  worker = 'forge',
  at,
  workerAt = at,
  stop,
  locked,
  start,
  push,
  page,
  one,
  secondary = false,
  requirePull,
}: Smith & {
  secondary?: boolean;
  requirePull?: boolean;
  /** Commits the change and pushes its branch to GitHub. */
  push: () => void;
  /** Opens the pull request on GitHub, or the page there on which it is made. */
  page: () => void;
}) {
  const what = next(task, project, at, worker);
  if (!what) return null;
  const busy = locked || at !== null;
  const { off, does } = {
    wait: { off: true, does: undefined },
    // The address is made by the app itself, and opens in the browser of the user.
    pull: { off: false, does: page },
    push: { off: busy || !!(one && (one.task !== task.id || one.phase !== 'review')), does: push },
    code: { off: !!one || locked || workerAt !== null || stop !== null, does: start },
  }[what.act];
  return (
    <button
      type="button"
      className={secondary ? 'button' : 'button primary'}
      disabled={off}
      onClick={does}
    >
      {what.act !== 'push'
        ? what.text
        : one
          ? 'Open PR'
          : requirePull
            ? 'Push and open pull request'
            : requirePull === false
              ? 'Push branch to GitHub'
              : what.text}
    </button>
  );
}

/**
 * What Forge did for a task, how the checks of the project ended on it and where the change is,
 * with the buttons that have Forge work again, that run the checks again and that take the change
 * away. A release and a pull request are said here too. What comes next is the button of `Next`.
 */
export function Work({
  one,
  view,
  task,
  project,
  worker = 'forge',
  maker = makerOf(task),
  at,
  workerAt = at,
  step,
  stop,
  live,
  script,
  locked,
  start,
  check,
  mend,
  discard,
  patch,
  reveal,
  openFolder,
  pictures,
  preview,
  visit,
  revise,
}: Smith & {
  view?: 'files' | 'checks';
  /** The agent that is at work on the task, or else the one that goes on with its change. */
  maker?: Worker;
  /** What goes on for that task: an AI changes the code or content, the checks run, and so on. */
  step: Forge['step'];
  /** The live page of the project when the release is switched on for it, or null. */
  live: string | null;
  /** The script of the owner that tests the live site after a release, when there is one. */
  script: string | undefined;
  check: () => void;
  /** Has Forge go on with the change that the task has, and correct it. */
  mend?: () => void;
  discard: () => void;
  /** Gives the changes to one file of this task. */
  patch: (path: string) => Promise<Patch>;
  /** Reveals the worktree folder in Finder. */
  reveal?: () => void;
  /** Opens the worktree folder on this Mac. */
  openFolder?: () => void;
  /** Reads the pictures of the change. */
  pictures?: (id: number) => Promise<Pair[]>;
  /** Asks GitHub for the preview of a pushed change. */
  preview?: (id: number) => Promise<Preview>;
  /** Opens that preview in the browser of the user. */
  visit?: (id: number) => void;
  /** Writes the note under the task, and has the agent revise its change as the note asks. */
  revise?: (note: string) => Promise<boolean>;
}) {
  // A change is gone for good with its folder, so the button asks once more.
  const [sure, setSure] = useState(false);
  const [copiedBranch, setCopiedBranch] = useState(false);
  // What the agent should change. Null while its form is shut.
  const [note, setNote] = useTyped<string | null>(
    spot(project.name, 'task', task.id, 'revise'),
    null,
  );
  const who = maker === 'beacon' ? 'Beacon' : 'Forge';
  const did = task.forged;
  const can = able(task, project);
  const here = at === task.id;
  if (!did && !can && !here) return null;
  // While its checks run, and while it is corrected, a change is on the board already and can
  // be read.
  const checking = here && step === 'checks';
  const fixing = here && step === 'fix';
  const reading = here && step === 'read';
  const pushing = here && step === 'push';
  // The change is on GitHub then, and the main branch gets it or has it.
  const releasing = here && (step === 'release' || step === 'trial');
  // The branch is on GitHub, and gh makes the pull request for it.
  const opening = here && step === 'open';
  const seen = !here || checking || fixing || reading || pushing || releasing || opening;
  const change = did?.ok && seen ? did : null;
  const local = change && !change.cleared;
  const canRevise = !one && local && can;
  const canCheck = local && !here;
  const fixed = mended(did);
  const kept = unrevised(did);
  const read = second(did);
  const review = change?.review;
  const lastReview = review?.read && review.then === 'fixed' ? review.again : review;
  const sent = shipped(did);
  const out = launched(did, releasing);
  const trial = did?.ok && did.released?.ok ? did.released.trial : undefined;
  const pull = pulled(did);
  const first = watched(did);
  const checks = did?.ok ? did.checks : undefined;
  const printed = printout(checks);
  const proved = printout(trial?.end);
  const busy = locked || at !== null;
  const again = !one && can && !here && next(task, project, at, worker)?.act !== 'code';
  const cure = !one && mend ? remedy(task, project) : null;
  const quote = (path: string, line: number) => {
    // The form can be shut, and only a field that is drawn takes the focus.
    flushSync(() => setNote((now) => quoted(now, path, line)));
    const field = document.getElementById(`revise-${task.id}`) as HTMLTextAreaElement | null;
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  };

  const removing = local && sure;
  const buttons = removing ? (
    <>
      <button
        type="button"
        className="button"
        disabled={busy}
        onClick={() => {
          setSure(false);
          discard();
        }}
      >
        Yes, remove its folder and branch on this Mac
      </button>
      <button type="button" className="button" onClick={() => setSure(false)}>
        Keep it
      </button>
    </>
  ) : (
    <>
      {local && (
        <button type="button" className="button" disabled={busy} onClick={() => setSure(true)}>
          Discard the change
        </button>
      )}
      {again && (
        <button
          type="button"
          className="button"
          disabled={locked || workerAt !== null || stop !== null}
          onClick={start}
        >
          {offer(task, workerAt, worker)}
        </button>
      )}
    </>
  );

  return (
    <div className="work">
      {view !== 'checks' && (
        <Panel title="Change" right={did?.ok && !here && buttons}>
          <div className="body">
            <div className="words" aria-live="polite">
              {here && !seen && (
                <p className="note">
                  {`${who} is at work on this task. This can take a few minutes. You can leave this screen, and the work goes on.`}
                </p>
              )}
              {fixing && (
                <p className="note">
                  {`${who} corrects its change now. This can take a few minutes. You can leave this screen, and the work goes on.`}
                </p>
              )}
              {did && seen && <p className={did.ok ? 'note' : 'note problem'}>{outcome(did)}</p>}
              {kept && !here && <p className="note problem">{kept}</p>}
              {!did && !here && <p className="note">{unmade(worker)}</p>}
              {can && !here && stop && <p className="note">{stop}</p>}
              {can && !here && worker !== maker && workerAt !== null && (
                <p className="note">{refusal('busy', String(workerAt), worker)}</p>
              )}
              {at !== null && !here && <p className="note">{refusal('busy', String(at), maker)}</p>}
            </div>
            {change && !here && (reveal || openFolder || revise) && (
              <div className="row work-tools">
                {preview && visit && change.pushed?.ok && !change.released?.ok && (
                  <Previewed
                    key={change.pushed.commit}
                    id={task.id}
                    pushed={change.pushed.at}
                    ask={preview}
                    visit={visit}
                  />
                )}
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(change.branch).then(
                      () => setCopiedBranch(true),
                      () => setCopiedBranch(false),
                    );
                  }}
                >
                  {copiedBranch ? 'Branch copied' : 'Copy branch'}
                </button>
                {local && reveal && (
                  <button type="button" className="button" onClick={reveal}>
                    Reveal in Finder
                  </button>
                )}
                {local && openFolder && (
                  <button type="button" className="button" onClick={openFolder}>
                    Open folder
                  </button>
                )}
                {revise && canRevise && !stop && note === null && (
                  <button
                    type="button"
                    className="button"
                    disabled={busy}
                    onClick={() => setNote('')}
                  >
                    {`Revise with ${who}`}
                  </button>
                )}
              </div>
            )}
            {note !== null && revise && canRevise && (
              <form
                className="words revise-box"
                onSubmit={(event: FormEvent) => {
                  event.preventDefault();
                  if (!note.trim()) return;
                  void revise(note).then((ok) => ok && setNote(without<string | null>(note, null)));
                }}
              >
                <label htmlFor={`revise-${task.id}`}>{`What should ${who} change?`}</label>
                <textarea
                  id={`revise-${task.id}`}
                  rows={2}
                  maxLength={NOTE}
                  value={note}
                  placeholder="e.g. Keep the existing padding and add a test for empty input."
                  onChange={(event) => setNote(event.target.value)}
                  disabled={busy}
                />
                <p className="hint">{`${who} goes on with the change that is here now.`}</p>
                <div className="row">
                  <button type="submit" className="button primary" disabled={busy || !note.trim()}>
                    {`Send note to ${who}`}
                  </button>
                  <button type="button" className="button" onClick={() => setNote(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}
            {change && (
              <ul className="files" aria-label="Changed files">
                {change.files.map((file) => (
                  // A new change is a new list: a row that was open must not show the old text.
                  <File
                    key={`${change.at} ${file.path}`}
                    file={file}
                    ask={local ? patch : undefined}
                    alone={change.files.length === 1}
                    worker={worker}
                    quote={revise && canRevise && !stop && !busy ? quote : undefined}
                  />
                ))}
              </ul>
            )}
            {change && change.more > 0 && <p className="about">{rest(change.more)}</p>}
            {!one && can && !here && !stop && (
              <More title={`What ${who} does`}>
                <Bullets text={pledge(did?.ok === true, live, script, maker)} />
              </More>
            )}
          </div>
        </Panel>
      )}
      {!view && change && pictures && (
        <Compare
          key={change.pictures?.at ?? change.at}
          id={task.id}
          pictures={change.pictures}
          taking={here && step === 'pictures'}
          ask={pictures}
        />
      )}
      {view !== 'files' && change && (
        <Panel
          title="Checks"
          right={
            canCheck && (
              <div className="row">
                {cure && (
                  <button
                    type="button"
                    className={
                      view === 'checks' && !change.pushed?.ok ? 'button primary' : 'button'
                    }
                    disabled={busy || stop !== null}
                    onClick={mend}
                  >
                    {cure}
                  </button>
                )}
                <button type="button" className="button" disabled={busy} onClick={check}>
                  {recheck(checks)}
                </button>
              </div>
            )
          }
        >
          <div aria-live="polite">
            {checking ? (
              <p className="body note">
                GritShip runs the checks of the project on a copy of this change now, shut in. This
                can take a few minutes. You can leave this screen, and the checks go on.
              </p>
            ) : (
              <>
                <div className="body">
                  {checks?.ran && checks.workflow && (
                    <p className={checks.workflow.status === 'passed' ? 'note' : 'note problem'}>
                      {checks.workflow.status === 'passed'
                        ? 'Browser workflow passed.'
                        : checks.workflow.status === 'failed'
                          ? 'Browser workflow failed at step ' + checks.workflow.step + '.'
                          : 'Browser workflow unavailable. Check the static build and starting page.'}
                    </p>
                  )}
                  <p className={amiss(checks) ? 'note problem' : 'note'}>{verdict(checks)}</p>
                  {sited(did) && <p className="note">{sited(did)}</p>}
                  {did?.ok && did.regression && (
                    <p className="note">
                      The original suite passed. Adding {did.regression.file} reproduced the
                      failure. The test passed with the fix.
                    </p>
                  )}
                  {did?.ok && did.prevention && (
                    <p className="note">
                      {did.prevention.state === 'incomplete' ? (
                        'Radar could not finish checking for the same cause. It can retry on a later scan.'
                      ) : (
                        <>
                          Radar checked for the same cause. {did.prevention.cause} The search for{' '}
                          <code>{did.prevention.symbol}</code> matched {did.prevention.matches}{' '}
                          source {did.prevention.matches === 1 ? 'line' : 'lines'}.{' '}
                          {did.prevention.state === 'filed' ? (
                            <a href={to(project.name, { on: 'task', id: did.prevention.task })}>
                              View task #{did.prevention.task}
                            </a>
                          ) : did.prevention.state === 'covered' ? (
                            'A similar task already exists or was declined.'
                          ) : (
                            'Radar reported no other confirmed occurrence.'
                          )}
                        </>
                      )}
                    </p>
                  )}
                  {switched(checks).map((said) => (
                    <p className="note problem" key={said}>
                      {said}
                    </p>
                  ))}
                </div>
                {rows(checks).length > 0 && (
                  <ul className="checks">
                    {rows(checks).map((row) => (
                      <li key={row.name}>
                        <span className="path mono">{named(row.name)}</span>
                        <span className={`lines ${row.state}`}>{row.said}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="body">
                  {printed && (
                    // What a check printed is shown as text. Nothing in it is run or read as a page.
                    <pre ref={toEnd} tabIndex={0} aria-label="What it printed">
                      {plain(printed)}
                    </pre>
                  )}
                  {fixed && !fixing && <p className="note">{fixed}</p>}
                  <More title="What the checks run on">
                    <p className="about">
                      {`The checks run on a copy of what ${who} left. What you changed in the folder by hand since is not in the copy.`}
                    </p>
                  </More>
                </div>
              </>
            )}
          </div>
        </Panel>
      )}
      {view !== 'files' && change && (reading || read) && (
        <Panel title="Code review">
          <div className="body" aria-live="polite">
            {reading ? (
              <p className="note">
                A second AI model reads the change now. This can take a few minutes. You can leave
                this screen, and the work goes on.
              </p>
            ) : (
              read && (
                <>
                  <p className={read.open ? 'note problem' : 'note'}>{read.said}</p>
                  {lastReview?.read && <Criteria rows={lastReview.criteria} />}
                  {read.found.length > 0 && (
                    <ol className="found">
                      {read.found.map((one, n) => (
                        // Two findings can have the same words.
                        <li key={`${n} ${one}`}>{one}</li>
                      ))}
                    </ol>
                  )}
                </>
              )
            )}
          </div>
        </Panel>
      )}
      {view !== 'files' && sent && (!here || pushing || releasing || opening) && (
        <Panel title="GitHub">
          <div className="body" aria-live="polite">
            {pushing ? (
              <p className="note">
                GritShip commits the change and pushes its branch to GitHub now.
                {live !== null ? '' : ' Nothing reaches the main branch.'}
              </p>
            ) : releasing && !out ? (
              // The few seconds before the main branch has the change.
              <p className="note">
                {live === ''
                  ? 'GritShip is pushing this change to the main branch without a live page check.'
                  : 'The branch of the task is on GitHub. GritShip now looks at the live page, and then pushes the change to the main branch.'}
              </p>
            ) : opening ? (
              <p className="note">
                The branch of the task is on GitHub. GritShip now makes the pull request there.
              </p>
            ) : (
              <p className={sent.problem ? 'note problem' : 'note'}>{sent.said}</p>
            )}
            {first && !here && (
              <>
                <p className="note">{first.said}</p>
                <ol className="found">
                  {first.list.map((one) => (
                    <li key={one}>{one}</li>
                  ))}
                </ol>
              </>
            )}
            {out && <p className={out.problem ? 'note problem' : 'note'}>{out.said}</p>}
            {switched(trial?.end, trial?.script).map((said) => (
              <p className="note problem" key={said}>
                {said}
              </p>
            ))}
            {proved && (
              // What the script printed is shown as text, like the words of a check.
              <pre ref={toEnd} tabIndex={0} aria-label="What your script printed">
                {plain(proved)}
              </pre>
            )}
            {pull && <p className={pull.problem ? 'note problem' : 'note'}>{pull.said}</p>}
            {did?.ok && did.opened?.ok && !did.opened.end && (
              <a href={to(project.name, { on: 'pulls' })}>Review with Sentinel</a>
            )}
          </div>
        </Panel>
      )}
    </div>
  );
}
