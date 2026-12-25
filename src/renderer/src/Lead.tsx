import type { Task } from '../../shared/board';
import type { Forge } from '../../shared/forge';
import type { Helm, Round } from '../../shared/helm';
import type { Release } from '../../shared/release';
import { moment } from './planning';
import { ahead, busy, caution, duty, errand, queue, rhythm, told, wrong } from './steering';

/**
 * Helm for one project: its switch, the switch with which it gives Forge tasks, what it did
 * lately, and the button that has it look now.
 */
export function Lead({
  helm,
  release,
  smith,
  tasks,
  stop,
  doing,
  paused,
  said,
  turn,
  give,
  look,
}: {
  helm: Helm;
  /**
   * The release switch of the project. Null for a project without a repo, and until the app said
   * how it stands. The switch for Forge is not there then: nobody could say how far a change goes.
   */
  release: Release | null;
  /** What Forge does now, also when the user started it. */
  smith: Forge;
  /** The tasks on the board. Helm names a task by its number. */
  tasks: readonly Pick<Task, 'id' | 'title'>[];
  /** Why Helm cannot look now, or null when it can. */
  stop: string | null;
  /** What the user asked for and what is on its way: a turn of one of the switches, or a look. */
  doing: 'turn' | 'give' | 'look' | null;
  /** True while the screen does something that a look must wait for. */
  paused: boolean;
  /** What a look or a turn of a switch came to, when there is something to say. */
  said: { text: string; problem: boolean } | null;
  turn: (on: boolean) => void;
  /** Turns the switch with which Helm gives Forge tasks. */
  give: (on: boolean) => void;
  look: () => void;
}) {
  const atWork = helm.busy || doing === 'look';
  const gives = release !== null && helm.forge.on;
  const limit = caution(release?.on ? release.url : null);
  const entry = (round: Round) => (
    <li key={round.at} className={wrong(round) ? 'no' : ''}>
      <span className="by">{moment(round.at)}</span>
      <p>{told(round, tasks)}</p>
    </li>
  );

  return (
    <section className="plan helm" aria-label="Helm">
      <header>
        <h2>Helm</h2>
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={helm.on}
          aria-label="Helm works by itself for this project"
          disabled={doing === 'turn'}
          onClick={() => turn(!helm.on)}
        />
        <span className="about" aria-hidden="true">
          {helm.on ? 'On' : 'Off'}
        </span>
      </header>
      <p className="about">{duty(helm.pace)}</p>

      <div className="told" aria-live="polite">
        <p className="note">{rhythm(helm.on, helm.pace, gives)}</p>
        <p className="note">{atWork ? busy(gives) : queue(helm.waits.length, helm.pace)}</p>
        {stop && <p className="note">{stop}</p>}
        {said && <p className={said.problem ? 'note problem' : 'note'}>{said.text}</p>}
      </div>

      {release && (
        <section className="give" aria-label="Helm and Forge">
          <header>
            <h3>Tasks for Forge</h3>
            <button
              type="button"
              role="switch"
              className="switch"
              aria-checked={gives}
              aria-label="Helm gives Forge tasks of this project by itself"
              disabled={doing === 'give'}
              onClick={() => give(!gives)}
            />
            <span className="about" aria-hidden="true">
              {gives ? 'On' : 'Off'}
            </span>
          </header>
          {/* This changes while Forge works, step by step, also when nobody touches the screen. */}
          <div aria-live="polite">
            {gives && <p className="note">{ahead(helm, smith, tasks)}</p>}
          </div>
          {errand(gives, helm.pace).map((text) => (
            <p className="about" key={text}>
              {text}
            </p>
          ))}
          <p className={limit.problem ? 'note problem' : 'note'}>{limit.text}</p>
        </section>
      )}

      {helm.rounds.length > 0 && (
        <ol className="rounds" aria-label="The last round of Helm">
          {helm.rounds.slice(0, 1).map(entry)}
        </ol>
      )}
      {helm.rounds.length > 1 && (
        <details className="shut">
          <summary>Earlier rounds</summary>
          <ol className="rounds">{helm.rounds.slice(1).map(entry)}</ol>
        </details>
      )}

      <div className="actions">
        <button
          type="button"
          className="button"
          disabled={atWork || doing !== null || paused || stop !== null}
          onClick={look}
        >
          {atWork ? 'Helm is at work…' : 'Have Helm look now'}
        </button>
      </div>
    </section>
  );
}
