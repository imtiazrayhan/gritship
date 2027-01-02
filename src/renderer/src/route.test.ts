import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import {
  hashOf,
  landed,
  routeOf,
  screenOf,
  shown,
  to,
  type Place,
  type Route,
  type There,
} from './route';

const places: [Place, string][] = [
  [{ on: 'overview' }, ''],
  [{ on: 'studio' }, '/studio'],
  [{ on: 'studio', item: { kind: 'draft', id: 4 } }, '/studio/draft/4'],
  [{ on: 'studio', item: { kind: 'task', id: 8 } }, '/studio/task/8'],
  [{ on: 'progress' }, '/progress'],
  [{ on: 'team' }, '/team'],
  [{ on: 'pulse' }, '/pulse'],
  [{ on: 'screens' }, '/screens'],
  [{ on: 'overview', chat: 7 }, '?chat=7'],
  [{ on: 'overview', agent: 'helm' }, '?agent=helm'],
  [{ on: 'overview', agent: 'radar' }, '?agent=radar'],
  [{ on: 'overview', agent: 4 }, '?agent=4'],
  [{ on: 'chats' }, '/chats'],
  [{ on: 'chats', agent: 'radar' }, '/chats?agent=radar'],
  [{ on: 'chat', id: 7 }, '/chats/7'],
  [{ on: 'chat', id: 7, message: 3 }, '/chats/7?message=3'],
  [{ on: 'tasks', tab: 'open' }, '/tasks'],
  [{ on: 'tasks', tab: 'closed' }, '/tasks?tab=closed'],
  [{ on: 'task', id: 9 }, '/tasks/9'],
  [{ on: 'new-task' }, '/tasks/new'],
  [{ on: 'changes' }, '/changes'],
  [{ on: 'pulls' }, '/pulls'],
  [{ on: 'pulls', review: 24 }, '/pulls/24'],
  [{ on: 'drafts', tab: 'waiting', id: null }, '/drafts'],
  [{ on: 'drafts', tab: 'sent', id: 3 }, '/drafts/3?tab=sent'],
  [{ on: 'mailbox', talk: null }, '/mailbox'],
  [
    { on: 'mailbox', talk: { service: 'gmail', id: '1278455344230334865' } },
    '/mailbox/gmail/1278455344230334865',
  ],
  [{ on: 'activity', who: null }, '/activity'],
  [{ on: 'activity', who: 'forge' }, '/activity?who=forge'],
  [{ on: 'activity', who: 'sentinel' }, '/activity?who=sentinel'],
  [{ on: 'activity', who: 2 }, '/activity?who=2'],
  [{ on: 'agent', who: 'radar' }, '/agents/radar'],
  [{ on: 'agent', who: 4 }, '/agents/4'],
  [{ on: 'new-agent' }, '/agents/new'],
  [{ on: 'settings' }, '/settings'],
  [{ on: 'settings', tab: 'agents' }, '/settings?tab=agents'],
  [{ on: 'settings', tab: 'metrics' }, '/settings?tab=metrics'],
  [{ on: 'settings', tab: 'connections' }, '/settings?tab=connections'],
  [{ on: 'settings', connect: 'stripe' }, '/settings?connect=stripe'],
  [{ on: 'settings', connect: 'search' }, '/settings?connect=search'],
];

