import type { Task } from '../../shared/board';
import { verified } from '../../shared/initiative';
import type { Objective } from '../../shared/strategy';
import { data } from './fence';

const questions = {
  Product:
    'Trace a promised workflow from first use to the first useful result. Find missing or broken steps and obstacles in onboarding.',
  Engineering:
    'Trace failure and recovery paths. Check reliability, performance and regressions that lack a test.',
  Growth:
    'Trace how someone finds a useful page. Check keywords supported by search data or the product brief, internal links, missing explanations and comparisons with documented alternatives.',
  Conversion:
    'Follow a visitor from a landing page through pricing, signup or download. Look for broken actions and contradictory promises.',
  Retention:
    'Follow a returning user. Check saved progress, repeat workflows, error recovery and avoidable friction.',
  Maintenance:
    'Check dependency findings, failing checks, stale instructions and integrations that no longer match the code.',
};
export type Area = keyof typeof questions;
export const areas = Object.keys(questions) as Area[];
export interface Investigation {
  area: Area;
  code: boolean;
  content: boolean;
  since?: string;
}

export function nextArea(focus: Objective, last?: Area): Area {
  if (last) return areas[(areas.indexOf(last) + 1) % areas.length]!;
  const first: Record<Objective, Area> = {
    Build: 'Engineering',
    Acquire: 'Growth',
    Activate: 'Product',
    Retain: 'Retention',
  };
  return first[focus];
}

/** Ask once about the combined result. The last step might have been in a
 * different worker's worktree when the first step was checked. */
function followUp(tasks: readonly Task[], since?: string) {
  const completed = tasks.flatMap(({ initiative }) => {
    if (!initiative) return [];
    const steps = initiative.steps.map((id) => tasks.find((t) => t.id === id));
    if (!steps.every((step) => step && !step.outside && verified(step))) return [];
    const last = steps.at(-1)?.forged;
    if (!last?.ok) return [];
    const at = last.released?.ok
      ? last.released.deployment?.at
      : last.opened?.ok && last.opened.end?.at;
    if (!at || (since && Date.parse(at) <= Date.parse(since))) return [];
    return [{ at, title: initiative.title, acceptance: initiative.acceptance }];
  });
  if (!completed.length) return '';
  const recent = completed.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 3);
  return (
    'Check these completed initiatives against the current repository and tests. Report any unmet acceptance criterion with concrete evidence. Do not infer live results.\n' +
    data('completed initiatives', JSON.stringify(recent))
  );
}

export function investigationBrief(
  { area, code, content, since }: Investigation,
  tasks: readonly Task[],
) {
  return [
    'Investigation: ' + area + '. ' + questions[area],
    'Use the product brief and the 30-day focus to choose a concrete user outcome. Check what has already shipped before proposing more work. Urgent breakage still comes first.',
    'Prefer work for ' +
      [code && 'Forge (code)', content && 'Beacon (content)'].filter(Boolean).join(' and ') +
      '. Keep the actual kind and approval requirements of each task. Cite the evidence and a reproducible check. Return no tasks if nothing clears that bar.',
    'When one goal needs ordered changes, propose one initiative with a title, shared testable acceptance criteria in acceptance, and steps listing the exact keys of 2 or more new tasks in dependency order. Each step must be independently safe, verifiable and suitable for an enabled worker. Include tests and any necessary documentation. Do not group unrelated work or reference earlier tasks. Otherwise omit initiative or give empty strings and an empty steps list.',
    followUp(tasks, since),
  ]
    .filter(Boolean)
    .join('\n');
}
