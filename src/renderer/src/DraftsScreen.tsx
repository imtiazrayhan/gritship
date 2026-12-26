import type { FC } from 'react';
import type { Screen } from './desk';
import './drafts.css';
import { Head } from './Parts';
import type { DRAFTS } from './route';

/**
 * The drafts of Signal, and one of them open. `tab` is the view that is open. `id` is the draft,
 * or null for the first one of the tab. Project.tsx gives null also for a draft that is gone.
 */
export const DraftsScreen: FC<
  Screen & { tab: (typeof DRAFTS)[number]; id: number | null }
> = () => <Head title="Drafts" />;
