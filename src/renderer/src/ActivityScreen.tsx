import type { FC } from 'react';
import type { Screen } from './desk';
import './overview.css';
import { Head } from './Parts';
import type { Who } from './route';

/** What the agents did, day by day. `who` is the one whose lines are shown, or null for all. */
export const ActivityScreen: FC<Screen & { who: Who | null }> = () => <Head title="Activity" />;
