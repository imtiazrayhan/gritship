import { describe, expect, it } from 'vitest';
import { has } from './search';

describe('has', () => {
  it('finds a text by its words, in any order and in letters of any size', () => {
    expect(has('Fix the login on phones', 'LOGIN fix')).toBe(true);
    expect(has('Fix the login on phones', ' log  pho ')).toBe(true);
    expect(has('Fix the login on phones', 'login tablet')).toBe(false);
    expect(has('Fix the login', '')).toBe(true);
  });
});
