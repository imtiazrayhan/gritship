// What people type into a search engine, as its autocomplete completes a few words. Beacon gets
// that before it looks for pages that the product lacks. The app asks here, and no AI does: first
// Google, and DuckDuckGo when Google gives no answer. Neither wants a key or a sign-in, and
// neither promises that its answer stays as it is. So a run goes on without the list when both
// fail. The words that go out say what kind of product this is, and nothing else of the project
// goes with them. What comes back was typed by strangers: it is cut to size here and handed on
// as data. It holds no number: nobody learns from it how many people search for a phrase.
import type { Unanswered } from '../../shared/board';
import type { Found } from './board';

/** The words about the product that are completed for one run. */
export const SEEDS = 5;
/** The phrases that one run gets at most. */
export const PHRASES = 60;
/** The letters that one phrase has at most. What is longer is no phrase that people type. */
const LETTERS = 80;
/** The phrases that are taken from one answer. */
const EACH = 10;
/** How long one answer may take, in milliseconds. */
const WAIT = 5000;
/** The letters of one answer at most. An answer with ten phrases has a few hundred. */
const SIZE = 20_000;

/**
 * The forms in which a seed is asked: alone, and with the words that bring out a question, a
 * kind of person, something that people want to do without, and a choice.
 */
export const forms = (seed: string): string[] => [
  seed,
  `how to ${seed}`,
  `${seed} for`,
  `${seed} without`,
  `best ${seed}`,
];

/** The engines, in the order asked. Each one answers with a list whose second entry holds the phrases. */
const ENGINES: readonly ((phrase: string) => string)[] = [
  (phrase) =>
    `https://suggestqueries.google.com/complete/search?client=firefox&hl=en&oe=utf-8&q=${encodeURIComponent(phrase)}`,
  (phrase) => `https://duckduckgo.com/ac/?type=list&q=${encodeURIComponent(phrase)}`,
];

/** What asks an engine: `fetch`, or what stands in for it in a test. */
export type Get = (
  url: string,
  init: RequestInit,
) => Promise<Pick<Response, 'ok' | 'status' | 'text'>>;

/**
 * Outside text as a phrase: lower case, with letters, digits and the few marks that a name of a
 * thing can hold. Whatever else it holds becomes a space, so no address and no markup comes
 * through. Empty when nothing is left, and when it is too long to be a phrase.
 */
export function phraseOf(value: unknown): string {
  if (typeof value !== 'string') return '';
  const clean = value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}'&+#.?-]+/gu, ' ')
    .trim();
  return [...clean].length > LETTERS ? '' : clean;
}

/** Why no engine gave an answer, by what the last try threw. */
function whyOf(error: unknown): Unanswered {
  const name = error instanceof Error ? error.name : '';
  if (name === 'TimeoutError' || name === 'AbortError') return 'late';
  // `fetch` throws this when it reaches nobody.
  if (name === 'TypeError') return 'offline';
  return 'unreadable';
}

/** What one engine completes for one phrase. Throws when it gives no list. */
async function asked(url: string, get: Get): Promise<string[]> {
  // An engine that sends the app on to another address has changed, and is not followed there.
  const response = await get(url, { redirect: 'manual', signal: AbortSignal.timeout(WAIT) });
  if (!response.ok) throw new Error(`The engine answered with the status ${response.status}.`);
  const said = await response.text();
  if (said.length > SIZE) throw new Error('The answer of the engine is too long.');
  const answer: unknown = JSON.parse(said);
  const list: unknown = Array.isArray(answer) ? answer[1] : null;
  if (!Array.isArray(list)) throw new Error('The answer of the engine holds no list.');
  return (list as unknown[]).map(phraseOf).filter(Boolean).slice(0, EACH);
}

/** The entries of several lists, one of each list in turn, and each entry once. */
function inTurn(lists: readonly (readonly string[])[]): string[] {
  const all = new Set<string>();
  for (let n = 0; lists.some((list) => n < list.length); n++) {
    for (const list of lists) {
      const one = list[n];
      if (one) all.add(one);
    }
  }
  return [...all];
}

/**
 * What people type after each of the seeds, from the first engine that answers. The phrases of
 * the seeds take turns, and so do those of the forms of one seed, so that a cut leaves some of
 * each. `more` counts what was cut.
 */
export async function suggest(seeds: readonly string[], get: Get = fetch): Promise<Found<string>> {
  // An engine that failed once is not asked again in this run: each try can take the whole wait.
  const down = new Set<number>();
  let answered = false;
  let last: unknown = null;
  const complete = async (phrase: string): Promise<string[]> => {
    for (const [n, engine] of ENGINES.entries()) {
      if (down.has(n)) continue;
      try {
        const list = await asked(engine(phrase), get);
        answered = true;
        return list;
      } catch (error) {
        down.add(n);
        last = error;
      }
    }
    return [];
  };

  const bySeed: string[][] = [];
  for (const seed of seeds.slice(0, SEEDS)) {
    // One seed at a time: its forms go out together, and no engine gets all of a run at once.
    const lists = await Promise.all(forms(seed).map(complete));
    bySeed.push(inTurn(lists));
  }
  if (!answered) return { ok: false, why: last ? whyOf(last) : 'failed', tool: null };

  const all = inTurn(bySeed);
  const list = all.slice(0, PHRASES);
  return { ok: true, list, more: all.length - list.length };
}

/** Looks the phrases up for a run. The app hands in `suggest`, and a test what stands in for it. */
export type Suggest = (seeds: readonly string[]) => Promise<Found<string>>;
