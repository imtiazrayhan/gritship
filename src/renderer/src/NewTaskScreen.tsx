import type { FC } from 'react';
import type { Screen } from './desk';
import { Head } from './Parts';
import './tasks.css';

/** The form for a task of the user. It sets the address when the task was added. */
export const NewTaskScreen: FC<Screen> = () => <Head title="Add task" />;
