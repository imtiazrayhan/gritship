// What the screen of one project says about Signal, the agent that finds people who are worth
// one email, and about what the user does with a draft. Words only, so they can be tested
// without a window.
import type { AiState } from '../../shared/ai';
import type {
  Closed,
  Draft,
  Kind,
  Limits,
  Signal,
  Sought,
  Unmarked,
  Unsought,
} from '../../shared/signal';
import { turns, type Line } from './beaconing';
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
  /** True while GritShip reads the project. */
  reading: boolean;
  /** What went wrong when the screen asked the app about Signal or for a run, if anything did. */
  fault: string | null;
}

/** What Signal is, said under its name. */
export const ABOUT =
  'Signal finds people who are worth one email about the product, and writes a draft for each. GritShip sends no email. You send a draft from your own mail program, and then you say so here.';

/** Said on every draft that waits. Only the user can look: GritShip opens no page of a draft. */
export const CAUTION =
  'GritShip did not open this page and did not test the address. Look at the page before you send, and check that the address is there.';

/** Said with the two buttons that close a draft. */
export const FINAL =
  '"I sent it" and "Dismiss" cannot be taken back. After either one, Signal never proposes this person again.';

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
  reading,
}: Pick<Now, 'signal' | 'ai' | 'radar' | 'beacon' | 'reading'>): string | null {
  const tool = barred(ai);
  if (tool) return tool;
  if (!signal.readable) return BROKEN;
  // Before the limit of the day: the user can make room in the list, and cannot make a new day.
  const waiting = signal.drafts.filter((draft) => !draft.closed).length;
  if (waiting >= signal.limits.waiting) return full(waiting);
  if (signal.room === 0) return spent(signal.limits.day);
  if (radar) return turns('Signal', 'Radar');
  if (beacon) return turns('Signal', 'Beacon');
  // A reading replaces what the agents work from, so Signal waits for it like the others.
  return reading ? 'Signal waits while GritShip reads the project.' : null;
}

/** What a run does, said before the user starts one. `room` is the number of drafts that it may add. */
export function pledge(room: number, limits: Limits): string {
  return `Signal has Claude Code search the web and read pages, and adds at most ${count(room)} to the list. GritShip sends nothing, and nobody is proposed twice. Signal adds at most ${limits.day} drafts in a day, and none while ${limits.waiting} wait for you. A run works on your Claude plan and can take a few minutes.`;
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

/** What the user did with a draft, and when. */
export function ending(closed: Closed, zone?: string): string {
  return `${verdict(closed.as)} on ${moment(closed.at, zone)}. Signal never proposes this person again.`;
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
