import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Agents, Kept, Source } from '../../shared/agents';
import type { AiState } from '../../shared/ai';
import type { Beacon } from '../../shared/beacon';
import type { Board, Changed, Priority, Task } from '../../shared/board';
import type { Forge } from '../../shared/forge';
import type { Helm } from '../../shared/helm';
import type { Connection, Service } from '../../shared/mail';
import type { Project } from '../../shared/project';
import type { Release } from '../../shared/release';
import type { Services as Known } from '../../shared/services';
import type { Signal } from '../../shared/signal';
import { halt, mark, offer, told, turns, type Line } from './beaconing';
import { refusal as unstarted, unturned } from './forging';
import { Launch } from './Launch';
import { Lead } from './Lead';
import { KINDS } from './mailing';
import { called, refusal as unkept } from './owning';
import {
  doer,
  ending,
  fresh,
  held,
  outcome,
  paragraphs,
  pledge,
  rank,
  refusal,
  signed,
  split,
  tally,
  verdict,
} from './planning';
import { Reach } from './Reach';
import { blocked, trouble } from './reading';
import { Services } from './Services';
import { lookedUp } from './serving';
import { barred, refusal as unmarked, unopened, unsent } from './signaling';
import { hint, idle, timed, wait, type Timer } from './steering';
import { Work } from './Work';
import { Yours } from './Yours';

const failed = (error: unknown) =>
  trouble('failed', error instanceof Error ? error.message : String(error));

/** The parts of a task, in the order shown. */
const PARTS = [
  ['why', 'Why it matters'],
  ['evidence', 'What was seen'],
  ['todo', 'What to do'],
  ['done', 'Done when'],
] as const;

const PRIORITIES: readonly Priority[] = ['p1', 'p2', 'p3'];

/** The time between two looks of the screen at what changes by itself: the board, and what the agents do. */
const LOOK = 10_000;

/** Forge at rest. */
const IDLE: Forge = { task: null, step: null };

/** Makes a change to the board. True when it was made. */
type Change = (ask: () => Promise<Changed>) => Promise<boolean>;

/** What Forge does now, and how the user has it work. */
interface Smith {
  /** The number of the task that Forge works on, or null. */
  at: number | null;
  /** What goes on for that task: an AI changes the code, or the checks of the project run. */
  step: Forge['step'];
  /** Why Forge cannot begin now, or null when it can. */
  stop: string | null;
  /** The live page of the project when the release is switched on for it, or null. */
  live: string | null;
  /** The script of the owner that tests the live site after a release, when there is one. */
  script: string | undefined;
  start: (id: number) => void;
  /** Runs the checks of the project again on the change of a task. */
  check: (id: number) => void;
  /** Commits the change of a task and pushes its branch to GitHub. */
  push: (id: number) => void;
  /** Opens the pull request of a pushed change on GitHub, or the page there on which it is made. */
  page: (id: number) => void;
}

