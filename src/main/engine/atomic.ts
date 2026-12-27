// How GritShip writes a file that it reads again later: board.json, mail.json and the others.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Writes a value as the JSON of a file, whole or not at all: a reader in the same moment gets the
 * old file or the new one. Only the user of this Mac can read it, also when the old file was open
 * to others.
 *
 * It throws, and writes nothing, when the file is there and cannot be opened. A new file can take
 * the place of one that may not be read, and what the caller has was made without what is in it.
 */
export function write(file: string, value: unknown): void {
  try {
    fs.closeSync(fs.openSync(file, 'r'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new Error(`The file ${path.basename(file)} cannot be read.`, { cause: error });
    }
  }
  const draft = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    // With `flush` the text is on the disk before the file gets its name. Else a Mac that loses its
    // power just then can keep the name without the text, and the old file is gone. The folder is
    // not flushed: at worst the old file is there again, and it is whole.
    fs.writeFileSync(draft, JSON.stringify(value, null, 2) + '\n', { mode: 0o600, flush: true });
    fs.renameSync(draft, file);
  } finally {
    // Gone already when the file got its name.
    fs.rmSync(draft, { force: true });
  }
}
