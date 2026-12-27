// The window that measures how fast the live page of a project loads. GritShip loads the page
// itself, so no other company gets the address. Nobody sees this window. It is drawn in memory
// alone (`offscreen`), and on Electron 45 the page then paints at the times at which it paints in
// Chrome. Without `offscreen` a view in a hidden window paints nothing, and the browser has no
// time to tell.
//
// The page is the code of strangers, so the window is shut in. It has no Node.js, no preload
// script, no cookie and no sign-in, and it gets no permission. The page can load what it loads for
// a visitor, from any host of the internet, and nothing from this Mac or from its network. It
// cannot do what a person would see or hear. A certificate that is
// wrong ends the load, and a server that asks for a password gets none: Electron does both when
// nobody listens for them, so there is no code for it here.
import {
  app,
  BaseWindow,
  net,
  session,
  WebContentsView,
  type Session,
  type WebContents,
} from 'electron';
import type { Journey, Visit, Destination } from '../shared/journey';
import { allowedRequest, publicPage } from './engine/journey';
import { PROBE, probeOf } from './engine/probe';
import type { Speed } from '../shared/speed';
import { openGate, type Gate } from './engine/check';
import {
  AFTER,
  faultsOf,
  inward,
  LIMIT,
  loadOf,
  LOOK,
  missed,
  pageOf,
  READ,
  reasonOf,
  step,
  type Page,
} from './engine/speed';

/** src/shared/speed.ts names this size too, and so does the request of Radar in engine/pagespeed.ts. */
const SIZE = { width: 1280, height: 800 };

/** In memory alone, for the name does not begin with `persist:`. */
const PARTITION = 'speed';

/** The world of the script that reads the numbers. The page is in world 0. */
const WORLD = 1;

/**
 * Goes with the answer that brings the page. It lets the page do what it does, except to open a
 * window or a dialog, and it holds for each frame inside the page too. It is there for `print`:
 * that opens the dialog of macOS on the screen, also from here, and no setting of Electron
 * stops it.
 */
const SANDBOX = 'sandbox allow-forms allow-same-origin allow-scripts';

/** Chromium has this number for a load that was given up, also by the page itself. */
const GIVEN_UP = -3;

const FAILED: Speed = { ok: false, why: 'failed' };

/** The session of the window. There is one for all pages: Electron keeps each until it quits. */
function shutIn({ hosts, url: start }: Page, checking: boolean): Session {
  const own = session.fromPartition(checking ? 'journey' : PARTITION);
  // For each request, and each step of one that a server sends on. Chromium keeps the address that
  // is looked up here for a moment, and so it takes no longer to find the host.
  const find = async (host: string) =>
    (await own.resolveHost(host)).endpoints.map(({ address }) => address);
  const proxied = async (url: string) => (await own.resolveProxy(url)) !== 'DIRECT';
  let budget = 150;
  own.webRequest.onBeforeRequest((details, answer) => {
    const { url } = details;
    if (checking) {
      if (--budget < 0 || !allowedRequest(start, details)) return answer({ cancel: true });
      void inward(
        url,
        [],
        async (host) => {
          const addresses = await find(host);
          if (!addresses.length) throw new Error('No addresses');
          return addresses;
        },
        async () => false,
      ).then((cancel) => answer({ cancel }));
      return;
    }
    void inward(url, hosts, find, proxied).then((cancel) => answer({ cancel }));
  });
  own.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  own.setPermissionCheckHandler(() => false);
  // Without a listener a download asks the user where to put the file.
  own.removeAllListeners('will-download');
  own.on('will-download', (event) => event.preventDefault());
  const pages = { urls: ['<all_urls>'], ...(!checking && { types: ['mainFrame' as const] }) };
  // A page can have the browser fetch the next one ahead of time. That one is no part of the load
  // of this page, and it would come without SANDBOX. So it is not fetched.
  own.webRequest.onBeforeSendHeaders(pages, ({ requestHeaders }, answer) => {
    if (checking)
      for (const key of Object.keys(requestHeaders))
        if (/^(cookie|authorization|referer)$/i.test(key)) delete requestHeaders[key];
    answer({
      requestHeaders,
      cancel: Object.keys(requestHeaders).some((name) => /^sec-purpose$/i.test(name)),
    });
  });
  own.webRequest.onHeadersReceived(pages, ({ responseHeaders }, answer) => {
    const headers = { ...responseHeaders };
    if (checking)
      for (const key of Object.keys(headers)) if (/^set-cookie$/i.test(key)) delete headers[key];
    // Beside the policy of the site, which stays as it is.
    const name =
      Object.keys(headers).find((one) => one.toLowerCase() === 'content-security-policy') ??
      'Content-Security-Policy';
    headers[name] = [
      ...(headers[name] ?? []),
      checking
        ? "sandbox allow-same-origin allow-scripts; form-action 'none'; connect-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'self'"
        : SANDBOX,
    ];
    answer({ responseHeaders: headers });
  });
  return own;
}

