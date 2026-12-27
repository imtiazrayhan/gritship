// The part of Helm, drawn as text without a window: which switches are there, what stands beside
// each, and that the list of rounds names the tasks. What the sentences say is tested in
// steering.test.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Forge } from '../../shared/forge';
import type { Giving, Helm } from '../../shared/helm';
import type { Release } from '../../shared/release';
import { Every, Give, Going, Itself, LookNow, Rounds } from './Lead';
import { ahead, busy, caution, errand, rhythm, routine, TIMERS, upcoming } from './steering';

const pace = {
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
};
const tasks = [
  { id: 1, title: 'Fix the login' },
  { id: 2, title: 'Add a title' },
];
const helm = (forge: Partial<Giving> = {}, more: Partial<Helm> = {}): Helm => ({
  on: true,
  busy: false,
  looks: null,
  waits: [],
  rounds: [],
  radar: { on: true, next: { ok: true, at: null } },
  beacon: { on: false, next: { ok: true, at: null } },
  signal: { on: false, next: { ok: true, at: null } },
  agents: [],
  forge: { on: false, next: 1, today: 0, again: null, ...forge },
  pace,
  ...more,
});
const off: Release = { on: false, url: null };
const rest: Forge = { task: null, step: null };
/** Neither Beacon nor Signal runs, and nothing that the screen knows of is in the way of a run. */
const idle = {
  beacon: { atWork: false, stop: null as string | null },
  signal: { atWork: false, stop: null as string | null },
};

/** The part of Helm as HTML, with the quotes as a reader sees them. */
const drawn = (
  known: Helm,
  { release = off, smith = rest, works = idle, doing = null } = {} as {
    release?: Release | null;
    smith?: Forge;
    works?: typeof idle;
    doing?: 'look' | null;
  },
) =>
  renderToStaticMarkup(
    <>
      <Going helm={known} release={release} doing={doing} stop={null} said={null} />
      <Itself helm={known} release={release} doing={doing} turn={() => {}} />
      <Give
        helm={known}
        release={release}
        doing={doing}
        smith={smith}
        tasks={tasks}
        give={() => {}}
      />
      {TIMERS.map((which) => (
        <Every
          key={which}
          which={which}
          helm={known}
          release={release}
          doing={doing}
          works={works[which]}
          run={() => {}}
        />
      ))}
      <Rounds helm={known} tasks={tasks} log={null} name="thing" />
      <LookNow helm={known} doing={doing} stop={null} paused={false} look={() => {}} />
    </>,
  ).replaceAll('&quot;', '"');
/** What each switch is for, and whether it is on. */
const switches = (html: string) =>
  [...html.matchAll(/role="switch"[^>]*aria-checked="(\w+)" aria-label="([^"]*)"/g)].map(
    ([, on, label]) => [label, on],
  );

