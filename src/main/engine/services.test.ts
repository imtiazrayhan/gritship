import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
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

    for (const held of ['', '{', '[]', 'null', '"on"', '{"github":"true"}', '{"github":1}', '{}']) {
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

describe('the switch of Gmail', () => {
  /** A folder of GritShip with the two projects and, when a test needs one, a Gmail connection. */
  function home(connected = true) {
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-services-')));
    made.push(base);
    const root = path.join(base, 'projects');
    fs.renameSync(projects(), root);
    const kept = { address: 'ada@gmail.com', name: '', added: '2026-12-24T10:00:00.000Z' };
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

  it('is off when its file says anything but yes', () => {
    const { root } = home();

    for (const held of ['{"gmail":"true"}', '{"gmail":1}', '{"github":true}', '["gmail"]']) {
      fs.writeFileSync(fileOf(root), held);
      expect(stateOf(path.join(root, 'thing')).gmail, held).toBe(false);
    }
  });
});

describe('the switch of page speed', () => {
  /** Has the owner name the live page of the project with a repo. */
  const release = (root: string, saved: object) =>
    fs.writeFileSync(path.join(root, 'thing', 'release.json'), JSON.stringify(saved));
  const url = 'https://www.thing.example/';

  it('is off until the owner turns it on, and leaves the two others as they are', () => {
    const root = projects();

    expect(known('example.com', root).speed).toBe(false);
    expect(turnSpeed('example.com', true, root)).toEqual({
      github: false,
      gmail: false,
      speed: true,
    });
    expect(known('example.com', root).speed).toBe(true);
    expect(turnGmail('example.com', false, root).speed).toBe(true);

    release(root, { on: false, url });
    turnGithub('thing', true, root);
    expect(turnSpeed('thing', true, root)).toEqual({ github: true, gmail: false, speed: true });
    expect(turnGithub('thing', false, root).speed).toBe(true);
    expect(turnSpeed('thing', false, root)).toEqual({ github: false, gmail: false, speed: false });
  });

  it('goes on for a repo only while its live page is known, and goes off also without one', () => {
    const root = projects();

    expect(turnSpeed('thing', true, root).speed).toBe(false);
    for (const wrong of [{ on: true, url: null }, { on: true, url: 'file:///etc/passwd' }, {}]) {
      release(root, wrong);
      expect(turnSpeed('thing', true, root).speed, JSON.stringify(wrong)).toBe(false);
    }
    // The release itself can be off: its address is what counts.
    release(root, { on: false, url });
    expect(turnSpeed('thing', true, root).speed).toBe(true);

    fs.rmSync(path.join(root, 'thing', 'release.json'));
    expect(known('thing', root).speed).toBe(true);
    expect(turnSpeed('thing', false, root).speed).toBe(false);
  });

  it('goes on only with a plain yes, and only for a project that is there', () => {
    const root = projects();

    for (const on of [1, 'true', {}, [], null, undefined]) {
      expect(turnSpeed('example.com', on, root).speed).toBe(false);
    }
    for (const name of ['nothing', '../thing', '', null, 7]) {
      expect(turnSpeed(name, true, root).speed).toBe(false);
    }
    expect(fs.readdirSync(root).sort()).toEqual(['example.com', 'thing']);
  });

  it('is off when its file says anything but yes', () => {
    const root = projects();

    for (const held of ['{"speed":"true"}', '{"speed":1}', '{"gmail":true}', '["speed"]', '{']) {
      fs.writeFileSync(fileOf(root), held);
      expect(stateOf(path.join(root, 'thing')).speed, held).toBe(false);
    }
  });
});