/**
 * Has the window connect through a gate that looks at each address when it is called. `inward` sees
 * requests alone, and a page can also connect with WebTransport or with a call over TCP. The site
 * itself needs no gate, and its times stay those of a visitor. Null on a Mac that has a proxy: the
 * window has to go through that one.
 */
async function guard(own: Session, { url, hosts }: Page): Promise<Gate | null> {
  await own.setProxy({ mode: 'system' });
  if ((await own.resolveProxy(url)) !== 'DIRECT') return null;
  const gate = await openGate([], { any: true, says: true });
  await own.setProxy({
    // Plain http is a request always. The gate passes on https alone.
    proxyRules: `https=127.0.0.1:${gate.port}`,
    // Without the first word Chromium calls this Mac past each proxy.
    proxyBypassRules: ['<-loopback>', ...hosts].join(';'),
  });
  // The gate asks for its word, so that no other program of this Mac gets through it. Chromium
  // keeps the word once it was said. A page would lose what it asks for before that: for some
  // files, such as its manifest, Chromium asks nobody for a word. No computer has this name.
  await new Promise<void>((resolve) => {
    const first = net.request({ url: 'https://gate.invalid/', session: own });
    first.on('login', (_asker, answer) => answer('x', gate.pass));
    first.on('response', () => resolve());
    first.on('error', () => resolve());
    first.end();
  });
  return gate;
}

/** Forgets all that a page left, so that the next load finds nothing and is as slow as a first. */
async function empty(own: Session): Promise<void> {
  await own.clearData();
  await own.closeAllConnections();
  await own.clearHostResolverCache();
}

