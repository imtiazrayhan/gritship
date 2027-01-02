// The release switch works with real files here, and the test of a live page with a web server
// on this Mac.
import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { autonomyOf, saveAutonomy } from './autonomy';
import { stopScope, withScope } from './exec';
import { only } from './outer';
import {
  AWAY,
  choose,
  fine,
  holds,
  hosts,
  known,
  LOOKS,
  namePage,
  online,
  onward,
  PACE,
  setUrl,
  STRIKES,
  turn,
} from './release';

const made: string[] = [];
const servers: http.Server[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  }
});

/** A projects folder with one code project and one website. */
function projects() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-release-')));
  made.push(root);
  const put = (name: string, project: object) => {
    fs.mkdirSync(path.join(root, name));
    fs.writeFileSync(path.join(root, name, 'project.json'), JSON.stringify(project));
  };
  put('thing', { repo: 'https://github.com/owner/thing', site: null });
  put('example.com', { repo: null, site: 'https://www.example.com/shop' });
  const file = path.join(root, 'thing', 'release.json');
  return { root, file, saved: () => JSON.parse(fs.readFileSync(file, 'utf8')) as unknown };
}

/** Stands in for the look at a page. It keeps the addresses that it was asked for. */
function page(answers = true) {
  const asked: string[] = [];
  const look = (url: string) => {
    asked.push(url);
    return Promise.resolve(answers);
  };
  return { asked, look };
}

