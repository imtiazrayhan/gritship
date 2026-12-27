import { createRequire } from 'node:module';
import { expect, it } from 'vitest';
import { routes } from '../../shared/journey';
import { PROBE, probeOf } from './probe';

const page = { blank: false, overflow: false, unnamed: 0, unreachable: 0, fields: 0, forms: 0 };

it('rebuilds the page and accepts only known destinations', () => {
  expect(probeOf({ page })).toEqual({ page });
  expect(probeOf({ page })?.page).not.toBe(page);
  for (const route of routes) {
    for (const extra of [{}, { slash: false }, { slash: true }]) {
      const result = { page, route, ...extra };
      expect(probeOf(result)).toEqual(result);
    }
  }
});

it('refuses malformed, excessive or additional data', () => {
  const inherited = Object.assign(Object.create({ blank: false }), { ...page, extra: true });
  delete inherited.blank;
  expect(probeOf({ page: inherited })).toBeNull();
  for (const value of [
    null,
    [],
    {},
    { page: null },
    { page, slash: true },
    { page, route: '/signup' },
    { page, route: 'signup', slash: 1 },
    { page, href: 'private' },
    { page: { ...page, text: 'private' } },
  ])
    expect(probeOf(value)).toBeNull();
  for (const key of Object.keys(page)) {
    for (const bad of [undefined, '1', -1, 1.5, NaN, Infinity, 1001])
      expect(probeOf({ page: { ...page, [key]: bad } })).toBeNull();
  }
});

// NODE_PATH can point at an existing Playwright installation outside the app.
const local = createRequire(import.meta.url);
function hasPlaywright() {
  try {
    local.resolve('playwright');
    return true;
  } catch {
    return false;
  }
}
it.skipIf(!hasPlaywright())(
  'reads only rendered signals in an isolated Chromium world',
  async () => {
    const browser = await local('playwright').chromium.launch();
    try {
      const tab = await browser.newPage();
      const session = await tab.context().newCDPSession(tab);
      const read = async (html: string) => {
        await tab.route(
          '**/*',
          (route: { fulfill(options: object): Promise<void> }) =>
            route.fulfill({ contentType: 'text/html', body: '<!doctype html>' + html }),
          { times: 1 },
        );
        await tab.goto('https://fixture.test/');
        const { frameTree } = await session.send('Page.getFrameTree');
        const { executionContextId } = await session.send('Page.createIsolatedWorld', {
          frameId: frameTree.frame.id,
        });
        const { result, exceptionDetails } = await session.send('Runtime.evaluate', {
          expression: PROBE,
          contextId: executionContextId,
          returnByValue: true,
        });
        expect(exceptionDetails).toBeUndefined();
        expect(probeOf(result.value)).toEqual(result.value);
        return result.value;
      };
      expect(
        await read(`<style>button{width:0;padding:0;border:0}</style><button></button>
      <div hidden>private<form><input></form></div><div style="opacity:0"><input>secret</div>
      <div style="visibility:hidden">hidden</div><script>void 0</script>`),
      ).toEqual({ page: { ...page, blank: true } });
      expect(await read('<div style="display:contents">Text</div>')).toEqual({ page });
      expect(await read('<p>Private text</p>')).toEqual({ page });
      expect(
        await read(`<form style="width:2000px" onsubmit="document.title='submitted'">
      <label>Name<input value="secret"></label><textarea tabindex="-1">secret</textarea>
      <select aria-label="City"><option>secret</option></select><input type=hidden>
      <button onfocus="document.title='focused'" onclick="document.title='clicked'"></button>
      <button disabled></button><span role=button aria-labelledby="label"> </span>
      <span id=label>Help</span></form>`),
      ).toEqual({
        page: { ...page, overflow: true, unnamed: 2, unreachable: 2, fields: 3, forms: 1 },
      });
      expect(await tab.title()).toBe('');
      expect(
        await read(`<a href="/login">Login</a><a hidden href="/signup">Join</a>
      <a href="https://fixture.test/docs/">Docs</a><a href="/pricing/">Plans</a>`),
      ).toEqual({ page, route: 'pricing', slash: true });
      expect(await read('<a href="https://fixture.test/signup">Join</a>')).toEqual({
        page,
        route: 'signup',
        slash: false,
      });
      expect(
        await read(`<a download href="/signup">File</a><a target="" href="/signup">Join</a>
      ${['/signup?', '/signup#', '/signup/?secret', '/signup#secret', '/signup/more', '/x/../signup', '/signup//', '//other.test/signup', 'https://user@fixture.test/signup', 'javascript:void(0)', '/Signup', '/other'].map((href) => `<a href="${href}">Link</a>`).join('')}`),
      ).toEqual({ page });
      expect(await read('<base href="https://other.test/"><a href="/signup">Join</a>')).toEqual({
        page,
      });
      expect(await read('<input tabindex="-1">'.repeat(1002))).toEqual({
        page: { ...page, fields: 1000, unnamed: 1000, unreachable: 1000 },
      });
    } finally {
      await browser.close();
    }
  },
);
