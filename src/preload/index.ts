import { contextBridge, ipcRenderer } from 'electron';
import type { Acting } from '../shared/acting';
import type { Bridge } from '../shared/bridge';

// The page reaches the system only through what is listed here. Each entry asks the main
// process one fixed question: the page cannot name a channel, a file or a program.
const bridge: Bridge = {
  sentinel: {
    known: (name) => ipcRenderer.invoke('sentinel:known', name),
    configure: (name, policy) => ipcRenderer.invoke('sentinel:configure', name, policy),
    refresh: (name) => ipcRenderer.invoke('sentinel:refresh', name),
    act: (name, request) => ipcRenderer.invoke('sentinel:act', name, request),
    page: (name, id) => ipcRenderer.invoke('sentinel:page', name, id),
  },
  browserChecks: {
    known: (name) => ipcRenderer.invoke('browser-checks:known', name),
    turn: (name, on) => ipcRenderer.invoke('browser-checks:turn', name, on),
    run: (name) => ipcRenderer.invoke('browser-checks:run', name),
  },
  outcomes: {
    automation: (name, token, scope) =>
      ipcRenderer.invoke('outcomes:automation', name, token, scope),
    known: (name) => ipcRenderer.invoke('outcomes:known', name),
    connect: (name, config, token) => ipcRenderer.invoke('outcomes:connect', name, config, token),
    refresh: (name, source) => ipcRenderer.invoke('outcomes:refresh', name, source),
    disconnect: (name, source) => ipcRenderer.invoke('outcomes:disconnect', name, source),
    goal: (name, goal) => ipcRenderer.invoke('outcomes:goal', name, goal),
    experiment: (name, plan) => ipcRenderer.invoke('outcomes:experiment', name, plan),
  },
  pulse: {
    known: (name) => ipcRenderer.invoke('pulse:known', name),
    connect: (name, property) => ipcRenderer.invoke('pulse:connect', name, property),
    refresh: (name) => ipcRenderer.invoke('pulse:refresh', name),
    focus: (name, on) => ipcRenderer.invoke('pulse:focus', name, on),
    goal: (name, clicks) => ipcRenderer.invoke('pulse:goal', name, clicks),
    disconnect: (name) => ipcRenderer.invoke('pulse:disconnect', name),
  },
  ai: {
    known: () => ipcRenderer.invoke('ai:known'),
    state: () => ipcRenderer.invoke('ai:state'),
    testAgy: () => ipcRenderer.invoke('ai:test-agy'),
    codex: (on) => ipcRenderer.invoke('ai:codex', on),
    missing: () => ipcRenderer.invoke('ai:missing'),
  },
  projects: {
    list: () => ipcRenderer.invoke('projects:list'),
    add: (link, liveUrl, choice) => ipcRenderer.invoke('projects:add', link, liveUrl, choice),
    known: (name) => ipcRenderer.invoke('projects:known', name),
    read: (name, going) => ipcRenderer.invoke('projects:read', name, going),
    correct: (name, words) => ipcRenderer.invoke('projects:correct', name, words),
    stop: (name) => ipcRenderer.invoke('projects:stop', name),
    remove: (name) => ipcRenderer.invoke('projects:remove', name),
    pickFolder: () => ipcRenderer.invoke('projects:pick-folder'),
  },
  board: {
    known: (name) => ipcRenderer.invoke('board:known', name),
    run: (name) => ipcRenderer.invoke('board:run', name),
    close: (name, id, as) => ipcRenderer.invoke('board:close', name, id, as),
    reopen: (name, id) => ipcRenderer.invoke('board:reopen', name, id),
    comment: (name, id, words) => ipcRenderer.invoke('board:comment', name, id, words),
    add: (name, own) => ipcRenderer.invoke('board:add', name, own),
    edit: (name, id, patch) => ipcRenderer.invoke('board:edit', name, id, patch),
  },
  beacon: {
    editorial: (name) => ipcRenderer.invoke('beacon:editorial', name),
    known: (name) => ipcRenderer.invoke('beacon:known', name),
    run: (name) => ipcRenderer.invoke('beacon:run', name),
    work: (name, id, mode) => ipcRenderer.invoke('beacon:work', name, id, mode),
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
    social: (name) => ipcRenderer.invoke('helm:social', name),
    autonomy: (name, choice) => ipcRenderer.invoke('helm:autonomy', name, choice),
    budget: (name, on) => ipcRenderer.invoke('helm:budget', name, on),
    beacon: (name, on) => ipcRenderer.invoke('helm:beacon', name, on),
    content: (name, on) => ipcRenderer.invoke('helm:content', name, on),
    signal: (name, on) => ipcRenderer.invoke('helm:signal', name, on),
    resume: (name, another) => ipcRenderer.invoke('helm:resume', name, another),
    reviewAgain: (name, task, used) => ipcRenderer.invoke('helm:review-again', name, task, used),
    limit: (name, limit) => ipcRenderer.invoke('helm:limit', name, limit),
    quiet: (name, quiet) => ipcRenderer.invoke('helm:quiet', name, quiet),
    answer: (name, start) => ipcRenderer.invoke('helm:answer', name, start),
    round: (name) => ipcRenderer.invoke('helm:round', name),
    pauseAll: () => ipcRenderer.invoke('helm:pause-all'),
  },
  forge: {
    known: (name) => ipcRenderer.invoke('forge:known', name),
    work: (name, id, mode) => ipcRenderer.invoke('forge:work', name, id, mode),
    check: (name, id) => ipcRenderer.invoke('forge:check', name, id),
    mend: (name, id, mode) => ipcRenderer.invoke('forge:mend', name, id, mode),
    revise: (name, id) => ipcRenderer.invoke('forge:revise', name, id),
    discard: (name, id) => ipcRenderer.invoke('forge:discard', name, id),
    patch: (name, id, file) => ipcRenderer.invoke('forge:patch', name, id, file),
    pictures: (name, id) => ipcRenderer.invoke('forge:pictures', name, id),
    push: (name, id) => ipcRenderer.invoke('forge:push', name, id),
    page: (name, id) => ipcRenderer.invoke('forge:page', name, id),
    preview: (name, id) => ipcRenderer.invoke('forge:preview', name, id),
    visit: (name, id) => ipcRenderer.invoke('forge:visit', name, id),
    reveal: (name, id) => ipcRenderer.invoke('forge:reveal', name, id),
    folder: (name, id) => ipcRenderer.invoke('forge:folder', name, id),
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
    script: (name, script, workflow) =>
      ipcRenderer.invoke('release:script', name, script, workflow),
    url: (name, url) => ipcRenderer.invoke('release:url', name, url),
  },
  signal: {
    outreach: (name, action) => ipcRenderer.invoke('signal:outreach', name, action),
    known: (name) => ipcRenderer.invoke('signal:known', name),
    run: (name) => ipcRenderer.invoke('signal:run', name),
    mark: (name, id, as) => ipcRenderer.invoke('signal:mark', name, id, as),
    edit: (name, id, words) => ipcRenderer.invoke('signal:edit', name, id, words),
    mail: (name, id) => ipcRenderer.invoke('signal:mail', name, id),
    page: (name, id) => ipcRenderer.invoke('signal:page', name, id),
    send: (name, id, service) => ipcRenderer.invoke('signal:send', name, id, service),
  },
  chat: {
    known: (name) => ipcRenderer.invoke('chat:known', name),
    send: (name, to, text) => ipcRenderer.invoke('chat:send', name, to, text),
    decide: (name, id, proposal, choice) =>
      ipcRenderer.invoke('chat:decide', name, id, proposal, choice),
    answered: (name, chat) => ipcRenderer.invoke('chat:answered', name, chat),
    allow: (name, chat, at, choice) => ipcRenderer.invoke('chat:allow', name, chat, at, choice),
    forget: (name, direction) => ipcRenderer.invoke('chat:forget', name, direction),
  },
  mail: {
    known: (project) => ipcRenderer.invoke('mail:known', project),
    senders: (project) => ipcRenderer.invoke('mail:senders', project),
    connect: (form, project) => ipcRenderer.invoke('mail:connect', form, project),
    remove: (service, project) => ipcRenderer.invoke('mail:remove', service, project),
    signature: (service, text, project) =>
      ipcRenderer.invoke('mail:signature', service, text, project),
  },
  prefs: {
    known: () => ipcRenderer.invoke('prefs:known'),
    notifications: (on) => ipcRenderer.invoke('prefs:notifications', on),
  },
  usage: {
    known: () => ipcRenderer.invoke('usage:known'),
  },
  events: {
    onChanged: (listener) => {
      const handle = (_event: Electron.IpcRendererEvent, project: unknown) => {
        listener(typeof project === 'string' ? project : null);
      };
      ipcRenderer.on('gritship:changed', handle);
      return () => ipcRenderer.removeListener('gritship:changed', handle);
    },
    onActing: (listener) => {
      const handle = (_event: Electron.IpcRendererEvent, project: unknown, acting: unknown) => {
        if (typeof project === 'string' && acting && typeof acting === 'object') {
          listener(project, acting as Acting);
        }
      };
      ipcRenderer.on('gritship:acting', handle);
      return () => ipcRenderer.removeListener('gritship:acting', handle);
    },
  },
  acting: {
    known: (name) => ipcRenderer.invoke('acting:known', name),
  },
  mailbox: {
    inbox: (name) => ipcRenderer.invoke('mailbox:inbox', name),
    change: (name, action) => ipcRenderer.invoke('mailbox:change', name, action),
    onMail: (listener) => {
      const handle = (_event: Electron.IpcRendererEvent, name: unknown) => {
        if (typeof name === 'string') listener(name);
      };
      ipcRenderer.on('gritship:inbox', handle);
      return () => ipcRenderer.removeListener('gritship:inbox', handle);
    },
    known: (name) => ipcRenderer.invoke('mailbox:known', name),
    read: (name, service, id) => ipcRenderer.invoke('mailbox:read', name, service, id),
    draft: (name, service, id, seen, request) =>
      ipcRenderer.invoke('mailbox:draft', name, service, id, seen, request),
    answer: (name, service, id, to, text) =>
      ipcRenderer.invoke('mailbox:answer', name, service, id, to, text),
    page: (service, id) => ipcRenderer.invoke('mailbox:page', service, id),
  },
};

contextBridge.exposeInMainWorld('gritship', bridge);

/** All of the page that this script itself touches. */
declare const document: { documentElement: { toggleAttribute(name: string, on: boolean): void } };
declare const location: { hash: string };

// A click on a notification or in the menu bar leads to a screen. What stands after the # sign is
// only the place in the app: no other page can be opened this way.
ipcRenderer.on('gritship:go', (_event, hash: unknown) => {
  if (typeof hash === 'string') location.hash = hash;
});

// The page cannot see whether its window is at full screen, where it has no buttons. app.css
// reads this mark.
ipcRenderer.on('gritship:full-screen', (_event, on: unknown) => {
  document.documentElement.toggleAttribute('data-full-screen', on === true);
});
