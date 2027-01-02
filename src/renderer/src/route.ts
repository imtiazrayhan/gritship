// Where the user is in the app, as one value, and its form in the address: `location.hash`. So a
// reload keeps the place, and a row that opens something is a plain link. Pure, so it can be
// tested without a window.
import type { AiState } from '../../shared/ai';
import type { Author } from '../../shared/board';
import type { Service } from '../../shared/mail';

export const FIVE = ['helm', 'radar', 'forge', 'beacon', 'signal'] as const;
/** An agent by what the address calls it: one of GritShip's five, or the number of one of the user's own. */
export type Who = (typeof FIVE)[number] | number;
/** Sentinel has an activity filter, but no agent page or chat. */
export type ActivityWho = Who | 'sentinel';

/** What the address calls the agent that a line of the log or a chat names. */
export const whoIs = <T extends ActivityWho>(doer: T | Author): T | number =>
  typeof doer === 'object' ? doer.id : doer;

export const TASKS = ['open', 'waiting', 'closed'] as const;
export const DRAFTS = ['waiting', 'sent', 'dismissed'] as const;
export const SERVICES = ['gmail', 'resend'] as const satisfies readonly Service[];
/** What names a conversation at its service, as far as an address can hold it. The app checks the rest. */
const TALK = /^[\w.:-]{1,120}$/;

const MEASUREMENTS = ['posthog', 'stripe', 'sentry', 'search'] as const;
export type Measurement = (typeof MEASUREMENTS)[number];
const SETTINGS = ['agents', 'metrics', 'connections'] as const;
export type SettingsTab = (typeof SETTINGS)[number];
/** A screen of one project. */
export type Place =
  /**
   * `chat` is the chat that is open in the card of the overview. Without it the card begins a new
   * chat with the chosen agent, or Team Chat when none is named.
   */
  | { on: 'overview'; chat?: number; agent?: Who }
  | { on: 'studio'; item?: { kind: 'task' | 'draft'; id: number } }
  | { on: 'progress' }
  | { on: 'team' }
  | { on: 'screens' }
  | { on: 'pulse' }
  | { on: 'tasks'; tab: (typeof TASKS)[number] }
  | { on: 'task'; id: number }
  | { on: 'new-task' }
  | { on: 'changes' }
  | { on: 'pulls'; review?: number }
  /** `id` is the draft that is open beside the list. Null opens the first one of the tab. */
  | { on: 'drafts'; tab: (typeof DRAFTS)[number]; id: number | null }
  /** `talk` is the conversation that is open beside the list. Null opens none. */
  | { on: 'mailbox'; talk: { service: Service; id: string } | null }
  /** `who` is the agent whose lines are shown. Null shows those of everyone. */
  | { on: 'activity'; who: ActivityWho | null }
  | { on: 'agent'; who: Who }
  | { on: 'new-agent' }
  | { on: 'chats'; agent?: Who }
  | { on: 'chat'; id: number; message?: number }
  | { on: 'settings'; tab?: SettingsTab; connect?: Measurement };

export type Route =
  | { at: 'projects' }
  | { at: 'tools' }
  | { at: 'preferences' }
  /** `name` is what the address says. The app compares it with the projects on this Mac. */
  | { at: 'project'; name: string; place: Place };

const OVERVIEW: Place = { on: 'overview' };

/** A number as the app gives them to tasks, drafts and agents, or null. */
const numbered = (text: string | undefined | null): number | null =>
  text && /^[1-9]\d{0,8}$/.test(text) ? Number(text) : null;

const oneOf = <T extends string>(all: readonly T[], text: string | null): T | null =>
  all.find((one) => one === text) ?? null;

const whoOf = (text: string | undefined | null): Who | null =>
  oneOf(FIVE, text ?? null) ?? numbered(text);

