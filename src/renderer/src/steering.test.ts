import { describe, expect, it } from 'vitest';
import type { Task } from '../../shared/board';
import type { Forge } from '../../shared/forge';
import type { Due, End, Giving, Helm, Pace, Round, Saving, Strain } from '../../shared/helm';
import type { Sought } from '../../shared/signal';
import {
  ahead,
  asked,
  busy,
  cadence,
  caution,
  coming,
  duty,
  errand,
  further,
  gets,
  goes,
  habit,
  hint,
  idle,
  paced,
  partly,
  queue,
  rhythm,
  routine,
  runs,
  share,
  spare,
  timed,
  told,
  touched,
  upcoming,
  wait,
  wrong,
} from './steering';

const pace: Pace = {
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
};
const at = '2026-12-25T12:00:00.000Z';

describe('duty', () => {
  it('says what Helm does, with the numbers that it works by', () => {
    expect(duty(pace)).toBe(
      'Helm leads the other agents. It reads what you write under a task and the tasks that you add, does on the board what you ask for, and answers under the task. It has Radar run when the last run is 24 hours old, or 6 hours old while fewer than 5 tasks are open. When a run that Helm started fails, Helm starts it again after 30 minutes. After 3 tries the run counts, and the next one is due as usual. Helm changes only the board, and nothing of your product.',
    );
    expect(duty({ ...pace, stale: 48, quiet: 12, few: 3 })).toContain(
      'when the last run is 48 hours old, or 12 hours old while fewer than 3 tasks are open',
    );
  });
});

describe('rhythm', () => {
  it('says how often Helm looks when it is on, and what a look costs', () => {
    expect(rhythm(true, pace)).toBe(
      'Helm is on. While GritShip runs, also with its window closed, it looks at this project every 10 minutes. It asks an AI, on your AI plan, only when a task waits for it or a run of Radar is due.',
    );
    expect(rhythm(true, { ...pace, every: 30 })).toContain('every 30 minutes');
  });

  it('says that Helm does nothing by itself when it is off', () => {
    expect(rhythm(false, pace)).toBe(
      'Helm is off. It looks at this project only when you have it look.',
    );
    expect(rhythm(false, pace, true)).toBe(rhythm(false, pace));
  });

  it('says that the work of Forge is on the AI plan too, when Helm gives it tasks', () => {
    expect(rhythm(true, pace, true)).toBe(
      'Helm is on. While GritShip runs, also with its window closed, it looks at this project every 10 minutes. It asks an AI, on your AI plan, only when a task waits for it, a run of Radar is due, or it gives Forge a task.',
    );
  });
});

describe('timed', () => {
  it('names the agents that Helm has run by the clock, by their switches', () => {
    const next: Due = { ok: true, at: null };
    const helm = (beacon: boolean, signal: boolean) => ({
      beacon: { on: beacon, next },
      signal: { on: signal, next },
      agents: [],
    });

    expect(timed(helm(false, false))).toEqual([]);
    expect(timed(helm(true, false))).toEqual(['Beacon']);
    expect(timed(helm(false, true))).toEqual(['Signal']);
    expect(timed(helm(true, true))).toEqual(['Beacon', 'Signal']);
    // The agents of the user have one word for all of them: there can be several.
    const own = [1, 2].map((id) => ({ id, next }));
    expect(timed({ ...helm(true, false), agents: own })).toEqual(['Beacon', 'one of your agents']);
  });
});

describe('rhythm, busy and idle with Beacon and Signal', () => {
  it('say that their runs are on the AI plan too', () => {
    expect(rhythm(true, pace, false, ['Beacon'])).toBe(
      'Helm is on. While GritShip runs, also with its window closed, it looks at this project every 10 minutes. It asks an AI, on your AI plan, only when a task waits for it or a run of Radar or Beacon is due.',
    );
    expect(rhythm(true, pace, true, ['Beacon', 'Signal'])).toContain(
      'only when a task waits for it, a run of Radar, Beacon or Signal is due, or it gives Forge a task.',
    );
    expect(rhythm(false, pace, true, ['Beacon'])).toBe(rhythm(false, pace));
  });

  it('do not name Radar while its switch is off, and no agent while each switch is', () => {
    expect(duty(pace, false)).toContain(
      'answers under the task. It does not have Radar run, because the switch for that is off. When',
    );
    expect(rhythm(true, pace, false, ['Beacon', 'Signal'], false)).toContain(
      'only when a task waits for it or a run of Beacon or Signal is due.',
    );
    expect(rhythm(true, pace, false, [], false)).toContain('only when a task waits for it.');
    expect(rhythm(true, pace, true, [], false)).toContain(
      'only when a task waits for it or it gives Forge a task.',
    );
    expect(idle(0, true, ['Signal'], false)).toBe(
      'Helm looked. No task waits for it, it started no run of Signal, and it gave Forge no task.',
    );
    expect(idle(0, false, [], false)).toBe('Helm looked. No task waits for it.');
    expect(idle(0, true, [], false)).toBe(
      'Helm looked. No task waits for it, and it gave Forge no task.',
    );
  });

  it('name the agents of the user in the same sentences', () => {
    expect(rhythm(true, pace, false, ['Beacon', 'one of your agents'])).toContain(
      'only when a task waits for it or a run of Radar, Beacon or one of your agents is due.',
    );
    expect(idle(0, false, ['one of your agents'])).toBe(
      'Helm looked. No task waits for it, and it started no run of Radar or one of your agents.',
    );
  });

  it('say that a round with more than one run takes longer', () => {
    expect(busy(false, ['Beacon'])).toBe(
      'Helm is at work. This can take a few minutes for each agent that it has run. You can leave this screen, and it goes on.',
    );
    expect(busy(true, ['Beacon', 'Signal'])).toBe(
      'Helm is at work. This can take a few minutes for each agent that it has run, and much longer when it gives Forge a task. You can leave this screen, and it goes on.',
    );
  });

  it('say of a look that did nothing that it started no run of them either', () => {
    expect(idle(0, false, ['Signal'])).toBe(
      'Helm looked. No task waits for it, and it started no run of Radar or Signal.',
    );
    expect(idle(0, true, ['Beacon', 'Signal'])).toBe(
      'Helm looked. No task waits for it, it started no run of Radar, Beacon or Signal, and it gave Forge no task.',
    );
    expect(idle(2, true, ['Beacon'])).toBe(idle(2));
  });
});

