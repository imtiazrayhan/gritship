import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { saveAutonomy } from './autonomy';
import { setUrl } from './release';
import { known, stateOf, turnGithub, turnGmail, turnSpeed } from './services';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A projects folder with one code project and one website. */
function projects() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-services-')));
  made.push(root);
  const put = (name: string, project: object) => {
    fs.mkdirSync(path.join(root, name));
    fs.writeFileSync(path.join(root, name, 'project.json'), JSON.stringify(project));
  };
  put('thing', { repo: 'https://github.com/owner/thing', site: null });
  put('example.com', { repo: null, site: 'https://www.example.com/' });
  return root;
}
const fileOf = (root: string, name = 'thing') => path.join(root, name, 'services.json');

describe('the switch of GitHub', () => {
  it('is off until the owner turns it on, and is kept in the folder of the project', () => {
    const root = projects();

    expect(known('thing', root)).toEqual({ github: false, gmail: false, speed: false });
    expect(fs.existsSync(fileOf(root))).toBe(false);

    expect(turnGithub('thing', true, root)).toEqual({ github: true, gmail: false, speed: false });
    expect(known('thing', root)).toEqual({ github: true, gmail: false, speed: false });
    expect(JSON.parse(fs.readFileSync(fileOf(root), 'utf8'))).toEqual({
      github: true,
      gmail: false,
      speed: false,
    });
    expect(fs.statSync(fileOf(root)).mode & 0o777).toBe(0o600);
    // No draft of the file is left beside it.
    expect(fs.readdirSync(path.join(root, 'thing')).sort()).toEqual([
      'project.json',
      'services.json',
    ]);

    expect(turnGithub('thing', false, root)).toEqual({ github: false, gmail: false, speed: false });
    expect(known('thing', root)).toEqual({ github: false, gmail: false, speed: false });
  });

  it('goes on only with a plain yes', () => {
    const root = projects();

    for (const on of [1, 'true', {}, [], null, undefined]) {
      expect(turnGithub('thing', on, root)).toEqual({ github: false, gmail: false, speed: false });
    }
  });

  it('is there only for a project with a repo', () => {
    const root = projects();

    expect(turnGithub('example.com', true, root)).toEqual({
      github: false,
      gmail: false,
      speed: false,
    });
    expect(fs.existsSync(fileOf(root, 'example.com'))).toBe(false);
    fs.writeFileSync(fileOf(root, 'example.com'), JSON.stringify({ github: true }));
    expect(known('example.com', root)).toEqual({ github: false, gmail: false, speed: false });
    for (const name of ['nothing', '../thing', '', null, 7]) {
      expect(turnGithub(name, true, root)).toEqual({ github: false, gmail: false, speed: false });
      expect(known(name, root)).toEqual({ github: false, gmail: false, speed: false });
    }
    expect(fs.readdirSync(root).sort()).toEqual(['example.com', 'thing']);
  });

  it('is off when its file cannot be trusted', () => {
    const root = projects();

    const wrong = ['"true"', '1'].map((on) => `{"github":${on},"gmail":${on},"speed":${on}}`);
    for (const held of ['', '{', '[]', 'null', '"on"', '{}', ...wrong]) {
      fs.writeFileSync(fileOf(root), held);
      expect(stateOf(path.join(root, 'thing')), held).toEqual({
        github: false,
        gmail: false,
        speed: false,
      });
    }
    fs.rmSync(fileOf(root));
    fs.mkdirSync(fileOf(root));
    expect(known('thing', root)).toEqual({ github: false, gmail: false, speed: false });
  });
});

describe('a file of the switches that may not be opened', () => {
  // The user who may open every file cannot make one that is shut.
  it.skipIf(process.getuid?.() === 0)('keeps its switches when the owner turns one', () => {
    const root = projects();
    turnGithub('thing', true, root);
    const before = fs.readFileSync(fileOf(root), 'utf8');
    // The switches are there, and this moment nothing can open the file.
    fs.chmodSync(fileOf(root), 0o000);

    expect(known('thing', root).github).toBe(false);
    expect(() => turnGithub('thing', false, root)).toThrow('services.json cannot be read');

    fs.chmodSync(fileOf(root), 0o600);
    expect(fs.readFileSync(fileOf(root), 'utf8')).toBe(before);
  });
});

