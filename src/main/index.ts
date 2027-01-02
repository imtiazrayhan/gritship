import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  powerMonitor,
  safeStorage,
  screen,
  session,
  shell,
  Tray,
} from 'electron';
import { basename, join } from 'node:path';
import { crashes, crashLog, STUCK, told, UNSTARTED } from './crash';
import { look } from './doctor';
import { latest } from './download';
import {
  act as decidePull,
  configure as setSentinel,
  known as sentinelOf,
  pullPage,
  refresh as checkPulls,
} from './engine/sentinel';
import { acting, onActing } from './engine/acting';
import { known as activityOf } from './engine/activity';
import {
  add as addAgent,
  change as changeAgent,
  known as agentsOf,
  pace as paceAgent,
  reads as readsAgent,
  remove as removeAgent,
  run as runAgent,
} from './engine/agents';
import { untried } from './engine/agy';
import { editorial, known as beaconOf, run as runBeacon } from './engine/beacon';
import {
  add as addTask,
  close,
  comment,
  edit as editTask,
  known as boardOf,
  reopen,
} from './engine/board';
import {
  allow,
  answered,
  decideFeature,
  known as chatsOf,
  remove as forget,
  send as sendChat,
} from './engine/chat';
import { tidy } from './engine/check';
import { aiState, onUntried, testAgy } from './engine/connect';
import { programsRunning, reap, stopAll, stopScope } from './engine/exec';
import { jobs } from './engine/jobs';
import {
  clear,
  discard,
  atWork,
  known as forgeOf,
  mend,
  page,
  patch,
  preview,
  publish,
  recheck,
  revise,
  rewatch,
  confirmLate,
  work,
  workContent,
} from './engine/forge';
import {
  agree,
  anew,
  known as helmOf,
  pauseAll,
  round,
  setAutonomy,
  setLimit,
  setQuiet,
  tick,
  turn,
  turnBeacon,
  turnBudget,
  turnContent,
  turnForge,
  turnRadar,
  turnSignal,
  watch,
  writePost,
} from './engine/helm';
import { sameSender } from './engine/autonomy';
import type { Sender } from '../shared/autonomy';
import type { Draft } from '../shared/signal';
import { inbox, changeInbox, mailChecks, writingContext } from './engine/inbox';
import { change as changeOutreach, observe } from './engine/outreach';
import { onNote } from './engine/log';
import {
  connect as connectMail,
  answer as answerMail,
  conversation,
  conversations,
  checked as checkedMail,
  known as mailOf,
  post,
  read as readMail,
  remove as removeMail,
  respond,
  senders,
  setSignature,
  thread,
  threads,
  type Vault,
} from './engine/mail';
import {
  draft as draftReply,
  known as readBox,
  page as talkAt,
  reply as answerTalk,
  talk,
  type Doors,
} from './engine/mailbox';
import { lend, pairs } from './engine/pictures';
import { follow, strain } from './engine/power';
import { correct } from './engine/profile';
import { list, remove as removeProject } from './engine/project';
import { outcomes } from './engine/outcomes';
import { pulse } from './engine/pulse';
import { radar } from './engine/radar';
import type { Investigation } from './engine/investigation';
import { choose, known as releaseOf, setUrl, turn as turnRelease } from './engine/release';
import { site } from './engine/seo';
import { known as servicesOf, turnGithub, turnGmail, turnSpeed } from './engine/services';
import {
  edit as editDraft,
  known as signalOf,
  letter,
  mark,
  run as runSignal,
  send,
  source,
  type Post,
} from './engine/signal';
import { add, known, read, resumeOne } from './engine/start';
import { suggest } from './engine/suggest';
import { sweep } from './engine/sweep';
import { usageSummary } from './engine/usage';
import { notifyActing, notifyChanged } from './events';
import { installed, installer } from './install';
import {
  correct as correctLogin,
  lasts,
  startsAtLogin,
  startsHidden,
  turn as turnLogin,
} from './login';
import { appMenu, menuItems, textMenu } from './menu';
import {
  deliverNotice,
  shows,
  summarizeNote,
  summarizeRewatch,
  untriedNotice,
  type Notice,
} from './notify';
import { pickGitFolder } from './pick';
import { loadPlace, placeOn, savePlace } from './place';
import { readPrefs, setCodex, setNotifications } from './prefs';
import { endings, kept, question, risks } from './quit';
import { remember } from './remember';
import { launchWorktree, revealWorktree } from './reveal';
import { camera } from './camera';
import { browserChecks } from './engine/browserChecks';
import { browse, measure } from './speed';
import { takeShell } from './terminal';
import { summarizeProjects } from './trayState';
import { updates } from './updates';
import { isAppPage, opensOutside, shutIn, staysOnPage, windowOptions } from './window';

