// What can be tested of the speed of a page without a window. The window needs a real Electron.
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  faultsOf,
  inward,
  loadOf,
  LOOK,
  measuredOf,
  missed,
  pageOf,
  READ,
  reasonOf,
  step,
} from './speed';

describe('the page that is measured', () => {
  it('is on the host of the address, with and without www', () => {
    expect(pageOf('https://www.thing.example/app')).toEqual({
      url: 'https://www.thing.example/app',
      hosts: ['thing.example', 'www.thing.example'],
    });
    expect(pageOf('http://thing.example')).toEqual({
      url: 'http://thing.example/',
      hosts: ['thing.example', 'www.thing.example'],
    });
  });

  it('is no other thing than a page on the web', () => {
    for (const url of [
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/html,hello',
      'https://user:password@thing.example/',
      'http://127.0.0.1:3000/',
      'http://localhost/',
      'https://github.com/owner/thing',
      '',
      null,
      { url: 'https://thing.example/' },
    ]) {
      expect(pageOf(url)).toBeNull();
    }
  });
});

describe('a step of the window to another address', () => {
  const hosts = ['thing.example', 'www.thing.example'];

  it('stays on the site', () => {
    expect(step('https://thing.example/en', hosts)).toBe('stay');
    expect(step('https://WWW.thing.example/', hosts)).toBe('stay');
    expect(step('http://thing.example:8080/', hosts)).toBe('stay');
  });

  it('leaves it for every other host, also for one with a similar name', () => {
    for (const url of [
      'https://other.example/',
      'https://app.thing.example/',
      'https://thing.example.other.example/',
      'https://nothing.example/',
      'https://thing.example@other.example/',
    ]) {
      expect(step(url, hosts)).toBe('leave');
    }
  });

  it('is not taken when it leads to another app or to no page', () => {
    for (const url of [
      'mailto:someone@thing.example',
      'tel:123',
      'file:///etc/passwd',
      'about:blank',
      'blob:https://thing.example/1',
      'thing://thing.example/',
      'no address',
    ]) {
      expect(step(url, hosts)).toBe('skip');
    }
  });
});

describe('a request of the page', () => {
  const hosts = ['thing.example', 'www.thing.example'];
  /** Stands in for the look-up of a name. */
  const names: Record<string, string[]> = {
    'cdn.example': ['1.1.1.1', '2606:4700::1111'],
    'rebind.example': ['127.0.0.1'],
    'both.example': ['1.1.1.1', 'fd00::1'],
    'router.example': ['192.168.1.1'],
    'thing.example': ['10.0.0.5'],
  };
  const asked: string[] = [];
  const find = (host: string) => {
    asked.push(host);
    const found = names[host];
    return found ? Promise.resolve(found) : Promise.reject(new Error('no such name'));
  };
  const goes = (url: string, proxied: () => Promise<boolean> = () => Promise.resolve(false)) =>
    inward(url, hosts, find, proxied);

  it('does not go to this Mac or into its network, whatever it is for', async () => {
    for (const url of [
      'http://127.0.0.1/',
      'http://127.0.0.1:3000/x.png',
      'http://2130706433/',
      'https://[::1]:8080/',
      'http://[::ffff:192.168.1.1]/',
      'http://169.254.169.254/latest/meta-data/',
      'http://localhost:3000/',
      'http://LOCALHOST./',
      'http://printer.local/',
      'ws://localhost:9222/',
      'wss://10.0.0.1/',
      // A name that leads there, also when it leads to the internet too.
      'https://rebind.example/',
      'https://router.example/admin',
      'https://both.example/',
      'no address',
    ]) {
      expect(await goes(url), url).toBe(true);
    }
    // No name is looked up that is never on the internet: macOS could ask the user about that.
    expect(asked).toEqual(['rebind.example', 'router.example', 'both.example']);
  });

  it('does not go to a name without an address, unless a proxy can know it', async () => {
    // The browser would ask once more, and can get an address of this Mac then.
    expect(await goes('https://nobody.example/')).toBe(true);
    expect(await goes('https://nobody.example/', () => Promise.resolve(true))).toBe(false);
    expect(await goes('https://nobody.example/', () => Promise.reject(new Error('no')))).toBe(true);
  });

  it('goes to the internet, and to the site that the owner named wherever that is', async () => {
    for (const url of [
      'https://cdn.example/x.js',
      'http://1.1.1.1/',
      'https://thing.example/',
      'https://www.thing.example/x.png',
      // Nothing goes out for these.
      'data:image/png;base64,AAAA',
      'blob:https://thing.example/1',
      'about:blank',
    ]) {
      expect(await goes(url), url).toBe(false);
    }
  });
});

