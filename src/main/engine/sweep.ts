// Takes away the folders that an earlier start of the app made for one piece of work and could not
// remove, because it crashed or was forced to quit. One of them can hold a copy of a whole repo with
// its packages, and nothing else ever comes back to it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ledgerRoot } from './exec';
import { projectsRoot } from './project';

/** What each name begins with that the app gives such a folder, in the temporary folder and beside the projects. */
export const TEMP = [
  'gritship-audit-',
  'gritship-check-',
  'gritship-job-',
  'gritship-limits-',
  'gritship-resolve-',
] as const;
export const DRAFTS = ['.adding-', '.removed-'] as const;

/** No work of the app takes a day. So a folder that is older belongs to none that still goes on. */
const DAY = 24 * 60 * 60_000;

/**
 * True when no other GritShip runs. Each start has a folder in the ledger of `reap`, named by the
 * number of its process, and `reap` removes the ones of starts that are over. Without our own folder
 * it did not do that yet, and then nobody knows.
 */
function onlyOne(ledger: string): boolean {
  try {
    const starts = fs.readdirSync(ledger).filter((name) => /^\d+$/.test(name));
    return starts.length === 1 && starts[0] === String(process.pid);
  } catch {
    return false;
  }
}

/** The folders in `place` that an earlier start left there. `before` is the newest time that one can have. */
function left(place: string, begins: readonly string[], before: number): string[] {
  let real = '';
  let names: string[] = [];
  try {
    real = fs.realpathSync(place);
    names = fs.readdirSync(real);
  } catch {
    // No such place: nothing was left in it.
  }
  return names
    .filter((name) => {
      const start = begins.find((one) => name.startsWith(one));
      // Six letters or digits follow, as `mkdtemp` makes them. Any other name is not ours.
      return start !== undefined && /^[A-Za-z0-9]{6}$/.test(name.slice(start.length));
    })
    .map((name) => path.join(real, name))
    .filter((dir) => {
      try {
        const at = fs.lstatSync(dir);
        // Not a link: what it points to is not ours, whatever the name says.
        return at.isDirectory() && fs.realpathSync(dir) === dir && at.mtimeMs < before;
      } catch {
        return false;
      }
    });
}

export interface Io {
  temp: string;
  root: string;
  ledger: string;
  /** When this start of the app began. */
  start: number;
}

/**
 * Removes what earlier starts left behind, and returns the paths. It is called once after `reap`,
 * which has ended the programs that could still write there. The installed app and one from the
 * source code can run at the same time, and while another one runs nothing is removed.
 */
export async function sweep(io: Partial<Io> = {}): Promise<string[]> {
  const {
    temp = os.tmpdir(),
    root = projectsRoot,
    ledger = ledgerRoot,
    start = Date.now() - process.uptime() * 1000,
  } = io;
  if (!onlyOne(ledger)) return [];
  const gone: string[] = [];
  for (const dir of [...left(temp, TEMP, start - DAY), ...left(root, DRAFTS, start - DAY)]) {
    try {
      // One after the other, and none of it holds up the app: such a folder can be large.
      await fs.promises.rm(dir, { recursive: true, force: true });
      gone.push(dir);
    } catch {
      // It stays. The next start tries it again.
    }
  }
  return gone;
}