describe('routine', () => {
  it('says all that follows from the switch for Beacon, before the user turns it on', () => {
    expect(routine('beacon', false, pace, false, false)).toEqual([
      'With this switch on, and while Helm is on, Helm has Beacon run when its last run is 7 days old, and when it never ran. When a run that Helm started fails, Helm starts it again after 30 minutes. After 3 tries the run counts, and the next one is due as usual.',
      'Beacon then works as it does after a press on its button. An AI looks at the pages that the product has now, and Beacon adds search improvements to the list of tasks. After that it looks for pages that the product lacks: GritShip asks the autocomplete of Google, or of DuckDuckGo, what people type, and Claude Code searches the web, on your Claude plan. Each page that it proposes waits for you. A run changes nothing of the product.',
      'Whether Helm also gives Beacon content tasks to work on, the switch "Take content tasks from Helm" says. It is here while this one is on.',
      'Each run works on your AI plan and can take a few minutes.',
    ]);
    // A website has no content task.
    expect(routine('beacon', false, pace).join(' ')).not.toContain('content');
    expect(routine('beacon', false, { ...pace, beacon: 14 })[0]).toContain('is 14 days old');
    expect(routine('beacon', false, { ...pace, retry: 45, tries: 4 })[0]).toContain(
      'after 45 minutes. After 4 tries',
    );
  });

  it('says all that follows from the switch for Radar, before the user turns it on', () => {
    expect(routine('radar', false, pace)).toEqual([
      'With this switch on, and while Helm is on, Helm has Radar run when its last run is 24 hours old, or 6 hours old while fewer than 5 tasks are open, and when it never ran. When a run that Helm started fails, Helm starts it again after 30 minutes. After 3 tries the run counts, and the next one is due as usual.',
      'Radar then works as it does after a press on its button. An AI looks at the product as it is now, and Radar adds what is worth doing to the list of tasks. It changes nothing of the product.',
      'Each run works on your AI plan and can take a few minutes.',
    ]);
    expect(routine('radar', true, pace, true)[2]).toBe(
      'Helm gives Forge tasks too, so Forge can begin on a task of Radar before you read it.',
    );
  });

  it('says that Forge can get a task of Beacon that nobody read, where Helm gives Forge tasks', () => {
    const words = routine('beacon', true, pace, true, false);

    expect(words).toHaveLength(5);
    expect(words[3]).toBe(
      'Helm gives Forge tasks too, so Forge can begin on a task of Beacon before you read it.',
    );
    expect(routine('beacon', true, pace, true, true)[3]).toBe(
      'Helm gives Forge or Beacon tasks too, so Forge or Beacon can begin on a task of Beacon before you read it.',
    );
    // Signal files no task.
    expect(routine('signal', true, pace, true, true)).toEqual(routine('signal', true, pace));
  });

  it('says that Signal searches the whole web by itself, and that no email is sent', () => {
    expect(routine('signal', false, pace)).toEqual([
      'With this switch on, and while Helm is on, Helm has Signal run when its last run is 24 hours old, and when it never ran. It does so only while fewer than 5 drafts wait for you. When a run that Helm started fails, Helm starts it again after 30 minutes. After 3 tries the run counts, and the next one is due as usual.',
      'Signal then works as it does after a press on its button. Claude Code searches the whole web and reads pages of any site, and Signal adds a draft for each person who is worth one email. With this switch on, such a search begins without you.',
      'No email is sent by this. You still read each draft, and you send each one yourself.',
      'Each run works on your Claude plan and can take a few minutes.',
    ]);
    const other = routine('signal', false, { ...pace, signal: 48, drafts: 3 })[0];
    expect(other).toContain('is 48 hours old');
    expect(other).toContain('fewer than 3 drafts');
  });

  it('says the same while the switch is on', () => {
    for (const which of ['radar', 'beacon', 'signal'] as const) {
      const [rule, ...rest] = routine(which, false, pace);
      expect(routine(which, true, pace)).toEqual([
        rule?.replace(
          'With this switch on, and while Helm is on, Helm has',
          'While Helm is on, it has',
        ),
        ...rest,
      ]);
    }
  });
});

describe('upcoming', () => {
  const now = new Date(at);
  const rest = { atWork: false, stop: null };
  const helm = (next: Due, more: { on?: boolean; busy?: boolean } = {}) => ({
    on: true,
    busy: false,
    radar: { on: true, next },
    beacon: { on: true, next },
    signal: { on: true, next },
    pace,
    ...more,
  });
  const due = (moment: string | null): Due => ({ ok: true, at: moment });

  it('says when the next run is due', () => {
    const later = helm(due('2026-12-26T09:30:00.000Z'));

    expect(upcoming('beacon', later, rest, now, 'UTC')).toBe(
      'The next run of Beacon is due on 26 December 2026 at 09:30. Helm starts it at its first look after that.',
    );
    expect(upcoming('signal', later, rest, now, 'UTC')).toContain('The next run of Signal is due');
  });

  it('says that a run is due now, and when Helm starts it', () => {
    const past = due('2026-12-25T11:59:00.000Z');

    expect(upcoming('beacon', helm(past), rest, now)).toBe(
      'A run of Beacon is due now. Helm starts it at its next look.',
    );
    expect(upcoming('signal', helm(due(null)), rest, now)).toBe(
      'Signal has not run for this project yet. Helm starts its first run at its next look.',
    );
    // While a round goes on, nobody can say whether the turn of the agent is still to come.
    expect(upcoming('signal', helm(past, { busy: true }), rest, now)).toBe(
      'A run of Signal is due now. Helm starts it in this round or in the next one.',
    );
  });

  it('says why no run is due', () => {
    const no = (why: Extract<Due, { ok: false }>['why']) => helm({ ok: false, why });

    expect(upcoming('signal', no('drafts'), rest, now)).toBe(
      'Helm starts no run of Signal now, because 5 drafts or more wait for you. Send or dismiss some first.',
    );
    expect(upcoming('beacon', no('full'), rest, now)).toBe(
      'Helm starts no run of Beacon now, because the board is full. Close some tasks first.',
    );
    expect(upcoming('signal', no('unreadable'), rest, now)).toBe(
      'Helm starts no run of Signal now, because the file signal.json of this project cannot be read. Correct the file first.',
    );
  });

  it('says first what goes on, that Helm is off, or what is in the way of any run', () => {
    const past = due('2026-12-25T11:59:00.000Z');
    const stop = 'No AI tool is ready.';

    expect(upcoming('beacon', helm(past), { atWork: true, stop }, now)).toBe(
      'Beacon is at work now.',
    );
    expect(upcoming('beacon', helm(past, { on: false }), { atWork: false, stop }, now)).toBe(
      'Helm is off, so it starts no run of Beacon now.',
    );
    expect(upcoming('signal', helm(past), { atWork: false, stop }, now)).toBe(
      'Helm can start no run of Signal now. No AI tool is ready.',
    );
  });
});

