import type { FC } from 'react';
import type { Screen } from './desk';
import { Head } from './Parts';
import './agents.css';

/** The agent that finds the work: its runs. */
export const RadarScreen: FC<Screen> = () => <Head title="Radar" dot="radar" />;
