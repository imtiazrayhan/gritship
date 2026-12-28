// The requests go to a web server on this Mac. That is no address of the internet, so it stands
// in for the machines that a site must not lead the app to.
import http from 'node:http';
import https from 'node:https';
import { EventEmitter } from 'node:events';
import { vi } from 'vitest';
import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { ask, connect, Inner, innerName, only, outer, visit } from './outer';

describe('outer', () => {
  it('is false for this Mac, for its network and for what no computer has', () => {
    for (const address of [
      '0.0.0.0',
      '10.0.0.1',
      '100.64.0.1',
      '100.100.100.200',
      '100.127.255.255',
      '127.0.0.1',
      '127.255.255.254',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.255',
      '192.0.0.192',
      '192.168.1.1',
      '224.0.0.251',
      '239.255.255.250',
      '255.255.255.255',
      '::',
      '::1',
      '::127.0.0.1',
      'fc00::1',
      'fd00:ec2::254',
      'fe80::1',
      'fe80::1%en0',
      'fec0::1',
      'ff02::fb',
      '64:ff9b:1::a00:1',
      '100::1',
      '2001::1',
      // What is no address at all.
      '',
      'example.com',
      '1.2.3',
      '[::1]',
    ]) {
      expect(outer(address), address).toBe(false);
    }
  });

  it('is true for the internet', () => {
    for (const address of [
      '1.1.1.1',
      '9.255.255.255',
      '100.63.255.255',
      '100.128.0.1',
      '172.15.255.255',
      '172.32.0.1',
      '192.0.1.1',
      '192.167.255.255',
      '223.255.255.255',
      '2606:4700:4700::1111',
      '2a00:1450:4001:82a::200e',
      '2001:4860:4860::8888',
      // A proxy on the Mac gives such an address to each name of the web.
      '198.18.0.7',
    ]) {
      expect(outer(address), address).toBe(true);
    }
  });

  it('judges an address of IPv4 in one of IPv6 by what it is', () => {
    for (const [form, inner, open] of [
      ['mapped', '::ffff:127.0.0.1', '::ffff:1.1.1.1'],
      ['mapped, in hex', '::ffff:7f00:1', '::ffff:101:101'],
      ['mapped, whole', '0:0:0:0:0:ffff:c0a8:0101', '0:0:0:0:0:ffff:0101:0101'],
      ['NAT64', '64:ff9b::192.168.1.1', '64:ff9b::1.1.1.1'],
      ['NAT64, in hex', '64:ff9b::a9fe:a9fe', '64:ff9b::101:101'],
      ['6to4', '2002:7f00:1::1', '2002:101:101::1'],
    ] as const) {
      expect(outer(inner), form).toBe(false);
      expect(outer(open), form).toBe(true);
    }
  });
});

describe('innerName', () => {
  it('knows the names that are never on the internet', () => {
    for (const name of ['localhost', 'localhost.', 'app.localhost', 'nas.local', 'NAS.LOCAL']) {
      expect(innerName(name), name).toBe(true);
    }
    expect(innerName('metadata.google.internal')).toBe(true);
    expect(innerName('router.home.arpa')).toBe(true);
    for (const name of ['example.com', 'local.example.com', 'notlocal', 'internal.dev', '']) {
      expect(innerName(name), name).toBe(false);
    }
  });
});

// GritShip runs the checks of a project shut in, and its own are such checks. Where no port can
// be opened, the tests below cannot run.
const online = await new Promise<boolean>((resolve) => {
  const probe = net.createServer();
  probe.once('error', () => resolve(false));
  probe.listen(0, '127.0.0.1', () => probe.close(() => resolve(true)));
});

