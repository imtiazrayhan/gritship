import type { CriterionReview, Task } from '../../shared/board';
import { criteriaOf } from '../../shared/verification';
import { isRecord, type Schema } from './ask';
import { data, visible } from './fence';
import { line } from './profile';
import { redact } from './redact';

const statuses = ['supported', 'failed', 'uncertain'] as const;
const criterionText = (value: unknown) => redact(visible(value)).trim();

export function criterionFields(task?: Task): Record<string, Schema> {
  if (!task || !criteriaOf(task).length) return {};
  return {
    criteria: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          number: { type: 'integer' },
          status: { type: 'string', enum: statuses },
          evidence: { type: 'string' },
        },
        required: ['number', 'status', 'evidence'],
        additionalProperties: false,
      },
    },
  };
}

export function checklist(task: Task) {
  const items = criteriaOf(task);
  return items.length
    ? [
        data(
          'acceptance criteria',
          items.map((item, i) => `${i + 1}. ${criterionText(item)}`).join('\n'),
        ),
      ]
    : [];
}

export function reviewRules(task?: Task) {
  return [
    'Trace the changed behavior through a caller to its observable result and check a failure or boundary case. Separate what code shows from what a test actually exercised. Shared initiative goals are context. Leave work assigned to later steps out of this judgment.',
    ...(task && criteriaOf(task).length
      ? [
          'Return criteria in the order of the numbered acceptance criteria, one entry per number. Give its number, status and brief evidence citing a file, code path or relevant check. Use supported only when the evidence covers the whole item. For failed, include a concrete defect in your findings. For uncertain, explain which observation is missing. Do not invent a defect to explain missing evidence.',
        ]
      : []),
  ];
}

/** Live answers refer to positions. Only the task can supply the text to keep beside the evidence. */
export function savedCriteria(value: unknown, task?: Task): CriterionReview[] | undefined {
  const expected = task && criteriaOf(task);
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > 8 ||
    (expected && value.length !== expected.length)
  )
    return;
  const rows: CriterionReview[] = [];
  for (const [i, row] of (value as unknown[]).entries()) {
    if (!isRecord(row) || (expected && row.number !== i + 1)) return;
    const criterion = criterionText(expected ? expected[i] : row.criterion);
    const status = statuses.find((s) => s === row.status);
    const evidence = line(redact(visible(row.evidence)), 600);
    if (!criterion || [...criterion].length > 1200 || !status || !evidence) return;
    rows.push({ criterion, status, evidence });
  }
  return rows;
}

/** True when a reading has an answer for each present criterion of a task, whatever it says. */
export function judged(task: Task, rows: CriterionReview[] = []) {
  const items = criteriaOf(task);
  return (
    items.length === rows.length &&
    rows.every((row, i) => row.criterion === criterionText(items[i]))
  );
}

/** A stored reading from before criterion reviews can still be displayed and used. */
export function supported(task: Task, rows?: CriterionReview[]) {
  return !rows || (judged(task, rows) && rows.every((row) => row.status === 'supported'));
}