describe('Lead', () => {
  it('has a switch for Forge, and says beside it what follows before it is turned on', () => {
    const html = drawn(helm());

    expect(switches(html)).toEqual([
      ['Helm works by itself for this project', 'true'],
      ['Helm gives Forge tasks of this project by itself', 'false'],
      ['Helm has Beacon run for this project by itself', 'false'],
      ['Helm has Signal run for this project by itself', 'false'],
    ]);
    for (const text of errand(false, pace)) expect(html).toContain(text);
    expect(html).toContain(caution(null).text);
    // What comes next is said only while the switch is on.
    expect(html).not.toContain('Next, Helm gives Forge');
  });

  it('has no switch for Forge where there is no repo, or the release is not known', () => {
    const html = drawn(helm(), { release: null });

    // Beacon and Signal work for a website too, as their buttons do.
    expect(switches(html).map(([label]) => label)).toEqual([
      'Helm works by itself for this project',
      'Helm has Beacon run for this project by itself',
      'Helm has Signal run for this project by itself',
    ]);
    expect(html).not.toContain(errand(false, pace)[0]);
  });

  it('warns before and after the switch is on when a change can go live by itself', () => {
    const release = { on: true, url: 'https://thing.example/' };

    for (const on of [false, true]) {
      const html = drawn(helm({ on }), { release });
      expect(html).toContain(`<p class="note problem">${caution(release.url).text}</p>`);
    }
  });

  it('says what comes next while the switch is on, and what Forge does now', () => {
    const on = helm({ on: true, today: 1 });
    const smith: Forge = { task: 2, step: 'checks' };

    expect(switches(drawn(on))[1]?.[1]).toBe('true');
    expect(drawn(on)).toContain('Next, Helm gives Forge the task "Fix the login".');
    expect(drawn(on, { smith })).toContain(ahead(on, smith, tasks));
    expect(drawn(on, { smith })).toContain('Forge works on the task "Add a title" now');
  });

  it('says beside the switches for Beacon and Signal what follows before they are turned on', () => {
    const html = drawn(helm());

    for (const which of ['beacon', 'signal'] as const) {
      for (const text of routine(which, false, pace)) expect(html).toContain(text);
    }
    // When the next run is due is said only while the switch is on.
    expect(html).not.toContain('at its next look');
    expect(html).toContain(rhythm(true, pace));
  });

  it('says when the next run of each is due while its switch is on, or why none is', () => {
    const known = helm(
      { on: true },
      {
        beacon: { on: true, next: { ok: true, at: null } },
        signal: { on: true, next: { ok: false, why: 'drafts' } },
      },
    );
    const html = drawn(known);

    expect(switches(html).map(([, on]) => on)).toEqual(['true', 'true', 'true', 'true']);
    expect(html).toContain(upcoming('beacon', known, idle.beacon));
    expect(html).toContain(upcoming('signal', known, idle.signal));
    // Forge gets tasks too, so it can get one of Beacon.
    for (const text of routine('beacon', true, pace, true)) expect(html).toContain(text);
    expect(html).toContain(rhythm(true, pace, true, ['Beacon', 'Signal']));
    expect(drawn({ ...known, busy: true })).toContain(busy(true, ['Beacon', 'Signal']));
  });

  it('says from the press on the button that a run which is due can begin in this round', () => {
    const known = helm({}, { signal: { on: true, next: { ok: true, at: null } } });

    expect(drawn(known)).toContain('Helm starts its first run at its next look.');
    // The user had Helm look, and the screen has not asked Helm yet whether it is at work.
    expect(drawn(known, { doing: 'look' })).toContain(
      'Helm starts its first run in this round or in the next one.',
    );
  });

  it('says that one of them is at work, or what is in the way of its run', () => {
    const known = helm(
      {},
      {
        beacon: { on: true, next: { ok: true, at: null } },
        signal: { on: true, next: { ok: true, at: null } },
      },
    );
    const works = {
      beacon: { atWork: true, stop: null },
      signal: { atWork: false, stop: 'Claude Code is not ready.' },
    };
    const html = drawn(known, { works });

    expect(html).toContain('Beacon is at work now.');
    expect(html).toContain('Helm can start no run of Signal now. Claude Code is not ready.');
  });

  it('names in the list of rounds what Helm gave Forge, and marks one that failed', () => {
    const at = '2026-12-25T10:00:00.000Z';
    const none = { heard: null, radar: null, beacon: null, signal: null, agents: [] };
    const html = drawn(
      helm(
        {},
        {
          rounds: [
            { at, ...none, forge: { ok: true, task: 1, end: 'pushed' } },
            { at: '2026-12-25T09:00:00.000Z', ...none, forge: { ok: true, task: 2, end: 'later' } },
          ],
        },
      ),
    );

    expect(html).toContain('Helm gave Forge the task "Fix the login".');
    expect([...html.matchAll(/<li class="(\w*)">/g)].map(([, mark]) => mark)).toEqual(['', 'no']);
  });
});
