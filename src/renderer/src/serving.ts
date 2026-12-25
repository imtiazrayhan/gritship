// What the screen of one project says about its services, and about what GritShip looked up for
// an agent before a run. gh, the command-line tool of GitHub, reads GitHub. GritShip reads Gmail
// itself. Words only, so they can be tested without a window.
import type { Listed, Ran, Subject, Unanswered, Unlisted } from '../../shared/board';
import type { Unfetched } from '../../shared/mail';
import { advised } from './planning';

/** What the switch of GitHub does, in paragraphs. It is said before the user turns it on, and after. */
export const ABOUT: readonly string[] = [
  'With this switch on, GritShip runs gh, the command-line tool of GitHub, before a run of Radar. gh works with the sign-in that it has on this Mac. It reads two things about the repo and changes nothing: the runs of GitHub Actions that failed on the main branch in the last 14 days, and the open Dependabot alerts.',
  'An agent of your own gets them too when you choose for it that it reads GitHub. It also gets the 20 newest open issues, each with the start of its text. Anybody can write an issue. So each task from a run that got issues waits for you: Helm never gives it to Forge.',
  'What gh reads goes to the vendor of the AI tool, with the request of the agent. No AI runs gh itself, and none can turn this switch.',
];

/** Said above the agents of the user while GitHub is on: what the choice for each of them means. */
export const READS =
  'GitHub is switched on for this project, so you can choose for each agent whether it reads GitHub. Before its run, GritShip then has gh read the failed runs, the open Dependabot alerts and the newest open issues of the repo. Anybody can write an issue, so each task from a run that got issues waits for you. Forge begins on it only when you press its button.';

/** What a list of GitHub holds, as a sentence names it, and what is said when there is nothing in it. */
interface Words {
  one: string;
  many: string;
  none: string;
  off: string;
  /** Said after the reason when the sign-in may not read it. */
  access?: string;
}

const GITHUB: Record<Exclude<Subject, 'advisories' | 'mails'>, Words> = {
  runs: {
    one: 'one failed run',
    many: 'failed runs',
    none: 'GitHub Actions had no failed run on the main branch in the last 14 days. GritShip counts the runs that a push, a schedule or a person with access started.',
    off: 'GitHub Actions is switched off for the repo.',
  },
  alerts: {
    one: 'one open Dependabot alert',
    many: 'open Dependabot alerts',
    none: 'The repo has no open Dependabot alert.',
    off: 'Dependabot alerts are switched off for the repo.',
    access: ' It shows alerts only to an account that may change the repo.',
  },
  issues: {
    one: 'one open issue',
    many: 'open issues',
    none: 'The repo has no open issue.',
    off: 'Issues are switched off for the repo.',
  },
};

/** What an agent got of one list of GitHub, or why it got none. */
function given(words: Words, list: Listed, who: string): string {
  const { one, many, none, off, access = '' } = words;
  if (list.ok) {
    if (list.got + list.more === 0) return none;
    const rest = list.more ? ` gh named ${list.more} more, which ${who} did not get.` : '';
    return `${who} got ${list.got === 1 ? one : `${list.got} ${many}`} from GitHub.${rest}`;
  }
  const ended = 'gh ended without a list, and GritShip cannot tell why.';
  const why: Record<Unanswered, string> & Partial<Record<Unlisted, string>> = {
    tools: 'GritShip found no gh, the command-line tool of GitHub, on this Mac.',
    signin: 'gh has no sign-in to GitHub. To sign it in, run this in the Terminal: gh auth login',
    access: `GitHub did not let the sign-in of gh read them.${access}`,
    off,
    offline: 'gh could not reach GitHub.',
    late: 'gh did not finish within a minute.',
    unreadable: 'GritShip could not read a list in what gh printed.',
    failed: ended,
    // These are ways in which the look-up of advisories ends. gh ends in none of them, and in none
    // of those that only mail has.
    lockfile: ended,
    broken: ended,
    refused: ended,
  };
  return `${who} got no list of ${many}. ${why[list.why] ?? ended}`;
}

/** Why GritShip read no mail. The run went on without it. */
const UNREAD: Record<Unfetched, string> = {
  none: 'Gmail is not connected any more. Go back to the AI tools and connect it.',
  terms:
    'GritShip had no word to look for: the name of the project needs two letters or more, and has to begin with a letter or a number.',
  locked:
    'GritShip could not read the app password. The key for it is in your keychain. If macOS asks whether GritShip may use the keychain, allow it. If that does not help, go back to the AI tools and connect Gmail again.',
  signin:
    'Gmail did not take the app password. Google ends all app passwords when you change the password of your account. Make a new one, go back to the AI tools, and connect Gmail again.',
  imap: 'Google says that IMAP is switched off for this account. Without it no program can read the inbox. For an account of a company, the person who looks after it can switch it on.',
  limit:
    'Google gives no mail to GritShip now. Your account may have reached a limit. The next run tries again.',
  offline: 'GritShip got no connection to Gmail.',
  late: 'Gmail did not finish within half a minute.',
  certificate:
    'The connection did not prove that it leads to Gmail, so GritShip did not use it. Something in your network can stand in between.',
  failed: 'GritShip could not read the inbox, and cannot tell why.',
};

/** What an agent got of the mail, or why it got none. */
function mailed(list: Listed, who: string): string {
  if (list.ok) {
    if (list.got === 0) return 'No mail of the last 14 days in the inbox names the product.';
    return `${who} got ${list.got === 1 ? 'one mail' : `${list.got} mails`} from Gmail.`;
  }
  const why: Partial<Record<Unlisted, string>> = UNREAD;
  return `${who} got no mail. ${why[list.why] ?? UNREAD.failed}`;
}

/**
 * What GritShip looked up for the last run of an agent, one line for each thing. Empty when it
 * looked up nothing. `who` names the agent at the start of a sentence.
 */
export function lookedUp(ran: Ran | null | undefined, who: string): string[] {
  if (!ran?.ok) return [];
  const lines = ran.advisories ? [advised(ran.advisories)] : [];
  for (const name of ['runs', 'alerts', 'issues'] as const) {
    const list = ran[name];
    if (list) lines.push(given(GITHUB[name], list, who));
  }
  if (ran.mails) lines.push(mailed(ran.mails, who));
  return lines;
}
