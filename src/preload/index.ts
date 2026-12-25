import { contextBridge, ipcRenderer } from 'electron';
import type { Bridge } from '../shared/ai';

// The page reaches the system only through what is listed here. Each entry asks the main
// process one fixed question: the page cannot name a channel, a file or a program.
const bridge: Bridge = {
  ai: {
    state: () => ipcRenderer.invoke('ai:state'),
    testAgy: () => ipcRenderer.invoke('ai:test-agy'),
  },
};

contextBridge.exposeInMainWorld('gritship', bridge);