/** The place that a project address names. What it does not name in full falls back to the nearest whole screen. */
function placeOf([first, second, third]: readonly string[], asked: URLSearchParams): Place {
  switch (first) {
    case 'studio': {
      const id = numbered(third);
      return id && (second === 'task' || second === 'draft')
        ? { on: first, item: { kind: second, id } }
        : { on: first };
    }
    case 'progress':
    case 'team':
    case 'screens':
    case 'pulse':
      return { on: first };
    case 'tasks': {
      if (second === 'new') return { on: 'new-task' };
      const id = numbered(second);
      if (id) return { on: 'task', id };
      return { on: 'tasks', tab: oneOf(TASKS, asked.get('tab')) ?? 'open' };
    }
    case 'pulls': {
      const review = numbered(second);
      return review ? { on: first, review } : { on: first };
    }
    case 'changes':
      return { on: first };
    case 'settings': {
      const connect = oneOf(MEASUREMENTS, asked.get('connect'));
      if (connect) return { on: first, connect };
      const tab = oneOf(SETTINGS, asked.get('tab'));
      return tab ? { on: first, tab } : { on: first };
    }
    case 'drafts': {
      const tab = oneOf(DRAFTS, asked.get('tab')) ?? 'waiting';
      return { on: 'drafts', tab, id: numbered(second) };
    }
    case 'mailbox': {
      const service = oneOf(SERVICES, second ?? null);
      const id = third !== undefined && TALK.test(third) ? third : null;
      return { on: 'mailbox', talk: service && id ? { service, id } : null };
    }
    case 'activity': {
      const who = asked.get('who');
      return { on: 'activity', who: who === 'sentinel' ? who : whoOf(who) };
    }
    case 'agents': {
      if (second === 'new') return { on: 'new-agent' };
      const who = whoOf(second);
      return who ? { on: 'agent', who } : OVERVIEW;
    }
    case 'chats': {
      const id = numbered(second);
      const message = numbered(asked.get('message'));
      if (id) return { on: 'chat', id, ...(message ? { message } : {}) };
      const agent = whoOf(asked.get('agent'));
      return agent ? { on: first, agent } : { on: first };
    }
    default: {
      const chat = numbered(asked.get('chat'));
      if (chat) return { on: 'overview', chat };
      const agent = whoOf(asked.get('agent'));
      return agent ? { on: 'overview', agent } : OVERVIEW;
    }
  }
}

/** The text of a part of an address, or null when it is no such text: decodeURIComponent throws then. */
function plain(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}