describe('the release switch', () => {
  it('is off for a project until the owner switches it on', () => {
    const at = projects();

    expect(known('thing', at.root)).toEqual({ on: false, url: null });
    expect(known('nothing', at.root)).toEqual({ on: false, url: null });
    expect(fs.existsSync(at.file)).toBe(false);
  });

  it('is switched on with the address of a page that answers', async () => {
    const at = projects();
    const live = page();

    const did = await turn('thing', true, ' www.thing.example/app ', {
      root: at.root,
      look: live.look,
    });

    const release = { on: true, url: 'https://www.thing.example/app' };
    expect(did).toEqual({ ok: true, release });
    expect(live.asked).toEqual(['https://www.thing.example/app']);
    expect(at.saved()).toEqual({ ...release, approved: 'direct' });
    expect(fs.statSync(at.file).mode & 0o777).toBe(0o600);
    expect(known('thing', at.root)).toEqual(release);
  });

  // The user who may open every file cannot make one that is shut.
  it.skipIf(process.getuid?.() === 0)('writes over no file that it may not open', async () => {
    const at = projects();
    const url = 'https://thing.example/';
    await turn('thing', true, url, { root: at.root, look: page().look });
    choose('thing', 'test:live', at.root);
    const before = at.saved();
    // The page and the script are there, and this moment nothing can open the file.
    fs.chmodSync(at.file, 0o000);

    expect(known('thing', at.root)).toEqual({ on: false, url: null });
    const off = turn('thing', false, url, { root: at.root, look: page().look });
    await expect(off).rejects.toThrow('release.json cannot be read');
    expect(() => namePage(path.dirname(at.file), url)).toThrow('release.json cannot be read');

    fs.chmodSync(at.file, 0o600);
    expect(at.saved()).toEqual(before);
  });

  it('holds old Standard settings until a deliberate grant and preserves it through checks', async () => {
    const at = projects();
    const url = 'https://thing.example/';
    fs.writeFileSync(at.file, JSON.stringify({ on: true, url }));
    expect(known('thing', at.root).on).toBe(false);
    expect(choose('thing', 'test:live', at.root).release.on).toBe(false);
    expect((await setUrl('thing', url, { root: at.root })).release.on).toBe(false);
    await turn('thing', true, url, { root: at.root, look: page().look });
    expect(choose('thing', '', at.root, 'open /\nexpect #ready').release.on).toBe(true);
    expect(known('thing', at.root).on).toBe(true);
  });

  it('never copies a temporary release grant into Standard when saving a check or URL', async () => {
    const { root, file } = projects();
    const folder = path.dirname(file),
      url = 'https://thing.example/';
    fs.writeFileSync(file, JSON.stringify({ on: false, url }));
    saveAutonomy(folder, { mode: 'full' });
    expect(choose('thing', 'test:live', root).release.on).toBe(true);
    await setUrl('thing', url, { root, look: page().look });
    saveAutonomy(folder, 'standard');
    expect(known('thing', root)).toEqual({ on: false, url, script: 'test:live' });
  });

  it('cannot turn releases on with a page-speed URL or script edit while a live check lacks its page', async () => {
    const { root, file } = projects();
    const folder = path.dirname(file),
      url = 'https://thing.example/';
    saveAutonomy(folder, { mode: 'full' });
    fs.writeFileSync(file, JSON.stringify({ on: false, url: null, script: 'test:live' }));
    expect(known('thing', root).on).toBe(false);
    expect(namePage(folder, url)).toBe('verify');
    const failed = await setUrl('thing', url, { root, look: page(false).look });
    expect(failed).toMatchObject({ ok: false, why: 'down', release: { on: false, url: null } });
    expect(choose('thing', '', root).release.on).toBe(false);
    expect(known('thing', root).on).toBe(false);

    // Removing the script suspended releases. A URL alone cannot lift that hold.
    const saved = await setUrl('thing', url, { root, look: page().look });
    expect(saved).toEqual({ ok: true, release: { on: false, url } });
    expect(known('thing', root)).toEqual(saved.release);
  });

  it('does not restore a revoked grant when an earlier URL check completes', async () => {
    const { root } = projects();
    const url = 'https://thing.example/';
    const result = await turn('thing', true, url, {
      root,
      look: async () => {
        await turn('thing', false, url, { root });
        return true;
      },
    });
    expect(result).toMatchObject({ ok: false, why: 'changed' });
    expect(known('thing', root).on).toBe(false);
  });

  it('stays off when the page does not answer', async () => {
    const at = projects();
    const live = page(false);

    const did = await turn('thing', true, 'https://thing.example/', {
      root: at.root,
      look: live.look,
    });

    expect(did).toEqual({ ok: false, why: 'down', release: { on: false, url: null } });
    expect(live.asked).toEqual(['https://thing.example/']);
    expect(fs.existsSync(at.file)).toBe(false);
  });

  it('asks no machine for an address that is no page on the web', async () => {
    const at = projects();
    const live = page();
    for (const url of [
      '',
      'not a link',
      'localhost:3000',
      'http://192.168.1.1/',
      'http://[::1]/',
      'https://owner:secret@thing.example/',
      'file:///etc/hosts',
      'https://github.com/owner/thing',
      42,
      null,
    ]) {
      const did = await turn('thing', true, url, { root: at.root, look: live.look });

      expect(did, String(url)).toEqual({
        ok: false,
        why: 'link',
        release: { on: false, url: null },
      });
    }
    expect(live.asked).toEqual([]);
    expect(fs.existsSync(at.file)).toBe(false);
  });

  it('takes no page whose name leads to this Mac, and watches one whose name leads there later', async () => {
    const at = projects();
    const asked: string[] = [];
    const server = http.createServer((request, response) => {
      asked.push(request.headers.host ?? '');
      response.end('here');
    });
    servers.push(server);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    // Whoever gives out a name can have it lead anywhere, at any time.
    vi.spyOn(dns, 'lookup').mockImplementation(((
      _host: string,
      options: dns.LookupOptions,
      done: (error: null, found: string | dns.LookupAddress[], family?: number) => void,
    ) => {
      if (options.all) done(null, [{ address: '127.0.0.1', family: 4 }]);
      else done(null, '127.0.0.1', 4);
    }) as unknown as typeof dns.lookup);
    const host = `inside.example:${String((server.address() as AddressInfo).port)}`;
    const url = `http://${host}/`;
    const on = { on: true, url: 'https://thing.example/' };

    expect(await turn('thing', true, url, { root: at.root })).toMatchObject({ why: 'down' });
    await turn('thing', true, on.url, { root: at.root, look: page().look });
    expect(await setUrl('thing', url, { root: at.root })).toEqual({
      ok: false,
      why: 'down',
      release: on,
    });
    expect(asked).toEqual([]);

    // A page that was taken stays the page of the owner. In a private network with names of its
    // own it has another address, and a release must not be undone for that.
    expect(await fine(url)).toBe(true);
    expect(asked).toEqual([host]);
  });

  it('is switched on only by the word true', async () => {
    const at = projects();
    const live = page();

    for (const on of ['true', 1, {}, null]) {
      await turn('thing', on, 'https://thing.example/', { root: at.root, look: live.look });
    }

    expect(known('thing', at.root).on).toBe(false);
    expect(live.asked).toEqual([]);
  });

  it('is switched off without a look, and keeps the address', async () => {
    const at = projects();
    await turn('thing', true, 'https://thing.example/', { root: at.root, look: page().look });
    const live = page(false);

    const did = await turn('thing', false, 'something else', { root: at.root, look: live.look });

    const release = { on: false, url: 'https://thing.example/' };
    expect(did).toEqual({ ok: true, release });
    expect(known('thing', at.root)).toEqual(release);
    expect(live.asked).toEqual([]);
  });

  it('keeps the old switch when the new address does not answer', async () => {
    const at = projects();
    await turn('thing', true, 'https://thing.example/', { root: at.root, look: page().look });

    const did = await turn('thing', true, 'https://other.example/', {
      root: at.root,
      look: page(false).look,
    });

    const release = { on: true, url: 'https://thing.example/' };
    expect(did).toEqual({ ok: false, why: 'down', release });
    expect(known('thing', at.root)).toEqual(release);
  });

  it('is not there for a website without a repo, and not for a project that is not there', async () => {
    const at = projects();
    const live = page();
    const off = { on: false, url: null };

    expect(
      await turn('example.com', true, 'https://www.example.com/', {
        root: at.root,
        look: live.look,
      }),
    ).toEqual({ ok: false, why: 'repo', release: off });
    expect(
      await turn('nothing', true, 'https://www.example.com/', { root: at.root, look: live.look }),
    ).toEqual({ ok: false, why: 'unknown', release: off });
    expect(await turn('../thing', true, 'https://www.example.com/', { root: at.root })).toEqual({
      ok: false,
      why: 'unknown',
      release: off,
    });
    expect(live.asked).toEqual([]);
  });

  it('reads no switch from a folder that is not a project', async () => {
    const at = projects();
    await turn('thing', true, 'www.thing.example', { root: at.root, look: page().look });
    // A folder next to the projects that holds a switch, and no project.json.
    fs.mkdirSync(path.join(at.root, 'loose'));
    fs.copyFileSync(at.file, path.join(at.root, 'loose', 'release.json'));

    expect(known('thing', at.root).on).toBe(true);
    // A name is only compared with the projects, so it never becomes part of a path.
    for (const name of ['loose', 'loose/../thing', '../' + path.basename(at.root) + '/thing']) {
      expect(known(name, at.root), name).toEqual({ on: false, url: null });
    }
  });

  it('is off when its file cannot be trusted', () => {
    const at = projects();
    for (const text of [
      'not json',
      '[]',
      '{"on":"true","url":"https://thing.example/"}',
      '{"on":1,"url":"https://thing.example/"}',
      // On without a page to test: nothing could be released with a test.
      '{"on":true}',
      '{"on":true,"url":"http://192.168.1.1/"}',
      '{"on":true,"url":"https://owner:secret@thing.example/"}',
      '{"on":true,"url":"https://github.com/owner/thing"}',
    ]) {
      fs.writeFileSync(at.file, text);

      expect(known('thing', at.root).on, text).toBe(false);
    }
  });
});

