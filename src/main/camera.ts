// The window that draws a page of a built website for the pictures of a change. Nobody sees it: it
// is drawn in memory alone, like the one of speed.ts, which says why.
//
// The page is the code of strangers and of an AI, so the window is shut in. It has no Node.js, no
// preload script, no cookie and no permission. It has no internet either: it gets the files of the
// one folder that it draws, and every other request ends here. So no visit is counted anywhere, no
// form is sent, and nothing in the network of the user can be asked. No server runs for it.
import { app, BaseWindow, nativeImage, protocol, session, WebContentsView } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { replay } from './engine/workflow';
import type { Workflow } from '../shared/workflow';
import type { Box, Camera, Shot } from './engine/pictures';

const WIDTH = 1280;
const HEIGHT = 800;
/** Of a longer page the rest is not drawn. */
const MOST = 6000;
/** The most pictures that wait for a page to stand still. */
const STILL = 6;
/** So long may one page take. */
const LIMIT = 20_000;

const SCHEME = 'gritship-site';
const HOME = `${SCHEME}://site`;
/** In memory alone, for the name does not begin with `persist:`. */
const PARTITION = 'pictures';
/** The world of the scripts of GritShip. The page is in world 0. */
const WORLD = 1;

// A page of an own scheme can load its modules and its fonts only when Electron knows it as a
// normal one, and that has to be said before the app is ready.
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

/**
 * Goes with each file. The first part keeps a page from opening a window or the dialog for a printer
 * on the screen. The second one is for WebTransport, which no `webRequest` of Electron sees.
 */
const POLICY = `sandbox allow-forms allow-same-origin allow-scripts; connect-src ${SCHEME}: data: blob:`;

/**
 * A door that leads nowhere, also for the addresses of this Mac. A call over TCP is no request
 * either, and it goes where the proxy of its session is. The files of the page need no proxy.
 */
const NOWHERE = { proxyRules: 'http://127.0.0.1:1', proxyBypassRules: '<-loopback>' };

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
};

/** The file of a website that an address of it names, or null. */
async function fileAt(site: string, url: string): Promise<{ file: string; data: Buffer } | null> {
  let name: string;
  try {
    name = path.join(site, decodeURIComponent(new URL(url).pathname));
  } catch {
    return null;
  }
  for (const file of [name, `${name.replace(/\/$/, '')}.html`, path.join(name, 'index.html')]) {
    // An address can hold a `..` that nobody sees before it is decoded.
    if (!file.startsWith(site + path.sep)) continue;
    const data = await fs.promises.readFile(file).catch(() => null);
    if (data) return { file, data };
  }
  return null;
}

/**
 * Waits until the page shows all that it will: its fonts, its pictures and what a script draws.
 * Then each movement stands at its end, so that two pictures of the same page are the same.
 */
const SETTLED = `Promise.race([
  new Promise((done) => setTimeout(done, 5000)),
  (async () => {
    await new Promise((done) => setTimeout(done, 300));
    // A picture that waits until somebody scrolls to it would come at any time, or never.
    for (const one of document.images) one.loading = 'eager';
    await document.fonts.ready;
    // This waits for the file, and until it is drawn. It fails for a picture that is not there.
    await Promise.all([...document.images].map((one) => one.decode().catch(() => {})));
    await new Promise((done) => setTimeout(done, 300));
  })(),
]).then(() => {
  for (const one of document.getAnimations()) {
    try { one.finish(); } catch { one.pause(); one.currentTime = 0; }
  }
})`;

/** Where the page draws pictures, also those that stand behind something. */
const IMAGES = `[...document.querySelectorAll('*')].slice(0, 20000)
  .filter((one) => /^(img|image|video|canvas)$/i.test(one.localName) ||
    ['', '::before', '::after'].some((part) =>
      /url\\(/.test(getComputedStyle(one, part || null).backgroundImage)))
  .slice(0, 2000)
  .map((one) => one.getBoundingClientRect())
  .map(({ left, top, right, bottom }) => [left, top, right, bottom])`;

/** The page answers this, so it is read like any text of a stranger. */
const boxesOf = (said: unknown): Box[] =>
  (Array.isArray(said) ? (said as unknown[]) : []).flatMap((one) => {
    const [left, top, right, bottom] = (Array.isArray(one) ? one : []).map(Number);
    const all = [left, top, right, bottom].every((n) => Number.isFinite(n));
    if (!all) return [];
    return [{ left: left ?? 0, top: top ?? 0, right: right ?? 0, bottom: bottom ?? 0 }];
  });

