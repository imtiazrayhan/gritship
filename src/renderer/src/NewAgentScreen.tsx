import type { FC } from 'react';
import type { Screen } from './desk';
import { Head } from './Parts';
import './own.css';

/** The form for an agent of the user. It sets the address when the agent was added. */
export const NewAgentScreen: FC<Screen> = () => <Head title="Add agent" />;
