// Asks for the preview of a pushed change, for as long as its task is on the screen. It is no part
// of React, so it can be tested without a window.
import type { Preview } from '../../shared/forge';

/** The time between two questions. */
export const AGAIN = 20_000;
/** For so long after a push, a host can still begin a preview that GitHub did not hear of. */
export const SOON = 10 * 60_000;

/**
 * Asks at once, and again while the host builds the preview or can still begin it. `pushed` is when
 * the change was pushed, as an ISO date. Returns what ends the asking.
 */
export function watchPreview(
  ask: () => Promise<Preview>,
  pushed: string,
  show: (preview: Preview) => void,
): () => void {
  let over = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = async () => {
    const now = await ask();
    if (over) return;
    show(now);
    const soon = Date.now() - Date.parse(pushed) < SOON;
    if (now === 'building' || (now === null && soon)) timer = setTimeout(() => void look(), AGAIN);
  };
  void look();
  return () => {
    over = true;
    clearTimeout(timer);
  };
}
