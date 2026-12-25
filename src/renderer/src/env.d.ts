import type { Bridge } from '../../shared/ai';

declare global {
  interface Window {
    /** Set by the preload script. The page reaches the system through this and nothing else. */
    gritship: Bridge;
  }
}
