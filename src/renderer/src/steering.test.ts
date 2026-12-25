import { describe, expect, it } from 'vitest';
import type { Pace, Round } from '../../shared/helm';
import { duty, hint, idle, queue, rhythm, told, wait } from './steering';

const pace: Pace = { every: 10, stale: 24, quiet: 6, few: 5, retry: 30, once: 5, day: 3 };
const at = '2026-12-25T12:00:00.000Z';

describe('duty', () => {
  it('says what Helm does, with the numbers that it works by', () => {
    expect(duty(pace)).toBe(
      'Helm leads the other agents. It reads what you write under a task and the tasks that you add, does on the board what you ask for, and answers under the task. It has Radar run when the last run is 24 hours old, or 6 hours old while fewer than 5 tasks are open. Helm changes only the board, and nothing of your product.',
    );
    expect(duty({ ...pace, stale: 48, quiet: 12, few: 3 })).toContain(
      'when the last run is 48 hours old, or 12 hours old while fewer than 3 tasks are open',
    );
  });
});

describe('rhythm', () => {
  it('says how often Helm looks when it is on, and what a look costs', () => {
    expect(rhythm(true, pace)).toBe(
      'Helm is on. While GritShip is open, it looks at this project every 10 minutes. It asks an AI, on your AI plan, only when a task waits for it or a run of Radar is due.',
    );
    expect(rhythm(true, { ...pace, every: 30 })).toContain('every 30 minutes');
  });

  it('says that Helm does nothing by itself when it is off', () => {
    expect(rhythm(false, pace)).toBe(
      'Helm is off. It looks at this project only when you have it look.',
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

describe('idle', () => {
  it('says that a look did nothing, and whether tasks wait on', () => {
    expect(idle(0)).toBe('Helm looked. No task waits for it, and it started no run of Radar.');
    expect(idle(2)).toBe('Helm looked and answered nothing this time. The tasks wait on.');
  });
});

describe('hint', () => {
  it('says who reads a comment, and when', () => {
    expect(hint(true)).toBe(
      'Helm reads your comment in its next round, does on the board what it asks for, and answers here. Forge reads it when you have it work on the task.',
    );
    expect(hint(false)).toBe(
      'Helm is off for this project. It reads your comment when you switch it on or have it look. Forge reads it when you have it work on the task.',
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
