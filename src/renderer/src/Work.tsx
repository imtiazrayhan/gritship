import { useState } from 'react';
import type { Filed, Task } from '../../shared/board';
import type { Forge, Patch } from '../../shared/forge';
import type { Project } from '../../shared/project';
import {
  able,
  amiss,
  launched,
  mended,
  named,
  offer,
  outcome,
  plain,
  pledge,
  printout,
  pulled,
  recheck,
  rest,
  rows,
  second,
  ship,
  shipped,
  shown,
  switched,
  tally,
  verdict,
  way,
} from './forging';

/** Shows the end of what a check printed first: the end says how it went. */
const toEnd = (box: HTMLPreElement | null) => {
  if (box) box.scrollTop = box.scrollHeight;
};

/** One changed file. Its changes are asked for when the row is opened, and not before. */
function File({ file, project, task }: { file: Filed; project: Project; task: Task }) {
  const [patch, setPatch] = useState<Patch | 'asked' | null>(null);

  const open = async () => {
    setPatch('asked');
    try {
      setPatch(await window.gritship.forge.patch(project.name, task.id, file.path));
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setPatch({ ok: false, why: 'failed', detail });
    }
  };
  const said = patch && patch !== 'asked' ? shown(patch) : null;

  return (
    <li>
      <details onToggle={(event) => event.currentTarget.open && patch === null && void open()}>
        <summary>
          <span className="path">{named(file.path)}</span>
          <span className="lines">{tally(file)}</span>
        </summary>
        <div aria-live="polite">
          {patch === 'asked' && <p className="about">GritShip asks git what changed…</p>}
          {patch && patch !== 'asked' && patch.ok && patch.text && (
            // The text of a change is shown as text. Nothing in it is run or read as a page.
            <pre tabIndex={0}>{plain(patch.text)}</pre>
          )}
          {said && <p className="about">{said}</p>}
        </div>
      </details>
    </li>
  );
}

/**
 * What Forge did for a task, how the checks of the project ended on it and where the change is,
 * with the buttons that have Forge work, that run the checks again, that push the change to
 * GitHub and that take it away. A release and a pull request are said here too.
 */
