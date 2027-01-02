// A profile, one scan, a patch and a review, with room for one correction and reread.
export const ONE_LIMIT = 6;
export type AnotherAction = { previous: string; goal: string };
export type ScanResult = { goal: string; detail: string; used: number; at: string };
export type OneRequest = { mode: 'once'; goal: string };
export type OneRun = {
  goal: string;
  used: number;
  limit: number;
  phase: 'reading' | 'scanning' | 'preparing' | 'review' | 'clean' | 'stopped';
  task?: number;
  /** Keep retries on the owner's staged patch, even after an interruption. */
  reviewAgain?: true;
  detail: string;
};
