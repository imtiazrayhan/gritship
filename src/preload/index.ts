import { contextBridge, ipcRenderer } from 'electron';
import type { Bridge } from '../shared/bridge';

// The page reaches the system only through what is listed here. Each entry asks the main
// process one fixed question: the page cannot name a channel, a file or a program.
const bridge: Bridge = {
  ai: {
    state: () => ipcRenderer.invoke('ai:state'),
    testAgy: () => ipcRenderer.invoke('ai:test-agy'),
  },
  projects: {
    list: () => ipcRenderer.invoke('projects:list'),
    add: (link) => ipcRenderer.invoke('projects:add', link),
    known: (name) => ipcRenderer.invoke('projects:known', name),
    read: (name) => ipcRenderer.invoke('projects:read', name),
    correct: (name, words) => ipcRenderer.invoke('projects:correct', name, words),
  },
  board: {
    known: (name) => ipcRenderer.invoke('board:known', name),
    run: (name) => ipcRenderer.invoke('board:run', name),
  },
};

contextBridge.exposeInMainWorld('gritship', bridge);
