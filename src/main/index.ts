import { app, BrowserWindow, ipcMain } from 'electron';
import { join } from 'node:path';
import { aiState, testAgy } from './engine/connect';
import { isAppPage, staysOnPage, windowOptions } from './window';

// electron-vite sets this address while `npm run dev` runs.
const devServerUrl = process.env['ELECTRON_RENDERER_URL'];
const pageFile = join(__dirname, '../renderer/index.html');

function createWindow(): void {
  const mainWindow = new BrowserWindow(windowOptions(join(__dirname, '../preload/index.js')));

  // The page is the app's own code. It must not open other windows or load another address.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!staysOnPage(mainWindow.webContents.getURL(), url)) event.preventDefault();
  });

  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadFile(pageFile);
  }
}

/** Answers a request of the app's own page. No frame inside it and no other address is answered. */
function answer<T>(channel: string, reply: () => Promise<T>): void {
  ipcMain.handle(channel, (event) => {
    const frame = event.senderFrame;
    if (
      !frame ||
      frame !== event.sender.mainFrame ||
      !isAppPage(frame.url, pageFile, devServerUrl)
    ) {
      throw new Error('Only the page of the app may ask for this.');
    }
    return reply();
  });
}

void app.whenReady().then(() => {
  // The names are the ones that src/preload/index.ts calls.
  answer('ai:state', () => aiState());
  answer('ai:test-agy', () => testAgy());

  createWindow();

  // A Mac app stays open without windows. A click on its Dock icon opens one again.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// Without a listener here Electron quits when the last window closes. A Mac app stays open.
app.on('window-all-closed', () => {});