describe('the address of a screen', () => {
  it('names each screen, and leads back to it', () => {
    for (const [place, path] of places) {
      const hash = to('example.com-8080', place);
      expect(hash).toBe(`#/p/example.com-8080${path}`);
      expect(routeOf(hash)).toEqual({ at: 'project', name: 'example.com-8080', place });
    }
    for (const route of [
      { at: 'projects' },
      { at: 'tools' },
      { at: 'preferences' },
    ] satisfies Route[]) {
      expect(routeOf(hashOf(route))).toEqual(route);
    }
  });

  it('keeps every name of a project apart from the rest of the address', () => {
    for (const name of ['a b', 'a/b?tab=closed', '100%', 'ä#1']) {
      expect(routeOf(to(name, { on: 'task', id: 1 }))).toEqual({
        at: 'project',
        name,
        place: { on: 'task', id: 1 },
      });
    }
  });

  it('falls back to the nearest whole screen when it cannot be read', () => {
    for (const hash of ['', '#', '#/', '#/nothing', '#/p', '#/p/', '#/p/%E0%A4%A']) {
      expect(routeOf(hash), hash).toEqual({ at: 'projects' });
    }
    const place = (rest: string) => {
      const route = routeOf(`#/p/x/${rest}`);
      return route.at === 'project' ? route.place : null;
    };
    for (const rest of ['', 'nothing', 'agents', 'agents/nobody', 'agents/0', 'agents/-1']) {
      expect(place(rest), rest).toEqual({ on: 'overview' });
    }
    for (const rest of [
      'tasks',
      'tasks/0',
      'tasks/1e3',
      'tasks?tab=nothing',
      'tasks/99999999999',
    ]) {
      expect(place(rest), rest).toEqual({ on: 'tasks', tab: 'open' });
    }
    for (const rest of ['studio/task/-5', 'studio/draft/0', 'studio/agent/1', 'studio/task/1e3']) {
      expect(place(rest), rest).toEqual({ on: 'studio' });
    }
    expect(place('activity?who=nobody')).toEqual({ on: 'activity', who: null });
    expect(place('agents/sentinel')).toEqual({ on: 'overview' });
    expect(place('?agent=sentinel')).toEqual({ on: 'overview' });
    expect(place('settings?tab=unknown')).toEqual({ on: 'settings' });
    expect(place('settings?tab=agents&connect=search')).toEqual({
      on: 'settings',
      connect: 'search',
    });
    // A conversation is named by its service and by what the service calls it. Half of that, or
    // a sign that no service uses, names none.
    for (const rest of [
      'mailbox/gmail',
      'mailbox/77',
      'mailbox/other/77',
      'mailbox/gmail/',
      'mailbox/gmail/7%207',
      'mailbox/gmail/<b>',
      `mailbox/gmail/${'7'.repeat(121)}`,
    ]) {
      expect(place(rest), rest).toEqual({ on: 'mailbox', talk: null });
    }
    expect(place('mailbox/resend/a-1:b.2_c')).toEqual({
      on: 'mailbox',
      talk: { service: 'resend', id: 'a-1:b.2_c' },
    });
    for (const rest of ['chats/0', 'chats/new', 'chats/1e3']) {
      expect(place(rest), rest).toEqual({ on: 'chats' });
    }
    // No agent means Team Chat. A direct chat with Helm has its own address.
    for (const rest of ['?chat=0', '?chat=x', '?agent=nobody', '?agent=0']) {
      expect(place(rest), rest).toEqual({ on: 'overview' });
    }
    expect(place('?agent=helm')).toEqual({ on: 'overview', agent: 'helm' });
    expect(to('x', { on: 'overview', agent: 'helm' })).toBe('#/p/x?agent=helm');
    // A chat that is open has its agent, so the address names the chat alone.
    expect(place('?chat=3&agent=radar')).toEqual({ on: 'overview', chat: 3 });
    expect(to('x', { on: 'overview', chat: 3, agent: 'radar' })).toBe('#/p/x?chat=3');
  });
});

describe('the screen that the app shows', () => {
  const none = { models: null } as AiState;
  const ready = { models: { board: ['a-model'], coder: [], reviewer: [] } } as unknown as AiState;
  const asked: Route[] = [
    { at: 'projects' },
    { at: 'tools' },
    { at: 'project', name: 'thing', place: { on: 'task', id: 9 } },
  ];

  it('is the one of the AI tools while no tool is ready, whatever the address names', () => {
    for (const route of [...asked, null]) {
      expect(shown(route, none, false)).toEqual({ at: 'tools' });
      // Nobody knows then what tools there are, and that screen says why.
      expect(shown(route, null, true)).toEqual({ at: 'tools' });
    }
  });

  it('asks for project intent on a known empty Mac without granting project access', () => {
    expect(shown(null, none, false, false, true)).toEqual({ at: 'projects' });
    expect(shown({ at: 'projects' }, none, false, false, true)).toEqual({ at: 'projects' });
    expect(shown({ at: 'tools' }, none, false, false, true)).toEqual({ at: 'tools' });
    expect(
      shown({ at: 'project', name: 'thing', place: { on: 'overview' } }, none, false, false, true),
    ).toEqual({ at: 'tools' });
  });
  it('keeps saved projects, tools and preferences usable without a ready model', () => {
    for (const route of [...asked, { at: 'preferences' } as const])
      expect(shown(route, none, false, true)).toEqual(route);
    expect(shown(null, none, false, true)).toEqual({ at: 'projects' });
  });

  it('is the one that the address names once a tool is ready, and else the projects', () => {
    for (const route of asked) expect(shown(route, ready, false)).toBe(route);
    expect(shown(null, ready, false)).toEqual({ at: 'projects' });
    // A later look that failed does not take away what is known.
    expect(shown(asked[2] ?? null, ready, true)).toBe(asked[2]);
  });

  it('is none before the app answered what tools there are', () => {
    for (const route of [...asked, null]) expect(shown(route, null, false)).toBeNull();
  });
});

