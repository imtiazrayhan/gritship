// What the second reader of a change is given: the change in an order that puts the code first,
// and the places that use what the change altered. It starts no program.
import { generated, guarded, locked, prose, testing, unreadable, type Touch } from './diffGate';

/**
 * The letters of a change that a reviewer gets with its job. Nothing longer may pass as read. The
 * second reader can find the rest in its folder, and the change still waits for the owner. The
 * reviewer of Sentinel has no folder, so it gets no longer change at all. A rewrite of a long
 * article took 70,000 letters, and 200,000 are some 50,000 tokens.
 */
export const READ = 200_000;

/** Why a file of a change is only named to the reader. Null for one that is shown. */
function unshown(one: Touch): string | null {
  if (guarded(one.file)) return 'not shown, since it is there to hold secrets. Do not open it';
  if (locked(one.file)) return 'not shown, since a tool writes it';
  return unreadable(one) ? 'not shown, since it is no text' : null;
}

/** The changed files, one in a line, with why one of them is not shown. */
export function listed(files: readonly string[], touched: readonly Touch[]): string {
  const why = new Map(touched.map((one) => [one.file, unshown(one)]));
  return files.map((file) => (why.get(file) ? `${file} (${why.get(file)})` : file)).join('\n');
}

/** A change as the reader gets it. `cut` names the files whose changes are not whole in it. */
export interface Shown {
  text: string;
  cut: string[];
}

/**
 * Puts a change into at most `max` letters. The code comes first, then the tests, and then the
 * texts to read. A long file leaves room for the others: the files of one kind share what is
 * left, and what a short one does not need goes to the long ones.
 */
export function pack(touched: readonly Touch[], max: number): Shown {
  const kinds: Touch[][] = [[], [], []];
  for (const one of touched) {
    if (unshown(one)) continue;
    kinds[prose(one.file) ? 2 : testing(one.file) ? 1 : 0]?.push(one);
  }
  const given = new Map<Touch, string>();
  const cut: string[] = [];
  let left = max;
  for (const kind of kinds) {
    const short = [...kind].sort((a, b) => a.patch.length - b.patch.length);
    for (const [n, one] of short.entries()) {
      const share = Math.floor(left / (short.length - n));
      if (one.patch.length <= share) {
        given.set(one, one.patch);
      } else {
        // Whole lines only: half a line can say the opposite of the line.
        given.set(one, one.patch.slice(0, one.patch.lastIndexOf('\n', share - 1) + 1));
        cut.push(one.file);
      }
      left -= given.get(one)?.length ?? 0;
    }
  }
  return {
    text: kinds
      .flat()
      .map((one) => given.get(one) ?? '')
      .join(''),
    cut,
  };
}

/** The most names that are looked for, and the most lines that are shown for each. */
const NAMES = 8;
const LINES = 5;
/** A name that stands in more lines than this is a word of the language or of the product. */
const COMMON = 60;

/** What a line at the edge of a file defines, in the usual languages. */
const DEFINES =
  /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:pub(?:lic)?\s+)?(?:function\*?|class|interface|type|enum|const|let|var|def|func|fn|struct|trait|module)\s+([A-Za-z_]\w{2,60})/;

/**
 * The names whose meaning a change altered, and that were there before it: what it took away or
 * wrote anew, and what it changed inside. The function around a change stands in the lines above
 * it, or git names it in the head of that part.
 */
export function altered(touched: readonly Touch[]): string[] {
  const names = new Set<string>();
  for (const one of touched) {
    if (unshown(one) || prose(one.file) || testing(one.file)) continue;
    let inside: string | undefined;
    for (const row of one.patch.split('\n')) {
      const head = /^@@ [^@]* @@ ?(.*)$/.exec(row)?.[1];
      const name = DEFINES.exec(head ?? row.slice(1))?.[1];
      if (head !== undefined) inside = name;
      else if (row.startsWith('-')) {
        // What it took away can be all of a function, or one line in it.
        const gone = name ?? inside;
        if (gone) names.add(gone);
      } else if (row.startsWith('+')) {
        if (!name && inside) names.add(inside);
      } else if (name) inside = name;
      else if (/^ [}\])]/.test(row)) inside = undefined;
    }
  }
  return [...names].slice(0, NAMES);
}

/**
 * The lines that use a few names, from the answer of `git grep -z -n`, in the files that the
 * change did not touch. A line that calls something says more than one that imports it, and code
 * says more than a test.
 */
export function uses(out: string, names: readonly string[], touched: readonly Touch[]): string {
  const own = new Set(touched.map(({ file }) => file));
  const rows = out.split('\n').flatMap((row) => {
    const [file = '', n = '', text = ''] = row.split('\0');
    if (!text || own.has(file) || guarded(file) || generated(file) || prose(file)) return [];
    const rank = (testing(file) ? 2 : 0) + (/^\s*(import|export \{|from|use)\b/.test(text) ? 1 : 0);
    return [{ file, text, rank, said: `${file}:${n}: ${text.trim().slice(0, 160)}` }];
  });
  return names
    .flatMap((name) => {
      const word = new RegExp(`\\b${name}\\b`);
      const found = rows.filter(({ text }) => word.test(text)).sort((a, b) => a.rank - b.rank);
      if (!found.length || found.length > COMMON) return [];
      const more = found.length - LINES;
      return [
        `${name}:`,
        ...found.slice(0, LINES).map(({ said }) => said),
        ...(more > 0 ? [`and ${more} more ${more === 1 ? 'line' : 'lines'}`] : []),
      ];
    })
    .join('\n');
}
