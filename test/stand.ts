import fs from 'node:fs';
import path from 'node:path';

const RUNS = path.join(import.meta.dirname, 'stand.sh');

/**
 * Makes a program that a test starts in the place of a real one. `script` is what it does, in the
 * language of /bin/sh.
 *
 * macOS looks at each new program before it starts it the first time. That takes about 0.1
 * seconds, and the whole Mac waits in one line for it, so tests that run side by side gain
 * nothing. Here the program is a link to one file of the repo, which macOS knows after the first
 * start, and the script is a text that /bin/sh reads.
 */
export function stand(file: string, script: string): void {
  fs.writeFileSync(`${file}.sh`, script);
  fs.rmSync(file, { force: true });
  fs.symlinkSync(RUNS, file);
}
