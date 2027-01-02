import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Entry } from '../../shared/activity';
import type { AiState } from '../../shared/ai';
import type { Task } from '../../shared/board';
import type { Helm } from '../../shared/helm';
import type { Project } from '../../shared/project';
import type { Standing } from './counting';
import type { State } from './desk';
import { weekly } from './planning';
import { trouble } from './reading';
import type { Who } from './route';
import {
  about,
  adds,
  atWork,
  brief,
  charted,
  digest,
  faults,
  gives,
  landing,
  lately,
  narrowed,
  numbered,
  outlook,
  rests,
  since,
  span,
  summed,
  today,
  unread,
} from './surveying';

/** A moment by the clock of this Mac, in December 2026. The 25th is a Friday. */
const at = (day: number, clock = '12:00') =>
  new Date(2026, 11, day, ...(clock.split(':').map(Number) as [number, number])).toISOString();
const midnight = (day: number, month = 11) => new Date(2026, month, day).getTime();
const now = new Date(at(25, '13:41'));

const task = (id: number, more: object = {}) =>
  ({ id, title: `Title ${id}`, added: at(1), by: 'claude', ...more }) as Task;
const stands = (kind: Standing['kind']) => ({ kind }) as Standing;
const ended = (day: number, id: number, end: string, more: object = {}) =>
  ({
    did: 'ended',
    who: 'forge',
    at: at(day),
    task: id,
    end,
    failed: null,
    pull: null,
    ...more,
  }) as Entry;
const ran = (when: string, who: unknown, more: object = {}) =>
  ({ did: 'ran', who, at: when, ran: { ok: true, added: 0, summary: '', ...more } }) as Entry;
const sought = (when: string, added: number) =>
  ({ did: 'sought', who: 'signal', at: when, ran: { ok: true, added } }) as Entry;

const project: Project = {
  name: 'thing',
  folder: '~/thing',
  repo: 'https://github.com/o/thing',
  site: null,
};
const ai = { models: {}, claude: { ready: true } } as unknown as AiState;
const state = (facts: object = {}, more: object = {}) =>
  ({
    facts: {
      board: { tasks: [] },
      helm: null,
      forge: { task: null, step: null },
      log: [],
      ...facts,
    },
    doing: {},
    said: {},
    posted: {},
    ...more,
  }) as unknown as State;

afterEach(() => vi.unstubAllGlobals());

describe('the words of a day and of days', () => {
  it('names today', () => {
    expect(today(now)).toBe('Friday, 25 December');
  });

  it('names a month once when both days are in it', () => {
    expect(span(midnight(12), midnight(25))).toBe('12 to 25 December');
    expect(span(midnight(28, 10), midnight(11))).toBe('28 November to 11 December');
  });

  it('writes both dates in full where a language has the month first', () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', { language: 'en-US' });

    expect(span(midnight(12), midnight(25))).toBe('December 12 to December 25');
    expect(span(midnight(28, 10), midnight(11))).toBe('November 28 to December 11');
  });

  it('says the chart to a user who does not see it', () => {
    const days = [
      { day: midnight(23), count: 2 },
      { day: midnight(24), count: 0 },
      { day: midnight(25), count: 1 },
    ];
    expect(charted(days)).toBe(
      '3 changes pushed from 23 to 25 December: 2 on 23 December, 1 on 25 December',
    );
  });
});