describe('the reason why a load failed', () => {
  it('is the network when there was no connection', () => {
    // No network, a name that nobody knows, and a server that takes no connection.
    for (const code of [-106, -105, -102]) expect(reasonOf(code)).toBe('offline');
  });

  it('is the certificate for each number that Chromium has for one', () => {
    // The wrong name, a date that is over, an unknown issuer, and one that was taken back.
    for (const code of [-200, -201, -202, -206]) expect(reasonOf(code)).toBe('certificate');
  });

  it('is nothing in particular for all else', () => {
    // Given up, an empty answer, and what is no number of Chromium.
    for (const code of [-3, -324, -300, -199, 0, '-105', undefined]) {
      expect(reasonOf(code)).toBe('failed');
    }
  });
});

/** What the page says, with one part changed. */
const said = (part: object = {}) => ({
  firstByte: 120.4,
  firstPaint: 300,
  largestPaint: 900.6,
  loaded: 1500,
  shift: 0.12345,
  ...part,
});

describe('the numbers of a load', () => {
  it('are rounded, and nothing else that the page says is taken over', () => {
    expect(loadOf(said({ title: 'Buy now' }), 12, 34567)).toEqual({
      firstByte: 120,
      firstPaint: 300,
      largestPaint: 901,
      loaded: 1500,
      shift: 0.123,
      requests: 12,
      bytes: 34567,
    });
  });

  it('have no paint when the page showed nothing', () => {
    const load = loadOf(said({ firstPaint: null, largestPaint: null, shift: 0 }), 1, 0);

    expect(load).toMatchObject({ firstPaint: null, largestPaint: null, shift: 0 });
  });

  it('are not believed when one of them cannot be true', () => {
    expect(loadOf(said(), 1, 1)).not.toBeNull();
    const wrong = [NaN, Infinity, -1, 1e12, '100', undefined, {}, [100]];
    for (const name of ['firstByte', 'firstPaint', 'largestPaint', 'loaded', 'shift']) {
      for (const value of wrong) {
        expect(loadOf(said({ [name]: value }), 1, 1), `${name}: ${String(value)}`).toBeNull();
      }
    }
    for (const value of wrong) {
      expect(loadOf(said(), value, 1)).toBeNull();
      expect(loadOf(said(), 1, value)).toBeNull();
    }
    expect(loadOf(said(), 0, 1)).toBeNull();
    for (const value of [null, undefined, 'fast', 5]) expect(loadOf(value, 1, 1)).toBeNull();
  });

  // The browser says 0 for a time that it does not have.
  it('have no time of 0, and none that is longer than the measuring', () => {
    for (const name of ['firstByte', 'firstPaint', 'largestPaint', 'loaded']) {
      expect(loadOf(said({ [name]: 0 }), 1, 1)).toBeNull();
      expect(loadOf(said({ [name]: 30_001 }), 1, 1)).toBeNull();
    }
  });
});

