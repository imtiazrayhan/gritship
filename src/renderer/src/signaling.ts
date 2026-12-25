// What the screen of one project says about Signal, the agent that finds people who are worth
// one email, and about what the user does with a draft. Words only, so they can be tested
// without a window.
import type { AiState } from '../../shared/ai';
import type { Connection, Service } from '../../shared/mail';
import type {
  Closed,
  Draft,
  Kind,
  Limits,
  Signal,
  Sought,
  Unmarked,
  Unsent,
  Unsought,
} from '../../shared/signal';
import { turns, type Line } from './beaconing';
import { KINDS } from './mailing';
import { called } from './owning';
import { moment, reason as radars } from './planning';
import { trouble } from './reading';

/** What the screen knows at the moment when it speaks of Signal. */
export interface Now {
  signal: Signal;
  ai: AiState;
  /** True while Signal runs. */
  atWork: boolean;
  /** True while Radar runs. */
  radar: boolean;
  /** True while Beacon runs. */
  beacon: boolean;
  /** The agent of the user's own that runs, by its name, or null. */
  own: string | null;
  /** True while GritShip reads the project. */
  reading: boolean;
  /** What went wrong when the screen asked the app about Signal or for a run, if anything did. */
  fault: string | null;
}

/** What Signal is, said under its name. */
export const ABOUT =
  'Signal finds people who are worth one email about the product, and writes a draft for each. GritShip sends no email. You send a draft from your own mail program, and then you say so here.';

/** The same, for a user who connected Gmail or Resend. */
export const ABOUT_CONNECTED =
  'Signal finds people who are worth one email about the product, and writes a draft for each. GritShip sends a draft through your mail connection only after you press two buttons for it. You can also send it from your own mail program, and then you say so here.';

/** Said on every draft that waits. Only the user can look: GritShip opens no page of a draft. */
export const CAUTION =
  'GritShip did not open this page and did not test the address. Look at the page before you send, and check that the address is there.';

/** Said with the two buttons that close a draft. */
export const FINAL =
  '"I sent it" and "Dismiss" cannot be taken back. After either one, Signal never proposes this person again.';

/** Said between the two presses that send a draft. An AI leaves the end of an email to the user. */
export const LAST =
  'The email goes out as it stands above. GritShip adds nothing to it, not even your name at the end. To change it, open it in your mail program. A sent email cannot be taken back.';

const NO_WEB =
  'Only Claude Code can search the web, and Claude Code is not ready. Go back to the AI tools and connect it.';

// The words about board.json say that the file can be moved away. These do not: without this
// file Signal forgets everyone whom it proposed.
const BROKEN =
  'The file signal.json in the folder of this project cannot be read. It says whom Signal proposed before, and without it Signal could propose the same people again. So Signal adds nothing until you correct the file.';

/** A number of drafts in words. */
export const count = (drafts: number) =>
  drafts === 0 ? 'no draft' : drafts === 1 ? 'one draft' : `${drafts} drafts`;

/** Said when the limit of the day is reached. */
const spent = (day: number | string) =>
  `Signal added ${day} drafts today, and that is the limit for a day. It can add more tomorrow.`;

/** Said when as many drafts wait as may wait. */
const full = (waiting: number | string) =>
  `${waiting} drafts wait for you, and no more may wait. Send or dismiss some, and Signal can add more.`;

/** What the button of Signal says. */
export function offer(atWork: boolean): string {
  return atWork ? 'Signal is at work…' : 'Run Signal now';
}

/** Why no run of Signal can begin with the AI tools as they are, or null when one can. */
export function barred(ai: AiState): string | null {
  if (!ai.models) return trouble('ai', null);
  // Signal searches the web for a project with a repo too, and agy cannot do that by itself.
  return ai.claude.ready ? null : NO_WEB;
}

/** Why Signal cannot run now, or null when it can. What does not pass by itself is named first. */
export function halt({
  signal,
  ai,
  radar,
  beacon,
  own,
  reading,
}: Pick<Now, 'signal' | 'ai' | 'radar' | 'beacon' | 'own' | 'reading'>): string | null {
  const tool = barred(ai);
  if (tool) return tool;
  if (!signal.readable) return BROKEN;
  // Before the limit of the day: the user can make room in the list, and cannot make a new day.
  const waiting = signal.drafts.filter((draft) => !draft.closed).length;
  if (waiting >= signal.limits.waiting) return full(waiting);
  if (signal.room === 0) return spent(signal.limits.day);
  if (radar) return turns('Signal', 'Radar');
  if (beacon) return turns('Signal', 'Beacon');
  if (own) return turns('Signal', called(own));
  // A reading replaces what the agents work from, so Signal waits for it like the others.
  return reading ? 'Signal waits while GritShip reads the project.' : null;
}

