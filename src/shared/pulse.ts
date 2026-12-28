export interface SearchWeek {
  start: string;
  end: string;
  clicks: number;
  impressions: number;
  ctr: number | null;
  position: number | null;
}

export interface Pulse {
  focus?: SearchFocus;
  property: string;
  goal: number | null;
  checked: string;
  latest: string | null;
  current: SearchWeek | null;
  previous: SearchWeek | null;
  stale: boolean;
  issue: string | null;
}

export interface PulseResult {
  report: Pulse | null;
  error: string | null;
}

export interface Totals {
  clicks: number;
  impressions: number;
  position: number;
}

export interface SearchPair {
  page: string;
  query: string;
  key: string;
}

export interface Comparison extends SearchPair {
  before: Totals;
  after: Totals;
  pageBefore: Totals;
  pageAfter: Totals;
  end: string;
}

export interface Observation {
  task: number;
  added: string;
  event: string;
  kind: 'release' | 'merge';
  result: Comparison | null;
}

export interface SearchFocus {
  pages?: PageChange[];
  candidate: Comparison | null;
  pending?: { target: Comparison; task: number; added: string }[];
  history?: Observation[];
  observation: Observation | null;
  failed: boolean;
}

/** Weekly page totals for publishing projects. No search terms. */
export interface PageChange {
  page: string;
  end: string;
  before: Totals;
  after: Totals;
}
