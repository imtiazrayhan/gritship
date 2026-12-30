// What the screen of one project says about Signal, the agent that finds people who are worth
// one email, and about what the user does with a draft. Words only, so they can be tested
// without a window.
import type { AiState } from '../../shared/ai';
import { AUTO_SEND_PER_DAY } from '../../shared/autonomy';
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
import type { Stat } from './Parts';
import { moment, reason as radars } from './planning';
import { toolName, trouble } from './reading';
import type { DRAFTS } from './route';

/** What the screen knows at the moment when it speaks of Signal. */
export interface Now {
  signal: Signal;
  scheduledSender?: boolean;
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
  'Signal checks who would benefit and why before drafting. Review the suggestion, send it from your mail program and mark it sent here.';

/** The same, for a user who connected Gmail or Resend. */
export const ABOUT_CONNECTED =
  'Signal checks who would benefit and why before drafting. Send a draft through your connection or use your mail program and mark it sent here. Scheduled sending requires an address and quotation check. You decide whether to send link swaps.';

export const scheduled = (address: string) =>
  `Scheduled runs can send up to ${AUTO_SEND_PER_DAY} new emails a day from ${address} after checking the address and quotation. Link swaps wait for review.`;

/** For drafts without a current source check. */
export const CAUTION =
  'Check the address on the contact page and confirm the quotation before sending. GritShip did not test the mailbox.';

/** Said with the two buttons that close a draft. */
export const FINAL =
  '"I sent it" and "Dismiss" cannot be taken back. After either one, Signal never proposes this person again.';

/** Said between the two presses that send a draft. */
export const LAST =
  'GritShip sends the draft as saved. Edit the draft or add your sign-off first if needed. A sent email cannot be taken back.';

const NO_WEB =
  'Only Claude Code can search the web, and Claude Code is not ready. Open the AI tools in Settings and connect it.';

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
  scheduledSender,
  ai,
  radar,
  beacon,
  own,
  reading,
}: Pick<Now, 'signal' | 'scheduledSender' | 'ai' | 'radar' | 'beacon' | 'own' | 'reading'>):
  string | null {
  const tool = barred(ai);
  if (tool) return tool;
  if (!signal.readable) return BROKEN;
  // Before the limit of the day: the user can make room in the list, and cannot make a new day.
  const waiting = signal.drafts.filter((draft) => !draft.closed).length;
  if (waiting >= signal.limits.waiting)
    return scheduledSender
      ? `Manual searches pause at ${signal.limits.waiting} waiting drafts. Send or dismiss some to make room. Scheduled searches can continue up to the daily limit.`
      : full(waiting);
  if (signal.room === 0) return spent(signal.limits.day);
  if (radar) return turns('Signal', 'Radar');
  if (beacon) return turns('Signal', 'Beacon');
  if (own) return turns('Signal', called(own));
  // A reading replaces what the agents work from, so Signal waits for it like the others.
  return reading ? 'Signal waits while GritShip reads the project.' : null;
}

