import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadPlace, placeOn, savePlace } from './place';
import { SMALLEST } from './window';

/** The part of the screen of a MacBook that windows can use, and a larger screen to its right. */
const mac = { x: 0, y: 25, width: 1440, height: 800 };
const right = { x: 1440, y: 0, width: 2560, height: 1400 };
const old = { x: 1800, y: 100, width: 1300, height: 900 };

describe('placeOn', () => {
  it('opens the window where it stood', () => {
    expect(placeOn(old, [mac, right])).toEqual(old);
  });

  it('opens it on the main screen when its own is not connected', () => {
    // No place, so Electron puts it in the middle. It is no larger than the screen.
    expect(placeOn(old, [mac])).toEqual({ width: 1300, height: 800 });
  });

  it('moves a window that hangs over the edge of its screen back onto it', () => {
    expect(placeOn({ x: 1000, y: 500, width: 1200, height: 700 }, [mac])).toEqual({
      ...{ x: 240, y: 125 },
      ...{ width: 1200, height: 700 },
    });
    expect(placeOn({ x: -900, y: -300, width: 1200, height: 700 }, [mac])).toMatchObject({
      ...{ x: 0, y: 25 },
    });
  });

  it('takes the screen that holds the most of it', () => {
    expect(placeOn({ x: 1300, y: 100, width: 1200, height: 700 }, [mac, right])).toMatchObject({
      x: 1440,
    });
  });

  it('gives no window that is smaller than the app allows', () => {
    expect(placeOn({ x: 10, y: 30, width: 5, height: 5 }, [mac])).toMatchObject(SMALLEST);
  });

  it('takes nothing from a file that holds no place', () => {
    for (const saved of [
      null,
      'x',
      [],
      {},
      { x: 1, y: 2, width: 3 },
      { ...old, x: '1' },
      { ...old, width: null },
    ]) {
      expect(placeOn(saved, [mac]), JSON.stringify(saved)).toEqual({});
    }
    expect(placeOn(old, [])).toEqual({});
  });
});

describe('the file', () => {
  it('gives back the place that was saved, and null without one', () => {
    const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-place-')));
    try {
      const file = path.join(folder, 'window.json');
      expect(loadPlace(file)).toBeNull();
      savePlace(file, old);
      expect(loadPlace(file)).toEqual(old);
      fs.writeFileSync(file, '{"x":');
      expect(loadPlace(file)).toBeNull();
      expect(() => savePlace(path.join(folder, 'none', 'x'), old)).not.toThrow();
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });
});
