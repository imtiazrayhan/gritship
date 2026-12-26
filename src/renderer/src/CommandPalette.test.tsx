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

describe('CommandPalette', () => {
  it('builds project screens, agents, project switches, and global destinations', () => {
    const items = buildCommands([alpha, beta], alpha);
    expect(items.map((i) => i.id)).toEqual(
      expect.arrayContaining([
        'overview',
        'tasks',
        'new-task',
        'changes',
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
    // Website-only active project omits Changes.
    expect(buildCommands([alpha, beta], beta).map((i) => i.id)).not.toContain('changes');
  });

  it('filters commands by label and subtitle', () => {
    const items = buildCommands([alpha, beta], alpha);
    expect(filterCommands(items, 'forge').map((i) => i.id)).toContain('agent-forge');
    expect(filterCommands(items, 'beta').map((i) => i.id)).toEqual(['project-beta']);
    expect(filterCommands(items, 'nonexistent')).toEqual([]);
  });

  it('renders nothing when closed and renders searchable command list when open', () => {
    expect(
      renderToStaticMarkup(
        <CommandPalette open={false} projects={[alpha]} activeProject={alpha} close={() => {}} />,
      ),
    ).toBe('');

    const html = renderToStaticMarkup(
      <CommandPalette
        open={true}
        projects={[alpha, beta]}
        activeProject={alpha}
        close={() => {}}
      />,
    );
    expect(html).toContain('aria-label="Command palette"');
    expect(html).toContain('Add new task');
    expect(html).toContain('Switch project: beta');
    expect(html).toContain('⌘N');
  });
});
