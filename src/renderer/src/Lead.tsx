import { useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { Entry } from '../../shared/activity';
import type { Task, Worker } from '../../shared/board';
import type { Forge } from '../../shared/forge';
import type { Helm, Quiet } from '../../shared/helm';
import type { Release } from '../../shared/release';
import type { Line } from './beaconing';
import { Badge, More, Said, Switch } from './Parts';
import { moment } from './planning';
import { to } from './route';
import {
  ahead,
  busy,
  cadence,
  caution,
  duty,
  errand,
  gets,
  habit,
  NAMES,
  NO_ROUND,
  partly,
  queue,
  rhythm,
  routine,
  runs,
  share,
  TAKES,
  timed,
  told,
  touched,
  upcoming,
  wrong,
  WRITES,
  type Timer,
} from './steering';
import { gist, when } from './telling';

/**
 * One thing that Helm does behind a switch of its own. The long words about it are folded away
 * and can be read before the user turns the switch on.
 */
function Extra({
  title,
  words,
  label,
  on,
  turning,
  turn,
  next,
  able,
  long,
  children,
}: {
  title: string;
  /** What the switch does, in one line. */
  words: string;
  /** What the switch is for, for a screen reader. */
  label: string;
  on: boolean;
  /** True while a turn of the switch is on its way. */
  turning: boolean;
  turn: (on: boolean) => void;
  /** What comes next while the switch is on, or why nothing does. */
  next: string;
  /** False while the switch can do nothing. Then `next` stands in the open. */
  able: boolean;
  long: readonly string[];
  /** A warning, in the open. */
  children?: ReactNode;
}) {
  return (
    <Switch title={title} words={words} label={label} on={on} locked={turning} turn={turn}>
      {/* This changes while the agent works, also when nobody touches the screen. */}
      <Said line={on && !able ? { text: next, problem: false } : null} />
      {children}
      <More>
        {on && able && <p className="note">{next}</p>}
        {long.map((text) => (
          <p className="about" key={text}>
            {text}
          </p>
        ))}
      </More>
    </Switch>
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
  doing: 'turn' | 'give' | 'content' | Timer | 'quiet' | 'look' | null;
}

/** True when Helm gives Forge tasks. */
const gives = ({ helm, release }: Pick<Told, 'helm' | 'release'>) =>
  release !== null && helm.forge.on;
/** True when Helm gives Beacon content tasks. */
const writes = ({ helm, release }: Pick<Told, 'helm' | 'release'>) =>
  release !== null && helm.content?.on === true;
/** True while a round goes on, also one that the user asked for a moment ago. */
const atWork = ({ helm, doing }: Pick<Told, 'helm' | 'doing'>) => helm.busy || doing === 'look';

/** What Helm does now, why it cannot look, and what the user's last press came to. At the top of its screen. */
export function Going({
  stop,
  said,
  ...told
}: Told & {
  /** Why Helm cannot look now, or null when it can. */
  stop: string | null;
  /** What a look or a turn of a switch came to, when there is something to say. */
  said: Line | null;
}) {
  const quiet = (text: string): Line => ({ text, problem: false });
  const waits = partly(told.helm, gives(told));
  const line = [
    ...(atWork(told) ? [quiet(busy(gives(told), timed(told.helm), writes(told)))] : []),
    ...(stop ? [quiet(stop)] : []),
    ...(waits ? [quiet(waits)] : []),
    ...(said ? [said] : []),
  ];
  return <Said line={line} />;
}

/** The switch of Helm itself. On the screen of Helm. */
export function Itself({ turn, ...told }: Told & { turn: (on: boolean) => void }) {
  const { helm, doing } = told;

  return (
    <Switch
      title="Run on autopilot"
      words={habit(helm.pace)}
      label="Helm works by itself for this project"
      on={helm.on}
      locked={doing === 'turn'}
      turn={turn}
    >
      <More>
        {[
          duty(helm.pace, helm.radar.on),
          rhythm(helm.on, helm.pace, gives(told), timed(helm), helm.radar.on, writes(told)),
          queue(helm.waits.length, helm.pace),
        ].map((text) => (
          <p className="about" key={text}>
            {text}
          </p>
        ))}
      </More>
    </Switch>
  );
}

/** What the fields hold before the user set quiet hours. */
const NIGHT: Quiet = { from: '22:00', to: '07:00' };

/** The switch for the quiet hours, with the two times. On the screen of Helm. */
export function Hours({
  helm: { quiet },
  doing,
  set,
}: Pick<Told, 'helm' | 'doing'> & { set: (hours: Quiet | null) => void }) {
  const [typed, setTyped] = useState<Quiet>(quiet ?? NIGHT);
  const same = typed.from === typed.to;
  const keep = () => {
    // A field that was emptied holds no time.
    if (!typed.from || !typed.to) return setTyped(quiet ?? NIGHT);
    if (!quiet || same || (typed.from === quiet.from && typed.to === quiet.to)) return;
    set(typed);
  };
  const field = (which: keyof Quiet, name: string) => (
    <div>
      <label htmlFor={`quiet-${which}`}>{name}</label>
      <input
        id={`quiet-${which}`}
        type="time"
        value={typed[which]}
        // While they are saved the fields stay as they are: the user goes from one to the other.
        disabled={!quiet}
        onChange={(event) => setTyped({ ...typed, [which]: event.target.value })}
        onBlur={keep}
      />
    </div>
  );

  return (
    <Switch
      title="Quiet hours"
      words="Helm starts nothing by itself between these times."
      label="Helm has quiet hours for this project"
      on={quiet !== undefined}
      locked={doing === 'quiet'}
      turn={(on) => set(on ? (same ? NIGHT : typed) : null)}
    >
      <form
        className="words hours"
        onSubmit={(event) => {
          event.preventDefault();
          keep();
        }}
      >
        {field('from', 'From')}
        {field('to', 'To')}
      </form>
      <Said line={quiet && same ? { text: 'Choose two different times.', problem: true } : null} />
    </Switch>
  );
}

/**
 * The switch with which Helm gives Forge tasks, on the screen of Forge, or Beacon content tasks, on
 * the screen of Beacon. It draws nothing without the release switch.
 */
export function Give({
  worker = 'forge',
  smith,
  tasks,
  give,
  ...told
}: Told & {
  worker?: Worker;
  /** What that agent does now, also when the user started it. */
  smith: Forge;
  /** The tasks on the board. Helm names a task by its number. */
  tasks: readonly Pick<Task, 'id' | 'title'>[];
  give: (on: boolean) => void;
}) {
  const { helm, release, doing } = told;
  if (!release) return null;
  const limit = caution(release.on ? release.url : null, release.script);
  const content = worker === 'beacon';
  const on = content ? writes(told) : gives(told);

  return (
    <Extra
      title={content ? WRITES : TAKES}
      words={share(helm.pace, worker)}
      label={`Helm gives ${content ? 'Beacon content tasks' : 'Forge tasks'} of this project by itself`}
      on={on}
      turning={doing === (content ? 'content' : 'give')}
      turn={give}
      next={ahead(helm, smith, tasks, undefined, worker)}
      able={gets(helm, smith, worker)}
      long={[...errand(on, helm.pace, worker), ...(limit.problem ? [] : [limit.text])]}
    >
      {limit.problem && <p className="note problem">{limit.text}</p>}
    </Extra>
  );
}

/** The switch with which Helm has Radar, Beacon or Signal run. On the screen of that agent. */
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
      {...cadence(which, helm.pace)}
      label={`Helm has ${NAMES[which]} run for this project by itself`}
      on={helm[which].on}
      turning={doing === which}
      turn={(on) => run(which, on)}
      next={upcoming(which, { ...helm, busy: atWork(told) }, works)}
      able={runs(which, helm, works)}
      long={routine(
        which,
        helm[which].on,
        helm.pace,
        gives(told),
        told.release ? writes(told) : undefined,
      )}
    />
  );
}

