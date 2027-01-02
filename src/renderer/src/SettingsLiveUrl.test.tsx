import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import type { Bridge } from '../../shared/bridge';
import { screen } from './agentsFixture';
import { openDesk } from './desk';
import * as page from './pressFixture';
import { SettingsScreen } from './SettingsScreen';

vi.mock('react', async (real) => (await import('./pressFixture')).holding(await real()));
vi.mock('react/jsx-dev-runtime', async (real) =>
  (await import('./pressFixture')).keeping(await real()),
);

it('keeps a failed Settings URL unsaved and applies a verified retry immediately', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-settings-')));
  try {
    const { desk, ai } = screen();
    const { name } = desk.project;
    const folder = path.join(root, name);

    // Run the preload bridge without Electron and send its requests to the temporary project.
    const live = 'https://live.example/';
    const look = vi.fn(async (url: string) => url === live);
    // Load the Node fixture at runtime so the engine is checked with the Node libraries.
    type LiveApi = Pick<Bridge['release'], 'known' | 'url'> & Pick<Bridge['services'], 'speed'>;
    type Fixture = {
      releaseFor(project: typeof desk.project, look: (url: string) => Promise<boolean>): LiveApi;
    };
    const { releaseFor } = await vi.importActual<Fixture>('../../../test/settingsRelease');
    const release = releaseFor({ ...desk.project, folder }, look);
    type Args = [] | [url: string] | [on: boolean, url: string];
    const invoke = async (channel: string, project: string, ...args: Args) => {
      if (channel === 'release:known') return release.known(project);
      if (channel === 'release:url' && args.length === 1) return release.url(project, args[0]);
      if (channel === 'services:speed' && args.length === 2) {
        return release.speed(project, ...args);
      }
      if (channel === 'projects:known') return { profile: null, reading: false };
      if (channel === 'services:known') return { github: true, gmail: false, speed: false };
      if (channel === 'mail:known') return [];
      return null;
    };
    let app: Bridge;
    vi.doMock('electron', () => ({
      contextBridge: {
        exposeInMainWorld: (_key: string, bridge: Bridge) => {
          app = bridge;
        },
      },
      ipcRenderer: { invoke, on: vi.fn(), removeListener: vi.fn() },
    }));
    await import('../../preload/index');

    const open = async () => {
      page.reset();
      const project = openDesk({ ...desk.project, folder }, app);
      const stop = project.listen(() => {});
      await new Promise((done) => setTimeout(done));
      stop();
      return project;
    };
    let current = await open();
    const draw = (tab?: 'connections') =>
      page.drawn(<SettingsScreen desk={current} state={current.now()} ai={ai} tab={tab} />);
    const speedField = () => {
      draw('connections');
      return page.part('input', ({ id }) => id === 'page');
    };
    const field = () => page.part('input', ({ id }) => id === 'project-live-url');
    const save = () => page.part('button', ({ children }) => children === 'Save URL');
    const submit = async (url: string) => {
      await page.does(field(), 'onChange', url);
      draw();
      expect(save().disabled).toBe(false);
      await page.does(
        page.part('form', (p) => p.className === 'body words'),
        'onSubmit',
      );
      return draw();
    };

    const held = { on: false, url: null, script: 'test:live' };
    const down = 'https://down.example/';
    draw();
    expect(current.now().facts.release).toEqual(held);
    expect(await submit(down)).toContain('The page gave no answer');
    expect(look).toHaveBeenCalledWith(down);
    expect(field().value).toBe(down);
    expect(save().disabled).toBe(false);
    expect(current.now().facts.release).toEqual(held);

    current = await open();
    draw();
    expect(field().value).toBe('');
    expect(current.now().facts.release).toEqual(held);
    const address = speedField();
    expect(address).toMatchObject({ value: '', disabled: false });

    await page.does(address, 'onChange', down);
    draw('connections');
    const speed = () =>
      page.part('button', (p) => String(p['aria-label']).includes('measures how fast'));
    await page.does(speed(), 'onClick');
    expect(draw('connections')).toContain('must verify this page to resume automatic releases');
    expect(speed()['aria-checked']).toBe(false);
    expect(current.now().facts.release).toEqual(held);
    expect(await release.known(name)).toEqual(held);

    draw();
    expect(await submit(live)).not.toContain('The page gave no answer');
    expect(look).toHaveBeenCalledWith(live);
    expect(save().disabled).toBe(true);
    expect(current.now().facts.release).toEqual({ ...held, on: true, url: live });
    expect(current.now().facts.release).toEqual(await release.known(name));
    // Page speed is off, so only an active release can lock its address.
    expect(speedField()).toMatchObject({ value: live, disabled: true });
  } finally {
    vi.doUnmock('electron');
    fs.rmSync(root, { recursive: true, force: true });
  }
});