describe('coming', () => {
  it('says the same of an agent of the user, by its name', () => {
    const helm = { on: true, busy: false, pace };
    const rest = { atWork: false, stop: null };
    const said = (next: Due, more: object = {}) =>
      coming('"Price watch"', next, { ...helm, ...more }, rest, new Date(at), 'UTC');

    expect(said({ ok: true, at: '2026-12-26T09:30:00.000Z' })).toBe(
      'The next run of "Price watch" is due on 26 December 2026 at 09:30. Helm starts it at its first look after that.',
    );
    expect(said({ ok: true, at: null })).toBe(
      '"Price watch" has not run for this project yet. Helm starts its first run at its next look.',
    );
    expect(said({ ok: false, why: 'full' })).toBe(
      'Helm starts no run of "Price watch" now, because the board is full. Close some tasks first.',
    );
    expect(said({ ok: true, at: null }, { on: false })).toBe(
      'Helm is off, so it starts no run of "Price watch" now.',
    );
  });

  it('says that a run which is due comes after the quiet hours', () => {
    const helm = { on: true, busy: false, pace, rests: true as const };
    const rest = { atWork: false, stop: null };
    const said = (at: string | null) => coming('Radar', { ok: true, at }, helm, rest);

    expect(said('2026-12-24T12:00:00.000Z')).toBe(
      'A run of Radar is due now. Helm starts it after the quiet hours.',
    );
    expect(said(null)).toContain('Helm starts its first run after the quiet hours.');
  });

  it('says of an agent that failed again and again what the fault is, and what starts it again', () => {
    const next: Due = { ok: false, why: 'stopped', detail: 'EACCES: permission denied' };
    const helm = { on: true, busy: false, pace };

    expect(coming('Radar', next, helm, { atWork: false, stop: null })).toBe(
      'Helm starts no run of Radar now, because its last 3 runs failed with the same fault: "EACCES: permission denied". Correct that, then run Radar yourself. When that goes well, Helm starts it again.',
    );
  });

  it('says on the switch of Radar that Helm left a run out, and why', () => {
    const due = { on: true, next: { ok: true, at: '2026-12-26T10:00:00.000Z' } as const };
    const helm = { on: true, busy: false, pace, radar: due, beacon: due, signal: due };
    const passed = '2026-12-25T10:00:00.000Z';
    const works = { atWork: false, stop: null };
    const now = new Date('2026-12-25T12:00:00.000Z');

    expect(upcoming('radar', { ...helm, passed }, works, now, 'UTC')).toBe(
      'Helm left out a run of Radar on 25 December 2026 at 10:00, because nothing that Radar reads had changed. The next run of Radar is due on 26 December 2026 at 10:00. Helm starts it at its first look after that.',
    );
    expect(upcoming('beacon', { ...helm, passed }, works, now, 'UTC')).not.toContain('left out');
    expect(upcoming('radar', { ...helm, on: false, passed }, works, now, 'UTC')).toBe(
      'Helm is off, so it starts no run of Radar now.',
    );
  });

  it('says on the switch for the content tasks of Beacon that it gets none any more', () => {
    const due = { on: true, next: { ok: true, at: null } as const };
    const content: Giving = { on: true, next: 4, today: 1, again: null, stopped: 'EACCES' };
    const helm = { on: true, busy: false, pace, radar: due, beacon: due, signal: due, content };
    const works = { atWork: false, stop: null };
    const all = { ...helm, forge: { ...content, stopped: 'EPERM' } };
    const rest = { task: null, step: null };

    expect(ahead(all, rest, [], 'UTC', 'beacon')).toMatch(
      /^Helm gives Beacon no task now, because its work failed 3 times in a row with the same fault: "EACCES"\./,
    );
    expect(gets(all, rest, 'beacon')).toBe(false);
    // That fault keeps Helm from none of its runs.
    expect(upcoming('beacon', helm, works)).toMatch(/^Beacon has not run/);
    expect(runs('beacon', helm, works)).toBe(true);
  });
});

