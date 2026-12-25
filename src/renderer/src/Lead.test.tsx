// The part of Helm, drawn as text without a window: when the switch for Forge is there, what
// stands beside it, and that the list of rounds names the tasks. What the sentences say is tested
// in steering.test.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Forge } from '../../shared/forge';
import type { Giving, Helm } from '../../shared/helm';
import type { Release } from '../../shared/release';
import { Lead } from './Lead';
import { ahead, caution, errand } from './steering';

const pace = {
  every: 10,
  stale: 24,
  quiet: 6,
  few: 5,
  beacon: 7,
  signal: 24,
  drafts: 5,
  retry: 30,
  once: 5,
  day: 3,
};
const tasks = [
  { id: 1, title: 'Fix the login' },
  { id: 2, title: 'Add a title' },
];
const helm = (forge: Partial<Giving> = {}, more: Partial<Helm> = {}): Helm => ({
  on: true,
  busy: false,
  waits: [],
  rounds: [],
  beacon: { on: false, next: { ok: true, at: null } },
  signal: { on: false, next: { ok: true, at: null } },
  forge: { on: false, next: 1, today: 0, again: null, ...forge },
  pace,
  ...more,
});
const off: Release = { on: false, url: null };
const rest: Forge = { task: null, step: null };

/** The part of Helm as HTML, with the quotes as a reader sees them. */
const drawn = (
  known: Helm,
  { release = off, smith = rest } = {} as { release?: Release | null; smith?: Forge },
) =>
  renderToStaticMarkup(
    <Lead
      helm={known}
      release={release}
      smith={smith}
      tasks={tasks}
      stop={null}
      doing={null}
      paused={false}
      said={null}
      turn={() => {}}
      give={() => {}}
      look={() => {}}
    />,
  ).replaceAll('&quot;', '"');
/** What each switch is for, and whether it is on. */
const switches = (html: string) =>
  [...html.matchAll(/role="switch"[^>]*aria-checked="(\w+)" aria-label="([^"]*)"/g)].map(
    ([, on, label]) => [label, on],
  );

describe('Lead', () => {
  it('has a second switch, and says beside it what follows before it is turned on', () => {
    const html = drawn(helm());

    expect(switches(html)).toEqual([
      ['Helm works by itself for this project', 'true'],
      ['Helm gives Forge tasks of this project by itself', 'false'],
    ]);
    for (const text of errand(false, pace)) expect(html).toContain(text);
    expect(html).toContain(caution(null).text);
    // What comes next is said only while the switch is on.
    expect(html).not.toContain('Next, Helm gives Forge');
  });

  it('has no switch for Forge where there is no repo, or the release is not known', () => {
    const html = drawn(helm(), { release: null });

    expect(switches(html)).toHaveLength(1);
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

  it('names in the list of rounds what Helm gave Forge, and marks one that failed', () => {
    const at = '2026-12-25T10:00:00.000Z';
    const none = { heard: null, radar: null, beacon: null, signal: null };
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