/** How many rounds show before the user asks for more. */
const FIRST = 5;

/**
 * What Helm did in its last rounds, the newest first. On the screen of Helm. Each is one line, and
 * opens to the whole of it with a link to each of its tasks.
 */
export function Rounds({
  helm,
  tasks,
  log,
  name,
}: Pick<Told, 'helm'> & {
  tasks: readonly Pick<Task, 'id' | 'title'>[];
  /** What the agents did. It names the tasks that Helm answered under. */
  log: readonly Entry[] | null;
  /** The name of the project, for the links. */
  name: string;
}) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const { rounds } = helm;
  if (!rounds.length) return <p className="body note">{NO_ROUND}</p>;
  const left = all ? 0 : rounds.length - FIRST;

  const more = () => {
    flushSync(() => setAll(true));
    // The button is gone now. Without this the next Tab would begin at the top of the page.
    list.current?.children[FIRST]?.querySelector('summary')?.focus();
  };

  return (
    <div className="list rounds">
      <ul ref={list}>
        {(all ? rounds : rounds.slice(0, FIRST)).map((round) => (
          <li key={round.at} className={wrong(round) ? 'no' : ''}>
            <details>
              <summary className="line">
                <span className="about">{when(round.at)}</span>
                <span>
                  {gist(round, log)} {wrong(round) && <Badge tone="amber">Something failed</Badge>}
                </span>
                <span className="go" aria-hidden="true">
                  ›
                </span>
              </summary>
              <div>
                <p>{told(round, tasks)}</p>
                <p className="hint">{moment(round.at)}</p>
                {touched(round, log).map((id) => (
                  <a key={id} href={to(name, { on: 'task', id })}>{`Open task ${id}`}</a>
                ))}
              </div>
            </details>
          </li>
        ))}
      </ul>
      {left > 0 && (
        <button type="button" className="foot" onClick={more}>
          {`Show ${left} more`}
        </button>
      )}
    </div>
  );
}

/** The button that has Helm look now. In the head of the screen of Helm. */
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
    <button
      type="button"
      className="button primary"
      disabled={atWork(told) || told.doing !== null || paused || stop !== null}
      onClick={look}
    >
      {atWork(told) ? 'Helm is at work…' : 'Run Helm check-in'}
    </button>
  );
}
