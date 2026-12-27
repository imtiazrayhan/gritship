import type { AiState } from '../shared/ai';

/**
 * Asks the AI tools about themselves, and remembers what they said last. A closed window takes
 * its page with it, and asking the tools takes more than a second. With this, the next window
 * need not wait for them. It is kept here and in no file: it says something of the account.
 */
export function remember(ask: () => Promise<AiState>) {
  let last: AiState | null = null;
  let asked = 0;
  let heard = 0;
  return {
    /** What the tools said last. Null before their first answer, and while no tool is ready. */
    known: () => last,
    /** Asks the tools anew, each time. */
    state: async (): Promise<AiState> => {
      const turn = ++asked;
      const now = await ask();
      // Two questions can be out at once, and the one that was asked later is the fresher one.
      if (turn > heard) {
        heard = turn;
        // A page chooses the screen that it begins with once. From "no tool is ready" it would
        // begin with the AI tools and stay there, also when a tool got ready in the meantime.
        last = now.models ? now : null;
      }
      return now;
    },
  };
}
