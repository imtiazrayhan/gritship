// Follows a repository that its owner moved to another account or name on GitHub. GitHub still
// answers for the old address, so git and gh go on, but GritShip compares addresses.
import fs from 'node:fs';
import path from 'node:path';
import { forged, known as board } from './board';
import { besides } from './exec';
import { inClone, withCloneLock } from './git';
import { loadOutcomes } from './outcomeState';
import { githubRemotes, list, readdress, target } from './project';
import type { Moved } from './sentinelGit';
import { save, type Snapshot } from './sentinelState';

/** An address of GitHub as the owner reads it. */
export const shown = (address: string) => address.slice('https://'.length);

/** True while an experiment has a live flag. The key that stops it is sealed for the old address. */
function experiments(folder: string) {
  try {
    return loadOutcomes(folder).connections.some(
      ({ manager }) => manager && !['ready', 'design', 'paused'].includes(manager.phase),
    );
  } catch {
    // Nothing stops an experiment out of a file that cannot be read, here or at the old address.
    return false;
  }
}

/** Sets the remote of a clone to the new address, over https or SSH as it was. */
async function point(clone: string, address: string) {
  // A project can be without its clone, and there is nothing to set then.
  if (!fs.existsSync(path.join(clone, '.git'))) return;
  const failed = () => new Error('git could not set the new address of the clone.');
  const had = await inClone(clone, ['config', '--local', '--get', 'remote.origin.url']);
  if (had.code !== 0) throw failed();
  const old = target(had.out.trim());
  const to = target(address);
  // GritShip clones from GitHub only. Any other remote was set by hand.
  if (old.kind !== 'repo' || to.kind !== 'repo') return;
  const [next] = githubRemotes(to.owner, to.repo, old.ssh);
  const did = await inClone(clone, ['remote', 'set-url', 'origin', next!]);
  if (did.code !== 0) throw failed();
}

/** Gives all that is saved of a project the new address of its repository, or throws why not. */
export async function followMove(
  root: string,
  name: string,
  state: Snapshot,
  { from, to, ours }: Moved,
) {
  const folder = path.join(root, name);
  const clone = path.join(folder, 'repo');
  const not = (why: string) => new Error(`The repository is now at ${shown(to)}. GritShip ${why}`);
  const ready = () => {
    if (!ours)
      throw not('did not follow it, because your GitHub account does not administer it there.');
    const projects = list(root);
    const other = projects.find(({ repo }) => repo?.toLowerCase() === to.toLowerCase());
    if (other)
      throw not(`did not follow it, because the project “${other.name}” has that address already.`);
    if (projects.find((project) => project.name === name)?.repo !== from)
      throw new Error('The address of this project changed. Refresh to try again.');
    if (experiments(folder)) throw not('follows it when the running PostHog experiment has ended.');
    // Work that runs keeps the old address to its end, and what it saves would be refused then.
    if (besides()) throw not('follows it when the work that runs in this project has ended.');
  };
  ready();
  await withCloneLock(clone, async () => {
    await point(clone, to);
    ready();
    // Nothing waits from here on, so no work begins in between. project.json comes last. Until it
    // has the new address, each refresh meets the move again and completes it.
    state.repo = to;
    state.was = from;
    save(folder, state);
    for (const { id, forged: made } of board(name, root).tasks) {
      if (!made?.ok || made.repair?.repo !== from) continue;
      const did = { ...made, repair: { ...made.repair, repo: to } };
      if (!forged(name, id, did, '', root).ok)
        throw not(`could not write the new address on task #${id}. Refresh to try again.`);
    }
    readdress(folder, to);
  });
}
