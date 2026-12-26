import type { FC } from 'react';
import type { Screen } from './desk';
import { Head } from './Parts';
import './agents.css';

/** The agent that leads the others: its rounds and its switch. */
export const HelmScreen: FC<Screen> = () => <Head title="Helm" dot="helm" />;
