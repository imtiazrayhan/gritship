// What the app's main process and its page tell each other about the speed of the live page of a
// project. Types only: the page gets no code from here.
//
// What kind of measure this is, for each text that shows one of its numbers. It is one load of
// one page, by a browser that was never there before, so nothing comes from a cache. It is made
// on this Mac and over the network that this Mac has in that moment, in a window of one size:
// 1280 by 800, like the browser of a small laptop, with single pixels. The next load gives other
// numbers. It is no score of a lab, where the computer and the network are the same each time.
// It also does not say what the visitors get: they have other computers and other networks, and
// many of them have a phone.

/**
 * What one load of a page took. The times are in milliseconds from the start of the load, and
 * what the server took to send the browser on to another address is in them.
 */
export interface Load {
  /** Until the first byte of the page came. */
  firstByte: number;
  /** Until the first text or picture was there. Null when the page showed none. */
  firstPaint: number | null;
  /**
   * Until the largest text or picture was there. One that a script adds counts up to 5 seconds
   * after the end of loading. Null when the browser named none.
   */
  largestPaint: number | null;
  /** Until the page was loaded, with the pictures and the scripts that it names. */
  loaded: number;
  /**
   * How much the page moved under the eyes of the reader, and 0 when nothing moved. It is the
   * number that Google calls CLS: the shifts of the worst stretch, which ends after a second
   * without one, and after 5 seconds at the latest.
   */
  shift: number;
  /**
   * How many requests went out to the network, up to 5 seconds after the end of loading. Each step
   * of a redirect is one.
   */
  requests: number;
  /**
   * How many bytes came back in that time. They are counted as they come over the network, so
   * compressed, and with the headers of the answers.
   */
  bytes: number;
  /** Not there when the page gave no answer that can be true. */
  faults?: Faults;
}

/** What is wrong with the page itself, on whatever Mac and over whatever network it is loaded. */
export interface Faults {
  /**
   * True when the largest picture has the mark `loading="lazy"`. The browser then loads it only
   * when it knows that the picture is in view, and so later than it could.
   */
  lazy: boolean;
  /** How many pictures get their height only when they come, and move what is below them. */
  unsized: number;
  /** How many pictures the page shows that could not be loaded. */
  broken: number;
  /** How many scripts, styles, fonts, pictures and frames of the site its own server refused. */
  missing: number;
}

/** Why a page was not measured. */
export type Unmeasured =
  /** GritShip got no connection to the site, or lost it. */
  | 'offline'
  /** The site did not prove that it is the right one, so nothing was loaded from it. */
  | 'certificate'
  /** The page was not loaded and measured within 30 seconds. */
  | 'late'
  /** The page sent the browser on to another site. */
  | 'left'
  /** Anything else. */
  | 'failed';

/** What came of a try to measure a page. `status` is the number of the answer that refused it. */
export type Speed =
  | { ok: true; load: Load }
  | { ok: false; why: 'status'; status: number }
  | { ok: false; why: Unmeasured };