async function once(site: string, page: string): Promise<Shot | null>;
async function once(site: string, page: string, flow: Workflow): Promise<number | null>;
async function once(site: string, page: string, flow?: Workflow): Promise<Shot | number | null> {
  const own = session.fromPartition(PARTITION);
  // Chromium's general browsing-data cleanup can leave local storage for a custom
  // scheme. Require a clean origin before showing a different build to this session.
  await own.clearStorageData({ origin: HOME });
  let bare = false;
  let away = false;
  if (own.protocol.isProtocolHandled(SCHEME)) own.protocol.unhandle(SCHEME);
  own.protocol.handle(SCHEME, async ({ url }) => {
    const found = await fileAt(site, url);
    if (!found) return new Response(null, { status: 404 });
    const type = TYPES[path.extname(found.file).toLowerCase()] ?? 'application/octet-stream';
    return new Response(new Uint8Array(found.data), {
      headers: {
        'content-type': type,
        'cache-control': 'no-store',
        'content-security-policy': POLICY,
      },
    });
  });
  await own.setProxy(NOWHERE);
  own.webRequest.onBeforeRequest(({ url, resourceType }, answer) => {
    const inside = url.startsWith(`${HOME}/`) || /^(?:data|blob|about):/.test(url);
    if (!inside && ['stylesheet', 'image', 'font', 'media'].includes(resourceType)) away = true;
    answer({ cancel: !inside });
  });
  own.webRequest.onCompleted(({ statusCode, resourceType }) => {
    if (statusCode === 404 && resourceType === 'stylesheet') bare = true;
  });
  own.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  own.setPermissionCheckHandler(() => false);
  // Without a listener a download asks the user where to put the file.
  own.removeAllListeners('will-download');
  own.on('will-download', (event) => event.preventDefault());

  // Not a BrowserWindow, which src/main/index.ts would take for the window of the app.
  const window = new BaseWindow({ width: WIDTH, height: HEIGHT, show: false, frame: false });
  const view = new WebContentsView({
    webPreferences: {
      session: own,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      offscreen: true,
      focusOnNavigation: false,
      disableDialogs: true,
      autoplayPolicy: 'document-user-activation-required',
    },
  });
  const contents = view.webContents;
  window.contentView.addChildView(view);
  view.setBounds({ x: 0, y: 0, width: WIDTH, height: HEIGHT });
  contents.setAudioMuted(true);
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // A call over UDP would not go through the proxy.
  contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');

  const draw = async (): Promise<Shot | number | null> => {
    const ask = (code: string): Promise<unknown> =>
      contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]);
    // The debugger answers only when the window has a page.
    await contents.loadURL('about:blank');
    contents.debugger.attach('1.3');
    await contents.debugger.sendCommand('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-reduced-motion', value: 'reduce' },
        { name: 'prefers-color-scheme', value: 'light' },
      ],
    });
    let status = 0;
    contents.once('did-navigate', (_event, _url, code) => (status = code));
    // The page that is drawn is the one that was asked for, and not where a script sends it.
    const stay = (event: { preventDefault: () => void }) => event.preventDefault();
    contents.on('will-navigate', stay);
    await contents.loadURL(HOME + encodeURI(page));
    if (status !== 200) return null;
    if (flow) {
      const step = await ask(replay(flow));
      return typeof step === 'number' ? step : null;
    }
    // At the height of the whole page, what loads or appears on the way down is there too.
    const long = Number(await ask('document.documentElement.scrollHeight'));
    const height = Math.min(MOST, Math.max(HEIGHT, Number.isFinite(long) ? Math.ceil(long) : 0));
    await contents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
      ...{ width: WIDTH, height, deviceScaleFactor: 1, mobile: false },
    });
    await ask(SETTLED);
    const shoot = async () => {
      const { data } = (await contents.debugger.sendCommand('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: WIDTH, height, scale: 1 },
      })) as { data: string };
      return data;
    };
    // The page stands still when two in a row are the same. One that was still at work would
    // differ from the next picture of the same page, and nobody changed anything there.
    let data = await shoot();
    for (let n = 0; n < STILL; n += 1) {
      const next = await shoot();
      if (next === data) break;
      data = next;
    }
    const image = nativeImage.createFromBuffer(Buffer.from(data, 'base64'));
    const size = image.getSize();
    return { pixels: image.toBitmap(), ...size, images: boxesOf(await ask(IMAGES)), bare, away };
  };

  let timer: NodeJS.Timeout | undefined;
  let quit = () => {};
  const over = new Promise<null>((resolve) => {
    timer = setTimeout(resolve, LIMIT, null);
    quit = () => resolve(null);
    app.once('before-quit', quit);
  });
  try {
    return await Promise.race([over, draw().catch(() => null)]);
  } finally {
    clearTimeout(timer);
    app.off('before-quit', quit);
    if (!contents.isDestroyed()) contents.close();
    if (!window.isDestroyed()) window.destroy();
    // The next page finds nothing that this one kept.
    await own.clearData().catch(() => {});
  }
}

let last: Promise<unknown> = Promise.resolve();

/** Draws one page at a time: all of them share the one session, which knows one folder. */
export const camera: Camera = {
  run: (site, flow) => {
    const run = last.then(() => once(site, flow.page, flow)).catch(() => null);
    last = run;
    return run;
  },
  take: (site, page) => {
    const shot = last.then(() => once(site, page)).catch(() => null);
    last = shot;
    return shot;
  },
  jpeg: (pixels, width, height) =>
    nativeImage.createFromBitmap(pixels, { width, height }).toJPEG(82),
};