/** What a run does, said before the user starts one. `room` is the number of drafts that it may add. */
export function pledge(room: number, limits: Limits): string {
  return `Signal has Claude Code search the web and read pages, and adds at most ${count(room)} to the list. A run sends nothing, and nobody is proposed twice. Signal adds at most ${limits.day} drafts in a day, and none while ${limits.waiting} wait for you. A run works on your Claude plan and can take a few minutes.`;
}

/** Why a run of Signal added nothing. */
export function reason(why: Unsought, detail: string | null): string {
  switch (why) {
    case 'unknown':
    case 'ai':
    case 'later':
    case 'failed':
      // A run of Radar fails in the same ways, and these sentences do not name it.
      return radars(why, detail);
    case 'web':
      return NO_WEB;
    case 'unread':
      return 'GritShip has not read this project yet. Have it read first: Signal works from what GritShip understood.';
    case 'unreadable':
      return BROKEN;
    case 'day':
      return detail
        ? spent(detail)
        : 'Signal reached its limit for a day. It can add more tomorrow.';
    case 'full':
      return detail
        ? full(detail)
        : 'Too many drafts wait for you. Send or dismiss some, and Signal can add more.';
  }
}

/** How the last run of Signal ended. */
export function outcome(last: Sought, zone?: string): string {
  const when = moment(last.at, zone);
  if (!last.ok) {
    return `The run of Signal of ${when} added no draft. ${reason(last.why, last.detail)}`;
  }
  const tool = last.by === 'agy' ? 'Gemini, through agy,' : 'Claude Code';
  // The summary is the AI's own sentence, so it is shown as a quote.
  const words = last.summary ? ` It said: "${last.summary}"` : '';
  const people = last.left === 1 ? 'one person' : `${last.left} people`;
  const left = last.left
    ? ` GritShip left out ${people} whom the AI named: they were proposed before, did not pass a check, or were more than the limit allows.`
    : '';
  return `${tool} did the last run of Signal, on ${when}, and added ${count(last.added)}.${words}${left}`;
}

/** Why a draft was not marked as sent or as dismissed. */
export function refusal(why: Unmarked, detail: string | null): string {
  switch (why) {
    case 'unknown':
    case 'failed':
      return trouble(why, detail);
    case 'unreadable':
      return 'The file signal.json in the folder of this project cannot be read, so nothing was changed. Correct the file, then try again.';
    case 'gone':
      return 'This draft is not in the file signal.json any more.';
    case 'closed': {
      const how =
        detail === 'sent'
          ? 'marked as sent'
          : detail === 'dismissed'
            ? 'dismissed'
            : 'sent or dismissed';
      return `This draft was ${how} before, and it stays so.`;
    }
    case 'busy':
      return 'GritShip sends this draft now. Wait until that ended.';
  }
}

/** Who an email comes from, as its reader sees it, and through what. */
export function sender({ service, address, name }: Connection): string {
  return `${name ? `${name} <${address}>` : address}, through ${KINDS[service].name}`;
}

