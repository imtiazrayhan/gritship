export type Objective = 'Build' | 'Acquire' | 'Activate' | 'Retain';
export interface Lesson {
  at: string;
  task: number;
  objective: Objective;
  result:
    | 'declined'
    | 'failed'
    | 'released'
    | 'observed'
    | 'merged'
    | 'done'
    | 'winner'
    | 'loser'
    | 'inconclusive'
    | 'stopped'
    | 'hold';
  detail: string;
  trend?: 'improved' | 'worsened' | 'unchanged';
}
export interface WorkHistory {
  id: number;
  workflow: string;
  result: Lesson['result'];
  trend?: Lesson['trend'];
  files: string[];
}
export interface Strategy {
  history?: WorkHistory[];
  observations?: {
    task: number;
    metric: import('./outcomes').Metric;
    title: string;
    event: string;
    baseline: number;
    after?: number;
  }[];
  lead?: Scout;
  budget?: WeeklyBudget;
  start: string;
  end: string;
  focus: Objective;
  reason: string;
  objectives: { objective: Objective; count: number; action: string; measure: string }[];
  weeks: {
    start: string;
    end: string;
    tasks: { id: number; objective: Objective; why: string; assessment?: string }[];
    aim: string;
  }[];
  lessons: Lesson[];
  warning?: string;
}

export type Scout = 'Radar' | 'Beacon' | 'Signal';
export interface Share<T extends string> {
  name: T;
  baseline?: number;
  target: number;
  used: number;
}
export interface WeeklyBudget {
  on: boolean;
  start: string;
  tasks: Share<Objective>[];
  discovery: Share<Scout>[];
  explore: boolean;
  proven?: Objective;
  stage: NonNullable<import('./profile').Profile['intelligence']>['stage'];
  moved: number;
  limited: boolean;
  measured?: Objective;
}
