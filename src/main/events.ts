import { BrowserWindow } from 'electron';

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
