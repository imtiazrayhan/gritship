import { describe, expect, it } from 'vitest';
import { isAppPage, staysOnPage, windowOptions } from './window';

describe('windowOptions', () => {
  it('keeps the page away from Node.js and Electron', () => {
    const { webPreferences } = windowOptions('/app/preload/index.js');

    expect(webPreferences).toMatchObject({
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    });
  });

  it('loads the preload script it is given and uses macOS hiddenInset titlebar', () => {
    const opts = windowOptions('/app/preload/index.js');

    expect(opts.webPreferences?.preload).toBe('/app/preload/index.js');
    expect(opts.titleBarStyle).toBe('hiddenInset');
    expect(opts.trafficLightPosition).toEqual({ x: 16, y: 16 });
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