describe('the words under the numbers', () => {
  it('says what waits, each kind once and always in the same order', () => {
    expect(summed([])).toBe('Nothing now');
    expect(summed((['check', 'question', 'change'] as const).map(stands))).toBe(
      'A change, a question and a failed check',
    );
    expect(summed([stands('stopped'), stands('change'), stands('change')])).toBe(
      '2 changes and a stopped task',
    );
    expect(summed([stands('release'), stands('release')])).toBe('2 failed releases');
    expect(summed([stands('release'), stands('trial')])).toBe(
      'A failed release and a live check that did not run',
    );
    expect(summed([stands('trial'), stands('trial')])).toBe('2 live checks that did not run');
    const four = ['change', 'change', 'question', 'check', 'stopped'] as const;
    expect(summed(four.map(stands))).toBe('2 changes, a question and 2 more');
    expect(summed([stands('approval')], { drafts: 3 })).toBe('A proposal and 3 drafts');
    expect(summed([], { drafts: 1, asks: true })).toBe('A draft and Forge setup');
  });

  it('summarizes the last 24 hours of progress', () => {
    expect(digest([], now)).toBeNull();
    expect(
      digest(
        [
          ended(25, 9, 'pushed', { pull: 12 }),
          ran(at(25, '09:00'), 'radar', { added: 2 }),
          sought(at(25, '08:00'), 3),
          ended(20, 4, 'pushed', { pull: 9 }),
        ],
        now,
      ),
    ).toBe('Last 24 hours: 1 pull request opened, 2 tasks found and 3 outreach drafts written.');
  });

  it('counts each change that went out in the last 24 hours, whatever its release came to', () => {
    const ends = ['pushed', 'unreleased', 'released', 'broke', 'failing'];
    const all = ends.map((end, n) => ended(25, n + 1, end));
    expect(digest(all, now)).toBe('Last 24 hours: 5 changes pushed.');
    expect(digest([ended(25, 1, 'waits'), ended(25, 2, 'empty')], now)).toBeNull();
  });

  it('counts an answered comment in the last 24 hours, and no question of Helm', () => {
    const answered = (id: number, asks: boolean) =>
      ({ did: 'answered', who: 'helm', at: at(25), task: id, asks, changed: null }) as Entry;
    expect(digest([answered(4, false), answered(5, true)], now)).toBe(
      'Last 24 hours: 1 comment answered.',
    );
    expect(digest([answered(5, true)], now)).toBeNull();
  });

  it('counts the open tasks that were added today', () => {
    const closed = { closed: { at: at(25), as: 'done' } };
    const tasks = [
      task(1),
      task(2, { added: at(25, '00:01') }),
      task(3, { added: at(25), ...closed }),
    ];
    expect(adds(tasks, now)).toBe('1 added today');
    expect(adds([task(1), task(2, { added: at(24, '23:59') })], now)).toBe('None added today');
  });

  it('says how the pushed changes got on, from the log and from the tasks', () => {
    const push = (id: number, day: number) => ({ task: id, day: midnight(day) });
    const log = [
      ended(25, 9, 'pushed', { pull: 12 }),
      ended(24, 10, 'released'),
      ended(23, 8, 'pushed'),
    ];
    const byHand = task(7, { forged: { ok: true, opened: { ok: true, number: 13 } } });

    expect(landing([], [], log)).toBe('None since Monday');
    expect(landing([push(9, 25)], [], log)).toBe('With a pull request');
    expect(landing([push(9, 25), push(7, 25)], [byHand], log)).toBe('Each with a pull request');
    expect(landing([push(9, 25), push(10, 24), push(8, 23)], [], log)).toBe(
      '1 with a pull request, 1 released',
    );
    expect(landing([push(10, 24)], [], log)).toBe('1 released');
    expect(landing([push(8, 23)], [], log)).toBe('No pull request');
    // The pull request of another day is that of another change.
    expect(landing([push(9, 24)], [], log)).toBe('No pull request');
  });

  it('says what Helm does next with Forge', () => {
    const helm = (more: object = {}, on = true) =>
      ({
        on,
        pace: { tries: 3 },
        forge: { on: true, next: 14, today: 2, again: null, ...more },
      }) as Helm;

    expect(gives(helm())).toBe('Task 14 is next');
    expect(gives(helm({ today: 0 }))).toBe('Task 14 is next');
    expect(gives(helm({ today: 3 }))).toBe('Task 14 is next');
    expect(gives(helm({ next: null }))).toBe('No open task fits now');
    expect(gives(helm({ again: at(25, '14:20') }))).toBe('Helm waits until 14:20');
    expect(gives(helm({ stopped: 'EACCES' }))).toBe('Helm stopped after 3 failures');
    const saves = { plans: [{ tool: 'claude', used: 90 }], until: null };
    expect(gives(helm({ saves }))).toBe('Helm waits for the weekly limit');
    expect(gives(helm({ saves, today: 3 }))).toBe('Helm waits for the weekly limit');
    expect(gives(helm({ saves, next: null }))).toBe('No open task fits now');
    expect(gives(helm({ on: false }))).toBe('Helm gives Forge no tasks');
    expect(gives(helm({}, false))).toBe('Helm is off');
  });

  it('names one change by what it waits for, and more by their tasks', () => {
    const pulled = task(9, { forged: { ok: true, opened: { ok: true, number: 12 } } });
    expect(rests([])).toBe('Nothing now');
    expect(rests([{ task: pulled, stands: stands('change') }])).toBe('Pull request 12');
    expect(rests([{ task: task(9), stands: stands('change') }])).toBe('Task 9');
    expect(rests([{ task: task(7), stands: stands('check') }])).toBe('A check failed on task 7');
    expect(rests([{ task: task(7), stands: stands('release') }])).toBe(
      'The release failed on task 7',
    );
    expect(rests([{ task: task(7), stands: stands('question') }])).toBe('A question on task 7');
    expect(rests([9, 5, 7].map((id) => ({ task: task(id), stands: stands('change') })))).toBe(
      'Tasks 5, 7 and 9',
    );
  });

  it('names a few tasks, and counts the rest', () => {
    expect(numbered([9])).toBe('task 9');
    expect(numbered([12, 9])).toBe('tasks 9 and 12');
    expect(numbered([1, 2, 3, 4, 5])).toBe('tasks 1, 2, 3 and 2 more');
  });
});

