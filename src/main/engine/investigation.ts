import { createHash } from 'node:crypto';
import type { Initiative, Task } from '../../shared/board';
import { verified } from '../../shared/initiative';
import type { Objective } from '../../shared/strategy';
import { isRecord } from './ask';
import { data, visible } from './fence';
import { line } from './profile';
import { redact } from './redact';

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
const editorial: Record<Area, string> = {
  Product:
    'Walk through an article as a reader. Verify the promised answer, worked example and next step.',
  Engineering:
    'Trace archive templates, pagination, canonical URLs and feeds. Find shared faults that break many reading paths.',
  Growth:
    'Check how readers discover existing answers through topic pages, related links, feeds and search. Prefer a useful existing URL.',
  Conversion:
    'Follow a reader to the promised next step. Verify destinations and downloads. Do not assume a signup is needed.',
  Retention:
    'Revisit a series as a returning reader. Look for missing updates, broken sequences and hard-to-find follow-ups.',
  Maintenance:
    'Check time-sensitive claims, source links and documented versions. Age alone does not justify a rewrite.',
};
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

type Review = NonNullable<Initiative['review']>;
export const batch = 3;

export function savedReview(value: unknown): Review | undefined {
  if (!isRecord(value)) return;
  const { at, revision, state } = value;
  if (
    typeof at !== 'string' ||
    !Number.isFinite(Date.parse(at)) ||
    typeof revision !== 'string' ||
    !/^[a-f0-9]{64}$/.test(revision) ||
    !(state === 'pending' || state === 'incomplete' || state === 'met' || state === 'unmet')
  )
    return;
  const evidence = line(redact(visible(value.evidence)), 600);
  if (!evidence && (state === 'met' || state === 'unmet')) return;
  return { at, revision, state, evidence };
}

/** Bind a review to the actual steps and deliveries. The last task in the list
 * need not be the last to ship, and a direct push may have no live monitor. */
function completed(group: Initiative, tasks: Map<number, Task>) {
  const deliveries = [];
  let at = '';
  for (const id of group.steps) {
    const task = tasks.get(id);
    const made = task?.forged;
    if (!task || task.outside || !made?.ok || !made.pushed?.ok || !verified(task)) return;
    const shipped = made.released?.ok
      ? (made.released.deployment?.at ?? made.released.at)
      : made.opened?.ok && made.opened.end?.at;
    if (!shipped) return;
    if (!at || Date.parse(shipped) > Date.parse(at)) at = shipped;
    deliveries.push([
      id,
      task.added,
      task.key,
      task.title,
      task.kind,
      task.why,
      task.evidence,
      task.todo,
      task.done,
      made.at,
      made.pushed.commit,
      shipped,
    ]);
  }
  const revision = createHash('sha256')
    .update(JSON.stringify([group.title, group.acceptance, deliveries]))
    .digest('hex');
  return { at, revision };
}

export function clearStaleReviews(tasks: Task[]) {
  if (!tasks.some((t) => t.initiative?.review)) return;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const { initiative: group } of tasks) {
    if (group?.review && completed(group, byId)?.revision !== group.review.revision)
      delete group.review;
  }
}

/** Give every new goal a turn before retrying inconclusive ones, oldest attempt first. */
export function followUps(tasks: readonly Task[], since?: string) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  return tasks
    .flatMap(({ id, initiative: group }) => {
      if (!group) return [];
      const result = completed(group, byId);
      if (!result) return [];
      const last = group.review;
      if (last?.state === 'met' || last?.state === 'unmet') return [];
      if (!last && since && Date.parse(result.at) <= Date.parse(since)) return [];
      const retry = last?.state === 'incomplete' ? Date.parse(last.at) : 0;
      return [{ task: id, group, ...result, retry }];
    })
    .sort((a, b) => a.retry - b.retry || Date.parse(a.at) - Date.parse(b.at) || a.task - b.task);
}

type Queue = ReturnType<typeof followUps>;

export function assess(
  tasks: Task[],
  queue: Queue,
  value: unknown,
  at: string,
  verifiedLines: (text: string) => boolean,
) {
  if (!queue.length) return;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const answers = Array.isArray(value) ? (value as unknown[]).filter(isRecord) : [];
  for (const [index, { task, revision, group: sent }] of queue.entries()) {
    const group = byId.get(task)?.initiative;
    // A changed goal, rollback or newer review supersedes this attempt.
    if (
      !group ||
      completed(group, byId)?.revision !== revision ||
      group.review?.at !== sent.review?.at
    )
      continue;
    if (index >= batch) {
      group.review ??= { at, revision, state: 'pending', evidence: '' };
      continue;
    }
    const matching = answers.filter((one) => one.task === task);
    const answer = matching.length === 1 ? matching[0] : undefined;
    const state = answer?.state;
    const evidence = line(redact(visible(answer?.evidence)), 600);
    const conclusive =
      (state === 'met' || state === 'unmet') && /\s/.test(evidence) && verifiedLines(evidence);
    group.review = {
      at,
      revision,
      state: conclusive ? state : 'incomplete',
      evidence: conclusive || state === 'incomplete' ? evidence : '',
    };
  }
}

export function followUp(queue: Queue) {
  if (!queue.length) return '';
  const goals = queue
    .slice(0, batch)
    .map(({ task, group: { title, acceptance }, at }) => ({ task, title, acceptance, at }));
  return (
    'Check these completed initiatives against the current repository and tests. Do not infer live results. Return exactly one entry in reviews for each task number here. In evidence name file:line and what you observed. Mark met only if the combined workflow satisfies every criterion. For unmet explain the specific gap and propose a task if appropriate. Mark incomplete when the evidence is insufficient and explain what is missing.\n' +
    data('completed initiatives', JSON.stringify(goals))
  );
}

export function investigationBrief(
  { area, code, content, since }: Investigation,
  tasks: readonly Task[],
  queue = followUps(tasks, since),
  publishing = false,
) {
  return [
    'Investigation: ' + area + '. ' + (publishing ? editorial : questions)[area],
    'Use the product brief and the 30-day focus to choose a concrete user outcome. Check what has already shipped before proposing more work. Urgent breakage still comes first.',
    'Prefer work for ' +
      [code && 'Forge (code)', content && 'Beacon (content)'].filter(Boolean).join(' and ') +
      '. Keep the actual kind and approval requirements of each task. Cite the evidence and a reproducible check. Return no tasks if nothing clears that bar.',
    'When one goal needs ordered changes, propose one initiative with a title, shared testable acceptance criteria in acceptance, and steps listing the exact keys of 2 or more new tasks in dependency order. Each step must be independently safe, verifiable and suitable for an enabled worker. Include tests and any necessary documentation. Do not group unrelated work or reference earlier tasks. Otherwise omit initiative or give empty strings and an empty steps list.',
    followUp(queue),
  ]
    .filter(Boolean)
    .join('\n');
}
