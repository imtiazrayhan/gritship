import type { AiState } from './ai';
import type { Added, Project } from './project';

/** Everything that the page can ask the app for. */
export interface Bridge {
  ai: {
    state(): Promise<AiState>;
    /** Runs agy's limits test: six small jobs on the user's Google plan. */
    testAgy(): Promise<AiState>;
  };
  projects: {
    list(): Promise<Project[]>;
    /** Makes a project from a link. For a repo this clones it, which can take minutes. */
    add(link: string): Promise<Added>;
  };
}
