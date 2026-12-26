import type { FC } from 'react';
import type { Screen } from './desk';
import { Head } from './Parts';
import './drafts.css';

/** The agent that finds people who are worth one email: its runs and its switch. */
export const SignalScreen: FC<Screen> = () => <Head title="Signal" dot="signal" />;
