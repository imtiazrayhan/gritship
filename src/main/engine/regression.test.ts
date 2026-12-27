import { expect, it } from 'vitest';
import type { Task } from '../../shared/board';
import { protectedTests, passedFiles, reproduced, regressionId, passing } from './regression';

const file = 'src/gritship-regression-1.test.ts';
it('reads only explicit passing test results and safe test paths', () => {
  expect(
    passedFiles('✓ ' + file + ' (1 test)\nPASS ' + file + '\nPASS ' + file + ' skipped'),
  ).toEqual([file]);
  for (const path of [
    '../' + file,
    '/' + file,
    'fixtures.json',
    'src/gritship-regression-0.spec.js',
    'a/./' + file,
  ])
    expect(regressionId(path)).toBeNull();
  for (const line of [
    'FAIL ' + file,
    'PASS ' + file + ' 1 skipped',
    'WARN ' + file,
    '✓ ' + file + ' todo',
  ])
    expect(passedFiles(line)).toEqual([]);
});
it('requires a clean baseline and a matching assertion failure', () => {
  const test = { name: 'test', ok: true, secs: 1, out: null };
  const checks = { ran: true as const, at: new Date().toISOString(), steps: [test], left: [] };
  expect(passing({ ...checks, steps: [{ ...test, empty: true }] })).toBeUndefined();
  expect(passing({ ...checks, marks: 'unread' })).toBeUndefined();
  const red = (out: string) =>
    reproduced({ ...checks, steps: [{ ...test, ok: false, out }] }, file);
  const fail = 'FAIL ' + file + '\nAssertionError: wrong value';
  expect(red(fail)).toBe(true);
  for (const msg of [
    'FAIL other.test.ts\nAssertionError',
    'FAIL ' + file + '\nSyntaxError',
    fail + '\nFAIL unrelated',
    fail + ' was stopped',
    fail + ' timed out',
    fail + ' cannot find module',
  ])
    expect(red(msg)).toBe(false);
});
it('keeps regression protection after a failed rollback but retires it after a successful undo', () => {
  const regression = { file, blob: 'a'.repeat(40) };
  const task = (ok: boolean) =>
    ({ forged: { ok: true, regression, released: { ok: true, undo: { ok } } } }) as Task;
  expect(protectedTests([task(false)])).toEqual([regression]);
  expect(protectedTests([task(true)])).toEqual([]);
});
