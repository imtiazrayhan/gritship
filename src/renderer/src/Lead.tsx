import type { Helm, Round } from '../../shared/helm';
import { moment } from './planning';
import { duty, queue, rhythm, told } from './steering';

const entry = (round: Round) => (
  <li key={round.at} className={round.heard?.ok === false || round.radar?.ok === false ? 'no' : ''}>
    <span className="by">{moment(round.at)}</span>
    <p>{told(round)}</p>
  </li>
);

/** Helm for one project: its switch, what it did lately, and the button that has it look now. */
export function Lead({
  helm,
  stop,
  doing,
  paused,
  said,
  turn,
  look,
}: {
  helm: Helm;
  /** Why Helm cannot look now, or null when it can. */
  stop: string | null;
  /** What the user asked for and what is on its way: a turn of the switch, or a look. */
  doing: 'turn' | 'look' | null;
  /** True while the screen does something that a look must wait for. */
  paused: boolean;
  /** What a look or a turn of the switch came to, when there is something to say. */
  said: { text: string; problem: boolean } | null;
  turn: (on: boolean) => void;
  look: () => void;
}) {
  const atWork = helm.busy || doing === 'look';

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
        <p className="note">{rhythm(helm.on, helm.pace)}</p>
        <p className="note">
          {atWork
            ? 'Helm is at work. This can take a few minutes. You can leave this screen, and it goes on.'
            : queue(helm.waits.length, helm.pace)}
        </p>
        {stop && <p className="note">{stop}</p>}
        {said && <p className={said.problem ? 'note problem' : 'note'}>{said.text}</p>}
      </div>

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
