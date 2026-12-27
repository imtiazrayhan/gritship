import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll } from 'vitest';

/** The one program of a test file, in a folder of its own. Made when a test first needs it. */
let runs: string | undefined;
afterAll(() => {
  if (runs) fs.rmSync(path.dirname(runs), { recursive: true, force: true });
  runs = undefined;
});

/**
 * Makes a program that a test starts in the place of a real one. `script` is what it does, in the
 * language of /bin/sh. It is kept beside the program, in a file with `.sh` after the name.
 *
 * macOS looks at each new program before it starts it the first time. That takes about 0.1
 * seconds, and the whole Mac waits in one line for it, so tests that run side by side gain
 * nothing. Here the program is a link to one that macOS knows after the first start, and the
 * script is a text that /bin/sh reads.
 *
 * Each test file has a program of its own and none is in the repo: a test that writes to its
 * program, as an update of a tool does, writes through the link.
 */
export function stand(file: string, script: string): void {
  if (!runs) {
    runs = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-stand-')), 'run');
    fs.writeFileSync(runs, '#!/bin/sh\n. "$0.sh"\n', { mode: 0o755 });
  }
  fs.writeFileSync(`${file}.sh`, script);
  fs.rmSync(file, { force: true });
  fs.symlinkSync(runs, file);
}
