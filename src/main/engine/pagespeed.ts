// What Radar gets of the speed of the live page before a run, for a project whose owner switched
// that on. The app loads the page once in a window that nobody sees, and speed.ts checks the
// numbers. Here is what Radar gets of them, and how: with its request, as data. The words around
// the numbers are the ones of this file, and the address is the one that the owner typed. No word
// of the page is among them, so a task of Radar can still be `auto`.
import type { Measured } from '../../shared/board';
import type { Load, Speed } from '../../shared/speed';
import type { Look, Looked } from './board';
import { livePage } from './release';
import { stateOf } from './services';

/** Loads a page once and measures it: `measure` of src/main/speed.ts, which needs a window. */
export type Measure = (url: string) => Promise<Speed>;

const KIND: Omit<Looked, 'text' | 'record'> = {
  name: 'speed',
  holds:
    'the numbers of one load of the live page, which GritShip measured before this run: the times, the shift of the layout, the requests and the bytes, and what is wrong with its pictures and files',
  seek: 'Something that you see in the product and that makes its live page slow or heavy to load, or has it move while it loads.',
  rules: [
    '- The speed was measured in one first load of the live page, on the Mac and the network of the owner, in a window of 1280 by 800, with nothing kept from an earlier visit. The numbers are not what a visitor gets: visitors have other computers and other networks. They are no score and no average.',
    '- A time can be slow once by chance, so a time alone is no reason for a task. The count of requests and the bytes hardly change by chance.',
    '- File a task about speed only when you see in the product what makes the page slow or heavy, such as a large picture, a script that the page waits for, or something that is loaded and not needed. The evidence names both: the number, and the place in the product where you saw the cause. When you see no cause, file no task about speed.',
    // As web.dev has it in its articles on LCP, FCP, CLS and TTFB, read on 25 December 2026.
    '- Google calls these values good on web.dev: the largest text or picture after 2.5 seconds or less, the first text or picture after 1.8 seconds or less, a layout shift of 0.1 or less. To reach them for most users, it looks at the 75th percentile of page loads. As a rough guide for most sites it names 0.8 seconds or less for the first byte. One load can only hint at which number to look into. The layout shift is counted as Google counts it, by the largest burst of shifts.',
    '- What the rows say of pictures, and of files that the server refused, is the same on every Mac and every network. A largest picture that is loaded late on purpose comes later than it could. A picture that gets its height only when it comes moves what is below it. A picture that does not load is a fault, and so is a file that the server refuses. A task for one of them needs the place in the product where you saw the cause, as every task about speed does.',
  ],
  updates: false,
  strangers: false,
};

/** Two decimals: the first byte of a fast site comes after a few hundredths of a second. */
const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} seconds`;

const rowsOf = (url: string, load: Load): string =>
  [
    `The page: ${url}`,
    `First byte: after ${seconds(load.firstByte)}`,
    `First text or picture: ${load.firstPaint === null ? 'the page showed none' : `after ${seconds(load.firstPaint)}`}`,
    `Largest text or picture: ${load.largestPaint === null ? 'the browser named none' : `after ${seconds(load.largestPaint)}`}`,
    `Loaded, with the pictures and the scripts that the page names: after ${seconds(load.loaded)}`,
    `Layout shift: ${load.shift.toFixed(3)}`,
    `Requests, up to 5 seconds after that: ${load.requests}`,
    `Bytes that came over the network in that time, compressed: ${load.bytes}`,
    ...(load.faults
      ? [
          `The largest picture is loaded late on purpose, by loading="lazy": ${load.faults.lazy ? 'yes' : 'no'}`,
          `Pictures that get their height only when they come: ${load.faults.unsized}`,
          `Pictures that did not load: ${load.faults.broken}`,
          `Scripts, styles, fonts, pictures and frames of the site itself that its server refused: ${load.faults.missing}`,
        ]
      : []),
  ].join('\n');

/** The numbers that the screen names. The others are only in the request. */
const recordOf = ({ largestPaint, loaded, requests, bytes }: Load): Measured => ({
  ok: true,
  load: { largestPaint, loaded, requests, bytes },
});

/**
 * The speed of the live page. It loads nothing for a project whose owner did not switch that on.
 * Whatever goes wrong, the run goes on without the numbers.
 */
export const speed =
  (measure: Measure): Look =>
  async (project, folder) => {
    if (!stateOf(folder).speed) return null;
    const url = livePage(project, folder);
    if (!url) return { ...KIND, text: '', record: { ok: false, why: 'none' } };
    const got = await measure(url).catch((): Speed => ({ ok: false, why: 'failed' }));
    return got.ok
      ? { ...KIND, text: rowsOf(url, got.load), record: recordOf(got.load) }
      : { ...KIND, text: '', record: got };
  };
