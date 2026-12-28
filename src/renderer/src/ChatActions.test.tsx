import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatScreen } from './ChatScreen';
import { ChatsScreen } from './ChatsScreen';
import type { Screen } from './desk';
import * as page from './pressFixture';

vi.mock('react', async (real) => (await import('./pressFixture')).holding(await real()));
vi.mock('react/jsx-dev-runtime', async (real) =>
  (await import('./pressFixture')).keeping(await real()),
);
beforeEach(page.reset);
afterEach(() => vi.unstubAllGlobals());

const answer = 'The checkout change in PR #57 fixed task 8. See Chat 4.';
const chat = {
  id: 4,
  who: 'team',
  answering: false,
  messages: [
    { by: 'you', at: '2026-12-26T08:00:00Z', text: 'Which fix?' },
    { by: 'agent', who: 'forge', at: '2026-12-26T08:00:01Z', text: answer },
    { by: 'you', at: '2026-12-26T08:00:02Z', text: 'Thank you.' },
  ],
};
const screen = {
  desk: { project: { name: 'demo', repo: 'https://github.com/owner/demo' } },
  state: {
    facts: {
      chats: {
        readable: true,
        chats: [chat],
        directions: [],
        limits: { messages: 100, message: 2000 },
      },
      board: { tasks: [{ id: 8 }] },
    },
    doing: {},
    said: {},
  },
} as unknown as Screen;

it('finds a middle message by words or speaker and links to its position without exposing the search', async () => {
  const list = () => page.drawn(<ChatsScreen {...screen} />);
  const search = (value: string) => page.does(page.part('input'), 'onChange', value);
  expect(list()).toContain('Search messages and agents');
  await search('CHECKOUT');
  expect(list()).toContain('<mark>checkout</mark>');
  expect(list()).toContain('href="#/p/demo/chats/4?message=2"');
  expect(list()).toContain('1 matching message');
  await search('forge');
  expect(list()).toContain('PR #57');
  await search('absent');
  expect(list()).toContain('Clear search');
  await page.press('Clear search');
  expect(list()).toContain('You: Thank you.');
});

it('marks the selected message and keeps copy and PR links scoped to this reply and this project', async () => {
  const writeText = vi.fn(async () => {});
  const open = vi.fn(async () => true);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  vi.stubGlobal('window', { gritship: { sentinel: { page: open } } });
  const draw = () => page.drawn(<ChatScreen {...screen} id={4} message={2} />);
  const html = draw();
  expect(html).toContain('Message 2 of 3');
  expect(html).toContain('class="chat-match"');
  expect(html).toContain('Jump to latest');
  expect(html).toContain('href="#/p/demo/tasks/8"');
  expect(html).toContain('href="#/p/demo/chats/4"');
  await page.press('PR #57');
  expect(open).toHaveBeenCalledExactlyOnceWith('demo', 57);
  await page.does(
    page.part('button', (p) => p['aria-label'] === 'Copy reply'),
    'onClick',
  );
  expect(writeText).toHaveBeenCalledExactlyOnceWith(answer);
  expect(draw()).toContain('aria-label="Copied"');
});
