// What the Mac says of itself, for the work that Helm starts on its own: when it sleeps and wakes,
// and whether it is too hot, almost out of battery or out of memory. Nothing here holds back what
// the owner starts.
import type { Strain } from '../../shared/helm';
import { exec } from './exec';

/**
 * The part of Electron's `powerMonitor` that is used here. The engine runs without Electron in its
 * tests, so the app hands it on.
 */
export interface Monitor {
  /** `resume` comes when the Mac wakes for its user, and not when it wakes in its sleep. */
  on(event: 'suspend' | 'resume', heard: () => void): unknown;
  getCurrentThermalState(): string;
}

let monitor: Monitor | null = null;
const listeners = new Set<(asleep: boolean) => void>();

/** Listens from now on to what macOS says of its sleep and of its heat. */
export function follow(given: Monitor): void {
  monitor = given;
  const tell = (asleep: boolean) => () => listeners.forEach((heard) => heard(asleep));
  given.on('suspend', tell(true));
  given.on('resume', tell(false));
}

/** Hears with `true` that the Mac goes to sleep, and with `false` that it woke. Returns the way to stop that. */
export function onSleep(heard: (asleep: boolean) => void): () => void {
  listeners.add(heard);
  return () => listeners.delete(heard);
}

/** On battery, work waits at this share of a full one and below. */
const LOW = 20;
/** The word of macOS for memory that is used up: it ends programs then. Normal is 1, and a warning is 2. */
const USED_UP = '4';

const ask = async (bin: string, args: readonly string[]) =>
  (await exec(bin, args, { soft: true, timeout: 5000 })).out;

/**
 * Why the Mac should get no new work now, or null. What it does not say holds nothing back.
 * `said` runs a program of macOS and returns what it printed.
 */
export async function strain(said = ask): Promise<Strain | null> {
  // The two states in which macOS asks programs to do less.
  const heat = monitor?.getCurrentThermalState();
  if (heat === 'serious' || heat === 'critical') return 'heat';
  const [battery, memory] = await Promise.all([
    said('/usr/bin/pmset', ['-g', 'batt']),
    said('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level']),
  ]);
  // Now drawing from 'Battery Power'
  //  -InternalBattery-0 (id=22478947)	69%; discharging; 4:31 remaining present: true
  const charge = /'Battery Power'[^]*?(\d+)%/.exec(battery)?.[1];
  if (charge && Number(charge) <= LOW) return 'battery';
  return memory.trim() === USED_UP ? 'memory' : null;
}