describe('a weekly limit that Helm leaves to the user', () => {
  const claude: Saving = { plans: [{ tool: 'claude', used: 87 }], until: '2026-12-28T09:00:00Z' };
  const both: Saving = {
    plans: [
      { tool: 'agy', used: 86 },
      { tool: 'claude', used: 91 },
    ],
    until: null,
  };
  const free = { atWork: false, stop: null };
  const calm: Forge = { task: null, step: null };
  const due = (saves?: Saving, on = true) => ({
    on,
    next: { ok: true, at: null, ...(saves ? { saves } : {}) } as Due,
  });
  const giving = (more: Partial<Giving> = {}): Giving => ({
    ...{ on: true, next: 4, today: 1, again: null },
    ...more,
  });
  const helm = (more: Partial<Helm> = {}): Helm => ({
    ...{ on: true, busy: false, looks: at, waits: [], rounds: [], agents: [], pace },
    ...{ radar: due(), beacon: due(), signal: due(), forge: giving() },
    ...more,
  });

  it('is said on the switch of an agent, with the time when Helm goes on', () => {
    const held = helm({ radar: due(claude), signal: due(both), rests: true });

    expect(upcoming('radar', held, free, new Date(at), 'UTC')).toBe(
      "Claude's weekly limit is 87% used. Helm starts no run of Radar before Monday at 09:00.",
    );
    expect(runs('radar', held, free)).toBe(false);
    // No tool named a time.
    expect(upcoming('signal', held, free)).toBe(
      "Gemini's weekly limit is 86% used, and Claude's 91%. Helm starts no run of Signal now.",
    );
    expect(runs('beacon', held, free)).toBe(true);
    // A press on the button starts a run all the same.
    expect(upcoming('radar', held, { atWork: true, stop: null })).toBe('Radar is at work now.');
    expect(runs('radar', held, { atWork: true, stop: null })).toBe(true);
  });

  it('is said on the switch of Forge, and in short beside the number of its tasks', () => {
    const { forge } = helm({ forge: giving({ saves: claude, again: at }) });
    const held = helm({ forge });

    expect(ahead(held, calm, [], 'UTC')).toBe(
      "Claude's weekly limit is 87% used. Helm gives Forge no task before Monday at 09:00.",
    );
    expect(gets(held, calm)).toBe(false);
    expect(spare(held, true)).toBe('Helm waits for the weekly limit');
    // There is none tomorrow either.
    const last = helm({ forge: giving({ saves: claude, today: 3 }) });
    expect([ahead(last, calm, [], 'UTC'), spare(last, true)]).toEqual([
      ahead(held, calm, [], 'UTC'),
      spare(held, true),
    ]);
    // What holds a task back in any case is said before it.
    for (const more of [{ next: null }, { today: 3, next: null }, { stopped: 'EACCES' }]) {
      const other = helm({ forge: giving(more) });
      const same = helm({ forge: giving({ ...more, saves: claude }) });
      expect(ahead(same, calm, [])).toBe(ahead(other, calm, []));
      expect(gets(same, calm)).toBe(gets(other, calm));
      expect(spare(same, true)).toBe(spare(other, true));
    }
  });

  it('is said on the switch for the content tasks of Beacon when only such a task waits for it', () => {
    const said = (content: Giving) => {
      const all = helm({ content, forge: giving({ today: 3 }) });
      return [gets(all, calm, 'beacon'), ahead(all, calm, [], 'UTC', 'beacon')];
    };

    expect(said(giving({ saves: claude }))).toEqual([
      false,
      "Claude's weekly limit is 87% used. Helm gives Beacon no task before Monday at 09:00.",
    ]);
    // No task is there that the limit holds back.
    expect(said(giving({ saves: claude, next: null }))[1]).toMatch(
      /^No open content task fits now\. Helm gives Beacon only a content task that Beacon could do alone/,
    );
    const beacon = helm({ beacon: due(claude) });
    expect(runs('beacon', beacon, free)).toBe(false);
    expect(upcoming('beacon', beacon, free, new Date(at), 'UTC')).toBe(
      "Claude's weekly limit is 87% used. Helm starts no run of Beacon before Monday at 09:00.",
    );
  });

  it('names Beacon beside Forge in what Helm does, only while it gets content tasks', () => {
    expect(rhythm(true, pace, true, [], false, true)).toContain(
      'only when a task waits for it or it gives Forge or Beacon a task.',
    );
    expect(rhythm(true, pace, false, ['Beacon'], true, true)).toContain(
      'a run of Radar or Beacon is due, or it gives Beacon a task.',
    );
    expect(busy(false, [], true)).toContain('much longer when it gives Beacon a task');
    expect(idle(0, true, [], false, true)).toBe(
      'Helm looked. No task waits for it, and it gave Forge or Beacon no task.',
    );
    for (const words of [rhythm(true, pace, true), busy(true), idle(0, true)]) {
      expect(words).not.toContain('Beacon');
    }
  });

  it('says of the content tasks of Beacon that they are pushed and get a pull request', () => {
    const words = errand(false, pace, 'beacon').join(' ');
    expect(words).toContain(
      'Helm gives Beacon one task in each round: the most important open content task',
    );
    expect(words).toContain('at most 3 times a day');
    expect(words).toContain('pushes its branch to GitHub. No person reads it before that.');
    expect(words).toContain('GritShip also makes the pull request');
    expect(words).not.toContain('Forge');
    const smith = { task: 4, step: 'code' } as const;
    expect(ahead(helm({}), smith, [], 'UTC', 'beacon')).toBe(
      'Beacon works on task 4 now: an AI writes the content. Helm gives it no other task before that is done.',
    );
  });

  it('is said beside the next look when all waits, and else only what waits is named', () => {
    const all = helm({ saves: claude, radar: due(claude), forge: giving({ saves: claude }) });
    expect(
      paced({ ...all, strain: 'heat', quiet: { from: '22:00', to: '07:00' }, rests: true }),
    ).toBe("Claude's weekly limit is 87% used");
    expect(partly(all, true)).toBeNull();
    expect(partly(helm(), true)).toBeNull();

    const forge = giving({ saves: claude });
    const only = (more: Partial<Helm>, gives = true) => partly(helm(more), gives, 'UTC');
    expect(only({ forge })).toBe(
      "Claude's weekly limit is 87% used. Helm gives Forge no task before Monday at 09:00.",
    );
    expect(only({ forge, content: forge, signal: due(claude) })).toBe(
      "Claude's weekly limit is 87% used. Helm gives Forge and Beacon no task and starts no run of Signal before Monday at 09:00.",
    );
    const own = { id: 1, next: due(claude).next };
    expect(only({ radar: due(claude), signal: due(claude), agents: [own] })).toBe(
      "Claude's weekly limit is 87% used. Helm starts no run of Radar, Signal or one of your agents before Monday at 09:00.",
    );
    // Nothing waits for it: the switch is off, or there is no task.
    expect(only({ forge }, false)).toBeNull();
    expect(only({ forge: giving({ saves: claude, next: null }) })).toBeNull();
    expect(only({ signal: due(claude, false) })).toBeNull();
  });
});

describe('busy', () => {
  it('says that Helm is at work, and that a round with Forge takes longer', () => {
    expect(busy(false)).toBe(
      'Helm is at work. This can take a few minutes. You can leave this screen, and it goes on.',
    );
    expect(busy(true)).toBe(
      'Helm is at work. This can take a few minutes, and much longer when it gives Forge a task. You can leave this screen, and it goes on.',
    );
  });
});

