import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Project } from '../../shared/project';
import { buildCommands, CommandPalette, filterCommands } from './CommandPalette';

const alpha: Project = {
  name: 'alpha',
  folder: '~/alpha',
  repo: 'https://github.com/o/alpha',
  site: null,
};
const beta: Project = {
  name: 'beta',
  folder: '~/beta',
  repo: null,
  site: 'https://beta.example/',
};

const drawn = () =>
  renderToStaticMarkup(
    <CommandPalette open={true} projects={[alpha, beta]} activeProject={alpha} close={() => {}} />,
  );

describe('CommandPalette', () => {
  it('uses the navigation names and still finds the review queue by its old name', () => {
    const items = buildCommands([alpha], alpha);
    expect(filterCommands(items, 'Studio').find((item) => item.id === 'studio')?.label).toBe(
      'Review queue',
    );
    expect(filterCommands(items, 'Harbor').find((item) => item.id === 'overview')?.label).toBe(
      'Today',
    );
    expect(drawn()).not.toMatch(/Harbor|Studio/);
    expect(items.find((item) => item.id === 'screens')?.label).toBe('All screens');
  });

  it('builds project screens, agents, project switches, and global destinations', () => {
    const items = buildCommands([alpha, beta], alpha);
    expect(items.map((i) => i.id)).toEqual(
      expect.arrayContaining([
        'overview',
        'studio',
        'screens',
        'team',
        'pulse',
        'tasks',
        'new-task',
        'changes',
        'pulls',
        'drafts',
        'activity',
        'agent-helm',
        'agent-forge',
        'project-beta',
        'projects',
        'tools',
        'preferences',
      ]),
    );
    expect(filterCommands(items, 'sentinel').map((i) => i.id)).toContain('pulls');
    expect(buildCommands([alpha, beta], beta).map((i) => i.id)).not.toContain('pulls');
    expect(buildCommands([alpha, beta], beta).map((i) => i.id)).not.toContain('changes');
  });

  it('filters commands by label and subtitle', () => {
    const items = buildCommands([alpha, beta], alpha);
    expect(filterCommands(items, 'forge').map((i) => i.id)).toContain('agent-forge');
    expect(filterCommands(items, 'beta').map((i) => i.id)).toEqual(['project-beta']);
    expect(filterCommands(items, 'nonexistent')).toEqual([]);
  });

  const inside = {
    tasks: [
      { id: 1, title: 'Old login work', closed: { at: '2026-12-20T09:00:00.000Z', as: 'done' } },
      { id: 12, title: 'Make the login faster' },
      { id: 112, title: 'Settings of the footer' },
      { id: 2, title: 'Login fails on phones' },
    ],
    agents: [{ id: 7, name: 'Issue reader' }],
  } as const;
  const found = (query: string) =>
    filterCommands(buildCommands([alpha, beta], alpha, inside), query);

  it('finds a task and an agent of the user, and lists no task before something is typed', () => {
    expect(found('').map((i) => i.id)).toContain('agent-7');
    expect(found('').filter((i) => i.id.startsWith('task-'))).toEqual([]);
    expect(found('reader')).toEqual([
      { id: 'agent-7', label: 'Issue reader', sub: 'alpha', href: '#/p/alpha/agents/7' },
    ]);
    expect(found('phones login').map((i) => [i.label, i.sub, i.href])).toEqual([
      ['Login fails on phones', 'Task 2', '#/p/alpha/tasks/2'],
    ]);
    expect(found('old').map((i) => i.sub)).toEqual(['Task 1, closed']);
  });

  it('puts what the user most likely means first, because Enter opens that', () => {
    // A title that begins with the word, then one that has it, and the closed one last.
    expect(found('login').map((i) => i.id)).toEqual(['task-2', 'task-12', 'task-1']);
    // The task of a number, and not the first one that has the number somewhere.
    for (const query of ['12', '#12', 'task 12', 'Task #12']) {
      expect(found(query).map((i) => i.id)).toEqual(['task-12', 'task-112']);
    }
    // The title of a task does not stand in the way to a screen.
    expect(found('settings').map((i) => i.id)).toEqual(['settings', 'task-112']);
    expect(found('tasks')[0]?.id).toBe('tasks');
  });

  it('renders nothing when closed and renders searchable command list when open', () => {
    expect(
      renderToStaticMarkup(
        <CommandPalette open={false} projects={[alpha]} activeProject={alpha} close={() => {}} />,
      ),
    ).toBe('');

    const html = drawn();
    expect(html).toContain('aria-label="Command palette"');
    expect(html).toContain('Add new task');
    expect(html).toContain('Switch project: beta');
    expect(html).toContain('⌘N');
  });

  // The field keeps the focus, and names the row that Enter opens.
  it('is a field with a list of choices, and no choice holds a button', () => {
    const html = drawn();
    const field = /<input[^>]*>/.exec(html)?.[0] ?? '';
    const [, controls] = /aria-controls="([^"]*)"/.exec(field) ?? [];
    const [, active] = /aria-activedescendant="([^"]*)"/.exec(field) ?? [];
    const choices = [...html.matchAll(/<li id="([^"]*)" role="option" aria-selected="([^"]*)"/g)];

    expect(field).toContain('role="combobox" aria-expanded="true"');
    expect(html).toMatch(new RegExp(`<ul id="${controls}"[^>]* role="listbox" aria-label="[^"]+"`));
    expect(choices).toHaveLength(buildCommands([alpha, beta], alpha).length);
    expect(choices.filter(([, , on]) => on === 'true').map(([, id]) => id)).toEqual([active]);
    expect(html).not.toContain('<button');
  });
});
