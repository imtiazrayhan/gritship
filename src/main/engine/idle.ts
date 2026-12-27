// Whether somebody still works on the product: the newest commit on GitHub that GritShip did not
// make. The commits of GritShip carry the name of the owner, so the name does not tell whose one is.
import type { Task } from '../../shared/board';
import { inClone, withCloneLock } from './git';

/** The commits that GritShip pushed for these tasks, as far as the board names them. */
const ours = (tasks: readonly Task[]): string[] =>
  tasks.flatMap(({ forged }) => {
    if (!forged?.ok) return [];
    const { pushed, released } = forged;
    return [
      ...(pushed?.commit ? [pushed.commit] : []),
      ...(released?.ok ? [released.commit] : []),
      ...(released?.ok && released.undo?.ok ? [released.undo.commit] : []),
    ];
  });

/**
 * When somebody else than GritShip made the newest commit since a moment, on any branch that is on
 * GitHub, as an ISO date. Null when nobody did. It fails when GitHub cannot be asked.
 */
export function lastCommit(
  clone: string,
  since: Date,
  tasks: readonly Task[],
): Promise<string | null> {
  return withCloneLock(clone, async () => {
    // All the branches, as the clone got them: work can go on beside the main one for weeks.
    const fetched = await inClone(clone, ['fetch', '--quiet', 'origin'], 300_000);
    if (fetched.code !== 0) throw new Error('git could not fetch the repo.');
    const read = async (args: string[]) => {
      const did = await inClone(clone, args, 30_000);
      if (did.code !== 0) throw new Error('git could not read the commits.');
      return did.out.split('\n').filter(Boolean);
    };
    // The clone also remembers the pushes of tasks that are gone from the board.
    const sent = await read(['for-each-ref', '--format=%(objectname)', 'refs/gritship/pushed']);
    const known = new Set([...ours(tasks), ...sent]);
    const made = await read([
      ...['log', '--remotes=origin', `--since=${since.toISOString()}`],
      ...['--max-count=500', '--format=%H %cI'],
    ]);
    const dates = made.flatMap((one) => {
      const [commit = '', at = ''] = one.split(' ');
      return known.has(commit) ? [] : [Date.parse(at)];
    });
    const last = Math.max(...dates.filter(Number.isFinite));
    return Number.isFinite(last) ? new Date(last).toISOString() : null;
  });
}