describe('errand', () => {
  it('says all that follows from the switch, before the user turns it on', () => {
    expect(errand(false, pace)).toEqual([
      'With this switch on, and while Helm is on, Helm gives Forge one task in each round: the most important open task that Forge could do alone and has not worked on yet. It does so at most 3 times a day, and gives each task once. After that, only you can have Forge work on it again. When no AI could do the work, for example because your plan is out of quota, the try counts for that day too. Helm then waits 30 minutes. It gives Forge that task again after the tasks that were not tried yet.',
      'Forge then works as it does after a press on its button. It fetches the newest state of the repo and has an AI change the code, in a folder and on a branch of its own. GritShip runs the checks of the project on a copy of the change. When a check fails, the AI corrects its change, and stops after two corrections in a row that bring the checks no further, or after five in all. A second AI model then reads the change, and what it finds goes back to the first one once. The second one then reads the corrected change. When no check failed because of the change, the second reading left nothing to correct and nothing in the change holds it back, such as a changed script of package.json, GritShip commits the change with the name that git has for you and pushes its branch to GitHub. No person reads it before that. When such a change is not released, GritShip also makes the pull request, with gh, the command-line tool of GitHub, and with the sign-in that gh has on this Mac. Any other change waits for you on its task.',
      'All of this is on your AI plan. A round goes on until Forge is done, and what you write meanwhile waits for the next round.',
    ]);
    const other = errand(false, { ...pace, day: 5, retry: 45 })[0];
    expect(other).toContain('at most 5 times a day');
    expect(other).toContain('waits 45 minutes');
  });

  it('says the same while the switch is on', () => {
    const [what, ...rest] = errand(false, pace);

    expect(errand(true, pace)).toEqual([
      what?.replace(
        'With this switch on, and while Helm is on, Helm gives',
        'While Helm is on, it gives',
      ),
      ...rest,
    ]);
  });
});

describe('caution', () => {
  it('says plainly that a change goes live without the user when the release is on', () => {
    expect(caution('https://thing.example/')).toEqual({
      text: 'Caution: the release is switched on for this project. A change that is pushed like this goes to the main branch too, when every check passed and there is nothing in it for you to look at first, such as a new package. So it goes live with no step of yours. GritShip then looks at https://thing.example/ for 10 minutes, and undoes the release when the page stops answering.',
      problem: true,
    });
  });

  it('names the script of the owner that tests a release, when there is one', () => {
    const live = 'https://thing.example/';
    expect(caution(live, 'test:live')).toEqual({
      text: `${caution(live).text} After that, your script test:live tests the live site, and GritShip undoes the release when the script fails.`,
      problem: true,
    });
    expect(caution(null, 'test:live')).toEqual(caution(null));
  });

  it('says that nothing reaches the main branch when the release is off', () => {
    expect(caution(null)).toEqual({
      text: 'The release is switched off for this project, so nothing reaches the main branch by itself. For that you merge the pull request on GitHub.',
      problem: false,
    });
  });
});

describe('ahead', () => {
  const tasks = [
    { id: 4, title: 'Fix the login' },
    { id: 7, title: 'Add a title' },
  ];
  const rest: Forge = { task: null, step: null };
  const helm = (forge: Partial<Giving> = {}, on = true) => ({
    on,
    forge: { on: true, next: 4, today: 0, again: null, ...forge },
    pace,
  });

  it('names the task that is next, and how often one was given today', () => {
    expect(ahead(helm(), rest, tasks)).toBe(
      'Next, Helm gives Forge the task "Fix the login". It gave Forge no task so far today, and it does so 3 times a day at most.',
    );
    expect(ahead(helm({ next: 7, today: 1 }), rest, tasks)).toBe(
      'Next, Helm gives Forge the task "Add a title". It gave Forge a task once so far today, and it does so 3 times a day at most.',
    );
    // It can be the same task both times, so the screen does not speak of two tasks.
    expect(ahead(helm({ today: 2 }), rest, tasks)).toContain('gave Forge a task 2 times so far');
    // The board that the screen has can be some seconds older.
    expect(ahead(helm({ next: 9 }), rest, tasks)).toContain('gives Forge task 9.');
  });

  it('says that Forge gets its task after the quiet hours', () => {
    expect(ahead({ ...helm(), rests: true }, rest, tasks)).toMatch(
      /^After the quiet hours, Helm gives Forge the task "Fix the login"\. It gave/,
    );
  });

  it('says until when Helm waits after a try in which Forge did no work', () => {
    const waits = helm({ today: 1, again: '2026-12-25T12:30:00.000Z' });

    expect(ahead(waits, rest, tasks, 'UTC')).toBe(
      'At the last try, Forge did no work, so Helm waits. It gives Forge the task "Fix the login" by itself after 12:30, and at once when you have it look now. It gave Forge a task once so far today, and it does so 3 times a day at most.',
    );
    // What keeps Helm from a task after the wait too is said first.
    const later = { again: '2026-12-25T12:30:00.000Z' };
    expect(ahead(helm({ ...later, today: 3 }), rest, tasks)).toBe(
      ahead(helm({ today: 3 }), rest, tasks),
    );
    expect(ahead(helm({ ...later, next: null }), rest, tasks)).toBe(
      ahead(helm({ next: null }), rest, tasks),
    );
    expect(ahead(helm(later, false), rest, tasks)).toBe(ahead(helm({}, false), rest, tasks));
  });

  it('says why nothing is next', () => {
    expect(ahead(helm({ next: null }), rest, tasks)).toBe(
      'No open task fits now. Helm gives Forge only a task that Forge could do alone and has not worked on yet, and that waits neither for Helm nor for you.',
    );
    expect(ahead(helm({ today: 3 }), rest, tasks)).toBe(
      'Helm gave Forge a task 3 times today, and that is the most for one day. It can give the next one tomorrow.',
    );
    expect(ahead(helm({ today: 4, next: null }), rest, tasks)).toContain('a task 4 times today');
    expect(ahead(helm({}, false), rest, tasks)).toBe('Helm is off, so it gives Forge no task now.');
  });

  it('says that Forge gets no task any more after the same fault each time, and what ends that', () => {
    const halted = helm({ stopped: 'git could not make the work folder.', again: at });

    expect(ahead(halted, rest, tasks)).toBe(
      'Helm gives Forge no task now, because its work failed 3 times in a row with the same fault: "git could not make the work folder.". Correct that, then have Forge work on a task. When that goes well, Helm goes on.',
    );
    expect(gets(halted, rest)).toBe(false);
    expect(gets(helm({ stopped: 'x', today: 3 }), rest)).toBe(false);
    expect(spare(halted, true)).toBe('Helm stopped after 3 failures');
  });

  it('says what Forge works on now, and which step goes on', () => {
    const at = (step: NonNullable<Forge['step']>) => ahead(helm(), { task: 7, step }, tasks);
    const steps = ['code', 'checks', 'fix', 'read', 'push', 'release', 'trial', 'open'] as const;

    expect(at('code')).toBe(
      'Forge works on the task "Add a title" now: an AI changes the code. Helm gives it no other task before that is done.',
    );
    expect(at('checks')).toContain('the checks of the project run on the change.');
    expect(at('trial')).toContain('your script tests the live site after the release.');
    expect(at('open')).toContain('GritShip makes the pull request on GitHub.');
    expect(new Set(steps.map(at)).size).toBe(steps.length);
    // Also at the last task of the day, and after the user switched Helm off meanwhile.
    expect(ahead(helm({ today: 3 }, false), { task: 7, step: 'read' }, tasks)).toContain(
      'Forge works on the task "Add a title" now: a second AI model reads the change.',
    );
  });
});

