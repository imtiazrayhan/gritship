// What can be tested of the speed of a page without a window. The window needs a real Electron.
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { inward, loadOf, measuredOf, pageOf, READ, reasonOf, step } from './speed';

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
  const goes = (url: string) => inward(url, hosts, find);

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

  it('goes to the internet, and to the site that the owner named wherever that is', async () => {
    for (const url of [
      'https://cdn.example/x.js',
      'http://1.1.1.1/',
      'https://thing.example/',
      'https://www.thing.example/x.png',
      // Chromium says by itself that there is no such name.
      'https://nobody.example/',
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

  it('takes the last of the largest paints and the sum of the shifts', () => {
    const read = readFrom({
      navigation,
      paint: [
        { name: 'first-paint', startTime: 90 },
        { name: 'first-contentful-paint', startTime: 100 },
      ],
      'largest-contentful-paint': [{ startTime: 100 }, { startTime: 2200 }],
      'layout-shift': [{ value: 0.25 }, { value: 0.5 }],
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