describe('the script that reads the page', () => {
  /** Runs it beside a stand-in for what the browser kept of a load. */
  function readFrom(kept: Record<string, object[]>): unknown {
    class PerformanceObserver {
      found: object[] = [];
      observe({ type, buffered }: { type: string; buffered: boolean }) {
        if (buffered) this.found = kept[type] ?? [];
      }
      takeRecords = () => this.found;
    }
    const performance = {
      getEntriesByType: (type: string) => kept[type] ?? [],
      getEntriesByName: (name: string, type: string) =>
        (kept[type] ?? []).filter((one) => 'name' in one && one.name === name),
    };
    return vm.runInNewContext(READ, { performance, PerformanceObserver });
  }
  const navigation = [{ responseStart: 50, loadEventEnd: 700 }];

  it('takes the last of the largest paints and the worst burst of the shifts', () => {
    const read = readFrom({
      navigation,
      paint: [
        { name: 'first-paint', startTime: 90 },
        { name: 'first-contentful-paint', startTime: 100 },
      ],
      'largest-contentful-paint': [{ startTime: 100 }, { startTime: 2200 }],
      'layout-shift': [
        { value: 0.25, startTime: 100, hadRecentInput: false },
        { value: 0.5, startTime: 1000, hadRecentInput: false },
      ],
    });

    expect(loadOf(read, 3, 900)).toEqual({
      firstByte: 50,
      firstPaint: 100,
      largestPaint: 2200,
      loaded: 700,
      shift: 0.75,
      requests: 3,
      bytes: 900,
    });
  });

  it('counts the shifts as Google does for CLS', () => {
    const shiftOf = (...all: [startTime: number, value: number, hadRecentInput?: boolean][]) => {
      const shifts = all.map(([startTime, value, input = false]) => ({
        startTime,
        value,
        hadRecentInput: input,
      }));
      return loadOf(readFrom({ navigation, 'layout-shift': shifts }), 1, 0)?.shift;
    };

    expect(shiftOf()).toBe(0);
    // A second without a shift ends a burst, and the worst burst counts.
    expect(shiftOf([100, 0.1], [1099, 0.2], [2099, 0.25])).toBe(0.3);
    expect(shiftOf([100, 0.1], [1100, 0.2], [2100, 0.1])).toBe(0.2);
    // No burst is longer than 5 seconds.
    const steady = Array.from({ length: 12 }, (_, n): [number, number] => [n * 500, 0.01]);
    expect(shiftOf(...steady)).toBe(0.1);
    // The page may move right after the visitor pressed something.
    expect(shiftOf([100, 0.1], [200, 0.5, true])).toBe(0.1);
  });

  it('says that there was no paint', () => {
    // A page can give a mark of its own the name of a paint.
    const mark = [{ name: 'first-contentful-paint', startTime: 1 }];

    expect(loadOf(readFrom({ navigation, mark }), 1, 0)).toMatchObject({
      firstPaint: null,
      largestPaint: null,
      shift: 0,
    });
  });
});

describe('the look at the pictures of a page', () => {
  /** A stand-in for a picture of the page. `css` is what the page says of it. */
  const picture = (css: Record<string, string> = {}, more: object = {}) => ({
    checkVisibility: () => true,
    currentSrc: 'https://thing.example/a.png',
    complete: true,
    naturalWidth: 100,
    computedStyleMap: () =>
      new Map(
        Object.entries({ height: 'auto', 'aspect-ratio': 'auto', position: 'static', ...css }),
      ),
    ...more,
  });
  function lookAt(pictures: object[], largest: object | null = null): unknown {
    class Document {
      querySelectorAll = () => 'a part of the page that has the name of the function';
    }
    Object.assign(Document.prototype, {
      querySelectorAll: (what: string) => (what === 'img' ? pictures : []),
    });
    class PerformanceObserver {
      observe = () => {};
      takeRecords = () => (largest ? [{ element: null }, { element: largest }] : []);
    }
    return vm.runInNewContext(LOOK, { Document, document: new Document(), PerformanceObserver });
  }

  it('counts those without a height until they come, and those that never come', () => {
    const seen = lookAt([
      picture(),
      picture({ position: 'relative' }),
      picture({ height: '40px' }),
      picture({ 'aspect-ratio': 'auto 16 / 9' }),
      picture({ position: 'absolute' }),
      picture({}, { naturalWidth: 0 }),
      // Not shown, not asked for yet, and with no address.
      picture({}, { naturalWidth: 0, checkVisibility: () => false }),
      picture({ height: '1px' }, { naturalWidth: 0, complete: false }),
      picture({ height: '1px' }, { naturalWidth: 0, currentSrc: '' }),
    ]);

    expect(faultsOf(seen, 3)).toEqual({ lazy: false, unsized: 2, broken: 1, missing: 3 });
  });

  it('says whether the largest one is loaded late on purpose', () => {
    const lazy = (largest: object | null) => faultsOf(lookAt([], largest), 0)?.lazy;

    expect(lazy({ loading: 'lazy' })).toBe(true);
    expect(lazy({ loading: 'eager' })).toBe(false);
    // The largest part of the page is a text, or there is none.
    expect(lazy({})).toBe(false);
    expect(lazy(null)).toBe(false);
  });

  it('gives nothing that cannot be true, and no word of the page', () => {
    const good = { lazy: true, unsized: 1, broken: 0 };
    expect(faultsOf({ ...good, words: 'Buy now' }, 0)).toEqual({ ...good, missing: 0 });
    for (const seen of [
      null,
      'yes',
      {},
      { ...good, lazy: 'Buy now' },
      { ...good, unsized: '1' },
      { ...good, unsized: 1.5 },
      { ...good, broken: -1 },
      { ...good, broken: 1e9 },
      { ...good, broken: NaN },
    ]) {
      expect(faultsOf(seen, 0), JSON.stringify(seen)).toBeNull();
    }
    expect(faultsOf(good, NaN)).toBeNull();
  });
});

