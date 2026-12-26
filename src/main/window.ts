import type { BrowserWindowConstructorOptions } from 'electron';

/** The settings of the app's one window. */
export function windowOptions(preloadPath: string): BrowserWindowConstructorOptions {
  return {
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'GritShip',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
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

/**
 * True when an address shows the app's own page: the dev server while `npm run dev` runs, and
 * the file of the page in a build.
 */
export function isAppPage(url: string, pageFile: string, devServerUrl?: string): boolean {
  if (devServerUrl) return staysOnPage(devServerUrl, url);
  try {
    const { protocol, host, pathname } = new URL(url);
    if (protocol !== 'file:' || host) return false;
    // Compared as plain paths. The browser side does not write the address of a file the way
    // Node.js does: it leaves '[' and a lone '%' as they are, so two addresses of one file
    // can differ, and a strict decoder stops at the lone '%'.
    const plain = pathname.replace(/(?:%[0-9a-f]{2})+/gi, (codes) => {
      try {
        return decodeURIComponent(codes);
      } catch {
        return codes;
      }
    });
    return plain === pageFile;
  } catch {
    // An address that cannot be read is never the app's own page.
    return false;
  }
}
