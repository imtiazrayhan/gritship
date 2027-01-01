// What the commands of a site wrote in the copy in which GritShip ran them, and which of it may go
// into a change. This is the one place where a file that the code of strangers wrote leaves the box
// of the checks. So a file is taken for what it is on the disk and not for what its name says, and
// each doubt leaves it out.
import { isUtf8 } from 'node:buffer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { nameable } from './fence';
import { git, inWork, type How } from './git';
import { fault } from './project';

/** The most bytes of one file, and of all files, that GritShip adds to a change. */
const ONE = 10_000_000;
const ALL = 20_000_000;
/** The most bytes of one text that is taken in part, and of all texts that one run keeps for that. */
const TEXT = 1_000_000;
const TEXTS = 20_000_000;
/** How many lines that a change did not cause may come with each line that it did. */
const BESIDE = 10;

/**
 * The plain file at a path below a folder. null when nothing is there. false when something else
 * is, when it has a second name, or when the way to it does not go through real folders alone.
 */
export function plainAt(root: string, file: string): fs.Stats | null | false {
  const parts = file.split('/');
  let place = root;
  for (const [n, part] of parts.entries()) {
    place = path.join(place, part);
    const found = fs.lstatSync(place, { throwIfNoEntry: false });
    if (!found) return null;
    if (n === parts.length - 1) return found.isFile() && found.nlink === 1 && found;
    if (!found.isDirectory()) return false;
  }
  return false;
}

const hashOf = (bytes: Buffer) => crypto.createHash('sha256').update(bytes).digest('hex');

/** A plain file as it was read. */
interface Plain {
  hash: string;
  /** null when it has too many of them for a change. */
  bytes: Buffer | null;
  /** True when it holds a NUL byte, which is what git takes for no text. */
  raw: boolean;
}

/**
 * A plain file, or null for anything else. It is read once, and what was read is what counts from
 * there on: a program that a command left behind can still write in the box.
 */
async function read(root: string, file: string): Promise<Plain | null> {
  const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
  let open: fs.promises.FileHandle | undefined;
  try {
    open = await fs.promises.open(path.join(root, file), O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    const own = await open.stat();
    // Looked at after it was opened, so a link that came on the way before that is seen here.
    const found = plainAt(root, file);
    if (!found || found.ino !== own.ino || found.dev !== own.dev) return null;
    const hash = crypto.createHash('sha256');
    const kept: Buffer[] = [];
    let size = 0;
    let raw = false;
    for await (const some of open.createReadStream({ autoClose: false })) {
      const chunk = some as Buffer;
      hash.update(chunk);
      size += chunk.length;
      raw ||= chunk.includes(0);
      if (size <= ONE) kept.push(chunk);
    }
    return { hash: hash.digest('hex'), bytes: size <= ONE ? Buffer.concat(kept) : null, raw };
  } catch {
    return null;
  } finally {
    await open?.close();
  }
}

/** A file as a run without the change left it. The hash of one that is not plain is empty. */
export interface Kept {
  hash: string;
  raw: boolean;
  /** The bytes of a text, as far as there is room for them. */
  text: Buffer | null;
}

/** What the commands wrote in a run without the change. */
export async function wroteIn(repo: string, files: readonly string[]): Promise<Map<string, Kept>> {
  const all = new Map<string, Kept>();
  let room = TEXTS;
  for (const file of files) {
    const { hash = '', bytes = null, raw = false } = (await read(repo, file)) ?? {};
    const text = !raw && bytes && bytes.length <= Math.min(TEXT, room) ? bytes : null;
    room -= text?.length ?? 0;
    all.set(file, { hash, raw, text });
  }
  return all;
}

/**
 * What two runs of the same commands on the same files both wrote. null stands for a file on which
 * they do not agree: it holds the time, the folder of the run or a picture that comes out
 * different each time. Nobody can say of such a file that a change altered it.
 */
export function agreed(
  one: ReadonlyMap<string, Kept>,
  two: ReadonlyMap<string, Kept>,
): Map<string, Kept | null> {
  const all = new Map<string, Kept | null>();
  for (const file of [...one.keys(), ...two.keys()]) {
    const kept = one.get(file);
    all.set(file, kept && kept.hash === two.get(file)?.hash ? kept : null);
  }
  return all;
}

/**
 * Takes over into `ours`, the text of the repo, what a change made different in `mid`, which the
 * commands write without it: `theirs` is what they write with it. Where the repo differs from
 * `mid` at the same place, that place is taken as the commands write it. null when this would
 * bring mostly what the change did not cause. git takes lines that follow on each other for one
 * place, so in a list with one line for each page that can be the line of every page.
 */
async function merge(
  dir: string,
  ours: Buffer,
  mid: Buffer,
  theirs: Buffer,
): Promise<Buffer | null> {
  const files = { ours, mid, theirs };
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), bytes);
  // It writes the result into the first file, where no reader of an output can alter its bytes.
  const did = await git(['merge-file', '--theirs', ...Object.keys(files)], 120_000, {
    plain: true,
    cwd: dir,
  });
  if (did.code !== 0) throw new Error(fault(did.err) ?? 'git could not merge a text.');
  const result = fs.readFileSync(path.join(dir, 'ours'));
  const [had, without, now, got] = [ours, mid, theirs, result].map(
    (bytes) => new Set(bytes.toString('utf8').split('\n')),
  ) as [Set<string>, Set<string>, Set<string>, Set<string>];
  const only = (one: Set<string>, ...others: Set<string>[]) =>
    [...one].filter((line) => !others.some((other) => other.has(line)));
  const caused = only(now, without).length + only(without, now).length;
  const beside =
    only(got, had).filter((line) => without.has(line)).length + only(had, without, got).length;
  return beside > BESIDE * Math.max(caused, 1) ? null : result;
}

