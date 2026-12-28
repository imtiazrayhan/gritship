import { expect, it } from 'vitest';
import { passedFiles } from './regression';

it('records a passing regression with a status word in its title', () => {
  const file = 'src/gritship-regression-1.test.ts';
  expect(passedFiles('✓ ' + file + ' > preserves pending changes')).toEqual([file]);
});
