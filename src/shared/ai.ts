// What the app's main process and its page tell each other about the AI tools.
// Types only: the page gets no code from here.

export type EngineName = 'agy' | 'claude' | 'codex';

/** How much of the weekly limit of a plan is used, as the tool of that plan said it. */
export interface Week {
  /** The share that is used, in percent: a whole number from 0 to 100. */
  used: number;
  /** When the limit starts again, as an ISO date. Null when the tool named no time. */
  resets: string | null;
}

/** What is known about one AI tool on this Mac. */
export interface ToolState {
  /** The version that the tool reports. Null when the tool is not installed. */
  version: string | null;
  /** Null when the tool gave no clear answer. `said` then holds its own words. */
  signedIn: boolean | null;
  said: string | null;
  /** True when the tool can be given jobs. */
  ready: boolean;
  /**
   * What the tool said of the weekly limit. agy says it at each look. Claude Code says it with
   * a job, so this is what its last job got while the app runs. Not there, or null, when the
   * tool said nothing.
   */
  week?: Week | null;
}

export interface ClaudeState extends ToolState {
  /** False when the installed version lacks restricted mode, which every job needs. */
  current: boolean;
  /** The plan that Claude Code reports, such as "max". */
  plan: string | null;
}

export interface CodexState extends ToolState {
  /** True only after the owner chose to give jobs to ChatGPT. */
  enabled: boolean;
  current: boolean;
  node: boolean;
  /** The plan and model choices the CLI reported after opt-in. */
  plan?: string | null;
  available?: string[];
}

export interface AgyState extends ToolState {
  /** true: this version kept to its limits in the test. false: it broke one. null: not tested. */
  limits: boolean | null;
  /** The limit that it broke, or why the test could not run. */
  limitsWhy: string | null;
}

export type Role = 'board' | 'coder' | 'reviewer';

/** The models of each role, in the order tried. */
export type Models = Record<Role, string[]> & { quick?: string[]; draft?: string[] };

export interface AiState {
  claude: ClaudeState;
  agy: AgyState;
  codex?: CodexState;
  /** Null while no tool is ready. */
  models: Models | null;
}
