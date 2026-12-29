// A run of the tests that is typed by hand, such as `npx vitest run forge`, does not pass
// through the script `test` of package.json, so the flags of that script do not reach it. These
// tests read the config that every run reads.
import os from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configDefaults } from 'vitest/config';
import config from '../vitest.config';

/** The config as a run reads it on a machine with that many cores, in CI or not. */
async function read(cores: number, ci: string, isolated?: string) {
  vi.spyOn(os, 'availableParallelism').mockReturnValue(cores);
  vi.stubEnv('CI', ci);
  vi.stubEnv('GRITSHIP_ISOLATED_CHECK', isolated);
  vi.resetModules();
  return (await import('../vitest.config')).default;
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('the config of the tests', () => {
  it('leaves out the folders that hold other checkouts, in every run', () => {
    expect(config.test?.exclude).toEqual(expect.arrayContaining(['.claude/**', 'reference/**']));
  });

  it('still leaves out what Vitest leaves out by itself', () => {
    expect(config.test?.exclude).toEqual(expect.arrayContaining(configDefaults.exclude));
  });
});

describe('the workers of one run', () => {
  it('are half the cores, since other runs share the Mac', async () => {
    expect((await read(10, '')).test?.maxWorkers).toBe(5);
    expect((await read(9, '')).test?.maxWorkers).toBe(4);
  });

  it('are never fewer than one', async () => {
    expect((await read(1, '')).test?.maxWorkers).toBe(1);
  });

  it('share the Mac when GritShip sets CI for an isolated check', async () => {
    expect((await read(10, '1', '1')).test?.maxWorkers).toBe(5);
    expect((await read(1, '1', '1')).test?.maxWorkers).toBe(1);
  });

  it('are left to Vitest and to the command line in CI, which has its machine alone', async () => {
    expect((await read(10, '1')).test?.maxWorkers).toBeUndefined();
    expect((await read(10, 'true')).test?.maxWorkers).toBeUndefined();
  });
});