// electron-vite sets this address while `npm run dev` runs.
const devServerUrl = process.env['ELECTRON_RENDERER_URL'];
const pageFile = join(__dirname, '../renderer/index.html');
// macOS starts the app this way at login: it works, and no window opens.
const hidden = startsHidden(process.argv);

const crashed = crashLog(join(app.getPath('userData'), 'crashes.jsonl'), app.getVersion());
const placeFile = join(app.getPath('userData'), 'window.json');

// The app goes on after an error that nobody caught, as Electron has it too. But Electron opens a
// box for it, and until somebody clicks that away the whole app stands still, with every job and
// with the watch that undoes a release that broke. An end of the app would break off the same
// work. Going on spoils nothing: a job reads its files again before it changes one, and writes it
// whole or not at all, so what is wrong in memory after an error does not get to the disk.
process.on('uncaughtException', (error) => {
  console.error('app:', error);
  crashed('error', told(error));
});
process.on('unhandledRejection', (reason) => {
  console.error('app:', reason);
  crashed('promise', told(reason));
});

// For the questions of the app when the user logs out or shuts the Mac down.
const ending = endings();

function createWindow(hash?: string): BrowserWindow {
  const main = screen.getPrimaryDisplay();
  const others = screen.getAllDisplays().filter(({ id }) => id !== main.id);
  const mainWindow = new BrowserWindow(
    windowOptions(
      join(__dirname, '../preload/index.js'),
      nativeTheme.shouldUseDarkColors,
      placeOn(
        loadPlace(placeFile),
        [main, ...others].map(({ workArea }) => workArea),
      ),
    ),
  );
  // Of a window at full screen this is the place that it goes back to.
  mainWindow.on('close', () => savePlace(placeFile, mainWindow.getNormalBounds()));
  mainWindow.on('focus', () => void updater?.prompt());

  // The page is the app's own code. It must not open other windows or load another address.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!staysOnPage(mainWindow.webContents.getURL(), url)) event.preventDefault();
  });

  // Electron has no menu of its own for a click with the right button.
  mainWindow.webContents.on('context-menu', (_event, clicked) => {
    const contents = mainWindow.webContents;
    const items = textMenu(clicked, {
      correct: (word) => contents.replaceMisspelling(word),
      learn: (word) => contents.session.addWordToSpellCheckerDictionary(word),
    });
    if (items) Menu.buildFromTemplate(items).popup({ window: mainWindow });
  });

  // Three fingers to the side, as in a browser. The screens are the history of the page.
  mainWindow.on('swipe', (_event, direction) => {
    const { navigationHistory } = mainWindow.webContents;
    if (direction === 'left') navigationHistory.goBack();
    if (direction === 'right') navigationHistory.goForward();
  });

  // At full screen the window has no buttons, and the page keeps no place for them.
  const full = () => mainWindow.webContents.send('gritship:full-screen', mainWindow.isFullScreen());
  mainWindow.on('enter-full-screen', full);
  mainWindow.on('leave-full-screen', full);
  // A page that is loaded again knows nothing of before.
  mainWindow.webContents.on('did-finish-load', full);

  // Only for a page that is gone. One that is slow to answer still holds what the owner typed and
  // did not send, and to load it again would lose that.
  const next = crashes();
  const reload = () => {
    if (!mainWindow.isDestroyed()) mainWindow.webContents.reload();
  };
  mainWindow.webContents.on('render-process-gone', (_event, { reason, exitCode }) => {
    crashed('page', { reason, exitCode });
    // Not in the event itself: Electron still takes the old page down then.
    if (next() === 'load') return void setImmediate(reload);
    void dialog
      .showMessageBox(mainWindow, { ...STUCK, signal: ending.signal() })
      .then(({ response }) => {
        if (response === STUCK.defaultId) reload();
        else if (!mainWindow.isDestroyed()) mainWindow.destroy();
      });
  });

  if (devServerUrl) {
    void mainWindow.loadURL(hash ? `${devServerUrl}${hash}` : devServerUrl);
  } else {
    void mainWindow.loadFile(pageFile, hash ? { hash: hash.replace(/^#/, '') } : undefined);
  }
  return mainWindow;
}

/** Opens the window of the app, or brings the one that is open to the front. Optionally jumps to a hash route. */
function showWindow(hash?: string): BrowserWindow {
  const [existing] = BrowserWindow.getAllWindows();
  const win = existing ?? createWindow(hash);
  if (existing && hash) {
    const go = () => win.webContents.send('gritship:go', hash);
    // A page that still loads does not listen yet.
    if (win.webContents.isLoadingMainFrame()) win.webContents.once('did-finish-load', go);
    else go();
  }
  if (win.isMinimized()) win.restore();
  win.show();
  // A click in the menu bar, or a second start of the app, does not bring the app to the front.
  void app.dock?.show().then(() => app.focus({ steal: true }));
  return win;
}

/** Shows a notification, while the owner wants them, about what is not on the screen already. */
function notify(notice: Notice): void {
  if (!readPrefs().notifications) return;
  const looked = BrowserWindow.getFocusedWindow()?.webContents.getURL();
  if (looked && shows(looked, notice.hash)) return;
  deliverNotice(notice, showWindow);
}

let asking = false;

/**
 * Quits, and asks before that when work goes on that cannot be taken up again. The owner gets here
 * from the menu bar and with Cmd+Q. A logout and a shutdown of the Mac do not come this way, and
 * nor does "Quit" in the Dock, which macOS sends in the same form: they are never held up.
 */
async function leave(): Promise<void> {
  const asked = question(risks());
  if (!asked) return app.quit();
  // On the window: for a question without one, Electron holds the whole app up until the answer,
  // and with it the watch of the release that the question is about.
  const window = showWindow();
  if (asking) return;
  asking = true;
  try {
    // Without an answer GritShip stays open.
    const signal = AbortSignal.any([ending.signal(), AbortSignal.timeout(60_000)]);
    const { response } = await dialog.showMessageBox(window, { ...asked, signal });
    if (response !== asked.cancelId) app.quit();
  } finally {
    asking = false;
  }
}

// A fault in the question is no reason to stay.
const quit = () => void leave().catch(() => app.quit());

/** Takes the icon out of the Dock when no window is open. The one in the menu bar stays. */
function leaveDock(): void {
  if (BrowserWindow.getAllWindows().length > 0) return;
  app.dock?.hide();
  // Electron does nothing when this comes less than a second after the last change of the Dock.
  if (app.dock?.isVisible()) setTimeout(leaveDock, 1_100);
}

// Kept here for as long as the app runs. Without that the icon would go from the menu bar.
let tray: Tray | null = null;

/**
 * True when macOS can start this app at login. From its source code it is no program of its own,
 * and it can also run from a place that is gone by then.
 */
const canLogin = () => app.isPackaged && lasts();

let updater: ReturnType<typeof updates> | undefined;

function updateItem() {
  if (!app.isPackaged) return undefined;
  return (
    updater?.menu() ?? {
      label: 'Check for Updates…',
      click: () =>
        void dialog.showMessageBox(showWindow(), {
          message: 'Move GritShip to Applications first',
          detail: 'Open GritShip from Applications on your Mac to get in-app updates.',
        }),
    }
  );
}

function applicationMenu(): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(appMenu(devServerUrl !== undefined, { quit, update: updateItem() })),
  );
}

