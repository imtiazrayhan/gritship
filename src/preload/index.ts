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
    read: (name, going) => ipcRenderer.invoke('projects:read', name, going),
    correct: (name, words) => ipcRenderer.invoke('projects:correct', name, words),
  },
  board: {
    known: (name) => ipcRenderer.invoke('board:known', name),
    run: (name) => ipcRenderer.invoke('board:run', name),
    close: (name, id, as) => ipcRenderer.invoke('board:close', name, id, as),
    reopen: (name, id) => ipcRenderer.invoke('board:reopen', name, id),
    comment: (name, id, words) => ipcRenderer.invoke('board:comment', name, id, words),
    add: (name, own) => ipcRenderer.invoke('board:add', name, own),
  },
  beacon: {
    known: (name) => ipcRenderer.invoke('beacon:known', name),
    run: (name) => ipcRenderer.invoke('beacon:run', name),
  },
  agents: {
    known: (name) => ipcRenderer.invoke('agents:known', name),
    add: (name, words) => ipcRenderer.invoke('agents:add', name, words),
    change: (name, id, words) => ipcRenderer.invoke('agents:change', name, id, words),
    remove: (name, id) => ipcRenderer.invoke('agents:remove', name, id),
    pace: (name, id, often) => ipcRenderer.invoke('agents:pace', name, id, often),
    reads: (name, id, what, on) => ipcRenderer.invoke('agents:reads', name, id, what, on),
    run: (name, id) => ipcRenderer.invoke('agents:run', name, id),
  },
  helm: {
    known: (name) => ipcRenderer.invoke('helm:known', name),
    turn: (name, on) => ipcRenderer.invoke('helm:turn', name, on),
    forge: (name, on) => ipcRenderer.invoke('helm:forge', name, on),
    radar: (name, on) => ipcRenderer.invoke('helm:radar', name, on),
    beacon: (name, on) => ipcRenderer.invoke('helm:beacon', name, on),
    signal: (name, on) => ipcRenderer.invoke('helm:signal', name, on),
    answer: (name, start) => ipcRenderer.invoke('helm:answer', name, start),
    round: (name) => ipcRenderer.invoke('helm:round', name),
  },
  forge: {
    known: (name) => ipcRenderer.invoke('forge:known', name),
    work: (name, id) => ipcRenderer.invoke('forge:work', name, id),
    check: (name, id) => ipcRenderer.invoke('forge:check', name, id),
    discard: (name, id) => ipcRenderer.invoke('forge:discard', name, id),
    patch: (name, id, file) => ipcRenderer.invoke('forge:patch', name, id, file),
    push: (name, id) => ipcRenderer.invoke('forge:push', name, id),
    page: (name, id) => ipcRenderer.invoke('forge:page', name, id),
  },
  activity: {
    known: (name) => ipcRenderer.invoke('activity:known', name),
  },
  services: {
    known: (name) => ipcRenderer.invoke('services:known', name),
    github: (name, on) => ipcRenderer.invoke('services:github', name, on),
    gmail: (name, on) => ipcRenderer.invoke('services:gmail', name, on),
    speed: (name, on, url) => ipcRenderer.invoke('services:speed', name, on, url),
  },
  release: {
    known: (name) => ipcRenderer.invoke('release:known', name),
    turn: (name, on, url) => ipcRenderer.invoke('release:turn', name, on, url),
    script: (name, script) => ipcRenderer.invoke('release:script', name, script),
  },
  signal: {
    known: (name) => ipcRenderer.invoke('signal:known', name),
    run: (name) => ipcRenderer.invoke('signal:run', name),
    mark: (name, id, as) => ipcRenderer.invoke('signal:mark', name, id, as),
    mail: (name, id) => ipcRenderer.invoke('signal:mail', name, id),
    page: (name, id) => ipcRenderer.invoke('signal:page', name, id),
    send: (name, id, service) => ipcRenderer.invoke('signal:send', name, id, service),
  },
  chat: {
    known: (name) => ipcRenderer.invoke('chat:known', name),
    send: (name, to, text) => ipcRenderer.invoke('chat:send', name, to, text),
    answered: (name, chat) => ipcRenderer.invoke('chat:answered', name, chat),
    allow: (name, chat, at) => ipcRenderer.invoke('chat:allow', name, chat, at),
    forget: (name, direction) => ipcRenderer.invoke('chat:forget', name, direction),
  },
  mail: {
    known: () => ipcRenderer.invoke('mail:known'),
    connect: (form) => ipcRenderer.invoke('mail:connect', form),
    remove: (service) => ipcRenderer.invoke('mail:remove', service),
  },
  mailbox: {
    known: (name) => ipcRenderer.invoke('mailbox:known', name),
    read: (name, service, id) => ipcRenderer.invoke('mailbox:read', name, service, id),
    answer: (name, service, id, to, text) =>
      ipcRenderer.invoke('mailbox:answer', name, service, id, to, text),
    page: (service, id) => ipcRenderer.invoke('mailbox:page', service, id),
  },
};

contextBridge.exposeInMainWorld('gritship', bridge);
