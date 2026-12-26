import type { Screen } from './desk';
import { Head } from './Parts';
import { to } from './route';
import './tasks.css';

/**
 * One task, with the change of Forge and the comments. Project.tsx draws this only while the task
 * is there, or while the app did not say yet what is there. `task` is missing only then.
 */
export function TaskScreen({ desk, state, id }: Screen & { id: number }) {
  const task = state.facts.board?.tasks.find((one) => one.id === id);

  return (
    <Head
      title={task?.title ?? `Task ${id}`}
      back={{ href: to(desk.project.name, { on: 'tasks', tab: 'open' }), text: 'Tasks' }}
    />
  );
}