export function Work({
  task,
  project,
  at,
  step,
  stop,
  live,
  script,
  locked,
  start,
  check,
  push,
  page,
  discard,
}: {
  task: Task;
  project: Project;
  /** The number of the task that Forge works on now, or null. */
  at: number | null;
  /** What goes on for that task: an AI changes the code, the checks run, and so on. */
  step: Forge['step'];
  /** Why Forge cannot begin now, or null when it can. */
  stop: string | null;
  /** The live page of the project when the release is switched on for it, or null. */
  live: string | null;
  /** The script of the owner that tests the live site after a release, when there is one. */
  script: string | undefined;
  /** True while a change of the user is on its way. */
  locked: boolean;
  start: () => void;
  check: () => void;
  /** Commits the change and pushes its branch to GitHub. */
  push: () => void;
  /** Opens the pull request on GitHub, or the page there on which it is made. */
  page: () => void;
  discard: () => void;
}) {
  // A change is gone for good with its folder, so the button asks once more.
  const [sure, setSure] = useState(false);
  const did = task.forged;
  const can = able(task, project);
  if (!did && !can) return null;
  const here = at === task.id;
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
  const fixed = mended(did);
  const read = second(did);
  const sent = shipped(did);
  const out = launched(did, releasing);
  const trial = did?.ok && did.released?.ok ? did.released.trial : undefined;
  const pull = pulled(did);
  const offered = ship(did);
  const checks = did?.ok ? did.checks : undefined;
  const printed = printout(checks);
  const proved = printout(trial?.end);

  return (
    <section className="work" aria-label="Forge">
      <h3>Forge</h3>
      {did && seen && <p className={did.ok ? 'note' : 'note problem'}>{outcome(did)}</p>}
      {did?.ok && seen && (
        <ul className="files" aria-label="Changed files">
          {did.files.map((file) => (
            // A new change is a new list: a row that was open must not show the old text.
            <File key={`${did.at} ${file.path}`} file={file} project={project} task={task} />
          ))}
        </ul>
      )}
      {did?.ok && seen && did.more > 0 && <p className="about">{rest(did.more)}</p>}
      {did?.ok && seen && (
        <div className="checks" aria-live="polite">
          <h4>Checks of the project</h4>
          {checking ? (
            <p className="note">
              GritShip runs the checks of the project on a copy of this change now, shut in. This
              can take a few minutes. You can leave this screen, and the checks go on.
            </p>
          ) : (
            <>
              <p className={amiss(checks) ? 'note problem' : 'note'}>{verdict(checks)}</p>
              {switched(checks).map((said) => (
                <p className="note problem" key={said}>
                  {said}
                </p>
              ))}
              {rows(checks).length > 0 && (
                <ul className="steps">
                  {rows(checks).map((row) => (
                    <li key={row.name}>
                      <span className="path">{named(row.name)}</span>
                      <span className={`lines ${row.state}`}>{row.said}</span>
                    </li>
                  ))}
                </ul>
              )}
              {printed && (
                // What a check printed is shown as text. Nothing in it is run or read as a page.
                <pre ref={toEnd} tabIndex={0} aria-label="The end of what it printed">
                  {plain(printed)}
                </pre>
              )}
              {fixed && <p className="note">{fixed}</p>}
              <p className="about">
                The checks run on a copy of what Forge left. What you changed in the folder by hand
                since is not in the copy.
              </p>
            </>
          )}
        </div>
      )}
      {did?.ok && seen && (reading || read) && (
        <div className="checks" aria-live="polite">
          <h4>Second reading</h4>
          {reading ? (
            <p className="note">
              A second AI model reads the change now. This can take a few minutes. You can leave
              this screen, and the work goes on.
            </p>
          ) : (
            read && (
              <>
                <p className={read.open ? 'note problem' : 'note'}>{read.said}</p>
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
      )}
      {sent && (!here || pushing || releasing || opening) && (
        <div className="checks" aria-live="polite">
          <h4>GitHub</h4>
          {pushing ? (
            <p className="note">
              GritShip commits the change and pushes its branch to GitHub now.
              {live ? '' : ' Nothing reaches the main branch.'}
            </p>
          ) : releasing && !out ? (
            // The few seconds before the main branch has the change.
            <p className="note">
              The branch of the task is on GitHub. GritShip now looks at the live page, and then
              pushes the change to the main branch.
            </p>
          ) : opening ? (
            <p className="note">
              The branch of the task is on GitHub. GritShip now makes the pull request there.
            </p>
          ) : (
            <p className={sent.problem ? 'note problem' : 'note'}>{sent.said}</p>
          )}
          {out && <p className={out.problem ? 'note problem' : 'note'}>{out.said}</p>}
          {switched(trial?.end, trial?.script).map((said) => (
            <p className="note problem" key={said}>
              {said}
            </p>
          ))}
          {proved && (
            // What the script printed is shown as text, like the words of a check.
            <pre ref={toEnd} tabIndex={0} aria-label="The end of what your script printed">
              {plain(proved)}
            </pre>
          )}
          {pull && <p className={pull.problem ? 'note problem' : 'note'}>{pull.said}</p>}
        </div>
      )}
      <div aria-live="polite">
        {here && !checking && !fixing && !reading && !pushing && !releasing && !opening && (
          <p className="note">
            Forge is at work on this task. This can take a few minutes. You can leave this screen,
            and the work goes on.
          </p>
        )}
        {fixing && (
          <p className="note">
            Forge corrects its change now. This can take a few minutes. You can leave this screen,
            and the work goes on.
          </p>
        )}
        {can && !here && <p className="about">{stop ?? pledge(did?.ok === true, live, script)}</p>}
      </div>
      <div className="row">
        {can && (
          <button
            type="button"
            className="button"
            disabled={locked || at !== null || stop !== null}
            onClick={start}
          >
            {offer(task, at)}
          </button>
        )}
        {did?.ok && !here && (
          <button type="button" className="button" disabled={locked || at !== null} onClick={check}>
            {recheck(checks)}
          </button>
        )}
        {offered && !here && (
          <button type="button" className="button" disabled={locked || at !== null} onClick={push}>
            {offered}
          </button>
        )}
        {sent?.sent && !here && (
          // The address is made by the app itself, and opens in the browser of the user.
          <button type="button" className="button" onClick={page}>
            {way(did)}
          </button>
        )}
        {did?.ok && !here && !sure && (
          <button
            type="button"
            className="button"
            disabled={locked || at !== null}
            onClick={() => setSure(true)}
          >
            Discard the change
          </button>
        )}
        {did?.ok && !here && sure && (
          <>
            <button
              type="button"
              className="button"
              disabled={locked || at !== null}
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
        )}
      </div>
    </section>
  );
}
