import type { ReactNode } from 'react';
import type { Task } from '../../shared/board';
import type { Forge } from '../../shared/forge';
import type { Helm, Round } from '../../shared/helm';
import type { Release } from '../../shared/release';
import type { Line } from './beaconing';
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

/** What every part of Helm is told: what is known of Helm, and what the user asked for. */
interface Told {
  helm: Helm;
  /**
   * The release switch of the project. Null for a project without a repo, and until the app said
   * how it stands. Helm gives Forge no task then: nobody could say how far a change goes.
   */
  release: Release | null;
  /** What the user asked for and what is on its way: a turn of one of the switches, or a look. */
  doing: 'turn' | 'give' | Timer | 'look' | null;
}

/** True when Helm gives Forge tasks. */
const gives = ({ helm, release }: Pick<Told, 'helm' | 'release'>) =>
  release !== null && helm.forge.on;
/** True while a round goes on, also one that the user asked for a moment ago. */
const atWork = ({ helm, doing }: Pick<Told, 'helm' | 'doing'>) => helm.busy || doing === 'look';

/** The switch of Helm itself, and what Helm does and waits for now. On the screen of Helm. */
export function Itself({
  stop,
  said,
  turn,
  ...told
}: Told & {
  /** Why Helm cannot look now, or null when it can. */
  stop: string | null;
  /** What a look or a turn of a switch came to, when there is something to say. */
  said: Line | null;
  turn: (on: boolean) => void;
}) {
  const { helm, doing } = told;
  const others = timed(helm);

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
        <p className="note">{rhythm(helm.on, helm.pace, gives(told), others)}</p>
        <p className="note">
          {atWork(told) ? busy(gives(told), others) : queue(helm.waits.length, helm.pace)}
        </p>
        {stop && <p className="note">{stop}</p>}
        {said && <p className={said.problem ? 'note problem' : 'note'}>{said.text}</p>}
      </div>
    </section>
  );
}

/**
 * The switch with which Helm gives Forge tasks. On the screen of Forge. It draws nothing without
 * the release switch.
 */
export function Give({
  smith,
  tasks,
  give,
  ...told
}: Told & {
  /** What Forge does now, also when the user started it. */
  smith: Forge;
  /** The tasks on the board. Helm names a task by its number. */
  tasks: readonly Pick<Task, 'id' | 'title'>[];
  give: (on: boolean) => void;
}) {
  const { helm, release, doing } = told;
  if (!release) return null;
  const limit = caution(release.on ? release.url : null, release.script);

  return (
    <Extra
      agent="Forge"
      title="Tasks for Forge"
      label="Helm gives Forge tasks of this project by itself"
      on={gives(told)}
      turning={doing === 'give'}
      turn={give}
      next={ahead(helm, smith, tasks)}
      words={errand(gives(told), helm.pace)}
    >
      <p className={limit.problem ? 'note problem' : 'note'}>{limit.text}</p>
    </Extra>
  );
}

/** The switch with which Helm has Beacon or Signal run. On the screen of that agent. */
export function Every({
  which,
  works,
  run,
  ...told
}: Told & {
  which: Timer;
  /** Whether the agent is at work now, and why no run of it can begin with the AI tools as they are. */
  works: { atWork: boolean; stop: string | null };
  run: (which: Timer, on: boolean) => void;
}) {
  const { helm, doing } = told;

  return (
    <Extra
      agent={NAMES[which]}
      title={`Runs of ${NAMES[which]}`}
      label={`Helm has ${NAMES[which]} run for this project by itself`}
      on={helm[which].on}
      turning={doing === which}
      turn={(on) => run(which, on)}
      next={upcoming(which, { ...helm, busy: atWork(told) }, works)}
      words={routine(which, helm[which].on, helm.pace, gives(told))}
    />
  );
}

/** What Helm did in its last rounds, the newest first. On the screen of Helm. */
export function Rounds({
  helm,
  tasks,
}: Pick<Told, 'helm'> & { tasks: readonly Pick<Task, 'id' | 'title'>[] }) {
  const entry = (round: Round) => (
    <li key={round.at} className={wrong(round) ? 'no' : ''}>
      <span className="by">{moment(round.at)}</span>
      <p>{told(round, tasks)}</p>
    </li>
  );

  return (
    <>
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
    </>
  );
}

/** The button that has Helm look now. On the screen of Helm. */
export function LookNow({
  stop,
  paused,
  look,
  ...told
}: Pick<Told, 'helm' | 'doing'> & {
  stop: string | null;
  /** True while the screen does something that a look must wait for. */
  paused: boolean;
  look: () => void;
}) {
  return (
    <div className="actions">
      <button
        type="button"
        className="button"
        disabled={atWork(told) || told.doing !== null || paused || stop !== null}
        onClick={look}
      >
        {atWork(told) ? 'Helm is at work…' : 'Have Helm look now'}
      </button>
    </div>
  );
}
