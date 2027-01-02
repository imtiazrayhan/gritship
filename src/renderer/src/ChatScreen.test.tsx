// One chat as text without a window, by the clock of a Friday.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiState } from '../../shared/ai';
import { ChatScreen } from './ChatScreen';
import type { Desk, State } from './desk';

/** A moment by the clock of this Mac, in December 2026. The 25th is a Friday. */
const at = (day: number, clock = '12:00') =>
  new Date(2026, 11, day, ...(clock.split(':').map(Number) as [number, number])).toISOString();
beforeEach(() => vi.useFakeTimers({ now: new Date(at(25, '13:41')) }));
afterEach(() => vi.useRealTimers());

const limits = { message: 2000, messages: 100 };
const you = (clock: string, text: string) => ({ by: 'you', at: at(25, clock), text });
const agent = (clock: string, text: string, more: object = {}) => ({
  by: 'agent',
  at: at(25, clock),
  text,
  ...more,
});
const chat = (messages: object[], more: object = {}) => ({
  id: 7,
  who: 'radar',
  answering: false,
  messages,
  ...more,
});
const task = (id: number, more: object = {}) => ({
  id,
  title: `Title ${id}`,
  priority: 'p2',
  by: 'claude',
  added: at(1),
  ...more,
});
const drawn = (one: object | null, known: object = {}, more: object = {}, id = 7) =>
  renderToStaticMarkup(
    <ChatScreen
      desk={{ project: { name: 'thing' }, acts: {} } as Desk}
      state={
        {
          facts: {
            board: { tasks: [task(9), task(22)] },
            forge: { task: null, step: null },
            signal: { drafts: [] },
            chats: one && { chats: [one], directions: [], readable: true, limits },
            ...known,
          },
          doing: {},
          said: {},
          posted: {},
          ...more,
        } as unknown as State
      }
      ai={{} as AiState}
      id={id}
    />,
  );
const words = (html: string) => html.split(/<[^>]*>/).filter(Boolean);
/** What stands under the answers: each line that says what a message led to. */
const came = (html: string) =>
  [...html.matchAll(/<div class="came[^"]*">(.*?)<\/div>/g)].map(([, line = '']) =>
    words(line).join(' | '),
  );
const led = (what: object, who: unknown = 'radar', known: object = {}) =>
  drawn(chat([you('13:02', 'Do it'), agent('13:03', 'Yes.', { led: what })], { who }), known);

