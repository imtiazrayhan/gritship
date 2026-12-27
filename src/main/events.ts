import { BrowserWindow } from 'electron';
import type { Acting } from '../shared/acting';

/** Has every open window ask again at once, and not only at its next look. */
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
