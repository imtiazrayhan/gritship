// What the screen of one project says. Words only, so they can be tested without a window.
import type { AiState, EngineName } from '../../shared/ai';
import type { Profile, Unread } from '../../shared/profile';
import type { Project } from '../../shared/project';
import { dated, GONE } from './adding';

/** Said on the screens of a project, where the way to the AI tools is the link in Settings. */
const NO_AI = 'No AI tool is ready. Open the AI tools in Settings and connect one.';

/** Why this project cannot be read now, or null when it can. */
export function blocked(project: Project, ai: AiState): string | null {
  if (!ai.models) return NO_AI;
  if (!project.repo && !ai.claude.ready) {
    if (ai.codex?.ready)
      return 'Only Claude Code can read a website, and Claude Code is not ready.';
    return 'Only Claude Code can read a website, and Claude Code is not ready. agy cannot read the web when it runs by itself.';
  }
  return null;
}

/** What a reading does, said before the user starts one. `again` is true when there is a profile already. */
export function promise(project: Project, again: boolean): string {
  const what = project.repo
    ? 'GritShip fetches the newest state of the repo, and an AI reads its files. It changes no file and runs no command of the repo. The reading works on your AI plan and can take a few minutes.'
    : 'Claude Code reads pages of this website, and of no other site. The reading works on your Claude plan and can take a few minutes.';
  return again ? `${what} A new reading replaces what is here, and your own words with it.` : what;
}

/** Said after that for a new project: what begins without a press when it was read. */
export const follows = ({ repo }: Project): string =>
  `Helm starts the agents automatically on your AI plan.${repo ? ' Forge and Beacon can push changes and open pull requests. With auto-deploy on, changes that pass all release checks can reach the main branch.' : ''}`;

/** Said beside "Read again" in the open: what a new reading takes away. */
export const AGAIN = '“Read again” replaces the description and audience, including your edits.';

/** Said while an AI reads the project. */
export const READING =
  'Reading the project. This can take a few minutes. You can leave this screen, and the reading goes on.';

/** Said under the suggested agents: which of them work now, and what starts each. */
export const BUILT =
  'These recommendations are for your reference. Helm follows your autopilot switches. New projects start with all available agents on. Forge can change code and Beacon can edit content when the project has a repository.';

/** Why a project was not read, or the user's words not saved. */
export function trouble(why: Unread, detail: string | null): string {
  switch (why) {
    case 'unknown':
      return `${GONE} Go back to the projects.`;
    case 'ai':
      return NO_AI;
    case 'web':
      return 'Only Claude Code can read a website, and Claude Code is not ready.';
    case 'fetch':
      return `The newest state of the repo could not be fetched${detail ? `: "${detail}"` : ''}. Check your internet connection and this Mac's sign-in to GitHub, then try again.`;
    case 'later':
      return `No AI could read the project now${detail ? `: "${detail}"` : ''}. Try again later.`;
    case 'empty':
      return 'Say what the product is. The description cannot be empty.';
    case 'failed':
      return `That did not work${detail ? `: "${detail}"` : ''}. Try again.`;
  }
}

export function toolName(by: EngineName, gemini = 'Gemini, through agy,'): string {
  if (by === 'agy') return gemini;
  return by === 'codex' ? 'Codex' : 'Claude Code';
}

/** Which tool read the project, and when. `zone` is the time zone of the date: the Mac's own without it. */
export function byline(profile: Profile, zone?: string): string {
  const tool = toolName(profile.by);
  const changed = profile.corrected ? ' You changed the description afterwards.' : '';
  return `${tool} read this project on ${dated(profile.read, zone)}.${changed}`;
}
