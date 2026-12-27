import { describe, expect, it } from 'vitest';
import type { Ended, Entry, Ranged, Searched } from '../../shared/activity';
import type { Ran, Task } from '../../shared/board';
import type { Round } from '../../shared/helm';
import type { Sought } from '../../shared/signal';
import type { Facts } from './desk';
import { day, found, gist, line, result, soon, when } from './telling';

/** A moment by the clock of this Mac, in December 2026. The 25th is a Friday. */
const at = (date: number, clock = '12:00') =>
  new Date(2026, 11, date, ...(clock.split(':').map(Number) as [number, number])).toISOString();
const now = new Date(at(25, '13:41'));

const ran = (who: Ranged['who'], added: number | null, moment = at(25, '10:05')): Ranged => ({
  did: 'ran',
  who,
  at: moment,
  ran: (added === null
    ? { ok: false, at: moment, why: 'unread', detail: null }
    : { ok: true, at: moment, by: 'claude', added, summary: 'Two faults.' }) as Ran,
});
const sought = (added: number | null, moment = at(25, '09:12')): Searched => ({
  did: 'sought',
  who: 'signal',
  at: moment,
  ran: (added === null
    ? { ok: false, at: moment, why: 'unread', detail: null }
    : { ok: true, at: moment, by: 'claude', added, left: 0, summary: 'Two sites.' }) as Sought,
});
const ended = (end: Ended['end'], more: Partial<Ended> = {}): Ended => ({
  did: 'ended',
  who: 'forge',
  at: at(25, '13:35'),
  task: 9,
  end,
  failed: null,
  pull: null,
  ...more,
});
const facts = (more: Partial<Record<keyof Facts, unknown>> = {}) =>
  ({
    board: { tasks: [] },
    helm: { pace: { day: 3 } },
    forge: { task: null, step: null },
    signal: { drafts: [] },
    log: [],
    ...more,
  }) as unknown as Facts;
const says = (entry: Entry, known = facts()) => line(entry, known, now).text;
const leads = (entry: Entry, known = facts()) => line(entry, known, now).place;

describe('the time', () => {
  it('is the clock for today, then a day, and then a date', () => {
    expect(when(at(25, '09:05'), now)).toBe('09:05');
    expect(when(at(24, '23:59'), now)).toBe('Yesterday');
    expect(when(at(23), now)).toBe('Wednesday');
    expect(when(at(19, '00:01'), now)).toBe('Saturday');
    expect(when(at(18), now)).toBe('18 December');
    expect(when(new Date(2025, 11, 24).toISOString(), now)).toBe('24 December 2025');
  });

  it('names a day of the log', () => {
    expect(day(at(25, '00:00'), now)).toBe('Today');
    expect(day(at(24), now)).toBe('Thursday 24 December');
  });

  it('says when Helm looks again', () => {
    expect(soon(at(25, '13:47'), now)).toBe('In 6 minutes');
    expect(soon(at(25, '13:42'), now)).toBe('In 1 minute');
    // The Mac slept, or the look before it goes on.
    expect(soon(at(25, '13:00'), now)).toBe('Soon');
    expect(soon(null, now)).toBe('Off');
  });
});

describe('a run', () => {
  it('is told in a word or two', () => {
    expect(result(ran('radar', 1))).toBe('1 task');
    expect(result(ran('radar', 2))).toBe('2 tasks');
    expect(result(ran('radar', 0))).toBe('Nothing');
    expect(result(ran('radar', null))).toBe('Failed');
    expect(result(sought(3))).toBe('3 drafts');
    expect(result(sought(0))).toBe('Nobody');
    expect(result(sought(null))).toBe('Failed');
  });

  it('says what it found, or why it failed in the words of its agent', () => {
    expect(found(ran('radar', 2))).toBe('Two faults.');
    expect(found(sought(2))).toBe('Two sites.');
    expect(found(ran('radar', null))).toContain('Radar works from');
    expect(found(ran('beacon', null))).toContain('Beacon works from');
    expect(found(ran({ id: 1, name: 'Mine' }, null))).toContain('your agents work from');
    expect(found(sought(null))).toContain('Signal works from');
  });
});

