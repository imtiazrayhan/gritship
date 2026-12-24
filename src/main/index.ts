import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { staysOnPage, windowOptions } from './window';

function createWindow(): void {
  const mainWindow = new BrowserWindow(windowOptions(join(__dirname, '../preload/index.js')));

  // The page is the app's own code. It must not open other windows or load another address.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!staysOnPage(mainWindow.webContents.getURL(), url)) event.preventDefault();
  });

  // electron-vite sets this address while `npm run dev` runs.
  const devServerUrl = process.env['ELECTRON_RENDERER_URL'];
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

void app.whenReady().then(() => {
  createWindow();

  // A Mac app stays open without windows. A click on its Dock icon opens one again.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// Without a listener here Electron quits when the last window closes. A Mac app stays open.
app.on('window-all-closed', () => {});