describe('the switch of Gmail', () => {
  /** A folder of GritShip with the two projects and, when a test needs one, a Gmail connection. */
  function home(connected = true) {
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-services-')));
    made.push(base);
    const root = path.join(base, 'projects');
    fs.renameSync(projects(), root);
    const kept = { address: 'you@gmail.com', name: '', added: '2026-12-24T10:00:00.000Z' };
    const mail = path.join(base, 'mail.json');
    const connect = (service: 'gmail' | 'resend') =>
      fs.writeFileSync(mail, JSON.stringify({ [service]: { ...kept, secret: 'c2VhbGVk' } }));
    if (connected) connect('gmail');
    return { root, connect, forget: () => fs.rmSync(mail) };
  }

  it('is off until the owner turns it on, also for a project without a repo', () => {
    for (const name of ['thing', 'example.com']) {
      const { root } = home();

      expect(known(name, root)).toEqual({ github: false, gmail: false, speed: false });
      expect(turnGmail(name, true, root)).toEqual({ github: false, gmail: true, speed: false });
      expect(known(name, root)).toEqual({ github: false, gmail: true, speed: false });
      const saved = JSON.parse(fs.readFileSync(fileOf(root, name), 'utf8')) as object;
      expect(saved).toEqual({ github: false, gmail: true, speed: false });
      expect(turnGmail(name, false, root)).toEqual({ github: false, gmail: false, speed: false });
      expect(known(name, root)).toEqual({ github: false, gmail: false, speed: false });
    }
  });

  it('goes on only while Gmail is connected, and goes off also without a connection', () => {
    const { root, connect, forget } = home(false);

    expect(turnGmail('thing', true, root).gmail).toBe(false);
    connect('resend');
    expect(turnGmail('thing', true, root).gmail).toBe(false);
    connect('gmail');
    expect(turnGmail('thing', true, root).gmail).toBe(true);

    forget();
    expect(known('thing', root).gmail).toBe(true);
    expect(turnGmail('thing', false, root).gmail).toBe(false);
  });

  it('goes on only with a plain yes, and only for a project that is there', () => {
    const { root } = home();

    for (const on of [1, 'true', {}, [], null, undefined]) {
      expect(turnGmail('thing', on, root).gmail).toBe(false);
    }
    for (const name of ['nothing', '../thing', '', null, 7]) {
      expect(turnGmail(name, true, root)).toEqual({ github: false, gmail: false, speed: false });
    }
    expect(fs.readdirSync(root).sort()).toEqual(['example.com', 'thing']);
  });

  it('leaves the switch of GitHub as it is, and that one leaves it', () => {
    const { root } = home();

    turnGithub('thing', true, root);
    expect(turnGmail('thing', true, root)).toEqual({ github: true, gmail: true, speed: false });
    expect(turnGithub('thing', false, root)).toEqual({ github: false, gmail: true, speed: false });
    expect(turnGmail('thing', false, root)).toEqual({ github: false, gmail: false, speed: false });
  });
});

