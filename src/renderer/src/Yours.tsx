import { useState, type FormEvent } from 'react';
import type { Agent, Agents, Limits, Often, Source, Words } from '../../shared/agents';
import type { Helm } from '../../shared/helm';
import type { Services } from '../../shared/services';
import {
  ABOUT,
  BROKEN,
  BY_HAND,
  called,
  full,
  halt,
  hints,
  intro,
  offer,
  OFTEN,
  pledge,
  rule,
  stands,
  type Now,
} from './owning';
import { blocked } from './reading';
import { lookedUp, NAMES, READS } from './serving';
import { coming } from './steering';

const CHOICES: readonly Often[] = ['never', 'day', 'week'];

/** The services that are switched on for the project, so that they can be chosen for an agent. */
const there = (services: Services | null) =>
  (Object.keys(NAMES) as Source[]).filter((what) => services?.[what]);

/** What the user can do with these agents. The app is told the number of one, and never its name. */
interface Acts {
  run: (id: number) => void;
  /** True when it was added. */
  add: (words: Words) => Promise<boolean>;
  /** True when it was changed. */
  change: (id: number, words: Words) => Promise<boolean>;
  remove: (id: number) => void;
  pace: (id: number, often: Often) => void;
  reads: (id: number, what: Source, on: boolean) => void;
}

/**
 * The name and the assignment of an agent, to write or to change. The fields take more letters
 * than the app does: a field that stops would cut a pasted text, and nobody would be told.
 */
function Form({
  id,
  words = { name: '', assignment: '' },
  limits,
  locked,
  refused,
  does,
  save,
  leave,
}: {
  /** What tells its fields from those of the other forms. */
  id: string;
  words?: Words;
  limits: Limits;
  locked: boolean;
  /** Why the words were not kept, when they were not. */
  refused: string | null;
  /** What its button says. */
  does: string;
  save: (words: Words) => Promise<boolean>;
  /** Closes a form that changes an agent. */
  leave?: () => void;
}) {
  const [name, setName] = useState(words.name);
  const [assignment, setAssignment] = useState(words.assignment);
  const hint = hints(limits);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!(await save({ name, assignment }))) return;
    if (leave) return leave();
    setName('');
    setAssignment('');
  };

  return (
    <form className="words" onSubmit={(event) => void send(event)}>
      <label htmlFor={`name-${id}`}>Name</label>
      <input
        id={`name-${id}`}
        aria-describedby={`name-hint-${id}`}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <p className="about" id={`name-hint-${id}`}>
        {hint.name}
      </p>
      <label htmlFor={`assignment-${id}`}>Assignment</label>
      <textarea
        id={`assignment-${id}`}
        aria-describedby={`assignment-hint-${id}`}
        rows={6}
        value={assignment}
        onChange={(event) => setAssignment(event.target.value)}
      />
      <p className="about" id={`assignment-hint-${id}`}>
        {hint.assignment}
      </p>
      <div aria-live="polite">{refused && <p className="note problem">{refused}</p>}</div>
      <div className="row">
        <button
          type="submit"
          className="button"
          disabled={locked || !name.trim() || !assignment.trim()}
        >
          {does}
        </button>
        {leave && (
          <button type="button" className="button" onClick={leave}>
            Leave it as it is
          </button>
        )}
      </div>
    </form>
  );
}

