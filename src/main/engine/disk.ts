// How much is free on the disk of this Mac, for the work that needs a lot of it.
import fs from 'node:fs';
import os from 'node:os';

/** Less than this is too little for one more clone, or for the packages of one check. */
const SPACE = 2_000_000_000;

/** The bytes that are free, or null when nobody can say it. */
export const free = (): Promise<number | null> =>
  fs.promises.statfs(os.homedir()).then(
    ({ bavail, bsize }) => bavail * bsize,
    () => null,
  );

/** True while too little is free. A disk that says nothing holds nothing back. */
export async function full(bytes = free): Promise<boolean> {
  const left = await bytes();
  return left !== null && left < SPACE;
}
