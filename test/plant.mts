// Breaks one line of the code at a time, and says whether a test notices it.
//
//   node test/plant.mts faults.mjs [a part of a name]
//
// faults.mjs exports a list of faults, as `Fault` below has them. Each fault is planted in a copy
// of the repo, so the files of the repo never change, and several copies work side by side.
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export interface Fault {
  name: string;
  /** The file to break, from the root of the repo. */
  file: string;
  /** A text that stands in the file once, and what takes its place. */
  from: string;
  to: string;
  /** The test files that should notice it. */
  tests: string[];
}

export interface Outcome {
  name: string;
  /**
   * caught: a test failed. survived: none did. unclear: nobody can say, because the text does not
   * stand in the file once, the tests gave no answer, or a test only ran out of time, which a
   * busy Mac does too.
   */
  how: 'caught' | 'survived' | 'unclear';
  detail: string;
}

interface Report {
  testResults: {
    name: string;
    status: string;
    message: string;
    assertionResults: { status: string; fullName: string; failureMessages: string[] }[];
  }[];
}

/** Runs test files in a copy until one test fails. Returns the first failure, or null without one. */
async function failure(
  copy: string,
  tests: string[],
  signal?: AbortSignal,
): Promise<Omit<Outcome, 'name'> | null> {
  const file = path.join(copy, 'plant-report.json');
  fs.rmSync(file, { force: true });
  // vitest reads these, and they are set when a test runs this file.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^VITEST/.test(key)),
  );
  const cli = path.join(copy, 'node_modules', 'vitest', 'vitest.mjs');
  const args = ['run', '--bail=1', '--maxWorkers=2', '--reporter=json', `--outputFile=${file}`];
  await new Promise<void>((done) => {
    // A fault can make a loop that never ends.
    execFile(
      process.execPath,
      [cli, ...args, ...tests],
      { cwd: copy, env, signal, timeout: 180_000 },
      () => done(),
    );
  });
  if (!fs.existsSync(file)) return { how: 'unclear', detail: 'the tests gave no answer' };
  const { testResults } = JSON.parse(fs.readFileSync(file, 'utf8')) as Report;
  if (!testResults.length) return { how: 'unclear', detail: 'there is no such test file' };
  const failed = testResults
    .flatMap((one) => one.assertionResults)
    .filter((one) => one.status === 'failed');
  const real = failed.find((one) => !/Test timed out in/.test(one.failureMessages.join()));
  if (real) return { how: 'caught', detail: real.fullName };
  if (failed[0]) return { how: 'unclear', detail: `out of time: ${failed[0].fullName}` };
  const broken = testResults.find((one) => one.status === 'failed');
  return broken ? { how: 'caught', detail: `did not load: ${path.basename(broken.name)}` } : null;
}

/**
 * Plants each fault in a copy of the repo at `root`, and tells how each one went as it ends. With
 * `signal` it can be stopped: it ends the tests that run and removes the copies.
 */
export async function plant(
  faults: readonly Fault[],
  root: string,
  tell: (outcome: Outcome) => void = () => {},
  // Each run of the tests uses more than one core.
  side = Math.max(1, Math.floor(os.availableParallelism() / 3)),
  signal?: AbortSignal,
): Promise<Outcome[]> {
  const files = execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
  });
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-plant-')));
  try {
    const copyOf = (n: number) => {
      const copy = path.join(base, String(n));
      for (const file of files.split('\0').filter(Boolean)) {
        // A file that was removed and not committed is still on the list of git.
        if (!fs.existsSync(path.join(root, file))) continue;
        fs.mkdirSync(path.dirname(path.join(copy, file)), { recursive: true });
        fs.copyFileSync(
          path.join(root, file),
          path.join(copy, file),
          fs.constants.COPYFILE_FICLONE,
        );
      }
      fs.symlinkSync(path.join(root, 'node_modules'), path.join(copy, 'node_modules'));
      return copy;
    };
    const copies = Array.from({ length: Math.min(side, faults.length) }, (_, n) => copyOf(n));
    const [first] = copies;
    if (!first) return [];
    // Tests that fail by themselves would catch every fault.
    const red = await failure(first, [...new Set(faults.flatMap((one) => one.tests))], signal);
    signal?.throwIfAborted();
    if (red) throw new Error(`Without a fault the tests do not pass: ${red.detail}`);

    const all: Outcome[] = [];
    const left = [...faults];
    await Promise.all(
      copies.map(async (copy) => {
        for (let one = left.shift(); one; one = left.shift()) {
          const { name, file, from, to, tests } = one;
          const at = path.join(copy, file);
          const text = fs.readFileSync(at, 'utf8');
          const times = text.split(from).length - 1;
          let how: Omit<Outcome, 'name'> | null;
          if (times === 1) {
            fs.writeFileSync(
              at,
              text.replace(from, () => to),
            );
            how = await failure(copy, tests, signal);
            signal?.throwIfAborted();
            fs.writeFileSync(at, text);
          } else {
            how = { how: 'unclear', detail: `the text stands ${times} times in ${file}` };
          }
          const outcome = {
            name,
            ...(how ?? { how: 'survived', detail: 'no test failed' }),
          } as const;
          all.push(outcome);
          tell(outcome);
        }
      }),
    );
    return all;
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [list, only = ''] = process.argv.slice(2);
  if (!list) throw new Error('Name the file with the faults: node test/plant.mts faults.mjs');
  const { default: faults } = (await import(pathToFileURL(path.resolve(list)).href)) as {
    default: Fault[];
  };
  // A run that is cut off would leave the copies and the tests that run behind.
  const stop = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(name, () => stop.abort(new Error('It was stopped.')));
  }
  const all = await plant(
    faults.filter((one) => one.name.includes(only)),
    path.dirname(import.meta.dirname),
    ({ how, name, detail }) => console.log(`${how.padEnd(8)}  ${name}: ${detail}`),
    undefined,
    stop.signal,
  );
  const count = (how: Outcome['how']) => all.filter((one) => one.how === how).length;
  console.log(
    `${all.length} faults: ${count('caught')} caught, ${count('survived')} survived, ${count('unclear')} unclear`,
  );
  process.exitCode = count('caught') === all.length ? 0 : 1;
}
