import type { MenuItemConstructorOptions } from 'electron';

/** What the menu of the icon in the menu bar shows. */
export interface Shown {
  /** For how many projects Helm is on. */
  helm: number;
}

/** What a click in the menu does. */
export interface Does {
  show: () => void;
  quit: () => void;
}

/** The menu of the icon in the menu bar. With no window open, it is the only way to GritShip. */
export function menuItems({ helm }: Shown, does: Does): MenuItemConstructorOptions[] {
  const projects = helm === 0 ? 'no project' : helm === 1 ? 'one project' : `${helm} projects`;
  return [
    { label: 'Open GritShip', click: () => does.show() },
    { label: `Helm is on for ${projects}`, enabled: false },
    { type: 'separator' },
    { label: 'Quit GritShip', click: () => does.quit() },
  ];
}
