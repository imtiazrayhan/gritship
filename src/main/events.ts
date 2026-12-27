import { BrowserWindow } from 'electron';
import type { Acting } from '../shared/acting';

/**
 * Broadcasts a lightweight invalidation event to open renderer windows so they immediately
 * refresh project state instead of waiting for the 10-second polling interval.
 */
export function notifyChanged(project?: string): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('gritship:changed', project ?? null);
    }
  }
}

/**
 * Tells open renderer windows what the agents of a project do at this moment. It carries the
 * words themselves: a tool says several times a second what it does, and a look at all the
 * files of the project for each would be too much.
 */
export function notifyActing(project: string, acting: Acting): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('gritship:acting', project, acting);
    }
  }
}
