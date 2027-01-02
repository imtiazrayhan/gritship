import type { FormEvent } from 'react';
import type { Own, Priority, TaskKind } from '../../shared/board';
import type { Desk, Screen } from './desk';
import { Head, Panel, Said } from './Parts';
import { rank } from './planning';
import { hashOf, to } from './route';
import { spot, useTyped, without } from './typed';
import './tasks.css';

const PRIORITIES: readonly Priority[] = ['p1', 'p2', 'p3'];
const KINDS: readonly { value: TaskKind; label: string }[] = [
  { value: 'code', label: 'Code (Forge)' },
  { value: 'content', label: 'Content (Beacon)' },
];

/**
 * Adds a task of the user, optionally marks it ready and starts Forge (code) or Beacon (content), and
 * opens it. True when it was added.
 */
export async function add(
  { project, acts }: Desk,
  own: Own,
  options: { auto?: boolean; startForge?: boolean } = {},
): Promise<boolean> {
  const here = location.hash;
  const id = await acts.addTask(own);
  if (id === null) return false;
  if (project.repo && (options.auto || options.startForge)) {
    const ready = !options.auto || (await acts.editTask(id, { auto: true }));
    if (ready && options.startForge) {
      const mode: [] | ['local'] = options.auto ? [] : ['local'];
      if (own.kind === 'content') acts.beaconWork(id, ...mode);
      else acts.forge(id, 'code', ...mode);
    }
  }
  // The user can be on another screen by now, and stays there.
  if (location.hash === here) location.hash = to(project.name, { on: 'task', id });
  return true;
}

/** The form before the user typed or chose something. */
const BLANK = {
  title: '',
  todo: '',
  priority: 'p2' as Priority,
  kind: 'code' as TaskKind,
  timing: 'board' as 'board' | 'auto' | 'now',
};

/** The form for a task of the user. */
export function NewTaskScreen({ desk, state, ai }: Screen) {
  const [typed, setTyped] = useTyped(spot(desk.project.name, 'new task'), BLANK);
  const { title, todo, priority, kind, timing } = typed;
  const change = (more: Partial<typeof BLANK>) => setTyped((now) => ({ ...now, ...more }));
  const why = state.said.task;
  const hasRepo = Boolean(desk.project.repo);
  const worker = kind === 'content' ? 'Beacon' : 'Forge';
  const startNow = hasRepo && !state.facts.helm?.one && timing === 'now';
  const saving = state.doing.task !== undefined;
  const active = kind === 'content' ? state.facts.beacon?.work?.task : state.facts.forge?.task;
  const once = !!state.facts.helm?.one;
  const unavailable = startNow && (ai?.models === null || active != null);
  const options = [
    ['board', 'Add to board', 'Save for assessment'],
    ['auto', 'Ready for Autopilot', worker + ' can do this alone'],
    ['now', 'Start now', 'Run this task once'],
  ] as const;

  const timingNote = () => {
    if (once)
      return 'This saves a task to the board. The one-time scan only works on the action you chose.';
    if (timing === 'board')
      return 'No agent starts now. With Autopilot on, Helm can assess the task later.';
    if (startNow && ai?.models === null)
      return (
        <>
          <a href={hashOf({ at: 'tools' })}>Connect an AI tool</a> to start now, or choose Add to
          board.
        </>
      );
    if (startNow && active != null)
      return (
        <>
          <a href={to(desk.project.name, { on: 'task', id: active })}>
            {worker} is working on task {active}
          </a>
          . Wait for it to finish or choose Add to board.
        </>
      );
    if (!startNow && state.facts.helm?.on === false)
      return 'Autopilot is paused. The task can be assigned when you turn it back on.';
    if (startNow)
      return (
        worker +
        ' will use your AI plan and keep the change on this Mac for your review.' +
        (state.facts.release?.on
          ? ' Automatic releases are on for this project. This run won’t release anything.'
          : '')
      );
    return (
      <>
        Autopilot can assign this task when the agent is available. The work uses your AI plan and
        can send changes to GitHub.
        {state.facts.release?.on && ' Automatic releases are on.'}
      </>
    );
  };

  const send = (event: FormEvent) => {
    event.preventDefault();
    if (saving || unavailable || !title.trim()) return;
    const own: Own =
      hasRepo && kind === 'content' ? { title, todo, priority, kind } : { title, todo, priority };
    void add(desk, own, { auto: hasRepo && !once && timing === 'auto', startForge: startNow }).then(
      (added) => added && setTyped(without(typed, BLANK)),
    );
  };

  return (
    <>
      <Head
        title="Add task"
        sub="Start with a title. You can add more details later."
        back={{ href: to(desk.project.name, { on: 'tasks', tab: 'open' }), text: 'Work' }}
      />
      <Said line={why?.at === null ? { text: why.text, problem: true } : null} />
      <Panel label="Your task">
        <form className="body words new-task" onSubmit={send}>
          <label htmlFor="own-title">What is to be done</label>
          <input
            id="own-title"
            maxLength={120}
            placeholder="For example, keep the cart after a failed payment"
            required
            value={title}
            onChange={(event) => change({ title: event.target.value })}
          />
          <details className="shut task-details">
            <summary>
              {hasRepo ? 'Details, type and priority' : 'Details and priority'}
              {hasRepo && (kind === 'content' ? ' · Content' : ' · Code')} · {rank(priority)}
            </summary>
            <div className="words">
              <label htmlFor="own-todo">More about it, if you like</label>
              <textarea
                id="own-todo"
                rows={3}
                placeholder="What happens today? What should happen instead?"
                maxLength={1200}
                value={todo}
                onChange={(event) => change({ todo: event.target.value })}
              />
              <label htmlFor="own-priority">Priority</label>
              <select
                id="own-priority"
                value={priority}
                onChange={(event) =>
                  change({ priority: PRIORITIES.find((one) => one === event.target.value) ?? 'p2' })
                }
              >
                {PRIORITIES.map((one) => (
                  <option key={one} value={one}>
                    {rank(one)}
                  </option>
                ))}
              </select>
              {hasRepo && (
                <>
                  <label htmlFor="own-kind">Type</label>
                  <select
                    id="own-kind"
                    value={kind}
                    onChange={(event) =>
                      change({
                        kind:
                          KINDS.find((one) => one.value === event.target.value)?.value ?? 'code',
                      })
                    }
                  >
                    {KINDS.map((one) => (
                      <option key={one.value} value={one.value}>
                        {one.label}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>
          </details>
          {hasRepo && !once && (
            <fieldset className="task-options" disabled={saving}>
              <legend>When should work start?</legend>
              {options.map(([value, label, detail]) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="timing"
                    aria-describedby="timing-note"
                    value={value}
                    checked={timing === value}
                    onChange={() => change({ timing: value })}
                  />
                  <span>
                    {label}
                    <small>{detail}</small>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          {hasRepo && (
            <p id="timing-note" className="hint" role="status">
              {timingNote()}{' '}
            </p>
          )}
          <div className="row">
            <button
              type="submit"
              className="button primary"
              disabled={saving || unavailable || !title.trim()}
            >
              {saving ? 'Adding…' : startNow ? `Add & start ${worker}` : 'Add the task'}
            </button>
          </div>
        </form>
      </Panel>
    </>
  );
}
