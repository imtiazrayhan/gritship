// What the "Add a project" screen says. Words only, so they can be tested without a window.
import type { AiState } from '../../shared/ai';
import type { Project, Refusal } from '../../shared/project';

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
    case 'offline':
      return say('GitHub gave no answer. Check your internet connection, then try again.');
    case 'silent':
      return say(
        `No answer from ${detail ?? 'this website'}. Check the address and your internet connection.`,
      );
    case 'busy':
      return say('Another project is being added. Wait until it is done.');
    case 'failed':
      return say(`That did not work${detail ? `: "${detail}"` : ''}. Try again.`);
  }
}

/** What the screen shows about one project. */
export function facts(project: Project): { label: string; value: string }[] {
  const short = (address: string) => address.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const lines = [];
  if (project.repo) {
    lines.push({ label: 'GitHub repo', value: short(project.repo).replace(/^github\.com\//, '') });
  }
  if (project.site) lines.push({ label: 'Website', value: short(project.site) });
  lines.push({ label: 'Folder', value: project.folder });
  return lines;
}

/** What comes after the projects, and what stands in its way. */
export function next(projects: Project[], ai: AiState): string[] {
  if (projects.length === 0) return [];
  const notes = [
    'Next, GritShip reads each project and suggests agents for it. That step is not built yet.',
  ];
  if (!ai.claude.ready && projects.some((project) => !project.repo)) {
    notes.push(
      'agy cannot read the web when it runs by itself. GritShip can read a website only when Claude Code is connected.',
    );
  }
  return notes;
}
