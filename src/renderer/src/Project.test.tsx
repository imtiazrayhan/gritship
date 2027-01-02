// What a project draws at each address, as text without a window. What a screen holds is tested
// with the parts of that screen.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Project } from '../../shared/project';
import { filled, helm } from './agentsFixture';
import { after, type Desk, type Facts, type Said, type State } from './desk';
import { BROKEN } from './owning';
import { View } from './Project';
import type { Place } from './route';

const project: Project = {
  name: 'thing',
  folder: '~/thing',
  repo: 'https://github.com/o/thing',
  site: null,
};
const at = '2026-12-20T09:00:00.000Z';
// Each record is whole, as the app sends it: a screen may read any field of one that is there.
const ai: AiState = {
  claude: { version: '9.9.9', current: true, signedIn: true, plan: 'max', said: null, ready: true },
  agy: { version: null, signedIn: null, said: null, ready: false, limits: null, limitsWhy: null },
  models: { board: ['a-model'], coder: ['a-model'], reviewer: ['a-model'] },
};
const facts: Facts = {
  profile: {
    found: {
      about: '',
      audience: '',
      stack: [],
      agents: [],
      read: at,
      by: 'claude',
      corrected: false,
    },
  },
  board: {
    tasks: [
      {
        id: 9,
        key: 'fix-the-login',
        title: 'Fix the login',
        priority: 'p2',
        auto: true,
        why: '',
        evidence: '',
        todo: '',
        done: '',
        added: at,
        by: 'claude',
      },
    ],
    last: null,
    running: false,
    room: 5,
    limits: { open: 40, run: 5 },
  },
  helm: null,
  forge: { task: null, step: null },
  beacon: null,
  signal: {
    drafts: [],
    last: null,
    running: false,
    room: 5,
    readable: true,
    limits: { day: 5, waiting: 10 },
  },
  agents: {
    agents: [
      {
        id: 2,
        name: 'Issue reader',
        assignment: 'Read the issues.',
        added: at,
        often: 'week',
        github: false,
        gmail: false,
        last: null,
        running: false,
      },
    ],
    readable: true,
    limits: { agents: 5, name: { least: 1, most: 40 }, assignment: { least: 1, most: 2000 } },
  },
  log: [],
  chats: {
    chats: [
      {
        id: 4,
        who: 'radar',
        answering: false,
        messages: [
          { by: 'you', at, text: 'How is the login made?' },
          { by: 'agent', at, text: 'With a link by mail.', model: 'claude' },
        ],
      },
    ],
    directions: [],
    readable: true,
    limits: { message: 2000, messages: 100 },
  },
  release: null,
  services: null,
  mail: [],
};
const drawn = (
  place: Place,
  known: object = {},
  said: Partial<Said> = {},
  of: Project = project,
  doing: State['doing'] = {},
) => {
  const state: State = { facts: { ...facts, ...known } as Facts, doing, said, posted: {} };
  const desk = { project: of, acts: {} } as unknown as Desk;
  return renderToStaticMarkup(
    <View
      desk={desk}
      state={state}
      ai={ai}
      place={place}
      projects={[of, { ...of, name: 'other' }]}
    />,
  );
};
/** The title of a screen, without the dot of an agent. */
const title = (html: string) =>
  [...html.matchAll(/<h1[^>]*>(?:<span[^>]*><\/span>)?([^<]*)<\/h1>/g)].map(([, text]) => text);

const places: [Place, string][] = [
  [{ on: 'studio' }, 'Review queue'],
  [{ on: 'screens' }, 'All screens'],
  [{ on: 'progress' }, 'Progress'],
  [{ on: 'team' }, 'Agents'],
  [{ on: 'pulse' }, 'Pulse'],
  [{ on: 'overview' }, 'Today'],
  [{ on: 'overview', chat: 4 }, 'Today'],
  [{ on: 'chats' }, 'Ask'],
  [{ on: 'chat', id: 4 }, 'Chat with Radar'],
  [{ on: 'tasks', tab: 'waiting' }, 'Work'],
  [{ on: 'task', id: 9 }, 'Fix the login'],
  [{ on: 'new-task' }, 'Add task'],
  [{ on: 'changes' }, 'Changes'],
  [{ on: 'pulls' }, 'Pull requests'],
  [{ on: 'drafts', tab: 'waiting', id: null }, 'Drafts'],
  [{ on: 'mailbox', talk: null }, 'Mailbox'],
  [{ on: 'activity', who: null }, 'Activity'],
  [{ on: 'agent', who: 'helm' }, 'Helm'],
  [{ on: 'agent', who: 'radar' }, 'Radar'],
  [{ on: 'agent', who: 'forge' }, 'Forge'],
  [{ on: 'agent', who: 'beacon' }, 'Beacon'],
  [{ on: 'agent', who: 'signal' }, 'Signal'],
  [{ on: 'agent', who: 2 }, 'Issue reader'],
  [{ on: 'new-agent' }, 'Add agent'],
  [{ on: 'settings' }, 'Settings'],
];

