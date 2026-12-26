import { describe, expect, it } from 'vitest';
import type { First } from '../../shared/helm';
import { at, helm, ran, screen, task, website } from './agentsFixture';
import type { Facts, State } from './desk';
import { reason as beacons } from './beaconing';
import { reason as signals } from './signaling';
import { firstRun, meanwhile, steps } from './starting';

const { desk, state } = screen();
const { project } = desk;
const told = (first: First, more: Partial<Facts> = {}, of = project) =>
  steps(first, { ...state.facts, ...more }, of);
const states = (first: First, of = project) =>
  told(first, {}, of).map(({ who, state }) => [who, state]);

describe('the steps of a first run', () => {
  it('are the reading and each agent in its turn, with none for Forge without a repo', () => {
    expect(states({ now: 'reading', read: false })).toEqual([
      ['reading', 'Working'],
      ['radar', 'Next'],
      ['beacon', 'Next'],
      ['signal', 'Next'],
      ['forge', 'Next'],
    ]);
    expect(states({ now: 'reading', read: false }, website)).toHaveLength(4);
    expect(states({ now: 'radar', read: true }, website)).toEqual([
      ['reading', 'Done'],
      ['radar', 'Working'],
      ['beacon', 'Next'],
      ['signal', 'Next'],
    ]);
  });

  it('have none at work while the project waits for its turn, or while Helm does something itself', () => {
    for (const now of [null, 'helm', 'own'] as const) {
      expect(states({ now, read: false }).map(([, state]) => state)).toEqual(Array(5).fill('Next'));
    }
  });

  it('say what each came to, and lead to it', () => {
    const board = {
      ...state.facts.board!,
      tasks: [4, 5].map((id) => task(id, { added: at('13:20') })),
    };
    const profile = { found: { ...state.facts.profile!.found!, about: 'A tool that counts.' } };
    const sought = { ...ran('13:30', 0, 'Nobody fits.'), left: 3 };
    const all = told(
      {
        ...{ now: 'forge', read: true },
        radar: ran(at('13:20'), 2, 'Two.'),
        beacon: ran(at('13:25'), 0, 'None.'),
        signal: sought as First['signal'],
      },
      { board, profile, forge: { task: 4, step: 'checks' } },
    );
    expect(all).toEqual([
      { who: 'reading', text: 'A tool that counts.', state: 'Done', place: { on: 'settings' } },
      {
        ...{ who: 'radar', text: 'Added tasks 4 and 5.', state: 'Done' },
        place: { on: 'tasks', tab: 'open' },
      },
      {
        ...{ who: 'beacon', text: 'Found nothing new.', state: 'Done' },
        place: { on: 'agent', who: 'beacon' },
      },
      {
        ...{ who: 'signal', text: 'Found nobody new.', state: 'Done' },
        place: { on: 'agent', who: 'signal' },
      },
      {
        ...{ who: 'forge', state: 'Working', place: { on: 'agent', who: 'forge' } },
        text: 'Works on task 4. The checks of the project run on the change.',
      },
    ]);
  });

  it('say why one failed in the words that the screen of its agent has', () => {
    const no = { ok: false, at: at('13:20') } as const;
    const all = told({
      ...{ now: 'forge', read: true, radar: null },
      beacon: { ...no, why: 'later', detail: 'out of quota' },
      signal: { ...no, why: 'web', detail: null },
    });
    expect(all.slice(1, 4).map(({ text, state }) => [state, text])).toEqual([
      ['Skipped', 'Did not run.'],
      ['Failed', beacons('later', 'out of quota')],
      ['Failed', signals('web', null)],
    ]);
  });

  // Every other screen only says then that the project was not read.
  it('lead nowhere before the project was read', () => {
    expect(told({ now: 'reading', read: false }).map(({ place }) => place)).toEqual(
      Array(5).fill(null),
    );
  });
});

describe('whether a first run goes on', () => {
  const now = (facts: Partial<Facts>, more: Partial<State> = {}) =>
    firstRun({ ...state, facts: { ...state.facts, ...facts }, ...more });
  const first: First = { now: 'reading', read: false };
  const owed = { profile: { found: null, starts: true as const } };

  it('is what the app says, and what the user began a moment ago', () => {
    expect(now({})).toBeNull();
    expect(now({ helm: { ...helm, first } })).toBe(first);
    expect(now(owed, { doing: { read: 'read' } })).toEqual(first);
    // An older project is only read.
    expect(now({ profile: { found: null } }, { doing: { read: 'read' } })).toBeNull();
    expect(now(owed)).toBeNull();
  });

  it('is over when the reading failed, also before the app is asked again', () => {
    expect(now({ ...owed, helm: { ...helm, first } }, { said: { read: 'No.' } })).toBeNull();
    // A later reading of a project that was read is another matter.
    const on: First = { now: 'radar', read: true };
    expect(now({ helm: { ...helm, first: on } }, { said: { read: 'No.' } })).toBe(on);
  });
});

describe('what is said under the steps', () => {
  it('says that they go on alone, or that another project is first', () => {
    const { text } = meanwhile({ now: 'radar', read: true }, project);
    expect(text).toContain('Forge can take longer');
    expect(text).toContain('You can leave this screen, and the work goes on.');
    expect(meanwhile({ now: 'radar', read: true }, website).text).not.toContain('Forge');
    expect(meanwhile({ now: null, read: false }, project).text).toContain('waits for its turn');
  });
});
