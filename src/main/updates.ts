import type { MessageBoxOptions } from 'electron';
import type { Update } from './download';
import { jobs } from './engine/jobs';

const LATER = 'Remind me later';
const CHECK = 'Check for Updates…';
const EVERY = 6 * 60 * 60_000;

interface IO {
  current: string;
  latest: (current: string) => Promise<Update | null>;
  prepare: (update: Update) => Promise<void>;
  install: (update: Update, idle: () => boolean) => Promise<void>;
  busy: () => boolean;
  focused: () => boolean;
  ask: (options: MessageBoxOptions) => Promise<number>;
  changed: () => void;
}

function offer(version: string, busy: boolean): MessageBoxOptions {
  return {
    type: 'info',
    message: `GritShip ${version} is ready to install`,
    detail: busy
      ? 'GritShip will hold new jobs and restart after current work finishes, including pushes and release checks. Your autopilot settings will stay the same. Save any unsent edits first.'
      : 'All agents are idle. GritShip will restart with your current autopilot settings. Save any unsent edits first.',
    buttons: [busy ? 'Update when idle' : 'Update now', LATER],
    defaultId: 0,
    cancelId: 1,
  };
}

/** No deadline. A push or a release can take longer than expected, even after a Mac wakes. */
function waitForWork(idle: () => boolean, ask: IO['ask']): Promise<boolean> {
  const sheet = new AbortController();
  return new Promise<boolean>((resolve, reject) => {
    const timer = setInterval(() => {
      try {
        if (idle()) resolve(true);
      } catch (error) {
        reject(error);
      }
    }, 1000);
    sheet.signal.addEventListener('abort', () => clearInterval(timer));
    void ask({
      type: 'info',
      message: 'Waiting for work to finish',
      detail:
        'New jobs are paused. GritShip will update and restart as soon as all projects are idle.',
      buttons: [LATER],
      cancelId: 0,
      signal: sheet.signal,
    }).then(() => resolve(false), reject);
  }).finally(() => sheet.abort());
}

export function updates(io: IO) {
  let ready: Update | null = null;
  let label = CHECK;
  let checking = false;
  let manual = false;
  let asking = false;
  let later = 0;
  let stopped = false;
  const idle = () => !jobs.busy && !io.busy();
  const show = (text: string) => {
    label = text;
    io.changed();
  };
  const message = (title: string, detail: string) =>
    io.ask({ type: 'info', message: title, detail, buttons: ['OK'] });

  async function prompt() {
    if (!ready || stopped || asking || later || (!manual && !io.focused())) return;
    asking = true;
    try {
      const answer = await io.ask(offer(ready.version, !idle()));
      if (answer !== 0 || stopped) {
        later = Date.now() + EVERY;
        return;
      }
      // Close admission before sampling again. An agent could have started during the question.
      jobs.waiting = true;
      while (!idle()) {
        show('Waiting for agents to finish…');
        if (!(await waitForWork(idle, io.ask)) || stopped) {
          later = Date.now() + EVERY;
          return;
        }
      }
      show('Installing update…');
      await io.install(ready, () => !stopped && idle());
      // Keep admission closed through Electron's quit events.
      stopped = true;
    } catch {
      ready = null;
      jobs.waiting = false;
      if (!stopped)
        await message(
          'GritShip could not install the update',
          'Your projects are unchanged. Check that GritShip is in a writable Applications folder with enough space, then try again or download the latest release from GitHub.',
        );
    } finally {
      asking = false;
      if (!stopped) {
        jobs.waiting = false;
        show(ready && !later ? `Install GritShip ${ready.version}…` : CHECK);
      }
    }
  }

  async function check(requested = false) {
    if (stopped || asking || (!requested && Date.now() < later)) return;
    if (requested) manual = true;
    if (checking) return;
    checking = true;
    try {
      if (!ready || later || !requested) {
        // A release can be withdrawn or replaced between the download and a reminder.
        const cached = ready;
        ready = null;
        show('Checking for updates…');
        const update = await io.latest(io.current);
        if (stopped) return;
        if (!update) {
          if (manual) await message('GritShip is up to date', `You have GritShip ${io.current}.`);
          show(CHECK);
          return;
        }
        if (cached?.name !== update.name || cached.digest !== update.digest) {
          show(`Downloading GritShip ${update.version}…`);
          await io.prepare(update);
        }
        if (stopped) return;
        ready = update;
      }
      later = 0;
      show(`Install GritShip ${ready.version}…`);
      await prompt();
    } catch {
      show(CHECK);
      if (manual && !stopped)
        await message(
          'GritShip could not check or verify the update',
          'Check your connection and try again later. Your current version will keep running.',
        );
    } finally {
      checking = false;
      manual = false;
    }
  }

  return {
    menu: () => ({ label, enabled: !asking, click: () => void check(true) }),
    prompt,
    check,
    start() {
      void check();
      const timer = setInterval(() => void check(), EVERY);
      return () => {
        stopped = true;
        clearInterval(timer);
      };
    },
  };
}