/** Loads a page in a window that is ready for it, and reads the numbers when it is done. */
async function visit(page: Page, contents: WebContents, own: Session): Promise<Speed> {
  let requests = 0;
  own.webRequest.onSendHeaders(() => {
    requests += 1;
  });
  let missing = 0;
  own.webRequest.onCompleted((answer) => {
    if (missed(answer, page.hosts)) missing += 1;
  });

  // The page itself is not told how many bytes came from another site. Only the debugger knows.
  // Its messages hold more than that, and nothing else is taken from them.
  const answers = new Map<string, number>();
  const count = (part?: string) => {
    const ask = (method: string, params: object) =>
      contents.debugger.sendCommand(method, params, part);
    return Promise.all([
      ask('Network.enable', { maxTotalBufferSize: 0, maxResourceBufferSize: 0 }),
      // The frames of other sites and the workers are parts of their own.
      ask('Target.setAutoAttach', {
        autoAttach: true,
        waitForDebuggerOnStart: false,
        flatten: true,
      }),
    ]);
  };
  contents.debugger.on('message', (_event, method, params) => {
    const { requestId: id, encodedDataLength: size } = params;
    if (method === 'Network.requestWillBeSent') answers.set(id, answers.get(id) ?? 0);
    // An answer that does not end, or that the page gives up, has only this.
    if (method === 'Network.dataReceived') answers.set(id, (answers.get(id) ?? 0) + size);
    // The whole answer, with its headers. For a page and a frame this alone has a size.
    if (method === 'Network.loadingFinished') answers.set(id, size);
    // A part can be gone again before it is counted.
    if (method === 'Target.attachedToTarget') void count(params.sessionId).catch(() => {});
  });
  // The debugger answers only when the window has a page, and it has to listen before the first
  // request goes out.
  await contents.loadURL('about:blank');
  contents.debugger.attach('1.3');
  await count();
  // A page can have a worker answer in place of the server. The page would come without SANDBOX.
  await contents.debugger.sendCommand('Network.setBypassServiceWorker', { bypass: true });

  return new Promise((resolve) => {
    // A script or a meta tag can send the browser on to a second page of the site. The numbers
    // are those of the last page then, and what was loaded for the one before does not count.
    let there = false;
    let before = { requests: 0, missing: 0, answers: [] as string[] };
    let next = before;
    let timer: NodeJS.Timeout;

    // The window is destroyed next, and Electron must not be in an event of that window then.
    const end = (speed: Speed) => setImmediate(resolve, speed);
    const read = async () => {
      const ask = (code: string): Promise<unknown> =>
        contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]);
      const said = await ask(READ);
      // Without this the times still count.
      const seen = await ask(LOOK).catch(() => null);
      for (const id of before.answers) answers.delete(id);
      const bytes = [...answers.values()].reduce((sum, size) => sum + size, 0);
      const load = loadOf(said, requests - before.requests, bytes);
      const faults = faultsOf(seen, missing - before.missing);
      end(load ? { ok: true, load: { ...load, ...(faults && { faults }) } } : FAILED);
    };

    contents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
      if (isMainFrame && !isSameDocument) {
        next = { requests, missing, answers: [...answers.keys()] };
      }
    });
    contents.on('did-navigate', (_event, _url, status) => {
      clearTimeout(timer);
      there = true;
      before = next;
      if (status >= 400) end({ ok: false, why: 'status', status });
    });
    contents.on('did-finish-load', () => {
      clearTimeout(timer);
      timer = setTimeout(() => void read().catch(() => end(FAILED)), AFTER);
    });

    const follow = (event: { url: string; preventDefault: () => void }) => {
      const to = step(event.url, page.hosts);
      if (to !== 'stay') event.preventDefault();
      if (to === 'leave') end({ ok: false, why: 'left' });
    };
    contents.on('will-navigate', follow);
    contents.on('will-redirect', (event) => {
      if (event.isMainFrame) follow(event);
    });

    const fail = (code: unknown) => {
      // The page is there, and gave up only a step to somewhere else.
      if (code === GIVEN_UP && there) return;
      end({ ok: false, why: reasonOf(code) });
    };
    contents.on('did-fail-load', (_event, code, _text, _url, isMainFrame) => {
      if (isMainFrame) fail(code);
    });
    contents.on('render-process-gone', () => end(FAILED));
    contents.on('destroyed', () => end(FAILED));
    contents.loadURL(page.url).catch((error: { errno?: unknown }) => fail(error.errno));
  });
}

/**
 * Measures one page in a window of its own. The window is gone when this has an answer. macOS can
 * still list an empty shell of it, of 2 KB, until the next window opens. That is so for each window
 * that never showed, and the shells do not add up, however many pages are measured.
 */