/** One task: its parts, what was written under it, what Forge did for it, and what the user can do with it. */
function Item({
  task,
  project,
  isNew,
  waits,
  heard,
  locked,
  change,
  forge,
}: {
  task: Task;
  project: Project;
  /** True for a task of the last run. */
  isNew: boolean;
  /** Who the task waits for: a look of Helm, or an answer of the user to Helm. */
  waits: 'helm' | 'you' | null;
  /** Who reads a comment, said where one is written. */
  heard: string;
  /** True while a change is on its way. */
  locked: boolean;
  change: Change;
  forge: Smith;
}) {
  const [words, setWords] = useState('');
  const boards = window.gritship.board;

  const say = async (event: FormEvent) => {
    event.preventDefault();
    if (await change(() => boards.comment(project.name, task.id, words))) setWords('');
  };

  return (
    <details className="task">
      <summary>
        <span className="title">{task.title}</span>
        {isNew && <span className="pill yes">New</span>}
        {task.by === 'you' && <span className="pill off">Yours</span>}
        {mark(task) && <span className="pill off">{mark(task)}</span>}
        {/* Helm starts Forge too, so the user may not know which task to open. */}
        {forge.at === task.id && <span className="pill yes">Forge is at work</span>}
        {waits === 'you' && <span className="pill no">Helm asks you</span>}
        {waits === 'helm' && <span className="pill off">Waits for Helm</span>}
        {task.closed ? (
          <span className={task.closed.as === 'done' ? 'pill yes' : 'pill off'}>
            {verdict(task.closed.as)}
          </span>
        ) : (
          <span className={task.priority === 'p1' ? 'pill no' : 'pill off'}>
            {rank(task.priority)}
          </span>
        )}
      </summary>
      <dl>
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
      {task.notes && (
        <ol className="notes" aria-label="Comments">
          {task.notes.map((note, n) => (
            <li key={n} className={note.by ?? ''}>
              <span className="by">{signed(note)}</span>
              {paragraphs(note.text).map((text, m) => (
                <p key={m}>{text}</p>
              ))}
            </li>
          ))}
        </ol>
      )}
      <Work
        task={task}
        project={project}
        at={forge.at}
        step={forge.step}
        stop={forge.stop}
        live={forge.live}
        script={forge.script}
        locked={locked}
        start={() => forge.start(task.id)}
        check={() => forge.check(task.id)}
        push={() => forge.push(task.id)}
        page={() => forge.page(task.id)}
        discard={() => void change(() => window.gritship.forge.discard(project.name, task.id))}
      />
      <form className="say" onSubmit={(event) => void say(event)}>
        <label htmlFor={`say-${task.id}`}>Your comment</label>
        <textarea
          id={`say-${task.id}`}
          rows={2}
          maxLength={1200}
          value={words}
          onChange={(event) => setWords(event.target.value)}
        />
        <p className="about">{heard}</p>
        <div className="row">
          <button type="submit" className="button" disabled={locked || !words.trim()}>
            Add the comment
          </button>
          {task.closed ? (
            <button
              type="button"
              className="button"
              disabled={locked}
              onClick={() => void change(() => boards.reopen(project.name, task.id))}
            >
              Open again
            </button>
          ) : (
            (['done', 'unwanted'] as const).map((as) => (
              <button
                key={as}
                type="button"
                className="button"
                disabled={locked}
                onClick={() => void change(() => boards.close(project.name, task.id, as))}
              >
                {verdict(as)}
              </button>
            ))
          )}
        </div>
      </form>
    </details>
  );
}

/** The form for a task of the user's own. */
function Own({ project, locked, change }: { project: Project; locked: boolean; change: Change }) {
  const [title, setTitle] = useState('');
  const [todo, setTodo] = useState('');
  const [priority, setPriority] = useState<Priority>('p2');

  const add = async (event: FormEvent) => {
    event.preventDefault();
    const own = { title, todo, priority };
    if (await change(() => window.gritship.board.add(project.name, own))) {
      setTitle('');
      setTodo('');
      setPriority('p2');
    }
  };

  return (
    <details className="own">
      <summary>Add a task of your own</summary>
      <form className="words" onSubmit={(event) => void add(event)}>
        <label htmlFor="own-title">What is to be done</label>
        <input
          id="own-title"
          maxLength={120}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <label htmlFor="own-todo">More about it, if you like</label>
        <textarea
          id="own-todo"
          rows={3}
          maxLength={1200}
          value={todo}
          onChange={(event) => setTodo(event.target.value)}
        />
        <label htmlFor="own-priority">Priority</label>
        <select
          id="own-priority"
          value={priority}
          onChange={(event) =>
            setPriority(PRIORITIES.find((one) => one === event.target.value) ?? 'p2')
          }
        >
          {PRIORITIES.map((one) => (
            <option key={one} value={one}>
              {rank(one)}
            </option>
          ))}
        </select>
        <div>
          <button type="submit" className="button" disabled={locked || !title.trim()}>
            Add the task
          </button>
        </div>
      </form>
    </details>
  );
}

