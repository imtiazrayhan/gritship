// A project as the tests of the screens of Helm, Radar, Forge and Beacon see it. Only tests import it.
import type { Entry } from '../../shared/activity';
import type { AiState } from '../../shared/ai';
import type { Ran, Task } from '../../shared/board';
import type { Helm } from '../../shared/helm';
import type { Project } from '../../shared/project';
import type { Desk, Facts, Screen, State } from './desk';

/** A moment by the clock of this Mac, on the 25th of December 2026, a Friday, or on another day of it. */
export const at = (clock: string, date = 25) =>
  new Date(2026, 11, date, ...(clock.split(':').map(Number) as [number, number])).toISOString();
/** The moment at which the tests look. */
export const NOW = new Date(at('13:41'));

export const task = (id: number, more: Partial<Task> = {}): Task => ({
  id,
  key: `task-${id}`,
  title: `The title of ${id}`,
  priority: 'p2',
  auto: true,
  why: '',
  evidence: '',
  todo: '',
  done: '',
  added: at('10:05', 20),
  by: 'claude',
  ...more,
});
export const ran = (when: string, added: number, summary: string): Ran => ({
  ok: true,
  at: when,
  by: 'claude',
  added,
  summary,
});

export const helm: Helm = {
  on: true,
  busy: false,
  looks: at('13:47'),
  waits: [],
  rounds: [],
  radar: { on: true, next: { ok: true, at: at('10:05', 26) } },
  beacon: { on: true, next: { ok: true, at: at('13:00', 30) } },
  signal: { on: false, next: { ok: true, at: null } },
  agents: [],
  forge: { on: true, next: 3, today: 2, again: null },
  pace: {
    every: 10,
    stale: 24,
    quiet: 6,
    few: 5,
    beacon: 7,
    signal: 24,
    drafts: 5,
    retry: 30,
    tries: 3,
    once: 5,
    day: 3,
    idle: 5,
  },
};

const facts: Facts = {
  profile: {
    found: {
      ...{ about: '', audience: '', stack: [], agents: [], corrected: false },
      ...{ read: at('09:00', 1), by: 'claude' },
    },
  },
  board: {
    tasks: [],
    last: null,
    running: false,
    room: 5,
    limits: { open: 40, run: 5 },
  },
  helm,
  forge: { task: null, step: null },
  beacon: { last: null, topics: null, running: false, limits: { run: 3, waiting: 3 } },
  signal: null,
  agents: null,
  log: [] as Entry[],
  chats: {
    chats: [],
    directions: [],
    readable: true,
    limits: { message: 2000, messages: 100, directions: 10, direction: 800 },
  },
  release: { on: false, url: 'https://thing.example/' },
  services: null,
  mail: null,
};

const tool = { version: '9.9.9', signedIn: true, said: null, ready: true };
const ai: AiState = {
  claude: { ...tool, current: true, plan: 'max' },
  agy: { ...tool, version: null, ready: false, limits: null, limitsWhy: null },
  models: { board: ['a-model'], coder: ['a-model'], reviewer: ['a-model'] },
};
const project: Project = {
  name: 'thing',
  folder: '~/.gritship/projects/thing',
  repo: 'https://github.com/owner/thing',
  site: null,
};
export const website: Project = { ...project, repo: null, site: 'https://www.example.com/' };

/** What a screen gets, with what differs from the project above. */
export const screen = (
  known: Partial<Facts> = {},
  more: Partial<Pick<State, 'doing' | 'said'>> & { project?: Project; ai?: Partial<AiState> } = {},
): Screen => ({
  desk: { project: more.project ?? project, acts: {} } as unknown as Desk,
  state: {
    facts: { ...facts, ...known },
    doing: more.doing ?? {},
    said: more.said ?? {},
    posted: {},
  },
  ai: { ...ai, ...more.ai },
});

/** What the app said of nothing yet. */
export const unknown = Object.fromEntries(
  Object.keys(facts)
    .filter((part) => part !== 'forge')
    .map((part) => [part, null]),
) as Partial<Facts>;

const plain = (html: string) => html.replaceAll('&quot;', '"').replaceAll('&#x27;', "'");
const text = (html: string) => plain(html.replace(/<[^>]*>/g, ''));

/** The numbers of a screen, each as its name, its value and its words. */
export const numbers = (html: string) =>
  [...html.matchAll(/<dt>(.*?)<\/dt><dd class="number">(.*?)<\/dd><dd>(.*?)<\/dd>/g)].map(
    ([, ...parts]) => parts.map(text),
  );
/** The filled buttons, each as its words and whether it can be pressed. */
export const filled = (html: string) =>
  [...html.matchAll(/<button[^>]*class="button primary"([^>]*)>(.*?)<\/button>/g)].map(
    ([, rest = '', words = '']) => [text(words), !rest.includes('disabled')],
  );
/** The switches, each as its label and whether it is on. */
export const switches = (html: string) =>
  [...html.matchAll(/role="switch"[^>]*aria-checked="(\w+)" aria-label="([^"]*)"/g)].map(
    ([, on, label]) => [label, on === 'true'],
  );
/** The text that a reader sees while every part that can be opened is closed. */
export const seen = (html: string) =>
  text(
    html
      .replace(/<details[^>]*><summary[^>]*>(.*?)<\/summary>.*?<\/details>/g, '$1 ')
      .replace(/<\/(p|h\d|span|dt|dd|li|a|button)>/g, ' '),
  );
/** All text of a screen, also what is folded away. */
export const whole = (html: string) => plain(html);
