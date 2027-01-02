import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Agent } from '../../shared/agents';
import type { Task } from '../../shared/board';
import type { Project } from '../../shared/project';
import { nameOf, roleOf } from './Parts';
import { FIVE, hashOf, to } from './route';
import { has } from './search';

export interface PaletteItem {
  id: string;
  label: string;
  sub?: string;
  /** Keep previous screen names searchable without adding them to the menu. */
  alias?: string;
  shortcut?: string;
  href: string;
  /** True for what shows only once something is typed: there can be hundreds of them. */
  sought?: true;
}

/** What the palette can open in the active project beside its screens. */
export interface Inside {
  tasks: readonly Pick<Task, 'id' | 'title' | 'closed'>[];
  agents: readonly Pick<Agent, 'id' | 'name'>[];
}

/** Builds the list of quick-jump commands available for the active project and workspace. */
export function buildCommands(
  projects: readonly Project[],
  activeProject: Project | null,
  { tasks, agents }: Inside = { tasks: [], agents: [] },
): PaletteItem[] {
  const items: PaletteItem[] = [];
  if (activeProject) {
    const p = activeProject.name;
    items.push(
      {
        id: 'overview',
        label: 'Today',
        sub: p,
        alias: 'Overview Harbor',
        shortcut: '⌘1',
        href: to(p, { on: 'overview' }),
      },
      {
        id: 'tasks',
        label: 'Work',
        alias: 'Tasks',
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
              label: 'Changes',
              sub: p,
              shortcut: '⌘3',
              href: to(p, { on: 'changes' }),
            },
            {
              id: 'pulls',
              label: 'Pull requests',
              sub: 'Sentinel · PRs · ' + p,
              href: to(p, { on: 'pulls' }),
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
        label: 'Ask',
        alias: 'Chats',
        sub: p,
        href: to(p, { on: 'chats' }),
      },
      {
        id: 'studio',
        label: 'Review queue',
        sub: p,
        alias: 'Studio',
        href: to(p, { on: 'studio' }),
      },
      { id: 'team', label: 'Agents', sub: p, href: to(p, { on: 'team' }) },
      { id: 'screens', label: 'All screens', sub: p, href: to(p, { on: 'screens' }) },
      { id: 'progress', label: 'Project progress', sub: p, href: to(p, { on: 'progress' }) },
      { id: 'pulse', label: 'Pulse', sub: 'Organic search · ' + p, href: to(p, { on: 'pulse' }) },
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
    for (const { id, name } of agents) {
      items.push({ id: `agent-${id}`, label: name, sub: p, href: to(p, { on: 'agent', who: id }) });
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
  if (activeProject) {
    // The open ones first.
    for (const one of [...tasks].sort((a, b) => Number(!!a.closed) - Number(!!b.closed))) {
      items.push({
        id: `task-${one.id}`,
        label: one.title,
        sub: one.closed ? `Task ${one.id}, closed` : `Task ${one.id}`,
        href: to(activeProject.name, { on: 'task', id: one.id }),
        sought: true,
      });
    }
  }
  return items;
}

/**
 * The palette items that have every word of the query in their label or subtitle. The best one is
 * the first, because Enter opens it: the task of a number, then a label that begins with the
 * query, then one with a word that does. A task comes after what is always there: a title of a
 * task must not stand in the way to the screen "Settings".
 */
export function filterCommands(items: readonly PaletteItem[], query: string): PaletteItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items.filter((item) => !item.sought);
  const number = /^(?:task )?#?(\d+)$/.exec(q)?.[1];
  const rank = ({ id, label, sought }: PaletteItem) => {
    if (id === `task-${number}`) return 0;
    const text = ` ${label.toLowerCase()}`;
    if (!text.includes(` ${q}`)) return 5;
    return (text.startsWith(` ${q}`) ? 1 : 2) + (sought ? 2 : 0);
  };
  return items
    .filter((item) => has(`${item.label} ${item.sub ?? ''} ${item.alias ?? ''}`, number ?? q))
    .sort((a, b) => rank(a) - rank(b));
}

/** Native macOS-style ⌘K Command Palette for instant keyboard navigation across GritShip. */
export function CommandPalette({
  open,
  ...rest
}: {
  open: boolean;
  projects: readonly Project[];
  activeProject: Project | null;
  close: () => void;
}) {
  // Each opening is a new palette, so nothing that was typed before is in it.
  return open && <Palette {...rest} />;
}

function Palette({
  projects,
  activeProject,
  close,
}: Omit<Parameters<typeof CommandPalette>[0], 'open'>) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [inside, setInside] = useState<Inside>();
  const box = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();

  // The dialog of the browser gives the focus to the field, keeps the page under it out of reach,
  // and gives the focus back when it closes. A layout effect, because it can do that only while it
  // is still on the page.
  useLayoutEffect(() => {
    const dialog = box.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  const name = activeProject?.name;
  useEffect(() => {
    if (!name) return;
    let shut = false;
    const { board, agents } = window.gritship;
    // Without them the palette still opens every screen.
    void Promise.all([board.known(name), agents.known(name)]).then(
      ([{ tasks }, { agents }]) => shut || setInside({ tasks, agents }),
      () => {},
    );
    return () => {
      shut = true;
    };
  }, [name]);

  const matches = filterCommands(buildCommands(projects, activeProject, inside), query);
  const safeIndex = Math.min(index, Math.max(0, matches.length - 1));

  useEffect(() => {
    list.current?.children[safeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [safeIndex, query]);

  const choose = (item: PaletteItem) => {
    window.location.hash = item.href;
    close();
  };

  return (
    <dialog
      ref={box}
      className="palette"
      aria-label="Command palette"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onMouseDown={(event) => {
        // The keys work in the field, so a press beside it must not take the focus from there.
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
        // Outside of the box, the dialog itself is pressed.
        if (event.target === event.currentTarget) close();
      }}
    >
      <input
        type="text"
        role="combobox"
        aria-expanded={matches.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={matches.length > 0 ? `${id}-${safeIndex}` : undefined}
        aria-autocomplete="list"
        className="palette-input"
        aria-label="Jump to screen, task, agent, or project"
        placeholder="Jump to a screen, task, agent, or project…"
        spellCheck={false}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setIndex(0);
        }}
        onKeyDown={(event) => {
          // The letters of an input method, such as the one for Japanese, are chosen with these keys.
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Tab') {
            // The field is the only stop here.
            event.preventDefault();
          } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            setIndex(matches.length ? (safeIndex + 1) % matches.length : 0);
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setIndex(matches.length ? (safeIndex - 1 + matches.length) % matches.length : 0);
          } else if (event.key === 'Enter' && matches[safeIndex]) {
            event.preventDefault();
            choose(matches[safeIndex]);
          }
        }}
      />
      {matches.length > 0 ? (
        <ul
          ref={list}
          id={`${id}-list`}
          className="palette-list"
          role="listbox"
          aria-label="Matches"
        >
          {matches.map((item, i) => (
            <li
              key={item.id}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === safeIndex}
              className="palette-item"
              onClick={() => choose(item)}
              // Not when the pointer enters: the list also scrolls under a pointer that rests.
              onMouseMove={() => setIndex(i)}
            >
              <span className="palette-label">
                <span>{item.label}</span>
                {item.sub && <span className="palette-sub">{item.sub}</span>}
              </span>
              {item.shortcut && <kbd className="palette-kbd">{item.shortcut}</kbd>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="palette-empty" role="status">
          Nothing matches.
        </p>
      )}
    </dialog>
  );
}
