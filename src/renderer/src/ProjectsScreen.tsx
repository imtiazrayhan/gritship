import type { FC } from 'react';
import type { AiState } from '../../shared/ai';
import type { Project } from '../../shared/project';
import { Head } from './Parts';
import './settings.css';

/** What App.tsx knows of the projects on this Mac. */
export interface Projects {
  ai: AiState;
  /** Null until the app said which there are. */
  projects: readonly Project[] | null;
  /** Why the list is not there, or that the address named a project that is not on this Mac. */
  said: string | null;
  /** Has the list read again, after a project was added. */
  load: () => Promise<void>;
}

/** The projects on this Mac, and the form for a new one. */
export const ProjectsScreen: FC<Projects> = () => <Head title="Projects" />;
