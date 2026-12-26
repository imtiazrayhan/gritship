// What a project draws at each address, as text without a window. What a screen holds is tested
// with the parts of that screen.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Project } from '../../shared/project';
import type { Desk, State } from './desk';
import { View } from './Project';
import type { Place } from './route';

const project: Project = {
  name: 'thing',
  folder: '~/thing',
  repo: 'https://github.com/o/thing',
  site: null,
};
const facts = {
  profile: { found: { about: '', audience: '', stack: [], agents: [] } },
  board: { tasks: [{ id: 9, title: 'Fix the login' }], limits: { open: 40, run: 5 } },
  helm: null,
  forge: { task: null, step: null },
  beacon: null,
  signal: { drafts: [] },
  agents: { agents: [{ id: 2, name: 'Issue reader' }] },
  log: [],
  release: null,
  services: null,
  mail: [],
};
const drawn = (place: Place, known: object = {}) =>
  renderToStaticMarkup(
    <View
      desk={{ project, acts: {} } as unknown as Desk}
      state={{ facts: { ...facts, ...known }, doing: {}, said: {}, posted: {} } as unknown as State}
      ai={{ models: {} } as unknown as AiState}
      place={place}
    />,
  );
/** The title of a screen, without the dot of an agent. */
const title = (html: string) =>
  [...html.matchAll(/<h1[^>]*>(?:<span[^>]*><\/span>)?([^<]*)<\/h1>/g)].map(([, text]) => text);

const places: [Place, string][] = [
  [{ on: 'overview' }, 'Overview'],
  [{ on: 'tasks', tab: 'waiting' }, 'Tasks'],
  [{ on: 'task', id: 9 }, 'Fix the login'],
  [{ on: 'new-task' }, 'Add task'],
  [{ on: 'changes' }, 'Changes'],
  [{ on: 'drafts', tab: 'waiting', id: null }, 'Drafts'],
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

  it('does not say so before the app said what is there', () => {
    expect(drawn({ on: 'task', id: 7 }, { board: null })).not.toContain('any more');
    expect(drawn({ on: 'agent', who: 5 }, { agents: null })).not.toContain('any more');
  });

  it('sends the user of a project that was not read to the overview, where it is read', () => {
    const unread = { profile: { found: null } };
    const words = 'GritShip has not read this project yet.';

    for (const [place, name] of places) {
      const html = drawn(place, unread);
      const here = place.on === 'overview' || place.on === 'settings';
      expect(html.includes(words), place.on).toBe(!here);
      if (!here) expect(html).toMatch(/<main>.*href="#\/p\/thing".*<\/main>/);
      // The title stays, so the sidebar and the screen name the same thing.
      if (place.on !== 'task') expect(title(html)).toEqual([name]);
    }
    // Until the app answered, nobody knows whether it was read.
    expect(drawn({ on: 'changes' }, { profile: null })).not.toContain(words);
  });
});