describe('what an address leads to in the project as it is', () => {
  const there: There = { tasks: [1, 2], drafts: [3], agents: [4], chats: [5] };
  const none: There = { tasks: null, drafts: null, agents: null, chats: null };

  it('is the place itself while the thing is there', () => {
    for (const [place] of places) {
      const here = { tasks: [9], drafts: [3], agents: [4], chats: [7] };
      expect(landed(place, here), place.on).toEqual(place);
    }
  });

  it('is the list that held a task or an agent that is gone', () => {
    expect(landed({ on: 'task', id: 9 }, there)).toEqual({ on: 'tasks', tab: 'open' });
    expect(landed({ on: 'agent', who: 9 }, there)).toEqual({ on: 'overview' });
  });

  it('is the list of the chats for a chat that is gone, and a new chat in the card of the overview', () => {
    expect(landed({ on: 'chat', id: 9 }, there)).toEqual({ on: 'chats' });
    expect(landed({ on: 'overview', chat: 9 }, there)).toEqual({ on: 'overview' });
    expect(landed({ on: 'overview', chat: 5 }, there)).toEqual({ on: 'overview', chat: 5 });
  });

  it('is the first draft of the tab when the draft is gone', () => {
    expect(landed({ on: 'drafts', tab: 'sent', id: 9 }, there)).toEqual({
      on: 'drafts',
      tab: 'sent',
      id: null,
    });
  });

  it('is the place itself until the app said what is there, so a reload keeps it', () => {
    for (const place of [
      { on: 'task', id: 9 },
      { on: 'agent', who: 9 },
      { on: 'drafts', tab: 'sent', id: 9 },
      { on: 'chat', id: 9 },
      { on: 'overview', chat: 9 },
    ] satisfies Place[]) {
      expect(landed(place, none)).toEqual(place);
    }
  });
});

describe('screenOf', () => {
  const of = (place: Place) => screenOf({ at: 'project', name: 'thing', place });

  it('is the same for every view of one screen', () => {
    expect(of({ on: 'settings', tab: 'agents' })).toBe(of({ on: 'settings' }));
    expect(of({ on: 'settings', tab: 'metrics' })).toBe(of({ on: 'settings' }));
    expect(of({ on: 'settings', tab: 'connections' })).toBe(of({ on: 'settings' }));
    expect(of({ on: 'tasks', tab: 'closed' })).toBe(of({ on: 'tasks', tab: 'open' }));
    expect(of({ on: 'drafts', tab: 'sent', id: 3 })).toBe(
      of({ on: 'drafts', tab: 'waiting', id: null }),
    );
    expect(of({ on: 'activity', who: 'forge' })).toBe(of({ on: 'activity', who: null }));
    expect(of({ on: 'mailbox', talk: { service: 'gmail', id: '77' } })).toBe(
      of({ on: 'mailbox', talk: null }),
    );
    // The card of the overview changes its chat, and the rest of the screen stays where it is.
    expect(of({ on: 'overview', chat: 3 })).toBe(of({ on: 'overview' }));
    expect(of({ on: 'overview', agent: 'radar' })).toBe(of({ on: 'overview' }));
  });

  it('is another one for each screen, each task, each agent and each project', () => {
    const all = [
      of({ on: 'overview' }),
      of({ on: 'tasks', tab: 'open' }),
      of({ on: 'task', id: 1 }),
      of({ on: 'task', id: 2 }),
      of({ on: 'agent', who: 'radar' }),
      of({ on: 'agent', who: 1 }),
      of({ on: 'chats' }),
      of({ on: 'chat', id: 1 }),
      of({ on: 'chat', id: 2 }),
      screenOf({ at: 'project', name: 'other', place: { on: 'overview' } }),
      screenOf({ at: 'projects' }),
      screenOf({ at: 'tools' }),
    ];
    expect(new Set(all).size).toBe(all.length);
  });
});
