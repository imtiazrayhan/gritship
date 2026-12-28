// The places that an AI names in a repo, held against the files that the repo has. A request asks
// for the file and the line of what was seen. A line of a file that is not there was not seen.

import { isUtf8 } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import { guarded } from './diffGate';

/** What can be a path, also with the brackets and the signs that a router puts into one. */
const PATH = /[\w@.$~+()[\]{}/-]+/g;
/** After a path: `:12`, `#L12`, `, line 12` or `(lines 12 to 15)`. */
const AFTER =
  /^["'*`]*(?::|#L|,? *\(?(?:at |on |in )?lines? +)(\d+)(?: *(?:[-–—]|to|,) *L?(\d+))?/i;
/** In front of one: `line 12 of src/menu.ts`. */
const BEFORE = /\blines? +(\d+)(?: *(?:[-–—]|to|,) *(\d+))? +(?:of|in) (?:the file )?["'*`]*$/i;

function citations(text: string) {
  const places = [];
  for (const { 0: found, index } of text.matchAll(PATH)) {
    const end = index + found.length;
    // A bracket that the sentence opened in front of the path is no part of it.
    const file = found.replace(/\.$/, '').replace(/^\((?!.*\))|^\((.*)\)$|^(?:\.\/)+/g, '$1');
    if (!/[^/]\.[a-zA-Z]\w{0,9}$/.test(file)) continue;
    const where =
      AFTER.exec(text.slice(end, end + 80)) ??
      BEFORE.exec(text.slice(Math.max(0, index - 80), index));
    if (where) places.push({ file, first: Number(where[1]), last: Number(where[2] ?? where[1]) });
  }
  return places;
}

/** The files that a text names with a line. */
export function placesOf(text: string): string[] {
  return [...new Set(citations(text).map(({ file }) => file))];
}

// A copy of what a tool printed names the files of that tool.
const own = (text: string) =>
  text.replace(/^ *(```|~~~)[^]*?^ *\1/gm, '').replace(/\b[a-z][\w+.-]{0,19}:\/\/\S+/gi, '');

/**
 * The files that a text names with a line, when the repo has none of them. Empty when it has one,
 * and when the text names none. `files` are the paths of the repo.
 *
 * Only a file with a line counts. A finding can be that a file is missing, and what is to be done
 * can be a new page: both name a file that is not there, and rightly so. A path is there also when
 * it is only the end of one, or stands in a longer one, as in the log of a build.
 */
export function invented(text: string, files: readonly string[]): string[] {
  const kinds = new Set(files.map((file) => file.slice(file.lastIndexOf('.'))));
  // A word with a dot and no slash can be a host or a version. It is a file when the repo has files
  // of that kind.
  const places = placesOf(own(text)).filter(
    (file) => file.includes('/') || kinds.has(file.slice(file.lastIndexOf('.'))),
  );
  // The disk of a Mac does not tell capital letters apart, and an AI that found the file is right.
  const there = files.map((file) => file.toLowerCase());
  const has = (place: string) =>
    there.some((file) => file.endsWith(place) || place.endsWith(`/${file}`));
  return places.some((place) => has(place.toLowerCase())) ? [] : places;
}

/** Read a known entry under the real root, with the same file boundaries as the job. */
export function sourceBytes(root: string, file: string, maxBytes: number): Buffer | null {
  if (
    guarded(file) ||
    file
      .split('/')
      .some(
        (part) =>
          !part ||
          /^(?:\.{1,2}|\.env(?:\..*)?|\.npmrc|\.git|\.codex|\.agents|\.claude|\.gemini)$/i.test(
            part,
          ),
      )
  )
    return null;
  const place = path.join(root, file);
  try {
    if (fs.realpathSync(place) !== place) return null;
    const before = fs.lstatSync(place);
    if (!before.isFile() || before.nlink !== 1 || before.size > maxBytes) return null;
    const fd = fs.openSync(
      place,
      fs.constants.O_NOFOLLOW | fs.constants.O_RDONLY | fs.constants.O_NONBLOCK,
    );
    try {
      const after = fs.fstatSync(fd);
      if (
        after.dev !== before.dev ||
        after.ino !== before.ino ||
        after.nlink !== 1 ||
        after.size !== before.size
      )
        return null;
      const bytes = Buffer.alloc(after.size);
      if (fs.readSync(fd, bytes) !== bytes.length || bytes.includes(0) || !isUtf8(bytes))
        return null;
      return bytes;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

function lineCount(root: string, file: string) {
  const bytes = sourceBytes(root, file, 2 * 1024 * 1024);
  if (!bytes?.length) return 0;
  let n = bytes.at(-1) === 10 ? 0 : 1;
  for (const byte of bytes) if (byte === 10) n++;
  return n;
}

/** A mixed citation may still be useful to the owner. Automatic work needs every line to exist. */
export function locations(clone: string) {
  const files: string[] = [];
  const counts = new Map<string, number>();
  let root = '';
  try {
    if (!fs.lstatSync(clone).isDirectory()) return null;
    root = fs.realpathSync(clone);
    const dirs = [root];
    for (const dir of dirs) {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name === '.git' || entry.name === 'node_modules') continue;
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) dirs.push(file);
        else if (entry.isFile()) files.push(path.relative(root, file));
      }
    }
  } catch {
    return null;
  }

  function verified(text: string, required = false) {
    const refs = citations(own(text));
    if (required && !refs.length) return false;
    if (refs.length > 12) return false;
    return refs.every(({ file, first, last }) => {
      if (first < 1 || last < first || file.split('/').includes('..')) return false;
      const key = file.toLowerCase();
      const exact = files.filter((name) => name.toLowerCase() === key);
      const matches = exact.length
        ? exact
        : files.filter((name) => name.toLowerCase().endsWith('/' + key));
      const [match] = matches;
      if (!match || matches.length !== 1) return false;
      if (!counts.has(match)) counts.set(match, lineCount(root, match));
      return last <= counts.get(match)!;
    });
  }
  return { files, verified };
}
