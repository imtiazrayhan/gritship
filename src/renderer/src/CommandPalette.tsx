import { useEffect, useRef, useState } from 'react';
import type { Project } from '../../shared/project';
import { nameOf, roleOf } from './Parts';
import { FIVE, hashOf, to } from './route';

export interface PaletteItem {
  id: string;
  label: string;
  sub?: string;
  shortcut?: string;
  href: string;
}

/** Builds the list of quick-jump commands available for the active project and workspace. */
export function buildCommands(
  projects: readonly Project[],
  activeProject: Project | null,
): PaletteItem[] {
  const items: PaletteItem[] = [];
  if (activeProject) {
    const p = activeProject.name;
    items.push(
      {
        id: 'overview',
        label: 'Overview',
        sub: p,
        shortcut: '⌘1',
        href: to(p, { on: 'overview' }),
      },
      {
        id: 'tasks',
        label: 'Tasks',
        sub: p,
        shortcut: '⌘2',
        href: to(p, { on: 'tasks', tab: 'open' }),
      },
      {
        id: 'new-task',
        label: 'Add new task',
        sub: p,
        shortcut: '⌘N',
        href: to(p, { on: 'new-task' }),
      },
      ...(activeProject.repo
        ? [
            {
              id: 'changes',
              label: 'Changes & PRs',
              sub: p,
              shortcut: '⌘3',
              href: to(p, { on: 'changes' }),
            },
          ]
        : []),
      {
        id: 'drafts',
        label: 'Outreach drafts',
        sub: p,
        shortcut: '⌘4',
        href: to(p, { on: 'drafts', tab: 'waiting', id: null }),
      },
      {
        id: 'mailbox',
        label: 'Mailbox',
        sub: p,
        href: to(p, { on: 'mailbox', talk: null }),
      },
      {
        id: 'activity',
        label: 'Activity log',
        sub: p,
        shortcut: '⌘5',
        href: to(p, { on: 'activity', who: null }),
      },
      {
        id: 'chats',
        label: 'Chats',
        sub: p,
        href: to(p, { on: 'chats' }),
      },
      { id: 'settings', label: 'Project settings', sub: p, href: to(p, { on: 'settings' }) },
      { id: 'new-agent', label: 'Add custom agent', sub: p, href: to(p, { on: 'new-agent' }) },
    );
    for (const who of FIVE) {
      items.push({
        id: `agent-${who}`,
        label: `${nameOf(who)} — ${roleOf(who)}`,
        sub: p,
        href: to(p, { on: 'agent', who }),
      });
    }
  }
  for (const project of projects) {
    if (project.name === activeProject?.name) continue;
    items.push({
      id: `project-${project.name}`,
      label: `Switch project: ${project.name}`,
      sub: project.repo ?? project.site ?? undefined,
      href: to(project.name, { on: 'overview' }),
    });
  }
  items.push(
    { id: 'projects', label: 'All projects', href: hashOf({ at: 'projects' }) },
    { id: 'tools', label: 'AI tools & usage', href: hashOf({ at: 'tools' }) },
    {
      id: 'preferences',
      label: 'App preferences & notifications',
      shortcut: '⌘,',
      href: hashOf({ at: 'preferences' }),
    },
  );
  return items;
}

/** Filters palette items by case-insensitive substring match against label or subtitle. */
export function filterCommands(items: readonly PaletteItem[], query: string): PaletteItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...items];
  return items.filter(
    (item) =>
      item.label.toLowerCase().includes(q) || (item.sub?.toLowerCase().includes(q) ?? false),
  );
}

/** Native macOS-style ⌘K Command Palette for instant keyboard navigation across GritShip. */
export function CommandPalette({
  open,
  projects,
  activeProject,
  close,
}: {
  open: boolean;
  projects: readonly Project[];
  activeProject: Project | null;
  close: () => void;
}) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  if (!open) return null;

  const matches = filterCommands(buildCommands(projects, activeProject), query);
  const safeIndex = Math.min(index, Math.max(0, matches.length - 1));

  const choose = (item: PaletteItem) => {
    window.location.hash = item.href;
    close();
  };

  return (
    <div
      className="palette-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={close}
    >
      <div className="palette" onClick={(event) => event.stopPropagation()}>
        <input
          ref={inputRef}
          type="search"
          className="palette-input"
          aria-label="Jump to screen, agent, or project"
          placeholder="Jump to a screen, agent, or project…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              close();
            } else if (event.key === 'ArrowDown') {
              event.preventDefault();
              setIndex((prev) => (matches.length ? (prev + 1) % matches.length : 0));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setIndex((prev) =>
                matches.length ? (prev - 1 + matches.length) % matches.length : 0,
              );
            } else if (event.key === 'Enter' && matches[safeIndex]) {
              event.preventDefault();
              choose(matches[safeIndex]);
            }
          }}
        />
        <ul className="palette-list" role="listbox">
          {matches.length > 0 ? (
            matches.map((item, i) => (
              <li key={item.id} role="option" aria-selected={i === safeIndex}>
                <button
                  type="button"
                  className={i === safeIndex ? 'palette-item active' : 'palette-item'}
                  onClick={() => choose(item)}
                  onMouseEnter={() => setIndex(i)}
                >
                  <span className="palette-label">
                    <span>{item.label}</span>
                    {item.sub && <span className="palette-sub">{item.sub}</span>}
                  </span>
                  {item.shortcut && <kbd className="palette-kbd">{item.shortcut}</kbd>}
                </button>
              </li>
            ))
          ) : (
            <li className="palette-empty">No matching command.</li>
          )}
        </ul>
      </div>
    </div>
  );
}
