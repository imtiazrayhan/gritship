// What is on the internet, and what is on this Mac or in the network that it is in. The app
// asks for pages that the web names: a site sends it on to another address, and a name leads to
// the address that its owner gives it. Such a name can lead to a router, or to a program of this
// Mac that trusts each call from it. So the address itself is looked at, in the moment in which
// it is called. A look at it before would be worth nothing: the name can lead elsewhere a moment
// later.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

/**
 * The networks of IPv4 that are not the internet. 198.18.0.0/15 is not among them: it belongs to
 * nobody, and some programs that send the traffic of a Mac through a proxy give each name of the
 * web an address from it.
 */
const INNER = new net.BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  // Shared by the customers of a provider, and by the computers of a private network over the web.
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  // An address that a computer gives itself. In a data center one of them hands out keys.
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  // To many computers at once, and what nobody was given yet.
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  INNER.addSubnet(address, bits);
}

/** The eight numbers of an address of IPv6. */
function numbers(address: string): number[] {
  // The end can be written as an address of IPv4.
  const plain = address.replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (_all, ...parts: string[]) => {
    const [a = 0, b = 0, c = 0, d = 0] = parts.slice(0, 4).map(Number);
    return `${(a * 256 + b).toString(16)}:${(c * 256 + d).toString(16)}`;
  });
  const [first = [], last] = plain
    .split('::')
    .map((half) => (half ? half.split(':').map((part) => Number.parseInt(part, 16)) : []));
  if (!last) return first;
  return [...first, ...Array<number>(8 - first.length - last.length).fill(0), ...last];
}

/** True for an address of the internet, and false for what is no address. */
export function outer(address: string): boolean {
  // Behind the sign stands the network card of this Mac that the address is for.
  const plain = address.replace(/%.*$/, '');
  if (net.isIPv4(plain)) return !INNER.check(plain);
  if (!net.isIPv6(plain)) return false;
  const all = numbers(plain);
  /** The address of IPv4 that two of the numbers hold. */
  const held = (at: number) =>
    all
      .slice(at, at + 2)
      .flatMap((part) => [part >> 8, part & 255])
      .join('.');
  const [a = 0, b = 0] = all;
  // Three ways to write an address of IPv4 as one of IPv6. The first is the same address. The
  // other two are of a gate that passes a call on to it. A network without IPv4 gives each name
  // of the web an address of the second kind.
  if (all.slice(0, 5).every((part) => part === 0) && all[5] === 0xffff) return outer(held(6));
  if (a === 0x64 && b === 0xff9b && all.slice(2, 6).every((part) => part === 0)) {
    return outer(held(6));
  }
  if (a === 0x2002) return outer(held(1));
  // All addresses of the internet begin with these three bits. The one network that is left out
  // holds an address of IPv4 in a form of its own, and is not in use any more.
  return a >> 13 === 1 && !(a === 0x2001 && b === 0);
}

/**
 * True for a name that is never on the internet, whatever address it has. To look one up can
 * have macOS ask the user whether the app may search their network.
 */
export const innerName = (host: string): boolean =>
  /(^|\.)(localhost|local|internal|home\.arpa)\.?$/i.test(host);

/** An address that is not on the internet was called, or a name that leads to none that is. */
export class Inner extends Error {
  constructor(host: string) {
    super(`${host} is no address on the internet.`);
  }
}

/** The word of `Inner` for a host that needs no look-up, or null. */
function refused(host: string): Inner | null {
  return (net.isIP(host) ? !outer(host) : innerName(host)) ? new Inner(host) : null;
}

/** Looks a name up for a connection, and gives it the addresses that are on the internet alone. */
export const lookup: net.LookupFunction = (host, options, done) => {
  dns.lookup(host, { ...options, all: true }, (error, found) => {
    const open = error ? [] : found.filter(({ address }) => outer(address));
    const [first] = open;
    if (!first) done(error ?? new Inner(host), '');
    else if (options.all) done(null, open);
    else done(null, first.address, first.family);
  });
};

/** Connects to a host on the internet. It ends with `Inner` for one that is not. */
export function connect(host: string, port: number): net.Socket {
  const no = refused(host);
  return no ? new net.Socket().destroy(no) : net.connect({ host, port, lookup });
}

/** What a page said, without the page. */
export interface Said {
  status: number;
  /** Where it sends the visitor on to, as the page wrote it. Null when it sends nobody on. */
  onward: string | null;
}

export interface Asking {
  /** How long the answer may take, in milliseconds. */
  timeout: number;
  /** True for a host that is called wherever it is. Without it, none is. */
  known?: (host: string) => boolean;
  revision?: (commit: string) => void;
}

/** The host of an address, as a connection wants it. */
const hostOf = (url: URL) => url.hostname.replace(/^\[(.*)\]$/, '$1');

/** Asks for one page. It follows nothing, and reads nothing of the page itself. */
function once(
  url: URL,
  signal: AbortSignal,
  known: (host: string) => boolean,
  revision?: Asking['revision'],
): Promise<Said> {
  const host = hostOf(url);
  const open = known(host);
  return new Promise((resolve, reject) => {
    const no = open ? null : refused(host);
    if (no) throw no;
    // Another kind of address throws here.
    const request = (url.protocol === 'https:' ? https : http).request({
      protocol: url.protocol,
      host,
      port: url.port || undefined,
      path: url.pathname + url.search,
      // What `fetch` of Node.js says of itself. Some sites answer a visitor without these words
      // as they answer no other.
      headers: {
        accept: '*/*',
        'accept-language': '*',
        'accept-encoding': 'gzip, deflate',
        'sec-fetch-mode': 'cors',
        'user-agent': 'node',
        ...(revision && { 'cache-control': 'no-cache' }),
      },
      // Nothing is kept open for a next page.
      agent: false,
      signal,
      ...(open ? {} : { lookup }),
    });
    request.on('error', reject);
    request.on('response', (response) => {
      const { statusCode: status = 0, headers } = response;
      response.on('error', () => {});
      response.destroy();
      if (revision && status >= 200 && status < 300 && url.protocol === 'https:') {
        const value = headers['x-gritship-commit'];
        if (typeof value === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(value))
          revision(value.toLowerCase());
      }
      const onward = [301, 302, 303, 307, 308].includes(status) ? headers.location : undefined;
      resolve({ status, onward: onward ?? null });
    });
    request.end();
  });
}

/** Asks for one page of the web, and follows it nowhere. Throws when there is no answer. */
export const ask = (url: string, { timeout, known = () => false }: Asking): Promise<Said> =>
  once(new URL(url), AbortSignal.timeout(timeout), known);

/** As many times as `fetch` lets a page send it on. */
const STEPS = 20;

/**
 * Asks for a page of the web as a visitor does, who goes where the page sends them. Returns the
 * status of the last page. Throws when there is no answer, and when a page sends the visitor to
 * this Mac or to another computer in its network.
 */
export async function visit(url: string, { timeout, known = () => false, revision }: Asking) {
  const signal = AbortSignal.timeout(timeout);
  let at = new URL(url);
  for (let step = 0; step <= STEPS; step++) {
    const { status, onward } = await once(at, signal, known, revision);
    if (onward === null) return status;
    // A site can name the next page without its host.
    const next = new URL(onward, at);
    // A redirect must not delegate deployment confirmation to another origin.
    if (next.origin !== at.origin) revision = undefined;
    at = next;
  }
  throw new Error('The page sends its visitors around for ever.');
}

/** Knows the host of an address, and no other. */
export function only(url: string): (host: string) => boolean {
  const own = hostOf(new URL(url));
  return (host) => host === own;
}
