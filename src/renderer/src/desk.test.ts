// The state of a project without a window: a stand-in answers for the app, and the clock is a false one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Board, Task } from '../../shared/board';
import type { Bridge } from '../../shared/bridge';
import type { Connection, Form } from '../../shared/mail';
import type { Project } from '../../shared/project';
import { LOOK, openDesk, working, type Desk, type Said } from './desk';
import { BROKEN } from './mailing';
import type { Place } from './route';

const project: Project = {
  name: 'thing',
  folder: '~/thing',
  repo: 'https://github.com/o/thing',
  site: null,
};
const board = (titles: string[], more: Partial<Board> = {}): Board => ({
  tasks: titles.map((title, n) => ({ id: n + 1, title, by: 'you' }) as Task),
  last: null,
  running: false,
  room: 5,
  limits: { open: 40, run: 5 },
  ...more,
});
const helm = {
  on: true,
  waits: [],
  rounds: [],
  agents: [],
  beacon: { on: false },
  signal: { on: false },
  forge: { on: false },
};

/** An answer that the test gives when it wants to. */
function later<T>() {
  let give: (value: T) => void = () => {};
  let fail: (error: Error) => void = () => {};
  const promise = new Promise<T>((done, no) => {
    give = done;
    fail = no;
  });
  return { promise, give: (value: T) => give(value), fail: (error: Error) => fail(error) };
}

