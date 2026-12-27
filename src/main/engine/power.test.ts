import { describe, expect, it, vi } from 'vitest';
import { follow, onSleep, strain } from './power';

/** Stands in for Electron's `powerMonitor`. */
const monitor = (heat = 'nominal') => {
  const heard = new Map<string, () => void>();
  return {
    on: (event: string, listener: () => void) => heard.set(event, listener),
    getCurrentThermalState: () => heat,
    says: (event: 'suspend' | 'resume') => heard.get(event)?.(),
  };
};

/** What `pmset -g batt` prints. */
const battery = (from: string, charge: number) =>
  `Now drawing from '${from} Power'\n -InternalBattery-0 (id=22478947)\t${charge}%; discharging; 4:31 remaining present: true\n`;

/** Stands in for the two programs of macOS. */
const says =
  (power = battery('AC', 100), memory = '1\n') =>
  (bin: string) =>
    Promise.resolve(bin.endsWith('pmset') ? power : memory);

describe('strain', () => {
  it('holds nothing back on a Mac that is cool, charged and has free memory', async () => {
    follow(monitor());

    expect(await strain(says())).toBeNull();
    // On battery all the same, as long as there is enough of it, and on power with little of it.
    expect(await strain(says(battery('Battery', 21)))).toBeNull();
    expect(await strain(says(battery('AC', 3)))).toBeNull();
    // macOS warns of its memory often, and works on.
    expect(await strain(says(undefined, '2\n'))).toBeNull();
    // A Mac without a battery, and a program that failed.
    expect(await strain(says("Now drawing from 'AC Power'\n"))).toBeNull();
    expect(await strain(says('', ''))).toBeNull();
  });

  it.each(['serious', 'critical'])(
    'says that the Mac is hot when macOS calls that %s',
    async (heat) => {
      follow(monitor(heat));

      expect(await strain(says())).toBe('heat');
      follow(monitor('fair'));
      expect(await strain(says())).toBeNull();
    },
  );

  it('says that the battery is low, and that the memory is used up', async () => {
    follow(monitor());

    expect(await strain(says(battery('Battery', 20)))).toBe('battery');
    expect(await strain(says(battery('Battery', 4)))).toBe('battery');
    expect(await strain(says(undefined, '4\n'))).toBe('memory');
  });

  it('gets an answer from this Mac, and none where the programs are not there', async () => {
    follow(monitor());

    expect([null, 'battery', 'memory']).toContain(await strain());
  });
});

describe('onSleep', () => {
  it('hears that the Mac goes to sleep and that it wakes, until it is stopped', () => {
    const mac = monitor();
    follow(mac);
    const heard = vi.fn();

    const stop = onSleep(heard);
    mac.says('suspend');
    mac.says('resume');
    stop();
    mac.says('suspend');

    expect(heard.mock.calls).toEqual([[true], [false]]);
  });
});
