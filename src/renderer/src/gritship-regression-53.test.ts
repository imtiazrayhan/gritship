import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { Task } from '../../shared/board';
import type { Screen } from './desk';
import { TaskScreen } from './TaskScreen';

it('disables both ways to close a task while Forge runs its checks', () => {
  const task: Task = {
    id: 9,
    key: 'title',
    title: 'Give the page a title',
    priority: 'p1',
    auto: true,
    why: 'The tab shows "Untitled".',
    evidence: 'Line 4 is empty.',
    todo: 'Write a title.',
    done: 'The page has a title.',
    added: '2020-03-01T10:00:00',
    by: 'claude',
  };
  const screen = {
    desk: { project: { name: 'thing', repo: 'https://github.com/o/thing', site: null }, acts: {} },
    state: {
      facts: {
        board: { tasks: [task], last: null, limits: { open: 40, run: 5 } },
        helm: { on: true, waits: [] },
        forge: { task: 9, step: 'checks' },
        beacon: null,
        agents: null,
        release: null,
      },
      doing: {},
      said: {},
    },
    ai: { models: {} },
  } as unknown as Screen;
  const html = renderToStaticMarkup(createElement(TaskScreen, { ...screen, id: 9 }));
  const buttons = html.matchAll(/<button[^>]* disabled[^>]*>(Done|Not wanted)<\/button>/g);
  expect(Array.from(buttons, (match) => match[1])).toEqual(['Done', 'Not wanted']);
});
