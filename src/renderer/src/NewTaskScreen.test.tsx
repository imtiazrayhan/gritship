// The form for a task of the user, as text without a window, and what follows when it was sent.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Desk, Screen } from './desk';
import { add, NewTaskScreen } from './NewTaskScreen';

const drawn = (more: object = {}) =>
  renderToStaticMarkup(
    <NewTaskScreen
      {...({
        desk: { project: { name: 'thing' } },
        state: { facts: {}, doing: {}, said: {}, ...more },
      } as unknown as Screen)}
    />,
  );

describe('the form for a new task', () => {
  it('asks for the title, for more about it and for the priority', () => {
    const html = drawn();
    const labels = [...html.matchAll(/<label for="([^"]*)">([^<]*)</g)];

    expect(labels.map(([, , text]) => text)).toEqual([
      'What is to be done',
      'More about it, if you like',
      'Priority',
    ]);
    for (const [, id] of labels) expect(html).toContain(`id="${id}"`);
    expect(html).toContain('maxLength="120"');
    expect(html).toContain('maxLength="1200"');
    expect(html).toContain('<option value="p2" selected="">Improvement</option>');
    expect(html).toContain('href="#/p/thing/tasks"');
  });

  it('is not sent without a title', () => {
    expect(drawn()).toMatch(/<button type="submit"[^>]*disabled=""[^>]*>Add the task</);
  });

  it('says why the task was not added', () => {
    const said = { task: { at: null, text: 'Write a few words first.' } };
    expect(drawn({ said })).toContain('<p class="note problem">Write a few words first.</p>');
  });
});

describe('add', () => {
  const own = { title: 'Fix it', todo: '', priority: 'p1' } as const;
  const desk = (addTask: Desk['acts']['addTask']) =>
    ({ project: { name: 'my shop' }, acts: { addTask } }) as unknown as Desk;

  beforeEach(() => vi.stubGlobal('location', { hash: '#/p/my%20shop/tasks/new' }));
  afterEach(() => vi.unstubAllGlobals());

  it('opens the task that was added', async () => {
    const asked = vi.fn(async () => 22);
    await add(desk(asked), own);
    expect(asked).toHaveBeenCalledWith(own);
    expect(location.hash).toBe('#/p/my%20shop/tasks/22');
  });

  it('stays on the form when the task was not added', async () => {
    await add(
      desk(async () => null),
      own,
    );
    expect(location.hash).toBe('#/p/my%20shop/tasks/new');
  });

  it('does not take the user away from another screen', async () => {
    const left = async () => {
      location.hash = '#/p/my%20shop/drafts';
      return 22;
    };
    await add(desk(left), own);
    expect(location.hash).toBe('#/p/my%20shop/drafts');
  });
});
