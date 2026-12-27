import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isQuiet, quietOf, zone } from './hours';

afterEach(() => vi.unstubAllEnvs());

describe('quietOf', () => {
  it('takes two different times of the day, and nothing else', () => {
    expect(quietOf({ from: '22:00', to: '07:30', more: 1 })).toEqual({
      from: '22:00',
      to: '07:30',
    });
    expect(quietOf({ from: '00:00', to: '23:59' })).toEqual({ from: '00:00', to: '23:59' });
    for (const none of [
      null,
      '22:00',
      ['22:00', '07:00'],
      { from: '22:00' },
      { from: '22:00', to: '22:00' },
      { from: '24:00', to: '07:00' },
      { from: '7:00', to: '09:00' },
      { from: '22:00', to: '07:60' },
      { from: '22:00', to: '07:00:00' },
      { from: 22, to: 7 },
    ]) {
      expect(quietOf(none), JSON.stringify(none)).toBeNull();
    }
  });
});

describe('isQuiet', () => {
  const at = (time: string, zone = 'UTC', hours = { from: '22:00', to: '07:00' }) =>
    isQuiet(hours, new Date(time), zone);

  it('goes over midnight, from its first minute to the last one before its end', () => {
    expect(at('2026-12-25T21:59:59.000Z')).toBe(false);
    expect(at('2026-12-25T22:00:00.000Z')).toBe(true);
    expect(at('2026-12-26T00:00:00.000Z')).toBe(true);
    expect(at('2026-12-26T06:59:59.000Z')).toBe(true);
    expect(at('2026-12-26T07:00:00.000Z')).toBe(false);
  });

  it('can lie in one day', () => {
    const noon = { from: '12:00', to: '13:30' };

    expect(at('2026-12-25T11:59:00.000Z', 'UTC', noon)).toBe(false);
    expect(at('2026-12-25T13:29:00.000Z', 'UTC', noon)).toBe(true);
    expect(at('2026-12-25T13:30:00.000Z', 'UTC', noon)).toBe(false);
    // Up to midnight.
    expect(at('2026-12-25T23:59:00.000Z', 'UTC', { from: '22:00', to: '00:00' })).toBe(true);
    expect(at('2026-12-26T00:00:00.000Z', 'UTC', { from: '22:00', to: '00:00' })).toBe(false);
  });

  it('is by the clock of the place where the Mac is', () => {
    const now = '2026-12-25T23:30:00.000Z';

    expect(at(now, 'UTC')).toBe(true);
    expect(at(now, 'America/Los_Angeles')).toBe(false);
    expect(at(now, 'Asia/Kolkata')).toBe(true);
    expect(at(now, 'Asia/Tokyo')).toBe(false);
  });

  it('ends by the clock on the wall also in the night in which the clocks change', () => {
    // At 2:00 it was 3:00 in Berlin, so 7:00 came an hour sooner.
    expect(at('2026-03-29T04:59:00.000Z', 'Europe/Berlin')).toBe(true);
    expect(at('2026-03-29T05:00:00.000Z', 'Europe/Berlin')).toBe(false);
    // At 3:00 it was 2:00 again, so 7:00 came an hour later.
    expect(at('2026-10-25T05:59:00.000Z', 'Europe/Berlin')).toBe(true);
    expect(at('2026-10-25T06:00:00.000Z', 'Europe/Berlin')).toBe(false);
    // An hour that is there twice is quiet twice, and one that is left out is not missed.
    const early = { from: '02:00', to: '02:30' };
    expect(at('2026-10-25T00:15:00.000Z', 'Europe/Berlin', early)).toBe(true);
    expect(at('2026-10-25T01:15:00.000Z', 'Europe/Berlin', early)).toBe(true);
    expect(at('2026-03-29T01:15:00.000Z', 'Europe/Berlin', early)).toBe(false);
  });
});

describe('zone', () => {
  it('is read from macOS each time, since a Mac travels while GritShip runs', () => {
    vi.stubEnv('TZ', undefined);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-zone-'));
    const link = path.join(dir, 'localtime');
    const move = (to: string) => {
      fs.rmSync(link, { force: true });
      fs.symlinkSync(to, link);
      return zone(link);
    };
    try {
      expect(move('/var/db/timezone/zoneinfo/America/New_York')).toBe('America/New_York');
      expect(move('/usr/share/zoneinfo/Europe/Berlin')).toBe('Europe/Berlin');
      // What names no zone leaves the clock of the app.
      expect(move('/var/db/timezone/zoneinfo/Not/There')).toBeUndefined();
      expect(move('/elsewhere')).toBeUndefined();
      expect(zone(path.join(dir, 'gone'))).toBeUndefined();
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  });

  it('is the one that the environment names, as for every program', () => {
    vi.stubEnv('TZ', 'Asia/Tokyo');
    expect(zone()).toBe('Asia/Tokyo');
  });
});