/** What a run does, said before the user starts one. `room` is the number of drafts that it may add. */
export function pledge(room: number, limits: Limits, scheduledSender = false): string {
  if (scheduledSender)
    return `A manual run uses Claude Code to search the web and adds at most ${count(room)} for review. Scheduled runs can send new drafts through the selected account. Signal proposes each person once and writes at most ${limits.day} drafts a day.`;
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
  const tool = toolName(last.by);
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
    case 'blocked':
      return not(
        'Check the do-not-contact list in Signal. This address is blocked or the list cannot be read.',
      );
    case 'unknown':
    case 'unreadable':
    case 'gone':
    case 'closed':
    case 'busy':
      return refusal(why, detail);
    case 'failed':
      return not(refusal(why, detail));
    case 'none':
      return not(`${name} is not connected any more. Go to Settings and connect it.`);
    case 'locked':
      return not(
        `GritShip could not read the ${secret}. The key for it is in your keychain. If macOS asks whether GritShip may use the keychain, allow it. If that does not help, go to Settings and connect ${name} again.`,
      );
    case 'draft':
      return not(
        'Its address, its subject or its text cannot go into an email as it is. Open it in your mail program and correct it there.',
      );
    case 'signin':
      return not(
        gmail
          ? 'Gmail did not take the app password. Google ends all app passwords when you change the password of your account. Make a new one, go to Settings, and connect Gmail again.'
          : 'Resend did not take the API key. Look at resend.com/api-keys whether the key is there and may send. You can connect Resend again in Settings.',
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
      // The app names the connection of an earlier try, where that is why nothing was sent now.
      if (detail === (gmail ? 'resend' : 'gmail')) return unsent(detail, why, null);
      return `GritShip cannot tell whether this email went out. No clear answer came from ${name}. Look ${gmail ? 'in the Sent folder of Gmail' : 'at your emails at resend.com/emails'} before you try again. If the email is there, press "I sent it". If it is not there, press "It did not go out".${gmail ? '' : ' For 23 hours after the first try you can also press "Send with Resend" again: Resend sends the same email only once.'}`;
    case 'unwritten':
      return 'The email went out, but GritShip could not write that into the file signal.json. Do not send it again. Press "I sent it" when the file can be written.';
  }
}

/**
 * What there is to say of the sending of a draft. `posted` is what came of the last press. That
 * nobody can tell whether the email went out stands on the record of the draft, so it is said for
 * as long as it stands there, and no longer.
 */
export function standing({ tried, closed }: Draft, posted: Line | undefined): Line[] {
  if (closed) return [];
  const unclear = (service: Service) => unsent(service, 'unsure', null);
  const last = posted && ![unclear('gmail'), unclear('resend')].includes(posted.text);
  return [
    ...(last ? [posted] : []),
    ...(tried ? [{ text: unclear(tried.through), problem: true }] : []),
  ];
}

/** True when a press can send a draft through a connection: see `harmless` in the engine. */
export const sends = ({ tried }: Draft, service: Service) =>
  !tried || (tried.through === 'resend' && service === 'resend');

/** Why the app opened no mail program for a draft, or no page. */
export function unopened(what: 'mail' | 'page'): string {
  return what === 'mail'
    ? 'There is no draft to open. It does not wait for you any more, GritShip sends it now, or the file signal.json cannot be read.'
    : 'There is no page to open. The draft is not in the file signal.json any more, or the file cannot be read.';
}

/** Said of a draft whose text is not in the link of a mail program. */
export const TOO_LONG =
  'The text of this email is too long for a link, so your mail program opens with an empty message. Copy the text from here.';

/** Who a draft is for: the person, or the site when its page gave no name. */
export function whom(draft: Pick<Draft, 'name' | 'site'>): string {
  return draft.name || draft.site;
}

/** Why a person is worth an email. */
export function label(kind: Kind): string {
  return { link: 'Could link to the product', partner: 'Fits together with the product' }[kind];
}

/** The same in a column of the list. */
export function asks(kind: Kind, placement?: Draft['placement']): string {
  if (placement) return placement.type === 'swap' ? 'Link swap' : 'Tool listing';
  return { link: 'A link', partner: 'A partner' }[kind];
}

/** The title of a draft that is open. */
export function titled(draft: Pick<Draft, 'name' | 'site'>): string {
  return `Draft for ${whom(draft)}`;
}

/** What a view of the drafts says when it has none. */
export function none(tab: (typeof DRAFTS)[number]): string {
  return {
    waiting: 'No draft waits for you.',
    sent: 'No draft was sent yet.',
    dismissed: 'No draft was dismissed yet.',
  }[tab];
}

