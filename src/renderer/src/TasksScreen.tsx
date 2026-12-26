import type { FC } from 'react';
import type { Screen } from './desk';
import { Head } from './Parts';
import type { TASKS } from './route';
import './tasks.css';

/** The tasks of a project. `tab` is the view that is open. */
export const TasksScreen: FC<Screen & { tab: (typeof TASKS)[number] }> = () => (
  <Head title="Tasks" />
);
