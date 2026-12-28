// A job's work and the tools' own answers are enough to choose. No prompt or extra AI call.
import type { EngineName, Models } from '../../shared/ai';

export const CODEX = {
  quick: 'gpt-6-luna',
  draft: 'gpt-6.1-terra',
  coder: 'gpt-6.3-astra',
} as const;

export function effort(model: string) {
  if (model === CODEX.quick || model === 'claude-haiku-5-5') return 'low';
  if (model === CODEX.coder) return 'high';
  // Keep the existing Claude Code budget on Sonnet and Opus.
  return 'medium';
}

export function engineFor(model: string): EngineName {
  if (model === 'codex' || Object.values(CODEX).some((name) => name === model)) return 'codex';
  return model.startsWith('gemini-') ? 'agy' : 'claude';
}

/** A rejected list of search terms gets at most one more try on the same plan. */
export function stronger(model: string): string | null {
  switch (model) {
    case CODEX.quick:
      // No other named model is guaranteed to be available on this account.
      return 'codex';
    case 'gemini-helium-low':
      return 'gemini-4-neon-medium';
    case 'claude-haiku-5-5':
      return 'claude-sonnet-5-6';
    default:
      return null;
  }
}

// Start moving work before the 85% automatic pause. A missing reading says nothing
// about the size of the plan, so ties keep the owner's usual tool order.
export const CONSERVE = 70;

interface Plans {
  available?: readonly string[];
  used?: Partial<Record<EngineName, number>>;
  spent?: (engine: EngineName) => boolean;
}

/** One candidate per ready tool, with the usual preference reversed for a second reader. */
export function modelsFor(
  claude: boolean,
  agy: boolean,
  codex = false,
  plans: Plans = {},
): Models | null {
  const quick: string[] = [];
  const board: string[] = [];
  const coder: string[] = [];
  if (codex) {
    const offered = (model: string) => (plans.available?.includes(model) ? model : 'codex');
    quick.push(offered(CODEX.quick));
    // For project analysis the account default used fewer tokens than Sol
    // at the same grade in the Beacon comparison.
    board.push('codex');
    coder.push(offered(CODEX.coder));
  }
  if (agy) {
    quick.push('gemini-helium-low');
    board.push('gemini-4-neon-medium');
    coder.push('gemini-4-neon-high');
  }
  if (claude) {
    quick.push('claude-haiku-5-5');
    board.push('claude-sonnet-5-6');
    coder.push('claude-opus-5-6');
  }
  if (!board.length) return null;
  const rank = (model: string, writer?: string) => {
    const tool = engineFor(model);
    // After all percentage ranks come the writer and finally exhausted tools.
    if (plans.spent?.(tool)) return 102;
    if (model === writer) return 101;
    const used = plans.used?.[tool] ?? 0;
    return used >= CONSERVE ? used : 0;
  };
  const order = (a: string, b: string) => rank(a) - rank(b);
  const reviewer = [...coder].reverse();
  coder.sort(order);
  // The screen shows the expected writer. Forge checks who actually wrote
  // the files before it asks for review, since another tool may have taken over.
  reviewer.sort((a, b) => rank(a, coder[0]) - rank(b, coder[0]));
  const models: Models = { quick: quick.sort(order), board: board.sort(order), coder, reviewer };
  if (codex && plans.available?.includes(CODEX.draft)) {
    models.draft = board.map((one) => (one === 'codex' ? CODEX.draft : one));
  }
  return models;
}
