import type { BrowserWindowConstructorOptions, Rectangle, Session } from 'electron';

/** The background of the page, as `--bg` in src/renderer/src/app.css has it. */
export const PAPER = { light: '#08121b', dark: '#08121b' } as const;

/** The smallest size of the window. The screens need that much. */
export const SMALLEST = { width: 900, height: 600 } as const;

/**
 * The settings of the app's one window. `dark` says whether macOS shows its dark colors, and
 * `place` is where the window opens.
 */
export function windowOptions(
  preloadPath: string,
  dark: boolean,
  place: Partial<Rectangle> = {},
): BrowserWindowConstructorOptions {
  return {
    width: 1200,
    height: 800,
    ...place,
    minWidth: SMALLEST.width,
    minHeight: SMALLEST.height,
    title: 'GritShip',
    // The window is there before the page has painted. Without this it is white until then.
    backgroundColor: dark ? PAPER.dark : PAPER.light,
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

/**
 * Shuts in the session that the page runs in. Electron grants a page whatever it asks for when
 * nobody listens: the camera, the location, notifications. The page of the app needs one thing, to
 * put text on the clipboard for a button "Copy". It downloads nothing either.
 */
export function shutIn(own: Session): void {
  const may = (permission: string) => permission === 'clipboard-sanitized-write';
  own.setPermissionRequestHandler((_contents, permission, answer) => answer(may(permission)));
  own.setPermissionCheckHandler((_contents, permission) => may(permission));
  own.on('will-download', (event) => event.preventDefault());
}

/**
 * True for an address that the browser or the mail program of the user opens. macOS starts a
 * program for any other kind too: a file, or whatever an app on this Mac takes for itself.
 */
export function opensOutside(address: string): boolean {
  try {
    return ['https:', 'http:', 'mailto:'].includes(new URL(address).protocol);
  } catch {
    return false;
  }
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
