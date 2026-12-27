// The speed of the live page of a project: the part that needs no window. It holds which address
// is measured, where the window may go, what is read out of the page, and which numbers count. It
// also reads the record of a run again. The window itself is in src/main/speed.ts, for the engine
// does not know Electron. What the numbers mean, and what they do not, is in src/shared/speed.ts.
// What Radar gets of them is in pagespeed.ts.
import net from 'node:net';
import type { Loaded, Measured } from '../../shared/board';
import type { Load, Unmeasured } from '../../shared/speed';
import { isRecord } from './ask';
import { innerName, outer } from './outer';
import { hostsOf } from './profile';
import { target } from './project';

/** The time that one measuring may take in all, in milliseconds. */
export const LIMIT = 30_000;
/**
 * How long the page is watched after it was loaded. Many pages draw their largest part with a
 * script, after that moment. The time is the same for each page, so that the requests and the
 * bytes of two measurings are counted over the same stretch.
 */
export const AFTER = 5_000;

/** The most that a sum of layout shifts can be: one is 1 at most, and the browser keeps 150. */
const SHIFTS = 150;
/** More requests or bytes than any page has in this time. */
const REQUESTS = 100_000;
const BYTES = 10_000_000_000;

/** The page that is measured, and the hosts that its window may be on. */
export interface Page {
  url: string;
  hosts: readonly string[];
}

/** Reads an address in the form that a project has one. Null when it is no page on the web. */
export function pageOf(url: unknown): Page | null {
  const to = target(url);
  return to.kind === 'site' ? { url: to.url, hosts: hostsOf(to.url) } : null;
}

/**
 * What it means that the page sends its window to an address. `stay`: it is the same site.
 * `leave`: it is another one, and the measuring ends. `skip`: it is no page on the web, but an
 * email or another app. A visitor still sees the page then, so the window does not go there and
 * the measuring goes on.
 */
export function step(url: string, hosts: readonly string[]): 'stay' | 'leave' | 'skip' {
  let to: URL;
  try {
    to = new URL(url);
  } catch {
    return 'skip';
  }
  if (to.protocol !== 'https:' && to.protocol !== 'http:') return 'skip';
  return hosts.includes(to.hostname) ? 'stay' : 'leave';
}

/**
 * True for a request of the page that would go to this Mac or into its network. The page is the
 * code of strangers, and the browser would call a router or a program of this Mac for it. The site
 * that the owner named is called wherever it is. `find` looks up the addresses of a name.
 */
export async function inward(
  url: string,
  hosts: readonly string[],
  find: (host: string) => Promise<readonly string[]>,
): Promise<boolean> {
  let to: URL;
  try {
    to = new URL(url);
  } catch {
    return true;
  }
  // Nothing goes out for what the page holds itself.
  if (!/^(https?|wss?):$/.test(to.protocol)) return false;
  const host = to.hostname.replace(/^\[(.*)\]$/, '$1');
  if (hosts.includes(host)) return false;
  if (net.isIP(host)) return !outer(host);
  if (innerName(host)) return true;
  // The browser finds no address either then, or it asks a proxy that knows the name.
  const found = await find(host).catch(() => []);
  return found.some((address) => !outer(address));
}

/** The numbers that Chromium has for a load that got no connection. */
const NO_CONNECTION = [
  -21, // The network changed.
  -100, // The connection was closed,
  -101, // was reset,
  -102, // was refused,
  -103, // was cut off,
  -104, // or failed.
  -105, // The name of the site was not found.
  -106, // The Mac has no network.
  -108, // The address is not valid,
  -109, // or cannot be reached.
  -118, // The connection took too long.
  -130, // The proxy cannot be reached.
  -137, // The name of the site could not be looked up.
];

/** Why a load failed, from the number that Chromium has for it. -200 to -299 are certificates. */
export function reasonOf(code: unknown): Unmeasured {
  if (typeof code !== 'number') return 'failed';
  if (code <= -200 && code > -300) return 'certificate';
  return NO_CONNECTION.includes(code) ? 'offline' : 'failed';
}

/**
 * What is read out of the page: the times that the browser took itself. It runs in the page, in
 * a world of its own, where no script of the page can change what `performance` answers.
 */
export const READ = `(() => {
  const all = (type) => {
    const watcher = new PerformanceObserver(() => {});
    watcher.observe({ type, buffered: true });
    return watcher.takeRecords();
  };
  const [page] = performance.getEntriesByType('navigation');
  const [first] = performance.getEntriesByName('first-contentful-paint', 'paint');
  return {
    firstByte: page.responseStart,
    firstPaint: first?.startTime ?? null,
    largestPaint: all('largest-contentful-paint').at(-1)?.startTime ?? null,
    loaded: page.loadEventEnd,
    shift: all('layout-shift').reduce((sum, { value }) => sum + value, 0),
  };
})()`;

/** NaN is refused too: it is not more than anything, and not less. */
const within = (value: unknown, least: number, most: number): value is number =>
  typeof value === 'number' && value >= least && value <= most;

/** A time counts when it is above 0. With 0 the browser says that it has none. */
const isTime = (value: unknown): value is number => within(value, Number.MIN_VALUE, LIMIT);

/**
 * The numbers of a load. They come out of a page that anybody can write, so each one is checked.
 * With one that cannot be true the others are not believed either: null.
 */
export function loadOf(read: unknown, requests: unknown, bytes: unknown): Load | null {
  if (!isRecord(read)) return null;
  const { firstByte, firstPaint, largestPaint, loaded, shift } = read;
  if (!isTime(firstByte) || !isTime(loaded)) return null;
  if (firstPaint !== null && !isTime(firstPaint)) return null;
  if (largestPaint !== null && !isTime(largestPaint)) return null;
  if (!within(shift, 0, SHIFTS)) return null;
  if (!within(requests, 1, REQUESTS) || !within(bytes, 0, BYTES)) return null;
  return {
    firstByte: Math.round(firstByte),
    firstPaint: firstPaint === null ? null : Math.round(firstPaint),
    largestPaint: largestPaint === null ? null : Math.round(largestPaint),
    loaded: Math.round(loaded),
    shift: Math.round(shift * 1_000) / 1_000,
    requests: Math.round(requests),
    bytes: Math.round(bytes),
  };
}

/** The numbers of a load that the record of a run keeps, as they were saved. Null when they do not show. */
function loadedOf(value: unknown): Loaded | null {
  if (!isRecord(value)) return null;
  const { largestPaint, loaded, requests, bytes } = value;
  if (!isTime(loaded) || (largestPaint !== null && !isTime(largestPaint))) return null;
  if (!within(requests, 1, REQUESTS) || !within(bytes, 0, BYTES)) return null;
  return { largestPaint, loaded, requests, bytes };
}

/** Every reason for no numbers that stands alone. The compiler asks here for a name that is new. */
const REASONS: Record<Unmeasured | 'none', true> = {
  none: true,
  offline: true,
  certificate: true,
  late: true,
  left: true,
  failed: true,
};

/** What the measuring before a run gave, as it was saved. Null when it does not show. */
export function measuredOf(value: unknown): Measured | null {
  if (!isRecord(value)) return null;
  if (value['ok'] === true) {
    const load = loadedOf(value['load']);
    return load && { ok: true, load };
  }
  if (value['ok'] !== false) return null;
  const { status } = value;
  if (value['why'] === 'status') {
    return within(status, 400, 999) ? { ok: false, why: 'status', status } : null;
  }
  const why = (Object.keys(REASONS) as (keyof typeof REASONS)[]).find(
    (one) => one === value['why'],
  );
  return why ? { ok: false, why } : null;
}
