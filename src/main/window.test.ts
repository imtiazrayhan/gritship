import { describe, expect, it } from 'vitest';
import { staysOnPage, windowOptions } from './window';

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

  it('loads the preload script it is given', () => {
    const { webPreferences } = windowOptions('/app/preload/index.js');

    expect(webPreferences?.preload).toBe('/app/preload/index.js');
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