/** The files of a work folder that differ from what git holds of them: the owner changed them by hand since, and they are theirs. */
export async function byHand(admin: string, work: string): Promise<Set<string>> {
  const args = ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all'];
  const did = await inWork(admin, work, args);
  if (did.code !== 0)
    throw new Error(fault(did.err) ?? 'git could not read the folder of the change.');
  // The second letter of a row says so.
  const rows = did.out.split('\0').filter((row) => row && row[1] !== ' ');
  return new Set(rows.map((row) => row.slice(3)));
}

/** True for a path that leads into what git or a package manager keeps for itself. */
const closed = (file: string) =>
  file.split('/').some((part) => /^(?:|\.{1,2}|\.git|node_modules)$/i.test(part));

/** What the commands wrote because of a change. */
export interface Written {
  /** The files to put into the work folder. */
  fresh: { path: string; bytes: Buffer }[];
  /** The files that stand in the work folder with these bytes already. */
  same: string[];
  /** How many were left out, each for a reason of its own. */
  left: number;
}

/**
 * Chooses from the files that the commands of a site wrote in the copy `repo` of a change the ones
 * that go into its work folder. `without` is what they write on the repo without the change, which
 * is the commit `from`, and `base` is the folder of the run. "large" when their bytes are more than
 * one change should bring. Who adds them counts them.
 */
