/** Aggregate AI token and run counts over a window or project. */
export interface UsageBucket {
  runs: number;
  input: number;
  cached: number;
  output: number;
  byEngine: {
    claude: number;
    agy: number;
  };
}

/** One calendar day of aggregate AI usage (YYYY-MM-DD, local Mac calendar). */
export interface UsageDay extends UsageBucket {
  day: string;
}

/** Rolling 14-day AI plan usage summary shown in AI Tools and project Overview. */
export interface UsageSummary {
  today: UsageBucket;
  week: UsageBucket;
  byProject: Record<string, UsageBucket>;
  days: UsageDay[];
}