describe('View', () => {
  it('keeps Today in the sidebar and opens Progress from the top bar', () => {
    const html = drawn({ on: 'progress' });
    expect(html).toMatch(
      /href="#\/p\/thing\/progress" aria-current="page">.*?<\/svg>Progress<\/a>/,
    );
    expect(html).toContain('>Today</span>');
    expect(html).not.toContain('>Harbor</a>');
  });

  it('waits to offer the review queue until the project can have work to review', () => {
    const html = drawn({ on: 'overview' }, { profile: { found: null } });
    expect(html).not.toContain('href="#/p/thing/studio"');
    expect(html).toContain('href="#/p/thing/screens"');
  });

  it('names the review queue, the screen directory and the agents link in the workspace', () => {
    const html = drawn({ on: 'studio' });
    expect(html).toMatch(
      /href="#\/p\/thing\/studio"[^>]*aria-current="page">.*?<\/svg>Review queue<\/a>/,
    );
    expect(html).toMatch(/href="#\/p\/thing\/screens"[^>]*>.*?<\/svg>All screens<\/a>/);
    expect(drawn({ on: 'settings' })).toMatch(
      /href="#\/p\/thing\/team"[^>]*>.*?<\/svg>Agents<\/a>/,
    );
  });

  it('offers the other project in the sidebar on every project screen', () => {
    for (const [place] of places) {
      expect(drawn(place), place.on).toMatch(/<nav class="side".*href="#\/p\/other">other<\/a>/);
    }
  });

  it('has one title for each place, also before the app said anything', () => {
    const unknown = Object.fromEntries(Object.keys(facts).map((part) => [part, null]));
    for (const [place, name] of places) {
      expect(title(drawn(place)), place.on).toEqual([name]);
      expect(
        title(drawn(place, { ...unknown, forge: facts.forge })),
        `${place.on}, not known yet`,
      ).toHaveLength(1);
    }
  });

  it('says that a task or an agent is gone, and links to the list that had it', () => {
    const task = drawn({ on: 'task', id: 7 });
    expect(title(task)).toEqual(['Task 7']);
    expect(task).toContain('This task is not on the board any more.');
    expect(task).toMatch(/<main>.*href="#\/p\/thing\/tasks".*<\/main>/);

    const agent = drawn({ on: 'agent', who: 5 });
    expect(title(agent)).toHaveLength(1);
    expect(agent).toContain('This agent is not in the project any more.');
    expect(agent).toMatch(/<main>.*href="#\/p\/thing".*<\/main>/);
  });

  it('does not say that an agent is gone when the record of the agents cannot be read', () => {
    const agents = { ...facts.agents, agents: [], readable: false };
    const html = drawn({ on: 'agent', who: 2 }, { agents });
    expect(title(html)).toEqual(['Agent 2']);
    expect(html).not.toContain('This agent is not in the project any more.');
    expect(html).toContain(`<p class="note problem">${BROKEN} <a href="#/p/thing">`);
  });

  it('does not say so before the app said what is there', () => {
    expect(drawn({ on: 'task', id: 7 }, { board: null })).not.toContain('any more');
    expect(drawn({ on: 'agent', who: 5 }, { agents: null })).not.toContain('any more');
    expect(drawn({ on: 'chat', id: 7 }, { chats: null })).not.toContain('any more');
  });

  it('says that a chat is gone, and links to the list of the chats', () => {
    const chat = drawn({ on: 'chat', id: 7 });
    expect(title(chat)).toEqual(['Chat 7']);
    expect(chat).toContain('This chat is not in the project any more.');
    expect(chat).toMatch(/<main>.*href="#\/p\/thing\/chats".*Back to Ask<\/a>.*<\/main>/);
    // The card of the overview begins a new chat in its place.
    const card = drawn({ on: 'overview', chat: 7 });
    expect(card).not.toContain('any more');
    expect(card).toContain('aria-label="The message goes to: Team Chat"');
    expect(drawn({ on: 'overview', agent: 'helm' })).toContain(
      'aria-label="The message goes to: Helm"',
    );
    // A file that cannot be read tells of no chat that it is gone.
    const unreadable = { ...facts.chats, chats: [], readable: false };
    expect(drawn({ on: 'chat', id: 7 }, { chats: unreadable })).not.toContain('any more');
  });

  it('sends the user of a project that was not read to the overview, where it is read', () => {
    const unread = { profile: { found: null } };
    const words = 'GritShip has not read this project yet.';

    for (const [place, name] of places) {
      const html = drawn(place, unread);
      const here = place.on === 'overview' || place.on === 'settings' || place.on === 'screens';
      expect(html.includes(words), place.on).toBe(!here);
      if (!here) expect(html).toMatch(/<main>.*href="#\/p\/thing".*<\/main>/);
      // The title stays, so the sidebar and the screen name the same thing.
      if (place.on !== 'task') expect(title(html)).toEqual([name]);
    }
    // Until the app answered, nobody knows whether it was read.
    expect(drawn({ on: 'changes' }, { profile: null })).not.toContain(words);
  });

  it('asks nobody to have a project read that is being read', () => {
    const unread = { profile: { found: null } };
    expect(drawn({ on: 'tasks', tab: 'open' }, unread)).toContain(
      'Open Today to read this project</a>',
    );
    const html = drawn({ on: 'tasks', tab: 'open' }, unread, {}, project, { read: 'read' });
    expect(html).toContain('GritShip has not read this project yet.');
    expect(html).toContain('Show Today</a>');
    expect(html).not.toContain('Open Today to read this project');
  });

  // A refusal goes away when a screen that shows it is left. If the two did not agree on what a
  // screen shows, one would be lost before anybody read it.
  it('shows what was said of a press on each screen that takes it away, and on no other', () => {
    const known = {
      helm,
      release: { on: false, url: null },
      services: { github: false, gmail: false, speed: false },
    };
    const text = 'It was not done.';
    const website = { ...project, repo: null, site: 'https://www.example.com/' };
    const all: [Partial<Said>, Project][] = [
      [{ helm: { text, problem: true } }, project],
      [{ helm: { text, problem: false } }, project],
      [{ helm: { text, problem: true } }, website],
      [{ task: { at: 9, text } }, project],
      [{ task: { at: null, text } }, project],
      [{ tend: { at: 2, text } }, project],
      [{ tend: { at: null, text } }, project],
      [{ release: text }, project],
      [{ script: text }, project],
      [{ services: { at: 'speed', text } }, project],
      [{ draft: { at: 3, text } }, project],
      [{ mail: { at: 'gmail', text } }, project],
      [{ mailbox: text }, project],
      [{ chat: { at: 4, text } }, project],
      [{ chat: { at: null, text } }, project],
    ];
    for (const [said, of] of all) {
      for (const [place, name] of places) {
        const goes = Object.keys(after(said, place, of)).length === 0;
        const shows = drawn(place, known, said, of).includes(text);
        expect(shows, `${JSON.stringify(said)} on ${name}`).toBe(goes);
      }
    }
  });

  describe('while the owner is asked whether Forge starts the work', () => {
    const release = { on: false, url: null };
    const asked = { release, helm: { ...helm, asks: true } };
    const banner = (html: string) =>
      /<section class="panel start-forge"[\s\S]*?<\/section>/.exec(html)?.[0] ?? '';

    it('shows a non-blocking banner on each screen of the project with Start, Review tasks, and Leave off', () => {
      for (const [place, name] of places) {
        const html = drawn(place, asked);
        expect(html.match(/class="panel start-forge"/g), name).toHaveLength(1);
        expect(title(html), name).toEqual([name]);
        const box = banner(html);
        // Helm has Beacon run here, so the answer is for its content tasks too.
        expect(filled(box), name).toEqual([['Start both now', true]]);
        expect(
          [...box.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([, words]) => words),
        ).toEqual(['Start both now', 'Leave both off']);
        expect(box).toContain('href="#/p/thing/tasks"');
        expect(box).toContain('Review tasks first');
      }
    });

    it('names Forge alone where Helm does not have Beacon run', () => {
      const off = { ...asked, helm: { ...asked.helm, beacon: { ...helm.beacon, on: false } } };
      const box = banner(drawn({ on: 'overview' }, off));
      expect(box).toContain('Start Forge now');
      expect(box).toContain('Leave Forge off');
      expect(box).not.toContain('Beacon');
    });

    it('names the banner by its title, and has it described by what follows from a yes', () => {
      const box = banner(drawn({ on: 'overview' }, asked));
      const [, name, words] =
        /^<section class="panel start-forge" role="region" aria-labelledby="(.*?)" aria-describedby="(.*?)"/.exec(
          box,
        )!;
      expect(box).toContain(`<h2 id="${name}">Start the work?</h2>`);
      expect(box).toContain(`<div id="${words}" class="words"><p>Your agents found one task.`);
    });

    it('takes no second answer while the first one is on its way', () => {
      const box = banner(drawn({ on: 'overview' }, asked, {}, project, { answer: true }));
      expect(box.match(/<button[^>]*disabled=""/g)).toHaveLength(2);
    });

    it('says in the banner why an answer did not reach the app', () => {
      const text = 'It was not done.';
      expect(banner(drawn({ on: 'changes' }, asked, { answer: text }))).toContain(
        `<p class="note problem">${text}</p>`,
      );
    });

    it('has none while nobody is asked', () => {
      expect(drawn({ on: 'overview' }, { release, helm })).not.toContain('start-forge');
    });
  });
});
