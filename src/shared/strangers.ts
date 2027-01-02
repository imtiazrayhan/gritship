import type { Task } from './board';

/**
 * True for a page that Beacon proposed after a search of the web, and that it can write without the
 * owner. In full autonomy Helm begins on it and Sentinel merges it. GritShip writes these fields, and
 * copies none of them from what it read: `agent` is Beacon's only on a task of a run of Beacon, and of
 * its runs only the one on the web files tasks with `outside`. So no page, issue or mail can make
 * another task look like one. Tasks from before there was a `kind` have none.
 */
export const searched = ({ agent, kind, outside }: Pick<Task, 'agent' | 'kind' | 'outside'>) =>
  agent === 'growth' && kind !== 'code' && outside?.able === true;

/**
 * True for a task that strangers had a part in and on which the owner begins. Only a page from a
 * search is none, and only while the board gives it as `auto`, which it does in full autonomy. One from
 * issues or mail, or from an agent of the owner that reads such words, is one in each mode.
 */
export const foreign = (task: Parameters<typeof searched>[0] & Partial<Pick<Task, 'auto'>>) =>
  task.outside !== undefined && !(task.auto && searched(task));

/**
 * True when the request of a job on this task holds words of strangers: its own words, or the sources
 * of its page. Such a job must not decide how it is judged, so each hold on its change counts.
 */
export const strangersIn = (task?: Pick<Task, 'outside' | 'sources'>) =>
  task?.outside !== undefined || !!task?.sources?.length;
