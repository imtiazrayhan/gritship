import type { Task } from './board';

/**
 * True when Helm leaves a task alone because its attempts ended the same way. That ends when the
 * owner writes under the task, and when somebody has an agent work on it again.
 */
export const setAside = ({ stuck, notes, forged }: Task): boolean =>
  stuck?.aside === true &&
  !(forged && forged.at > stuck.at) &&
  !notes?.some((note) => !note.by && note.at >= stuck.at);