function startUpdates(): void {
  const bundle =
    app.isPackaged &&
    process.platform === 'darwin' &&
    process.arch === 'arm64' &&
    installed(process.execPath);
  if (!bundle) return;
  const files = installer(bundle, app.getPath('userData'), () => {
    app.relaunch({
      execPath: process.execPath,
      args: BrowserWindow.getAllWindows().length ? [] : ['--hidden'],
    });
    app.quit();
  });
  // The previous version stays recoverable until this one has started.
  const cleaned = files.clean().catch(() => {});
  updater = updates({
    current: app.getVersion(),
    latest: async (current) => {
      await cleaned;
      return latest(current);
    },
    ...files,
    busy: () => asking || programsRunning() || risks().length > 0,
    focused: () => !asking && BrowserWindow.getFocusedWindow() !== null,
    ask: async (options) => {
      const signal = ending.signal();
      const { response } = await dialog.showMessageBox(
        BrowserWindow.getFocusedWindow() ?? showWindow(),
        {
          ...options,
          signal: options.signal ? AbortSignal.any([signal, options.signal]) : signal,
        },
      );
      return signal.aborted ? -1 : response;
    },
    changed() {
      applicationMenu();
      freshMenu();
    },
  });
  app.once('before-quit', updater.start());
}

/** Gives the icon in the menu bar its menu, as things are now. */
function freshMenu(): void {
  const prefs = readPrefs();
  const items = menuItems(
    {
      ...summarizeProjects(),
      notifications: prefs.notifications,
      untried: untried() !== null,
      login: canLogin() ? startsAtLogin() : null,
    },
    {
      show: () => void showWindow(),
      update: updateItem(),
      openProject: (projectName) => void showWindow(`#/p/${encodeURIComponent(projectName)}`),
      pauseAll: () => {
        try {
          pauseAll();
        } catch (error) {
          dialog.showErrorBox(
            'GritShip could not pause every project.',
            error instanceof Error ? error.message : String(error),
          );
        }
        freshMenu();
      },
      notifications: (on) => {
        setNotifications(on);
        // An open screen of the preferences has the switch too.
        notifyChanged();
        freshMenu();
      },
      tools: () => void showWindow('#/tools'),
      login: (on) => {
        try {
          turnLogin(on);
        } catch (error) {
          dialog.showErrorBox(
            'GritShip could not change what starts at login.',
            error instanceof Error ? error.message : String(error),
          );
        }
        freshMenu();
      },
      quit,
    },
  );
  tray?.setContextMenu(Menu.buildFromTemplate(items));
}

