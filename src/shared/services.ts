// What the app's main process and its page tell each other about the services of a project. A
// service is a place outside the product where GritShip reads before a run. The speed of the live
// page has its switch here too, though GritShip measures that itself. Types only: the page gets no
// code from here.
import type { Release, Unturned } from './release';

/** New projects start with GitHub for repos and page speed where a live page is known. */
export interface Services {
  /** Before a run, GritShip has gh read the repo of the project on GitHub. */
  github: boolean;
  /**
   * Before a run of an agent of the owner that reads Gmail, GritShip reads the mails in the inbox
   * of the connected Gmail that name the product.
   */
  gmail: boolean;
  /** Before a run of Radar, GritShip loads the live page once and measures how fast it loads. */
  speed: boolean;
}

/**
 * What a turn of the switch of page speed did. For a project with a repo it can name the live page
 * too, and that is the one of the release. So the release is here as it is after the turn.
 */
export type Timed = { services: Services; release: Release } & (
  { ok: true } | { ok: false; why: Extract<Unturned, 'unknown' | 'link'> | 'verify' }
);