describe('the test of the owner', () => {
  const url = 'https://thing.example/';
  const on = (at: ReturnType<typeof projects>) =>
    turn('thing', true, url, { root: at.root, look: page().look });

  it('keeps a workflow through a script or URL change and refuses bad instructions', async () => {
    const at = projects();
    const workflow = 'open /\nexpect #ready';
    expect(choose('thing', '', at.root, workflow).ok).toBe(true);
    await on(at);
    choose('thing', 'test:live', at.root);
    await setUrl('thing', 'https://thing.example/new', { root: at.root, look: page().look });
    expect(known('thing', at.root)).toMatchObject({ on: true, workflow, script: 'test:live' });
    for (const invalid of [false, {}, 'open /'])
      expect(choose('thing', '', at.root, invalid)).toMatchObject({ ok: false, why: 'workflow' });
    expect(known('thing', at.root)).toMatchObject({ workflow, script: 'test:live' });
    fs.writeFileSync(at.file, JSON.stringify({ on: true, url, approved: 'direct', workflow: 3 }));
    expect(known('thing', at.root).workflow).toBe('Invalid workflow');
    expect(choose('thing', '', at.root, '').ok).toBe(true);
    expect(known('thing', at.root)).toEqual({ on: true, url });
  });

  it('is named and taken away while the switch is on, and nothing else changes', async () => {
    const at = projects();
    await on(at);

    const named = { on: true, url, script: 'test:live' };
    expect(choose('thing', ' test:live ', at.root)).toEqual({ ok: true, release: named });
    expect(at.saved()).toEqual({ ...named, approved: 'direct' });
    expect(known('thing', at.root)).toEqual(named);

    const none = { on: true, url };
    for (const nothing of ['', '  ']) {
      choose('thing', 'test:live', at.root);
      expect(choose('thing', nothing, at.root)).toEqual({ ok: true, release: none });
      expect(at.saved()).toEqual({ ...none, approved: 'direct' });
      expect(known('thing', at.root)).not.toHaveProperty('script');
    }
  });

  it('can be named while the switch is off, and stays when the switch is turned', async () => {
    const at = projects();

    expect(choose('thing', 'test:live', at.root)).toEqual({
      ok: true,
      release: { on: false, url: null, script: 'test:live' },
    });
    expect(await on(at)).toEqual({ ok: true, release: { on: true, url, script: 'test:live' } });
    await turn('thing', false, url, { root: at.root });
    expect(known('thing', at.root)).toEqual({ on: false, url, script: 'test:live' });
  });

  it('is not lost when it is named while the app looks at the page', async () => {
    const at = projects();
    const look = () => {
      choose('thing', 'test:live', at.root);
      return Promise.resolve(true);
    };

    const did = await turn('thing', true, url, { root: at.root, look });

    expect(did).toEqual({ ok: true, release: { on: true, url, script: 'test:live' } });
    expect(known('thing', at.root)).toEqual(did.release);
  });

  it('takes a name of one line, of at most 64 letters, digits and the signs : _ . -', () => {
    const at = projects();
    for (const good of ['test', 'test:live', 'Live_2.smoke-test', 'e2e', 'x'.repeat(64)]) {
      expect(choose('thing', good, at.root), good).toMatchObject({
        ok: true,
        release: { script: good },
      });
    }
    choose('thing', 'test:live', at.root);
    for (const bad of [
      'x'.repeat(65),
      'test live',
      'test\nlive',
      'test;ls',
      '$(ls)',
      '../test',
      'tést',
      '"test"',
      // A tool would read this as an option of its own. "npm run --if-present" runs nothing and
      // ends well, so it would look like a test that passed.
      '--if-present',
      '-h',
      42,
      null,
      undefined,
      ['test'],
    ]) {
      expect(choose('thing', bad, at.root), String(bad)).toEqual({
        ok: false,
        why: 'script',
        release: { on: false, url: null, script: 'test:live' },
      });
    }
    expect(known('thing', at.root)).toMatchObject({ script: 'test:live' });
  });

  it('is not there in a file that names none, or that names what is no script', () => {
    const at = projects();
    fs.writeFileSync(at.file, JSON.stringify({ on: true, approved: 'direct', url }));
    expect(known('thing', at.root)).toEqual({ on: true, url });
    expect(known('thing', at.root)).not.toHaveProperty('script');

    for (const script of ['', 'a b', '-h', 'x'.repeat(65), 7, null, ['test']]) {
      fs.writeFileSync(at.file, JSON.stringify({ on: true, approved: 'direct', url, script }));
      // The release itself goes on: the page is still looked at.
      expect(known('thing', at.root), String(script)).toEqual({ on: true, url });
      expect(known('thing', at.root)).not.toHaveProperty('script');
    }
  });

  it('is of a project that is there and has a repo', () => {
    const at = projects();
    const off = { on: false, url: null };

    expect(choose('example.com', 'test', at.root)).toEqual({
      ok: false,
      why: 'repo',
      release: off,
    });
    expect(choose('nothing', 'test', at.root)).toEqual({
      ok: false,
      why: 'unknown',
      release: off,
    });
    expect(choose('../thing', 'test', at.root)).toEqual({
      ok: false,
      why: 'unknown',
      release: off,
    });
    expect(fs.existsSync(at.file)).toBe(false);
  });
});