describe('queue', () => {
  it('says how many tasks wait for Helm', () => {
    expect(queue(0, pace)).toBe('No task waits for Helm.');
    expect(queue(1, pace)).toBe('One task waits for Helm.');
    expect(queue(5, pace)).toBe('5 tasks wait for Helm.');
  });

  it('says that Helm takes only some in a round when more wait', () => {
    expect(queue(6, pace)).toBe('6 tasks wait for Helm. It deals with 5 of them in a round.');
  });
});

describe('told', () => {
  const round = (more: Partial<Round>): Round => ({
    at,
    heard: null,
    radar: null,
    beacon: null,
    signal: null,
    agents: [],
    forge: null,
    ...more,
  });

  it('says what Helm answered, and which tool did the work', () => {
    expect(told(round({ heard: { ok: true, by: 'claude', settled: 1, added: 0 } }))).toBe(
      'Helm answered under one task, with Claude Code.',
    );
    expect(told(round({ heard: { ok: true, by: 'agy', settled: 3, added: 2 } }))).toBe(
      'Helm answered under 3 tasks and added 2 tasks by a split, with Gemini, through agy.',
    );
  });

  it('says why Helm could not answer', () => {
    expect(
      told(round({ heard: { ok: false, why: 'later', detail: 'claude: out of quota' } })),
    ).toBe('No AI could do the work of Helm now: "claude: out of quota". The tasks wait on.');
    expect(told(round({ heard: { ok: false, why: 'later', detail: null } }))).toBe(
      'No AI could do the work of Helm now. The tasks wait on.',
    );
    expect(told(round({ heard: { ok: false, why: 'failed', detail: 'boom' } }))).toBe(
      'Helm could not deal with what you wrote: "boom". The tasks wait on.',
    );
    expect(told(round({ heard: { ok: false, why: 'failed', detail: null } }))).toBe(
      'Helm could not deal with what you wrote. The tasks wait on.',
    );
  });

  it('says how a run of Radar ended that Helm started', () => {
    const ran = { ok: true as const, at, by: 'claude' as const, added: 2, summary: 'Two.' };

    expect(told(round({ radar: ran }))).toBe('Helm had Radar run. Radar added 2 tasks.');
    expect(told(round({ radar: { ...ran, added: 0 } }))).toBe(
      'Helm had Radar run. Radar added no task.',
    );
    expect(told(round({ radar: { ok: false, at, why: 'later', detail: 'x: out of quota' } }))).toBe(
      'Helm had Radar run. The run added no task. No AI could do the run now: "x: out of quota". Try again later.',
    );
  });

  it('says how a run of Beacon ended that Helm started', () => {
    const ran = { ok: true as const, at, by: 'claude' as const, added: 2, summary: 'Two.' };

    expect(told(round({ beacon: ran }))).toBe('Helm had Beacon run. Beacon added 2 tasks.');
    expect(
      told(round({ beacon: { ok: false, at, why: 'later', detail: 'x: out of quota' } })),
    ).toBe(
      'Helm had Beacon run. The run added no task. No AI could do the run now: "x: out of quota". Try again later.',
    );
  });

  it('says how a run of Signal ended that Helm started', () => {
    const ran: Sought = { ok: true, at, by: 'claude', added: 1, left: 2, summary: 'One.' };

    expect(told(round({ signal: ran }))).toBe('Helm had Signal run. Signal added one draft.');
    expect(told(round({ signal: { ...ran, added: 0 } }))).toBe(
      'Helm had Signal run. Signal added no draft.',
    );
    expect(told(round({ signal: { ok: false, at, why: 'later', detail: null } }))).toBe(
      'Helm had Signal run. The run added no draft. No AI could do the run now. Try again later.',
    );
  });

  const tasks: Pick<Task, 'id' | 'title'>[] = [{ id: 4, title: 'Fix the login' }];
  const ends: End[] = [
    'later',
    'blocked',
    'empty',
    'unsafe',
    'failed',
    'waits',
    'pushed',
    'unreleased',
    'released',
    'broke',
    'failing',
  ];

  it('says how the runs of the agents of the user ended that Helm started, each by its name', () => {
    expect(
      told(
        round({
          agents: [
            { name: 'Price watch', ran: { ok: true, at, by: 'agy', added: 2, summary: 'Two.' } },
            { name: 'Check the docs', ran: { ok: false, at, why: 'later', detail: 'no quota' } },
          ],
        }),
      ),
    ).toBe(
      'Helm had "Price watch" run. The run added 2 tasks. Helm had "Check the docs" run. The run added no task. No AI could do the run now: "no quota". Try again later.',
    );
  });

  it('says which task Helm gave Forge, and how that ended', () => {
    const gave = (end: End) => told(round({ forge: { ok: true, task: 4, end } }), tasks);

    expect(gave('pushed')).toBe(
      'Helm gave Forge the task "Fix the login". Forge changed the code, and the branch of the change is on GitHub. The task says whether it has a pull request.',
    );
    expect(gave('unreleased')).toMatch(
      /It was not released\. The task says why, and whether it has a pull request\.$/,
    );
    expect(gave('waits')).toBe(
      'Helm gave Forge the task "Fix the login". Forge changed the code. The change is not on GitHub, and waits for you on the task.',
    );
    expect(gave('released')).toContain('the change was released to the main branch.');
    expect(gave('failing')).toBe(
      'Helm gave Forge the task "Fix the login". Forge changed the code, and the change was released. Then your script failed against the live site. The task says what followed.',
    );
    expect(gave('blocked')).toContain('Forge left the code as it is. Its reason is on the task.');
    expect(gave('later')).toBe(
      'Helm gave Forge the task "Fix the login". No AI could do the work then, and the task says why. Helm gives Forge this task again.',
    );
    expect(new Set(ends.map(gave)).size).toBe(ends.length);
    // A task that was taken out of board.json by hand has no title any more.
    expect(told(round({ forge: { ok: true, task: 9, end: 'pushed' } }), tasks)).toMatch(
      /^Helm gave Forge task 9\. /,
    );
  });

  it('says why Forge did not begin', () => {
    expect(
      told(
        round({ forge: { ok: false, task: 4, why: 'fetch', detail: 'fatal: no route' } }),
        tasks,
      ),
    ).toBe(
      'Helm wanted to give Forge the task "Fix the login", and Forge did not begin. The newest state of the repo could not be fetched: "fatal: no route". Check your internet connection and this Mac\'s sign-in to GitHub, then try again.',
    );
    expect(told(round({ forge: { ok: false, task: 4, why: 'ai', detail: null } }), tasks)).toBe(
      'Helm wanted to give Forge the task "Fix the login", and Forge did not begin. No AI tool is ready. Open the AI tools in Settings and connect one.',
    );
  });

  it('says all of it when a round did all, and leaves no doubt who gave the task', () => {
    expect(
      told(
        round({
          heard: { ok: true, by: 'claude', settled: 1, added: 0 },
          radar: { ok: true, at, by: 'agy', added: 1, summary: '' },
          beacon: { ok: true, at, by: 'agy', added: 0, summary: '' },
          signal: { ok: true, at, by: 'claude', added: 3, left: 0, summary: '' },
          agents: [
            { name: 'Price watch', ran: { ok: true, at, by: 'agy', added: 1, summary: '' } },
          ],
          forge: { ok: true, task: 4, end: 'empty' },
        }),
        tasks,
      ),
    ).toBe(
      'Helm answered under one task, with Claude Code. It had Radar run. Radar added one task. Helm had Beacon run. Beacon added no task. Helm had Signal run. Signal added 3 drafts. Helm had "Price watch" run. The run added one task. Helm gave Forge the task "Fix the login". Forge changed no file of the repo.',
    );
  });

  it('says both when a round did both', () => {
    expect(
      told(
        round({
          heard: { ok: true, by: 'claude', settled: 2, added: 0 },
          radar: { ok: true, at, by: 'agy', added: 1, summary: '' },
        }),
      ),
    ).toBe(
      'Helm answered under 2 tasks, with Claude Code. It had Radar run. Radar added one task.',
    );
  });
});

