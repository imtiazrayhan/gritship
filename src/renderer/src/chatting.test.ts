import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '../../shared/board';
import type { Led, Message, Partner } from '../../shared/chat';
import type { Draft } from '../../shared/signal';
import {
  added,
  asked,
  came,
  drafted,
  lastOf,
  saidAt,
  started,
  titleOf,
  unanswered,
  untaken,
} from './chatting';

/** A moment by the clock of this Mac, in December 2026. */
const at = (day: number, clock = '12:00') =>
  new Date(2026, 11, day, ...(clock.split(':').map(Number) as [number, number])).toISOString();
const now = new Date(at(25, '13:41'));

describe('what a chat is called', () => {
  const messages: Message[] = [
    { by: 'you', at: at(25), text: 'How is\n the login   made?' },
    { by: 'agent', at: at(25), text: 'With a link\nby mail.' },
  ];
  const chat = { messages };

  it('is its first message, as one line', () => {
    expect(titleOf(chat)).toBe('How is the login made?');
    expect(titleOf({ messages: [] })).toBe('');
  });

  it('has its newest words under it, with who said them', () => {
    expect(lastOf(chat, 'Radar')).toBe('Radar: With a link by mail.');
    expect(lastOf({ messages: chat.messages.slice(0, 1) }, 'Radar')).toBe(
      'You: How is the login made?',
    );
    const failed: Message = {
      ...{ by: 'agent', at: at(25), text: '' },
      failed: { why: 'later', detail: null },
    };
    expect(lastOf({ messages: [...messages.slice(0, 1), failed] }, 'Radar')).toBe(
      'Radar: No answer.',
    );
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('when something was said', () => {
  it('is the clock today, and the day with the clock before that', () => {
    expect(saidAt(at(25, '09:05'), now)).toBe('09:05');
    expect(saidAt(at(24, '09:05'), now)).toBe('24 December 2026 at 09:05');
    expect(started(at(25, '09:05'), now)).toBe('Started today at 09:05');
    expect(started(at(3, '09:05'), now)).toBe('Started on 3 December 2026 at 09:05');
  });

  it('is the clock today on a Mac with a 12-hour clock too', () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', { language: 'en-US' });

    expect(saidAt(at(25, '09:05'), now)).toMatch(/^9:05\sAM$/);
    expect(started(at(25, '09:05'), now)).toMatch(/^Started today at 9:05\sAM$/);
    expect(saidAt(at(24, '09:05'), now)).toMatch(/^December 24, 2026 at 9:05\sAM$/);
  });
});

describe('why a message was not taken', () => {
  it('says what the user can do', () => {
    expect(untaken('empty', null)).toBe('Write a few words first.');
    expect(untaken('busy', null)).toBe('The agent still answers your last message.');
    expect(untaken('full', '100')).toBe(
      'This chat has 100 messages, and it takes no more. Start a new chat.',
    );
    expect(untaken('gone', null)).toContain('Start a new chat.');
    expect(untaken('unreadable', null)).toContain('chat.json');
    expect(untaken('failed', 'disk full')).toBe('That did not work: "disk full". Try again.');
  });
});

describe('why an agent did not answer', () => {
  it('says it in the words of the app', () => {
    expect(unanswered('Radar', { why: 'ai', detail: null })).toBe(
      'No AI tool is ready. Open the AI tools in Settings and connect one.',
    );
    expect(unanswered('Radar', { why: 'web', detail: null })).toContain('Claude Code');
    expect(unanswered('Radar', { why: 'unread', detail: null })).toBe(
      'GritShip has not read this project yet, so no agent can answer.',
    );
    expect(unanswered('Radar', { why: 'later', detail: 'limit' })).toBe(
      'No AI could answer now: "limit". Send the message again later.',
    );
    expect(unanswered('Radar', { why: 'failed', detail: null })).toBe(
      'Radar could not answer. Send the message again.',
    );
  });
});

describe('what a message led to', () => {
  const not = (
    what: string,
    why: string,
    task: number | null = null,
    detail: string | null = null,
  ) => came({ did: 'not', what, task, why, detail } as Led, 'Radar', 'radar');

  it('says what was done, and names the task', () => {
    expect(came({ did: 'kept' }, 'Radar', 'radar')).toEqual({
      text: 'Kept as a direction for Radar',
      problem: false,
      task: null,
    });
    expect(came({ did: 'noted', task: 9 }, 'Helm', 'helm')).toEqual({
      text: 'Written under task 9 as your comment',
      problem: false,
      task: 9,
    });
    expect(came({ did: 'added', task: 22 }, 'Helm', 'helm')?.text).toBe('Added as task 22');
    expect(came({ did: 'began', task: 22 }, 'Forge', 'forge')?.text).toBe('Forge began on task 22');
  });

  it('is shown in another way for a run and for a button', () => {
    expect(came({ did: 'ran' }, 'Radar', 'radar')).toBeNull();
    expect(came({ did: 'asks', what: 'begin', task: 22 }, 'Forge', 'forge')).toBeNull();
    expect(asked({ did: 'asks', what: 'begin', task: 22 })).toBe('Have Forge begin on task 22');
    expect(asked({ did: 'asks', what: 'note', task: 22 })).toBe('Write it under task 22');
  });

  it('says why something was not done', () => {
    expect(not('keep', 'many', null, '10')).toEqual({
      text: 'Not kept: Radar has 10 directions, and takes no more. Remove one first.',
      problem: true,
      task: null,
    });
    expect(not('keep', 'long', null, '800')?.text).toBe(
      'Not kept: a direction has at most 800 letters.',
    );
    expect(not('run', 'busy')?.text).toBe(
      'No new run: Radar runs already. Send this again when that run has ended.',
    );
    expect(not('run', 'gone')?.text).toBe('Radar is not in the project any more, so no run began.');
    expect(not('note', 'gone', 31)?.text).toBe(
      'No task has the number 31, so nothing was written.',
    );
    expect(not('note', 'full', 9, '50')?.text).toBe(
      'Not written: task 9 has 50 comments, and it takes no more.',
    );
    expect(not('note', 'long', 9, '1200')?.text).toBe(
      'Not written: a comment has at most 1200 letters.',
    );
    expect(not('add', 'long', null, '1200')?.text).toBe(
      'Not added: a task takes at most 1200 letters.',
    );
    expect(not('add', 'failed', null, 'no room')?.text).toBe('Not added as a task: "no room".');
  });

  it('gives the reason of a run that did not begin in the words of its agent', () => {
    const run = (who: Partner, name: string, why: string, detail: string | null = null) =>
      came({ did: 'not', what: 'run', task: null, why, detail } as Led, name, who)?.text;

    expect(run('radar', 'Radar', 'full', '40')).toBe(
      'No run began. The board is full with 40 open tasks. Close some, and Radar can add more.',
    );
    expect(run('beacon', 'Beacon', 'full', '40')).toContain('and Beacon can add more.');
    expect(run({ id: 4, name: 'Docs' }, 'Docs', 'full', '40')).toContain('your agents can add');
    expect(run('signal', 'Signal', 'full', '10')).toMatch(/^No run began\. .*10 .*drafts/);
    expect(run('signal', 'Signal', 'day', '5')).toMatch(/^No run began\. .*tomorrow/);
    expect(run('signal', 'Signal', 'web')).toContain('Claude Code');
    // Radar has no limit for a day, so only the reason itself is said.
    expect(run('radar', 'Radar', 'day', '5')).toBe('No run began: "5".');
    expect(run('radar', 'Radar', 'failed', 'odd')).toBe('No run began: "odd".');
  });

  it('gives the reason of Forge in the words of Forge', () => {
    expect(not('begin', 'busy', 22, '14')?.text).toBe(
      'Forge did not begin on task 22. Forge works on task 14 of this project now. It does one task at a time.',
    );
    expect(not('begin', 'closed', 22)?.text).toBe(
      'Forge did not begin on task 22. This task is closed. Open it again, and Forge can work on it.',
    );
    expect(not('begin', 'ai', 22)?.text).toContain('No AI tool is ready.');
    // A reason that Forge does not give is still a failure.
    expect(not('begin', 'many', 22, 'odd')?.text).toBe(
      'Forge did not begin on task 22. That did not work: "odd". Try again.',
    );
  });
});

describe('what a run added', () => {
  const task = (id: number, more: object) =>
    ({ id, title: `Title ${id}`, priority: 'p2', by: 'claude', added: at(25), ...more }) as Task;
  const tasks = [
    task(1, {}),
    task(2, { agent: 'growth' }),
    task(3, { agent: { id: 4, name: 'Issue reader' } }),
    task(4, { agent: { id: 5, name: 'Other' } }),
    task(5, { by: 'you' }),
    task(6, { added: at(24) }),
  ];
  const ids = (who: Parameters<typeof added>[1]) => added(tasks, who, at(25)).map(({ id }) => id);

  it('is the tasks of its agent that carry the moment of its end', () => {
    expect(ids('radar')).toEqual([1]);
    expect(ids('beacon')).toEqual([2]);
    expect(ids({ id: 4, name: 'Issue reader' })).toEqual([3]);
    expect(ids('forge')).toEqual([]);
  });

  // The new pages come from a job of its own, which ends minutes after the check of the pages.
  it('is the new pages of Beacon too, which carry a moment of their own', () => {
    const all = [...tasks, task(7, { agent: 'growth', added: at(26) })];
    const of = (proposed?: string) => added(all, 'beacon', at(25), proposed).map(({ id }) => id);
    expect(of(at(26))).toEqual([2, 7]);
    expect(of()).toEqual([2]);
  });

  it('is the drafts of that moment for Signal', () => {
    const drafts = [
      { id: 1, added: at(25) },
      { id: 2, added: at(24) },
    ] as Draft[];
    expect(drafted(drafts, at(25)).map(({ id }) => id)).toEqual([1]);
  });

  it('names Beacon for Beacon content starts, approvals, and kind refusals', () => {
    expect(came({ did: 'began', task: 4, worker: 'beacon' }, 'Beacon', 'beacon')).toEqual({
      text: 'Beacon began on task 4',
      problem: false,
      task: 4,
    });
    expect(asked({ did: 'asks', what: 'begin', task: 4, worker: 'beacon' })).toBe(
      'Have Beacon begin on task 4',
    );
    expect(
      came(
        {
          did: 'not',
          what: 'begin',
          task: 4,
          worker: 'forge',
          why: 'kind',
          detail: null,
        },
        'Forge',
        'forge',
      ),
    ).toEqual({
      text: 'Forge did not begin on task 4. This is a content task. Beacon handles content tasks, not Forge.',
      problem: true,
      task: 4,
    });
  });
});
