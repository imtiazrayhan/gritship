// A run of the tests that is typed by hand, such as `npx vitest run forge`, does not pass
// through the script `test` of package.json, so the flags of that script do not reach it. These
// tests read the config that every run reads.
import { describe, expect, it } from 'vitest';
import { configDefaults } from 'vitest/config';
import config from '../vitest.config';

describe('the config of the tests', () => {
  it('leaves out the folders that hold other checkouts, in every run', () => {
    expect(config.test?.exclude).toEqual(expect.arrayContaining(['.claude/**', 'reference/**']));
  });

  it('still leaves out what Vitest leaves out by itself', () => {
    expect(config.test?.exclude).toEqual(expect.arrayContaining(configDefaults.exclude));
  });
});