describe('the second line of a task that waits', () => {
  it('has the number, and the one thing that the badge does not say', () => {
    const check = {
      ran: true,
      steps: [
        { name: 'lint', ok: true },
        { name: 'test', ok: false },
      ],
    };
    expect(about(task(12))).toBe('Task 12');
    expect(about(task(9, { forged: { ok: true, opened: { ok: true, number: 12 } } }))).toBe(
      'Task 9, pull request 12',
    );
    expect(about(task(7, { forged: { ok: true, checks: check } }))).toBe(
      'Task 7, the check "test"',
    );
    // The check that the change broke is named, not one that fails without the change too.
    const two = {
      ran: true,
      steps: [
        { name: 'lint', ok: false, alone: true },
        { name: 'test', ok: false },
      ],
    };
    expect(about(task(7, { forged: { ok: true, checks: two } }))).toBe('Task 7, the check "test"');
  });
});

describe('what an agent did last', () => {
  const of = (who: Parameters<typeof lately>[0], facts: object, more: object = {}, at = project) =>
    lately(who, state(facts, more), at, now);

  it('says when Helm looks again', () => {
    const helm = (more: object = {}) => ({
      on: true,
      busy: false,
      looks: at(25, '13:47'),
      ...more,
    });
    expect(of('helm', { helm: helm() })).toBe('Looks again in 6 minutes');
    expect(of('helm', { helm: helm({ looks: at(25, '13:00') }) })).toBe('Looks again soon');
    expect(of('helm', { helm: helm({ busy: true }) })).toBe('Looks at the tasks now');
    expect(of('helm', { helm: helm({ on: false, looks: null }) })).toBe('Off');
    expect(of('helm', { helm: helm({ looks: null }) })).toBe('On');
    expect(of('helm', { helm: helm({ strain: 'heat' }) })).toBe('Waits until the Mac is cooler');
    const quiet = { from: '22:00', to: '07:00' };
    expect(of('helm', { helm: helm({ quiet, rests: true }) })).toBe('Quiet hours until 07:00');
    expect(of('helm', { helm: helm({ quiet }) })).not.toContain('Quiet');
    const waits = (until: string | null) =>
      of('helm', { helm: helm({ quiet, rests: true, saves: { plans: [], until } }) });
    expect(waits(at(28, '09:00'))).toBe('Waits for the weekly limit until Monday');
    expect(waits(at(25, '18:00'))).toBe('Waits for the weekly limit until 18:00');
    expect(waits(null)).toBe('Waits for the weekly limit');
    expect(of('helm', { helm: null })).toBe('');
  });

  it('says what the newest run of an agent came to, and when', () => {
    const log = [
      ran(at(25, '10:05'), 'radar', { added: 2 }),
      ran(at(24), { id: 2, name: 'Issue reader' }, { added: 1 }),
      sought(at(23), 0),
      ran(at(16), 'beacon'),
      ran(at(15), 'radar', { added: 5 }),
    ];
    expect(of('radar', { log })).toBe('Added 2 tasks at 10:05');
    expect(of(2, { log })).toBe('Added 1 task yesterday');
    expect(of('signal', { log })).toBe('Found nobody on Wednesday');
    expect(of('signal', { log: [sought(at(25, '09:12'), 3)] })).toBe('Wrote 3 drafts at 09:12');
    expect(of('beacon', { log })).toBe('Found nothing on 16 December');
    expect(of('radar', { log: [ran(at(25, '10:05'), 'radar', { ok: false })] })).toBe(
      'Failed at 10:05',
    );
    expect(of(3, { log })).toBe('Did not run yet');
    // The number was given again after that run.
    const agents = (added: string) => ({ agents: [{ id: 2, name: 'Price watch', added }] });
    expect(of(2, { log, agents: agents(at(24, '12:01')) })).toBe('Did not run yet');
    expect(of(2, { log, agents: agents(at(24)) })).toBe('Added 1 task yesterday');
    expect(of('radar', { log: null })).toBe('');
  });

  it('says what Forge works on, or worked on last', () => {
    const log = [ended(25, 9, 'pushed')];
    expect(of('forge', { log, forge: { task: 14, step: 'code' } })).toBe('Task 14');
    expect(of('forge', { log })).toBe('Worked on task 9 at 12:00');
    expect(of('forge', { log: [] })).toBe('Did no work yet');
    expect(of('forge', { log: [] }, {}, { ...project, repo: null })).toBe('No repo to work on');
  });
});

