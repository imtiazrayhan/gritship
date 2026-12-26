import { useState, type FormEvent } from 'react';
import type { Own, Priority } from '../../shared/board';
import type { Desk, Screen } from './desk';
import { Head, Panel, Said } from './Parts';
import { rank, refused } from './planning';
import { to } from './route';
import './tasks.css';

const PRIORITIES: readonly Priority[] = ['p1', 'p2', 'p3'];

/** Adds a task of the user, optionally marks it Forge-ready and starts Forge, and opens it. */
export async function add(
  { project, acts }: Desk,
  own: Own,
  options: { auto?: boolean; startForge?: boolean } = {},
): Promise<void> {
  const here = location.hash;
  const id = await acts.addTask(own);
  if (id === null) return;
  if (project.repo && (options.auto || options.startForge)) {
    await acts.editTask(id, { auto: true });
  }
  if (options.startForge && project.repo) acts.forge(id, 'code');
  // The user can be on another screen by now, and stays there.
  if (location.hash === here) location.hash = to(project.name, { on: 'task', id });
}

/** The form for a task of the user. */
export function NewTaskScreen({ desk, state }: Screen) {
  const [title, setTitle] = useState('');
  const [todo, setTodo] = useState('');
  const [priority, setPriority] = useState<Priority>('p2');
  const [auto, setAuto] = useState(false);
  const [startNow, setStartNow] = useState(false);
  const why = state.said.task;
  const hasRepo = Boolean(desk.project.repo);

  const send = (event: FormEvent) => {
    event.preventDefault();
    void add(
      desk,
      { title, todo, priority },
      { auto: hasRepo && auto, startForge: hasRepo && startNow },
    );
  };

  return (
    <>
      <Head
        title="Add task"
        back={{ href: to(desk.project.name, { on: 'tasks', tab: 'open' }), text: 'Tasks' }}
      />
      <Said line={why ? { text: refused(why, null), problem: true } : null} />
      <Panel label="Your task">
        <form className="body words new-task" onSubmit={send}>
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
            rows={5}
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
          {hasRepo && (
            <div className="task-options">
              <label className="check">
                <input
                  type="checkbox"
                  checked={auto || startNow}
                  onChange={(event) => {
                    setAuto(event.target.checked);
                    if (!event.target.checked) setStartNow(false);
                  }}
                />
                <span>Forge can do this alone</span>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={startNow}
                  onChange={(event) => {
                    setStartNow(event.target.checked);
                    if (event.target.checked) setAuto(true);
                  }}
                />
                <span>Start Forge immediately after adding</span>
              </label>
            </div>
          )}
          <div className="row">
            <button
              type="submit"
              className="button primary"
              disabled={state.doing.task !== undefined || !title.trim()}
            >
              {hasRepo && startNow ? 'Add & start Forge' : 'Add the task'}
            </button>
          </div>
        </form>
      </Panel>
    </>
  );
}