describe('wrong', () => {
  const round = (more: Partial<Round>): Round => ({
    at,
    heard: null,
    radar: null,
    beacon: null,
    signal: null,
    agents: [],
    forge: null,
    ...more,
  });
  const ended = (end: End) => wrong(round({ forge: { ok: true, task: 4, end } }));

  it('is true for a round in which something failed', () => {
    expect(wrong(round({ heard: { ok: false, why: 'later', detail: null } }))).toBe(true);
    expect(wrong(round({ radar: { ok: false, at, why: 'fetch', detail: null } }))).toBe(true);
    expect(wrong(round({ beacon: { ok: false, at, why: 'later', detail: null } }))).toBe(true);
    expect(wrong(round({ signal: { ok: false, at, why: 'later', detail: null } }))).toBe(true);
    const good = { ok: true as const, at, by: 'agy' as const, added: 0, summary: '' };
    const failed = { ok: false as const, at, why: 'later' as const, detail: null };
    expect(wrong(round({ agents: [good, failed].map((ran) => ({ name: 'A', ran })) }))).toBe(true);
    expect(wrong(round({ forge: { ok: false, task: 4, why: 'ai', detail: null } }))).toBe(true);
    const bad = ['later', 'blocked', 'empty', 'unsafe', 'failed', 'unreleased', 'broke'] as const;
    expect(ended('failing')).toBe(true);
    for (const end of bad) expect(ended(end), end).toBe(true);
  });

  it('is false for a round in which all went well', () => {
    expect(wrong(round({ heard: { ok: true, by: 'agy', settled: 1, added: 0 } }))).toBe(false);
    const beacon = { ok: true as const, at, by: 'agy' as const, added: 0, summary: '' };
    expect(wrong(round({ beacon, signal: { ...beacon, left: 0 } }))).toBe(false);
    expect(wrong(round({ agents: [{ name: 'A', ran: beacon }] }))).toBe(false);
    for (const end of ['waits', 'pushed', 'released'] as const) expect(ended(end), end).toBe(false);
  });
});

describe('idle', () => {
  it('says that a look did nothing, and whether tasks wait on', () => {
    expect(idle(0)).toBe('Helm looked. No task waits for it, and it started no run of Radar.');
    expect(idle(2)).toBe('Helm looked and answered nothing this time. The tasks wait on.');
  });

  it('says that Forge got no task, where Helm gives it tasks', () => {
    expect(idle(0, true)).toBe(
      'Helm looked. No task waits for it, it started no run of Radar, and it gave Forge no task.',
    );
    expect(idle(2, true)).toBe(idle(2));
  });
});

describe('hint', () => {
  it('says who reads a comment, and when', () => {
    expect(hint(true)).toBe(
      'Helm reads your comment in its next round, does on the board what it asks for, and answers here. Forge reads it when it works on the task.',
    );
    expect(hint(false)).toBe(
      'Helm is off for this project. It reads your comment when you switch it on or have it look. Forge reads it when it works on the task.',
    );
  });
});

describe('wait', () => {
  const mine = { at, text: 'Hm.' };
  const helms = { at, text: 'Which one?', by: 'helm' as const };

  it('says that a task waits for Helm when Helm names it', () => {
    expect(wait({ id: 3 }, [1, 3])).toBe('helm');
    expect(wait({ id: 3, notes: [helms, mine] }, [3])).toBe('helm');
  });

  it('says that a task waits for the user when the last word under it is a question of Helm', () => {
    expect(wait({ id: 3, notes: [mine, { ...helms, asks: true }] }, [1])).toBe('you');
    // What Forge wrote after it is no answer of the user.
    const forges = { at, text: 'I changed the link.', by: 'forge' as const };
    expect(wait({ id: 3, notes: [{ ...helms, asks: true }, forges] }, [])).toBe('you');
  });

  it('says nothing of any other task', () => {
    expect(wait({ id: 3 }, [1])).toBeNull();
    expect(wait({ id: 3, notes: [mine, helms] }, [])).toBeNull();
    // The user answered the question, and Helm has not looked yet: Helm names the task then.
    expect(wait({ id: 3, notes: [{ ...helms, asks: true }, mine] }, [])).toBeNull();
  });
});

