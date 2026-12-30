// A profile, one scan, a patch and a review, with room for one correction and reread.
export const ONE_LIMIT = 6;
export type OneRequest = { mode: 'once'; goal: string };
export type OneRun = {
  goal: string;
  used: number;
  limit: number;
  phase: 'reading' | 'scanning' | 'preparing' | 'review' | 'clean' | 'stopped';
  task?: number;
  detail: string;
};
