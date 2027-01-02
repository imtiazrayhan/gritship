import { describe, expect, it } from 'vitest';
import type { Checks, Step, Task } from '../../shared/board';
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
    'PASS ' + file + ' pending',
    'WARN ' + file,
    '✓ ' + file + ' todo',
    '✓ ' + file + ' (1 test | 1 todo)',
  ])
    expect(passedFiles(line)).toEqual([]);
});
it('allows status words in passing test titles and directories', () => {
  expect(passedFiles('✓ ' + file + ' > preserves pending changes')).toEqual([file]);
  expect(passedFiles('✔ ' + file + ' > lists skipped steps')).toEqual([file]);
  expect(passedFiles('PASS todo/' + file)).toEqual(['todo/' + file]);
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
  const isolated = (out: string, assertion = file) =>
    reproduced({ ...checks, steps: [{ ...test, ok: false, out, assertion }] }, file);
  expect(isolated('ERR_ASSERTION')).toBe(true);
  expect(isolated('ERR_ASSERTION', 'src/gritship-regression-2.test.ts')).toBe(false);
  expect(isolated('The suite was stopped')).toBe(false);
  expect(isolated('SyntaxError')).toBe(false);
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
describe('the proof that a test passed', () => {
  const test: Step = { name: 'test', ok: true, secs: 1, out: null, regressions: [file] };
  const build: Step = { name: 'build', ok: false, secs: 1, out: 'offline' };
  const ran = (steps: Step[], left: string[] = []): Checks => ({
    ran: true,
    at: '2026-12-28T12:00:00Z',
    steps,
    left,
  });
  it('counts beside another check that fails without the change too', () => {
    expect(passing(ran([test, { ...build, alone: true }]))?.regressions).toEqual([file]);
  });
  it('does not count beside a check that failed because of the change', () => {
    expect(passing(ran([test, build]))).toBeUndefined();
  });
  it('is missing when the test itself fails, with or without the change', () => {
    const red: Step = { ...test, ok: false, out: 'FAIL' };
    expect(passing(ran([red]))).toBeUndefined();
    expect(passing(ran([{ ...red, alone: true }]))).toBeUndefined();
  });
  it('is missing when a check was left out', () => {
    expect(passing(ran([test, { ...build, alone: true }], ['lint']))).toBeUndefined();
  });
});
it('keeps regression protection after a failed rollback but retires it after a successful undo', () => {
  const regression = { file, blob: 'a'.repeat(40) };
  const task = (ok: boolean) =>
    ({ forged: { ok: true, regression, released: { ok: true, undo: { ok } } } }) as Task;
  expect(protectedTests([task(false)])).toEqual([regression]);
  expect(protectedTests([task(true)])).toEqual([]);
});

it('protects a verified PR regression even after clearing, only for that task and head', () => {
  const at = '2026-12-28T12:00:00Z';
  const head = 'b'.repeat(40);
  const regression = { file, blob: 'a'.repeat(40) };
  const checks = {
    ran: true as const,
    at,
    steps: [{ name: 'test', ok: true, secs: 1, out: null, regressions: [file] }],
    left: [],
    against: { head, base: 'c'.repeat(40) },
  };
  const task = (more: object = {}, id = 1): Task => ({
    id,
    added: at,
    key: 'pr-test',
    title: 'Regression',
    priority: 'p2',
    auto: true,
    by: 'claude',
    why: 'Broken',
    todo: 'Fix',
    evidence: file,
    done: 'Pass the test',
    closed: { as: 'done', at },
    forged: {
      ok: true,
      at,
      by: 'claude',
      branch: 'test',
      folder: 'work',
      files: [],
      more: 0,
      regression,
      checks,
      pushed: { ok: true, commit: head, at, base: 'main' },
      opened: { ok: true, number: 1, at, end: { as: 'merged', at } },
      ...more,
    },
  });
  expect(protectedTests([task()])).toEqual([regression]);
  expect(protectedTests([task({ cleared: '2026-12-29T12:00:00Z' })])).toEqual([regression]);
  expect(protectedTests([task({}, 2)])).toEqual([]);
  expect(protectedTests([task({ pushed: { ok: true, commit: checks.against.base } })])).toEqual([]);
  expect(protectedTests([task({ opened: { ok: true, end: { as: 'closed' } } })])).toEqual([]);
  expect(protectedTests([task({ checks: { ...checks, left: ['build'] } })])).toEqual([]);
});