/** Answers a request of the app's own page. No frame inside it and no other address is answered. */
function answer<T>(channel: string, reply: (...asked: unknown[]) => T | Promise<T>): void {
  ipcMain.handle(channel, (event, ...asked: unknown[]) => {
    const frame = event.senderFrame;
    if (
      !frame ||
      frame !== event.sender.mainFrame ||
      !isAppPage(frame.url, pageFile, devServerUrl)
    ) {
      throw new Error('Only the page of the app may ask for this.');
    }
    return jobs.request(channel, () => reply(...asked));
  });
}

/**
 * Opens an address in the program of the user that it is for: the browser, or the mail program.
 * False when there is none to open. Nothing else here opens an address, and the engine gives
 * each one that this gets: the page of the app gives no part of it. Some come out of a file that
 * can be changed by hand, from an AI, or from GitHub, so the kind of address is looked at once
 * more here.
 */
async function open(address: string | null): Promise<boolean> {
  if (!address || !opensOutside(address)) return false;
  await shell.openExternal(address);
  return true;
}

/**
 * Encrypts a secret of the owner with a key that Electron keeps in the keychain of the Mac, and
 * reads it again. The engine does not know Electron, so it gets these two from here. What reads
 * a secret is handed on for these uses only: to give an email to a server, to read the inbox for
 * an agent of the owner, to read the conversations of a project for its Mailbox, to send an answer, and
 * to read Search Console, PostHog, Stripe and Sentry for a connected project.
 */
const vault: Vault = {
  seal: async (secret) =>
    (await safeStorage.isAsyncEncryptionAvailable())
      ? safeStorage.encryptStringAsync(secret)
      : null,
  unseal: async (sealed) => (await safeStorage.decryptStringAsync(sealed)).result,
};
const checks = browserChecks(browse);
const productOutcomes = outcomes(vault);
const searchPulse = pulse(vault);
const startPulse = (name: string) => {
  void jobs.track(searchPulse.refresh(name, undefined, true));
  void jobs.track(
    confirmLate(name)
      .then((changed) => {
        if (changed) notifyChanged(name);
      })
      .catch(() => {}),
  );
  void jobs.track(productOutcomes.scheduled(name));
  void jobs.track(checks.scheduled(name));
};

/** What reads the mail of the owner for the Mailbox of a project. */
const doors = (project: unknown, only?: Draft): Doors => {
  const pitches = only
    ? [only]
    : signalOf(project).drafts.filter((d) => d.closed?.as === 'sent' && d.closed.through);
  const io = { ...vault, project, pitches, followUp: only?.id };
  return {
    gmail: {
      list: (terms) => conversations(terms, io),
      read: (id, terms) => conversation(id, terms, io),
      answer: (id, to, text, terms) => answerMail(id, to, text, terms, io),
    },
    resend: {
      list: (terms, whole) => threads(terms, whole, io),
      read: (id, terms, whole) => thread(id, terms, whole, io),
      answer: (id, to, text, terms, whole) => respond(id, to, text, terms, whole, io),
    },
  };
};

async function mailboxOf(name: unknown, from: Doors) {
  const box = await readBox(name, from);
  observe(name, box);
  return box;
}

const checkMail = mailChecks({
  read: (name) => mailboxOf(name, doors(name)),
  connections: (name) => mailOf(undefined, name),
  quiet: (name) => helmOf(name).quiet,
  alert(name, items) {
    // A lock-screen alert never includes a sender, subject or message. A window reads its own mail.
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('gritship:inbox', name);
    }
    const one = items.length === 1 ? items[0] : undefined;
    notify({
      title: name + ' · Mailbox',
      body: one?.task
        ? 'Task #' + one.task + ' is live. Review a reply to the linked conversation.'
        : one
          ? 'A new message needs your attention.'
          : items.length + ' updates are ready to review.',
      hash: '#/p/' + encodeURIComponent(name) + '/mailbox' + (one ? '/' + one.key : ''),
    });
  },
});