describe('the switch of page speed', () => {
  const url = 'https://www.thing.example/';
  const releaseFile = (root: string, name = 'thing') => path.join(root, name, 'release.json');
  /** Puts a file of the release in the folder of the project with a repo. */
  const release = (root: string, saved: object) =>
    fs.writeFileSync(releaseFile(root), JSON.stringify(saved));
  const saved = (root: string) => JSON.parse(fs.readFileSync(releaseFile(root), 'utf8')) as unknown;

  it('is off until the owner turns it on, and leaves the two others as they are', () => {
    const root = projects();

    expect(known('example.com', root).speed).toBe(false);
    expect(turnSpeed('example.com', true, '', root)).toEqual({
      ok: true,
      services: { github: false, gmail: false, speed: true },
      release: { on: false, url: null },
    });
    expect(known('example.com', root).speed).toBe(true);
    expect(turnGmail('example.com', false, root).speed).toBe(true);

    turnGithub('thing', true, root);
    expect(turnSpeed('thing', true, url, root).services).toEqual({
      github: true,
      gmail: false,
      speed: true,
    });
    expect(turnGithub('thing', false, root).speed).toBe(true);
    expect(turnSpeed('thing', false, url, root).services).toEqual({
      github: false,
      gmail: false,
      speed: false,
    });
  });

  it('saves the address as the live page of a repo, and never turns the release', () => {
    const root = projects();

    // As the owner types it. No page is asked for: this returns at once.
    expect(turnSpeed('thing', true, ' www.thing.example ', root)).toEqual({
      ok: true,
      services: { github: false, gmail: false, speed: true },
      release: { on: false, url },
    });
    expect(saved(root)).toEqual({ on: false, url });

    // Another page, while a script is named. The script stays.
    release(root, { on: false, url, script: 'test:live' });
    const other = 'https://thing.example/shop';
    expect(turnSpeed('thing', true, other, root).release).toEqual({
      on: false,
      url: other,
      script: 'test:live',
    });
    expect(saved(root)).toEqual({ on: false, url: other, script: 'test:live' });

    // This file says "on", and that counts for nothing without a page. It must not begin to count.
    for (const lost of [null, 'file:///etc/passwd']) {
      release(root, { on: true, url: lost });
      expect(turnSpeed('thing', true, url, root).release).toEqual({ on: false, url });
      expect(saved(root)).toEqual({ on: false, url });
    }
  });

  it('keeps the address when it goes off, whatever the field holds', () => {
    const root = projects();
    turnSpeed('thing', true, url, root);

    for (const typed of ['https://other.example/', '', 'no address', undefined]) {
      expect(turnSpeed('thing', false, typed, root)).toMatchObject({
        ok: true,
        services: { speed: false },
        release: { on: false, url },
      });
    }
    expect(saved(root)).toEqual({ on: false, url });
  });

  it('saves nothing and stays off with an address of a bad form', () => {
    const root = projects();
    const bad = [
      ...['', '  ', 'thing', 'http://localhost:3000/', 'http://192.168.1.1/', 'https://[::1]/'],
      ...['https://ada:secret@thing.example/', 'file:///etc/passwd', 'javascript:alert(1)'],
      ...['https://github.com/owner/thing', null, undefined, 7, {}, [url]],
    ];

    for (const typed of bad) {
      expect(turnSpeed('thing', true, typed, root), String(typed)).toEqual({
        ok: false,
        why: 'link',
        services: { github: false, gmail: false, speed: false },
        release: { on: false, url: null },
      });
    }
    // Not one file was written, and no draft of one.
    expect(fs.readdirSync(path.join(root, 'thing'))).toEqual(['project.json']);

    // An address that was saved before stays, and does not take the place of the bad one.
    release(root, { on: false, url });
    expect(turnSpeed('thing', true, 'thing', root)).toMatchObject({ ok: false, release: { url } });
    expect(known('thing', root).speed).toBe(false);
    expect(saved(root)).toEqual({ on: false, url });
  });

  it('cannot start automatic releases by supplying the missing page for a script', async () => {
    const root = projects();
    saveAutonomy(path.join(root, 'thing'), { mode: 'full' });
    const held = { on: false, url: null, script: 'test:live' };
    release(root, held);

    expect(turnSpeed('thing', true, 'not a page', root)).toMatchObject({
      ok: false,
      why: 'link',
    });
    expect(turnSpeed('thing', true, url, root)).toMatchObject({
      ok: false,
      why: 'verify',
      services: { speed: false },
      release: held,
    });
    expect(fs.existsSync(fileOf(root))).toBe(false);
    expect(saved(root)).toEqual(held);

    await setUrl('thing', url, { root, look: async () => true });
    expect(turnSpeed('thing', true, 'https://other.example/', root)).toMatchObject({
      ok: true,
      services: { speed: true },
      release: { on: true, url, script: 'test:live' },
    });
  });

  it('requires the owner to save a page in Project while automatic releases are on', async () => {
    const root = projects();
    saveAutonomy(path.join(root, 'thing'), { mode: 'custom', automatic: ['releases'] });
    release(root, { on: false, url: null });

    // Even a valid address from the switch cannot replace the check in Project.
    expect(turnSpeed('thing', true, url, root)).toMatchObject({
      ok: false,
      why: 'link',
      services: { speed: false },
      release: { on: true, url: null },
    });
    expect(fs.existsSync(fileOf(root))).toBe(false);
    expect(saved(root)).toEqual({ on: false, url: null });

    await setUrl('thing', url, { root, look: async () => true });
    expect(turnSpeed('thing', true, '', root)).toMatchObject({
      ok: true,
      services: { speed: true },
      release: { on: true, url },
    });

    fs.rmSync(releaseFile(root));
    expect(turnSpeed('thing', false, '', root)).toMatchObject({
      ok: true,
      services: { speed: false },
      release: { on: true, url: null },
    });
  });

  it('does not change the address while the release is on', () => {
    const root = projects();
    const on = { on: true, url, script: 'test:live' };
    release(root, { ...on, approved: 'direct' });

    for (const typed of ['https://other.example/', url, 'no address', '', undefined]) {
      expect(turnSpeed('thing', true, typed, root), String(typed)).toEqual({
        ok: true,
        services: { github: false, gmail: false, speed: true },
        release: on,
      });
      expect(turnSpeed('thing', false, typed, root).release).toEqual(on);
      expect(saved(root)).toEqual({ ...on, approved: 'direct' });
    }
  });

  it('measures the site of a website, and saves no other address for it', () => {
    const root = projects();

    for (const typed of [url, 'no address', undefined]) {
      expect(turnSpeed('example.com', true, typed, root)).toEqual({
        ok: true,
        services: { github: false, gmail: false, speed: true },
        release: { on: false, url: null },
      });
    }
    expect(fs.existsSync(releaseFile(root, 'example.com'))).toBe(false);
  });

  it('stays as it is when the address is gone, and goes off without one', () => {
    const root = projects();
    turnSpeed('thing', true, url, root);

    fs.rmSync(releaseFile(root));
    expect(known('thing', root).speed).toBe(true);
    expect(turnSpeed('thing', false, '', root).services.speed).toBe(false);
  });

  it('goes on only with a plain yes, and only for a project that is there', () => {
    const root = projects();

    for (const on of [1, 'true', {}, [], null, undefined]) {
      expect(turnSpeed('example.com', on, url, root).services.speed).toBe(false);
      expect(turnSpeed('thing', on, url, root)).toMatchObject({
        services: { speed: false },
        release: { url: null },
      });
    }
    for (const name of ['nothing', '../thing', '', null, 7]) {
      expect(turnSpeed(name, true, url, root)).toEqual({
        ok: false,
        why: 'unknown',
        services: { github: false, gmail: false, speed: false },
        release: { on: false, url: null },
      });
    }
    expect(fs.readdirSync(root).sort()).toEqual(['example.com', 'thing']);
  });
});