/** What the user did with a draft. */
function verdict(as: Closed['as']): string {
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

/** The draft that is open beside the list, and the address that opened it. */
export interface Held {
  at: string;
  id: number | null;
}

/**
 * The draft that is open now. `id` is the one that the address names, or null for the first one
 * that is `listed`. It stays open while the address does, also when the user dealt with it or a run
 * added a newer one. If another draft took its place, the second click of a double click on
 * "Dismiss" would dismiss that one too, for good.
 */
export function keep(
  held: Held,
  { at, id }: Held,
  drafts: readonly Draft[],
  listed: readonly Draft[],
): Held {
  const there = (one: number | null) => drafts.find((draft) => draft.id === one);
  if (held.at === at && there(held.id)) return held;
  const next = (there(id) ?? listed[0])?.id ?? null;
  return held.at === at && held.id === next ? held : { at, id: next };
}

/** The number of drafts that were sent or dismissed. */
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
 * What there is to say of Signal, line by line: where it stands, what went wrong when the app
 * was asked, and then what a run would do or why none can begin now.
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
    said.push({
      text: halt(now) ?? pledge(signal.room, signal.limits, now.scheduledSender),
      problem: false,
    });
  }
  return said;
}

/**
 * True for a line of `told` that the user must see at once. Before the first run that is each of
 * them, because nobody was told yet what a run does and costs.
 */
const pressing = (now: Now, { text, problem }: Line) =>
  problem || now.atWork || !now.signal.last || text === halt(now);

/** The lines of `told` that stand in the open: what goes on, what failed, and what is in the way of a run. */
export function aloud(now: Now, zone?: string): Line[] {
  return told(now, zone).filter((line) => pressing(now, line));
}

/** The other lines, which the user can open: how a good run ended, and what the next one would do. */
export function aside(now: Now, zone?: string): Line[] {
  return told(now, zone).filter((line) => !pressing(now, line));
}

/**
 * The numbers of Signal. There are none when its record cannot be read: a 0 would be untrue.
 * `midnight` is the moment at which the day began.
 */
export function numbers(
  { drafts, limits, readable }: Signal,
  midnight: number,
  scheduledSender = false,
): Stat[] {
  if (!readable) return [];
  const resources = drafts.filter((draft) => draft.resource);
  const checked = resources.flatMap((d) => {
    const latest = d.backlink?.month ?? d.backlink?.week;
    return d.closed?.as === 'sent' && latest
      ? [{ before: d.backlink?.before.result, after: latest.result }]
      : [];
  });
  const comparable = checked.filter((row) => row.before === 'absent' && row.after !== 'unknown');
  const closed = drafts.filter((draft) => draft.closed);
  // As the engine counts it: a draft that is dated later than today counts for today.
  const today = drafts.filter((draft) => Date.parse(draft.added) >= midnight);
  return [
    {
      name: 'Drafts waiting for you',
      value: drafts.length - closed.length,
      of: scheduledSender ? undefined : limits.waiting,
      words: scheduledSender
        ? `Manual runs stop at ${limits.waiting}`
        : `Signal stops writing at ${limits.waiting}`,
    },
    {
      name: 'Written today',
      value: today.length,
      of: limits.day,
      words: `${limits.day} a day at most`,
    },
    {
      name: 'Sent',
      value: closed.filter((draft) => draft.closed?.as === 'sent').length,
      of: closed.length || undefined,
      words: closed.length ? tally(closed.length) : 'No draft was sent or dismissed yet',
    },
    ...(resources.length
      ? [
          {
            name: 'Resource outreach sent',
            value: resources.filter((d) => d.closed?.as === 'sent').length,
            of: resources.length,
            words:
              resources.filter((d) => !d.closed).length +
              ' waiting for review · ' +
              resources.filter((d) => d.closed?.as === 'dismissed').length +
              ' dismissed',
          },
        ]
      : []),
    ...(checked.length
      ? [
          {
            name: 'New backlinks observed',
            value: comparable.filter((row) => row.after === 'present').length,
            of: comparable.length || undefined,
            words:
              comparable.length +
              (comparable.length === 1 ? ' comparable article · ' : ' comparable articles · ') +
              (checked.length - comparable.length) +
              ' inconclusive',
          },
        ]
      : []),
  ];
}
