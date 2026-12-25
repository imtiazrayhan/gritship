import type { ReactNode } from 'react';
import type { Task } from '../../shared/board';
import type { Forge } from '../../shared/forge';
import type { Helm, Round } from '../../shared/helm';
import type { Release } from '../../shared/release';
import { moment } from './planning';
import {
  ahead,
  busy,
  caution,
  duty,
  errand,
  NAMES,
  queue,
  rhythm,
  routine,
  timed,
  TIMERS,
  told,
  upcoming,
  wrong,
  type Timer,
} from './steering';

/**
 * One thing that Helm does behind a switch of its own: the switch, what comes next while it is
 * on, and what follows from it. That stands there before the user turns the switch on.
 */
function Extra({
  agent,
  title,
  label,
  on,
  turning,
  turn,
  next,
  words,
  children,
}: {
  /** The agent that Helm has work. */
  agent: string;
  title: string;
  /** What the switch is for, for a screen reader. */
  label: string;
  on: boolean;
  /** True while a turn of the switch is on its way. */
  turning: boolean;
  turn: (on: boolean) => void;
  next: string;
  words: string[];
  children?: ReactNode;
}) {
  return (
    <section className="give" aria-label={`Helm and ${agent}`}>
      <header>
        <h3>{title}</h3>
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={on}
          aria-label={label}
          disabled={turning}
          onClick={() => turn(!on)}
        />
        <span className="about" aria-hidden="true">
          {on ? 'On' : 'Off'}
        </span>
      </header>
      {/* This changes while the agent works, also when nobody touches the screen. */}
      <div aria-live="polite">{on && <p className="note">{next}</p>}</div>
      {words.map((text) => (
        <p className="about" key={text}>
          {text}
        </p>
      ))}
      {children}
    </section>
  );
}

/**
 * Helm for one project: its switch, the switches with which it gives Forge tasks and has Beacon
 * and Signal run, what it did lately, and the button that has it look now.
 */
export function Lead({
  helm,
  release,
  smith,
  works,
  tasks,
  stop,
  doing,
  paused,
  said,
  turn,
  give,
  run,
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
  /**
   * Whether Beacon and Signal are at work now, also when the user started them, and why no run
   * of theirs can begin with the AI tools as they are. Null when one can.
   */
  works: Record<Timer, { atWork: boolean; stop: string | null }>;
  /** The tasks on the board. Helm names a task by its number. */
  tasks: readonly Pick<Task, 'id' | 'title'>[];
  /** Why Helm cannot look now, or null when it can. */
  stop: string | null;
  /** What the user asked for and what is on its way: a turn of one of the switches, or a look. */
  doing: 'turn' | 'give' | Timer | 'look' | null;
  /** True while the screen does something that a look must wait for. */
  paused: boolean;
  /** What a look or a turn of a switch came to, when there is something to say. */
  said: { text: string; problem: boolean } | null;
  turn: (on: boolean) => void;
  /** Turns the switch with which Helm gives Forge tasks. */
  give: (on: boolean) => void;
  /** Turns the switch with which Helm has Beacon or Signal run. */
  run: (which: Timer, on: boolean) => void;
  look: () => void;
}) {
  const atWork = helm.busy || doing === 'look';
  const gives = release !== null && helm.forge.on;
  const others = timed(helm);
  const limit = caution(release?.on ? release.url : null, release?.script);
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
        <p className="note">{rhythm(helm.on, helm.pace, gives, others)}</p>
        <p className="note">{atWork ? busy(gives, others) : queue(helm.waits.length, helm.pace)}</p>
        {stop && <p className="note">{stop}</p>}
        {said && <p className={said.problem ? 'note problem' : 'note'}>{said.text}</p>}
      </div>

      {release && (
        <Extra
          agent="Forge"
          title="Tasks for Forge"
          label="Helm gives Forge tasks of this project by itself"
          on={gives}
          turning={doing === 'give'}
          turn={give}
          next={ahead(helm, smith, tasks)}
          words={errand(gives, helm.pace)}
        >
          <p className={limit.problem ? 'note problem' : 'note'}>{limit.text}</p>
        </Extra>
      )}
      {/* The buttons of these two are there for each project, so their switches are too. */}
      {TIMERS.map((which) => (
        <Extra
          key={which}
          agent={NAMES[which]}
          title={`Runs of ${NAMES[which]}`}
          label={`Helm has ${NAMES[which]} run for this project by itself`}
          on={helm[which].on}
          turning={doing === which}
          turn={(on) => run(which, on)}
          next={upcoming(which, { ...helm, busy: atWork }, works[which])}
          words={routine(which, helm[which].on, helm.pace, gives)}
        />
      ))}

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
