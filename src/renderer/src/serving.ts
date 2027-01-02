// What the screen of one project says about its services, and about what GritShip looked up for
// an agent before a run. gh, the command-line tool of GitHub, reads GitHub. GritShip reads Gmail
// itself, and it measures the live page itself. Words only, so they can be tested without a window.
import type { Source } from '../../shared/agents';
import type { Listed, Measured, Ran, Subject, Unanswered, Unlisted } from '../../shared/board';
import type { Unfetched } from '../../shared/mail';
import type { Services } from '../../shared/services';
import type { Unmeasured } from '../../shared/speed';
import { advised } from './planning';

/** The services that an agent of the user can read, in the order of the screen, with the names that a reader knows. */
export const NAMES: Record<Source, string> = { github: 'GitHub', gmail: 'Gmail' };

/** What each switch does, in the one line that is always in the open. */
export const SHORT: Record<keyof Services, string> = {
  github:
    'Radar gets the failed runs and the security alerts of this repo. An agent of your own can get them too.',
  gmail: 'An agent of your own can get the mails that name this product.',
  speed: 'Radar gets how fast the live page loads.',
};

/** What the switch of each service does, in paragraphs. It is said before the user turns it on, and after. */
export const ABOUT: Record<Source, readonly string[]> = {
  github: [
    'With this switch on, GritShip runs gh, the command-line tool of GitHub, before a run of Radar. gh works with the sign-in that it has on this Mac. It reads two things about the repo and changes nothing: the runs of GitHub Actions that failed on the main branch in the last 14 days, and the open Dependabot alerts.',
    'An agent of your own gets them too when you choose for it that it reads GitHub. It also gets the 20 newest open issues, each with the start of its text. Anybody can write an issue. So each task from a run that got issues waits for you: Helm never gives it to Forge.',
    'Sentinel also needs this switch. Choose a mode in Pull requests to review PRs with your AI tool. Assisted mode allows a merge you request. Autonomous mode also allows limited automatic merges of eligible GritShip changes.',
    'What gh reads goes to the vendor of the AI tool, with the request of the agent. No AI runs gh itself, and none can turn this switch.',
  ],
  gmail: [
    'With this switch on, GritShip can read mail for an agent of your own, when you choose for that agent that it reads Gmail. Before the run it signs in to the Gmail that you connected, and looks in the inbox for mails of the last 14 days that name the product. The agent gets the 10 newest of them: of each who it is from, the subject, the date and the start of the text.',
    'A mail names the product when the name of this project, or the host of its site, is in the subject or in the text. For a project with a repo, the name is the one of the repo. The addresses that a mail came from and went to do not count. A part that is quoted from an older mail does. When the name is a common word, the agent also gets mails that are about something else.',
    'GritShip only reads there. It marks no mail as read, moves and deletes nothing, and fetches no attachment. It writes no mail to a file. But Antigravity (agy) keeps a record of each job on this Mac, with all that the agent got.',
    'The mails go to the vendor of the AI tool, with the request of the agent. Anybody can write a mail. So each task from a run that got mails waits for you: Helm never gives it to Forge. Radar, Beacon and Signal get no mail. No AI signs in to Gmail itself, and none can turn this switch.',
  ],
};

/** Said at the switch of Gmail while Gmail is not connected. `on` is how the switch stands. */
export const unconnected = (on: boolean): string =>
  on
    ? 'Gmail is not connected any more, so your agents get no mail. Connect it in the part "Mail" in Settings, or turn this switch off.'
    : 'Gmail is not connected, so you cannot turn this switch on yet. Connect it in the part "Mail" in Settings. That part also says where the app password comes from.';

/** What the switch of page speed does. Only Radar gets the numbers, so no agent has a choice for it. */
export const SPEED: readonly string[] = [
  'With this switch on, GritShip loads the live page once before each run of Radar, and measures how long that takes and how much comes over the network. Radar gets the numbers, and no word of the page. It is told to file a task about them only when it sees in the product what makes the page slow or heavy.',
  'GritShip loads the page on this Mac, in a window that never shows, for 30 seconds at most. The window brings no cookie and no sign-in, and the page gets no permission in it. The numbers are those of one first visit, on this Mac and over your network. They are no average, and not what your visitors get. The visitor counter of your site can count this visit.',
  'The numbers go to the vendor of the AI tool, with the request of Radar. Beacon, Signal and the agents of your own do not get them. No AI can turn this switch.',
];

/** Which page is measured for a project that is a website. */
export const measures = (site: string): string =>
  `The live page is ${site}, the site of this project.`;

/**
 * Said under the address of the live page at the switch of page speed. A project with a repo has one
 * such address, and the release uses it too. `closed` is true while one of the two is on: the field
 * here takes no other address then.
 */
export function sameAddress(closed: boolean): string {
  const one = 'The part "Release" on the screen of Forge uses the same address.';
  return closed ? `${one} To change it, use "Live website URL" in the part "Project".` : one;
}

/** The same, said in the part "Release". */
export const SAME_AS_SPEED = 'The part "Page speed" uses the same address.';

const SAVE_URL =
  'In Settings → Project, enter the address in "Live website URL" and click "Save URL".';