describe('the short line under a switch', () => {
  it('says what the switch does, with the numbers that Helm works by', () => {
    expect(habit(pace)).toBe('Helm looks at the project every 10 minutes while GritShip runs.');
    expect(share(pace)).toBe('The most important task that Forge can do alone, 3 a day at most.');
    expect(cadence('beacon', pace)).toEqual({
      title: 'Run every week',
      words: 'Helm starts Beacon when its last run is 7 days old.',
    });
    expect(cadence('radar', pace)).toEqual({
      title: 'Run every day',
      words:
        'Helm starts Radar when its last run is 24 hours old, or 6 hours old while fewer than 5 tasks are open.',
    });
    expect(cadence('signal', pace)).toEqual({
      title: 'Run every day',
      words: 'Helm starts Signal when its last run is 24 hours old and fewer than 5 drafts wait.',
    });
    expect(further({ on: false, url: 'https://thing.example/' })).toBe(
      'A change that passed every check also goes to the main branch.',
    );
    expect(further({ on: false, url: null })).toContain('name the live page first');
    expect(cadence('beacon', { ...pace, beacon: 3 }).title).toBe('Run every 3 days');
    expect(cadence('signal', { ...pace, signal: 48 }).title).toBe('Run every 48 hours');
  });
});

describe('what stands in the open beside a switch that is on', () => {
  const next: Due = { ok: true, at: null };
  const timer = { on: true, next };
  const helm = { on: true, radar: timer, beacon: timer, signal: timer };
  const free = { atWork: false, stop: null };

  it('is why Helm starts no run of an agent', () => {
    expect(runs('beacon', helm, free)).toBe(true);
    expect(runs('beacon', { ...helm, on: false }, free)).toBe(false);
    expect(runs('beacon', helm, { ...free, stop: 'Claude Code is not ready.' })).toBe(false);
    const full = { ...helm, beacon: { on: true, next: { ok: false, why: 'full' } as Due } };
    expect(runs('beacon', full, free)).toBe(false);
    // A run that goes on needs no reason.
    expect(runs('beacon', full, { ...free, atWork: true })).toBe(true);
  });

  it('is why Forge gets no task now, and the number beside it says the same in short', () => {
    const giving: Giving = { on: true, next: 1, today: 2, again: null };
    const given = (more: Partial<Giving> = {}, on = true) => {
      const lead = { on, pace, forge: { ...giving, ...more } };
      return [gets(lead, { task: null, step: null }), spare(lead, more.on ?? true)];
    };

    expect(given()).toEqual([true, 'Helm gives one more']);
    expect(given({ today: 0 })).toEqual([true, 'Helm gives 3 more at most']);
    // That is how a good day ends, and no fault.
    expect(given({ today: 3, next: null })).toEqual([true, 'Helm gives the next one tomorrow']);
    expect(given({ next: null })).toEqual([false, 'No open task fits now']);
    expect(given({ again: at })).toEqual([false, 'Helm waits after a try that failed']);
    expect(given({}, false)).toEqual([false, 'Helm is off']);
    expect(given({ on: false })[1]).toBe('Helm gives Forge no task');
    expect(gets({ on: false, pace, forge: giving }, { task: 4, step: 'code' })).toBe(true);
  });
});

describe('asked', () => {
  it('names the tasks that wait for Helm, and how many it deals with in a round', () => {
    expect(asked([], pace)).toBe('No task waits for Helm');
    expect(asked([9], pace)).toBe('On task 9');
    expect(asked([12, 9], pace)).toBe('On tasks 9 and 12');
    expect(asked([1, 2, 3, 4, 5, 6], pace)).toBe('Helm deals with 5 in a round');
  });
});

describe('paced', () => {
  it('says how often Helm looks, and nothing of that while no look comes by itself', () => {
    expect(paced({ looks: at, pace })).toBe('Every 10 minutes');
    expect(paced({ looks: null, pace })).toBe('Only when you have it look');
  });

  it('says what Helm waits for while the Mac holds it back', () => {
    const words = (strain: Strain) => paced({ looks: at, pace, strain });
    expect(words('heat')).toBe('Helm waits until the Mac is cooler');
    expect(words('battery')).toBe('Helm waits until the Mac is plugged in');
    expect(words('memory')).toBe('Helm waits until the Mac has free memory');
  });
});

describe('goes', () => {
  it('says what goes on for the task of Forge', () => {
    expect(goes('checks')).toBe('The checks of the project run on the change');
    expect(goes(null)).toBe('Forge is at rest');
  });
});

describe('touched', () => {
  const round: Round = {
    at,
    heard: { ok: true, by: 'claude', settled: 2, added: 0 },
    radar: null,
    beacon: null,
    signal: null,
    agents: [],
    forge: { ok: true, task: 14, end: 'pushed' },
  };
  const under = (task: number, when: string) =>
    ({ did: 'answered', who: 'helm', at: when, task, asks: false, changed: null }) as const;
  const log = [
    under(3, '2026-12-25T12:30:00.000Z'),
    under(12, '2026-12-25T11:59:00.000Z'),
    under(9, '2026-12-25T11:58:00.000Z'),
    under(2, '2026-12-25T10:00:00.000Z'),
  ];

  it('finds the tasks that Helm answered under in a round, and the one that it gave Forge', () => {
    expect(touched(round, log)).toEqual([9, 12, 14]);
    expect(touched({ ...round, heard: null }, log)).toEqual([14]);
    expect(touched({ ...round, forge: null }, log)).toEqual([9, 12]);
  });

  it('names a task once, and no wrong one when the log does not have all answers', () => {
    expect(touched({ ...round, forge: { ok: true, task: 9, end: 'pushed' } }, log)).toEqual([
      9, 12,
    ]);
    expect(touched(round, log.slice(3))).toEqual([14]);
    expect(touched(round, null)).toEqual([14]);
  });
});
