// The screen of Beacon, as text without a window. What the sentences say is tested in beaconing.test.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry } from '../../shared/activity';
import type { Ran } from '../../shared/board';
import type { Helm } from '../../shared/helm';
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
import { EditorialReport, filterArchive } from './EditorialPanel';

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
/** What is known of Beacon when it never looked for new pages. */
const checked = { topics: null, limits: { run: 3, waiting: 3 } };
const known = { board, beacon: { ...checked, last, running: false }, log: [run] };

describe('the screen of Beacon', () => {
  it('only shows the editorial calendar on publishing repos', () => {
    const profile = {
      found: {
        ...screen().state.facts.profile!.found!,
        typeOverride: 'publishing' as const,
        research: 'Guide topics',
      },
    };
    expect(drawn({ profile })).toContain('Editorial calendar');
    expect(drawn({ profile })).toContain('approved topic');
    expect(drawn()).not.toContain('Editorial calendar');
  });
  it('says what Beacon does with new pages in the mode of the project', () => {
    const inMode = (autonomy: Helm['autonomy']) => drawn({ helm: { ...helm, autonomy } });
    expect(inMode({ mode: 'full' })).toContain('write them without your approval');
    expect(inMode({ mode: 'custom', automatic: ['seo'] })).toContain('skips the web search');
    expect(inMode(undefined)).toContain('You approve each page');
  });
  it('searches paths, titles and files, and separates overlapping paths from pages to check for missing links', () => {
    const pages = [
      { title: 'Home', route: '/', file: 'site/index.html', incoming: [], outgoing: [] },
      { title: 'A guide', route: '/one', file: 'content/intro.md', incoming: [], outgoing: [] },
      {
        title: 'Other',
        route: '/two',
        file: 'site/test.html',
        incoming: [],
        outgoing: [],
        ambiguous: true as const,
      },
    ];
    for (const term of ['GUIDE', '/one', 'intro'])
      expect(filterArchive(pages, term, 'all')).toEqual([pages[1]]);
    expect(filterArchive(pages, '', 'unlinked')).toEqual([pages[1]]);
    expect(filterArchive(pages, '', 'ambiguous')).toEqual([pages[2]]);
    expect(filterArchive([...pages].reverse(), '/', 'all')[0]).toEqual(pages[0]);
    const row = {
      page: 'https://example.com/one',
      before: { clicks: 5, impressions: 100, position: 10 },
      after: { clicks: 10, impressions: 125, position: 8 },
      end: '2026-12-24',
    };
    const html = renderToStaticMarkup(
      <EditorialReport
        name="thing"
        report={{
          pages,
          partial: true,
          changes: [row],
          results: [{ ...row, task: 5, event: '2026-12-17' }],
          weeks: [{ start: '2026-12-28', title: 'Review guide', why: 'Check version', task: 5 }],
        }}
      />,
    );
    expect(html).toContain('3 pages · 1 without incoming links');
    expect(html).toContain('Partial scan');
    expect(html).toContain('CTR 5.0% → 8.0%');
    expect(html).toContain('Review guide');
    expect(html).toContain('after confirmed releases');
  });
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
    const html = drawn({ ...known, beacon: { ...checked, last: failed, running: false } });
    expect(numbers(html)[1]).toEqual(['Tasks added', '0', 'Its last run failed']);
    expect(seen(html)).toContain('added no task. No AI could do the run now.');
  });

  it('counts the pages that the last run proposed among the tasks that it added', () => {
    const topics = ran(at('11:07', 23), 3, 'People ask how to split rent.');
    const both = drawn({ ...known, beacon: { ...known.beacon, topics } });

    expect(numbers(both)[1]).toEqual(['Tasks added', '5', 'In its last run']);
    expect(whole(both)).toContain('Claude Code last looked for new pages on');
    expect(whole(both)).toContain('proposed 3 pages. It said: "People ask how to split rent."');
    // A look of a run before the last one is no part of what the last run added.
    const older = { ...topics, at: at('11:07', 16) };
    const html = drawn({ ...known, beacon: { ...known.beacon, topics: older } });
    expect(numbers(html)[1]).toEqual(['Tasks added', '2', 'In its last run']);
  });

  it('says what the look for new pages does, and shows in the open that a look failed', () => {
    expect(seen(drawn())).toMatch(/Last run.*Before the first run.*For new pages/s);
    expect(seen(drawn(known))).not.toContain('Before the first run');
    expect(seen(drawn())).toContain(
      'For new pages, GritShip sends product keywords to Google or DuckDuckGo for suggestions.',
    );
    expect(seen(drawn())).toContain('proposes up to 3 pages.');
    expect(seen(drawn(known))).not.toContain('For new pages, GritShip sends product keywords');
    expect(whole(drawn(known))).toContain('For new pages, GritShip sends product keywords');

    const failed: Ran = { ok: false, at: at('11:07', 23), why: 'later', detail: null };
    const html = drawn({ ...known, beacon: { ...known.beacon, topics: failed } });
    expect(seen(html)).toContain('The look of Beacon for new pages of');
    expect(seen(html)).toContain('proposed none. No AI could do the run now.');
  });

  it('has the switch with which Helm starts it, and says in the open why that does nothing', () => {
    const html = drawn(known);
    expect(switches(html)[0]).toEqual(['Helm has Beacon run for this project by itself', true]);
    expect(seen(html)).toContain('Run every week');
    expect(seen(html)).toContain('Helm starts Beacon when its last run is 7 days old.');
    expect(seen(html)).not.toContain('The next run of Beacon is due on');
    expect(whole(html)).toContain('The next run of Beacon is due on');

    const off = drawn({ ...known, helm: { ...helm, on: false } });
    expect(seen(off)).toContain('Helm is off, so it starts no run of Beacon now.');
  });

  it('has a switch of its own for the content tasks, with the warning that a change can go live', () => {
    const label = 'Helm gives Beacon content tasks of this project by itself';
    const content = { on: true, next: null, today: 0, again: null };
    const live = { on: true, url: 'https://thing.example/' };
    const lead = (more: Partial<Helm>) => ({ ...known, helm: { ...helm, ...more } });

    expect(switches(drawn(known))[1]).toEqual([label, false]);
    expect(seen(drawn(known))).toContain('Take content tasks from Helm');
    expect(whole(drawn(known))).toContain('pushes its branch to GitHub');
    expect(switches(drawn(lead({ content })))[1]).toEqual([label, true]);
    const warning = seen(drawn({ ...known, release: live }));
    expect(warning).toContain('Auto-deploy is on.');
    expect(warning).toContain('Require pull requests sends changes through the PR queue.');
    expect(warning).toContain('Otherwise a change can go live without your approval');
    // Without its runs Helm gives it nothing, and a website has no such task.
    const none = { ...helm.beacon, on: false };
    expect(switches(drawn(lead({ beacon: none })))).toHaveLength(1);
    expect(switches(drawn(known, { project: website }))).toHaveLength(1);
  });

  it('lists its runs, and folds away how the last one ended and what a run does', () => {
    const html = drawn(known);

    expect(seen(html)).toMatch(/Wednesday\s+2 tasks\s+The sitemap leaves out a page\./);
    for (const text of [
      'Claude Code did the last run of Beacon',
      'Beacon reviews the latest code',
    ]) {
      expect(whole(html)).toContain(text);
      expect(seen(html)).not.toContain(text);
    }
    expect(seen(drawn())).toContain('Beacon has not run for this project yet.');
    expect(seen(drawn())).toContain('Beacon reviews the latest code');
  });

  it('has a filled button that is off while a run cannot begin, and says why', () => {
    expect(filled(drawn(known))).toEqual([['Run Beacon now', true]]);

    const waits = drawn(known, { doing: { radar: true } });
    expect(filled(waits)).toEqual([['Run Beacon now', false]]);
    expect(seen(waits)).toContain('Beacon waits while Radar is at work');
    expect(seen(waits)).not.toContain('Before the first run');

    const works = drawn({ ...known, beacon: { ...checked, last, running: true } });
    expect(filled(works)).toEqual([['Beacon is at work…', false]]);
    expect(seen(works)).toContain('Beacon is at work. This can take a few minutes.');
  });

  it('works for a website, which only Claude Code can read', () => {
    expect(seen(drawn({}, { project: website }))).toContain('Claude Code reads only this website.');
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

  it('shows active content work and latest Beacon content changes on the Beacon screen', () => {
    const contentTask = task(20, {
      kind: 'content',
      title: 'Write onboarding guide',
      forged: {
        ok: true,
        worker: 'beacon',
        at: at('12:00'),
        by: 'claude',
        branch: 'gritship/task-20',
        folder: '~/work/task-20',
        files: [{ path: 'docs/onboarding.md', added: 20, removed: 0 }],
        more: 0,
      },
    });
    const html = drawn({
      ...known,
      board: { ...board, tasks: [...board.tasks, contentTask] },
      beacon: { ...known.beacon, work: { task: 20, step: 'code' } },
    });

    expect(numbers(html)[0]).toEqual(['Working on', 'Task 20', 'An AI writes the content']);
    expect(html).toContain('Latest content changes');
    expect(html).toContain('Write onboarding guide');
  });
});
