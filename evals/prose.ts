// Finds in a page what a machine can count: what a visitor must never see, and the turns by which
// a text sounds written by a model. It judges no meaning. The evals and the tests use it, and no
// part of the app does: a hit is a reason to read the line, and none to refuse a change.

/** One thing that was found, and where. */
export interface Tell {
  what: string;
  line: number;
  text: string;
}

const blank = (found: string) => found.replace(/[^\n]/g, ' ');

/**
 * The text as a visitor reads it, with every line where it was. Code, markup and addresses are no
 * prose, and words in quotation marks are someone else's: a change must leave those as they are.
 */
export const prose = (text: string): string =>
  text
    // A fence that nobody closed runs to the end, as Markdown has it.
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))/gm, blank)
    .replace(/<!--[\s\S]*?(?:-->|(?![\s\S]))/g, blank)
    .replace(/<(script|style|pre|code|blockquote|q)\b[\s\S]*?<\/\1\s*>/gi, blank)
    .replace(/<\/?[a-z][^>]*>/gi, blank)
    .replace(/`[^`\n]+`/g, blank)
    .replace(/\]\([^)\n]*\)/g, blank)
    .replace(/https?:\/\/\S+/g, blank)
    .replace(/^ {0,3}>.*$/gm, blank)
    .replace(/"[^"\n]*"|“[^”\n]*”/g, blank);

/** What no page may show, once is enough. */
const NEVER: readonly [string, RegExp][] = [
  [
    'left over from a chat',
    /\b(?:as an ai\b|i hope this helps|great question|let me know if you|here(?:'|’)s the (?:revised|updated|rewritten))/gi,
  ],
  [
    'a place that nobody filled in',
    /\b(?:tbd|todo|lorem ipsum)\b|\[(?:insert|your|need)\b[^\]\n]*\]/gi,
  ],
  [
    'a study without a name',
    /\b(?:studies|research|experts|surveys?) (?:show|say|suggest|agree|prove)s?\b/gi,
  ],
];

/** What can be right alone. Two kinds of it in one paragraph are a tell. */
const OFTEN: readonly [string, RegExp][] = [
  [
    'a denial of what nobody said',
    /\b(?:not|n['’]t) (?:just|only|merely|simply)\b[^.!?\n]{1,80}?(?:\bbut\b|[.;—] ?it['’]?s\b)/gi,
  ],
  [
    'a word that praises and says nothing',
    /\b(?:seamless(?:ly)?|effortless(?:ly)?|robust|powerful|cutting-edge|game-chang\w+|supercharge|elevate|unlock|unleash|delve|pivotal|testament|tapestry|streamline[ds]?)\b/gi,
  ],
  ['a verb in the place of "is" or "has"', /\b(?:serves as|stands as|boasts)\b/gi],
  [
    'a verdict on what stands above it',
    /\b(?:that(?:'|’)s the (?:real|whole)|the result\?|at its core|in short,|ultimately,|overall,)/gi,
  ],
  ['a dash that joins two clauses', / [—–] /g],
];

const hits = (kinds: typeof NEVER, text: string, first: number): Tell[] =>
  kinds.flatMap(([what, pattern]) =>
    [...text.matchAll(pattern)].map((found) => ({
      what,
      line: first + text.slice(0, found.index).split('\n').length - 1,
      text: found[0].trim(),
    })),
  );

/** The tells of a page, in the order of its lines. */
export function tells(page: string): Tell[] {
  const found: Tell[] = [];
  let first = 1;
  // An empty line ends a paragraph. What was blanked out ends none: it still holds its spaces.
  for (const part of prose(page).split(/(\n\n+)/)) {
    const weak = hits(OFTEN, part, first);
    found.push(...hits(NEVER, part, first));
    if (new Set(weak.map(({ what }) => what)).size > 1) found.push(...weak);
    first += part.split('\n').length - 1;
  }
  return found.sort((a, b) => a.line - b.line);
}

/** The numbers of a text, as a reader compares them: 1,000 is 1000. */
const numbers = (text: string): string[] =>
  (text.match(/\d(?:[\d.,]*\d)?/g) ?? []).map((one) => one.replace(/,(?=\d{3})/g, ''));

/**
 * The numbers that a page states and that none of its sources holds. The number of a step in a
 * list is no statement.
 */
export function unbacked(page: string, sources: readonly string[]): string[] {
  const backed = new Set(sources.flatMap(numbers));
  const stated = numbers(prose(page).replace(/^\s*\d+[.)] /gm, ''));
  return [...new Set(stated)].filter((one) => !backed.has(one));
}