/**
 * Helm, the tasks of a project, the drafts of Signal and the agents of the user's own: what the
 * user does with them, and the buttons that have the agents run.
 */
export function Tasks({
  project,
  ai,
  paused,
}: {
  project: Project;
  ai: AiState;
  /** True while the screen does something that a run must wait for. */
  paused: boolean;
}) {
  const [board, setBoard] = useState<Board | null>(null);
  // look: the app is asked what the board holds. run: Radar runs.
  const [busy, setBusy] = useState<'look' | 'run' | null>('look');
  const [problem, setProblem] = useState<string | null>(null);
  // A change of the user is quick, and a run can go on beside it.
  const [changing, setChanging] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [helm, setHelm] = useState<Helm | null>(null);
  const [steering, setSteering] = useState<'turn' | 'give' | Timer | 'look' | null>(null);
  const [said, setSaid] = useState<{ text: string; problem: boolean } | null>(null);
  // The task that Forge works on, and whether its code is changed or its checks run.
  const [forging, setForging] = useState<Forge>(IDLE);
  // What is known of Beacon. Helm starts runs of it too, so the looks ask for it.
  const [beacon, setBeacon] = useState<Beacon | null>(null);
  // True while the screen waits for a run of Beacon.
  const [seeking, setSeeking] = useState(false);
  const [fault, setFault] = useState<string | null>(null);
  // The release switch. Only this screen turns it, so the looks do not ask for it.
  const [release, setRelease] = useState<Release | null>(null);
  const [turning, setTurning] = useState(false);
  const [unreleased, setUnreleased] = useState<string | null>(null);
  // Why the script that tests a release was not taken, when it was not.
  const [unnamed, setUnnamed] = useState<string | null>(null);
  // The services of the project. Only this screen turns them, so the looks do not ask for them.
  const [services, setServices] = useState<Known | null>(null);
  const [serving, setServing] = useState(false);
  const [unserved, setUnserved] = useState<{ at: keyof Known; text: string } | null>(null);
  // What is known of Signal: its drafts, how its last run ended, and its limits.
  const [signal, setSignal] = useState<Signal | null>(null);
  // True while the screen waits for a run of Signal.
  const [reaching, setReaching] = useState(false);
  const [unreached, setUnreached] = useState<string | null>(null);
  // The draft that something is done with, and why it was not done.
  const [acting, setActing] = useState<number | null>(null);
  const [undone, setUndone] = useState<string | null>(null);
  // The mail connections of the user. They are made on the screen of the AI tools, so one look
  // is enough.
  const [connections, setConnections] = useState<Connection[]>([]);
  // What is said of the sending of a draft, by its number. Each draft has its own, so that the
  // words about one that may be out are not lost when another one goes out.
  const [posted, setPosted] = useState<Partial<Record<number, Line>>>({});
  // What is known of the agents of the user's own. Helm starts runs of them too.
  const [agents, setAgents] = useState<Agents | null>(null);
  // The one for whose run the screen waits.
  const [awaited, setAwaited] = useState<number | null>(null);
  const [unran, setUnran] = useState<string | null>(null);
  const [tending, setTending] = useState(false);
  // Why something was not done: with the agent of this number, or with a new one when it is null.
  const [untended, setUntended] = useState<{ at: number | null; text: string } | null>(null);
  // Counts what the screen learned from what the user did. An answer to a question that was
  // asked before that is older, and must not be put over it.
  const stamp = useRef(0);

  useEffect(() => {
    // The screen may be left before an answer is there.
    let shown = true;
    const {
      board: boards,
      helm: helms,
      forge: forges,
      beacon: beacons,
      signal: signals,
      agents: owned,
    } = window.gritship;
    const all = () =>
      Promise.all([
        boards.known(project.name),
        helms.known(project.name),
        forges.known(project.name),
      ]);
    // The agents change the board while the screen is open, so the screen asks again.
    const look = async () => {
      const at = stamp.current;
      try {
        const [nextBoard, nextHelm, nextForge] = await all();
        if (!shown || at !== stamp.current) return;
        setBoard(nextBoard);
        setHelm(nextHelm);
        setForging(nextForge);
      } catch {
        // The next look asks again.
      }
    };
    // Helm starts runs of Beacon, of Signal and of the agents of the user too. For Signal, the
    // limit of the day also passes by itself at midnight, and the user can correct a file by hand.
    // So the screen asks for them again, each apart from the rest, so that a fault in one does not
    // hide the others.
    const glance = async <T,>(known: (name: string) => Promise<T>, set: (next: T) => void) => {
      const at = stamp.current;
      try {
        const next = await known(project.name);
        if (shown && at === stamp.current) set(next);
      } catch {
        // The next look asks again.
      }
    };
    void (async () => {
      try {
        const [known, lead, smith] = await all();
        if (!shown) return;
        setBoard(known);
        setHelm(lead);
        // Work of Forge that began before this screen opened goes on, and the looks follow it.
        setForging(smith);
        if (known.running) {
          // A run that was started before this screen opened goes on. To ask again is to wait
          // for the same run.
          setBusy('run');
          const after = await boards.run(project.name);
          if (!shown) return;
          stamp.current++;
          setBoard(after);
        }
      } catch (error) {
        if (shown) setProblem(failed(error));
      } finally {
        if (shown) setBusy(null);
      }
    })();
    // Beacon is asked apart from the rest, so that a fault here does not hide the board.
    void (async () => {
      try {
        const light = await beacons.known(project.name);
        if (!shown) return;
        setBeacon(light);
        if (!light.running) return;
        // A run that was started before this screen opened goes on. To ask again is to wait
        // for the same run. Beacon files on the board, so the board is read again after it.
        setSeeking(true);
        const next = await beacons.run(project.name);
        const after = await boards.known(project.name);
        if (!shown) return;
        stamp.current++;
        setBeacon(next);
        setBoard(after);
      } catch (error) {
        if (shown) setFault(failed(error));
      } finally {
        if (shown) setSeeking(false);
      }
    })();
    // Signal too. It has a record of its own, so the board is not read again after its run.
    void (async () => {
      try {
        const found = await signals.known(project.name);
        if (!shown) return;
        setSignal(found);
        if (!found.running) return;
        setReaching(true);
        const next = await signals.run(project.name);
        if (!shown) return;
        stamp.current++;
        setSignal(next);
      } catch (error) {
        if (shown) setUnreached(failed(error));
      } finally {
        if (shown) setReaching(false);
      }
    })();
    // A run of one of these agents that goes on already is followed by the looks.
    void owned.known(project.name).then(
      (known) => shown && setAgents(known),
      (error: unknown) => shown && setUnran(failed(error)),
    );
    void window.gritship.release.known(project.name).then(
      (known) => shown && setRelease(known),
      // Without it the screen shows no switch, and Forge releases nothing that was not set.
      () => {},
    );
    void window.gritship.services.known(project.name).then(
      (known) => shown && setServices(known),
      // Without them the screen shows no switch. A run reads the file by itself.
      () => {},
    );
    void window.gritship.mail.known().then(
      (found) => shown && setConnections(found),
      // Without them the screen is as it is for a user who connected none.
      () => {},
    );
    const timer = setInterval(() => {
      void look();
      void glance(beacons.known, setBeacon);
      void glance(signals.known, setSignal);
      void glance(owned.known, setAgents);
    }, LOOK);
    return () => {
      shown = false;
      clearInterval(timer);
    };
  }, [project.name]);

  const run = async () => {
    setBusy('run');
    setProblem(null);
    try {
      const after = await window.gritship.board.run(project.name);
      stamp.current++;
      setBoard(after);
    } catch (error) {
      setProblem(failed(error));
    } finally {
      setBusy(null);
    }
  };

  const seek = async () => {
    setSeeking(true);
    setFault(null);
    try {
      const next = await window.gritship.beacon.run(project.name);
      // Beacon files on the board, so the board is read again.
      const after = await window.gritship.board.known(project.name);
      stamp.current++;
      setBeacon(next);
      setBoard(after);
    } catch (error) {
      setFault(failed(error));
    } finally {
      setSeeking(false);
    }
  };

  const reach = async () => {
    setReaching(true);
    setUnreached(null);
    try {
      const next = await window.gritship.signal.run(project.name);
      stamp.current++;
      setSignal(next);
    } catch (error) {
      setUnreached(failed(error));
    } finally {
      setReaching(false);
    }
  };

  // Has one agent of the user's own run.
  const assign = async (id: number) => {
    setAwaited(id);
    setUnran(null);
    try {
      const next = await window.gritship.agents.run(project.name, id);
      // The agent files on the board, so the board is read again.
      const after = await window.gritship.board.known(project.name);
      stamp.current++;
      setAgents(next);
      setBoard(after);
      // Its next run is due later now.
      void window.gritship.helm.known(project.name).then(setHelm, () => {});
    } catch (error) {
      setUnran(failed(error));
    } finally {
      setAwaited(null);
    }
  };

  // Makes a change to the agents of the user's own: to the one of this number, or a new one when
  // it is null. True when it was made.
  const tend = async (at: number | null, ask: () => Promise<Kept>) => {
    setTending(true);
    setUntended(null);
    try {
      const kept = await ask();
      if (kept.ok) {
        stamp.current++;
        setAgents(kept.agents);
        // Helm says when the next run of each is due, and the change can have moved that.
        void window.gritship.helm.known(project.name).then(setHelm, () => {});
      } else if (agents) {
        setUntended({ at, text: unkept(kept.why, kept.detail, agents.limits) });
      }
      return kept.ok;
    } catch (error) {
      setUntended({ at, text: failed(error) });
      return false;
    } finally {
      setTending(false);
    }
  };

  // Does one thing with a draft of Signal. `ask` gives the reason why it was not done, or null.
  const act = async (id: number, ask: () => Promise<string | null>) => {
    setActing(id);
    setUndone(null);
    try {
      setUndone(await ask());
    } catch (error) {
      setUndone(failed(error));
    } finally {
      // Something can be on its way for another draft by now, and that one stays off.
      setActing((now) => (now === id ? null : now));
    }
  };

  const close = (id: number, as: 'sent' | 'dismissed') =>
    act(id, async () => {
      const marked = await window.gritship.signal.mark(project.name, id, as);
      if (!marked.ok) return unmarked(marked.why, marked.detail);
      stamp.current++;
      setSignal(marked.signal);
      // Helm counts the drafts that wait, and there is one less.
      void window.gritship.helm.known(project.name).then(setHelm, () => {});
      return null;
    });

  // Opens a draft in the mail program of the user, or the page of its address in the browser.
  const show = (id: number, what: 'mail' | 'page') =>
    act(id, async () =>
      (await window.gritship.signal[what](project.name, id)) ? null : unopened(what),
    );

  // Sends one draft. The app marks it as sent when the server took it.
  const send = async (id: number, service: Service) => {
    const say = (line?: Line) => setPosted((all) => ({ ...all, [id]: line }));
    say({ text: `GritShip gives the email to ${KINDS[service].name}…`, problem: false });
    await act(id, async () => {
      // Without an answer of the app nobody knows what came of it.
      const sent = await window.gritship.signal
        .send(project.name, id, service)
        .catch(() => ({ ok: false, why: 'unsure', detail: null }) as const);
      if (sent.ok) {
        stamp.current++;
        setSignal(sent.signal);
        say();
      } else say({ text: unsent(service, sent.why, sent.detail), problem: true });
      return null;
    });
  };

  const change: Change = async (ask) => {
    setChanging(true);
    setRefused(null);
    try {
      const changed = await ask();
      if (changed.ok) {
        stamp.current++;
        setBoard(changed.board);
        // Helm counts the tasks that wait for it, and the change may be one more.
        void window.gritship.helm.known(project.name).then(setHelm, () => {});
      } else setRefused(refusal(changed.why, changed.detail));
      return changed.ok;
    } catch (error) {
      setRefused(failed(error));
      return false;
    } finally {
      setChanging(false);
    }
  };

  // Has Forge change the code for a task, or only run the checks again on the change it has,
  // or only push that change.
  const forge = async (id: number, step: 'code' | 'checks' | 'push') => {
    // What the screen asked before this moment is older than what it knows now.
    stamp.current++;
    setForging({ task: id, step });
    setRefused(null);
    try {
      const forges = window.gritship.forge;
      const ask = step === 'code' ? forges.work : step === 'checks' ? forges.check : forges.push;
      const did = await ask(project.name, id);
      stamp.current++;
      if (did.ok) setBoard(did.board);
      else setRefused(unstarted(did.why, did.detail));
    } catch (error) {
      setRefused(failed(error));
    } finally {
      // Forge can be at work on another task: then that was why it did not begin on this one.
      void window.gritship.forge.known(project.name).then(setForging, () => setForging(IDLE));
    }
  };

  // Opens the pull request of a pushed change on GitHub, or the page on which the user makes it.
  const page = async (id: number) => {
    setRefused(null);
    try {
      if (!(await window.gritship.forge.page(project.name, id))) {
        setRefused('This task has no pushed change to make a pull request for.');
      }
    } catch (error) {
      setRefused(failed(error));
    }
  };

  // Switches the release on or off. To switch it on, the app looks at the live page first.
  const launch = async (on: boolean, url: string) => {
    setTurning(true);
    setUnreleased(null);
    try {
      const did = await window.gritship.release.turn(project.name, on, url);
      setRelease(did.release);
      if (!did.ok) setUnreleased(unturned(did.why));
    } catch (error) {
      setUnreleased(failed(error));
    } finally {
      setTurning(false);
    }
  };

  // Names the script that tests the live site after a release. An empty name takes it away.
  const choose = async (script: string) => {
    setUnnamed(null);
    try {
      const did = await window.gritship.release.script(project.name, script);
      setRelease(did.release);
      if (!did.ok) setUnnamed(unturned(did.why));
    } catch (error) {
      setUnnamed(failed(error));
    }
  };

  // Switches a service on or off for the project.
  const serve = async (what: Source, on: boolean) => {
    setServing(true);
    setUnserved(null);
    try {
      setServices(await window.gritship.services[what](project.name, on));
    } catch (error) {
      setUnserved({ at: what, text: failed(error) });
    } finally {
      setServing(false);
    }
  };

  // Switches the measuring of the live page on or off. It can save the address of that page, which
  // the part "Release" shows too.
  const time = async (on: boolean, url: string) => {
    setServing(true);
    setUnserved(null);
    try {
      const did = await window.gritship.services.speed(project.name, on, url);
      setServices(did.services);
      setRelease(did.release);
      if (!did.ok) setUnserved({ at: 'speed', text: unturned(did.why) });
    } catch (error) {
      setUnserved({ at: 'speed', text: failed(error) });
    } finally {
      setServing(false);
    }
  };

  // Turns the switch of Helm, or one of those with which Helm has other agents work.
  const turn = async (which: 'turn' | 'give' | Timer, on: boolean) => {
    setSteering(which);
    setSaid(null);
    try {
      const helms = window.gritship.helm;
      const next = await helms[which === 'give' ? 'forge' : which](project.name, on);
      stamp.current++;
      setHelm(next);
    } catch (error) {
      setSaid({ text: failed(error), problem: true });
    } finally {
      setSteering(null);
    }
  };

  const look = async () => {
    setSteering('look');
    setSaid(null);
    const before = helm?.rounds[0]?.at;
    try {
      const next = await window.gritship.helm.round(project.name);
      const after = await window.gritship.board.known(project.name);
      stamp.current++;
      setHelm(next);
      setBoard(after);
      // A round in which Helm did something is in its list. Of any other, the user is told here.
      if (next.rounds[0]?.at === before) {
        setSaid({ text: idle(next.waits.length, next.forge.on, timed(next)), problem: false });
      }
    } catch (error) {
      setSaid({ text: failed(error), problem: true });
    } finally {
      setSteering(null);
    }
  };

  const stop = board ? held(project, ai, board) : null;
  // The page that GritShip measures for Radar: the engine takes the same one.
  const live = project.repo ? (release?.url ?? null) : project.site;
  // Helm starts runs of Radar too, so a run can go on that this screen did not start.
  const atWork = busy === 'run' || board?.running === true;
  const beaconAtWork = seeking || beacon?.running === true;
  const signalAtWork = reaching || signal?.running === true;
  const own = agents?.agents.find((agent) => agent.running || agent.id === awaited) ?? null;
  // All of these run one at a time here, to spare the AI plan of the user.
  const now =
    board && beacon
      ? {
          project,
          ai,
          board,
          last: beacon.last,
          atWork: beaconAtWork,
          radar: atWork,
          signal: signalAtWork,
          own: own?.name ?? null,
          reading: paused,
          fault,
        }
      : null;
  const { open, closed } = split(board?.tasks ?? []);
  const item = (task: Task) => (
    <Item
      key={task.id}
      task={task}
      project={project}
      // A task that the user closed is dealt with, so it is not shown as new.
      isNew={!task.closed && fresh(task, board?.last ?? null, beacon?.last ?? null, agents?.agents)}
      waits={wait(task, helm?.waits ?? [])}
      heard={hint(helm?.on === true)}
      locked={changing}
      change={change}
      forge={{
        at: forging.task,
        step: forging.step,
        // A reading replaces what the agents work from, so Forge waits for it like Radar.
        stop: !ai.models
          ? trouble('ai', null)
          : paused
            ? 'Forge waits while GritShip reads the project.'
            : null,
        live: release?.on ? release.url : null,
        script: release?.script,
        start: (id) => void forge(id, 'code'),
        check: (id) => void forge(id, 'checks'),
        push: (id) => void forge(id, 'push'),
        page: (id) => void page(id),
      }}
    />
  );

  return (
    <>
      {helm && (
        <Lead
          helm={helm}
          release={project.repo ? release : null}
          smith={forging}
          works={{
            beacon: { atWork: beaconAtWork, stop: blocked(project, ai) },
            signal: { atWork: signalAtWork, stop: barred(ai) },
          }}
          tasks={board?.tasks ?? []}
          // Its work needs no tool that reads the web or the repo: any AI that is ready can do it.
          stop={ai.models ? null : trouble('ai', null)}
          doing={steering}
          paused={paused}
          said={said}
          turn={(on) => void turn('turn', on)}
          give={(on) => void turn('give', on)}
          run={(which, on) => void turn(which, on)}
          look={() => void look()}
        />
      )}
      {project.repo && release && (
        <Launch
          // A new saved address is a new start for what the field shows.
          key={release.url ?? ''}
          release={release}
          doing={turning}
          said={unreleased}
          turn={(on, url) => void launch(on, url)}
          unnamed={unnamed}
          choose={(script) => void choose(script)}
        />
      )}
      {services && (
        <Services
          services={services}
          repo={project.repo !== null}
          page={live}
          released={project.repo !== null && release?.on === true}
          connected={connections.some(({ service }) => service === 'gmail')}
          doing={serving}
          said={unserved}
          turn={(what, on) => void serve(what, on)}
          time={(on, url) => void time(on, url)}
        />
      )}
      <section className="plan" aria-label="Tasks">
        <h2>Tasks</h2>
        {/* Said above the list: the task that it is about can stand far from the end. */}
        <div aria-live="polite">{refused && <p className="note problem">{refused}</p>}</div>
        {open.length > 0 && <div className="tasks">{open.map(item)}</div>}
        {board && <Own project={project} locked={changing} change={change} />}
        {closed.length > 0 && (
          <details className="shut">
            <summary>{tally(closed.length)}</summary>
            <div className="tasks">{closed.map(item)}</div>
          </details>
        )}

        <div className="told" aria-live="polite">
          {/* Also said above tasks of the user: those do not come from a run. */}
          {board && !board.last && busy === null && !atWork && (
            <p className="note">Radar has not run for this project yet.</p>
          )}
          {board?.last && !atWork && (
            <p className={board.last.ok ? 'note' : 'note problem'}>{outcome(board.last)}</p>
          )}
          {!atWork &&
            lookedUp(board?.last, 'Radar').map((text) => (
              <p className="note" key={text}>
                {text}
              </p>
            ))}
          {atWork && (
            <p className="note">
              Radar is at work. This can take a few minutes. You can leave this screen, and the run
              goes on.
            </p>
          )}
          {problem && <p className="note problem">{problem}</p>}
          {board && busy === null && !atWork && (
            <p className="note">
              {stop ??
                (beaconAtWork
                  ? turns('Radar', 'Beacon')
                  : signalAtWork
                    ? turns('Radar', 'Signal')
                    : own
                      ? turns('Radar', called(own.name))
                      : pledge(
                          project,
                          board.room,
                          services?.github,
                          services?.speed && live !== null,
                        ))}
            </p>
          )}
          {/* What is said of Beacon stands under what is said of Radar. */}
          {now
            ? told(now).map((line, n) => (
                <p key={n} className={line.problem ? 'note problem' : 'note'}>
                  {line.text}
                </p>
              ))
            : fault && <p className="note problem">{fault}</p>}
        </div>

        <div className="actions">
          <button
            type="button"
            className="button primary"
            disabled={
              busy !== null ||
              atWork ||
              beaconAtWork ||
              signalAtWork ||
              own !== null ||
              paused ||
              !board ||
              stop !== null
            }
            onClick={() => void run()}
          >
            {atWork ? 'Radar is at work…' : 'Run Radar now'}
          </button>
          <button
            type="button"
            className="button"
            disabled={beaconAtWork || !now || halt(now) !== null}
            onClick={() => void seek()}
          >
            {offer(beaconAtWork)}
          </button>
        </div>
      </section>
      <Reach
        now={
          signal && {
            signal,
            ai,
            atWork: signalAtWork,
            radar: atWork,
            beacon: beaconAtWork,
            own: own?.name ?? null,
            reading: paused,
            fault: unreached,
          }
        }
        fault={unreached}
        acting={acting}
        refused={undone}
        connections={connections}
        posted={posted}
        run={() => void reach()}
        mail={(id) => void show(id, 'mail')}
        page={(id) => void show(id, 'page')}
        mark={(id, as) => void close(id, as)}
        send={(id, service) => void send(id, service)}
      />
      <Yours
        known={agents}
        now={
          board && {
            project,
            ai,
            board,
            other: atWork ? 'Radar' : beaconAtWork ? 'Beacon' : signalAtWork ? 'Signal' : null,
            own: own?.name ?? null,
            reading: paused,
          }
        }
        helm={helm}
        gives={project.repo !== null && helm?.forge.on === true}
        services={services}
        works={own?.id ?? null}
        locked={tending}
        refused={untended}
        fault={unran}
        run={(id) => void assign(id)}
        add={(words) => tend(null, () => window.gritship.agents.add(project.name, words))}
        change={(id, words) =>
          tend(id, () => window.gritship.agents.change(project.name, id, words))
        }
        remove={(id) => void tend(id, () => window.gritship.agents.remove(project.name, id))}
        pace={(id, often) =>
          void tend(id, () => window.gritship.agents.pace(project.name, id, often))
        }
        reads={(id, what, on) =>
          void tend(id, () => window.gritship.agents.reads(project.name, id, what, on))
        }
      />
    </>
  );
}
