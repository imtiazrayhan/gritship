import { useState } from 'react';
import type { Filed, Task } from '../../shared/board';
import type { Patch } from '../../shared/forge';
import type { Project } from '../../shared/project';
import { able, named, offer, outcome, plain, pledge, rest, shown, tally } from './forging';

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

/** What Forge did for a task, and the buttons that have it work and that take its change away. */
export function Work({
  task,
  project,
  at,
  stop,
  locked,
  start,
  discard,
}: {
  task: Task;
  project: Project;
  /** The number of the task that Forge works on now, or null. */
  at: number | null;
  /** Why Forge cannot begin now, or null when it can. */
  stop: string | null;
  /** True while a change of the user is on its way. */
  locked: boolean;
  start: () => void;
  discard: () => void;
}) {
  // A change is gone for good with its folder, so the button asks once more.
  const [sure, setSure] = useState(false);
  const did = task.forged;
  const can = able(task, project);
  if (!did && !can) return null;
  const here = at === task.id;

  return (
    <section className="work" aria-label="Forge">
      <h3>Forge</h3>
      {did && !here && <p className={did.ok ? 'note' : 'note problem'}>{outcome(did)}</p>}
      {did?.ok && !here && (
        <ul className="files" aria-label="Changed files">
          {did.files.map((file) => (
            // A new change is a new list: a row that was open must not show the old text.
            <File key={`${did.at} ${file.path}`} file={file} project={project} task={task} />
          ))}
        </ul>
      )}
      {did?.ok && !here && did.more > 0 && <p className="about">{rest(did.more)}</p>}
      <div aria-live="polite">
        {here && (
          <p className="note">
            Forge is at work on this task. This can take a few minutes. You can leave this screen,
            and the work goes on.
          </p>
        )}
        {can && !here && <p className="about">{stop ?? pledge(did?.ok === true)}</p>}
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
              Yes, remove its folder and branch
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
