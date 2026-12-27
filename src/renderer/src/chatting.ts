// The words of the chats: how a chat is called, why a message was not taken, why an agent did not
// answer, and what a message led to. Pure, so it can be tested without a window.
import type { Task, Unrun } from '../../shared/board';
import type { Chat, Led, Message, Partner, Unanswered, Undone, Untaken } from '../../shared/chat';
import type { Unstarted } from '../../shared/forge';
import type { Draft, Unsought } from '../../shared/signal';
import { refusal as unstarted } from './forging';
import { clock, moment } from './planning';
import { trouble } from './reading';
import type { Who } from './route';
import { reason as signals } from './signaling';
import { unrun, when } from './telling';

/** The agent of a chat as an address names it. */
export const whoOf = (who: Partner): Who => (typeof who === 'string' ? who : who.id);

/** When something was said: the clock today, and the day with the clock before that. */
export const saidAt = (at: string, now = new Date()): string =>
  /^\d\d:/.test(when(at, now)) ? clock(at) : moment(at);

/** When a chat began, under its title. */
export const started = (at: string, now = new Date()): string =>
  /^\d\d:/.test(when(at, now)) ? `Started today at ${clock(at)}` : `Started on ${moment(at)}`;

/** What a chat is called in a list: the message that it began with, as one line. */
export const titleOf = (chat: Pick<Chat, 'messages'>): string =>
  (chat.messages[0]?.text ?? '').replace(/\s+/g, ' ');

/** The newest words of a chat, as one line: an answer, or the message that waits for one. */
export function lastOf(chat: Pick<Chat, 'messages'>, name: string): string {
  const last = chat.messages.at(-1);
  if (!last) return '';
  if (last.by === 'you') return `You: ${last.text.replace(/\s+/g, ' ')}`;
  return `${name}: ${last.text ? last.text.replace(/\s+/g, ' ') : 'No answer.'}`;
}

/** Why a message was not taken. */
export function untaken(why: Untaken, detail: string | null): string {
  switch (why) {
    case 'unknown':
    case 'failed':
      return trouble(why, detail);
    case 'unreadable':
      return UNREADABLE;
    case 'gone':
      return 'This chat, or its agent, is not in the project any more. Start a new chat.';
    case 'empty':
      return 'Write a few words first.';
    case 'busy':
      return 'The agent still answers your last message.';
    case 'full':
      return `This chat has ${detail ?? 'too many'} messages, and it takes no more. Start a new chat.`;
  }
}

/** What a screen says while the chats cannot be read. */
export const UNREADABLE =
  'The file chat.json in the folder of this project cannot be read, so no message can be sent. Correct the file or move it away, then try again.';

/** Why an agent did not answer. */
export function unanswered(
  name: string,
  { why, detail }: NonNullable<Extract<Message, { by: 'agent' }>['failed']>,
): string {
  const said = detail ? `: "${detail}"` : '';
  switch (why as Unanswered) {
    case 'ai':
    case 'web':
      return trouble(why as 'ai' | 'web', detail);
    case 'unread':
      return 'GritShip has not read this project yet, so no agent can answer.';
    case 'later':
      return `No AI could answer now${said}. Send the message again later.`;
    case 'failed':
      return `${name} could not answer${said}. Send the message again.`;
  }
}

const FORGE: readonly Unstarted[] = [
  'unknown',
  'gone',
  'repo',
  'closed',
  'owner',
  'kind',
  'busy',
  'ai',
  'fetch',
  'space',
  'failed',
];

const RUN: readonly Unrun[] = ['unknown', 'ai', 'web', 'unread', 'full'];
const SEARCH: readonly Unsought[] = [
  ...(['unknown', 'ai', 'web', 'unread', 'full'] as const),
  ...(['unreadable', 'day'] as const),
];

/** Why a run did not begin, as the screen of its agent says it. Null for a reason that it does not know. */
function refused(who: Partner, why: Undone, detail: string | null): string | null {
  if (who === 'signal') {
    const known = SEARCH.find((one) => one === why);
    return known ? signals(known, detail) : null;
  }
  const known = RUN.find((one) => one === why);
  return known && who !== 'helm' && who !== 'forge' ? unrun(who, known, detail) : null;
}