describe('when an agent did something, on a Mac with a 12-hour clock', () => {
  it('is at its clock today', () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', { language: 'en-US' });

    const last = (when: string) =>
      lately('radar', state({ log: [ran(when, 'radar', { added: 2 })] }), project, now);
    expect(last(at(25, '09:05'))).toMatch(/^Added 2 tasks at 9:05\sAM$/);
    expect(last(at(3, '09:05'))).toBe('Added 2 tasks on December 3');
  });
});

describe('atWork', () => {
  it('is true for each agent of the user that runs', () => {
    const agents = { agents: [1, 2, 3].map((id) => ({ id, running: id > 1 })) };
    expect([1, 2, 3].map((id) => atWork(id, state({ agents })))).toEqual([false, true, true]);
  });
});

describe('since when an agent works', () => {
  const start = '2026-12-25T13:20:00.000Z';
  const began14 = { did: 'began', who: 'forge', at: start, task: 14 };
  const ended14 = { did: 'ended', who: 'forge', at: start, task: 14, end: 'waits' };
  const of = (who: Who, facts: object) => since(who, state(facts));

  it('is what the app says of a run', () => {
    expect(of('radar', { board: { running: true, since: start } })).toBe(start);
    expect(of('beacon', { beacon: { running: true, since: start } })).toBe(start);
    expect(of('signal', { signal: { running: true, since: start } })).toBe(start);
    const agents = [{ id: 3, running: true, since: start }, { id: 4 }];
    expect(of(3, { agents: { agents } })).toBe(start);
    expect(of(4, { agents: { agents } })).toBeUndefined();
    expect(of('radar', { board: { running: false } })).toBeUndefined();
  });

  it('is what the log says of the work on a task', () => {
    const forge = { task: 14, step: 'code' };
    const other = { did: 'began', who: 'beacon', at: '2026-12-25T13:30:00.000Z', task: 9 };
    expect(of('forge', { forge, log: [other, began14] })).toBe(start);
    const work = { task: 9, step: 'code' };
    expect(of('beacon', { beacon: { work }, log: [other, began14] })).toBe(other.at);
  });

  // Checks that run again and a push are no work of an agent, and the log has no beginning of them.
  it('is nothing when the log has no beginning of what goes on', () => {
    const forge = { task: 14, step: 'checks' };
    expect(of('forge', { forge, log: [ended14, began14] })).toBeUndefined();
    expect(of('forge', { forge: { task: 9, step: 'code' }, log: [began14] })).toBeUndefined();
    expect(of('forge', { forge, log: null })).toBeUndefined();
  });
});

describe('a line of the log in short', () => {
  const tasks = [15, 16].map((id) => task(id, { added: at(25) }));
  const short = (entry: object, facts: object = {}) =>
    brief(entry as Entry, state({ board: { tasks }, ...facts }).facts);

  it('names the tasks that a run added', () => {
    expect(short(ran(at(25), 'radar', { added: 2 }))).toBe('Added tasks 15 and 16.');
    // One of them is not on the board any more.
    expect(short(ran(at(25), 'radar', { added: 3 }))).toBe('Added 3 tasks.');
    expect(short(ran(at(25), 'radar'))).toBe('Found nothing new.');
    expect(short(ran(at(25), 'radar', { ok: false }))).toBe('The run failed.');
    expect(short(sought(at(25), 3))).toBe('Wrote 3 drafts.');
    expect(short(sought(at(25), 0))).toBe('Found nobody new.');
  });

  it('names the task that Forge or Helm did something with', () => {
    expect(short({ did: 'began', task: 14 })).toBe('Started task 14.');
    expect(short({ did: 'gave', task: 14 })).toBe('Gave Forge task 14.');
    expect(short({ did: 'answered', task: 12, asks: true })).toBe('Asked you about task 12.');
    expect(short({ did: 'answered', task: 9, asks: false })).toBe('Answered you on task 9.');
  });

  it('says how each work of Forge ended', () => {
    const ends = {
      pushed: 'Pushed task 9.',
      unreleased: 'Pushed task 9 and did not release it.',
      released: 'Released task 9.',
      broke: 'Released task 9, and the live page stopped answering.',
      failing: 'Released task 9, and your script failed.',
      waits: 'Changed the code for task 9.',
      blocked: 'Left the code as it is for task 9.',
      empty: 'Changed no file for task 9.',
      unsafe: 'Made an unsafe change for task 9, which was removed.',
      later: 'Found no AI for task 9.',
      failed: 'Could not finish task 9.',
    };
    for (const [end, text] of Object.entries(ends))
      expect(short(ended(25, 9, end)), end).toBe(text);
    expect(short(ended(25, 9, 'pushed', { pull: 12 }))).toBe('Opened pull request 12.');
    expect(short(ended(25, 7, 'waits', { failed: 'test' }))).toBe('Stopped on task 7.');
  });
});