/** Has an agent of the owner run, for the page or for Helm, with what reads the inbox for it. */
const startAgent = (name: unknown, id: unknown) =>
  runAgent(name, id, { inbox: (terms) => readMail(terms, vault) });

/** Has Radar run, for the page or for Helm, with what measures the live page for it. */
const startRadar = (name: unknown, investigation?: Investigation) =>
  radar(name, { measure, journey: checks.scheduled, investigation });

/** Looks which DNS records the sender lacks. It is advice, so a look that fails says nothing. */
const lookAtMail = (project?: unknown) => checkedMail({ project }).catch(() => []);

/** Has Beacon run, for the page or for Helm, with what asks a search engine what people type, and with what looks at the live site. */
const startBeacon = (name: unknown) => runBeacon(name, { suggest, site: site() });

const sendFrom =
  (name: unknown): Post =>
  (...email) =>
    post(...email, { ...vault, project: name });
const selectedSender = (name: string, sender: Sender) =>
  mailOf(undefined, name).some((s) => sameSender(sender, s)) ? sendFrom(name) : undefined;

/** What the first round of a new project gets, which begins without the page. */
const alone = {
  helm: { agent: startAgent, radar: startRadar, beacon: startBeacon, post: selectedSender },
};

/** Removes the work folders that the closed tasks of a project no longer need, and tells the page. */
const tidyWork = (name: unknown) =>
  jobs
    .track(clear(name))
    .then((gone) => {
      if (gone.length && typeof name === 'string') notifyChanged(name);
    })
    .catch((error: unknown) => console.error('forge:', error));