describe('hosts', () => {
  /** Stands in for the web: each address sends the visitor on, or answers with a page. */
  function web(ways: Record<string, string>) {
    const asked: string[] = [];
    const ask = (url: string) => {
      asked.push(url);
      return Promise.resolve(ways[url] ?? null);
    };
    return { asked, ask };
  }

  it('is the host of the address, with the port of https', async () => {
    expect(await hosts('https://thing.example/app', web({}).ask)).toEqual(['thing.example:443']);
    // The gate passes on https alone, so an address without it is reached over https too.
    expect(await hosts('http://thing.example/', web({}).ask)).toEqual(['thing.example:443']);
    expect(await hosts('https://thing.example:8443/', web({}).ask)).toEqual(['thing.example:8443']);
    expect(await hosts('http://thing.example:8080/', web({}).ask)).toEqual(['thing.example:443']);
  });

  it('is each host too to which the site sends a visitor on', async () => {
    const site = web({
      'https://thing.example/': 'https://www.thing.example/',
      'https://www.thing.example/': '/en?from=home',
      'https://www.thing.example/en?from=home': 'https://app.thing.example/start',
    });

    expect(await hosts('https://thing.example/', site.ask)).toEqual([
      'thing.example:443',
      'www.thing.example:443',
      'app.thing.example:443',
    ]);
    // Each address is asked for as the site gave it.
    expect(site.asked.at(-2)).toBe('https://www.thing.example/en?from=home');
  });

  it('is no machine of a network at home, and no page of GitHub, whatever the site says', async () => {
    for (const to of [
      'https://192.168.1.1/',
      'https://localhost/',
      'http://[::1]:3000/',
      'https://router/',
      'https://owner:secret@other.example/',
      'https://github.com/owner/thing',
      'file:///etc/hosts',
      'javascript:alert(1)',
      'https://',
    ]) {
      const site = web({ 'https://thing.example/': to });

      expect(await hosts('https://thing.example/', site.ask), to).toEqual(['thing.example:443']);
      expect(site.asked, to).toEqual(['https://thing.example/']);
    }
  });

  it('ends for a site that sends a visitor around for ever', async () => {
    const site = web({
      'https://a.example/': 'https://b.example/',
      'https://b.example/': 'https://a.example/',
    });

    expect(await hosts('https://a.example/', site.ask)).toEqual(['a.example:443', 'b.example:443']);

    // One that has a new address each time ends too.
    let asked = 0;
    const ask = () => Promise.resolve(asked < 50 ? `https://a.example/${++asked}` : null);
    await hosts('https://a.example/', ask);
    expect(asked).toBe(10);
  });
});