describe('what a project that was not read says', () => {
  const texts = (more: object = {}, there = ai) =>
    unread(project, there, state({}, more)).map(({ text }) => text);

  it('says what a reading does', () => {
    expect(texts()).toEqual([expect.stringContaining('an AI reads its files')]);
  });

  it('says what stands in the way instead', () => {
    expect(texts({}, { ...ai, models: null } as unknown as AiState)[0]).toContain(
      'No AI tool is ready.',
    );
  });

  it('says that a reading goes on, and why the last one failed', () => {
    expect(texts({ doing: { read: 'read' } })).toEqual([
      'Reading the project. This can take a few minutes. You can leave this screen, and the reading goes on.',
    ]);
    const lines = unread(
      project,
      ai,
      state({ profile: { found: null } }, { said: { read: 'No.' } }),
    );
    expect(lines).toContainEqual({ text: 'No.', problem: true });
  });

  it('says for a new project what begins after the reading, and for an older one nothing of it', () => {
    const facts = { profile: { found: null, starts: true } };
    const said = (of: Project) => unread(of, ai, state(facts)).map(({ text }) => text);
    expect(said(project)[1]).toBe(
      'Helm starts the agents automatically on your AI plan. Forge and Beacon can push changes and open pull requests. With auto-deploy on, changes that pass all release checks can reach the main branch.',
    );
    expect(said({ ...project, repo: null, site: 'https://thing.example/' })[1]).toBe(
      'Helm starts the agents automatically on your AI plan.',
    );
    expect(unread(project, ai, state({ profile: { found: null } }))).toHaveLength(1);
  });

  it('says once why no reading can begin, when the last one failed for that', () => {
    const none = { ...ai, models: null } as unknown as AiState;
    const why = trouble('ai', null);
    expect(unread(project, none, state({}, { said: { read: why } }))).toEqual([
      { text: why, problem: true },
    ]);
    expect(unread(project, none, state({}, { said: { read: 'No.' } }))).toHaveLength(2);
  });
});

describe('the rest', () => {
  it('says each fault of a look once, and none for a part that is there', () => {
    const said = { radar: 'Broken.', log: 'Broken.', signal: 'Other.' };
    expect(
      faults(state({ board: null, log: null, signal: null }, { said }), ['radar', 'log']),
    ).toEqual([{ text: 'Broken.', problem: true }]);
    expect(faults(state({}, { said }), ['radar', 'log'])).toEqual([]);
  });

  it('says that the log is empty, for everyone or for one agent', () => {
    expect(narrowed(null)).toBe('The agents did nothing in this project yet.');
    expect(narrowed('Beacon')).toBe('Beacon did nothing in this project yet.');
  });
});

describe('what Helm does next', () => {
  const due = { on: false, next: { ok: true, at: null } };
  const giving = { on: true, next: null, today: 0, again: null };
  const helm = (more: object = {}) =>
    ({
      ...{ on: true, waits: [], rounds: [], agents: [], radar: due, beacon: due, signal: due },
      ...{ forge: { ...giving, on: false }, content: giving },
      discovery: { area: 'search', code: 0, content: 0, hours: 1, misses: 0, ...more },
    }) as unknown as Helm;
  const says = (more?: object) =>
    outlook(helm(more), [], project, ai, [], now).map(({ text }) => text);

  it('says that new pages wait for the next week, and nothing of tasks that are not ready', () => {
    const until = at(28, '00:00');

    expect(says()).toContain('Beacon has no ready content tasks.');
    const lines = says({ pagesPaused: { tasks: [7, 9], until } });
    expect(lines).toContain(
      `Beacon began three new pages this week, the most for one week. 2 more wait until ${weekly(until)}.`,
    );
    expect(lines).not.toContain('Beacon has no ready content tasks.');
    expect(says({ pagesPaused: { tasks: [7], until } }).join()).toContain('1 more waits until');
  });
});
