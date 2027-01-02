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
  it('starts with a title and keeps optional details and priority out of the way', () => {
    const html = drawn();
    expect(html).toContain('placeholder="');
    expect(html).toMatch(
      /id="own-title".*<details[^>]*><summary>.*id="own-todo".*id="own-priority".*<\/details>/,
    );
    expect(html).not.toContain('name="timing"');
  });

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

  it('offers ready and immediate start options when the project has a repo', () => {
    const html = renderToStaticMarkup(
      <NewTaskScreen
        {...({
          desk: { project: { name: 'thing', repo: 'https://github.com/o/thing' } },
          state: { facts: {}, doing: {}, said: {} },
        } as unknown as Screen)}
      />,
    );
    expect(html).toContain('Code (Forge)');
    expect(html).toContain('Content (Beacon)');
    expect(html).toContain('Forge can do this alone');
    expect(html).toContain('Run this task once');
  });
});

describe('add', () => {
  const own = { title: 'Fix it', todo: '', priority: 'p1' } as const;
  const desk = (
    addTask: Desk['acts']['addTask'],
    forge = vi.fn(),
    editTask = vi.fn(async () => true),
    repo: string | null = null,
    beaconWork = vi.fn(),
  ) =>
    ({
      project: { name: 'my shop', repo },
      acts: { addTask, forge, beaconWork, editTask },
    }) as unknown as Desk;

  beforeEach(() => vi.stubGlobal('location', { hash: '#/p/my%20shop/tasks/new' }));
  afterEach(() => vi.unstubAllGlobals());

  it('opens the task that was added', async () => {
    const asked = vi.fn(async () => 22);
    await add(desk(asked), own);
    expect(asked).toHaveBeenCalledWith(own);
    expect(location.hash).toBe('#/p/my%20shop/tasks/22');
  });

  it('can request just one run without marking the task ready for automatic starts', async () => {
    const forge = vi.fn(),
      editTask = vi.fn();
    await add(
      desk(
        vi.fn(async () => 22),
        forge,
        editTask,
        'https://github.com/o/shop',
      ),
      own,
      { startForge: true },
    );
    expect(forge).toHaveBeenCalledWith(22, 'code', 'local');
    expect(editTask).not.toHaveBeenCalled();
  });

  it('marks Forge-ready and starts Forge immediately when requested on a repo project', async () => {
    const asked = vi.fn(async () => 22);
    const forge = vi.fn();
    const beaconWork = vi.fn();
    const editTask = vi.fn(async () => true);
    await add(desk(asked, forge, editTask, 'https://github.com/o/shop', beaconWork), own, {
      auto: true,
      startForge: true,
    });
    expect(editTask).toHaveBeenCalledWith(22, { auto: true });
    expect(forge).toHaveBeenCalledTimes(1);
    expect(forge).toHaveBeenCalledWith(22, 'code');
    expect(beaconWork).not.toHaveBeenCalled();
    expect(location.hash).toBe('#/p/my%20shop/tasks/22');
  });

  it('starts Beacon immediately when adding a content task on a repo project', async () => {
    const asked = vi.fn(async () => 23);
    const forge = vi.fn();
    const beaconWork = vi.fn();
    const editTask = vi.fn(async () => true);
    await add(
      desk(asked, forge, editTask, 'https://github.com/o/shop', beaconWork),
      { ...own, kind: 'content' },
      { auto: true, startForge: true },
    );
    expect(editTask).toHaveBeenCalledWith(23, { auto: true });
    expect(beaconWork).toHaveBeenCalledTimes(1);
    expect(beaconWork).toHaveBeenCalledWith(23);
    expect(forge).not.toHaveBeenCalled();
  });

  it.each(['code', 'content'] as const)(
    'opens the new %s task without starting either worker when the ready state was not saved',
    async (kind) => {
      const asked = vi.fn(async () => 22);
      const forge = vi.fn();
      const beaconWork = vi.fn();
      const editTask = vi.fn(async () => false);
      const added = await add(
        desk(asked, forge, editTask, 'https://github.com/o/shop', beaconWork),
        { ...own, kind },
        { auto: true, startForge: true },
      );
      expect(editTask).toHaveBeenCalledWith(22, { auto: true });
      expect(forge).not.toHaveBeenCalled();
      expect(beaconWork).not.toHaveBeenCalled();
      expect(added).toBe(true);
      expect(location.hash).toBe('#/p/my%20shop/tasks/22');
    },
  );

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