describe('onward', () => {
  it('reads where a page sends a visitor, and tells a page that sends nobody on from no answer', async () => {
    const server = http.createServer((request, response) => {
      if (request.url === '/moved') response.writeHead(308, { location: '/new' }).end();
      else if (request.url === '/lost') response.writeHead(302).end();
      // A page that is there can name another address too. That sends nobody on.
      else response.writeHead(200, { location: '/new' }).end('here');
    });
    servers.push(server);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;

    const at = `http://127.0.0.1:${port}`;
    const read = (url: string) => onward(url, 5000, only(at));
    expect(await read(`${at}/moved`)).toBe('/new');
    expect(await read(`${at}/lost`)).toBeNull();
    expect(await read(`${at}/`)).toBeNull();
    // Nothing listens on this port. That is not the same as a page that sends nobody on.
    await expect(read('http://127.0.0.1:9/')).rejects.toThrow();
    // A site can name the next page, and that can be a machine of the network of this Mac.
    expect(await onward(`${at}/moved`)).toBeNull();
    expect(await onward(`http://localhost:${port}/moved`)).toBeNull();
  });
});

describe('fine', () => {
  /** A web server on this Mac. Each path answers in its own way. */
  async function served() {
    const asked: string[] = [];
    const server = http.createServer((request, response) => {
      asked.push(`${request.method} ${request.url}`);
      switch (request.url) {
        case '/':
          response.writeHead(200, { 'content-type': 'text/html' }).end('<h1>Up</h1>');
          break;
        case '/moved':
          response.writeHead(302, { location: '/' }).end();
          break;
        case '/inside':
          response
            .writeHead(302, { location: `http://localhost:${String(request.socket.localPort)}/` })
            .end();
          break;
        case '/broken':
          response.writeHead(500).end('The app crashed.');
          break;
        case '/locked':
          response.writeHead(401).end();
          break;
        case '/slow':
          // No answer comes.
          break;
        default:
          response.writeHead(404).end('Not found.');
      }
    });
    servers.push(server);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    return { asked, at: `http://127.0.0.1:${port}` };
  }

  it('is true for a page that answers, also after it sent the visitor on', async () => {
    const site = await served();

    expect(await fine(`${site.at}/`)).toBe(true);
    expect(await fine(`${site.at}/moved`)).toBe(true);
    expect(site.asked).toEqual(['GET /', 'GET /moved', 'GET /']);
  });

  it('is false for a page that answers with an error', async () => {
    const site = await served();

    expect(await fine(`${site.at}/broken`)).toBe(false);
    expect(await fine(`${site.at}/gone`)).toBe(false);
    // A page that asks for a sign-in shows nothing of the product: a release cannot be tested on it.
    expect(await fine(`${site.at}/locked`)).toBe(false);
  });

  it('is false for a page that sends its visitors to a machine in the network of this Mac', async () => {
    const site = await served();

    expect(await fine(`${site.at}/inside`)).toBe(false);
    // The machine itself was not asked.
    expect(site.asked).toEqual(['GET /inside']);
  });

  it('is false when no answer comes in time, and when nothing is there', async () => {
    const site = await served();

    expect(await fine(`${site.at}/slow`, 200)).toBe(false);
    // Nothing listens on this port.
    expect(await fine('http://127.0.0.1:9/')).toBe(false);
    expect(await fine('not an address')).toBe(false);
  });
});

