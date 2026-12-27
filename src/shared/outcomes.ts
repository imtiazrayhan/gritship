export const managedKey = /^gritship-(activation|signup)-[a-f0-9]{16}$/;
export type ExperimentMetric = 'conversion' | 'activation';
export interface Opportunity {
  metric: ExperimentMetric;
  baseline: number;
  weekly: number;
  minimum: number;
  days: number;
  feasible: boolean;
  goal: boolean;
  gap: number;
}
export interface Safety {
  invalid: number;
  control: { exposed: number; errors: number };
  variant: { exposed: number; errors: number };
}
export type Source = 'posthog' | 'stripe' | 'sentry';
export interface PostHogConfig {
  source: 'posthog';
  region: 'us' | 'eu';
  project: string;
  visit: string;
  signup: string;
  activation: string;
  experiment?: {
    metric?: ExperimentMetric;
    startedAt?: number;
    flag: string;
    control: string;
    variant: string;
    start: string;
    days: number;
    minimum: number;
  };
}
export interface StripeConfig {
  source: 'stripe';
  currency: string;
}
export interface SentryConfig {
  source: 'sentry';
  organization: string;
  project: string;
  region: 'us' | 'eu' | 'global';
}
export type Config = PostHogConfig | StripeConfig | SentryConfig;
export interface Rate {
  total: number;
  success: number;
}
export interface Funnel {
  conversion: Rate;
  activation: Rate;
  retention: Rate;
}
export interface Arm {
  exposed: number;
  converted: number;
  errors: number;
}
export interface ExperimentData {
  safety?: Safety;
  control: Arm;
  variant: Arm;
  complete: boolean;
}
export interface PostHogData {
  source: 'posthog';
  current: Funnel;
  previous: Funnel;
  experiment?: ExperimentData;
}
export interface Revenue {
  source: 'stripe';
  mrr: number;
  subscriptions: number;
  cancelled: number;
  churn: Rate;
  net: number;
  previousNet: number;
}
export interface Errors {
  source: 'sentry';
  current: number;
  previous: number;
  unresolved: number;
}
export type Data = PostHogData | Revenue | Errors;
export type Metric = 'conversion' | 'activation' | 'retention' | 'mrr' | 'churn' | 'errors' | 'net';
export interface Goal {
  metric: Metric;
  target: number;
  deadline: string;
  baseline: number;
  at: string;
}
export interface Reading {
  config: Config;
  data: Data;
  checked: string;
  failed: boolean;
  stale: boolean;
}
export interface Finding {
  declinePoints?: number;
  metric: Metric;
  key: string;
  title: string;
  detail: string;
  task?: number;
  priority: 'p1' | 'p2';
  baseline?: number;
  after?: number;
  event?: string;
}
export interface Automation {
  growth?: true;
  target?: Opportunity;

  flag: string;
  phase: 'ready' | 'design' | 'launching' | 'running' | 'stopping' | 'promoting' | 'paused';
  error?: string;
  history: {
    target?: Opportunity;
    reason?: string;
    task?: number;
    flag: string;
    at: string;
    decision: 'winner' | 'loser' | 'inconclusive' | 'hold' | 'stopped';
    control: Arm;
    variant: Arm;
  }[];
}
export interface Outcomes {
  opportunities?: Opportunity[];
  automation?: Automation;
  readings: Reading[];
  goal: Goal | null;
  findings: Finding[];
  experiment?: { decision: 'wait' | 'inconclusive' | 'hold' | 'winner' | 'loser'; reason: string };
  error: string | null;
}
export interface OutcomeActions {
  automation(name: string, token: string | null, scope?: 'growth'): Promise<Outcomes>;
  known(name: string): Promise<Outcomes>;
  connect(name: string, config: Config, token: string): Promise<Outcomes>;
  refresh(name: string, source: Source): Promise<Outcomes>;
  disconnect(name: string, source: Source): Promise<Outcomes>;
  goal(
    name: string,
    goal: { metric: Metric; target: number; deadline: string } | null,
  ): Promise<Outcomes>;
  experiment(name: string, experiment: PostHogConfig['experiment'] | null): Promise<Outcomes>;
}
