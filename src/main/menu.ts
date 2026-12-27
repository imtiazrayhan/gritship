import type { MenuItemConstructorOptions } from 'electron';

export interface ProjectSummary {
  name: string;
  waiting: number;
  working: boolean;
}

/** What the menu of the icon in the menu bar shows. */
export interface Shown {
  /** For how many projects Helm is on. */
  helm: number;
  /** Whether macOS starts GritShip at login. Null where the app cannot offer that. */
  login: boolean | null;
  /** Total items waiting for user action across all projects. */
  waiting?: number;
  /** Short description of a currently active job, if any. */
  working?: string | null;
  /** Per-project summaries for quick jumping from the menu bar. */
  projects?: readonly ProjectSummary[];
  /** Whether desktop notifications are enabled. */
  notifications?: boolean;
  /** Whether agy gets no jobs until its installed version is tested, though it had some before. */
  untried?: boolean;
}

/** What a click in the menu does. */
export interface Does {
  show: () => void;
  login: (on: boolean) => void;
  quit: () => void;
  openProject?: (name: string) => void;
  pauseAll?: () => void;
  notifications?: (on: boolean) => void;
  tools?: () => void;
}

/** The menu of the icon in the menu bar. With no window open, it is the only way to GritShip. */
export function menuItems(
  { helm, login, waiting, working, projects, notifications, untried }: Shown,
  does: Does,
): MenuItemConstructorOptions[] {
  const count = helm === 0 ? 'no project' : helm === 1 ? 'one project' : `${helm} projects`;
  const projectItems: MenuItemConstructorOptions[] =
    projects && projects.length > 0 && does.openProject
      ? [
          { type: 'separator' },
          ...projects.map((p) => {
            const tags: string[] = [];
            if (p.waiting > 0) tags.push(`${p.waiting} waiting`);
            if (p.working) tags.push('working');
            const suffix = tags.length > 0 ? ` (${tags.join(', ')})` : '';
            return {
              label: `${p.name}${suffix}`,
              click: () => does.openProject?.(p.name),
            };
          }),
        ]
      : [];

  return [
    { label: 'Open GritShip', click: () => does.show() },
    { label: `Helm is on for ${count}`, enabled: false },
    ...(working ? [{ label: `Active: ${working}`, enabled: false }] : []),
    ...(waiting && waiting > 0
      ? [
          {
            label: `${waiting === 1 ? '1 item waiting for you' : `${waiting} items waiting for you`}`,
            enabled: false,
          },
        ]
      : []),
    ...(untried && does.tools
      ? [{ label: 'agy waits for its limits test', click: () => does.tools?.() }]
      : []),
    ...projectItems,
    { type: 'separator' },
    ...(helm > 0 && does.pauseAll
      ? [{ label: 'Pause all autopilot', click: () => does.pauseAll?.() }]
      : []),
    ...(notifications !== undefined && does.notifications
      ? [
          {
            label: 'Desktop notifications',
            type: 'checkbox' as const,
            checked: notifications,
            click: () => does.notifications?.(!notifications),
          },
        ]
      : []),
    ...(login === null
      ? []
      : [
          {
            label: 'Start GritShip when I log in',
            type: 'checkbox' as const,
            checked: login,
            click: () => does.login(!login),
          },
        ]),
    { label: 'Quit GritShip', click: () => does.quit() },
  ];
}
