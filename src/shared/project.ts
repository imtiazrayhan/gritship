// What the app's main process and its page tell each other about projects.
// Types only: the page gets no code from here.

/** One project: a product that the agents work on. */
export interface Project {
  /** The name of the project's folder. */
  name: string;
  /** Where the project is kept, as the screen shows it: with ~ for the home folder. */
  folder: string;
  /** The address of its GitHub repo, such as https://github.com/owner/repo. Null without one. */
  repo: string | null;
  /** The address of its website. Null when only the repo is known. */
  site: string | null;
  /** When it was added, as an ISO date. Not there when its folder does not say that. */
  added?: string;
}

/** Why a link did not become a project. */
export type Refusal =
  /** Not a link to a GitHub repo or to a website. */
  | 'link'
  /** A GitHub address that names no repo. */
  | 'account'
  /** A repo on another host than GitHub. */
  | 'host'
  /** This repo or website is a project already. `detail` is its name. */
  | 'exists'
  /** This address would use another project's folder. `detail` is the project's name. */
  | 'shared-folder'
  /** A folder with the project's name is there already. `detail` is that folder. */
  | 'taken'
  /** GitHub does not show the repo to this Mac. */
  | 'access'
  /** The repo is accessible but has no branches. */
  | 'empty'
  /** GitHub gave no answer. */
  | 'offline'
  /** The website gave no answer. `detail` is its host. */
  | 'silent'
  /** Another project is being added. */
  | 'busy'
  /** Too little is free on the disk of this Mac for a clone. */
  | 'space'
  /** Anything else. `detail` holds the words of the program that failed. */
  | 'failed';

/** A repo can still start without a usable live page. */
export type LiveIssue = 'link' | 'down';

export type Added =
  | { ok: true; project: Project; liveIssue?: LiveIssue }
  | { ok: false; why: Refusal; detail: string | null };
