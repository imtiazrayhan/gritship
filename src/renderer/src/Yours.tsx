// The parts of the screens of the user's own agents. OwnScreen.tsx and NewAgentScreen.tsx put them
// together.
import { useState, type FormEvent } from 'react';
import type { Agent, Agents, Limits, Often, Source, Words } from '../../shared/agents';
import type { Helm } from '../../shared/helm';
import type { Project } from '../../shared/project';
import type { Services } from '../../shared/services';
import {
  ABOUT,
  BROKEN,
  BY_HAND,
  called,
  full,
  GETS,
  halt,
  hints,
  intro,
  offer,
  OFTEN,
  rule,
  type Now,
} from './owning';
import { More, Panel, Paragraphs, Said, Switch } from './Parts';
import { blocked } from './reading';
import { NAMES, READS } from './serving';
import { coming } from './steering';

const CHOICES: readonly Often[] = ['never', 'day', 'week'];

/** The services that are switched on for the project, so that they can be chosen for an agent. */
const there = (services: Services | null) =>
  (Object.keys(NAMES) as Source[]).filter((what) => services?.[what]);

/** Why something was not done: with the agent of this number, or with a new one when it is null. */
type Refused = { at: number | null; text: string } | null;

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
    if (await save({ name, assignment })) leave?.();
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
      <p className="hint" id={`name-hint-${id}`}>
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
      <p className="hint" id={`assignment-hint-${id}`}>
        {hint.assignment}
      </p>
      <Said line={refused === null ? null : { text: refused, problem: true }} />
      <div className="row">
        <button
          type="submit"
          // The screen of an agent has a filled button in its head already.
          className={leave ? 'button' : 'button primary'}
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

/** What every part of one agent is told. */
interface Told {
  agent: Agent;
  /** What the page knows of the project and of what goes on. Null until the app said what is on the board. */
  now: Now | null;
  atWork: boolean;
}

/** The button that has an agent run, in the head of its screen. */
export function RunOwn({ agent, now, atWork, run }: Told & { run: (id: number) => void }) {
  return (
    <button
      type="button"
      className="button primary"
      disabled={atWork || !now || halt(now) !== null}
      onClick={() => run(agent.id)}
    >
      {offer(atWork)}
    </button>
  );
}

/** When Helm starts the next run of an agent, or why it starts none. Null until the app said that. */
function nextOf({ agent, now, atWork }: Told, helm: Helm | null): string | null {
  if (agent.often === 'never') return BY_HAND;
  const due = helm?.agents.find(({ id }) => id === agent.id)?.next;
  if (!helm || !due || !now) return null;
  return coming(called(agent.name), due, helm, { atWork, stop: blocked(now.project, now.ai) });
}

/** The words of an agent, how often Helm starts it and what it reads, with what the user can change. */
export function Own({
  helm,
  gives,
  writes,
  limits,
  services,
  locked,
  refused: all,
  change,
  remove,
  pace,
  reads,
  ...told
}: Told & {
  helm: Helm | null;
  /** True when Helm gives Forge tasks. */
  gives: boolean;
  /** True when Helm gives Beacon content tasks. */
  writes: boolean;
  limits: Limits;
  /** The services of the project. Null until the app said how they stand. */
  services: Services | null;
  /** True while a change to these agents is on its way. */
  locked: boolean;
  refused: Refused;
  /** True when it was changed. */
  change: (id: number, words: Words) => Promise<boolean>;
  remove: (id: number) => void;
  pace: (id: number, often: Often) => void;
  reads: (id: number, what: Source, on: boolean) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [sure, setSure] = useState(false);
  const { agent, atWork } = told;
  const { id, name } = agent;
  const refused = all?.at === id ? all.text : null;
  const next = nextOf(told, helm);

  return (
    <section className="tended" aria-label={name}>
      <div className="body">
        <header>
          <h3>{editing ? 'Name and assignment' : 'Assignment'}</h3>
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
          <>
            <p className="asked">{agent.assignment}</p>
            <Said line={refused === null ? null : { text: refused, problem: true }} />
            <div className="row">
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
          </>
        )}
      </div>
      <div className="pace">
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
        {/* This changes when Helm has the agent run, also when nobody touches the screen. */}
        <div aria-live="polite">{next && <p className="hint">{next}</p>}</div>
        <More title="What this choice does">
          <p className="hint">{rule(gives, writes)}</p>
        </More>
      </div>
      {there(services).map((what) => (
        <Switch
          key={what}
          label={`${name} reads ${NAMES[what]}`}
          title={`Reads ${NAMES[what]}`}
          words={GETS[what]}
          on={agent[what]}
          locked={locked}
          turn={(on) => reads(id, what, on)}
        >
          <More>
            <p className="hint">{READS[what]}</p>
          </More>
        </Switch>
      ))}
    </section>
  );
}

