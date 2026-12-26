// The screen of Beacon, as text without a window. What the sentences say is tested in beaconing.test.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry } from '../../shared/activity';
import type { Ran } from '../../shared/board';
import {
  at,
  filled,
  helm,
  NOW,
  numbers,
  ran,
  screen,
  seen,
  switches,
  task,
  unknown,
  website,
  whole,
} from './agentsFixture';
import { BeaconScreen } from './BeaconScreen';

beforeEach(() => vi.useFakeTimers({ now: NOW }));
afterEach(() => vi.useRealTimers());

const drawn = (...what: Parameters<typeof screen>) =>
  renderToStaticMarkup(<BeaconScreen {...screen(...what)} />);

const last = ran(at('11:00', 23), 2, 'The sitemap leaves out a page.');
const run: Entry = { did: 'ran', who: 'beacon', at: last.at, ran: last };
const board = {
  ...screen().state.facts.board!,
  tasks: [
    task(3),
    task(16, { agent: 'growth', closed: { at: at('09:00'), as: 'done' } }),
    task(17, { agent: 'growth', added: last.at }),
  ],
};
const known = { board, beacon: { last, running: false }, log: [run] };

describe('the screen of Beacon', () => {
  it('has the three numbers of Beacon', () => {
    expect(numbers(drawn(known))).toEqual([
      ['Last run', 'Wednesday', 'The next one is in 5 days'],
      ['Tasks added', '2', 'In its last run'],
      ['Open tasks from Beacon', '1', 'Task 17'],
    ]);
  });

  it('says beside the numbers that it never ran, or that its last run failed', () => {
    expect(numbers(drawn())).toEqual([
      ['Last run', 'Never', 'The next one is in 5 days'],
      ['Tasks added', '0', 'It has not run yet'],
      ['Open tasks from Beacon', '0', 'No task'],
    ]);
    const failed: Ran = { ok: false, at: last.at, why: 'later', detail: null };
    const html = drawn({ ...known, beacon: { last: failed, running: false } });
    expect(numbers(html)[1]).toEqual(['Tasks added', '0', 'Its last run failed']);
    expect(seen(html)).toContain('added no task. No AI could do the run now.');
  });

  it('has the switch with which Helm starts it, and says in the open why that does nothing', () => {
    const html = drawn(known);
    expect(switches(html)).toEqual([['Helm has Beacon run for this project by itself', true]]);
    expect(seen(html)).toContain('Run every week');
    expect(seen(html)).toContain('Helm starts Beacon when its last run is 7 days old.');
    expect(seen(html)).not.toContain('The next run of Beacon is due on');
    expect(whole(html)).toContain('The next run of Beacon is due on');

    const off = drawn({ ...known, helm: { ...helm, on: false } });
    expect(seen(off)).toContain('Helm is off, so it starts no run of Beacon now.');
  });

  it('lists its runs, and folds away how the last one ended and what a run does', () => {
    const html = drawn(known);

    expect(seen(html)).toMatch(/Wednesday\s+2 tasks\s+The sitemap leaves out a page\./);
    for (const text of ['Claude Code did the last run of Beacon', 'Beacon fetches the newest']) {
      expect(whole(html)).toContain(text);
      expect(seen(html)).not.toContain(text);
    }
    expect(seen(drawn())).toContain('Beacon has not run for this project yet.');
    expect(seen(drawn())).toContain('Beacon fetches the newest state of the repo');
  });

  it('has a filled button that is off while a run cannot begin, and says why', () => {
    expect(filled(drawn(known))).toEqual([['Run Beacon now', true]]);

    const waits = drawn(known, { doing: { radar: true } });
    expect(filled(waits)).toEqual([['Run Beacon now', false]]);
    expect(seen(waits)).toContain('Beacon waits while Radar is at work');

    const works = drawn({ ...known, beacon: { last, running: true } });
    expect(filled(works)).toEqual([['Beacon is at work…', false]]);
    expect(seen(works)).toContain('Beacon is at work. This can take a few minutes.');
  });

  it('works for a website, which only Claude Code can read', () => {
    expect(seen(drawn({}, { project: website }))).toContain('Beacon has Claude Code read pages');
    const claude = { ...screen().ai.claude, ready: false };
    const html = drawn({}, { project: website, ai: { claude } });
    expect(filled(html)).toEqual([['Run Beacon now', false]]);
    expect(seen(html)).toContain('Helm can start no run of Beacon now.');
  });

  it('says what went wrong, also when nothing is known', () => {
    const helms = { text: 'The switch broke.', problem: true };
    const html = drawn(unknown, { said: { beacon: 'It broke.', log: 'No log.', helm: helms } });

    for (const text of ['It broke.', 'No log.', 'The switch broke.']) {
      expect(html).toContain(`<p class="note problem">${text}</p>`);
    }
    expect(drawn(known, { said: { beacon: 'It broke.' } }).split('It broke.')).toHaveLength(2);
  });
});