/** Said when the address at the page speed switch is locked and empty. */
export const LOST = `Radar needs a live page to measure. ${SAVE_URL}`;

export const VERIFY = `GritShip must verify this page to resume automatic releases. ${SAVE_URL}`;

/** Said above the agents of the user while a service is on: what the choice for each of them means. */
export const READS: Record<Source, string> = {
  github:
    'GitHub is switched on for this project, so you can choose for each agent whether it reads GitHub. Before its run, GritShip then has gh read the failed runs, the open Dependabot alerts and the newest open issues of the repo. Anybody can write an issue, so each task from a run that got issues waits for you. Forge begins on it only when you press its button.',
  gmail:
    'Gmail is switched on for this project, so you can choose for each agent whether it reads Gmail. Before its run, GritShip then looks in the inbox for the newest mails that name the product, and gives them to the agent. They go to the vendor of the AI tool with its request. Anybody can write a mail, so each task from a run that got mails waits for you: Helm never gives it to Forge.',
};

/** What a list of GitHub holds, as a sentence names it, and what is said when there is nothing in it. */
interface Words {
  one: string;
  many: string;
  none: string;
  off: string;
  /** Said after the reason when the sign-in may not read it. */
  access?: string;
}

const GITHUB: Record<
  Exclude<Subject, 'advisories' | 'mails' | 'speed' | 'phrases' | 'site'>,
  Words
> = {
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
  const ended = 'GritShip cannot tell why.';
  const why: Record<Exclude<Unanswered, 'lockfile' | 'broken' | 'refused'>, string> &
    Partial<Record<Unlisted, string>> = {
    tools: 'GritShip found no gh, the command-line tool of GitHub, on this Mac.',
    signin: 'gh has no sign-in to GitHub. To sign it in, run this in the Terminal: gh auth login',
    access: `GitHub did not let the sign-in of gh read them.${access}`,
    off,
    offline: 'GritShip got no connection to GitHub.',
    late: 'gh did not finish within a minute.',
    limit: 'GitHub has a limit for requests, and it is reached for now. The next run tries again.',
    unreadable: 'GritShip could not read a list in what gh printed.',
    failed: ended,
  };
  // gh ends in no way that only the look-up of advisories or only mail has.
  return `${who} got no list of ${many}. ${why[list.why] ?? ended}`;
}

/** Why GritShip read no mail. The run went on without it. The Mailbox says most of these too. */
export const UNREAD: Record<Unfetched, string> = {
  none: 'Gmail is not connected any more. Go to Settings and connect it.',
  terms:
    'GritShip had no word to look for: the name of the project is too short or too common. Go to Settings and set the live website URL.',
  locked:
    'GritShip could not read the app password. The key for it is in your keychain. If macOS asks whether GritShip may use the keychain, allow it. If that does not help, go to Settings and connect Gmail again.',
  signin:
    'Gmail did not take the app password. Google ends all app passwords when you change the password of your account. Make a new one, go to Settings, and connect Gmail again.',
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

/** A time in seconds, with one decimal: one load tells no more than that. */
const seconds = (ms: number) =>
  ms < 50 ? 'under 0.1 seconds' : `${(ms / 1000).toFixed(1)} seconds`;

/** A size as a browser gives it: a kilobyte has 1000 bytes. */
function size(bytes: number): string {
  if (bytes >= 999_500) return `${(bytes / 1_000_000).toFixed(1)} megabytes`;
  const kilobytes = Math.round(bytes / 1000);
  if (kilobytes < 1) return 'less than 1 kilobyte';
  return kilobytes === 1 ? '1 kilobyte' : `${kilobytes} kilobytes`;
}

/** Why GritShip has no numbers of the live page. A page that answered with an error is named by its status. */
const UNTIMED: Record<Unmeasured | 'none', string> = {
  none: 'GritShip knows no live page of this project any more. Name it again in the part "Page speed" in Settings.',
  offline: 'GritShip got no connection to the site, or lost it.',
  certificate:
    'The site did not prove that it is the right one, so GritShip loaded nothing from it. Its certificate is not in order, or something in your network stands in between.',
  late: 'The page was not loaded and measured within 30 seconds.',
  left: 'The page sent the browser on to another site, and GritShip does not follow it there.',
  failed: 'GritShip could not measure the page, and cannot tell why.',
};

/** What GritShip measured of the live page, or why it measured nothing. The run went on without it. */
function timed(speed: Measured, who: string): string {
  if (!speed.ok) {
    const why =
      speed.why === 'status'
        ? `The page answered with an error: the status ${speed.status}.`
        : UNTIMED[speed.why];
    return `${who} got no numbers on the speed of the live page. ${why}`;
  }
  const { largestPaint, loaded, requests, bytes } = speed.load;
  const largest = largestPaint
    ? `The largest text or picture was there after ${seconds(largestPaint)}. `
    : '';
  const asked = requests === 1 ? 'one request' : `${requests} requests`;
  return `GritShip loaded the live page once and measured it for ${who}. ${largest}The page was loaded after ${seconds(loaded)}, with ${asked} and ${size(bytes)}.`;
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
  if (ran.speed) lines.push(timed(ran.speed, who));
  return lines;
}