describe('a line of the log', () => {
  it('says what a run added, and opens it', () => {
    const task = { id: 15, added: at(25, '10:05'), by: 'claude' } as Task;
    const known = facts({ board: { tasks: [task] } });

    expect(line(ran('radar', 1), known, now)).toEqual({
      text: 'Added 1 task.',
      place: { on: 'task', id: 15 },
    });
    expect(line(ran('radar', 2), known, now)).toEqual({
      text: 'Added 2 tasks.',
      place: { on: 'tasks', tab: 'open' },
    });
    // The app did not say yet what is on the board.
    expect(leads(ran('radar', 1), facts({ board: null }))).toEqual({ on: 'tasks', tab: 'open' });
    expect(line(ran('radar', 0), known, now)).toEqual({
      text: 'Found nothing new that is worth a task.',
      place: null,
    });
    expect(line(ran('radar', null), known, now)).toEqual({ text: 'The run failed.', place: null });
  });

  it('opens the drafts of a run of Signal, the one that it wrote where it stands now', () => {
    const draft = { id: 3, added: at(25, '09:12') };
    const of = (closed?: object) => facts({ signal: { drafts: [{ ...draft, closed }] } });

    expect(line(sought(3), of(), now)).toEqual({
      text: 'Wrote 3 drafts.',
      place: { on: 'drafts', tab: 'waiting', id: null },
    });
    expect(line(sought(1), of(), now)).toEqual({
      text: 'Wrote 1 draft.',
      place: { on: 'drafts', tab: 'waiting', id: 3 },
    });
    expect(leads(sought(1), of({ as: 'sent' }))).toEqual({ on: 'drafts', tab: 'sent', id: 3 });
    expect(line(sought(0), of(), now)).toEqual({
      text: 'Found nobody new who is worth an email.',
      place: null,
    });
  });

  it('says what Forge does only on the line of the work that goes on', () => {
    const begun = (date: number): Entry => ({ did: 'began', who: 'forge', at: at(date), task: 14 });
    const log = [begun(25), begun(24)];
    const known = facts({ log, forge: { task: 14, step: 'checks' } });

    expect(says(begun(25), known)).toBe('Started the work. The checks are running.');
    expect(says(begun(24), known)).toBe('Started the work.');
    expect(says(begun(25), facts({ log }))).toBe('Started the work.');
    expect(leads(begun(25))).toEqual({ on: 'task', id: 14 });
  });

  it('says how the work of Forge ended', () => {
    expect(says(ended('waits'))).toBe('Changed the code. It waits for you.');
    expect(says(ended('waits', { failed: 'test' }))).toBe('Stopped after the check "test" failed.');
    expect(says(ended('pushed', { pull: 12 }))).toBe(
      'Pushed the branch and opened pull request 12.',
    );
    expect(says(ended('pushed'))).toBe('Pushed the branch.');
    expect(says(ended('unreleased'))).toBe('Pushed the branch. It was not released.');
    expect(says(ended('released'))).toBe('Released the change.');
    expect(says(ended('broke'))).toBe('Released the change. Then the live page stopped answering.');
    expect(says(ended('failing'))).toBe('Released the change. Then your script failed.');
    expect(says(ended('blocked'))).toBe('Left the code as it is.');
    expect(says(ended('empty'))).toBe('Changed no file.');
    expect(says(ended('unsafe'))).toBe('The change was not safe, so GritShip removed it.');
    expect(says(ended('later'))).toBe('No AI could do the work.');
    expect(says(ended('failed'))).toBe('Could not finish the work.');
  });

  it('says what Helm did', () => {
    const answered = (asks: boolean, changed: boolean | null): Entry => ({
      did: 'answered',
      who: 'helm',
      at: at(25),
      task: 9,
      asks,
      changed,
    });
    expect(says(answered(true, true))).toBe('Asked you a question.');
    expect(says(answered(false, true))).toBe('Answered you and changed the task.');
    expect(says(answered(false, false))).toBe('Answered you.');
    expect(says(answered(false, null))).toBe('Answered you.');

    const gave = (date: number): Entry => ({
      did: 'gave',
      who: 'helm',
      at: at(date),
      task: 9,
      nth: 2,
    });
    expect(says(gave(25))).toBe('Gave Forge a task, 2 of 3 today.');
    expect(says(gave(24))).toBe('Gave Forge a task, 2 of 3 that day.');
    expect(says(gave(25), facts({ helm: null }))).toBe('Gave Forge a task.');
  });
});