function start(): void {
  shutIn(session.defaultSession);
  // Only the app can open a window, and Forge is started from many places of the engine.
  lend(camera);
  powerMonitor.on('shutdown', () => ending.now());
  applicationMenu();

  // Before this start has a program run: an app that crashed, or that was forced to quit, left
  // its programs running, and an AI tool among them works on for an answer that nobody reads.
  void reap()
    .then((ended) => {
      if (ended) console.log(`exec: ended ${ended} programs that an earlier start left running`);
      // After it, and never before: it says which other GritShip still runs.
      return sweep();
    })
    .then((gone) => {
      if (gone.length)
        console.log(`sweep: removed ${gone.length} folders that an earlier start left`);
    })
    .catch((error: unknown) => console.error('exec:', error));
  // From its source code the app has all that the Terminal has that started it. The window does not
  // wait for this: only the first look for the AI tools does.
  const path = app.isPackaged ? takeShell().catch(() => {}) : null;

  // Only `ai:state` fills this, so it is empty until the PATH is taken.
  const tools = remember(aiState);

  // The names are the ones that src/preload/index.ts calls.
  answer('ai:known', () => tools.known());
  answer('ai:state', async () => {
    // An AI tool can need a program that only the Terminal finds. The page goes on from the first
    // answer about the tools: so nothing that starts a program comes before.
    await path;
    return tools.state();
  });
  answer('ai:test-agy', () => testAgy());
  answer('ai:codex', (on) => {
    setCodex(on);
  });
  answer('ai:missing', async () => {
    // Before that, what the Terminal finds would count as missing.
    await path;
    return look();
  });
  answer('projects:list', () => list());
  // What the page sends is checked where it is read: add refuses all that is no link.
  // The project then starts by itself, with or without a window.
  answer('projects:add', (link, liveUrl, choice) => add(link, alone, liveUrl, choice));
  // A name from the page is only compared with the names of the projects on the disk, and the
  // words of the user are cut to size where they are read.
  answer('projects:known', (name) => known(name));
  // The page also asks this to hear how a reading ends that goes on. Only a plain yes says so.
  answer('projects:read', (name, going) => read(name, alone, going === true));
  answer('projects:correct', (name, words) => correct(name, words));
  answer('projects:stop', (name) => {
    const stopped = stopScope(name);
    if (stopped) notifyChanged(typeof name === 'string' ? name : undefined);
    return stopped;
  });
  answer('projects:remove', async (name) => {
    const why = typeof name === 'string' ? kept(risks(name)) : null;
    if (why) return { ok: false, why };
    const res = await removeProject(name);
    freshMenu();
    return res;
  });
  answer('projects:pick-folder', () => pickGitFolder());
  answer('board:known', (name) => boardOf(name));
  answer('board:run', (name) => startRadar(name));
  // The number of a task is only compared with the numbers on the board, and the words of the
  // user are cut to size where they are read.
  answer('board:close', (name, id, as) => {
    const did = close(name, id, as);
    // The work folder of a closed task goes when GitHub holds all that is in it.
    if (did.ok) void tidyWork(name);
    return did;
  });
  answer('board:reopen', (name, id) => reopen(name, id));
  answer('board:comment', (name, id, words) => comment(name, id, words));
  answer('board:add', (name, own) => addTask(name, own));
  answer('board:edit', (name, id, patch) => editTask(name, id, patch, undefined, atWork));
  answer('beacon:known', (name) => beaconOf(name));
  answer('beacon:editorial', (name) => editorial(name));
  answer('beacon:run', (name) => startBeacon(name));
  answer('beacon:work', (name, id, mode) => workContent(name, id, { localOnly: mode === 'local' }));
  answer('agents:known', (name) => agentsOf(name));
  // The name and the assignment of an agent are checked where they are read. Its number is only
  // compared with the numbers on the record, and only the words for how often, the names of the
  // two services and a plain yes are taken.
  answer('agents:add', (name, words) => addAgent(name, words));
  answer('agents:change', (name, id, words) => {
    anew(name, id);
    return changeAgent(name, id, words);
  });
  answer('agents:remove', (name, id) => removeAgent(name, id));
  answer('agents:pace', (name, id, often) => {
    anew(name, id);
    return paceAgent(name, id, often);
  });
  answer('agents:reads', (name, id, what, on) => readsAgent(name, id, what, on));
  answer('agents:run', (name, id) => startAgent(name, id));
  answer('helm:known', (name) => helmOf(name));
  answer('helm:turn', (name, on) => {
    const helm = turn(name, on);
    freshMenu();
    return helm;
  });
  answer('helm:forge', (name, on) => turnForge(name, on));
  answer('helm:radar', (name, on) => turnRadar(name, on));
  answer('helm:social', (name) => writePost(name));
  answer('helm:autonomy', (name, choice) => setAutonomy(name, choice));
  answer('helm:budget', (name, on) => turnBudget(name, on));
  answer('helm:beacon', (name, on) => turnBeacon(name, on));
  answer('helm:content', (name, on) => turnContent(name, on));
  answer('helm:signal', (name, on) => turnSignal(name, on));
  // Two times of the day are taken, or null, and nothing else.
  answer('helm:resume', (name, another) => {
    resumeOne(name, alone, undefined, another);
    return helmOf(name);
  });
  answer('helm:review-again', (name, task, used) => {
    resumeOne(name, alone, { task, used });
    return helmOf(name);
  });
  answer('helm:limit', (name, limit) => setLimit(name, limit));
  answer('helm:quiet', (name, quiet) => setQuiet(name, quiet));
  answer('helm:answer', (name, start) => agree(name, start));
  answer('helm:round', (name) =>
    round(name, { agent: startAgent, radar: startRadar, beacon: startBeacon }),
  );
  answer('helm:pause-all', () => {
    try {
      return pauseAll();
    } finally {
      freshMenu();
    }
  });
  answer('sentinel:known', (name) => sentinelOf(name));
  answer('sentinel:configure', (name, settings) => setSentinel(name, settings));
  answer('sentinel:refresh', (name) => checkPulls(name));
  answer('sentinel:act', (name, request) => decidePull(name, request));
  answer('sentinel:page', (name, id) => open(pullPage(name, id)));
  answer('forge:known', (name) => forgeOf(name));
  answer('forge:work', (name, id, mode) => work(name, id, { localOnly: mode === 'local' }));
  answer('forge:check', (name, id) => recheck(name, id));
  answer('forge:mend', (name, id, mode) => mend(name, id, { localOnly: mode === 'local' }));
  answer('forge:revise', (name, id) => revise(name, id));
  answer('forge:discard', (name, id) => discard(name, id));
  // The path of a file is only compared with the paths that the task names.
  answer('forge:patch', (name, id, file) => patch(name, id, file));
  answer('forge:pictures', (name, id) => pairs(name, id));
  answer('forge:push', (name, id) => publish(name, id));
  // The engine makes the address, from the repo of the project and the words of the task.
  answer('forge:page', (name, id) => open(page(name, id)));
  // The page gets no address: it hears that there is a preview, and asks to have it opened.
  answer('forge:preview', async (name, id) => {
    const found = await preview(name, id);
    return found && typeof found === 'object' ? (found.build ? 'build' : 'ready') : found;
  });
  answer('forge:visit', async (name, id) => {
    const found = await preview(name, id);
    return open(found && typeof found === 'object' ? found.url : null);
  });
  answer('forge:reveal', (name, id) => revealWorktree(name, id));
  answer('forge:folder', (name, id) => launchWorktree(name, id));
  answer('activity:known', (name) => activityOf(name));
  answer('chat:known', (name) => chatsOf(name));
  // What the page sends is checked where it is read. The words of a message go to an AI as the
  // message of the owner, and the number of a chat or of an agent is only compared with the
  // ones on the disk. A run that a message starts is started as Helm starts it.
  answer('chat:send', (name, to, text) =>
    sendChat(name, to, text, { ...alone.helm, confirmActions: true, changed: notifyChanged }),
  );
  answer('chat:decide', (name, id, proposal, choice) => decideFeature(name, id, proposal, choice));
  answer('chat:answered', (name, id) => answered(name, id));
  answer('chat:allow', (name, id, at, choice) => allow(name, id, at, alone.helm, choice));
  answer('chat:forget', (name, id) => forget(name, id));
  answer('browser-checks:known', checks.known);
  answer('browser-checks:turn', checks.turn);
  answer('browser-checks:run', checks.run);
  answer('outcomes:known', productOutcomes.known);
  answer('outcomes:automation', productOutcomes.automation);
  answer('outcomes:connect', productOutcomes.connect);
  answer('outcomes:refresh', productOutcomes.refresh);
  answer('outcomes:disconnect', productOutcomes.disconnect);
  answer('outcomes:goal', productOutcomes.goal);
  answer('outcomes:experiment', productOutcomes.experiment);
  answer('pulse:known', searchPulse.known);
  answer('pulse:refresh', (name) => searchPulse.refresh(name));
  answer('pulse:focus', searchPulse.enable);
  answer('pulse:goal', (name, clicks) => searchPulse.change(name, 'goal', clicks));
  answer('pulse:disconnect', (name) => searchPulse.change(name, 'disconnect'));
  answer('pulse:connect', (name, property) =>
    searchPulse.refresh(name, {
      property,
      pick: async () => {
        const picked = await dialog.showOpenDialog({
          title: 'Choose a Google service account key for Search Console',
          properties: ['openFile'],
          filters: [{ name: 'Google key', extensions: ['json'] }],
        });
        return picked.canceled ? null : (picked.filePaths[0] ?? null);
      },
    }),
  );
  answer('services:known', (name) => servicesOf(name));
  answer('services:github', (name, on) => turnGithub(name, on));
  answer('services:gmail', (name, on) => turnGmail(name, on));
  // The address from the page is checked where it is read, as for the release. The measuring itself
  // gets no address from the page: the engine reads the saved one from the disk.
  answer('services:speed', (name, on, url) => turnSpeed(name, on, url));
  answer('release:known', (name) => releaseOf(name));
  // The address from the page is checked where it is read: only a page on the web is asked for.
  answer('release:turn', (name, on, url) => turnRelease(name, on, url));
  // The name from the page is checked there too, because it becomes part of an order to npm.
  answer('release:script', (name, script, workflow) => choose(name, script, undefined, workflow));
  answer('release:url', (name, url) => setUrl(name, url));
  answer('signal:known', (name) => signalOf(name));
  answer('signal:outreach', (name, action) =>
    changeOutreach(name, action, (only) => mailboxOf(name, doors(name, only))),
  );
  answer('signal:run', (name) => runSignal(name, { sample: true }));
  // The number of a draft is only compared with the numbers on the record, and only the two
  // things that an owner can do with a draft are taken.
  answer('signal:mark', (name, id, as) => mark(name, id, as));
  answer('signal:edit', (name, id, words) => editDraft(name, id, words));
  // The engine makes both addresses, from the draft as it is on the disk.
  answer('signal:mail', (name, id) => open(letter(name, id)));
  answer('signal:page', (name, id) => open(source(name, id)));
  // The page names a draft and a connection. The email is the draft as it is on the disk.
  answer('signal:send', (name, id, service) => send(name, id, service, sendFrom(name)));
  // At once, for the buttons that send wait for it. A new look at the DNS records of the sender is
  // for the next answer: it can take three seconds.
  answer('mail:senders', (name) => senders(name));
  answer('mail:known', (name) => {
    void lookAtMail(name);
    return mailOf(undefined, name);
  });
  // What the owner typed is checked where it is read. It holds a secret, and no answer does.
  answer('mail:connect', (form, project) => connectMail(form, { ...vault, project }));
  answer('mail:remove', (service, name) => removeMail(service, undefined, name));
  answer('mail:signature', (service, text, name) => setSignature(service, text, undefined, name));
  answer('prefs:known', () => readPrefs());
  answer('prefs:notifications', (on) => {
    const next = setNotifications(on);
    freshMenu();
    return next;
  });
  answer('usage:known', () => usageSummary());
  answer('acting:known', (name) => acting(name));
  // The name of a project is only compared with the names on the disk. What names a conversation
  // is checked where it is read, and a conversation that does not name the project is not opened.
  answer('mailbox:known', (name) => mailboxOf(name, doors(name)));
  answer('mailbox:inbox', (name) => inbox(name));
  answer('mailbox:change', (name, action) => changeInbox(name, action, mailOf(undefined, name)));
  answer('mailbox:read', (name, service, id) => talk(name, service, id, doors(name)));
  answer('mailbox:draft', (name, service, id, seen, request) =>
    draftReply(name, service, id, seen, doors(name), {
      request,
      ...writingContext(name, service, id, mailOf(undefined, name)),
    }),
  );
  // The page gives the words of the owner. To whom they go is read from the conversation.
  answer('mailbox:answer', (name, service, id, to, text) =>
    answerTalk(name, service, id, to, text, doors(name)),
  );
  // The engine makes the address, from the number of the conversation.
  answer('mailbox:page', (service, id) => open(talkAt(service, id, mailOf())));

  // What an agent did shows at once in the open windows. Some of it is also a notification of macOS,
  // until the owner turns these off.
  onNote((folder, entries) => {
    const projectName = basename(folder);
    notifyChanged(projectName);
    for (const entry of entries) {
      const notice = summarizeNote(projectName, entry);
      if (notice) notify(notice);
    }
    freshMenu();
  });
  onUntried((claude, codex) => notify(untriedNotice(claude, codex)));
  // What an agent does at this moment goes to the page as it changes.
  onActing((project) => notifyActing(project, acting(project)));

  // Helm works by itself for the projects where it is switched on, for as long as the app runs,
  // with or without a window. What it does in a round is at the top of engine/helm.ts.
  // It has no look while the Mac sleeps, and waits while the Mac is hot, low on battery or out of
  // memory.
  follow(powerMonitor);
  watch(() => {
    void tick({ ...alone.helm, pulse: startPulse, resume: (name) => read(name, alone) });
    if (!jobs.waiting) void jobs.track(checkMail());
  }, strain);
  void lookAtMail();

  // A release whose watch an earlier start did not see the end of: the page is watched once
  // more, and the task says what it did. A page that stopped answering is the one case in which
  // the owner has to act, so only that one is a notification.
  void jobs
    .track(
      rewatch((projectName, task, up) => {
        notifyChanged(projectName);
        if (!up) notify(summarizeRewatch(projectName, task));
      }),
    )
    .catch((error: unknown) => console.error('forge:', error));

  // The work folders of the tasks that were closed before this start, and by Helm.
  for (const project of list()) void tidyWork(project.name);

  try {
    if (canLogin()) correctLogin();
  } catch (error) {
    // The app works without that file. The menu still shows whether it is there.
    console.error('login:', error);
  }

  tray = new Tray(join(__dirname, '../../build/menuTemplate.png'));
  tray.setToolTip('GritShip');
  freshMenu();
  // The projects are folders, and one can also be removed by hand. So the menu is made again in
  // the moment before it opens.
  tray.on('mouse-down', freshMenu);

  if (!hidden) createWindow();
  startUpdates();

  // The Finder, Spotlight and the Dock do this when the user opens an app that runs already.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) showWindow();
  });
}

// Without a listener here Electron quits when the last window closes. The app stays at work, and
// its icon in the menu bar is the way back to it.
app.on('window-all-closed', leaveDock);

// A job or a check that still runs has nobody to report to once the app is gone. Its
// programs are stopped, and then the copy that a check worked in is removed.
app.on('will-quit', () => {
  stopAll();
  tidy();
});

// Before the app is ready, or its icon jumps in the Dock at each login.
if (hidden) app.dock?.hide();

// Two would write the same files. The second one has the first open its window, and ends.
if (app.requestSingleInstanceLock()) {
  app.on('second-instance', (_event, argv) => {
    // macOS can start the app at login while it runs already. Nobody asked for a window then.
    if (!startsHidden(argv)) showWindow();
  });
  void app
    .whenReady()
    .then(start)
    .catch((error: unknown) => {
      // Half started, the app would run without a window and without its icon in the menu bar.
      // Nobody could see it, or end it.
      console.error('app:', error);
      crashed('error', told(error));
      dialog.showErrorBox(...UNSTARTED);
      app.quit();
    });
} else {
  app.quit();
}
