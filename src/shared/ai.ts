// What the app's main process and its page tell each other about the AI tools.
// Types only: the page gets no code from here.

/** What is known about one AI tool on this Mac. */
export interface ToolState {
  /** The version that the tool reports. Null when the tool is not installed. */
  version: string | null;
  /** Null when the tool gave no clear answer. `said` then holds its own words. */
  signedIn: boolean | null;
  said: string | null;
  /** True when the tool can be given jobs. */
  ready: boolean;
}

export interface ClaudeState extends ToolState {
  /** False when the installed version lacks restricted mode, which every job needs. */
  current: boolean;
  /** The plan that Claude Code reports, such as "max". */
  plan: string | null;
}

export interface AgyState extends ToolState {
  /** true: this version kept to its limits in the test. false: it broke one. null: not tested. */
  limits: boolean | null;
  /** The limit that it broke, or why the test could not run. */
  limitsWhy: string | null;
}

export type Role = 'board' | 'coder' | 'reviewer';

/** The models of each role, in the order tried. */
export type Models = Record<Role, string[]>;

export interface AiState {
  claude: ClaudeState;
  agy: AgyState;
  /** Null while no tool is ready. */
  models: Models | null;
}

/** Everything that the page can ask the app for. */
export interface Bridge {
  ai: {
    state(): Promise<AiState>;
    /** Runs agy's limits test: six small jobs on the user's Google plan. */
    testAgy(): Promise<AiState>;
  };
}
