import { describe, expect, it } from 'vitest';
import type { First } from '../../shared/helm';
import type { AgentId } from '../../shared/profile';
import { at, helm, ran, screen, task, website } from './agentsFixture';
import type { Facts, State } from './desk';
import { reason as beacons } from './beaconing';
import { reason as signals } from './signaling';
import { firstRun, leftOut, meanwhile, question, steps } from './starting';
import { caution } from './steering';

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

  it('say of Beacon that it works while it does a content task, after its run', () => {
    const work = { task: 6, step: 'checks' } as const;
    const all = told(
      {
        ...{ now: null, read: true, over: true, radar: null },
        beacon: ran(at('13:25'), 0, 'None.'),
      },
      { beacon: { ...state.facts.beacon!, work } },
    );
    expect(all.find(({ who }) => who === 'beacon')).toEqual({
      ...{ who: 'beacon', state: 'Working', place: { on: 'agent', who: 'beacon' } },
      text: 'Works on task 6. The checks of the project run on the change.',
    });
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

  it('shows Forge by default and reserves the approval step for an older pending start', () => {
    const forge = (first: First, more: Partial<typeof helm>) =>
      told(first, { helm: { ...helm, forge: { ...helm.forge, on: false }, ...more } }).find(
        ({ who }) => who === 'forge',
      );
    const text = 'Changes the code for one task at a time. It waits for your answer.';

    expect(forge({ now: 'reading', read: false }, {})).toMatchObject({
      text: 'Changes the code for one task on a branch of its own.',
      state: 'Next',
    });
    expect(forge({ now: 'radar', read: true }, { asks: false })).toMatchObject({
      ...{ text, state: 'Next' },
    });
    expect(forge({ now: null, read: true, over: true }, { asks: true })).toEqual({
      ...{ who: 'forge', text, state: 'Waits for you' },
      place: { on: 'agent', who: 'forge' },
    });
    // The user switched it on before anybody asked, or off again.
    const on = { forge: { ...helm.forge, on: true } };
    expect(forge({ now: 'radar', read: true }, on)?.text).not.toContain('waits');
    expect(forge({ now: 'radar', read: true }, {})).toBeUndefined();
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
      text: 'This round skips Signal.',
      problem: false,
    });
    expect(who(without('board', 'coder', 'growth'))).toEqual(['reading', 'signal']);
    expect(leftOut(without('board', 'coder', 'growth'))?.text).toBe(
      'This round skips Radar, Forge and Beacon.',
    );
  });

  it('is not spoken of when there is none, or before the project was read', () => {
    expect(who(without())).toEqual(['reading', 'radar', 'beacon', 'signal', 'forge']);
    expect(leftOut(without())).toBeNull();
    expect(leftOut({ ...without('growth'), profile: { found: null, starts: true } })).toBeNull();
  });

  it('keeps every enabled agent visible even when the reading recommended none', () => {
    const facts = without('board', 'coder', 'growth', 'outreach');
    facts.helm = without().helm;
    expect(who(facts)).toEqual(['reading', 'radar', 'beacon', 'signal', 'forge']);
    expect(leftOut(facts)).toBeNull();
  });

  it('has its step again when the owner switched it on meanwhile', () => {
    const facts = without('growth', 'outreach');
    const on = { ...facts.helm!, signal: { on: true, next: { ok: true, at: null } as const } };

    expect(who({ ...facts, helm: on })).toEqual(['reading', 'radar', 'signal', 'forge']);
    expect(leftOut({ ...facts, helm: on })?.text).toBe('This round skips Beacon.');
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

describe('the question whether Forge starts the work', () => {
  const release = { on: false, url: null };
  /** Helm does not have Beacon run, so only the work of Forge is asked about. */
  const lone = { ...helm, asks: true, beacon: { ...helm.beacon, on: false } };
  const mine = task(1, { by: 'you' });
  const asked = (tasks = [task(2), task(3), mine], more: Partial<Facts> = {}) =>
    question({
      ...state.facts,
      ...{ release, helm: lone },
      board: { ...state.facts.board!, tasks },
      ...more,
    });

  it('says what the agents found, what follows from a yes, and where to change it later', () => {
    expect(asked()).toEqual({
      title: 'Start the work?',
      lines: [
        {
          text: 'Your agents found 2 tasks. Forge takes the most important task it can do alone now, then up to one per round. This uses your AI plan. There is no daily task limit.',
          problem: false,
        },
        {
          text: 'When no check fails because of a change, Forge pushes a branch to GitHub and opens a pull request. Nothing is merged.',
          problem: false,
        },
      ],
      who: 'Forge',
      later:
        'You can change this later with the switch "Take tasks from Helm" on the screen of Forge.',
    });
  });

  it('is about the content tasks of Beacon too where Helm has Beacon run', () => {
    expect(asked(undefined, { helm: { ...lone, beacon: helm.beacon } })).toEqual({
      title: 'Start the work?',
      lines: [
        {
          text: 'Your agents found 2 tasks. Forge takes the most important task it can do alone now, then up to one per round. Beacon can also take one content task per round, such as writing a page or editing a title. This uses your AI plan. There is no daily task limit.',
          problem: false,
        },
        {
          text: 'When no check fails because of a change, Forge or Beacon pushes a branch to GitHub and opens a pull request. Nothing is merged.',
          problem: false,
        },
      ],
      who: 'both',
      later:
        'You can change this later with the switch "Take tasks from Helm" on the screen of Forge, and "Take content tasks from Helm" on the screen of Beacon.',
    });
  });

  it('says nothing untrue when Forge can do none of the tasks, or the user added the only one', () => {
    const none = { ...lone, forge: { ...helm.forge, next: null } };
    expect(asked(undefined, { helm: none })?.lines[0]?.text).toBe(
      'Your agents found 2 tasks. Forge has no task it can do alone yet. It can take one per round as work becomes available. This uses your AI plan. There is no daily task limit.',
    );
    expect(asked([mine])?.lines[0]?.text).toContain('The list has one open task. Forge takes');
    expect(asked([task(2)])?.lines[0]?.text).toContain('Your agents found one task.');
  });

  it('warns that a change goes live where the user switched the release on already', () => {
    const on = { on: true, url: 'https://thing.example/' };
    const lines = asked(undefined, { release: on })?.lines;
    expect(lines?.map(({ text }) => text).join(' ')).not.toContain('Nothing is merged');
    expect(lines?.at(-1)).toEqual(caution(on.url));
    expect(lines?.at(-1)?.problem).toBe(true);
  });

  it('marks the release warning as a problem even without a saved live URL', () => {
    const release = { on: true, url: null };
    const warning = asked(undefined, { release })?.lines.at(-1);
    expect(warning).toEqual(caution(''));
    expect(warning?.problem).toBe(true);
  });

  it('is there only while the app says so, and once it is known how far a change goes', () => {
    for (const asks of [false, undefined]) {
      expect(asked(undefined, { helm: { ...lone, asks } })).toBeNull();
    }
    expect(asked(undefined, { helm: null })).toBeNull();
    expect(asked(undefined, { board: null })).toBeNull();
    expect(asked(undefined, { release: null })).toBeNull();
  });
});

describe('what is said above the steps', () => {
  it('says that they go on alone, or that another project is first', () => {
    const { text } = meanwhile({ now: 'radar', read: true });
    expect(text).not.toContain('Forge');
    expect(text).toContain('You can leave this screen, and the work goes on.');
    expect(meanwhile({ now: null, read: false }).text).toContain('waits for its turn');
  });

  it('says that Forge waits for the user once the agents that find work are done', () => {
    expect(meanwhile({ now: null, read: true, over: true }).text).toBe(
      'The agents that find work are done. Forge waits for your answer.',
    );
  });
});
