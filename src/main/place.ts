// Where the window stood when it was closed last. It opens there again, unless that place is on a
// screen that is not connected any more: nobody could see it there, or take hold of it.
import fs from 'node:fs';
import type { Rectangle } from 'electron';
import { isRecord } from './engine/ask';
import { SMALLEST } from './window';

const size = (value: number, least: number, room: number) =>
  // A screen can be smaller than the smallest window, and then the window is as large as macOS lets it be.
  Math.max(least, Math.min(Math.round(value), room));

/** How much of a window lies on a screen, in points. */
const shared = (a: Rectangle, b: Rectangle) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/**
 * The place for a window that opens. `saved` is what the file holds, and `screens` are the parts
 * of each screen that windows can use, the main one first. Only the size is given when no screen
 * holds a part of the old place, and Electron then puts the window in the middle.
 */
export function placeOn(saved: unknown, screens: readonly Rectangle[]): Partial<Rectangle> {
  if (!isRecord(saved)) return {};
  const { x, y, width, height } = saved;
  const numbers = [x, y, width, height].every((one) => Number.isFinite(one));
  if (!numbers) return {};
  const old = { x, y, width, height } as Rectangle;
  const [main] = screens;
  if (!main) return {};
  const on = [...screens].sort((a, b) => shared(old, b) - shared(old, a))[0] ?? main;
  const seen = shared(old, on) > 0;
  const to = seen ? on : main;
  const fit = {
    width: size(old.width, SMALLEST.width, to.width),
    height: size(old.height, SMALLEST.height, to.height),
  };
  if (!seen) return fit;
  const within = (at: number, from: number, room: number, own: number) =>
    Math.round(Math.max(from, Math.min(at, from + room - own)));
  return {
    x: within(old.x, to.x, to.width, fit.width),
    y: within(old.y, to.y, to.height, fit.height),
    ...fit,
  };
}

/** What the file holds, or null. It is only a place: without it the window opens in the middle. */
export function loadPlace(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function savePlace(file: string, { x, y, width, height }: Rectangle): void {
  try {
    fs.writeFileSync(file, JSON.stringify({ x, y, width, height }) + '\n');
  } catch {
    // The window opens in the middle the next time.
  }
}