/** Why GritShip did not do what a message asked for. */
function undone(led: Extract<Led, { did: 'not' }>, name: string, partner: Partner): string {
  const { what, task, why, detail } = led;
  const said = detail ? `: "${detail}"` : '';
  if (what === 'begin') {
    const worker = led.worker ?? 'forge';
    const who = worker === 'beacon' ? 'Beacon' : 'Forge';
    const reason = FORGE.find((one) => one === why) ?? 'failed';
    return `${who} did not begin${task ? ` on task ${task}` : ''}. ${unstarted(reason, detail, worker)}`;
  }
  if (why === 'gone') {
    return what === 'run'
      ? `${name} is not in the project any more, so no run began.`
      : `No task has the number ${task ?? 'that the agent gave'}, so nothing was written.`;
  }
  if (what === 'keep') {
    if (why === 'many') {
      return `Not kept: ${name} has ${detail ?? 'too many'} directions, and takes no more. Remove one first.`;
    }
    if (why === 'long') return `Not kept: a direction has at most ${detail ?? 'a few'} letters.`;
    return `Not kept${said}.`;
  }
  if (what === 'run') {
    if (why === 'busy') {
      return `No new run: ${name} runs already. Send this again when that run has ended.`;
    }
    const because = refused(partner, why, detail);
    return because ? `No run began. ${because}` : `No run began${said}.`;
  }
  if (what === 'note') {
    if (why === 'full') {
      return `Not written: task ${task} has ${detail ?? 'too many'} comments, and it takes no more.`;
    }
    if (why === 'long') return `Not written: a comment has at most ${detail ?? 'a few'} letters.`;
    return `Not written under task ${task}${said}.`;
  }
  return why === 'long'
    ? `Not added: a task takes at most ${detail ?? 'a few'} letters.`
    : `Not added as a task${said}.`;
}

/** What a button does that GritShip waits for. */
export const asked = ({ what, task, worker }: Extract<Led, { did: 'asks' }>): string =>
  what === 'begin'
    ? `Have ${worker === 'beacon' ? 'Beacon' : 'Forge'} begin on task ${task}`
    : `Write it under task ${task}`;

/** One line under an answer: what it says, and whether it says that something went wrong. */
export interface Came {
  text: string;
  /** True for what was not done. */
  problem: boolean;
  /** The task that the line names, for a link to it. */
  task: number | null;
}

/**
 * What a message led to, in a few words. `name` is what the agent `who` of the chat is called. Null for what the screen
 * shows in another way: a run that goes on or that added something, and a button.
 */
export function came(led: Led, name: string, who: Partner): Came | null {
  switch (led.did) {
    case 'kept':
      return {
        text: `Kept as a direction for ${led.all ? 'all agents' : name}`,
        problem: false,
        task: null,
      };
    case 'noted':
      return {
        text: `Written under task ${led.task} as your comment`,
        problem: false,
        task: led.task,
      };
    case 'added':
      return { text: `Added as task ${led.task}`, problem: false, task: led.task };
    case 'began':
      return {
        text: `${led.worker === 'beacon' ? 'Beacon' : 'Forge'} began on task ${led.task}`,
        problem: false,
        task: led.task,
      };
    case 'not':
      return { text: undone(led, name, who), problem: true, task: led.task };
    case 'ran':
    case 'asks':
      return null;
  }
}

/**
 * The tasks that a run added: the ones of its agent that carry the moment of its end, or the one of
 * the look for new pages, which is the second part of a run of Beacon.
 */
export function added(
  tasks: readonly Task[],
  who: Partner,
  ended: string,
  proposed = ended,
): Task[] {
  return tasks.filter(
    ({ added: at, by, agent }) =>
      (at === ended || at === proposed) &&
      by !== 'you' &&
      (who === 'radar'
        ? agent === undefined
        : who === 'beacon'
          ? agent === 'growth'
          : typeof who === 'object' && typeof agent === 'object' && agent.id === who.id),
  );
}

/** The drafts that a run of Signal added. */
export const drafted = (drafts: readonly Draft[], ended: string): Draft[] =>
  drafts.filter(({ added: at }) => at === ended);
