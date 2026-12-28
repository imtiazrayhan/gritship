// The screen of Radar, as text without a window. What the sentences say is tested in running.test.ts.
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
  whole,
} from './agentsFixture';
import { RadarScreen } from './RadarScreen';
import { cadence, routine } from './steering';

beforeEach(() => vi.useFakeTimers({ now: NOW }));
afterEach(() => vi.useRealTimers());

const drawn = (...what: Parameters<typeof screen>) =>
  renderToStaticMarkup(<RadarScreen {...screen(...what)} />);

const last: Ran = {
  ...ran(at('10:05'), 2, 'A link leads nowhere.'),
  advisories: { ok: true, got: 1, more: 0 },
} as Ran;
const run = (one: Ran): Entry => ({ did: 'ran', who: 'radar', at: one.at, ran: one });
const board = {
  ...screen().state.facts.board!,
  tasks: [
    task(3, { closed: { at: at('09:00'), as: 'done' } }),
    task(4, { added: last.at, agent: 'growth' }),
    task(15, { added: last.at }),
    task(16, { added: last.at }),
  ],
  last,
};
const known = { board, log: [run(last), run(ran(at('10:00', 24), 1, 'No title.'))] };

describe('the screen of Radar', () => {
  it('has the three numbers of Radar', () => {
    expect(numbers(drawn(known))).toEqual([
      ['Last run', '10:05', 'Helm starts it at least once a day'],
      ['Tasks added today', '2', 'Tasks 15 and 16'],
      ['Open tasks', '3 of 40', 'A run adds 5 at most'],
    ]);
  });

  it('counts nothing today before the first run', () => {
    expect(numbers(drawn()).slice(0, 2)).toEqual([
      ['Last run', 'Never', 'Helm starts it at least once a day'],
      ['Tasks added today', '0', 'No task'],
    ]);
  });

  it('lists the runs', () => {
    const html = drawn(known);

    expect(seen(html)).toMatch(/10:05\s+2 tasks\s+A link leads nowhere\./);
    expect(seen(html)).toMatch(/Yesterday\s+1 task\s+No title\./);
    expect(seen(drawn({ ...known, log: [] }))).toContain('The log has no run of Radar yet.');
    expect(seen(drawn())).toContain('Before the first run');
    expect(seen(drawn())).not.toContain('Latest runs');
  });

  it('has the switch with which Helm starts it, with one short line under it', () => {
    const html = drawn(known);

    expect(switches(html)).toEqual([['Helm has Radar run for this project by itself', true]]);
    expect(seen(html)).toContain('Find work automatically');
    expect(seen(html)).toContain(cadence('radar', helm.pace).words);
    // What it does and costs is folded away, and there before the switch is turned.
    const off = { helm: { ...helm, radar: { ...helm.radar, on: false } } };
    for (const text of routine('radar', false, helm.pace, true)) {
      expect(whole(drawn({ ...known, ...off }))).toContain(text);
    }
    expect(switches(drawn({ ...known, ...off }))[0]?.[1]).toBe(false);
    expect(numbers(drawn({ ...known, ...off }))[0]).toEqual([
      'Last run',
      '10:05',
      'Only you start it',
    ]);
  });

  it('says why the switch was not turned, and no word of Helm about a look', () => {
    const said = (problem: boolean) =>
      seen(drawn(known, { said: { helm: { text: 'No answer.', problem } } }));

    expect(said(true)).toContain('No answer.');
    expect(said(false)).not.toContain('No answer.');
  });

  it('folds away how the last run ended, what was looked up for it and what a run does', () => {
    const html = drawn(known, { doing: {} });

    for (const text of [
      'Claude Code did the last run, on 25 December 2026 at 10:05, and added 2 tasks.',
      'Radar got one security advisory',
      'Radar fetches the latest code for AI review',
    ]) {
      expect(whole(html)).toContain(text);
      expect(seen(html)).not.toContain(text);
    }
  });

  it('says before the first run in the open what a run does, with the services that are on', () => {
    const services = { github: true, gmail: false, speed: true };
    const html = drawn({ services });

    expect(seen(html)).toContain('Radar has not run for this project yet.');
    expect(seen(html)).toContain('gh reads the failed runs');
    expect(seen(html)).toContain('loads the live page once');
    // Without an address there is no page to measure.
    expect(whole(drawn({ services, release: null }))).not.toContain('loads the live page once');
  });

  it('has a filled button that is off while a run cannot begin, and says why', () => {
    expect(filled(drawn(known))).toEqual([['Run Radar now', true]]);
    const works: [Parameters<typeof screen>[1], string][] = [
      [{ doing: { beacon: true } }, 'Radar waits while Beacon is at work'],
      [{ doing: { signal: true } }, 'Radar waits while Signal is at work'],
      [{ doing: { read: 'read' } }, 'Radar waits while GritShip reads the project.'],
      [{ ai: { models: null } }, 'No AI tool is ready.'],
    ];
    for (const [more, why] of works) {
      const html = drawn(known, more);
      expect(filled(html), why).toEqual([['Run Radar now', false]]);
      expect(seen(html)).toContain(why);
    }
    const full = drawn({ ...known, board: { ...board, room: 0 } });
    expect(filled(full)).toEqual([['Run Radar now', false]]);
    expect(seen(full)).toContain('The board is full: it holds 3 open tasks.');
  });

  it('says that it is at work, also when Helm started it', () => {
    const html = drawn({ ...known, board: { ...board, running: true } });

    expect(filled(html)).toEqual([['Radar is at work…', false]]);
    expect(seen(html)).toContain('Radar is at work. This can take a few minutes.');
  });

  it('says in the open what went wrong, also when nothing is known', () => {
    const failed: Ran = { ok: false, at: at('10:05'), why: 'later', detail: null };
    expect(seen(drawn({ board: { ...board, last: failed } }))).toContain('added no task.');

    const html = drawn(unknown, { said: { radar: 'It broke.', log: 'No log.' } });
    expect(html).toContain('<p class="note problem">It broke.</p>');
    expect(html).toContain('<p class="note problem">No log.</p>');
    expect(filled(html)).toEqual([['Run Radar now', false]]);
  });
});
