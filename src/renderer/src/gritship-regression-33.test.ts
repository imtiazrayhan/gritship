import { afterEach, expect, it, vi } from 'vitest';
import type { Bridge } from '../../shared/bridge';
import { openDesk } from './desk';
import { add } from './NewTaskScreen';

afterEach(() => vi.unstubAllGlobals());

it('keeps the ready-state save error when the new task opens', async () => {
  vi.stubGlobal('location', { hash: '#/p/thing/tasks/new' });
  const project = {
    name: 'thing',
    folder: '~/thing',
    repo: 'https://github.com/o/thing',
    site: null,
  };
  const own = { title: 'Fix it', todo: '', priority: 'p1' } as const;
  const board = { tasks: [{ ...own, id: 22, by: 'you' }] };
  const desk = openDesk(project, {
    board: {
      add: async () => ({ ok: true, board }),
      edit: async () => ({ ok: false, why: 'failed', detail: 'Could not save the board' }),
    },
    forge: {
      work: async () => ({ ok: true, board }),
      known: async () => ({ task: null, step: null }),
    },
  } as unknown as Omit<Bridge, 'ai'>);

  await add(desk, own, { auto: true, startForge: true });
  desk.leave({ on: 'new-task' });

  expect(desk.now().said.task?.text).toContain('Could not save the board');
});