describe('ChatScreen', () => {
  it('credits the speakers, their actions and their directions in a shared conversation', () => {
    const team = chat(
      [
        you('13:02', 'Any news?'),
        agent('13:03', 'Checking.', { who: 'signal', led: { did: 'ran', cut: true } }),
        agent('13:04', 'Read the guide.', { who: { id: 2, name: 'Docs' } }),
      ],
      { who: 'team' },
    );
    const directions = [
      { id: 1, who: 'all', text: 'Keep it short.', at: at(24) },
      { id: 2, who: 2, text: 'Cite the docs.', at: at(24) },
      { id: 3, who: 'forge', text: 'Check the build.', at: at(24) },
    ];
    const html = drawn(team, { chats: { chats: [team], directions, readable: true, limits } });
    expect(html).toContain('Team Chat</h1>');
    expect(html).toContain('href="#/p/thing/agents/signal">Show Signal</a>');
    expect(html).toContain('For Docs, ');
    expect(html).toContain('For all agents, ');
    expect(html).not.toContain('Check the build.');
    expect(html).toContain('aria-label="Message to Team Chat"');
  });

  it('is called by its agent, says when it began, and leads back to the chats', () => {
    const html = drawn(chat([you('13:02', 'How?')]));
    expect(html).toContain('<a class="back" href="#/p/thing/chats">');
    expect(html).toContain(
      '<h1 tabindex="-1"><span class="dot radar" aria-hidden="true"></span>Chat with Radar</h1><p>Started today at 13:02</p>',
    );
    expect(html.match(/<h1/g)).toHaveLength(1);
  });

  it('shows what was said, the oldest first, each answer in its paragraphs', () => {
    const html = drawn(chat([you('13:02', 'How?'), agent('13:03', 'So.\n\nAnd <so>.')]));
    expect(words(/<ol class="talk">.*?<\/ol>/.exec(html)?.[0] ?? '')).toEqual([
      ...['You', '13:02', 'How?'],
      ...['Radar', '13:03', 'So.', 'And &lt;so&gt;.'],
    ]);
  });

  it('has the field for the next message at its foot, with the one filled button', () => {
    const html = drawn(chat([you('13:02', 'How?')]));
    expect(html).toMatch(
      /<\/div><form class="dock" aria-label="Message to Radar"><div class="bar"><textarea rows="1" aria-label="Message to Radar"/,
    );
    expect(html.match(/button primary/g)).toHaveLength(1);
    expect(html).not.toContain('New chat');
  });

  it('says why the agent did not answer, in place of an answer', () => {
    const failed = agent('13:03', '', { failed: { why: 'later', detail: 'limit' } });
    expect(drawn(chat([you('13:02', 'How?'), failed]))).toContain(
      '<p class="problem">No AI could answer now: &quot;limit&quot;. Send the message again later.</p>',
    );
  });

  describe('what a message led to', () => {
    const proposal = {
      id: 'latest',
      title: 'Weekly exports',
      why: 'Share the last week without sharing an account.',
      scope: 'Only the previous week.',
      acceptance: 'The file matches all seven days.',
      tasks: [
        {
          title: 'Export CSV',
          priority: 'p2',
          kind: 'code',
          todo: 'Add a button.',
          done: 'The CSV has seven rows.',
        },
        {
          title: 'Explain CSV',
          priority: 'p3',
          kind: 'content',
          todo: 'Write a guide.',
          done: 'It names the button.',
        },
      ],
    };
    const planned = chat(
      [
        you('13:02', 'Plan exports.'),
        agent('13:03', 'Here.', { proposal: { ...proposal, id: 'first' } }),
        you('13:04', 'One week only.'),
        agent('13:05', 'Revised.', { proposal }),
      ],
      { who: 'helm', planning: true },
    );

    it('offers feature planning only with Helm, and reviews only the newest draft', () => {
      expect(drawn(chat([you('13:00', 'How?')], { who: 'helm' }))).toContain('Plan a feature');
      expect(drawn(chat([you('13:00', 'How?')]))).not.toContain('Plan a feature');
      const html = drawn(planned);
      expect(html).toContain('Feature planning');
      expect(html).toContain('Earlier draft');
      expect(html).toContain('Review proposal · 2 tasks');
      expect(html.match(/Approve and add 2 tasks/g)).toHaveLength(1);
      expect(html).toContain('>Decline</button>');
      for (const detail of [
        proposal.scope,
        proposal.why,
        proposal.acceptance,
        ...proposal.tasks.flatMap((step) => [step.title, step.todo, step.done]),
      ]) {
        expect(html).toContain(detail);
      }
      expect(drawn({ ...planned, answering: true })).toContain(
        'disabled="">Approve and add 2 tasks',
      );
    });

    it('offers review of the latest Helm proposal in Team Chat', () => {
      const html = drawn({
        ...planned,
        who: 'team',
        messages: planned.messages.map((m) => ({ ...m, who: 'helm' })),
      });
      expect(html).toContain('Review proposal · 2 tasks');
      expect(html).toContain('Feature planning');
    });

    it('links approved work, and leaves no decision buttons after either choice', () => {
      const decided = (tasks: number[]) =>
        drawn(planned, { board: { tasks: [], features: [{ id: 'latest', tasks }] } });
      const approved = decided([9, 22]);
      expect(approved).toContain('Approved');
      expect(approved).toContain('href="#/p/thing/tasks/9"');
      expect(approved).toContain('href="#/p/thing/tasks/22"');
      expect(approved).not.toContain('Approve and add');
      expect(decided([])).toContain('Declined');
      expect(decided([])).not.toContain('Approve and add');
    });

    it('says what was done, with the way to the task', () => {
      expect(came(led({ did: 'kept' }))).toEqual(['Kept as a direction for Radar']);
      expect(came(led({ did: 'noted', task: 9 }))).toEqual([
        'Written under task 9 as your comment | Show task 9',
      ]);
      expect(led({ did: 'added', task: 22 })).toContain(
        '<a href="#/p/thing/tasks/22">Show task 22</a>',
      );
      // A task that is gone has no screen to show.
      expect(came(led({ did: 'added', task: 31 }))).toEqual(['Added as task 31']);
    });

    it('says that Forge works while it does, and only that it began after that', () => {
      const began = { did: 'began', task: 22 };
      expect(came(led(began, 'forge', { forge: { task: 22, step: 'code' } }))).toEqual([
        'Working | Forge began on task 22 | Show task 22',
      ]);
      expect(came(led(began, 'forge'))).toEqual(['Forge began on task 22 | Show task 22']);
    });

    it('links each draft that a run of Signal wrote to the view that has it', () => {
      const draft = (id: number, as?: string) => ({
        ...{ id, subject: `Subject ${id}`, site: 'a.example', added: at(25, '13:20') },
        ...(as && { closed: { at: at(25, '13:30'), as } }),
      });
      const html = led({ did: 'ran', ended: at(25, '13:20') }, 'signal', {
        signal: { drafts: [draft(1), draft(2, 'sent'), draft(3, 'dismissed')] },
      });
      const links = [...html.matchAll(/href="([^"]*drafts[^"]*)"/g)].map(([, to]) => to);
      expect(links.sort()).toEqual([
        '#/p/thing/drafts/1',
        '#/p/thing/drafts/2?tab=sent',
        '#/p/thing/drafts/3?tab=dismissed',
      ]);
    });

    it('says that a run goes on, and then lists what it added', () => {
      expect(came(led({ did: 'ran' }))).toEqual(['Working | Radar runs now']);
      const tasks = [
        task(9),
        task(30, { added: at(25, '13:09') }),
        task(31, { added: at(25, '13:09') }),
      ];
      const html = led({ did: 'ran', ended: at(25, '13:09') }, 'radar', { board: { tasks } });
      expect(
        [...html.matchAll(/<a class="line" href="([^"]*)">(.*?)<\/a>/g)].map(
          ([, href, row = '']) => [href, ...words(row).filter((text) => text !== '›')],
        ),
      ).toEqual([
        ['#/p/thing/tasks/30', 'Title 30', 'Task 30, p2'],
        ['#/p/thing/tasks/31', 'Title 31', 'Task 31, p2'],
      ]);
    });

    it('says that a run was cut off when GritShip was closed, and leads to the agent', () => {
      const html = led({ did: 'ran', cut: true });
      expect(came(html)).toEqual([
        'The run of Radar was cut off. GritShip may have been closed meanwhile. | Show Radar',
      ]);
      expect(html).toContain('<a href="#/p/thing/agents/radar">Show Radar</a>');
    });

    it('lists the new pages that a run of Beacon proposed after its check', () => {
      const tasks = [task(30, { agent: 'growth', added: at(25, '13:12') })];
      const ran = { did: 'ran', ended: at(25, '13:09'), proposed: at(25, '13:12') };
      const html = led(ran, 'beacon', { board: { tasks } });
      expect(html).toContain('<a class="line" href="#/p/thing/tasks/30">');
      expect(html).not.toContain('added nothing');
    });

    it('lists the drafts that a run of Signal added', () => {
      const drafts = [
        { id: 3, subject: 'A word on <x>', site: 'one.example', added: at(25, '13:09') },
        { id: 2, subject: 'Older', site: 'two.example', added: at(24) },
      ];
      const html = led({ did: 'ran', ended: at(25, '13:09') }, 'signal', { signal: { drafts } });
      expect(html).toContain('<a class="line" href="#/p/thing/drafts/3">');
      expect(html).toContain('Draft for one.example');
      expect(html).not.toContain('Older');
    });

    it('says that a run added nothing, and leads to the agent that says why', () => {
      const html = led({ did: 'ran', ended: at(25, '13:09') }, { id: 2, name: 'Issue reader' });
      expect(came(html)).toEqual([
        'The run of Issue reader ended, and added nothing | Show Issue reader',
      ]);
      expect(html).toContain('<a href="#/p/thing/agents/2">Show Issue reader</a>');
    });

    it('names the action and its scope before doing anything', () => {
      expect(led({ did: 'suggested', what: 'keep for all' })).toContain(
        'Remember for this project',
      );
      expect(led({ did: 'suggested', what: 'keep' })).toContain('Remember for Radar');
      expect(led({ did: 'suggested', what: 'run' })).toContain('Start Radar');
      const task = led({ did: 'suggested', what: 'task' });
      expect(task).toContain('Add task to Work');
      expect(task).toContain('Dismiss');
    });

    it('has one button for what waits for the user, beside the task that it is about', () => {
      const html = led({ did: 'asks', what: 'begin', task: 22 }, 'forge');
      expect(html).toContain(
        '<button type="button" class="button">Have Forge begin on task 22</button><a href="#/p/thing/tasks/22">Read task 22</a>',
      );
      expect(led({ did: 'asks', what: 'note', task: 9 })).toContain(
        '>Write it under task 9</button>',
      );
    });

    it('says why something was not done, as a problem', () => {
      const html = led({ did: 'not', what: 'run', task: null, why: 'busy', detail: null });
      expect(html).toContain('<div class="came problem">');
      expect(came(html)).toEqual([
        'No new run: Radar runs already. Send this again when that run has ended.',
      ]);
    });
  });

  describe('the directions of its agent', () => {
    const directions = [
      { id: 1, who: 'radar', at: at(25, '13:03'), text: 'Never propose a <redesign>.' },
      { id: 2, who: 'beacon', at: at(25, '13:04'), text: 'Write for founders.' },
      { id: 3, who: 2, at: at(24, '10:00'), text: 'Read the issues first.' },
    ];
    const beside = (who: unknown, kept: object[] | null = directions) =>
      /<h2[^>]*>Directions for .*?<\/section>/.exec(
        drawn(chat([you('13:02', 'How?')], { who }), {
          chats: {
            chats: [chat([you('13:02', 'How?')], { who })],
            directions: kept,
            readable: true,
            limits,
          },
        }),
      )?.[0] ?? '';

    it('stand beside the chat, each with the button that takes it away', () => {
      expect(words(beside('radar'))).toEqual([
        'Directions for Radar',
        'Never propose a &lt;redesign&gt;.',
        '13:03',
        'Remove',
      ]);
      expect(beside('radar')).toContain(
        'aria-label="Remove the direction: Never propose a &lt;redesign&gt;."',
      );
      expect(words(beside({ id: 2, name: 'Issue reader' }))).toEqual([
        'Directions for Issue reader',
        'Read the issues first.',
        '24 December 2026 at 10:00',
        'Remove',
      ]);
    });

    it('say how one is given while there is none', () => {
      expect(words(beside('forge'))).toEqual([
        'Directions for Forge',
        'None. Tell Forge in a chat how to work from now on, and it is kept here.',
      ]);
    });

    it('are not said to be none when their file cannot be read', () => {
      expect(words(beside('radar', null))).toEqual([
        'Directions for Radar',
        'The file directions.json in the folder of this project cannot be read, so the agents work without your directions. Correct the file or move it away.',
      ]);
    });

    it('are not linked to from here, where they stand', () => {
      expect(led({ did: 'kept' })).not.toContain('Show directions');
    });
  });

  it('shows a title alone until the app said what chats there are', () => {
    const html = drawn(null);
    expect(html).toContain('>Chat 7</h1>');
    expect(html).not.toContain('<form');
  });
});