/** Reads an address. It never fails: the user can type one, and an older app can have written it. */
export function routeOf(hash: string): Route {
  const [path = '', query = ''] = hash.replace(/^#\/?/, '').split('?', 2);
  const [first, name = '', ...rest] = path.split('/');
  if (first === 'tools') return { at: 'tools' };
  if (first === 'preferences') return { at: 'preferences' };
  const called = first === 'p' ? plain(name) : null;
  if (!called) return { at: 'projects' };
  return { at: 'project', name: called, place: placeOf(rest, new URLSearchParams(query)) };
}

/** What stands in the address after the name of the project. The first tab and "everyone" are not named. */
function pathOf(place: Place): string {
  switch (place.on) {
    case 'overview':
      if (place.chat) return `?chat=${place.chat}`;
      return place.agent ? `?agent=${place.agent}` : '';
    case 'studio':
      return place.item ? `/studio/${place.item.kind}/${place.item.id}` : '/studio';
    case 'progress':
    case 'team':
    case 'screens':
    case 'pulse':
      return '/' + place.on;
    case 'chats':
      return place.agent ? '/chats?agent=' + place.agent : '/chats';
    case 'chat':
      return `/chats/${place.id}` + (place.message ? `?message=${place.message}` : '');
    case 'tasks':
      return place.tab === 'open' ? '/tasks' : `/tasks?tab=${place.tab}`;
    case 'task':
      return `/tasks/${place.id}`;
    case 'new-task':
      return '/tasks/new';
    case 'drafts': {
      const path = place.id ? `/drafts/${place.id}` : '/drafts';
      return place.tab === 'waiting' ? path : `${path}?tab=${place.tab}`;
    }
    case 'mailbox':
      return place.talk ? `/mailbox/${place.talk.service}/${place.talk.id}` : '/mailbox';
    case 'activity':
      return place.who ? `/activity?who=${place.who}` : '/activity';
    case 'agent':
      return `/agents/${place.who}`;
    case 'new-agent':
      return '/agents/new';
    case 'changes':
      return '/changes';
    case 'pulls':
      return place.review ? '/pulls/' + place.review : '/pulls';
    case 'settings':
      if (place.connect) return '/settings?connect=' + place.connect;
      return place.tab ? '/settings?tab=' + place.tab : '/settings';
  }
}

/** The address of a route, for `href`. Reading it gives the same route again. */
export function hashOf(route: Route): string {
  if (route.at !== 'project') return `#/${route.at}`;
  return `#/p/${encodeURIComponent(route.name)}${pathOf(route.place)}`;
}

/** The address of a place in a project. */
export const to = (name: string, place: Place): string => hashOf({ at: 'project', name, place });

// Saved projects and stop controls remain usable when a tool signs out.
export function shown(
  asked: Route | null,
  ai: AiState | null,
  failed: boolean,
  saved = false,
  empty = false,
): Route | null {
  if (!ai && !failed) return null;
  if (ai && empty && (!asked || asked.at === 'projects')) return { at: 'projects' };
  if (!ai || (!ai.models && !saved)) return { at: 'tools' };
  return asked ?? { at: 'projects' };
}

/**
 * The address of a screen without its view. A tab, a filter, and the draft or the conversation
 * that is open change only the view, so the page stays where the user scrolled it to.
 */
export function screenOf(route: Route): string {
  if (route.at !== 'project') return hashOf(route);
  const { name, place } = route;
  if (place.on === 'overview') return to(name, { on: 'overview' });
  if (place.on === 'chats') return to(name, { on: 'chats' });
  if (place.on === 'settings') return to(name, { on: 'settings' });
  if (place.on === 'tasks') return to(name, { on: 'tasks', tab: 'open' });
  if (place.on === 'drafts') return to(name, { on: 'drafts', tab: 'waiting', id: null });
  if (place.on === 'mailbox') return to(name, { on: 'mailbox', talk: null });
  if (place.on === 'activity') return to(name, { on: 'activity', who: null });
  return to(name, place);
}

/**
 * The numbers that are in a project now: of its tasks, of its drafts, of the agents of the
 * user's own and of its chats. Each is null until the app said what is there.
 */
export interface There {
  tasks: readonly number[] | null;
  drafts: readonly number[] | null;
  agents: readonly number[] | null;
  chats: readonly number[] | null;
}

/**
 * The place that an address leads to in the project as it is. For a task, an agent or a chat that
 * is gone it is the screen that listed it, and for a draft that is gone it is the first one of its
 * tab. The card of the overview begins a new chat in place of one that is gone. Until the app
 * said what is there, the place stays: a reload must not lose it.
 */
export function landed(place: Place, there: There): Place {
  const gone = (all: readonly number[] | null, id: number) => all !== null && !all.includes(id);
  if (place.on === 'task' && gone(there.tasks, place.id)) return { on: 'tasks', tab: 'open' };
  if (place.on === 'agent' && typeof place.who === 'number' && gone(there.agents, place.who)) {
    return { on: 'overview' };
  }
  if (place.on === 'drafts' && place.id !== null && gone(there.drafts, place.id)) {
    return { ...place, id: null };
  }
  if (place.on === 'chat' && gone(there.chats, place.id)) return { on: 'chats' };
  if (place.on === 'overview' && place.chat && gone(there.chats, place.chat)) {
    return { on: 'overview' };
  }
  return place;
}