describe('a round of Helm', () => {
  const round = (more: Partial<Round>): Round => ({
    at: at(25, '13:21'),
    heard: null,
    radar: null,
    beacon: null,
    signal: null,
    agents: [],
    forge: null,
    ...more,
  });
  const heard = (settled: number, added = 0) =>
    ({ ok: true, by: 'claude', settled, added }) as const;
  const answered = (task: number, moment: string, asks = false): Entry => ({
    did: 'answered',
    who: 'helm',
    at: moment,
    task,
    asks,
    changed: null,
  });

  it('names the tasks that it answered under, and not those of another round', () => {
    const log = [
      answered(7, at(25, '13:35')),
      answered(12, at(25, '13:20')),
      answered(9, at(25, '13:20')),
      answered(5, at(25, '13:00')),
    ];
    const forge = { ok: true, task: 14, end: 'waits' } as const;

    expect(gist(round({ heard: heard(2), forge }), log)).toBe(
      'Answered you on tasks 9 and 12. Gave Forge task 14.',
    );
    expect(gist(round({ heard: heard(1) }), log)).toBe('Answered you on task 12.');
    // The log keeps a certain number of lines, and those of an old round can be gone.
    expect(gist(round({ heard: heard(2) }), [])).toBe('Answered you on 2 tasks.');
    expect(gist(round({ heard: heard(3, 2) }), null)).toBe(
      'Answered you on 3 tasks. Added 2 tasks by a split.',
    );
  });

  it('names each of many tasks, as nothing else on the row does', () => {
    const log = [5, 3, 1, 4, 2].map((task) => answered(task, at(25, '13:20')));
    expect(gist(round({ heard: heard(5) }), log)).toBe('Answered you on tasks 1, 2, 3, 4 and 5.');
  });

  it('tells a question from an answer', () => {
    const log = [answered(12, at(25, '13:20'), true), answered(9, at(25, '13:20'))];
    expect(gist(round({ heard: heard(2) }), log)).toBe(
      'Asked you a question on task 12. Answered you on task 9.',
    );
  });

  it('says which agents it had run, and what came of it', () => {
    const { ran: radar } = ran('radar', 2);
    const { ran: none } = ran('beacon', 0);
    const { ran: signal } = sought(null);

    expect(
      gist(
        round({
          radar,
          beacon: none,
          signal,
          agents: [{ name: 'Issue reader', ran: radar }],
          forge: { ok: false, task: 14, why: 'fetch', detail: null },
        }),
        [],
      ),
    ).toBe(
      'Started Radar, which added 2 tasks. Started Beacon, which added no task. Started Signal, and the run failed. Started "Issue reader", which added 2 tasks. Forge did not begin on task 14.',
    );
    expect(gist(round({ heard: { ok: false, why: 'later', detail: null } }), [])).toBe(
      'Could not deal with what you wrote.',
    );
    expect(
      gist(
        round({
          forge: { ok: true, task: 1, end: 'pushed' },
          content: { ok: true, task: 2, end: 'waits' },
        }),
        [],
      ),
    ).toBe('Gave Forge task 1. Gave Beacon task 2.');
  });

  it('formats Beacon content work entries and Helm Beacon assignments in activity lines', () => {
    const facts = {
      board: null,
      helm: { pace: { day: 3 } } as never,
      forge: { task: null, step: null },
      beacon: {
        last: null,
        topics: null,
        running: false,
        limits: { run: 3, waiting: 3 },
        work: { task: 2, step: 'code' as const },
      },
      signal: null,
      log: [{ did: 'began' as const, who: 'beacon' as const, at: at(25, '13:30'), task: 2 }],
    };
    expect(line(facts.log[0]!, facts, new Date(at(25, '13:40')))).toEqual({
      text: 'Started the work. An AI is writing the content.',
      place: { on: 'task', id: 2 },
    });
    expect(
      line(
        { did: 'gave', who: 'helm', to: 'beacon', at: at(25, '13:30'), task: 2, nth: 1 },
        facts,
        new Date(at(25, '13:40')),
      ),
    ).toEqual({
      text: 'Gave Beacon a task, 1 of 3 today.',
      place: { on: 'task', id: 2 },
    });
    expect(
      line(
        {
          did: 'ended',
          who: 'beacon',
          at: at(25, '13:35'),
          task: 2,
          end: 'waits',
          failed: null,
          pull: null,
        },
        facts,
        new Date(at(25, '13:40')),
      ),
    ).toEqual({
      text: 'Changed the content. It waits for you.',
      place: { on: 'task', id: 2 },
    });
  });
});
