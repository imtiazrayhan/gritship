// The quiet hours of a project: two times of the day, by the clock that hangs on the wall where the
// Mac is. Only the hands of that clock count and no number of hours is added to anything. So a day on
// which the clocks change needs no rule of its own.
import fs from 'node:fs';
import type { Quiet } from '../../shared/helm';
import { isRecord } from './ask';

const isTime = (value: unknown): value is string =>
  typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

/** Two times as a file or the page gives them, or null. From a time to the same time is no range. */
export function quietOf(value: unknown): Quiet | null {
  if (!isRecord(value)) return null;
  const { from, to } = value;
  return isTime(from) && isTime(to) && from !== to ? { from, to } : null;
}

/** The time of the day in a time zone, as "07:30". */
const clock = (now: Date, timeZone?: string) =>
  new Intl.DateTimeFormat('en-GB', {
    ...{ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
    timeZone,
  }).format(now);

/**
 * The time zone that the Mac is in now. A program keeps the one that it began with, and GritShip can
 * run for weeks, so macOS is asked: this file leads to the zone. Undefined when it does not say.
 */
export function zone(link = '/etc/localtime'): string | undefined {
  try {
    const name = process.env['TZ'] ?? fs.readlinkSync(link).split('/zoneinfo/')[1];
    // Fails for a name that is none.
    clock(new Date(), name);
    return name;
  } catch {
    return undefined;
  }
}

/** True during the quiet hours. They can go over midnight. */
export function isQuiet({ from, to }: Quiet, now: Date, at = zone()): boolean {
  const time = clock(now, at);
  return from < to ? from <= time && time < to : time >= from || time < to;
}
