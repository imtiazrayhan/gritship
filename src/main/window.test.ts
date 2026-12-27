import type { Session } from 'electron';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { isAppPage, opensOutside, PAPER, shutIn, staysOnPage, windowOptions } from './window';

describe('windowOptions', () => {
  it('keeps the page away from Node.js and Electron', () => {
    const { webPreferences } = windowOptions('/app/preload/index.js', false);

    expect(webPreferences).toMatchObject({
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    });
  });

  it('loads the preload script it is given and uses macOS hiddenInset titlebar', () => {
    const opts = windowOptions('/app/preload/index.js', false);

    expect(opts.webPreferences?.preload).toBe('/app/preload/index.js');
    expect(opts.titleBarStyle).toBe('hiddenInset');
    expect(opts.trafficLightPosition).toEqual({ x: 16, y: 16 });
  });

  it('opens where it is told to, and in its own size without that', () => {
    const place = { x: 10, y: 40, width: 1000, height: 700 };

    expect(windowOptions('/p.js', false, place)).toMatchObject({ ...place, minWidth: 900 });
    expect(windowOptions('/p.js', false)).toMatchObject({ width: 1200, height: 800 });
    expect(windowOptions('/p.js', false)).not.toHaveProperty('x');
  });

  it('has the color of the page before the page has painted, light and dark', () => {
    const css = fs.readFileSync(
      fileURLToPath(new URL('../renderer/src/app.css', import.meta.url)),
      'utf8',
    );
    const [light, dark] = [...css.matchAll(/^\s*--bg: (#[\da-f]{6});$/gm)].map((found) => found[1]);

    expect(PAPER).toEqual({ light, dark });
    expect(windowOptions('/p.js', false).backgroundColor).toBe(light);
    expect(windowOptions('/p.js', true).backgroundColor).toBe(dark);
  });
});

describe('shutIn', () => {
  it('lets the page put text on the clipboard, and nothing else', () => {
    const own = Object.assign(new EventEmitter(), {
      setPermissionRequestHandler: vi.fn(),
      setPermissionCheckHandler: vi.fn(),
    });
    shutIn(own as unknown as Session);
    const asks = own.setPermissionRequestHandler.mock.calls[0]?.[0] as (
      contents: null,
      permission: string,
      answer: (granted: boolean) => void,
    ) => void;
    const checks = own.setPermissionCheckHandler.mock.calls[0]?.[0] as (
      contents: null,
      permission: string,
    ) => boolean;
    const granted = (permission: string) => {
      const answer = vi.fn<(granted: boolean) => void>();
      asks(null, permission, answer);
      expect(answer).toHaveBeenCalledExactlyOnceWith(checks(null, permission));
      return checks(null, permission);
    };

    expect(granted('clipboard-sanitized-write')).toBe(true);
    for (const other of [
      'clipboard-read',
      'media',
      'geolocation',
      'notifications',
      'openExternal',
      'fileSystem',
      'a permission of a later Electron',
    ]) {
      expect(granted(other), other).toBe(false);
    }
  });

  it('downloads nothing', () => {
    const own = Object.assign(new EventEmitter(), {
      setPermissionRequestHandler: () => {},
      setPermissionCheckHandler: () => {},
    });
    shutIn(own as unknown as Session);
    const event = { preventDefault: vi.fn() };
    own.emit('will-download', event);

    expect(event.preventDefault).toHaveBeenCalledOnce();
  });
});

describe('opensOutside', () => {
  it('lets through a page on the web and a new mail', () => {
    for (const address of [
      'https://github.com/o/thing/pull/4',
      'http://example.com/contact',
      'mailto:someone@example.com?subject=Hello',
    ]) {
      expect(opensOutside(address), address).toBe(true);
    }
  });

  it('refuses every address that starts another program, and what is no address', () => {
    for (const address of [
      'file:///Applications/Utilities/Terminal.app',
      'smb://server/share',
      'ssh://host',
      'vscode://file/etc/passwd',
      'x-apple.systempreferences:com.apple.preference.security',
      'javascript:alert(1)',
      '/bin/sh',
      '',
    ]) {
      expect(opensOutside(address), address).toBe(false);
    }
  });
});

describe('staysOnPage', () => {
  it('allows a reload of the same page', () => {
    expect(staysOnPage('http://localhost:5173/', 'http://localhost:5173/')).toBe(true);
    expect(staysOnPage('file:///app/renderer/index.html', 'file:///app/renderer/index.html')).toBe(
      true,
    );
  });

  it('allows a change of the part after the # sign', () => {
    expect(staysOnPage('http://localhost:5173/', 'http://localhost:5173/#settings')).toBe(true);
  });

  it('refuses another website', () => {
    expect(staysOnPage('http://localhost:5173/', 'https://example.com/')).toBe(false);
  });

  it('refuses another file on the Mac', () => {
    expect(staysOnPage('file:///app/renderer/index.html', 'file:///etc/passwd')).toBe(false);
  });

  it('refuses an address that cannot be read', () => {
    expect(staysOnPage('http://localhost:5173/', 'not an address')).toBe(false);
  });
});

describe('isAppPage', () => {
  const file = '/Applications/GritShip.app/out/renderer/index.html';

  it('knows the page of a build by its file', () => {
    expect(isAppPage('file:///Applications/GritShip.app/out/renderer/index.html', file)).toBe(true);
    expect(isAppPage('file:///Applications/GritShip.app/out/renderer/index.html#top', file)).toBe(
      true,
    );
  });

  it('knows the page in a folder with a name that the browser side writes in its own way', () => {
    const odd = "/Users/someone/odd path é ^[x] {y} #1 50% it's (z)|w/app/out/renderer/index.html";
    // Copied from a run of the app in such a folder: '[' and a lone '%' stay as they are.
    const shown =
      "file:///Users/someone/odd%20path%20%C3%A9%20%5E[x]%20%7By%7D%20%231%2050%%20it's%20(z)%7Cw/app/out/renderer/index.html";

    expect(isAppPage(shown, odd)).toBe(true);
  });

  it('refuses every other address in a build', () => {
    expect(isAppPage('file:///Applications/Other.app/out/renderer/index.html', file)).toBe(false);
    expect(isAppPage('file://server/Applications/GritShip.app/out/renderer/index.html', file)).toBe(
      false,
    );
    expect(
      isAppPage('https://example.com/Applications/GritShip.app/out/renderer/index.html', file),
    ).toBe(false);
    expect(isAppPage('other:///Applications/GritShip.app/out/renderer/index.html', file)).toBe(
      false,
    );
    expect(isAppPage('about:blank', file)).toBe(false);
    expect(isAppPage('not an address', file)).toBe(false);
  });

  it('knows the page of the dev server, and no file while it runs', () => {
    const dev = 'http://localhost:5173';

    expect(isAppPage('http://localhost:5173/', file, dev)).toBe(true);
    expect(isAppPage('http://localhost:5173/other', file, dev)).toBe(false);
    expect(isAppPage('http://localhost:9999/', file, dev)).toBe(false);
    expect(isAppPage('file:///Applications/GritShip.app/out/renderer/index.html', file, dev)).toBe(
      false,
    );
  });
});