describe('holds', () => {
  /** This Mac has its network. */
  const up = () => Promise.resolve(true);

  /** A page that answers as the list says, look by look, and then as its last entry says. */
  function watched(...answers: boolean[]) {
    const waits: number[] = [];
    let looks = 0;
    const look = () => Promise.resolve(answers[Math.min(looks++, answers.length - 1)] ?? true);
    const pause = (ms: number) => {
      waits.push(ms);
      return Promise.resolve();
    };
    return { waits, looks: () => looks, look, pause };
  }

  it('looks at the page for ten minutes', () => {
    expect((LOOKS * PACE) / 60_000).toBe(10);
  });

  it('is true when the page answers at every look, and waits before each one', async () => {
    const page = watched(true);

    expect(await holds('https://thing.example/', page.look, page.pause, up)).toBe(true);
    expect(page.looks()).toBe(LOOKS);
    expect(page.waits).toEqual(Array.from({ length: LOOKS }, () => PACE));
  });

  it('asks for the address that it was given', async () => {
    const asked = new Set<string>();
    const look = (url: string) => {
      asked.add(url);
      return Promise.resolve(true);
    };

    await holds('https://thing.example/app', look, () => Promise.resolve(), up);

    expect([...asked]).toEqual(['https://thing.example/app']);
  });

  it('is false as soon as the page gave no answer several times in a row', async () => {
    const page = watched(true, true, false);

    expect(await holds('https://thing.example/', page.look, page.pause, up)).toBe(false);
    // Not watched to the end: each minute that a broken release stays is a minute of harm.
    expect(page.looks()).toBe(2 + STRIKES);
  });

  it('does not take a page for broken that came back', async () => {
    // A host can drop a look or two while it puts the new release in place.
    const blip = Array.from({ length: STRIKES - 1 }, () => false);
    const page = watched(true, ...blip, true, ...blip, true);

    expect(await holds('https://thing.example/', page.look, page.pause, up)).toBe(true);
    expect(page.looks()).toBe(LOOKS);
  });

  it('goes on after the ten minutes while the page gives no answer', async () => {
    const before = Array.from({ length: LOOKS - 1 }, () => true);

    const back = watched(...before, false, false, true);
    expect(await holds('https://thing.example/', back.look, back.pause, up)).toBe(true);
    // The last look of the ten minutes got no answer, so the test did not end there.
    expect(back.looks()).toBe(LOOKS + 2);

    const gone = watched(...before, false);
    expect(await holds('https://thing.example/', gone.look, gone.pause, up)).toBe(false);
    expect(gone.looks()).toBe(LOOKS - 1 + STRIKES);
  });

  /** A Mac that reaches the internet as the list says, question by question, and then as its last entry says. */
  function mac(...answers: boolean[]) {
    let asked = 0;
    return {
      asked: () => asked,
      online: () => Promise.resolve(answers[Math.min(asked++, answers.length - 1)] ?? true),
    };
  }

  it('does not count a look against the page while this Mac has no network', async () => {
    // The Mac wakes from its sleep, and its network comes back two minutes later.
    const page = watched(false, false, false, false, false, true);
    const net = mac(false);

    expect(await holds('https://thing.example/', page.look, page.pause, net.online)).toBe(true);
    expect(page.looks()).toBe(LOOKS);
    // Only a look without an answer asks whether the Mac is online.
    expect(net.asked()).toBe(5);
  });

  it('counts a look without an answer once this Mac has its network again', async () => {
    const page = watched(false);
    const net = mac(false, false, true);

    expect(await holds('https://thing.example/', page.look, page.pause, net.online)).toBe(false);
    expect(page.looks()).toBe(2 + STRIKES);
  });

  it('keeps what it counted before the network went away', async () => {
    const page = watched(false);
    const net = mac(true, true, false, false, true, true);

    expect(await holds('https://thing.example/', page.look, page.pause, net.online)).toBe(false);
    expect(page.looks()).toBe(2 + STRIKES);
  });

  it('waits for as long as this Mac has no network, also past the ten minutes', async () => {
    const offline = Array.from({ length: LOOKS + 30 }, () => false);
    const page = watched(...offline, true);
    const net = mac(false);

    expect(await holds('https://thing.example/', page.look, page.pause, net.online)).toBe(true);
    expect(page.looks()).toBe(LOOKS + 31);
  });

  it('gives up without a word on the page when the network stays away for an hour', async () => {
    expect((AWAY * PACE) / 60_000).toBe(60);
    // An hour in one piece. A network that comes back in between begins a new one.
    const page = watched(false, false, false, true, false);
    const net = mac(false);

    expect(await holds('https://thing.example/', page.look, page.pause, net.online)).toBeNull();
    expect(page.looks()).toBe(4 + AWAY);
  });

  it('waits for no network once the owner stopped the project, and goes on while there is one', async () => {
    const stopped = (page: ReturnType<typeof watched>, online: () => Promise<boolean>) =>
      withScope('thing', () => {
        const look = () => {
          stopScope('thing');
          return page.look();
        };
        return holds('https://thing.example/', look, page.pause, online);
      });

    const away = watched(false);
    expect(await stopped(away, mac(false).online)).toBeNull();
    expect(away.looks()).toBe(STRIKES);
    // The watch is what undoes a release that broke. The owner stopped the agents, and not that.
    const broken = watched(true, false);
    expect(await stopped(broken, up)).toBe(false);
    expect(await stopped(watched(true), up)).toBe(true);
  });
});