describe('a part of the page that is not there', () => {
  const hosts = ['thing.example', 'www.thing.example'];
  const part = (more: object = {}) =>
    missed(
      { url: 'https://thing.example/a.js', resourceType: 'script', statusCode: 404, ...more },
      hosts,
    );

  it('is one of the site itself that the server refused', () => {
    expect(part()).toBe(true);
    expect(part({ statusCode: 500, resourceType: 'stylesheet' })).toBe(true);
    expect(part({ url: 'https://www.thing.example/a.woff2', resourceType: 'font' })).toBe(true);
    expect(part({ statusCode: 200 })).toBe(false);
    expect(part({ statusCode: 304 })).toBe(false);
  });

  it('is none of another site, and nothing that a script asked for', () => {
    expect(part({ url: 'https://ads.example/a.js' })).toBe(false);
    // A visitor who is not signed in.
    expect(
      part({ url: 'https://thing.example/api/me', resourceType: 'xhr', statusCode: 401 }),
    ).toBe(false);
    expect(part({ resourceType: 'ping' })).toBe(false);
    expect(part({ url: 'no address' })).toBe(false);
  });
});

describe('the record of a measuring, as a run kept it', () => {
  const load = { largestPaint: 2300, loaded: 3100, requests: 42, bytes: 1_800_000 };

  it('is read back as it was written', () => {
    for (const saved of [
      { ok: true, load },
      { ok: true, load: { ...load, largestPaint: null } },
      { ok: false, why: 'status', status: 503 },
      ...['none', 'offline', 'certificate', 'late', 'left', 'failed'].map((why) => ({
        ok: false,
        why,
      })),
    ]) {
      expect(measuredOf(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    }
  });

  it('is nothing when it does not show, and holds nothing that was put beside it', () => {
    for (const saved of [
      null,
      'fast',
      {},
      { ok: true },
      { ok: true, load: { ...load, loaded: null } },
      { ok: true, load: { ...load, largestPaint: 'soon' } },
      { ok: true, load: { ...load, requests: 0 } },
      { ok: true, load: { ...load, bytes: '1800000' } },
      { ok: false },
      { ok: false, why: 'a reason of my own' },
      { ok: false, why: 'status' },
      { ok: false, why: 'status', status: 200 },
      { ok: false, why: 'status', status: '500' },
      { why: 'late' },
    ]) {
      expect(measuredOf(saved), JSON.stringify(saved)).toBeNull();
    }
    const more = { ok: true, load: { ...load, title: 'Buy now' }, words: 'Buy now' };
    expect(measuredOf(more)).toEqual({ ok: true, load });
    expect(measuredOf({ ok: false, why: 'late', words: 'Buy now' })).toEqual({
      ok: false,
      why: 'late',
    });
  });
});