function app(more: Record<string, Record<string, unknown>> = {}) {
  const of = <T>(value: T) => vi.fn(() => Promise.resolve(value));
  const parts = {
    projects: {
      known: of({ profile: null, reading: false }),
      read: of({ ok: false, why: 'ai', detail: null }),
    },
    board: {
      known: of(board(['One'])),
      run: of(board(['One', 'Two'])),
      close: of({ ok: true, board: board([]) }),
    },
    helm: { known: of(helm), round: of(helm) },
    forge: { known: of({ task: null, step: null }) },
    beacon: { known: of({ last: null, running: false }), run: of({ last: null, running: false }) },
    signal: { known: of(null) },
    agents: { known: of(null) },
    activity: { known: of([]) },
    release: { known: of({ on: false, url: null }) },
    services: { known: of(null) },
    mail: { known: of([]) },
  } as Record<string, Record<string, unknown>>;
  for (const [group, calls] of Object.entries(more)) parts[group] = { ...parts[group], ...calls };
  return parts as unknown as Omit<Bridge, 'ai'> &
    Record<string, Record<string, ReturnType<typeof vi.fn>>>;
}
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('openDesk', () => {
  // A part that the app never answered for would else stand empty, and nobody would know why.
  it('says why the app could not be asked, each at its own part, until it answers', async () => {
    const no = (words: string) => vi.fn(() => Promise.reject(new Error(words)));
    const known = no('no board');
    const desk = openDesk(
      project,
      app({
        projects: { known: no('no profile') },
        board: { known },
        beacon: { known: no('no beacon') },
        signal: { known: no('no signal') },
        agents: { known: no('no agents') },
        activity: { known: no('no log') },
      }),
    );
    desk.listen(() => {});
    await settle();
    const { said } = desk.now();
    expect(said.read).toContain('no profile');
    expect(said.radar).toContain('no board');
    expect(said.beacon).toContain('no beacon');
    expect(said.signal).toContain('no signal');
    // It is about all of the agents of the user, so it has the number of none.
    expect(said.agent).toEqual({ at: null, text: expect.stringContaining('no agents') });
    expect(said.log).toContain('no log');
    // The user can go to another screen and find it there.
    desk.leave({ on: 'agent', who: 'beacon' });
    expect(desk.now().said.beacon).toContain('no beacon');

    known.mockResolvedValue(board(['One']) as never);
    await vi.advanceTimersByTimeAsync(LOOK);
    expect(desk.now().facts.board?.tasks).toHaveLength(1);
    expect(desk.now().said.radar).toBeUndefined();
    expect(desk.now().said.beacon).toContain('no beacon');
  });

  it('says nothing of a look that fails later, and keeps what a run came to', async () => {
    const known = vi.fn(() => Promise.resolve(board(['One'])));
    const run = () => Promise.reject(new Error('boom'));
    const desk = openDesk(project, app({ board: { known, run } }));
    desk.listen(() => {});
    await settle();
    known.mockRejectedValueOnce(new Error('one look'));
    await vi.advanceTimersByTimeAsync(LOOK);
    expect(desk.now().said.radar).toBeUndefined();
    expect(desk.now().facts.board?.tasks).toHaveLength(1);

    desk.acts.radar();
    await vi.advanceTimersByTimeAsync(LOOK);
    expect(desk.now().said.radar).toContain('boom');
  });

  it('asks for what an AI understood until the app answers, and then no more', async () => {
    const known = vi.fn(() => Promise.resolve({ profile: null, reading: false }));
    known.mockRejectedValueOnce(new Error('no profile'));
    const desk = openDesk(project, app({ projects: { known } }));
    desk.listen(() => {});
    await vi.advanceTimersByTimeAsync(3 * LOOK);
    expect(desk.now().facts.profile).toEqual({ found: null });
    expect(desk.now().said.read).toBeUndefined();
    expect(known).toHaveBeenCalledTimes(2);
  });

  it('is as for a user without a mail connection when the app cannot name them', async () => {
    const mail = { known: () => Promise.reject(new Error('no mail')) };
    const desk = openDesk(project, app({ mail }));
    desk.listen(() => {});
    await settle();
    expect(desk.now().facts.mail).toEqual([]);
  });

  it('keeps no secret of a mail form, whether the connection was made or not', async () => {
    const seen: string[] = [];
    const connect = vi.fn(() => Promise.reject(new Error('the server said s3cret-word')));
    const desk = openDesk(project, app({ mail: { connect } }));
    desk.listen(() => void seen.push(JSON.stringify(desk.now())));
    const form = { service: 'gmail', address: 'a@example.com', name: '', secret: 's3cret-word' };
    desk.acts.connect(form as Form);
    await settle();
    expect(connect).toHaveBeenCalledWith(form);
    expect(desk.now().said.mail).toEqual({ at: 'gmail', text: BROKEN });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.join()).not.toContain('s3cret-word');
  });

  it('is at no sign-in while a mail connection is removed', async () => {
    const answer = later<Connection[]>();
    const known = () => Promise.resolve([{ service: 'gmail' }]);
    const desk = openDesk(project, app({ mail: { known, remove: () => answer.promise } }));
    desk.listen(() => {});
    await settle();
    desk.acts.disconnect('gmail');
    expect(desk.now().doing.mail).toBeUndefined();
    answer.give([]);
    await settle();
    expect(desk.now().facts.mail).toEqual([]);
  });

  it('asks nothing before somebody listens, looks at its pace, and stops with the last one', async () => {
    const there = app();
    const desk = openDesk(project, there);
    expect(there.board?.known).toHaveBeenCalledTimes(0);

    const first = desk.listen(() => {});
    const second = desk.listen(() => {});
    await settle();
    expect(there.board?.known).toHaveBeenCalledTimes(1);
    expect(desk.now().facts.board?.tasks).toHaveLength(1);
    // A change of the screen asks nothing, and loses nothing.
    desk.leave({ on: 'overview' });
    first();
    await vi.advanceTimersByTimeAsync(LOOK);
    expect(there.board?.known).toHaveBeenCalledTimes(2);
    second();
    await vi.advanceTimersByTimeAsync(5 * LOOK);
    expect(there.board?.known).toHaveBeenCalledTimes(2);
  });

  it('never puts a look that was asked for earlier over what the user did', async () => {
    const old = later<Board>();
    const known = vi.fn(() => Promise.resolve(board([])));
    known.mockReturnValueOnce(old.promise);
    const desk = openDesk(project, app({ board: { known } }));
    desk.listen(() => {});
    desk.acts.close(1, 'done');
    await settle();
    expect(desk.now().facts.board?.tasks).toHaveLength(0);

    old.give(board(['One']));
    await settle();
    expect(desk.now().facts.board?.tasks).toHaveLength(0);
  });

  it('follows a run that goes on by its looks, and starts none', async () => {
    const known = vi.fn(() => Promise.resolve(board([], { running: true })));
    const run = vi.fn();
    const desk = openDesk(project, app({ board: { known, run } }));
    desk.listen(() => {});
    await settle();
    expect(working(desk.now()).radar).toBe(true);
    known.mockResolvedValue(board(['One']));
    await vi.advanceTimersByTimeAsync(LOOK);
    expect(working(desk.now()).radar).toBe(false);
    // To ask for the run would begin a new one, if the old one ended in between.
    expect(run).not.toHaveBeenCalled();
  });

  it('waits for a reading that goes on, says why it failed, and is not at work after it', async () => {
    const answer = later();
    const desk = openDesk(
      project,
      app({
        projects: {
          known: () => Promise.resolve({ profile: null, reading: true }),
          read: () => answer.promise,
        },
      }),
    );
    desk.listen(() => {});
    await settle();
    expect(working(desk.now()).reading).toBe(true);
    answer.give({ ok: false, why: 'ai', detail: null });
    await settle();
    expect(working(desk.now()).reading).toBe(false);
    expect(desk.now().said.read).toContain('No AI tool is ready');
  });

  it('forgets a refusal when the screen changes, and keeps how a run ended and what may be sent', async () => {
    const desk = openDesk(
      project,
      app({
        board: {
          close: () => Promise.resolve({ ok: false, why: 'gone', detail: null }),
          run: () => Promise.reject(new Error('boom')),
        },
        signal: { send: () => Promise.reject(new Error('no answer')) },
      }),
    );
    desk.listen(() => {});
    desk.acts.close(1, 'done');
    desk.acts.radar();
    desk.acts.send(3, 'gmail');
    await settle();
    expect(desk.now().said.task?.at).toBe(1);
    desk.leave({ on: 'task', id: 1 });
    expect(desk.now().said.task).toBeUndefined();
    expect(desk.now().said.radar).toContain('boom');
    expect(desk.now().posted[3]).toMatchObject({ problem: true });
    expect(desk.now().doing).toEqual({});
  });

  // The words of the release switch, "GritShip looks at the page…", would be untrue here.
  it('is at no turn of the release switch while it saves the script', async () => {
    const answer = later<object>();
    const desk = openDesk(project, app({ release: { script: () => answer.promise } }));
    desk.listen(() => {});
    desk.acts.script('test:live');
    expect(desk.now().doing).toEqual({ script: true });
    answer.give({ ok: true, release: { on: false, url: null, script: 'test:live' } });
    await settle();
    expect(desk.now().doing).toEqual({});
    expect(desk.now().facts.release?.script).toBe('test:live');
  });

  it('says at which agent of the user a run failed', async () => {
    const run = () => Promise.reject(new Error('boom'));
    const desk = openDesk(project, app({ agents: { run } }));
    desk.listen(() => {});
    desk.acts.run(2);
    await settle();
    expect(desk.now().said.agent).toEqual({ at: 2, text: expect.stringContaining('boom') });
  });

  // On the one long screen of before, a refusal was always in sight.
  it('keeps a refusal that comes after its screen was left, until the user saw it', async () => {
    const presses: [keyof Said, Place, (desk: Desk) => void][] = [
      ['task', { on: 'task', id: 1 }, ({ acts }) => acts.forge(1, 'code')],
      ['task', { on: 'task', id: 1 }, ({ acts }) => acts.pull(1)],
      ['helm', { on: 'agent', who: 'helm' }, ({ acts }) => acts.look()],
      ['helm', { on: 'agent', who: 'beacon' }, ({ acts }) => acts.turn('beacon', true)],
      ['release', { on: 'agent', who: 'forge' }, ({ acts }) => acts.release(true, 'a.example')],
      ['script', { on: 'agent', who: 'forge' }, ({ acts }) => acts.script('test:live')],
      ['services', { on: 'settings' }, ({ acts }) => acts.speed(true, 'a.example')],
      ['mail', { on: 'settings' }, ({ acts }) => acts.connect({ service: 'gmail' } as Form)],
      ['tend', { on: 'agent', who: 2 }, ({ acts }) => acts.pace(2, 'day')],
      ['tend', { on: 'new-agent' }, ({ acts }) => void acts.addAgent({} as never)],
      [
        'draft',
        { on: 'drafts', tab: 'waiting', id: null },
        ({ acts }) => acts.mark(3, 'dismissed'),
      ],
    ];
    for (const [spot, place, press] of presses) {
      const answer = later<never>();
      const ask = () => answer.promise;
      const desk = openDesk(
        project,
        app({
          forge: { work: ask, page: ask },
          helm: { round: ask, beacon: ask },
          release: { turn: ask, script: ask },
          services: { speed: ask },
          mail: { connect: ask },
          agents: { pace: ask, add: ask },
          signal: { mark: ask },
        }),
      );
      desk.listen(() => {});
      press(desk);
      desk.leave(place);
      answer.fail(new Error('boom'));
      await settle();
      desk.leave({ on: 'changes' });
      expect(desk.now().said[spot], spot).toBeDefined();
      // The user came back, and it stood there.
      desk.leave(place);
      expect(desk.now().said[spot], spot).toBeUndefined();
    }
  });

  it('shows Forge at work from the press on, and says at the task why it did not begin', async () => {
    const work = later();
    const desk = openDesk(project, app({ forge: { work: () => work.promise } }));
    desk.listen(() => {});
    desk.acts.forge(1, 'code');
    expect(working(desk.now()).forge).toBe(1);
    work.give({ ok: false, why: 'ai', detail: null });
    await settle();
    expect(working(desk.now()).forge).toBeNull();
    expect(desk.now().said.task).toMatchObject({ at: 1 });
  });

  it('gives what git shows of one file of a change, and says why when nobody could ask', async () => {
    const asked = vi.fn(() => Promise.resolve({ ok: true, text: '+one', cut: false } as object));
    const desk = openDesk(project, app({ forge: { patch: asked } }));
    expect(await desk.acts.patch(9, 'src/a.ts')).toEqual({ ok: true, text: '+one', cut: false });
    expect(asked).toHaveBeenCalledWith('thing', 9, 'src/a.ts');
    asked.mockRejectedValue(new Error('boom'));
    expect(await desk.acts.patch(9, 'src/a.ts')).toEqual({
      ok: false,
      why: 'failed',
      detail: 'boom',
    });
  });

  it('gives the number of a task that was added, and none when it was not', async () => {
    const add = vi.fn(() => Promise.resolve({ ok: true, board: board(['One', 'Two']) } as object));
    const desk = openDesk(project, app({ board: { add } }));
    desk.listen(() => {});
    const own = { title: 'Two', todo: '', priority: 'p2' } as const;
    expect(await desk.acts.addTask(own)).toBe(2);
    add.mockResolvedValue({ ok: false, why: 'empty', detail: null });
    expect(await desk.acts.addTask(own)).toBeNull();
  });
});
