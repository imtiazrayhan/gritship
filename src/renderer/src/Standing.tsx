import type { Task } from '../../shared/board';
import { prerequisite } from '../../shared/initiative';
import { standing } from './counting';
import type { Facts } from './desk';
import { Badge } from './Parts';
import { aside, fresh } from './planning';
import { wait } from './steering';

/** How a task stands: a badge when something is out of the usual with it, and else a few words or nothing. */
export function Standing({ task, facts }: { task: Task; facts: Facts }) {
  const { board, helm, beacon, agents } = facts;
  const dependency = prerequisite(board?.tasks ?? [], task.id);
  const stands = standing(task, facts);
  const words = aside(
    task,
    wait(task, helm?.waits ?? []) === 'helm',
    fresh(task, board?.last ?? null, beacon?.last ?? null, agents?.agents),
  );
  return (
    <>
      {dependency !== null && <Badge tone="grey">Waiting for #{dependency}</Badge>}
      {stands && <Badge tone={stands.tone}>{stands.text}</Badge>}
      {words && <span className="aside">{words}</span>}
    </>
  );
}
