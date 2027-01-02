// The state of a project without a window: a stand-in answers for the app, and the clock is a false one.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Board, Task } from '../../shared/board';
import type { Bridge } from '../../shared/bridge';
import type { Answered, Connection, Form, Mailbox, Opened, Unanswered } from '../../shared/mail';
import type { Project } from '../../shared/project';
import { filled, helm, ran, screen, task } from './agentsFixture';
import { UNSHOWN } from './conversing';
import { LOOK, openDesk, working, type Desk, type Said } from './desk';
import { BROKEN } from './mailing';
import { View } from './Project';
import type { Place, Who } from './route';
import { spot, useTyped } from './typed';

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
/** What is known of Beacon before it ran. */
const beacon = { last: null, topics: null, running: false, limits: { run: 3, waiting: 3 } };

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
    projects: { known: of({ profile: null, reading: false }) },
    board: {
      known: of(board(['One'])),
      close: of({ ok: true, board: board([]) }),
    },
    helm: { known: of(helm) },
    forge: { known: of({ task: null, step: null }) },
    beacon: { known: of(beacon) },
    signal: { known: of(null) },
    agents: { known: of(null) },
    activity: { known: of([]) },
    chat: { known: of(null) },
    release: { known: of({ on: false, url: null }) },
    services: { known: of(null) },
    mail: { known: of([]) },
  } as Record<string, Record<string, unknown>>;
  for (const [group, calls] of Object.entries(more)) parts[group] = { ...parts[group], ...calls };
  return parts as unknown as Omit<Bridge, 'ai'> &
    Record<string, Record<string, ReturnType<typeof vi.fn>>>;
}
const settle = () => vi.advanceTimersByTimeAsync(0);
/** What the user sees at a place. */
const page = (desk: Desk, place: Place) =>
  renderToStaticMarkup(
    createElement(View, {
      desk,
      state: desk.now(),
      ai: screen().ai,
      place,
      projects: [desk.project],
    }),
  );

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

  it('names the active project when looking up, connecting, signing and removing Resend', async () => {
    const mail = {
      known: vi.fn(async () => []),
      connect: vi.fn(async () => ({ ok: true, connections: [] })),
      signature: vi.fn(async () => []),
      remove: vi.fn(async () => []),
    };
    const desk = openDesk(project, app({ mail }));
    desk.listen(() => {});
    await settle();
    expect(mail.known).toHaveBeenCalledWith(project.name);
    const form: Form = { service: 'resend', address: 'a@example.org', name: '', secret: 'secret' };
    desk.acts.connect(form);
    await settle();
    desk.acts.signature('resend', 'Thanks');
    desk.acts.disconnect('resend');
    expect(mail.connect).toHaveBeenCalledWith(form, project.name);
    expect(mail.signature).toHaveBeenCalledWith('resend', 'Thanks', project.name);
    expect(mail.remove).toHaveBeenCalledWith('resend', project.name);
  });

  it('keeps no secret of a mail form, whether the connection was made or not', async () => {
    const seen: string[] = [];
    const connect = vi.fn(() => Promise.reject(new Error('the server said s3cret-word')));
    const desk = openDesk(project, app({ mail: { connect } }));
    desk.listen(() => void seen.push(JSON.stringify(desk.now())));
    const form = { service: 'gmail', address: 'a@example.com', name: '', secret: 's3cret-word' };
    desk.acts.connect(form as Form);
    await settle();
    expect(connect).toHaveBeenCalledWith(form, project.name);
    expect(desk.now().said.mail).toEqual({ at: 'gmail', text: BROKEN });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.join()).not.toContain('s3cret-word');
  });

  it('forgets what was typed in a project once it is removed', async () => {
    const remove = vi.fn();
    remove.mockResolvedValueOnce({ ok: false, why: 'busy' }).mockResolvedValueOnce({ ok: true });
    const desk = openDesk(project, app({ projects: { remove } }));
    const at = spot(project.name, 'new-task');
    const typed = () => {
      let now = '';
      const Form = () => {
        const [words, put] = useTyped(at, '');
        now = words;
        fill = put;
        return null;
      };
      renderToStaticMarkup(createElement(Form));
      return now;
    };
    let fill: (words: string) => void = () => {};
    typed();
    fill('Fix the login');

    await desk.acts.removeProject();
    expect(typed()).toBe('Fix the login');
    // A new project can get the same name.
    await desk.acts.removeProject();
    expect(typed()).toBe('');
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

  describe('the Mailbox', () => {
    const listed: Mailbox = {
      gmail: {
        ok: true,
        conversations: [
          { id: '77', name: 'Kim', address: 'k@example.org', subject: 'Hi', date: '' },
        ],
      },
    };
    const talk: Opened = {
      ok: true,
      subject: 'Hi',
      messages: [],
      from: 'me@example.com',
      to: null,
    };

    it('is read when the user asks, one look at a time, and never by the looks of the page', async () => {
      const answer = later<Mailbox>();
      const known = vi.fn(() => answer.promise);
      const desk = openDesk(project, app({ mailbox: { known } }));
      desk.listen(() => {});
      await settle();
      // Each look signs in to the mail of the user, so nothing but the screen asks for one.
      await vi.advanceTimersByTimeAsync(LOOK * 3);
      expect(known).not.toHaveBeenCalled();
      expect(desk.now().mailbox).toBeUndefined();

      desk.acts.mailbox();
      desk.acts.mailbox();
      expect(desk.now().doing.mailbox).toBe(true);
      expect(known.mock.calls).toEqual([['thing']]);
      answer.give(listed);
      await settle();
      expect(desk.now().mailbox).toEqual(listed);
      expect(desk.now().doing.mailbox).toBeUndefined();

      // What was read stays while the next look goes on, and after the screen was left.
      desk.acts.mailbox();
      expect(known).toHaveBeenCalledTimes(2);
      desk.leave({ on: 'mailbox', talk: null });
      expect(desk.now().mailbox).toEqual(listed);
    });

    it('keeps each conversation that was read apart, by its service and its number', async () => {
      const read = vi.fn((...asked: string[]) =>
        Promise.resolve(asked[2] === '77' ? talk : { ok: false, why: 'gone' }),
      );
      const desk = openDesk(project, app({ mailbox: { read } }));
      desk.listen(() => {});
      desk.acts.talk('gmail', '77');
      // The same one is not asked for twice at a time.
      desk.acts.talk('gmail', '77');
      desk.acts.talk('resend', '77x');
      await settle();
      expect(read.mock.calls).toEqual([
        ['thing', 'gmail', '77'],
        ['thing', 'resend', '77x'],
      ]);
      expect(desk.now().talks).toEqual({
        'gmail/77': talk,
        'resend/77x': { ok: false, why: 'gone' },
      });
      expect(desk.now().doing.talk).toBeUndefined();
    });

    it('says why the app could not be asked, until the user leaves the Mailbox', async () => {
      const known = () => Promise.reject(new Error('no answer'));
      const desk = openDesk(project, app({ mailbox: { known } }));
      desk.listen(() => {});
      desk.acts.mailbox();
      await settle();
      expect(desk.now().said.mailbox).toContain('no answer');
      desk.leave({ on: 'mailbox', talk: null });
      expect(desk.now().said.mailbox).toBeUndefined();
    });

    it('says so when a conversation could not be opened at its service', async () => {
      const shown = vi.fn((_: string, id: string) => Promise.resolve(id === '77'));
      const desk = openDesk(project, app({ mailbox: { page: shown } }));
      desk.listen(() => {});
      desk.acts.show('gmail', '77');
      await settle();
      expect(shown.mock.calls).toEqual([['gmail', '77']]);
      expect(desk.now().said.mailbox).toBeUndefined();
      desk.acts.show('gmail', '78');
      await settle();
      expect(desk.now().said.mailbox).toBe(UNSHOWN);
    });

    it('summarizes without a recipient and never routes the summary to sending', async () => {
      const draft = vi.fn(async () => ({ ok: true, text: 'Summary', action: 'Review' }));
      const answer = vi.fn();
      const desk = openDesk(project, app({ mailbox: { read: async () => talk, draft, answer } }));
      desk.acts.talk('gmail', '77');
      await settle();
      expect(await desk.acts.draftReply('gmail', '77')).toBeNull();
      expect(await desk.acts.draftReply('gmail', '77', { kind: 'summary' })).toMatchObject({
        action: 'Review',
      });
      expect(draft).toHaveBeenCalledExactlyOnceWith('thing', 'gmail', '77', talk, {
        kind: 'summary',
      });
      expect(answer).not.toHaveBeenCalled();
    });

    it('refreshes only the opted-in mailbox on a background notice and reloads Signal even after a stopped follow-up', async () => {
      const saved = { background: true, knowledge: '', threads: {} };
      let inform: ((name: string) => void) | undefined;
      const off = vi.fn();
      const refresh = vi.fn();
      const known = vi.fn(async () => ({ drafts: [] }));
      const api = app({
        mailbox: {
          onMail: (fn: (name: string) => void) => {
            inform = fn;
            return off;
          },
          change: async () => ({ ok: true, inbox: saved }),
        },
        signal: { known, outreach: async () => ({ ok: false, why: 'Stopped' }) },
      });
      const desk = openDesk(project, api);
      const stop = desk.acts.onMail(refresh);
      inform?.('thing');
      expect(refresh).not.toHaveBeenCalled();
      await desk.acts.changeInbox({ do: 'settings', background: true, knowledge: '' });
      inform?.('other');
      inform?.('thing');
      expect(refresh).toHaveBeenCalledTimes(1);
      stop();
      expect(off).toHaveBeenCalledOnce();
      expect(await desk.acts.outreach({ do: 'follow', id: 4 })).toEqual({
        ok: false,
        why: 'Stopped',
      });
      expect(known).toHaveBeenCalledWith('thing');
      expect(desk.now().facts.signal).toEqual({ drafts: [] });
    });

    it('drafts for the open mail only and drops a late result after the account changes', async () => {
      const opened = { ...talk, to: 'kim@example.org' };
      const read = vi.fn(async () => opened);
      const answer = vi.fn();
      const late = later<{ ok: true; text: string }>();
      const draft = vi
        .fn()
        .mockResolvedValueOnce({ ok: true, text: 'Hi Kim.' })
        .mockReturnValueOnce(late.promise);
      const desk = openDesk(
        project,
        app({ mailbox: { read, draft, answer }, mail: { remove: async () => [] } }),
      );
      desk.listen(() => {});
      desk.acts.talk('resend', 'a:b');
      await settle();
      expect(await desk.acts.draftReply('gmail', '77')).toBeNull();
      expect(draft).not.toHaveBeenCalled();
      expect(await desk.acts.draftReply('resend', 'a:b')).toEqual({ ok: true, text: 'Hi Kim.' });
      expect(draft).toHaveBeenCalledExactlyOnceWith('thing', 'resend', 'a:b', opened);
      const pending = desk.acts.draftReply('resend', 'a:b');
      desk.acts.disconnect('resend');
      await settle();
      late.give({ ok: true, text: 'Old account.' });
      expect(await pending).toBeNull();
      expect(answer).not.toHaveBeenCalled();
    });

    it('keeps a draft after a refresh only if the conversation still matches', async () => {
      const opened = { ...talk, to: 'kim@example.org' };
      const read = vi.fn(async () => ({ ...opened }));
      const late = later<{ ok: true; text: string }>();
      const draft = vi.fn(() => late.promise);
      const desk = openDesk(project, app({ mailbox: { read, draft } }));
      desk.acts.talk('gmail', '77');
      await settle();
      const pending = desk.acts.draftReply('gmail', '77');
      read.mockResolvedValueOnce({ ...opened, subject: 'A different question' });
      desk.acts.talk('gmail', '77');
      await settle();
      late.give({ ok: true, text: 'Earlier reply.' });
      expect(await pending).toEqual({ ok: false, why: 'changed' });
    });

    it('refreshes changed mail and keeps a draft failure separate from an uncertain send', async () => {
      const read = vi.fn(async () => ({ ...talk, to: 'kim@example.org' }));
      const draft = vi
        .fn()
        .mockResolvedValueOnce({ ok: false, why: 'changed' })
        .mockRejectedValueOnce(new Error('private mail'));
      const answer = async () => ({ ok: false, why: 'unsure' });
      const desk = openDesk(project, app({ mailbox: { read, draft, answer } }));
      desk.listen(() => {});
      desk.acts.talk('gmail', '77');
      await settle();
      await desk.acts.reply('gmail', '77', 'kim@example.org', 'Hi.');
      expect(await desk.acts.draftReply('gmail', '77')).toEqual({ ok: false, why: 'changed' });
      await settle();
      expect(read).toHaveBeenCalledTimes(2);
      expect(await desk.acts.draftReply('gmail', '77')).toEqual({ ok: false, why: 'later' });
      expect(desk.now().replies?.['gmail/77']?.text).toContain('cannot tell whether');
    });

    it('sends an answer, says what came of it, and reads the conversation again', async () => {
      const sending = later<Answered>();
      const answer = vi.fn(() => sending.promise);
      const read = vi.fn(() => Promise.resolve(talk));
      const desk = openDesk(project, app({ mailbox: { answer, read } }));
      desk.listen(() => {});

      const sent = desk.acts.reply('gmail', '77', 'kim@example.org', 'Hello Kim.');
      expect(answer.mock.calls).toEqual([
        ['thing', 'gmail', '77', 'kim@example.org', 'Hello Kim.'],
      ]);
      expect(desk.now().doing.reply).toBe('gmail/77');
      expect(desk.now().replies).toEqual({
        'gmail/77': { text: 'GritShip gives your answer to Gmail…', problem: false },
      });
      sending.give({ ok: true });
      expect(await sent).toBe(true);
      await settle();
      expect(desk.now().doing.reply).toBeUndefined();
      expect(desk.now().replies).toEqual({
        'gmail/77': { text: 'Your answer went to kim@example.org.', problem: false },
      });
      // The answer is a mail of the conversation now.
      expect(read.mock.calls).toEqual([['thing', 'gmail', '77']]);
      // What was said of it stays when the user looks at another screen.
      desk.leave({ on: 'mailbox', talk: null });
      expect(desk.now().replies?.['gmail/77']).toMatchObject({ problem: false });
    });

    it('says why an answer was not sent, and shows the newer mail that stopped one', async () => {
      const whys: Unanswered[] = ['refused', 'changed'];
      const answer = vi.fn(() => Promise.resolve({ ok: false, why: whys.shift() }));
      const read = vi.fn(() => Promise.resolve(talk));
      const desk = openDesk(project, app({ mailbox: { answer, read } }));
      desk.listen(() => {});

      expect(await desk.acts.reply('gmail', '77', 'kim@example.org', 'Hello.')).toBe(false);
      expect(desk.now().replies?.['gmail/77']).toEqual({
        text: 'The answer was not sent. Gmail refused it. Look at the words, or answer from your own mail program.',
        problem: true,
      });
      expect(read).not.toHaveBeenCalled();

      expect(await desk.acts.reply('gmail', '77', 'kim@example.org', 'Hello.')).toBe(false);
      expect(desk.now().replies?.['gmail/77']?.text).toContain('A newer mail came into this');
      expect(read.mock.calls).toEqual([['thing', 'gmail', '77']]);
      expect(desk.now().doing.reply).toBeUndefined();
    });

    // Without an answer of the app nobody knows what came of it.
    it('cannot tell whether an answer went out when the app does not say', async () => {
      const answer = () => Promise.reject(new Error('no answer'));
      const desk = openDesk(project, app({ mailbox: { answer } }));
      desk.listen(() => {});

      expect(await desk.acts.reply('gmail', '77', 'kim@example.org', 'Hello.')).toBe(false);
      expect(desk.now().replies?.['gmail/77']).toMatchObject({
        text: expect.stringContaining('GritShip cannot tell whether your answer went out.'),
        problem: true,
      });
    });

    // The mail that was read is that of the account that was connected then.
    it('forgets the mail that it read when a mail connection is made or removed', async () => {
      const mailbox = { known: () => Promise.resolve(listed), read: () => Promise.resolve(talk) };
      const ways: [string, (desk: Desk) => void][] = [
        ['remove', (desk) => desk.acts.disconnect('gmail')],
        ['connect', (desk) => desk.acts.connect({ service: 'gmail' } as Form)],
      ];
      for (const [way, press] of ways) {
        const mail = {
          remove: () => Promise.resolve([]),
          connect: () => Promise.resolve({ ok: true, connections: [] }),
        };
        const desk = openDesk(project, app({ mailbox, mail }));
        desk.listen(() => {});
        desk.acts.mailbox();
        desk.acts.talk('gmail', '77');
        await settle();
        expect(desk.now().talks, way).toEqual({ 'gmail/77': talk });
        press(desk);
        await settle();
        expect(desk.now().mailbox, way).toBeUndefined();
        expect(desk.now().talks, way).toBeUndefined();
      }
    });

    it('drops the mail of a look that began before a connection was removed, and looks again when asked', async () => {
      const [old, other] = [later<Mailbox>(), later<Mailbox>()];
      const oldTalk = later<Opened>();
      const known = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(other.promise);
      const mailbox = { known, read: () => oldTalk.promise };
      const mail = { remove: () => Promise.resolve([]) };
      const desk = openDesk(project, app({ mailbox, mail }));
      desk.listen(() => {});
      desk.acts.mailbox();
      desk.acts.talk('gmail', '77');
      desk.acts.disconnect('gmail');
      await settle();
      // The user comes back to the Mailbox while the old look still goes on.
      desk.acts.mailbox();
      expect(known).toHaveBeenCalledTimes(2);

      old.give(listed);
      oldTalk.give(talk);
      await settle();
      expect(desk.now().mailbox).toBeUndefined();
      expect(desk.now().talks).toBeUndefined();
      expect(desk.now().doing.mailbox).toBe(true);
      other.give({});
      await settle();
      expect(desk.now().mailbox).toEqual({});
      expect(desk.now().doing.mailbox).toBeUndefined();
    });
  });

  it('knows each agent of the user that runs, also when more than one does', () => {
    const own = (id: number, running: boolean) => ({ id, name: `Agent ${id}`, running });
    const agents = { agents: [own(1, false), own(2, true), own(3, true), own(4, false)] };
    const state = { ...screen({ agents: agents as never }).state, doing: { agent: 4 } };
    expect(working(state).own.map(({ id }) => id)).toEqual([2, 3, 4]);
    expect(working(screen().state).own).toEqual([]);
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

  it('shows the new suggestions in Settings once a scheduled Radar run ends', async () => {
    const profile = {
      ...screen().state.facts.profile!.found!,
      about: 'A booking page.',
      intelligence: { suggestions: { workflow: 'Choose a time' }, evidence: 'README' },
    };
    const known = vi.fn().mockResolvedValue({ profile, reading: false });
    const before = ran('2026-12-20T10:00:00Z', 0, 'First scan');
    const boards = vi.fn(async () => board([], { last: before, running: true }));
    const desk = openDesk(project, app({ projects: { known }, board: { known: boards } }));
    desk.listen(() => {});
    await settle();
    const last = ran('2026-12-21T10:00:00Z', 0, 'Next scan');
    boards.mockResolvedValue(board([], { last }));
    known.mockRejectedValueOnce(new Error('Profile unavailable'));
    await vi.advanceTimersByTimeAsync(LOOK);
    expect(desk.now().facts.board?.last).toEqual(last);
    expect(desk.now().facts.profile?.found).toEqual(profile);
    expect(desk.now().said.radar).toBeUndefined();
    const previous = page(desk, { on: 'settings' });
    expect(previous).toContain('Choose a time');
    expect(previous).toContain('Sources for suggestions · README');

    const intelligence = { suggestions: { workflow: 'Book a visit' }, evidence: 'Booking form' };
    known.mockResolvedValue({ profile: { ...profile, intelligence }, reading: false });
    await vi.advanceTimersByTimeAsync(LOOK);
    const html = page(desk, { on: 'settings' });
    expect(html).toContain('Book a visit');
    expect(html).toContain('Sources for suggestions · Booking form');
    expect(html).not.toContain('Choose a time');
    expect(html).not.toContain('Sources for suggestions · README');
    await vi.advanceTimersByTimeAsync(LOOK);
    expect(known).toHaveBeenCalledTimes(3);
  });

  it('keeps a newer reading when the profile from a Radar run arrives late', async () => {
    const profile = screen().state.facts.profile!.found!;
    const newer = { ...profile, read: '2026-12-22T10:00:00Z', about: 'A new reading.' };
    const known = vi.fn().mockResolvedValue({ profile, reading: false });
    const read = async () => ({ ok: true, profile: newer });
    const boards = vi.fn(async () => board([]));
    const desk = openDesk(project, app({ projects: { known, read }, board: { known: boards } }));
    desk.listen(() => {});
    await settle();

    const answer = later<object>();
    known.mockReturnValue(answer.promise);
    const last = ran('2026-12-21T10:00:00Z', 0, 'Scan');
    boards.mockResolvedValue(board([], { last }));
    await vi.advanceTimersByTimeAsync(LOOK);
    expect(known).toHaveBeenCalledTimes(2);
    desk.acts.read();
    await settle();
    const intelligence = { evidence: 'Old source' };
    answer.give({ profile: { ...profile, intelligence }, reading: false });
    await settle();
    expect(desk.now().facts.profile?.found).toEqual(newer);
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

  // The page asks what is known, and only then waits for the reading. That can have ended by then.
  it('waits for a reading without asking for one, and asks for one at a press', async () => {
    const answer = later();
    const read = vi.fn(() => answer.promise);
    const known = () => Promise.resolve({ profile: null, reading: true });
    const desk = openDesk(project, app({ projects: { known, read } }));
    desk.listen(() => {});
    await settle();
    expect(read.mock.calls).toEqual([['thing', true]]);
    answer.give({ ok: false, why: 'later', detail: null });
    await settle();

    desk.acts.read();
    expect(read.mock.calls.slice(1)).toEqual([['thing']]);
  });

  it('says why a reading failed that ended before the project was opened, until the next one', async () => {
    const read = vi.fn(() => new Promise(() => {}));
    const failed = { why: 'later', detail: 'out of quota' };
    const known = () => Promise.resolve({ profile: null, reading: false, starts: true, failed });
    const desk = openDesk(project, app({ projects: { known, read } }));
    desk.listen(() => {});
    await settle();
    expect(desk.now().said.read).toBe(
      'No AI could read the project now: "out of quota". Try again later.',
    );
    expect(desk.now().facts.profile).toEqual({ found: null, starts: true });
    expect(read).not.toHaveBeenCalled();

    desk.acts.read();
    expect(desk.now().said.read).toBeUndefined();
  });

  it('knows that the first run of a new project goes on in the moment when it was read', async () => {
    const found = { about: 'A tool.' };
    const answer = later();
    const known = vi.fn(() => Promise.resolve({ ...helm, on: false } as object));
    const desk = openDesk(
      project,
      app({
        projects: {
          known: () => Promise.resolve({ profile: null, reading: true, starts: true }),
          read: () => answer.promise,
        },
        helm: { known },
      }),
    );
    const seen: unknown[] = [];
    desk.listen(() => {
      const { profile, helm: now } = desk.now().facts;
      if (profile?.found) seen.push(now?.first);
    });
    await settle();
    const first = { now: 'radar', read: true };
    known.mockResolvedValue({ ...helm, first });
    answer.give({ ok: true, profile: found });
    await settle();

    expect(desk.now().facts.profile).toEqual({ found });
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set([first]));
  });

  /** What the app says of a project that was read. */
  const read = { profile: screen().state.facts.profile?.found ?? null, reading: false };
  const failedReading = {
    profile: null,
    reading: false,
    starts: true,
    failed: { why: 'later', detail: 'out of quota' },
  } as const;

  it('opens a one-off result when preflight finished between looks without starting a second reading', async () => {
    const known = vi
      .fn<Bridge['projects']['known']>()
      .mockResolvedValue(read)
      .mockResolvedValueOnce({ profile: null, reading: false });
    const ask = vi.fn();
    const one = {
      goal: 'Open docs',
      used: 4,
      limit: 6,
      task: 1,
      phase: 'review',
      detail: 'Check the fix.',
    };
    const status = vi
      .fn()
      .mockResolvedValue({ ...helm, on: false, one })
      .mockResolvedValueOnce({ ...helm, on: false, one: { ...one, phase: 'reading', used: 0 } });
    const desk = openDesk(
      project,
      app({
        projects: { known, read: ask },
        helm: { known: status },
        board: { known: async () => board([], { tasks: [task(1)] }) },
      }),
    );
    desk.listen(() => {});
    await settle();
    expect(desk.now().facts.profile?.found).toBeNull();
    await vi.advanceTimersByTimeAsync(LOOK);
    expect(desk.now().facts.profile?.found).toEqual(read.profile);
    expect(page(desk, { on: 'tasks', tab: 'open' })).toContain('The title of 1');
    expect(page(desk, { on: 'overview' })).toContain('Enable ongoing maintenance');
    await vi.advanceTimersByTimeAsync(LOOK);
    expect(known).toHaveBeenCalledTimes(2);
    expect(ask).not.toHaveBeenCalled();
  });

  it('sends the task and displayed usage only for an explicit review in Harbor', async () => {
    const resume = vi.fn(async () => helm);
    const reviewAgain = vi.fn(async () => helm);
    const desk = openDesk(project, app({ helm: { resume, reviewAgain } }));
    desk.listen(() => {});
    await settle();

    desk.acts.resume({ task: 1, used: 4 });
    await settle();
    expect(reviewAgain).toHaveBeenCalledWith(project.name, 1, 4);
    expect(resume).not.toHaveBeenCalled();

    desk.acts.resume();
    await settle();
    expect(resume).toHaveBeenCalledWith(project.name);
    expect(reviewAgain).toHaveBeenCalledOnce();

    const another = { previous: 'Open docs', goal: 'Find a page' };
    desk.acts.resume(undefined, another);
    await settle();
    expect(resume).toHaveBeenLastCalledWith(project.name, another);
  });

  it('opens Tasks when the first reading succeeds between looks at the overview', async () => {
    const known = vi.fn<Bridge['projects']['known']>();
    known.mockResolvedValue(read);
    known.mockResolvedValueOnce(failedReading);
    const ask = vi.fn();
    const automatic = { ...helm, autonomy: { mode: 'full' } };
    const status = vi.fn(async () => automatic);
    status.mockResolvedValueOnce({ ...automatic, on: false });
    const desk = openDesk(
      project,
      app({
        projects: { known, read: ask },
        helm: { known: status },
        board: { known: async () => board([], { tasks: [task(1)] }) },
      }),
    );
    desk.listen(() => {});
    await settle();
    expect(page(desk, { on: 'overview' })).toContain('out of quota');

    await vi.advanceTimersByTimeAsync(LOOK);
    expect(desk.now().said.read).toBeUndefined();
    expect(desk.now().facts.helm?.on).toBe(true);
    expect(page(desk, { on: 'overview' })).not.toContain('out of quota');
    expect(page(desk, { on: 'tasks', tab: 'open' })).toContain('The title of 1');
    await vi.advanceTimersByTimeAsync(LOOK);
    expect(known).toHaveBeenCalledTimes(2);
    expect(ask).not.toHaveBeenCalled();
  });

  it('waits once for an automatic retry of the first reading', async () => {
    const known = vi.fn<Bridge['projects']['known']>();
    known.mockResolvedValue({ profile: null, reading: true, starts: true });
    known.mockResolvedValueOnce(failedReading);
    const answer = later();
    const ask = vi.fn(() => answer.promise);
    const desk = openDesk(project, app({ projects: { known, read: ask } }));
    desk.listen(() => {});
    await settle();
    await vi.advanceTimersByTimeAsync(2 * LOOK);
    expect(working(desk.now()).reading).toBe(true);
    expect(ask.mock.calls).toEqual([['thing', true]]);

    answer.give({ ok: true, profile: read.profile });
    await settle();
    expect(desk.now().facts.profile).toEqual({ found: read.profile });
    expect(desk.now().said.read).toBeUndefined();
    expect(working(desk.now()).reading).toBe(false);
  });

  /** What is known of Signal. `last` says how its last run ended. */
  const seeks = (last: object | null) => ({
    ...{ drafts: [], last, running: false, room: 5, readable: true },
    limits: { day: 5, waiting: 10 },
  });
  /** The same of an agent of the user. */
  const owns = (last: object | null) => ({
    agents: [
      {
        ...{ id: 2, name: 'Issue reader', assignment: 'Read the issues.' },
        ...{ added: '2026-12-25T09:00:00.000Z', often: 'never', github: false, gmail: false },
        ...{ last, running: false },
      },
    ],
    readable: true,
    limits: { agents: 5, name: { least: 1, most: 40 }, assignment: { least: 1, most: 900 } },
  });

  describe('the buttons that start a run', () => {
    /** A project in which nothing but a reading can hold a run. */
    const ready = (known: () => Promise<unknown>) =>
      app({
        projects: { known },
        board: { known: () => Promise.resolve(board([], { tasks: [task(1)] })) },
        helm: { known: () => Promise.resolve(helm) },
        signal: { known: () => Promise.resolve(seeks(null)) },
        agents: { known: () => Promise.resolve(owns(null)) },
      });
    const places: Place[] = [
      ...(['radar', 'beacon', 'signal', 'helm', 2] as const).map((who): Place => ({
        on: 'agent',
        who,
      })),
      // Forge is started at a task.
      { on: 'task', id: 1 },
    ];
    /** Whether each of them can be pressed. */
    const on = (desk: Desk) =>
      places.map((place) => filled(page(desk, place)).map(([, able]) => able));

    // A reading can go on since before the page was opened, and it replaces what a run works from.
    it('wait until the app said whether a reading goes on', async () => {
      const answer = later<object>();
      const desk = openDesk(
        project,
        ready(() => answer.promise),
      );
      desk.listen(() => {});
      await settle();
      expect(desk.now().facts.board?.tasks).toHaveLength(1);
      expect(on(desk)).toEqual(places.map(() => [false]));
      answer.give(read);
      await settle();
      expect(on(desk)).toEqual(places.map(() => [true]));
    });

    it('never wait for a reading of which nobody knows', async () => {
      const there = ready(() => Promise.resolve(read));
      // The app gives its answers one after the other, in the order in which it was asked.
      let asked = 0;
      for (const part of Object.values(there)) {
        if (!part || !('known' in part)) continue;
        const known = part.known as unknown as () => Promise<unknown>;
        part.known = vi.fn(async () => {
          const turn = ++asked;
          const answer = await known();
          return new Promise((done) => setTimeout(() => done(answer), turn));
        });
      }
      const desk = openDesk(project, there);
      const seen: string[] = [];
      desk.listen(() => void seen.push(...places.map((place) => page(desk, place))));
      await vi.advanceTimersByTimeAsync(LOOK - 1);
      expect(on(desk)).toEqual(places.map(() => [true]));
      expect(seen.filter((html) => html.includes('while GritShip reads the project'))).toEqual([]);
    });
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

  describe('a run that did not begin', () => {
    const REFUSED = 'No AI tool is ready';
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 25, 9, minute)).toISOString();
    const no = (minute: number) => ({ ok: false, at: at(minute), why: 'ai', detail: null });
    const good = (minute: number) => ({
      ...{ ok: true, at: at(minute), by: 'claude', added: 0, left: 0 },
      summary: `Seen at ${minute}.`,
    });
    /** Each agent whose run the user starts: its part of the app, what that part says, and the press. */
    type Runner = [Who, string, (last: object | null) => object, (desk: Desk) => void];
    const runners: Runner[] = [
      ['radar', 'board', (last) => board([], { last } as never), ({ acts }) => acts.radar()],
      ['beacon', 'beacon', (last) => ({ ...beacon, last }), ({ acts }) => acts.beacon()],
      ['signal', 'signal', seeks, ({ acts }) => acts.signal()],
      [2, 'agents', owns, ({ acts }) => acts.run(2)],
    ];
    /** A project that is open, and whose app refuses the run of one agent. No run is on record. */
    const opened = async ([who, part, says, press]: Runner, more: Record<string, unknown> = {}) => {
      const known = vi.fn(() => Promise.resolve(says(null)));
      const run = vi.fn(() => Promise.resolve(says(no(10))));
      const desk = openDesk(
        project,
        app({
          projects: { known: () => Promise.resolve(read) },
          helm: { known: () => Promise.resolve(helm) },
          [part]: { known, run, ...more },
        }),
      );
      desk.listen(() => {});
      await settle();
      const place: Place = { on: 'agent', who };
      return {
        ...{ desk, run, place },
        /** What the app has on record of the last run from now on. */
        record: (last: object | null) => known.mockResolvedValue(says(last)),
        says,
        press: async () => {
          press(desk);
          await settle();
        },
        seen: () => page(desk, place),
      };
    };

    describe.each(runners)('of %s', (...runner) => {
      // The app says it once and keeps it nowhere, so no look can bring it again.
      it('says why until the user leaves the screen that shows it', async () => {
        const { desk, place, press, seen } = await opened(runner);
        await press();
        expect(seen()).toContain(REFUSED);
        await vi.advanceTimersByTimeAsync(3 * LOOK);
        expect(seen()).toContain(REFUSED);
        // The user was on another screen, and did not see it there.
        desk.leave({ on: 'overview' });
        await settle();
        expect(seen()).toContain(REFUSED);
        desk.leave(place);
        await settle();
        expect(seen()).not.toContain(REFUSED);
      });

      it('gives way to a newer run, and not to the one before it', async () => {
        const { press, record, seen } = await opened(runner);
        record(good(5));
        await press();
        expect(seen()).toContain(REFUSED);
        expect(seen()).not.toContain('Seen at 5.');
        // Helm started one.
        record(good(15));
        await vi.advanceTimersByTimeAsync(LOOK);
        expect(seen()).toContain('Seen at 15.');
        expect(seen()).not.toContain(REFUSED);
      });

      it('is forgotten when the user starts the run again, however that ends', async () => {
        const { press, run, says, seen } = await opened(runner);
        await press();
        const answer = later<object>();
        run.mockReturnValueOnce(answer.promise);
        await press();
        expect(seen()).not.toContain(REFUSED);
        answer.fail(new Error('boom'));
        await settle();
        expect(seen()).toContain('boom');
        expect(seen()).not.toContain(REFUSED);

        run.mockResolvedValueOnce(says(good(20)));
        await press();
        expect(seen()).toContain('Seen at 20.');
        expect(seen()).not.toContain('boom');
      });
    });

    it('leaves on the other screens what the run before it added as new', async () => {
      const old = board([], { tasks: [task(1, { added: at(5) })], last: ran(at(5), 1, '') });
      const answer = later<Board>();
      const [radar] = runners as [Runner];
      const { desk, place, press, seen } = await opened(radar, {
        known: () => Promise.resolve(old),
        run: () => answer.promise,
      });
      const tasks = () => page(desk, { on: 'tasks', tab: 'open' });
      expect(tasks()).toContain('>New<');
      await press();
      desk.leave(place);
      answer.give({ ...old, last: no(10) } as Board);
      await settle();
      expect(tasks()).toContain('>New<');
      expect(seen()).toContain(REFUSED);
    });

    it('is not taken away by the answer to something else that the user did', async () => {
      const [, , signal, own] = runners as [Runner, Runner, Runner, Runner];
      const presses: [Runner, Record<string, unknown>, (desk: Desk) => void][] = [
        [
          signal,
          { mark: () => Promise.resolve({ ok: true, signal: signal[2](null) }) },
          ({ acts }) => acts.mark(1, 'dismissed'),
        ],
        [
          own,
          { pace: () => Promise.resolve({ ok: true, agents: own[2](null) }) },
          ({ acts }) => acts.pace(2, 'day'),
        ],
      ];
      for (const [runner, more, act] of presses) {
        const { desk, press, seen } = await opened(runner, more);
        await press();
        act(desk);
        await settle();
        expect(seen(), String(runner[0])).toContain(REFUSED);
      }
    });
  });

  it('keeps a refusal that comes after its screen was left, until the user saw it', async () => {
    const presses: [keyof Said, Place, (desk: Desk) => void][] = [
      ['task', { on: 'task', id: 1 }, ({ acts }) => acts.forge(1, 'code')],
      ['task', { on: 'task', id: 1 }, ({ acts }) => acts.pull(1)],
      ['helm', { on: 'agent', who: 'helm' }, ({ acts }) => acts.look()],
      ['helm', { on: 'agent', who: 'beacon' }, ({ acts }) => acts.turn('beacon', true)],
      ['helm', { on: 'overview' }, ({ acts }) => acts.turn('beacon', true)],
      ['helm', { on: 'settings' }, ({ acts }) => acts.turn('beacon', true)],
      ['helm', { on: 'task', id: 1 }, ({ acts }) => acts.look()],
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

  it('changes only the weekly budget switch for this project', async () => {
    const budget = vi.fn(async () => helm);
    const desk = openDesk(project, app({ helm: { budget } }));
    desk.listen(() => {});
    desk.acts.turn('budget', false);
    expect(desk.now().doing.helm).toBe('budget');
    await settle();
    expect(budget).toHaveBeenCalledWith(project.name, false);
    expect(desk.now().facts.helm).toEqual(helm);
  });

  it('sets the quiet hours and takes them away, and shows what the app has then', async () => {
    const hours = { from: '22:00', to: '07:00' };
    let now: object = helm;
    const known = () => Promise.resolve(now);
    const quiet = vi.fn((_: string, to: object | null) => {
      now = { ...helm, ...(to ? { quiet: to } : {}) };
      return known();
    });
    const desk = openDesk(project, app({ helm: { known, quiet } }));
    desk.listen(() => {});

    desk.acts.quiet(hours);
    expect(desk.now().doing.helm).toBe('quiet');
    await settle();
    expect(quiet).toHaveBeenLastCalledWith(project.name, hours);
    expect(desk.now().facts.helm?.quiet).toEqual(hours);

    desk.acts.quiet(null);
    await settle();
    expect(quiet).toHaveBeenLastCalledWith(project.name, null);
    expect(desk.now().facts.helm).not.toHaveProperty('quiet');
  });

  it('sends the first answer about Forge alone, and none while nobody is asked', async () => {
    const wait = later<object>();
    const answer = vi.fn(() => wait.promise);
    const known = vi.fn(() => Promise.resolve(helm as object));
    const desk = openDesk(project, app({ helm: { known, answer } }));
    desk.listen(() => {});
    desk.acts.answer(true);
    await settle();
    desk.acts.answer(true);
    expect(answer).not.toHaveBeenCalled();

    known.mockResolvedValue({ ...helm, asks: true });
    await vi.advanceTimersByTimeAsync(LOOK);
    // A look is on its way when the user answers, and the app hears it before the answer.
    const old = later<object>();
    known.mockReturnValueOnce(old.promise);
    await vi.advanceTimersByTimeAsync(LOOK);
    // The other button, right after the first.
    desk.acts.answer(true);
    desk.acts.answer(false);
    expect(desk.now().doing.answer).toBe(true);
    const after = { ...helm, forge: { on: true } };
    known.mockResolvedValue(after);
    wait.give(after);
    await settle();
    old.give({ ...helm, asks: true });
    await settle();
    desk.acts.answer(false);

    expect(answer.mock.calls).toEqual([['thing', true]]);
    expect(desk.now().doing.answer).toBeUndefined();
    expect(desk.now().facts.helm).toEqual(after);
  });

  it('keeps the question open when the answer did not reach the app, and says why', async () => {
    const answer = vi.fn(() => Promise.reject(new Error('boom')));
    const asked = { ...helm, asks: true };
    const desk = openDesk(project, app({ helm: { known: () => Promise.resolve(asked), answer } }));
    desk.listen(() => {});
    await settle();
    desk.acts.answer(false);
    await settle();

    expect(desk.now().said.answer).toContain('boom');
    expect(desk.now().facts.helm?.asks).toBe(true);
    // It is said in the question, and that is at the top of every screen.
    desk.leave({ on: 'overview' });
    expect(desk.now().said.answer).toContain('boom');
    desk.acts.answer(false);
    expect(desk.now().said.answer).toBeUndefined();
    expect(answer).toHaveBeenCalledTimes(2);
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

  it('sends the local-only request for an owner start and repair to the right worker', async () => {
    const work = vi.fn(async () => ({ ok: false as const, why: 'ai' as const, detail: null }));
    const mend = vi.fn(work);
    const content = vi.fn(work);
    const desk = openDesk(project, app({ forge: { work, mend }, beacon: { work: content } }));
    desk.listen(() => {});
    desk.acts.forge(1, 'code', 'local');
    expect(work).toHaveBeenCalledWith('thing', 1, 'local');
    await settle();
    desk.acts.forge(1, 'fix', 'local');
    expect(mend).toHaveBeenCalledWith('thing', 1, 'local');
    await settle();
    desk.acts.beaconWork(2, 'local');
    expect(content).toHaveBeenCalledWith('thing', 2, 'local');
    await settle();
  });
  it('has Forge go on with a change, and shows the checks as what begins', async () => {
    const mend = later();
    const asked = vi.fn(() => mend.promise);
    const desk = openDesk(project, app({ forge: { mend: asked } }));
    desk.listen(() => {});

    desk.acts.forge(1, 'fix');

    expect(asked).toHaveBeenCalledWith('thing', 1);
    // That work begins with the checks of the change, and no AI yet.
    expect(desk.now().facts.forge).toEqual({ task: 1, step: 'checks' });
    mend.give({ ok: false, why: 'failed', detail: 'This task has no change in its folder.' });
    await settle();
    expect(working(desk.now()).forge).toBeNull();
    expect(desk.now().said.task).toMatchObject({ at: 1 });
  });

  it('has the agent revise a change, and shows the AI at work on it at once', async () => {
    const revise = later();
    const asked = vi.fn((...args: unknown[]) => {
      void args;
      return revise.promise;
    });
    const tasks = board(['One', 'Two']);
    tasks.tasks[1] = { ...tasks.tasks[1], kind: 'content' } as Task;
    const desk = openDesk(
      project,
      app({ board: { known: () => Promise.resolve(tasks) }, forge: { revise: asked } }),
    );
    desk.listen(() => {});
    await settle();

    desk.acts.forge(1, 'revise');
    expect(asked).toHaveBeenLastCalledWith('thing', 1);
    expect(desk.now().facts.forge).toEqual({ task: 1, step: 'fix' });

    desk.acts.forge(2, 'revise');
    expect(asked).toHaveBeenLastCalledWith('thing', 2);
    expect(desk.now().facts.beacon?.work).toEqual({ task: 2, step: 'fix' });
  });

  it('shows Beacon at work, and not Forge, when a content change is corrected', async () => {
    const mend = later();
    const asked = vi.fn(() => mend.promise);
    const tasks = board(['One', 'Two']);
    tasks.tasks[1] = { ...tasks.tasks[1], kind: 'content' } as Task;
    const desk = openDesk(
      project,
      app({ board: { known: () => Promise.resolve(tasks) }, forge: { mend: asked } }),
    );
    desk.listen(() => {});
    await settle();

    desk.acts.forge(2, 'fix');

    expect(asked).toHaveBeenCalledWith('thing', 2);
    expect(desk.now().facts.beacon?.work).toEqual({ task: 2, step: 'checks' });
    expect(desk.now().facts.forge).toEqual({ task: null, step: null });
  });

  // The change stays with the agent that made it, also when its task became one for the other.
  it('shows the agent that made a change at work on it, whatever the type of the task is now', async () => {
    const mend = later();
    const tasks = board(['One', 'Two']);
    const made = { ok: true, files: [], more: 0 };
    tasks.tasks[0] = { ...tasks.tasks[0], kind: 'content', forged: made } as unknown as Task;
    tasks.tasks[1] = {
      ...tasks.tasks[1],
      ...{ kind: 'code', forged: { ...made, worker: 'beacon' } },
    } as unknown as Task;
    const open = async () => {
      const desk = openDesk(
        project,
        app({
          board: { known: () => Promise.resolve(tasks) },
          forge: { mend: () => mend.promise, work: () => mend.promise },
        }),
      );
      desk.listen(() => {});
      await settle();
      return desk;
    };
    const [content, code, again] = [await open(), await open(), await open()];
    content.acts.forge(1, 'fix');
    expect(content.now().facts.forge).toEqual({ task: 1, step: 'checks' });
    expect(content.now().facts.beacon?.work).toBeUndefined();
    code.acts.forge(2, 'fix');
    expect(code.now().facts.beacon?.work).toEqual({ task: 2, step: 'checks' });
    expect(code.now().facts.forge.task).toBeNull();
    // New work begins with the agent of the type.
    again.acts.forge(2, 'code');
    expect(again.now().facts.forge).toEqual({ task: 2, step: 'code' });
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

  it('says whether a change has a preview, and nothing when nobody could ask', async () => {
    const asked = vi.fn(() => Promise.resolve('ready'));
    const desk = openDesk(project, app({ forge: { preview: asked } }));
    expect(await desk.acts.preview(9)).toBe('ready');
    expect(asked).toHaveBeenCalledWith('thing', 9);
    asked.mockRejectedValue(new Error('boom'));
    expect(await desk.acts.preview(9)).toBeNull();
  });

  it('gives the pictures of a change, and none when nobody could ask', async () => {
    const pair = { before: null, after: 'data:image/jpeg;base64,YQ==' };
    const asked = vi.fn(() => Promise.resolve([pair]));
    const desk = openDesk(project, app({ forge: { pictures: asked } }));
    expect(await desk.acts.pictures(9)).toEqual([pair]);
    expect(asked).toHaveBeenCalledWith('thing', 9);
    asked.mockRejectedValue(new Error('boom'));
    expect(await desk.acts.pictures(9)).toEqual([]);
  });

  it('opens the preview of a change, and says so when there is none any more', async () => {
    const asked = vi.fn(() => Promise.resolve(true));
    const desk = openDesk(project, app({ forge: { visit: asked } }));
    desk.acts.visit(9);
    await settle();
    expect(asked).toHaveBeenCalledWith('thing', 9);
    expect(desk.now().said.task).toBeUndefined();
    asked.mockResolvedValue(false);
    desk.acts.visit(9);
    await settle();
    expect(desk.now().said.task).toEqual({
      at: 9,
      text: 'GitHub has no preview of this change now.',
    });
  });

  describe('a message to an agent', () => {
    const limits = { message: 2000, messages: 100 };
    const chats = (answering: boolean, text = 'Soon.') => ({
      chats: [
        {
          id: 7,
          who: 'radar',
          answering,
          messages: [
            { by: 'you', at: '2026-12-25T12:00:00.000Z', text: 'How?' },
            ...(answering ? [] : [{ by: 'agent', at: '2026-12-25T12:01:00.000Z', text }]),
          ],
        },
      ],
      directions: [],
      readable: true,
      limits,
    });

    it('is taken at once with the number of its chat, and its answer comes later', async () => {
      const answer = later<object>();
      const known = vi.fn(() => Promise.resolve(chats(true)));
      const send = vi.fn(() => Promise.resolve({ ok: true, chat: 7, chats: chats(true) }));
      const answered = vi.fn(() => answer.promise);
      const desk = openDesk(project, app({ chat: { known, send, answered } }));
      desk.listen(() => {});
      await settle();

      const taken = desk.acts.tell({ who: 'radar' }, 'How?');
      // A new chat has no number yet.
      expect(desk.now().doing).toEqual({ chat: null });
      expect(await taken).toBe(7);
      expect(send).toHaveBeenCalledWith('thing', { who: 'radar' }, 'How?');
      expect(answered).toHaveBeenCalledWith('thing', 7);
      expect(desk.now().doing).toEqual({});

      known.mockResolvedValue(chats(false));
      answer.give(chats(false));
      await settle();
      expect(desk.now().facts.chats?.chats[0]?.messages.at(-1)?.text).toBe('Soon.');
    });

    it('says why it was not taken, at the chat that it was written in, and waits for no answer', async () => {
      const send = vi.fn(() => Promise.resolve({ ok: false, why: 'busy', detail: null }));
      const answered = vi.fn();
      const desk = openDesk(project, app({ chat: { send, answered } }));
      desk.listen(() => {});

      expect(await desk.acts.tell({ chat: 7 }, 'And?')).toBeNull();
      expect(desk.now().said.chat).toEqual({
        at: 7,
        text: 'The agent still answers your last message.',
      });
      expect(answered).not.toHaveBeenCalled();
      // The next message begins without the old refusal.
      send.mockReturnValue(Promise.reject(new Error('no bridge')));
      expect(await desk.acts.tell({ who: 'helm' }, 'And?')).toBeNull();
      expect(desk.now().said.chat?.at).toBeNull();
      expect(desk.now().said.chat?.text).toContain('no bridge');
    });

    it('stands under the field of its chat alone, and is forgotten when that is left', async () => {
      const send = () => Promise.resolve({ ok: false, why: 'full', detail: '100' });
      const desk = openDesk(project, app({ chat: { send } }));
      desk.listen(() => {});
      await desk.acts.tell({ chat: 7 }, 'And?');
      // It did not stand on these, so nobody read it there.
      desk.leave({ on: 'tasks', tab: 'open' });
      desk.leave({ on: 'overview' });
      desk.leave({ on: 'overview', chat: 3 });
      desk.leave({ on: 'chat', id: 3 });
      expect(desk.now().said.chat?.at).toBe(7);
      desk.leave({ on: 'overview', chat: 7 });
      expect(desk.now().said.chat).toBeUndefined();

      await desk.acts.tell({ chat: 7 }, 'And?');
      desk.leave({ on: 'chat', id: 7 });
      expect(desk.now().said.chat).toBeUndefined();
    });

    it('shows the answer by a later look when the wait for it broke', async () => {
      const known = vi.fn(() => Promise.resolve(chats(true)));
      const desk = openDesk(
        project,
        app({
          chat: {
            known,
            send: () => Promise.resolve({ ok: true, chat: 7, chats: chats(true) }),
            answered: () => Promise.reject(new Error('gone')),
          },
        }),
      );
      desk.listen(() => {});
      await desk.acts.tell({ chat: 7 }, 'And?');
      known.mockResolvedValue(chats(false, 'Late.'));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(desk.now().facts.chats?.chats[0]?.messages.at(-1)?.text).toBe('Late.');
    });

    it('does what an answer waits for at the press of its button, or says why not', async () => {
      const allow = vi.fn(() =>
        Promise.resolve({ ok: true, chat: 7, chats: chats(false, 'Did.') }),
      );
      const known = () => Promise.resolve(chats(false, 'Did.'));
      const desk = openDesk(project, app({ chat: { known, allow } }));
      desk.listen(() => {});
      await settle();

      desk.acts.allow(7, '2026-12-25T12:01:00.000Z');
      expect(desk.now().doing).toEqual({ chat: 7 });
      await settle();
      expect(allow).toHaveBeenCalledWith('thing', 7, '2026-12-25T12:01:00.000Z');
      expect(desk.now().doing).toEqual({});

      allow.mockResolvedValue({ ok: false, why: 'gone', detail: null } as never);
      desk.acts.allow(7, '2026-12-25T12:01:00.000Z');
      await settle();
      expect(desk.now().said.chat?.at).toBe(7);
    });

    it('passes the saved proposal ID and choice, refreshes the board and reports a stale decision in its chat', async () => {
      const after = board(['New feature']);
      const decide = vi.fn(() => Promise.resolve({ ok: true, board: after }));
      const desk = openDesk(
        project,
        app({ chat: { decide }, board: { known: () => Promise.resolve(after) } }),
      );
      desk.listen(() => {});
      desk.acts.decide(7, 'draft', 'approve');
      expect(desk.now().doing).toEqual({ chat: 7 });
      await settle();
      expect(decide).toHaveBeenCalledWith('thing', 7, 'draft', 'approve');
      expect(desk.now().facts.board).toEqual(after);
      decide.mockResolvedValue({ ok: false, why: 'failed', detail: 'Already decided' } as never);
      desk.acts.decide(7, 'draft', 'decline');
      await settle();
      expect(desk.now().said.chat).toMatchObject({
        at: 7,
        text: expect.stringContaining('Already decided'),
      });
    });

    it('takes a direction away', async () => {
      const left = { ...chats(false), directions: [] };
      const forget = vi.fn(() => Promise.resolve(left));
      const desk = openDesk(project, app({ chat: { forget } }));
      desk.listen(() => {});
      desk.acts.forget(3, 7);
      await settle();
      expect(forget).toHaveBeenCalledWith('thing', 3);
      expect(desk.now().facts.chats).toEqual(left);
    });

    it('says in the chat when a direction could not be taken away, until it can', async () => {
      const forget = vi.fn(() => Promise.reject(new Error('No space is left.')));
      const desk = openDesk(project, app({ chat: { forget } }));
      desk.listen(() => {});
      desk.acts.forget(3, 7);
      await settle();
      expect(desk.now().said.chat).toEqual({
        at: 7,
        text: 'That did not work: "No space is left.". Try again.',
      });

      forget.mockResolvedValueOnce({ ...chats(false), directions: [] } as never);
      desk.acts.forget(3, 7);
      await settle();
      expect(desk.now().said.chat).toBeUndefined();
    });
  });

  it('says why the folder of a change did not open, until it opens', async () => {
    const folder = vi.fn(() => Promise.reject(new Error('No application knows it.')));
    const desk = openDesk(project, app({ forge: { folder } }));
    desk.listen(() => {});
    desk.acts.openFolder(4);
    await settle();
    expect(desk.now().said.task?.text).toContain('No application knows it.');

    folder.mockResolvedValueOnce(false as never);
    desk.acts.openFolder(4);
    await settle();
    expect(desk.now().said.task?.text).toContain('no longer on disk');

    folder.mockResolvedValueOnce(true as never);
    desk.acts.openFolder(4);
    await settle();
    expect(desk.now().said.task).toBeUndefined();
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

  it('shows what the agents do now: what the app says at first, and each change that it sends', async () => {
    const callbacks: ((project: string, acting: object) => void)[] = [];
    const unsub = vi.fn();
    const reads = { forge: { does: 'reads', on: 'src/a.ts' } };
    const bridge = {
      ...app({ acting: { known: vi.fn(() => Promise.resolve(reads)) } }),
      events: {
        onChanged: () => () => {},
        onActing: (cb: (project: string, acting: object) => void) => {
          callbacks.push(cb);
          return unsub;
        },
      },
    };
    const desk = openDesk(project, bridge);
    const stop = desk.listen(() => {});
    await settle();
    // A job that ran already when the page was opened.
    expect(desk.now().acting).toEqual(reads);

    // What an agent of another project does is not shown here.
    for (const cb of callbacks) cb('other-project', { radar: { does: 'searches', on: null } });
    expect(desk.now().acting).toEqual(reads);

    const edits = { forge: { does: 'edits', on: 'src/a.ts' } };
    for (const cb of callbacks) cb('thing', edits);
    expect(desk.now().acting).toEqual(edits);
    // The job has ended.
    for (const cb of callbacks) cb('thing', {});
    expect(desk.now().acting).toEqual({});

    stop();
    expect(unsub).toHaveBeenCalledTimes(1);
  });

  it('refreshes immediately when the main process pushes a change event for this project', async () => {
    const callbacks: ((project: string | null) => void)[] = [];
    const unsub = vi.fn();
    const known = vi.fn(() => Promise.resolve(board(['One'])));
    const bridge = {
      ...app({ board: { known } }),
      events: {
        onChanged: (cb: (project: string | null) => void) => {
          callbacks.push(cb);
          return unsub;
        },
      },
    };
    const desk = openDesk(project, bridge);
    const stop = desk.listen(() => {});
    await settle();
    const before = known.mock.calls.length;

    for (const cb of callbacks) cb('other-project');
    await settle();
    expect(known.mock.calls.length).toBe(before);

    for (const cb of callbacks) cb('thing');
    await settle();
    expect(known.mock.calls.length).toBe(before + 1);

    stop();
    expect(unsub).toHaveBeenCalledOnce();
  });

  describe('while nobody can see the page', () => {
    /** A page whose window the user can hide. */
    const page = () => {
      const own = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => false });
      vi.stubGlobal('document', own);
      return (hidden: boolean) => {
        own.hidden = hidden;
        own.dispatchEvent(new Event('visibilitychange'));
      };
    };
    afterEach(() => void vi.unstubAllGlobals());

    it('asks the app for nothing, and asks at once when the page is seen again', async () => {
      const hide = page();
      let push: (project: string | null) => void = () => {};
      const known = vi.fn(() => Promise.resolve(board(['One'])));
      const desk = openDesk(project, {
        ...app({ board: { known } }),
        events: {
          onChanged: (heard) => {
            push = heard;
            return () => {};
          },
        },
      });
      const stop = desk.listen(() => {});
      await vi.advanceTimersByTimeAsync(LOOK);
      expect(known).toHaveBeenCalledTimes(2);

      hide(true);
      await vi.advanceTimersByTimeAsync(LOOK * 30);
      push('thing');
      await settle();
      expect(known).toHaveBeenCalledTimes(2);

      hide(false);
      await settle();
      expect(known).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(LOOK);
      expect(known).toHaveBeenCalledTimes(4);

      stop();
      hide(false);
      await vi.advanceTimersByTimeAsync(LOOK);
      expect(known).toHaveBeenCalledTimes(4);
    });

    it('still looks for a user who types in it', async () => {
      const hide = page();
      const known = vi.fn(() => Promise.resolve(board(['One'])));
      openDesk(project, app({ board: { known } })).listen(() => {});
      hide(true);
      Object.assign(document, { hasFocus: () => true });
      await vi.advanceTimersByTimeAsync(LOOK);

      expect(known).toHaveBeenCalledTimes(2);
    });
  });

  it('runs Beacon content work independently of Forge without touching facts.forge', async () => {
    const work = vi.fn(() => Promise.resolve({ ok: true, board: board(['One', 'Two']) }));
    const forgeKnown = vi.fn(() => Promise.resolve({ task: 1, step: 'code' as const }));
    const desk = openDesk(project, app({ forge: { known: forgeKnown }, beacon: { work } }));
    desk.listen(() => {});
    await settle();

    expect(desk.now().facts.forge).toEqual({ task: 1, step: 'code' });
    desk.acts.beaconWork(2);
    expect(desk.now().facts.beacon?.work).toEqual({ task: 2, step: 'code' });
    expect(desk.now().facts.forge).toEqual({ task: 1, step: 'code' });
    await settle();
    expect(work).toHaveBeenCalledWith('thing', 2);

    work.mockResolvedValueOnce({ ok: false, why: 'kind', detail: null } as never);
    desk.acts.beaconWork(1);
    await settle();
    expect(desk.now().said.task).toEqual({
      at: 1,
      text: 'This is a code task. Forge handles code tasks, not Beacon.',
    });
  });
});
