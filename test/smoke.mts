// Starts the app that `npm run dist` made, and looks whether it draws its window and answers it.
// The tests run the source code, so none of them sees a file that is missing in the app itself.
//
//   node test/smoke.mts /path/to/GritShip.app
//
// The app gets a home folder of its own that is deleted afterwards. So it finds no project of the
// one who runs this, no AI tool, and no other GritShip that runs: it starts no work of an agent.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The longest that each step may take. A Mac on GitHub is slow at the first start of an app. */
const LIMIT = 60_000;

/** What the page has to say: its title, and that the main process answered it. */
const QUESTION = `(async () => {
  const title = document.querySelector('h1')?.textContent ?? '';
  return title && { title, projects: (await window.gritship.projects.list()).length };
})()`;

interface Target {
  type: string;
  webSocketDebuggerUrl: string;
}
interface Said {
  id?: number;
  method?: string;
  params?: { exceptionDetails?: { text: string; exception?: { description?: string } } };
  result?: { result?: { value?: unknown }; exceptionDetails?: { text: string } };
}

const pause = () => new Promise((done) => setTimeout(done, 200));

/** Asks until there is an answer. */
async function until<T>(what: string, ask: () => Promise<T | null> | T | null): Promise<T> {
  const end = Date.now() + LIMIT;
  while (Date.now() < end) {
    const got = await ask();
    if (got) return got;
    await pause();
  }
  throw new Error(`${what} did not come within ${LIMIT / 1000} seconds.`);
}

/** Connects to the page, and gives a way to run a line in it and what went wrong there. */
async function connect(address: string) {
  const socket = new WebSocket(address);
  const faults: string[] = [];
  const answers = new Map<number, (said: Said) => void>();
  let last = 0;
  socket.addEventListener('message', ({ data }) => {
    const said = JSON.parse(String(data)) as Said;
    if (said.id) answers.get(said.id)?.(said);
    const fault = said.method === 'Runtime.exceptionThrown' && said.params?.exceptionDetails;
    if (fault) faults.push(fault.exception?.description ?? fault.text);
  });
  await new Promise((done, fail) => {
    socket.addEventListener('open', done);
    socket.addEventListener('error', () => fail(new Error('The page took no connection.')));
  });
  const send = (method: string, params: object = {}) =>
    new Promise<Said>((done, fail) => {
      const id = ++last;
      answers.set(id, done);
      setTimeout(() => fail(new Error(`The page did not answer ${method}.`)), LIMIT).unref();
      socket.send(JSON.stringify({ id, method, params }));
    });
  // This also tells of what went wrong before it was asked for.
  await send('Runtime.enable');
  return {
    faults,
    run: async (expression: string) => {
      const { result } = await send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result?.exceptionDetails) faults.push(result.exceptionDetails.text);
      return result?.result?.value;
    },
    close: () => socket.close(),
  };
}

async function smoke(app: string): Promise<string> {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-smoke-')));
  const program = path.join(app, 'Contents', 'MacOS', path.basename(app, '.app'));
  // macOS tells an app its home folder by the second name.
  const env = { PATH: '/usr/bin:/bin', HOME: home, CFFIXED_USER_HOME: home, TMPDIR: os.tmpdir() };
  // A port that is free. The app prints which one it took.
  const child = spawn(program, ['--remote-debugging-port=0'], { env, stdio: 'pipe' });
  let printed = '';
  child.stdout.on('data', (text) => (printed += text));
  child.stderr.on('data', (text) => (printed += text));
  let ended: string | null = null;
  child.on('error', (error) => (ended = error.message));
  child.on('exit', (code, signal) => (ended = signal ?? `code ${code}`));
  const alive = () => {
    if (ended) throw new Error(`The app ended by itself, with ${ended}.`);
  };
  try {
    const port = await until('The port of the app', () => {
      alive();
      return /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(printed)?.[1] ?? null;
    });
    const page = await until('The window', async () => {
      alive();
      const all = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Target[];
      return all.find(({ type }) => type === 'page') ?? null;
    });
    const { run, faults, close } = await connect(page.webSocketDebuggerUrl);
    const said = await until('The first screen', async () => {
      alive();
      if (faults.length) throw new Error(`The page failed: ${faults.join('\n')}`);
      return ((await run(QUESTION)) || null) as { title: string; projects: number } | null;
    });
    close();
    if (said.projects) throw new Error('The app read the projects of somebody.');

    child.kill('SIGTERM');
    const end = await until('The end of the app', () => ended);
    if (end !== 'code 0') throw new Error(`The app was told to end, and did so with ${end}.`);
    return `The app drew "${said.title}", answered its page, and ended when it was told to.`;
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : String(error)}\n\n${printed}`, {
      cause: error,
    });
  } finally {
    if (!ended) child.kill('SIGKILL');
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

const [app] = process.argv.slice(2);
if (!app) throw new Error('Name the app: node test/smoke.mts /path/to/GritShip.app');
console.log(await smoke(path.resolve(app)));