describe.skipIf(!online)('a request', () => {
  const servers: http.Server[] = [];
  afterEach(async () => {
    for (const server of servers.splice(0)) {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    }
  });
  /** A server on this Mac. It keeps what it was asked for. */
  async function served(answer: (path: string, port: number) => [number, string?]) {
    const asked: string[] = [];
    const server = http.createServer((request, response) => {
      const { port } = server.address() as net.AddressInfo;
      asked.push(
        `${request.method ?? ''} ${request.headers.host?.split(':')[0] ?? ''}${request.url ?? ''}`,
      );
      const [status, location] = answer(request.url ?? '', port);
      response.writeHead(status, location === undefined ? {} : { location }).end('x');
    });
    servers.push(server);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    return { asked, port: (server.address() as net.AddressInfo).port };
  }
  const timeout = 5000;

  it('calls no address of this Mac or of its network, and no name that leads there', async () => {
    const site = await served(() => [200]);

    for (const host of ['127.0.0.1', 'localhost', '[::1]', '[::ffff:127.0.0.1]', '0.0.0.0']) {
      const url = `http://${host}:${String(site.port)}/`;
      await expect(ask(url, { timeout }), host).rejects.toThrow(Inner);
      await expect(visit(url, { timeout }), host).rejects.toThrow(Inner);
    }
    const failed = await new Promise((done) => connect('localhost', site.port).on('error', done));
    expect(failed).toBeInstanceOf(Inner);
    expect(site.asked).toEqual([]);
  });

  it('goes where a page sends it, and to no machine of the network of this Mac', async () => {
    const site = await served((path, port) => {
      if (path === '/moved?to=next') return [302, 'next'];
      if (path === '/inside') return [302, `http://localhost:${String(port)}/secret`];
      if (path === '/around') return [302, '/around'];
      if (path === '/file') return [302, 'file:///etc/hosts'];
      return [path === '/next' ? 204 : 404];
    });
    const at = `http://127.0.0.1:${String(site.port)}`;
    // The owner named this host, wherever it is.
    const own = { timeout, known: only(at) };

    expect(await visit(`${at}/moved?to=next`, own)).toBe(204);
    expect(site.asked).toEqual(['GET 127.0.0.1/moved?to=next', 'GET 127.0.0.1/next']);
    await expect(visit(`${at}/inside`, own)).rejects.toThrow(Inner);
    expect(site.asked.filter((one) => one.includes('secret'))).toEqual([]);
    await expect(visit(`${at}/around`, own)).rejects.toThrow(/around/);
    expect(site.asked.filter((one) => one.includes('around'))).toHaveLength(21);
    await expect(visit(`${at}/file`, own)).rejects.toThrow();
  });

  it('tells where one page sends a visitor, and goes nowhere', async () => {
    const site = await served((path) =>
      path === '/moved' ? [308, '/new'] : path === '/lost' ? [302] : [200, '/new'],
    );
    const at = `http://127.0.0.1:${String(site.port)}`;
    const own = { timeout, known: only(at) };

    expect(await ask(`${at}/moved`, own)).toEqual({ status: 308, onward: '/new' });
    expect(await ask(`${at}/lost`, own)).toEqual({ status: 302, onward: null });
    expect(await ask(`${at}/`, own)).toEqual({ status: 200, onward: null });
    expect(site.asked).toHaveLength(3);
  });

  it('ends when no answer comes in time', async () => {
    const silent = http.createServer(() => {});
    servers.push(silent);
    await new Promise<void>((done) => silent.listen(0, '127.0.0.1', done));
    const at = `http://127.0.0.1:${String((silent.address() as net.AddressInfo).port)}/`;

    await expect(visit(at, { timeout: 100, known: only(at) })).rejects.toThrow();
  });
});

it('takes a full revision only from the final successful HTTPS response on the original origin', async () => {
  const hash = 'A'.repeat(40);
  let replies: [number, string, string?][] = [];
  const mock = vi.spyOn(https, 'request').mockImplementation(() => {
    const request = new EventEmitter();
    return Object.assign(request, {
      end() {
        const [statusCode, value, location] = replies.shift()!;
        request.emit(
          'response',
          Object.assign(new EventEmitter(), {
            statusCode,
            headers: { 'x-gritship-commit': value, location },
            destroy: () => {},
          }),
        );
      },
    }) as unknown as http.ClientRequest;
  });
  try {
    const read = async (...items: typeof replies) => {
      replies = items;
      const revision = vi.fn();
      await visit('https://example.com/', { timeout: 500, revision });
      return revision.mock.calls;
    };
    expect(await read([302, hash, '/live'], [200, hash])).toEqual([[hash.toLowerCase()]]);
    expect(await read([302, hash, 'https://other.example/'], [200, hash])).toEqual([]);
    expect(await read([200, 'abc'])).toEqual([]);
    expect(await read([200, hash + ', ' + hash])).toEqual([]);
    expect(await read([503, hash])).toEqual([]);
  } finally {
    mock.mockRestore();
  }
});
