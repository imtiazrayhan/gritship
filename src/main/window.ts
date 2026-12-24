import type { BrowserWindowConstructorOptions } from 'electron';

/** The settings of the app's one window. */
export function windowOptions(preloadPath: string): BrowserWindowConstructorOptions {
  return {
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'GritShip',
    webPreferences: {
      preload: preloadPath,
      // The page gets no Node.js and no Electron APIs. It reaches the system only
      // through the preload script, so a fault in the page cannot touch the Mac.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  };
}

/** True when a navigation would only reload the page that the window already shows. */
export function staysOnPage(currentUrl: string, targetUrl: string): boolean {
  try {
    const current = new URL(currentUrl);
    const target = new URL(targetUrl);
    return current.origin === target.origin && current.pathname === target.pathname;
  } catch {
    // An address that cannot be read is never the app's own page.
    return false;
  }
}