/** What an agent of the user's own can and cannot do, or that the record of them cannot be read. */
export function Rules({
  known,
  project,
  gives,
  writes,
}: {
  /** What is known of these agents. Null until the app said it. */
  known: Agents | null;
  project: Project;
  gives: boolean;
  writes: boolean;
}) {
  if (!known) return null;
  const words = known.agents.length ? [ABOUT, rule(gives, writes)] : intro(project);

  return (
    <Panel label="Your agents">
      {known.readable && (
        <header>
          <h2>What it can and cannot do</h2>
        </header>
      )}
      <div className="body">
        {known.readable ? <Paragraphs texts={words} /> : <p className="note problem">{BROKEN}</p>}
      </div>
    </Panel>
  );
}

/** Starter recipes for 1-click custom agent creation. */
export const RECIPES: readonly {
  label: string;
  name: string;
  assignment: string;
  /** Its work is in the issues or the code of a repo, so a website without one has no use for it. */
  repo?: true;
}[] = [
  {
    label: 'GitHub Issue Triager',
    repo: true,
    name: 'Issue triager',
    assignment:
      'Review open GitHub issues, identify reproducible bugs or high-impact user requests, and file concise tasks with clear reproduction steps and acceptance criteria.',
  },
  {
    label: 'Customer Bug Catcher (Gmail)',
    name: 'Support watch',
    assignment:
      'Read recent customer emails mentioning the product, extract bug reports, billing snags, or onboarding confusion, and file actionable tasks without including private personal data.',
  },
  {
    label: 'Pricing & Docs Drift',
    repo: true,
    name: 'Docs & pricing check',
    assignment:
      'Compare pricing tiers, feature limits, and setup instructions in docs and marketing pages against the actual codebase. File a task whenever documentation and code disagree.',
  },
  {
    label: 'Accessibility Auditor',
    name: 'Accessibility audit',
    assignment:
      'Audit interactive screens and forms for missing labels, broken keyboard navigation, poor focus states, low contrast, and unannounced status changes. Check what WCAG 2.2 added too: a focused field that a fixed header hides, a target smaller than 24 by 24 pixels close to another one, an action that works only by dragging, and a sign-in that blocks pasting a password or a code. File focused tasks for each gap.',
  },
  {
    label: 'Unannounced Features',
    repo: true,
    name: 'Feature news',
    assignment:
      'Compare what the product can do now, in its code and its changelog, with what its public pages and docs say. For each feature that a user would want and that no page names, file a content task that says which page should name it and what it does for the user. Leave out what is switched off or not finished.',
  },
  {
    label: 'Repeated Questions',
    repo: true,
    name: 'Questions to docs',
    assignment:
      'Read the GitHub issues and customer emails that you may read, and find questions that more than one person asked. Check whether the docs or the site answer each one. When they do not, file a content task with the question in plain words, the page where the answer belongs, and the place in the code that holds the answer. Name no person.',
  },
  {
    label: 'Upgrade Path',
    repo: true,
    name: 'Upgrade path',
    assignment:
      'Find each place where a user reaches a limit of their plan. Check that the message there says which limit it is and which plan lifts it, that it leads to the prices or the payment, and that the prices page states the same limit. File a task for each place that fails. Do not propose new limits, prices or plans.',
  },
];

/** The form that adds an agent, or that the project takes no more. Nothing while the record cannot be read. */
export function AddAgent({
  known,
  locked,
  refused,
  add,
  recipes,
}: {
  known: Agents | null;
  locked: boolean;
  refused: Refused;
  /** True when it was added. */
  add: (words: Words) => Promise<boolean>;
  /** Optional 1-click starter recipes to prefill name and assignment. */
  recipes?: typeof RECIPES;
}) {
  const [preset, setPreset] = useState<{ n: number; words: Words } | null>(null);
  if (!known?.readable) return null;

  return (
    <Panel label="Add an agent of your own">
      <div className="body">
        {known.agents.length < known.limits.agents ? (
          <>
            {recipes && recipes.length > 0 && (
              <div className="recipes" role="group" aria-label="Starter recipes">
                <p className="hint">Start from a recipe (or write your own below):</p>
                <div className="row">
                  {recipes.map((recipe) => (
                    <button
                      key={recipe.label}
                      type="button"
                      className="button"
                      disabled={locked}
                      onClick={() =>
                        setPreset((prev) => ({
                          n: (prev?.n ?? 0) + 1,
                          words: { name: recipe.name, assignment: recipe.assignment },
                        }))
                      }
                    >
                      {recipe.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <Form
              key={preset?.n ?? 0}
              id="new"
              words={preset?.words}
              limits={known.limits}
              locked={locked}
              refused={refused?.at === null ? refused.text : null}
              does="Add the agent"
              save={add}
            />
          </>
        ) : (
          <p className="note">{full(known.limits)}</p>
        )}
      </div>
    </Panel>
  );
}
