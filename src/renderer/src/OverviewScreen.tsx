import type { FC } from 'react';
import type { Screen } from './desk';
import { Head } from './Parts';
import './overview.css';

/** What waits for the user, what the agents do, and what they did last. */
export const OverviewScreen: FC<Screen> = () => <Head title="Overview" />;
