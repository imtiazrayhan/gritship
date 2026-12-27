// The places that an AI names in a repo, held against the files that the repo has. A request asks
// for the file and the line of what was seen. A line of a file that is not there was not seen.

/** What can be a path, also with the brackets and the signs that a router puts into one. */
const PATH = /[\w@.$~+()[\]{}/-]+/g;
/** After a path: `:12`, `#L12`, `, line 12` or `(lines 12 to 15)`. */
const AFTER = /^["'*`]*(?::\d|#L\d|,? *\(?(?:at |on |in )?lines? \d)/;
/** In front of one: `line 12 of src/menu.ts`. */
const BEFORE = /\blines? \d[\d ,to-]*(?:of|in) (?:the file )?["'*`]*$/i;

/** The files that a text names with a line. */
export function placesOf(text: string): string[] {
  const places = new Set<string>();
  for (const { 0: found, index } of text.matchAll(PATH)) {
    const end = index + found.length;
    // A bracket that the sentence opened in front of the path is no part of it.
    const place = found.replace(/^\((?!.*\))|^\((.*)\)$|^(?:\.\/)+/g, '$1');
    if (!/[^/]\.[a-zA-Z]\w{0,9}$/.test(place)) continue;
    const near = [text.slice(Math.max(0, index - 60), index), text.slice(end, end + 30)] as const;
    if (BEFORE.test(near[0]) || AFTER.test(near[1])) places.add(place);
  }
  return [...places];
}

/**
 * The files that a text names with a line, when the repo has none of them. Empty when it has one,
 * and when the text names none. `files` are the paths of the repo.
 *
 * Only a file with a line counts. A finding can be that a file is missing, and what is to be done
 * can be a new page: both name a file that is not there, and rightly so. A path is there also when
 * it is only the end of one, or stands in a longer one, as in the log of a build.
 */
export function invented(text: string, files: readonly string[]): string[] {
  const own = text
    // A copy of what a tool printed names the files of that tool.
    .replace(/^ *(```|~~~)[^]*?^ *\1/gm, '')
    .replace(/\b[a-z][\w+.-]{0,19}:\/\/\S+/gi, '');
  const kinds = new Set(files.map((file) => file.slice(file.lastIndexOf('.'))));
  // A word with a dot and no slash can be a host or a version. It is a file when the repo has files
  // of that kind.
  const places = placesOf(own).filter(
    (file) => file.includes('/') || kinds.has(file.slice(file.lastIndexOf('.'))),
  );
  // The disk of a Mac does not tell capital letters apart, and an AI that found the file is right.
  const there = files.map((file) => file.toLowerCase());
  const has = (place: string) =>
    there.some((file) => file.endsWith(place) || place.endsWith(`/${file}`));
  return places.some((place) => has(place.toLowerCase())) ? [] : places;
}
