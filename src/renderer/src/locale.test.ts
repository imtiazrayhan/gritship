import { afterEach, describe, expect, it, vi } from 'vitest';
import { dated } from './adding';
import { currentLocale } from './locale';
import { clock, moment } from './planning';

afterEach(() => vi.unstubAllGlobals());

describe('locale', () => {
  it('uses the macOS browser locale when running in a window', () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', { language: 'en-US' });

    expect(currentLocale()).toBe('en-US');
    expect(dated('2026-12-25T12:00:00.000Z', 'UTC')).toBe('December 25, 2026');
    expect(moment('2026-12-25T14:05:00.000Z', 'UTC')).toContain('December 25, 2026');
    expect(clock('2026-12-25T14:05:00.000Z', 'UTC')).toMatch(/2:05\s?PM/i);
  });
});
