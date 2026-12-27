import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Restore } from './ask';
import { git as start } from './git';

/**
 * Remembers every file in a git folder that git does not ignore, and returns the way to put
 * them all back. What git ignores, such as installed packages, is left alone both times.
 */
export async function keep(cwd: string): Promise<Restore> {
  // The picture of the folder goes into an index of our own. The folder's own index, with
  // what is staged in it, is never touched. Its folder is private to this user.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-keep-'));
  const index = path.join(dir, 'index');
  const git = async (...args: string[]) => {
    const did = await start(args, 120_000, { cwd, env: { GIT_INDEX_FILE: index } });
    if (did.code !== 0) throw new Error(`git ${args.join(' ')} failed: ${did.err.slice(-600)}`);
    return did;
  };
  const done = () => fs.rmSync(dir, { recursive: true, force: true });
  try {
    try {
      fs.copyFileSync(path.join(cwd, '.git', 'index'), index);
    } catch {
      // A new repository has no index yet. git starts an empty one.
    }
    await git('add', '-A');
    const tree = (await git('write-tree')).out.trim();
    const back = async () => {
      await git('read-tree', tree);
      await git('checkout-index', '-a', '-f');
      await git('clean', '-fdq');
    };
    return Object.assign(back, { done });
  } catch (error) {
    done();
    throw error;
  }
}
