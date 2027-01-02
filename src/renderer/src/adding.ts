// What the screen of the projects says. Words only, so they can be tested without a window.
import type { AiState } from '../../shared/ai';
import type { Project, Refusal } from '../../shared/project';
import { currentLocale } from './locale';

export interface Problem {
  text: string;
  /** A command for Terminal that may solve it. */
  command: string | null;
}

/** Why a link did not become a project, in words for the user. */
export function problem(why: Refusal, detail: string | null): Problem {
  const say = (text: string, command: string | null = null): Problem => ({ text, command });
  switch (why) {
    case 'link':
      return say(
        'This is not a link to a GitHub repo or to a website. Two links that work: github.com/you/your-repo and yoursite.com.',
      );
    case 'account':
      return say(
        'This link names a GitHub account, not a repo. Add the name of the repo, as in github.com/you/your-repo.',
      );
    case 'host':
      return say('Only repos on GitHub work for now.');
    case 'exists':
      return say(`This project is here already${detail ? `, as "${detail}"` : ''}.`);
    case 'shared-folder':
      return say(
        `Both addresses use the same project folder. Leave it in place and open ${detail ? `"${detail}"` : 'the existing project'} in All projects.`,
      );
    case 'taken':
      return say(
        `A folder is in the way${detail ? `: ${detail}` : ''}. Move it away, then try again.`,
      );
    case 'access':
      // GitHub gives the same answer for a wrong link and for a private repo, so both are named.
      return say(
        'GitHub does not show this repo to your Mac. Check the link. If the repo is private, sign in with the GitHub CLI in Terminal, then try again.',
        'gh auth login',
      );
    case 'empty':
      return say(
        'This repo is empty. Push your first commit to GitHub, then add the project again.',
      );
    case 'offline':
      return say('GitHub gave no answer. Check your internet connection, then try again.');
    case 'silent':
      return say(
        `No answer from ${detail ?? 'this website'}. Check the address and your internet connection.`,
      );
    case 'busy':
      return say('Another project is being added. Wait until it is done.');
    case 'space':
      return say('Less than 2 GB is free on this Mac. Free some space, then try again.');
    case 'failed':
      return say(`That did not work${detail ? `: "${detail}"` : ''}. Try again.`);
  }
}

/** Said before the user gives a link: what GritShip does with it, and what it leaves alone. */
export const LEAD =
  "A repo is cloned into a folder of GritShip's own using your Mac’s Git sign-in. Your own working folder is not touched.";

/** Explain the default permissions before the user adds a project. */
export const STARTS = {
  plan: 'Autopilot starts after the first scan and uses your AI plan.',
  checks:
    'Radar measures page speed with a live URL. For repositories, Radar reads GitHub alerts and failed runs.',
  changes: 'Forge and Beacon can push changes and open pull requests.',
  deploy:
    'You review and merge pull requests. Passing checks and AI review never enable auto-deploy to the main branch.',
  mail: 'Outreach stays off until you start it in Signal.',
};

/** A day with its year. `zone` is the time zone of the date: the Mac's own without it. */
export const dated = (at: string, zone?: string): string =>
  new Intl.DateTimeFormat(currentLocale(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: zone,
  }).format(new Date(at));

/** An address without the parts that only a browser needs. */
const short = (address: string) => address.replace(/^https?:\/\//, '').replace(/\/$/, '');

/** The line under the name of a project in the list of all of them. */
export const where = (project: Project): string =>
  project.repo ? short(project.repo) : 'A website without a repo';

/** Said while the list has no numbers of a project, because the app could not give them. */
export const unseen = (name: string, detail: string): string =>
  `GritShip could not look at the project "${name}": ${detail}`;

/** Said on the screen of the projects when an address names a project that is not there. */
export const GONE = 'This project is not in the folder of GritShip any more.';

/** What the screen shows about one project. */
export function facts(project: Project, zone?: string): { label: string; value: string }[] {
  const lines = [];
  if (project.repo) {
    lines.push({ label: 'GitHub repo', value: short(project.repo).replace(/^github\.com\//, '') });
  }
  if (project.site) lines.push({ label: 'Website', value: short(project.site) });
  lines.push({ label: 'Folder', value: project.folder });
  if (project.added) lines.push({ label: 'Added', value: dated(project.added, zone) });
  return lines;
}

/** What stands in the way of a project that is there. */
export function next(projects: Project[], ai: AiState): string[] {
  if (ai.claude.ready || projects.every((project) => project.repo)) return [];
  if (ai.codex?.ready) return ['GritShip can read a website only when Claude Code is connected.'];
  return [
    'agy cannot read the web when it runs by itself. GritShip can read a website only when Claude Code is connected.',
  ];
}
