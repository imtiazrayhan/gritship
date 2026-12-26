import type { FC } from 'react';
import type { AiState } from '../../shared/ai';
import { Head } from './Parts';
import './settings.css';

/** What App.tsx knows of the AI tools, and how to ask again. */
export interface Tools {
  /** Null when the app could not say it. `said` then says why. */
  ai: AiState | null;
  /** What is on its way: a look at the tools, or the test of agy. */
  asking: 'check' | 'test' | null;
  /** Why the last look or test did not work, when it did not. */
  said: string | null;
  /** Looks again, or has agy tested. Only that test uses the plan of the user. */
  ask: (what: 'check' | 'test') => void;
}

/** The AI tools on this Mac, and which of them does what. */
export const ToolsScreen: FC<Tools> = () => <Head title="AI tools" />;