/** Why GritShip did not send a draft, or why nobody can tell. */
export function unsent(service: Service, why: Unsent, detail: string | null): string {
  const not = (text: string) => `The email was not sent. ${text}`;
  const { name } = KINDS[service];
  const gmail = service === 'gmail';
  const secret = gmail ? 'app password' : 'API key';
  switch (why) {
    case 'unknown':
    case 'unreadable':
    case 'gone':
    case 'closed':
    case 'busy':
      return refusal(why, detail);
    case 'failed':
      return not(refusal(why, detail));
    case 'none':
      return not(`${name} is not connected any more. Go back to the AI tools and connect it.`);
    case 'locked':
      return not(
        `GritShip could not read the ${secret}. The key for it is in your keychain. If macOS asks whether GritShip may use the keychain, allow it. If that does not help, go back to the AI tools and connect ${name} again.`,
      );
    case 'draft':
      return not(
        'Its address, its subject or its text cannot go into an email as it is. Open it in your mail program and correct it there.',
      );
    case 'signin':
      return not(
        gmail
          ? 'Gmail did not take the app password. Google ends all app passwords when you change the password of your account. Make a new one, go back to the AI tools, and connect Gmail again.'
          : 'Resend did not take the API key. Look at resend.com/api-keys whether the key is there and may send. You can connect Resend again on the screen of the AI tools.',
      );
    case 'sender':
      return not(
        `${name} does not let you send from your address. Look at resend.com/domains whether the domain of the address is verified.`,
      );
    case 'limit':
      return not(
        `${name} takes no email from you now. Your account may have reached a limit. Try again later.`,
      );
    case 'refused':
      return not(
        `${name} refused it. Look at the address and at the words, or send it from your own mail program.`,
      );
    case 'offline':
      return not(
        `GritShip got no connection to ${name}. Check your internet connection, then try again.`,
      );
    case 'certificate':
      return not(
        `The connection did not prove that it leads to ${name}, so GritShip did not use it. Something in your network can stand in between. Try another network.`,
      );
    case 'unsure':
      return `GritShip cannot tell whether this email went out. No clear answer came from ${name}. Look ${gmail ? 'in the Sent folder of Gmail' : 'at your emails at resend.com/emails'} before you try again. If the email is there, press "I sent it".${gmail ? '' : ' For 24 hours after the first try, Resend does not send this draft a second time.'}`;
    case 'unwritten':
      return 'The email went out, but GritShip could not write that into the file signal.json. Do not send it again. Press "I sent it" when the file can be written.';
  }
}

/** Why the app opened no mail program for a draft, or no page. */
export function unopened(what: 'mail' | 'page'): string {
  return what === 'mail'
    ? 'There is no draft to open. It does not wait for you any more, GritShip sends it now, or the file signal.json cannot be read.'
    : 'There is no page to open. The draft is not in the file signal.json any more, or the file cannot be read.';
}

/** Who a draft is for: the person, or the site when its page gave no name. */
export function whom(draft: Pick<Draft, 'name' | 'site'>): string {
  return draft.name || draft.site;
}

/** Why a person is worth an email, as the pill on a draft says it. */
export function label(kind: Kind): string {
  return { link: 'Could link to the product', partner: 'Fits together with the product' }[kind];
}

/** What the user did with a draft, as its pill says it. */
export function verdict(as: Closed['as']): string {
  return as === 'sent' ? 'Sent' : 'Dismissed';
}

/** How a draft ended, and when. A draft that GritShip sent names the connection. */
export function ending(closed: Closed, zone?: string): string {
  const through = closed.through ? ` with ${KINDS[closed.through].name}` : '';
  return `${verdict(closed.as)}${through} on ${moment(closed.at, zone)}. Signal never proposes this person again.`;
}

/** The drafts that wait, the newest first, and the others apart, the last closed first. */
export function split(drafts: readonly Draft[]): { waiting: Draft[]; closed: Draft[] } {
  const at = (draft: Draft) => draft.closed?.at ?? '';
  return {
    waiting: drafts.filter((draft) => !draft.closed).sort((a, b) => b.id - a.id),
    closed: drafts.filter((draft) => draft.closed).sort((a, b) => at(b).localeCompare(at(a))),
  };
}

/** The number of drafts that were sent or dismissed, as the row says that holds them. */
export function tally(closed: number): string {
  return closed === 1
    ? 'One draft that was sent or dismissed'
    : `${closed} drafts that were sent or dismissed`;
}

/** True for a draft that the last run added. */
export function fresh(draft: Pick<Draft, 'added'>, last: Sought | null): boolean {
  return last?.ok === true && draft.added === last.at;
}

/**
 * What the screen says under the drafts, line by line: where Signal stands, what went wrong
 * when the app was asked, and then what a run would do or why none can begin now.
 */
export function told(now: Now, zone?: string): Line[] {
  const { signal, atWork, fault } = now;
  const said: Line[] = [];
  if (atWork) {
    said.push({
      text: 'Signal is at work. This can take a few minutes. You can leave this screen, and the run goes on.',
      problem: false,
    });
  } else if (signal.last) {
    said.push({ text: outcome(signal.last, zone), problem: !signal.last.ok });
  } else if (signal.readable) {
    // A record that cannot be read does not tell whether Signal ran.
    said.push({ text: 'Signal has not run for this project yet.', problem: false });
  }
  if (fault) said.push({ text: fault, problem: true });
  if (!atWork) {
    said.push({ text: halt(now) ?? pledge(signal.room, signal.limits), problem: false });
  }
  return said;
}
