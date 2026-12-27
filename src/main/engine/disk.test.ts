import { describe, expect, it } from 'vitest';
import { free, full } from './disk';

describe('the free space of the disk', () => {
  it('is read from the disk of this Mac', async () => {
    expect(await free()).toBeGreaterThan(0);
  });

  it('is too little below 2 GB', async () => {
    const left = (bytes: number | null) => full(() => Promise.resolve(bytes));

    expect(await left(1_999_999_999)).toBe(true);
    expect(await left(2_000_000_000)).toBe(false);
    // Nobody could say it. That is no reason to begin nothing.
    expect(await left(null)).toBe(false);
  });
});
