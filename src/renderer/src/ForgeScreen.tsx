import type { FC } from 'react';
import type { Screen } from './desk';
import { Head } from './Parts';
import './agents.css';

/** The agent that changes the code: its latest changes, and what it may do by itself. */
export const ForgeScreen: FC<Screen> = () => <Head title="Forge" dot="forge" />;
