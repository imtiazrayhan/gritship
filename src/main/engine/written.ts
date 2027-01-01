// What the commands of a site wrote in the copy in which GritShip ran them, and which of it may go
// into a change. This is the one place where a file that the code of strangers wrote leaves the box
// of the checks. So a file is taken for what it is on the disk and not for what its name says, and
// each doubt leaves it out.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { nameable } from './fence';
import { inWork } from './git';
import { fault } from './project';

/** The most bytes of one file, and of all files, that GritShip adds to a change. */
const ONE = 10_000_000;
const ALL = 20_000_000;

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

/**
 * The hash of a plain file, and its bytes unless it has too many of them for a change. null for
 * anything else. It is read once, and what was read is what counts from there on: a program that
 * a command left behind can still write in the box.
 */
async function read(
  root: string,
  file: string,
): Promise<{ hash: string; bytes: Buffer | null } | null> {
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
    for await (const some of open.createReadStream({ autoClose: false })) {
      const chunk = some as Buffer;
      hash.update(chunk);
      size += chunk.length;
      if (size <= ONE) kept.push(chunk);
    }
    return { hash: hash.digest('hex'), bytes: size <= ONE ? Buffer.concat(kept) : null };
  } catch {
    return null;
  } finally {
    await open?.close();
  }
}

/** What a command wrote, each file by its hash. A file that is not plain has an empty one. */
export async function hashesOf(
  repo: string,
  files: readonly string[],
): Promise<Map<string, string>> {
  const all = new Map<string, string>();
  for (const file of files) all.set(file, (await read(repo, file))?.hash ?? '');
  return all;
}

/**
 * What two runs of the same commands on the same files both wrote. null stands for a file on which
 * they do not agree: it holds the time, the folder of the run or a picture that comes out
 * different each time. Nobody can say of such a file that a change altered it.
 */
export function agreed(
  one: ReadonlyMap<string, string>,
  two: ReadonlyMap<string, string>,
): Map<string, string | null> {
  const all = new Map<string, string | null>();
  for (const file of [...one.keys(), ...two.keys()]) {
    const hash = one.get(file);
    all.set(file, hash !== undefined && hash === two.get(file) ? hash : null);
  }
  return all;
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
 * that go into its work folder. `without` is what they write on the repo without the change, and
 * `base` is the folder of the run. "large" when their bytes are more than one change should bring.
 * Who adds them counts them, together with the ones that the change has from before.
 */
export async function choose(
  repo: string,
  files: readonly string[],
  base: string,
  without: ReadonlyMap<string, string | null>,
  { admin, work }: { admin: string; work: string },
): Promise<Written | 'large'> {
  const ask = async (args: string[], input?: string, none = 0) => {
    const did = await inWork(admin, work, args, 120_000, { input });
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
  // What the owner changed by hand since is theirs. Its second letter says so.
  const hand = new Set(
    (await ask(['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']))
      .filter((row) => row && row[1] !== ' ')
      .map((row) => row.slice(3)),
  );
  // A tool can name the same folder without this part, which is a link to it on a Mac.
  const here = base.replace(/^\/private(?=\/)/, '');
  const fresh: Written['fresh'] = [];
  const same: string[] = [];
  let left = 0;
  let size = 0;
  for (const file of files) {
    const got = await read(repo, file);
    const before = without.get(file);
    if (before === (got?.hash ?? '')) continue;
    const ours = got && free.has(file) && before !== null;
    if (ours && (await read(work, file))?.hash === got.hash) {
      same.push(file);
      continue;
    }
    if (!ours || hand.has(file) || got.bytes?.includes(here)) {
      left += 1;
      continue;
    }
    size += got.bytes?.length ?? Infinity;
    if (size > ALL) return 'large';
    fresh.push({ path: file, bytes: got.bytes ?? Buffer.alloc(0) });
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