async function once<T>(
  url: string,
  inspect: (page: Page, contents: WebContents, own: Session) => Promise<T>,
  failed: T,
  late: T,
  checking = false,
): Promise<T> {
  const page = pageOf(url);
  if (!page) return failed;
  const own = shutIn(page, checking);
  if (checking) await empty(own);
  const gate = await guard(own, page);
  // Not a BrowserWindow: src/main/index.ts takes each of those for the window of the app. It would
  // show this one, and would keep the icon in the Dock for it.
  const window = new BaseWindow({ ...SIZE, show: false, frame: false });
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
      // As in the browser of a visitor. It also keeps a page from speaking: the voice of macOS
      // does not stop when the window is mute.
      autoplayPolicy: 'document-user-activation-required',
    },
  });
  const contents = view.webContents;
  window.contentView.addChildView(view);
  view.setBounds({ x: 0, y: 0, ...SIZE });
  contents.setAudioMuted(true);
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Without a listener Electron hands over the first certificate in the keychain that fits.
  contents.on('select-client-certificate', (event, _url, _list, answer) => {
    event.preventDefault();
    // Without a certificate the load goes on as it does for most visitors. The types of Electron
    // do not know this answer here. Those of the same event of `app` do.
    (answer as () => void)();
  });
  // No calls. To set one up a page looks for other machines in the network of the Mac, and macOS
  // asks the user before an app may do that.
  contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');

  let timer: NodeJS.Timeout | undefined;
  let quit = () => {};
  const over = new Promise<T>((resolve) => {
    timer = setTimeout(resolve, checking ? 15000 : LIMIT, late);
    quit = () => resolve(failed);
    app.once('before-quit', quit);
  });
  try {
    return await Promise.race([over, inspect(page, contents, own)]);
  } finally {
    clearTimeout(timer);
    app.off('before-quit', quit);
    // A page can close its window by itself, and then these are gone already.
    if (!contents.isDestroyed()) contents.close();
    if (!window.isDestroyed()) window.destroy();
    // They count for the page that is gone.
    own.webRequest.onSendHeaders(null);
    own.webRequest.onCompleted(null);
    await empty(own);
    gate?.close();
  }
}

let last: Promise<unknown> = Promise.resolve();

/**
 * Measures how fast a page loads. It never throws. Only one page is measured at a time, because
 * two would slow each other down: a second call waits until the first is done, and its 30
 * seconds begin then.
 */
export function measure(url: string): Promise<Speed> {
  const speed = last
    .then(() => once<Speed>(url, visit, FAILED, { ok: false, why: 'late' }))
    .catch(() => FAILED);
  last = speed;
  return speed;
}

type ReadPage = { visit: Visit; route?: Destination; slash?: boolean };
const unavailable: ReadPage = { visit: { ok: false, why: 'unavailable' } };
const blocked: ReadPage = { visit: { ok: false, why: 'blocked' } };

async function inspect({ url }: Page, contents: WebContents): Promise<ReadPage> {
  let status = 0;
  contents.on('did-navigate', (_event, _url, code) => {
    status = code;
  });
  contents.on('will-navigate', (event) => event.preventDefault());
  const here = () =>
    allowedRequest(url, { url: contents.getURL(), method: 'GET', resourceType: 'mainFrame' });
  const read = async (width: number) =>
    probeOf(
      await contents.executeJavaScriptInIsolatedWorld(WORLD, [
        { code: 'window.innerWidth === ' + width + ' && ' + PROBE },
      ]),
    );
  try {
    await contents.loadURL(url);
  } catch (error) {
    if ((error as { errno?: number }).errno === -20) return blocked;
    if (status < 400) return { visit: { ok: false, why: 'network' } };
  }
  if (status >= 400 && status <= 599) return { visit: { ok: false, why: 'status', status } };
  if (status < 200 || status >= 300 || !here()) return blocked;
  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  // Offscreen views can retain their original viewport after a native resize.
  contents.debugger.attach('1.3');
  const resize = (width: number, height: number) =>
    contents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
  await resize(SIZE.width, SIZE.height);
  await wait(750);
  const desktop = await read(SIZE.width);
  await resize(390, 844);
  await wait(300);
  const mobile = await read(390);
  if (!here() || !desktop || !mobile) return unavailable;
  const { page, ...destination } = desktop;
  return { visit: { ok: true, desktop: page, mobile: mobile.page }, ...destination };
}

export function browse(url: string): Promise<Journey> {
  const check = (to: string) =>
    once<ReadPage>(to, inspect, unavailable, { visit: { ok: false, why: 'timeout' } }, true).catch(
      () => unavailable,
    );
  const trip = last.then(async (): Promise<Journey> => {
    if (!publicPage(url)) return { home: blocked.visit };
    const { visit: home, route, slash } = await check(url);
    if (!home.ok || !route || new URL(url).pathname.replace(/\/$/, '') === '/' + route)
      return { home };
    const to = new URL('/' + route + (slash ? '/' : ''), url);
    return { home, next: { route, visit: (await check(to.href)).visit } };
  });
  last = trip;
  return trip;
}
