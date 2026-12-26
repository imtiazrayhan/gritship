import { describe, expect, it } from 'vitest';
import type { First } from '../../shared/helm';
import type { AgentId } from '../../shared/profile';
import { at, helm, ran, screen, task, website } from './agentsFixture';
import type { Facts, State } from './desk';
import { reason as beacons } from './beaconing';
import { reason as signals } from './signaling';
import { firstRun, leftOut, meanwhile, steps } from './starting';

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

describe('an agent that the reading does not suggest', () => {
  const NAMES = { board: 'Radar', coder: 'Forge', growth: 'Beacon', outreach: 'Signal' } as const;
  /** The facts after the start of a project whose reading left out `out`. */
  const without = (...out: AgentId[]): Facts => {
    const on = (id: AgentId) => ({ on: !out.includes(id), next: { ok: true, at: null } as const });
    const agents = (Object.keys(NAMES) as AgentId[]).map((id) => ({
      ...{ id, name: NAMES[id], does: 'It works.', fits: !out.includes(id), why: 'So it is.' },
    }));
    return {
      ...state.facts,
      profile: { found: { ...state.facts.profile!.found!, agents } },
      helm: {
        ...helm,
        ...{ radar: on('board'), beacon: on('growth'), signal: on('outreach') },
        forge: { ...helm.forge, on: !out.includes('coder') },
      },
    };
  };
  const first: First = { now: 'radar', read: true };
  const who = (facts: Facts) => steps(first, facts, project).map((step) => step.who);

  it('has no step, and one short line says that it was left out', () => {
    expect(who(without('outreach'))).toEqual(['reading', 'radar', 'beacon', 'forge']);
    expect(leftOut(without('outreach'))).toEqual({
      text: 'The reading does not suggest Signal, so it does not start. Settings says why.',
      problem: false,
    });
    expect(who(without('board', 'coder', 'growth'))).toEqual(['reading', 'signal']);
    expect(leftOut(without('board', 'coder', 'growth'))?.text).toBe(
      'The reading does not suggest Radar, Forge and Beacon, so they do not start. Settings says why.',
    );
  });

  it('is not spoken of when there is none, or before the project was read', () => {
    expect(who(without())).toEqual(['reading', 'radar', 'beacon', 'signal', 'forge']);
    expect(leftOut(without())).toBeNull();
    expect(leftOut({ ...without('growth'), profile: { found: null, starts: true } })).toBeNull();
  });

  it('has its step again when the owner switched it on meanwhile', () => {
    const facts = without('growth', 'outreach');
    const on = { ...facts.helm!, signal: { on: true, next: { ok: true, at: null } as const } };

    expect(who({ ...facts, helm: on })).toEqual(['reading', 'radar', 'signal', 'forge']);
    expect(leftOut({ ...facts, helm: on })?.text).toContain('does not suggest Beacon, so');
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

describe('what is said above the steps', () => {
  it('says that they go on alone, or that another project is first', () => {
    const { text } = meanwhile({ now: 'radar', read: true }, project);
    expect(text).toContain('Forge can take longer');
    expect(text).toContain('You can leave this screen, and the work goes on.');
    expect(meanwhile({ now: 'radar', read: true }, website).text).not.toContain('Forge');
    expect(meanwhile({ now: null, read: false }, project).text).toContain('waits for its turn');
  });
});
