import type { FC } from 'react';
import type { Screen } from './desk';
import { Head } from './Parts';
import './agents.css';

/** The agent that finds search improvements: its runs and its switch. */
export const BeaconScreen: FC<Screen> = () => <Head title="Beacon" dot="beacon" />;
