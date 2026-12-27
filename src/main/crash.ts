// What went wrong in GritShip itself: an error that nobody caught, and a page that crashed. It
// goes into a small file, for whoever has to find the fault. An app that the Finder started shows
// its output to nobody.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** What went wrong: an error that nobody caught, a promise that nobody waited for, or the page. */
export type What = 'error' | 'promise' | 'page';

/** The lines that the file keeps, the newest ones. */
export const KEPT = 50;
/** The lines that one start of the app writes. A fault that comes again and again says no more. */
export const EACH = 20;

/**
 * The errors whose words the language itself makes, from the names in the code. The words of any
 * other error can hold what the code worked with, such as a mail or a password, so they are left
 * out: the places in the code say enough.
 */
const PLAIN = ['TypeError', 'RangeError', 'ReferenceError'];

/** What the file says of an error: its kind, and where in the code it was. */
export function told(error: unknown): { name: string; code?: string; text?: string; at: string[] } {
  if (!(error instanceof Error)) return { name: typeof error, at: [] };
  const { code } = error as NodeJS.ErrnoException;
  const { message, stack = '' } = error;
  // The words of the error stand before the places, and one of their lines can look like a place.
  const places = message && stack.includes(message) ? stack.split(message).at(-1) : stack;
  return {
    name: error.name.slice(0, 60),
    ...(typeof code === 'string' ? { code: code.slice(0, 60) } : {}),
    ...(PLAIN.includes(error.name) ? { text: message.slice(0, 300) } : {}),
    at: (places ?? '')
      .split('\n')
      .filter((row) => /^\s+at /.test(row))
      .slice(0, 12)
      .map((row) => row.trim().replaceAll(os.homedir(), '~').slice(0, 300)),
  };
}

/** Writes down each thing that goes wrong, in `file`. It never throws. */
export function crashLog(
  file: string,
  version: string,
): (what: What, fields: Readonly<Record<string, unknown>>) => void {
  let left = EACH;
  return (what, fields) => {
    if (left <= 0) return;
    left -= 1;
    try {
      let lines: string[] = [];
      try {
        lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
      } catch {
        // Nothing went wrong before.
      }
      lines.push(JSON.stringify({ when: new Date().toISOString(), version, what, ...fields }));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, lines.slice(-KEPT).join('\n') + '\n', { mode: 0o600 });
    } catch {
      // The app goes on without the line.
    }
  };
}

/** How often in how many milliseconds a page that crashed is loaded again by itself. */
export const AGAIN = { times: 3, within: 5 * 60_000 } as const;

/**
 * What to do each time the page crashes: load it again, or ask the owner once it crashed too often
 * in a short time. Without an end, a page that crashes as it loads would do so for good.
 */
export function crashes(now: () => number = Date.now): () => 'load' | 'ask' {
  let last: number[] = [];
  return () => {
    const at = now();
    last = last.filter((one) => at - one < AGAIN.within);
    if (last.length >= AGAIN.times) {
      // The owner answers, and then it counts anew.
      last = [];
      return 'ask';
    }
    last.push(at);
    return 'load';
  };
}

/** What the owner is asked when the page crashed too often. The first button loads it once more. */
export const STUCK = {
  type: 'warning' as const,
  message: 'GritShip cannot show this window.',
  detail: 'It crashed several times. The agents go on with their work.',
  buttons: ['Try again', 'Close the window'],
  defaultId: 0,
  cancelId: 1,
};

/** What the owner is told when GritShip cannot start: the title, and the text below it. */
export const UNSTARTED = [
  'GritShip could not start.',
  'Start it again. If that does not help, download the app again and put it in place of this one.',
] as const;