export async function choose(
  repo: string,
  files: readonly string[],
  base: string,
  without: ReadonlyMap<string, Kept | null>,
  { admin, work, from }: { admin: string; work: string; from: string },
): Promise<Written | 'large'> {
  const ask = async (args: string[], input?: string, none = 0, how: How = {}) => {
    const did = await inWork(admin, work, args, 120_000, { input, ...how });
    if (did.code !== 0 && did.code !== none)
      throw new Error(fault(did.err) ?? 'git could not read the folder of the change.');
    return did.out.split('\0');
  };
  const open = files.filter(
    (file) => !closed(file) && nameable(file) && plainAt(work, file) !== false,
  );
  // Each name goes to git on its input, where it is no option. This question takes no letter-for-letter
  // names, and the ./ keeps git from reading a colon at the start as a sign of its own.
  const ignored = new Set(
    await ask(
      ['--no-literal-pathspecs', 'check-ignore', '--stdin', '-z'],
      open.map((file) => `./${file}\0`).join(''),
      1,
    ),
  );
  // git would put the bytes where the repo expects what a program such as git-lfs makes of them.
  const said = await ask(
    ['check-attr', '--stdin', '-z', 'filter'],
    open.map((file) => `${file}\0`).join(''),
  );
  const filtered = new Set(
    said.filter((_, n) => n % 3 === 0 && !/^(?:unspecified|unset)$/.test(said[n + 2] ?? '')),
  );
  const free = new Set(open.filter((file) => !ignored.has(`./${file}`) && !filtered.has(file)));
  const hand = await byHand(admin, work);
  // Beside the box of the run and not in it, so that no program that a command left behind can
  // write there. It goes with the folder of the run.
  const merging = path.join(base, 'merge');
  const repos = path.join(merging, 'repo');
  // A picture has no parts, so nobody needs to know how the repo has it.
  const shared = [...free].filter((file) => without.get(file)?.raw === false);
  if (shared.length) {
    fs.mkdirSync(repos, { recursive: true });
    // git writes them as it wrote them into the copies that the commands got. What it prints would
    // not do: a text is made of that, and a byte that is no letter gets lost.
    const how = { plain: true, env: { GIT_INDEX_FILE: path.join(merging, 'index') } };
    await ask(['read-tree', from], undefined, 0, how);
    const has = new Set(await ask(['ls-files', '-z'], undefined, 0, how));
    await ask(
      ['checkout-index', '-z', '--stdin', `--prefix=${repos}/`],
      shared.flatMap((file) => (has.has(file) ? `${file}\0` : [])).join(''),
      0,
      how,
    );
  }
  /** What a change gets of a file: all of it, a part, nothing, or null when nobody can say which part. */
  const partOf = async (file: string, got: Plain): Promise<Plain | 'nothing' | null> => {
    const mid = without.get(file);
    const ours = mid && !got.raw ? await read(repos, file) : null;
    // A new file, a picture, or a repo that is in step with its command: all of it is the change.
    if (!mid || !ours || ours.raw || ours.hash === mid.hash) return got;
    const texts = [ours.bytes, mid.text, got.bytes].map((bytes) =>
      bytes && bytes.length <= TEXT && isUtf8(bytes) ? bytes : null,
    );
    const [one, two, three] = texts;
    const bytes = one && two && three && (await merge(merging, one, two, three));
    if (!bytes) return null;
    return bytes.equals(one) ? 'nothing' : { hash: hashOf(bytes), bytes, raw: false };
  };
  // A tool can name the same folder without this part, which is a link to it on a Mac.
  const here = base.replace(/^\/private(?=\/)/, '');
  const fresh: Written['fresh'] = [];
  const same: string[] = [];
  let left = 0;
  let size = 0;
  for (const file of files) {
    const got = await read(repo, file);
    const before = without.get(file);
    if (before?.hash === (got?.hash ?? '')) continue;
    const part =
      got && free.has(file) && before !== null && !got.bytes?.includes(here)
        ? await partOf(file, got)
        : null;
    if (part === 'nothing') continue;
    if (part && (await read(work, file))?.hash === part.hash) {
      same.push(file);
      continue;
    }
    if (!part || hand.has(file)) {
      left += 1;
      continue;
    }
    size += part.bytes?.length ?? Infinity;
    if (size > ALL) return 'large';
    fresh.push({ path: file, bytes: part.bytes ?? Buffer.alloc(0) });
  }
  return { fresh, same, left };
}

/** Writes one of them into the work folder. */
export function put(work: string, { path: file, bytes }: Written['fresh'][number]): void {
  const place = path.join(work, file);
  fs.mkdirSync(path.dirname(place), { recursive: true });
  const { O_WRONLY, O_CREAT, O_TRUNC, O_NOFOLLOW } = fs.constants;
  const open = fs.openSync(place, O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW);
  try {
    fs.writeFileSync(open, bytes);
  } finally {
    fs.closeSync(open);
  }
}
