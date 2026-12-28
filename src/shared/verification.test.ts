import { expect, it } from 'vitest';
import { criteriaOf } from './verification';

it('keeps the conditions on each requirement and separates the shared goal from this step', () => {
  expect(
    criteriaOf(
      { done: '1. The archive opens.\n- Keep 1.5 MB files.\n\n* Keep 1.5 MB files.' },
      { title: 'Export', steps: [1, 2], acceptance: 'Export works in the app and is documented.' },
    ),
  ).toEqual([
    'The archive opens.',
    'Keep 1.5 MB files.',
    'Shared goal · Export works in the app and is documented.',
  ]);
  expect(criteriaOf({ done: '  ' })).toEqual([]);
});

it('bounds the list without discarding the final constraint', () => {
  const list = criteriaOf({ done: Array.from({ length: 12 }, (_, i) => 'Rule ' + i).join('\n') });
  expect(list).toHaveLength(8);
  expect(list.at(-1)).toContain('Rule 11');
});
