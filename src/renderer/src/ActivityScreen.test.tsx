// The log as text without a window, by the clock of a Friday.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry } from '../../shared/activity';
import type { AiState } from '../../shared/ai';
import { ActivityScreen, matching } from './ActivityScreen';
import type { Desk, Facts, State } from './desk';
import type { ActivityWho, Who } from './route';
import { brief } from './surveying';

/** A moment by the clock of this Mac, in December 2026. The 25th is a Friday. */
const at = (day: number, clock = '12:00') =>
  new Date(2026, 11, day, ...(clock.split(':').map(Number) as [number, number])).toISOString();
beforeEach(() => vi.useFakeTimers({ now: new Date(at(25, '13:41')) }));
afterEach(() => vi.useRealTimers());

const ran = (when: string, who: unknown, added: number) => ({
  did: 'ran',
  who,
  at: when,
  ran: { ok: true, added, summary: '' },
});
const began = (when: string, task: number) => ({ did: 'began', who: 'forge', at: when, task });
const log = [
  began(at(25, '13:41'), 14),
  ran(at(25, '10:05'), 'radar', 2),
  { did: 'sought', who: 'signal', at: at(25, '09:12'), ran: { ok: true, added: 3 } },
  { did: 'answered', who: 'helm', at: at(24, '18:10'), task: 9, asks: false, changed: true },
  ran(at(24, '10:00'), { id: 2, name: 'Old name' }, 0),
  ran(at(24, '09:00'), { id: 5, name: 'Gone <one>' }, 0),
];
const facts = {
  board: { tasks: [] },
  helm: null,
  forge: { task: 14, step: 'checks' },
  signal: { drafts: [] },
  agents: { agents: [{ id: 2, name: 'Issue reader' }] },
  log,
};
const drawn = (who: ActivityWho | null = null, known: object = {}, said: object = {}) =>
  renderToStaticMarkup(
    <ActivityScreen
      desk={{ project: { name: 'thing', repo: 'https://github.com/o/thing' } } as Desk}
      state={{ facts: { ...facts, ...known }, doing: {}, said, posted: {} } as unknown as State}
      ai={{} as AiState}
      who={who}
    />,
  );
const words = (html: string) => html.split(/<[^>]*>/).filter(Boolean);
/** Each day with its rows, each as its address and its text. */
const days = (html: string) =>
  [...html.matchAll(/<section.*?<\/section>/g)].map(([day]) => [
    /<h2[^>]*>(.*?)<\/h2>/.exec(day)?.[1],
    ...[...day.matchAll(/<li>(.*?)<\/li>/g)].map(([, row = '']) => [
      /href="([^"]*)"/.exec(row)?.[1] ?? null,
      ...words(row).filter((text) => text !== '›'),
    ]),
  ]);
const many = (count: number) => Array.from({ length: count }, (_, n) => began(at(25), n + 1));

