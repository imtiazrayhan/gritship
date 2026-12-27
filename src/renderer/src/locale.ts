/**
 * Returns the user's macOS / browser locale when running inside the app window. Falls back to
 * `'en-GB'` in headless Node test runs where `window` is absent so date/time assertions remain
 * deterministic across developer machines and CI.
 */
export function currentLocale(): string {
  return useSystemClock() ? navigator.language : 'en-GB';
}

/** True when running inside the real app window where system 12h/24h preferences should apply. */
export const useSystemClock = (): boolean => typeof window !== 'undefined';
