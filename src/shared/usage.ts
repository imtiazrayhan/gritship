import type { EngineName } from './ai';

/** Aggregate AI token and run counts over a window or project. */
export interface UsageBucket {
  runs: number;
  input: number;
  cached: number;
  output: number;
  byEngine: Record<EngineName, number>;
}

/** The AI plan usage that the AI tools screen shows: today, and 7 days in all and by project. */
export interface UsageSummary {
  today: UsageBucket;
  week: UsageBucket;
  byProject: Record<string, UsageBucket>;
}
