// The list of the chats as text without a window, by the clock of a Friday.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiState } from '../../shared/ai';
import { ChatsScreen } from './ChatsScreen';
import type { Desk, State } from './desk';

/** A moment by the clock of this Mac, in December 2026. The 25th is a Friday. */
const at = (day: number, clock = '12:00') =>
  new Date(2026, 11, day, ...(clock.split(':').map(Number) as [number, number])).toISOString();
beforeEach(() => vi.useFakeTimers({ now: new Date(at(25, '13:41')) }));
afterEach(() => vi.useRealTimers());

const limits = { message: 2000, messages: 100 };
const list = [
  {
    id: 7,
    who: 'radar',
    answering: false,
    messages: [
      { by: 'you', at: at(25, '13:02'), text: 'Look at the\nsign-up <form>' },
      { by: 'agent', at: at(25, '13:06'), text: 'I started a run.', led: { did: 'ran' } },
    ],
  },
  {
    id: 3,
    who: { id: 2, name: 'Issue reader' },
    answering: false,
    messages: [{ by: 'you', at: at(24, '09:00'), text: 'What is open?' }],
  },
];
const drawn = (chats: object | null = { chats: list, directions: [], readable: true, limits }) =>
  renderToStaticMarkup(
    <ChatsScreen
      desk={{ project: { name: 'thing' } } as Desk}
      state={{ facts: { chats }, doing: {}, said: {}, posted: {} } as unknown as State}
      ai={{} as AiState}
    />,
  );
const words = (html: string) => html.split(/<[^>]*>/).filter(Boolean);

describe('ChatsScreen', () => {
  it('labels a team conversation and credits the newest reply to its speaker', () => {
    const chat = {
      ...list[0],
      who: 'team',
      messages: [
        ...list[0]!.messages.slice(0, 1),
        { by: 'agent', who: 'forge', text: 'Found it.', at: at(25) },
      ],
    };
    const html = drawn({ chats: [chat], directions: [], readable: true, limits });
    expect(html).toContain('Team Chat');
    expect(html).toContain('href="#/p/thing/chats?agent=radar"');
    expect(html).toContain('Forge: Found it.');
    expect(html).toContain('href="#/p/thing/chats/7"');
  });

  it('lists every chat as its first message, with its agent and its newest words, and opens it', () => {
    const rows = [...drawn().matchAll(/<li>(.*?)<\/li>/g)].map(([, row = '']) => [
      /href="([^"]*)"/.exec(row)?.[1],
      ...words(row).filter((text) => text !== '›'),
    ]);
    expect(rows).toEqual([
      [
        '#/p/thing/chats/7',
        'Look at the sign-up &lt;form&gt;',
        'Radar: I started a run.',
        'Radar',
        '13:06',
      ],
      ['#/p/thing/chats/3', 'What is open?', 'You: What is open?', 'Issue reader', 'Yesterday'],
    ]);
  });

  it('has a composer for a new chat, one filled button and one title', () => {
    const html = drawn();
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html.match(/button primary/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Message to Team Chat"');
    expect(html).toContain('Plan a feature');
  });

  it('says where a chat begins while there is none', () => {
    expect(drawn({ chats: [], directions: [], readable: true, limits })).toContain(
      'Your conversations will appear here.',
    );
  });

  it('says so when the file of the chats cannot be read, and lists nothing', () => {
    const html = drawn({ chats: [], directions: [], readable: false, limits });
    expect(html).toContain('The file chat.json in the folder of this project cannot be read');
    expect(html).not.toContain('No chat yet');
  });

  it('shows the title alone until the app said what chats there are', () => {
    const html = drawn(null);
    expect(html).toContain('>Ask</h1>');
    expect(html).not.toContain('<section');
  });
});
