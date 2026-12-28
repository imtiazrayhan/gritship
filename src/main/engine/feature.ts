// A proposal is untrusted, including after a restart. Keep only what the owner
// can review. In particular, a model cannot supply task IDs or permission to run.
import { createHash } from 'node:crypto';
import type { Feature, FeatureDecision, Proposal } from '../../shared/feature';
import { isRecord } from './ask';
import { data, visible } from './fence';
import { line } from './profile';
import { redact } from './redact';

export const featureSteps = 5;

// A cut could hide an exclusion or change what counts as done.
function field(value: unknown, limit: number) {
  const clean = line(redact(visible(value)), limit + 1);
  return [...clean].length <= limit ? clean : '';
}

function summary(value: Record<string, unknown>): Feature | null {
  const title = field(value.title, 120);
  const why = field(value.why, 600);
  const scope = field(value.scope, 600);
  const acceptance = field(value.acceptance, 400);
  return title && why && scope && acceptance ? { title, why, scope, acceptance } : null;
}

export function draftOf(value: unknown): Omit<Proposal, 'id'> | null {
  if (!isRecord(value) || !Array.isArray(value.tasks)) return null;
  const feature = summary(value);
  if (!feature || !value.tasks.length || value.tasks.length > featureSteps) return null;
  const tasks: Proposal['tasks'] = [];
  for (const step of value.tasks as unknown[]) {
    if (!isRecord(step)) return null;
    const { kind, priority } = step;
    const title = field(step.title, 120);
    const todo = field(step.todo, 1200);
    const done = field(step.done, 1200);
    if (
      !title ||
      !todo ||
      !done ||
      (kind !== 'code' && kind !== 'content') ||
      (priority !== 'p1' && priority !== 'p2' && priority !== 'p3') ||
      tasks.some((t) => t.title.toLowerCase() === title.toLowerCase())
    )
      return null;
    tasks.push({ title, kind, priority, todo, done });
  }
  return { ...feature, tasks };
}

/** Bind the button to this revision, even if the file changes before the click. */
export function proposalOf(
  value: unknown,
  chat: number,
  index: number,
  at: string,
): Proposal | undefined {
  const draft = draftOf(value);
  if (!draft) return;
  const id = createHash('sha256')
    .update(JSON.stringify([chat, index, at, draft]))
    .digest('hex');
  return { ...draft, id };
}

const positive = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n > 0;

export function decisionsOf(value: unknown, tasks: Set<number>): FeatureDecision[] | null {
  if (!Array.isArray(value)) return null;
  const decisions: FeatureDecision[] = [];
  const seen = new Set<string>();
  for (const one of value as unknown[]) {
    if (!isRecord(one)) return null;
    const feature = summary(one);
    const { id, chat, at } = one;
    const ids = one.tasks;
    if (
      !feature ||
      typeof id !== 'string' ||
      !/^[a-f0-9]{64}$/.test(id) ||
      seen.has(id) ||
      !positive(chat) ||
      typeof at !== 'string' ||
      Number.isNaN(Date.parse(at)) ||
      !Array.isArray(ids) ||
      ids.length > featureSteps ||
      new Set(ids).size !== ids.length ||
      !ids.every((n: unknown) => positive(n) && tasks.has(n))
    )
      return null;
    seen.add(id);
    decisions.push({ ...feature, id, chat, at, tasks: ids });
  }
  return decisions;
}

/** Only Helm gets the decision history. A proposal's rationale is not a reason for declining it. */
export function featureContext(decisions: readonly FeatureDecision[] = [], draft?: Proposal) {
  const recent = decisions
    .slice(-10)
    .map(({ title, why, scope, acceptance, tasks, at }) =>
      tasks.length
        ? [
            at,
            'Approved',
            title,
            why,
            scope,
            acceptance,
            tasks.map((id) => '#' + id).join(', '),
          ].join(' · ')
        : [at, 'Declined', title, scope].join(' · '),
    );
  return [
    ...(recent.length ? [data('feature decisions', recent.join('\n'))] : []),
    ...(draft && !decisions.some((d) => d.id === draft.id)
      ? [data('current proposal for review', JSON.stringify({ ...draft, id: undefined }))]
      : []),
  ];
}