describe('ActivityScreen', () => {
  it('links Sentinel history to Pull requests and finds decisions by PR, agent and outcome', () => {
    const decision: Entry = {
      did: 'decided',
      who: 'sentinel',
      number: 14,
      at: at(25),
      what: 'Owner review needed.',
    };
    const known = { ...facts, log: [decision, ...log] } as unknown as Facts;
    const row = ['#/p/thing/pulls', '12:00', 'Sentinel', 'Owner review needed.', 'PR #14'];
    expect(days(drawn(null, known))[0]?.[1]).toEqual(row);
    expect(days(drawn('sentinel', known))).toEqual([['Today', row]]);
    expect(drawn('forge', known)).not.toContain(decision.what);
    expect(matching(known.log!, 'sentinel pr #14 owner', known)).toEqual([decision]);
    expect(matching(known.log!, 'task 14', known)).not.toContain(decision);
    expect(brief(decision, { board: null })).toBe('PR #14 · Owner review needed.');
  });

  it('shows a live Sentinel operation even before the first decision, only in relevant views', () => {
    const working = { log: [], helm: { sentinel: { busy: 'Rechecking #12' } } };
    for (const who of [null, 'sentinel'] as const) {
      const html = drawn(who, working);
      expect(html).toContain('Rechecking #12');
      expect(html).toContain('href="#/p/thing/pulls"');
      expect(html).not.toContain('did nothing');
    }
    expect(drawn('helm', working)).not.toContain('Rechecking #12');
  });

  it('shows a note under both agents and finds it by its recipient, contents and outcome', () => {
    const note: Entry = {
      did: 'note',
      who: 'forge',
      to: { id: 7, name: 'Docs team' },
      id: 'note-1',
      at: at(25),
      text: 'The export includes <orders>.',
      status: 'used',
    };
    const notes = { log: [note] };
    expect(days(drawn(7, notes))).toEqual([
      [
        'Today',
        [null, '12:00', 'Forge', 'Note to Docs team — The export includes &lt;orders&gt;.', 'Used'],
      ],
    ]);
    expect(days(drawn('forge', notes))).toEqual(days(drawn(null, notes)));
    expect(drawn('radar', notes)).toContain('Radar did nothing in this project yet.');
    expect(drawn('radar', notes)).not.toContain('The export includes');
    expect(matching([note], 'forge docs export used', facts as unknown as Facts)).toEqual([note]);
    expect(brief(note, { board: null })).toBe('Left a note for Docs team.');
  });

  it('has one part for each day, and each line opens what it names', () => {
    expect(days(drawn())).toEqual([
      [
        'Today',
        [
          '#/p/thing/tasks/14',
          '13:41',
          'Forge',
          'Started the work. The checks are running.',
          'Task 14',
        ],
        ['#/p/thing/tasks', '10:05', 'Radar', 'Added 2 tasks.'],
        ['#/p/thing/drafts', '09:12', 'Signal', 'Wrote 3 drafts.'],
      ],
      [
        'Thursday 24 December',
        ['#/p/thing/tasks/9', '18:10', 'Helm', 'Answered you and changed the task.', 'Task 9'],
        [null, '10:00', 'Old name', 'Found nothing new that is worth a task.'],
        [null, '09:00', 'Gone &lt;one&gt;', 'Found nothing new that is worth a task.'],
      ],
    ]);
  });

  it('shows the lines of one agent alone', () => {
    expect(days(drawn('forge')).flat(2)).not.toContain('Radar');
    expect(days(drawn('forge'))).toHaveLength(1);
    expect(days(drawn(2))).toEqual([
      [
        'Thursday 24 December',
        [null, '10:00', 'Old name', 'Found nothing new that is worth a task.'],
      ],
    ]);
  });

  it('keeps the line of an agent that is gone, and does not give it to the one with its number', () => {
    const agents = { agents: [{ id: 2, name: 'Price watch', added: at(24, '11:00') }] };
    const its = ran(at(25, '09:00'), { id: 2, name: 'Price watch' }, 0);
    const known = { agents, log: [its, ...log.slice(4)] };
    const lines = (who: Who | null) =>
      days(drawn(who, known)).flatMap(([, ...rows]) => rows.map((row) => row?.[2]));
    expect(lines(null)).toEqual(['Price watch', 'Old name', 'Gone &lt;one&gt;']);
    expect(lines(2)).toEqual(['Price watch']);
    // Nobody has the number of this one now.
    expect(lines(5)).toEqual(['Gone &lt;one&gt;']);
  });

  it('has a closed list of links as its filter, with every agent that the log can name', () => {
    const html = drawn('forge');
    const filter = /<details[^>]*>.*?<\/details>/.exec(html)?.[0] ?? '';
    expect(filter).not.toMatch(/<details[^>]* open/);
    expect(filter).toMatch(/<summary[^>]*>.*Forge.*<\/summary>/);
    const links = [...filter.matchAll(/<a href="([^"]*)"([^>]*)>(.*?)<\/a>/g)];
    expect(links.map(([, href, , name = '']) => [href, words(name).join('')])).toEqual([
      ['#/p/thing/activity', 'Everyone'],
      ['#/p/thing/activity?who=helm', 'Helm'],
      ['#/p/thing/activity?who=radar', 'Radar'],
      ['#/p/thing/activity?who=forge', 'Forge'],
      ['#/p/thing/activity?who=beacon', 'Beacon'],
      ['#/p/thing/activity?who=signal', 'Signal'],
      ['#/p/thing/activity?who=sentinel', 'Sentinel'],
      ['#/p/thing/activity?who=2', 'Issue reader'],
      ['#/p/thing/activity?who=5', 'Gone &lt;one&gt;'],
    ]);
    expect(
      links.filter(([, , more]) => more?.includes('aria-current')).map(([, href]) => href),
    ).toEqual(['#/p/thing/activity?who=forge']);
    expect(drawn()).toMatch(/<summary[^>]*>.*Everyone.*<\/summary>/);
  });

  it('shows 50 lines, and the rest after a press', () => {
    const html = drawn(null, { log: many(51) });
    expect(html.match(/<li>/g)).toHaveLength(50);
    expect(html).toContain('>Show more</button>');
    expect(drawn(null, { log: many(50) })).not.toContain('Show more');
  });

  it('finds a line by what it says, by its agent and by its task', () => {
    const known = {
      ...facts,
      board: { tasks: [{ id: 14, title: 'Repair the footer' }] },
    } as unknown as Facts;
    const found = (query: string) =>
      matching(log as unknown as Entry[], query, known).map((one) => log.indexOf(one as never));
    expect(found('')).toEqual([0, 1, 2, 3, 4, 5]);
    expect(found('started')).toEqual([0]);
    expect(found('FOOTER')).toEqual([0]);
    expect(found('task 9')).toEqual([3]);
    expect(found('signal')).toEqual([2]);
    expect(found('old nothing')).toEqual([4]);
    expect(found('no such word')).toEqual([]);
  });

  it('has the search only above lines', () => {
    expect(drawn()).toContain('aria-label="Search the activity"');
    expect(drawn(null, { log: [] })).not.toContain('type="search"');
    expect(drawn('beacon')).not.toContain('type="search"');
  });

  it('says that there is nothing, and not before the log is there', () => {
    expect(drawn(null, { log: [] })).toContain('The agents did nothing in this project yet.');
    expect(drawn('beacon')).toContain('Beacon did nothing in this project yet.');
    expect(drawn(null, { log: null })).not.toContain('did nothing');
    expect(drawn(null, { log: null }, { log: 'It broke.' })).toContain(
      '<p class="note problem">It broke.</p>',
    );
  });
});
