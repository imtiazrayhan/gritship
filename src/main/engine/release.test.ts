// The release switch works with real files here, and the test of a live page with a web server
// on this Mac.
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fine, holds, known, LOOKS, online, PACE, STRIKES, turn } from './release';

const made: string[] = [];
const servers: http.Server[] = [];

afterEach(async () => {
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

    const did = await turn('thing', true, ' https://www.thing.example/app ', {
      root: at.root,
      look: live.look,
    });

    const release = { on: true, url: 'https://www.thing.example/app' };
    expect(did).toEqual({ ok: true, release });
    expect(live.asked).toEqual(['https://www.thing.example/app']);
    expect(at.saved()).toEqual(release);
    expect(known('thing', at.root)).toEqual(release);
  });

  it('takes a name without https in front as a page on the web', async () => {
    const at = projects();

    const did = await turn('thing', true, 'thing.example', { root: at.root, look: page().look });

    expect(did).toMatchObject({ ok: true, release: { url: 'https://thing.example/' } });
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
