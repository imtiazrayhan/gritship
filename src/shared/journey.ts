export const routes = [
  'signup',
  'sign-up',
  'register',
  'get-started',
  'start',
  'pricing',
  'docs',
  'login',
  'sign-in',
] as const;
export type Destination = (typeof routes)[number];
export interface PageCheck {
  blank: boolean;
  overflow: boolean;
  unnamed: number;
  unreachable: number;
  fields: number;
  forms: number;
}
export type Visit =
  | { ok: true; desktop: PageCheck; mobile: PageCheck }
  | {
      ok: false;
      why: 'blocked' | 'timeout' | 'network' | 'status' | 'unavailable';
      status?: number;
    };
export interface Journey {
  home: Visit;
  next?: { route: Destination; visit: Visit };
}
export interface Run {
  at: string;
  result: Journey;
  afterRelease?: number;
}
export interface BrowserChecks {
  enabled: boolean;
  available: boolean;
  busy: boolean;
  latest?: Run;
  previous?: Run;
  error?: string;
}
export interface BrowserActions {
  known(name: string): Promise<BrowserChecks>;
  run(name: string): Promise<BrowserChecks>;
  turn(name: string, on: boolean): Promise<BrowserChecks>;
}