/** One agent: its words, how its last run ended, when Helm starts the next one, and its buttons. */
function Item({
  agent,
  limits,
  atWork,
  free,
  next,
  services,
  locked,
  refused,
  run,
  change,
  remove,
  pace,
  reads,
}: Omit<Acts, 'add'> & {
  agent: Agent;
  limits: Limits;
  atWork: boolean;
  /** True when a run can begin now. */
  free: boolean;
  /** When Helm starts the next run, or why it starts none. Null until the app said that. */
  next: string | null;
  services: Services | null;
  /** True while a change to these agents is on its way. */
  locked: boolean;
  /** Why something was not done with this agent, when it was not. */
  refused: string | null;
}) {
  const [editing, setEditing] = useState(false);
  const [sure, setSure] = useState(false);
  const { id } = agent;
  const said = stands(agent, atWork);

  return (
    <section className="card" aria-label={agent.name}>
      <header>
        <h3>{agent.name}</h3>
        {atWork && <span className="pill yes">At work</span>}
      </header>
      {editing ? (
        <Form
          id={String(id)}
          words={agent}
          limits={limits}
          locked={locked}
          refused={refused}
          does="Save the change"
          save={(words) => change(id, words)}
          leave={() => setEditing(false)}
        />
      ) : (
        <p className="asked">{agent.assignment}</p>
      )}
      <div className="words">
        <label htmlFor={`often-${id}`}>Helm starts it</label>
        <select
          id={`often-${id}`}
          value={agent.often}
          disabled={locked}
          onChange={(event) =>
            pace(id, CHOICES.find((often) => often === event.target.value) ?? 'never')
          }
        >
          {CHOICES.map((often) => (
            <option key={often} value={often}>
              {OFTEN[often]}
            </option>
          ))}
        </select>
      </div>
      {there(services).map((what) => (
        <div className="choice" key={what}>
          <button
            type="button"
            role="switch"
            className="switch"
            aria-checked={agent[what]}
            aria-label={`${agent.name} reads ${NAMES[what]}`}
            disabled={locked}
            onClick={() => reads(id, what, !agent[what])}
          />
          <span aria-hidden="true">Reads {NAMES[what]}</span>
        </div>
      ))}
      {/* These change when Helm has the agent run, also when nobody touches the screen. */}
      <div className="told" aria-live="polite">
        {next && <p className="note">{next}</p>}
        <p className={said.problem ? 'note problem' : 'note'}>{said.text}</p>
        {!atWork &&
          lookedUp(agent.last, 'This agent').map((text) => (
            <p className="note" key={text}>
              {text}
            </p>
          ))}
        {refused && !editing && <p className="note problem">{refused}</p>}
      </div>
      {!editing && (
        <div className="row">
          <button
            type="button"
            className="button primary"
            disabled={atWork || !free}
            onClick={() => run(id)}
          >
            {offer(atWork)}
          </button>
          <button
            type="button"
            className="button"
            disabled={atWork || locked}
            onClick={() => setEditing(true)}
          >
            Change
          </button>
          {sure ? (
            <>
              <button
                type="button"
                className="button"
                disabled={atWork || locked}
                onClick={() => {
                  setSure(false);
                  remove(id);
                }}
              >
                Yes, remove it and keep its tasks
              </button>
              <button type="button" className="button" onClick={() => setSure(false)}>
                Keep it
              </button>
            </>
          ) : (
            <button
              type="button"
              className="button"
              disabled={atWork || locked}
              onClick={() => setSure(true)}
            >
              Remove
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** The agents of the user's own for one project: the list, and the form that adds one. */
export function Yours({
  known,
  now,
  helm,
  gives,
  services,
  works,
  locked,
  refused,
  fault,
  add,
  ...acts
}: Acts & {
  /** What is known of these agents. Null until the app said it. */
  known: Agents | null;
  /** What the screen knows of the project and of what goes on. Null until the app said what is on the board. */
  now: Now | null;
  helm: Helm | null;
  /** True when Helm gives Forge tasks. */
  gives: boolean;
  /** The services of the project. Null until the app said how they stand. */
  services: Services | null;
  /** The number of the agent that is at work, or null. */
  works: number | null;
  /** True while a change to these agents is on its way. */
  locked: boolean;
  /** Why something was not done: with the agent of this number, or with a new one when it is null. */
  refused: { at: number | null; text: string } | null;
  /** What went wrong when the app was asked about these agents or for a run, if anything did. */
  fault: string | null;
}) {
  const agents = known?.agents ?? [];
  const halted = now && halt(now);
  // Where there is one agent only and it is at work, no other one waits for it.
  const alone = works !== null && agents.length === 1;

  /** When Helm starts the next run of an agent. */
  const next = ({ id, name, often }: Agent) => {
    if (often === 'never') return BY_HAND;
    const due = helm?.agents.find((one) => one.id === id)?.next;
    if (!helm || !due || !now) return null;
    const stop = blocked(now.project, now.ai);
    return coming(called(name), due, helm, { atWork: works === id, stop });
  };

  return (
    <section className="plan yours" aria-label="Your agents">
      <h2>Your agents</h2>
      {known?.readable &&
        now &&
        (agents.length
          ? [ABOUT, rule(gives), ...there(services).map((what) => READS[what])]
          : intro(now.project)
        ).map((text) => (
          <p className="about" key={text}>
            {text}
          </p>
        ))}
      {known && !known.readable && <p className="note problem">{BROKEN}</p>}
      {known && agents.length > 0 && (
        <div className="tasks">
          {agents.map((agent) => (
            <Item
              key={agent.id}
              agent={agent}
              limits={known.limits}
              atWork={works === agent.id}
              free={now !== null && halted === null}
              next={next(agent)}
              services={services}
              locked={locked}
              refused={refused?.at === agent.id ? refused.text : null}
              {...acts}
            />
          ))}
        </div>
      )}
      <div className="told" aria-live="polite">
        {fault && <p className="note problem">{fault}</p>}
        {now && agents.length > 0 && !alone && (
          <p className="note">{halted ?? pledge(now.project, now.board.room)}</p>
        )}
      </div>
      {known?.readable &&
        (agents.length < known.limits.agents ? (
          <details className="own">
            <summary>Add an agent of your own</summary>
            <Form
              id="new"
              limits={known.limits}
              locked={locked}
              refused={refused?.at === null ? refused.text : null}
              does="Add the agent"
              save={add}
            />
          </details>
        ) : (
          <p className="note">{full(known.limits)}</p>
        ))}
    </section>
  );
}