describe('online', () => {
  it('is true when the address answers, also with an error', async () => {
    const server = http.createServer((_request, response) => {
      response.statusCode = 503;
      response.end('down');
    });
    servers.push(server);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as { port: number };

    expect(await online(`http://127.0.0.1:${String(port)}/`)).toBe(true);
  });

  it('is false when nothing answers', async () => {
    const server = http.createServer();
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as { port: number };
    await new Promise((done) => server.close(done));

    expect(await online(`http://127.0.0.1:${String(port)}/`)).toBe(false);
  });
});

describe('setUrl', () => {
  it('checks the page before a live script can resume automatic releases', async () => {
    const { root, file, saved } = projects();
    const folder = path.dirname(file);
    saveAutonomy(folder, { mode: 'full' });
    choose('thing', 'test:live', root);
    const before = saved();
    const held = { on: false, url: null, script: 'test:live' };
    expect(known('thing', root)).toEqual(held);

    const down = page(false);
    const failed = await setUrl('thing', ' thing.example ', { root, look: down.look });
    expect(down.asked).toEqual(['https://thing.example/']);
    expect(failed).toEqual({ ok: false, why: 'down', release: held });
    expect(saved()).toEqual(before);
    expect(known('thing', root)).toEqual(held);
    expect(autonomyOf(folder)).toEqual({ mode: 'full' });

    const live = page();
    const retry = await setUrl('thing', ' thing.example ', { root, look: live.look });
    expect(live.asked).toEqual(['https://thing.example/']);
    // The URL restores the owner's existing permission without granting releases in Standard.
    expect(saved()).toEqual({ ...held, url: 'https://thing.example/' });
    expect(retry).toEqual({
      ok: true,
      release: { on: true, url: 'https://thing.example/', script: 'test:live' },
    });
    expect(retry.release).toEqual(known('thing', root));
    expect(autonomyOf(folder)).toEqual({ mode: 'full' });
  });

  it('saves a page without a check when the policy keeps releases off', async () => {
    const { root, file } = projects();
    saveAutonomy(path.dirname(file), { mode: 'custom', automatic: [] });
    choose('thing', 'test:live', root);
    const down = page(false);

    const did = await setUrl('thing', 'thing.example', { root, look: down.look });
    expect(down.asked).toEqual([]);
    expect(did).toEqual({
      ok: true,
      release: { on: false, url: 'https://thing.example/', script: 'test:live' },
    });
  });

  it('saves or clears the live website URL without toggling auto-deploy, and verifies when on', async () => {
    const { root } = projects();

    const saved = await setUrl('thing', 'example.com/app', { root, look: async () => true });
    expect(saved).toEqual({
      ok: true,
      release: { on: false, url: 'https://example.com/app' },
    });
    expect(known('thing', root).url).toBe('https://example.com/app');

    const cleared = await setUrl('thing', '   ', { root });
    expect(cleared).toEqual({ ok: true, release: { on: false, url: null } });

    await turn('thing', true, 'https://good.example/', { root, look: async () => true });
    expect((await setUrl('thing', '', { root })).ok).toBe(false);
    expect(
      await setUrl('thing', 'https://down.example/', { root, look: async () => false }),
    ).toMatchObject({
      ok: false,
      why: 'down',
    });
    expect(
      await setUrl('thing', 'https://next.example/', { root, look: async () => true }),
    ).toEqual({
      ok: true,
      release: { on: true, url: 'https://next.example/' },
    });
  });
});
