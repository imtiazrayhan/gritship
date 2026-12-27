// The page asks the main process by the name of a channel. Each name is typed twice: where the
// page asks, in src/preload/index.ts, and where the app answers, in src/main/index.ts.
// TypeScript does not compare the two, and a name that is wrong on one side fails only in the
// running app. These tests read both files and compare the names. Electron is not started.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (file: string) =>
  fs.readFileSync(fileURLToPath(new URL(`../src/${file}`, import.meta.url)), 'utf8');
const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((found) => found[1]);

/** The channels that the page can ask on. */
const asked = all(read('preload/index.ts'), /ipcRenderer\.invoke\(\s*'([^']+)'/g);
/** The channels that the main process answers on, each after a check of who asks. */
const answered = all(read('main/index.ts'), /\banswer\(\s*'([^']+)'/g);

describe('the channels between the page and the app', () => {
  it('answers every question that the page can ask, and no other', () => {
    expect(asked.length).toBeGreaterThan(0);
    expect([...answered].sort()).toEqual([...asked].sort());
  });

  it('names no channel twice', () => {
    expect(new Set(asked).size).toBe(asked.length);
    expect(new Set(answered).size).toBe(answered.length);
  });

  // The other way round: what the app tells the page without being asked.
  it('has the page listen to all that the app tells it, and to nothing else', () => {
    const told = all(
      read('main/index.ts') + read('main/events.ts'),
      /\bwebContents\.send\(\s*'([^']+)'/g,
    );
    const heard = all(read('preload/index.ts'), /ipcRenderer\.on\(\s*'([^']+)'/g);

    expect(told.length).toBeGreaterThan(0);
    expect([...told].sort()).toEqual([...heard].sort());
  });

  // A name in that list that is no channel would let the runs of a project wait after such an act.
  it('notes as acts of the owner only what the page can ask for in a project, and no look', () => {
    const [, list = ''] = /const ACTS[^[]*\[([\s\S]*?)\n\]\)/.exec(read('main/index.ts')) ?? [];
    const acts = all(list, /'([^']+)'/g);

    expect(acts.length).toBeGreaterThan(0);
    expect(acts.filter((channel) => !answered.includes(channel))).toEqual([]);
    expect(acts.filter((channel) => channel?.endsWith(':known'))).toEqual([]);
  });

  it('runs no text as code in the page', () => {
    expect(read('main/index.ts')).not.toMatch(/executeJavaScript/);
  });

  // Electron has a way to answer without the check of `answer`. Nothing uses it.
  it('answers only through the check of who asks', () => {
    expect(all(read('main/index.ts'), /ipcMain\.(\w+)\(/g)).toEqual(['handle']);
  });

  it('lets the page ask for the push of a change of Forge, and for the pull request page', () => {
    for (const channel of ['forge:push', 'forge:page']) {
      expect(asked).toContain(channel);
      expect(answered).toContain(channel);
    }
  });

  // What the tools said last lets the page go on before they are asked. The app may not go on
  // before it has the PATH of the Terminal, so nothing but the answer of `ai:state` may fill it.
  it('remembers what the AI tools said only from the question that waits for the PATH', () => {
    const main = read('main/index.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

    expect(main).toContain("answer('ai:known', () => tools.known());");
    expect(main).toMatch(
      /answer\('ai:state', async \(\) => \{\s+await path;\s+return tools\.state\(\);\s+\}\);/,
    );
    // The import and that one use: the tools are asked through what remembers their answer.
    expect(main.match(/\baiState\b/g)).toHaveLength(2);
    expect(all(main, /\btools\.(\w+)\(/g)).toEqual(['known', 'state']);
  });

  it('lets the page ask what the agents did in a project', () => {
    expect(asked).toContain('activity:known');
    expect(answered).toContain('activity:known');
    // By its own name: many parts of the engine have a function `known`.
    const main = read('main/index.ts');
    expect(main).toMatch(/import \{ known as activityOf \} from '\.\/engine\/activity';/);
    expect(main).toMatch(/answer\('activity:known', \(name\) => activityOf\(name\)\);/);
  });

  // The app opens an address outside itself in one place only: the function `open`. The engine
  // makes each address that it gets, from the name of a project and a number, and the page of
  // the app gives no part of one. Only an address of the web or of a mail gets out.
  it('opens no address outside the app but the four that the engine makes itself', () => {
    // A comment can hold the same words, so only the code is read.
    const main = read('main/index.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

    expect(all(main, /\bshell\.(\w+)\(/g)).toEqual(['openExternal']);
    // The import and that one use: nothing takes `shell` under another name.
    expect(main.match(/\bshell\b/g)).toHaveLength(2);
    expect(main).toMatch(
      /function open\(address: string \| null\): Promise<boolean> \{\s+if \(!address \|\| !opensOutside\(address\)\) return false;\s+await shell\.openExternal\(address\);\s+return true;\s+\}/,
    );

    const calls = [
      ...main.matchAll(/answer\('([^']+)', \(name, id\) => open\((\w+)\(name, id\)\)\);/g),
    ].map(([, channel, maker]) => [channel, maker]);
    expect(calls).toEqual([
      ['forge:page', 'page'],
      ['signal:mail', 'letter'],
      ['signal:page', 'source'],
    ]);
    // The fourth is a conversation at Gmail. The page gives its number, and the engine makes the
    // address from that and from the address of the owner.
    const talk = "answer('mailbox:page', (service, id) => open(talkAt(service, id, mailOf())));";
    expect(main).toContain(talk);
    // `open` is named where it is written and in these four calls, and nowhere else.
    expect(main.match(/\bopen\b/g)).toHaveLength(1 + calls.length + 1);
    expect(main).toMatch(/import \{[^}]*\bpage as talkAt\b[^}]*\} from '\.\/engine\/mailbox';/);
    // The three that make an address are the engine's own.
    expect(main).toMatch(/import \{[^}]*\bpage\b[^}]*\} from '\.\/engine\/forge';/);
    expect(main).toMatch(
      /import \{[^}]*\bletter\b[^}]*\bsource\b[^}]*\} from '\.\/engine\/signal';/,
    );
  });

  // Electron grants a page all that it asks for when nobody listens.
  it('shuts in the session of the page before there is a window', () => {
    const main = read('main/index.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

    expect(main).toMatch(/function start\(\): void \{\s+shutIn\(session\.defaultSession\);/);
  });

  it('lets the page ask which services are on for a project, and turn GitHub, Gmail and page speed', () => {
    for (const channel of [
      'services:known',
      'services:github',
      'services:gmail',
      'services:speed',
    ]) {
      expect(asked).toContain(channel);
      expect(answered).toContain(channel);
    }
  });

  it('lets the page ask for the release switch of a project, turn it, and name its script', () => {
    for (const channel of ['release:known', 'release:turn', 'release:script']) {
      expect(asked).toContain(channel);
      expect(answered).toContain(channel);
    }
  });

  it('lets the page turn the five switches of Helm: its own, and the ones for Forge, Radar, Beacon and Signal', () => {
    for (const channel of [
      'helm:known',
      'helm:turn',
      'helm:forge',
      'helm:radar',
      'helm:beacon',
      'helm:signal',
      'helm:round',
    ]) {
      expect(asked).toContain(channel);
      expect(answered).toContain(channel);
    }
  });

  // The engine takes a plain yes or no for a project that owes the question, and nothing else.
  it('gives the answer of the user about Forge to the engine as the page sent it', () => {
    const main = read('main/index.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

    expect(main).toContain("answer('helm:answer', (name, start) => agree(name, start));");
    // The import and that one use: nothing else in the app can agree for the user.
    expect(main.match(/\bagree\b/g)).toHaveLength(2);
    expect(read('preload/index.ts')).toContain(
      "answer: (name, start) => ipcRenderer.invoke('helm:answer', name, start),",
    );
  });

  it('lets the page ask what is known of Beacon, have it run, and have it work on a content task', () => {
    expect(asked).toContain('beacon:known');
    expect(asked).toContain('beacon:run');
    expect(asked).toContain('beacon:work');
    expect(answered).toContain('beacon:known');
    expect(answered).toContain('beacon:run');
    expect(answered).toContain('beacon:work');
  });

  it('lets the page add an agent of the owner, change it, remove it, have it run, and choose when Helm does and what it reads', () => {
    for (const channel of [
      'agents:known',
      'agents:add',
      'agents:change',
      'agents:remove',
      'agents:pace',
      'agents:reads',
      'agents:run',
    ]) {
      expect(asked).toContain(channel);
      expect(answered).toContain(channel);
    }
  });

  it('lets the page ask what is known of Signal, have it run, mark a draft, and open its mail and its page', () => {
    for (const channel of [
      'signal:known',
      'signal:run',
      'signal:mark',
      'signal:mail',
      'signal:page',
    ]) {
      expect(asked).toContain(channel);
      expect(answered).toContain(channel);
    }
  });

  it('lets the page connect Gmail or Resend, ask what is connected, remove it, and send one draft', () => {
    for (const channel of ['mail:known', 'mail:connect', 'mail:remove', 'signal:send']) {
      expect(asked).toContain(channel);
      expect(answered).toContain(channel);
    }
  });

  it('lets the page ask for the Mailbox of a project, read a conversation, answer in it, and open it at its service', () => {
    for (const channel of ['mailbox:known', 'mailbox:read', 'mailbox:answer', 'mailbox:page']) {
      expect(asked).toContain(channel);
      expect(answered).toContain(channel);
    }
  });

  // The page gives a secret once, to connect. What reads one again is handed to the function that
  // gives an email to a server and to the ones that read the mail of the owner, and to nothing
  // else, so no answer to the page can hold one.
  it('can read a secret of the owner for four uses only: to send a draft, to read the inbox for an agent, to read the Mailbox, and to send an answer from it', () => {
    const main = read('main/index.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

    // The import, and the three calls inside `vault`.
    expect(all(main, /\bsafeStorage\.(\w+)\(/g)).toEqual([
      'isAsyncEncryptionAvailable',
      'encryptStringAsync',
      'decryptStringAsync',
    ]);
    expect(main.match(/\bsafeStorage\b/g)).toHaveLength(4);
    const vault = /const vault: Vault = \{[\s\S]*?\n\};/.exec(main)?.[0] ?? '';
    expect(vault.match(/\bsafeStorage\b/g)).toHaveLength(3);

    // `vault` is named where it is written, in these two channels, in the run of an agent of the
    // owner, and in the doors of the Mailbox, three for each service, and nowhere else.
    expect(main).toContain("answer('mail:connect', (form) => connectMail(form, vault));");
    expect(main).toMatch(
      /answer\('signal:send', \(name, id, service\) =>\s+send\(name, id, service, \(\.\.\.email\) => post\(\.\.\.email, vault\)\),?\s+\);/,
    );
    expect(main).toMatch(
      /const startAgent = \(name: unknown, id: unknown\) =>\s+runAgent\(name, id, \{ inbox: \(terms\) => readMail\(terms, vault\) \}\);/,
    );
    expect(main).toMatch(
      /const doors: Doors = \{\s+gmail: \{\s+list: \(terms\) => conversations\(terms, vault\),\s+read: \(id, terms\) => conversation\(id, terms, vault\),\s+answer: \(id, to, text, terms\) => answerMail\(id, to, text, terms, vault\),\s+\},\s+resend: \{\s+list: \(terms, whole\) => threads\(terms, whole, vault\),\s+read: \(id, terms, whole\) => thread\(id, terms, whole, vault\),\s+answer: \(id, to, text, terms, whole\) => respond\(id, to, text, terms, whole, vault\),\s+\},\s+\};/,
    );
    expect(main.match(/\bvault\b/g)).toHaveLength(10);
    // The door that sends an answer is used in one channel, with what the page gave and no more.
    expect(main).toMatch(
      /answer\('mailbox:answer', \(name, service, id, to, text\) =>\s+answerTalk\(name, service, id, to, text, doors\),?\s+\);/,
    );
    expect(main.match(/\banswerTalk\b/g)).toHaveLength(2);
    expect(main.match(/\banswerMail\b/g)).toHaveLength(2);
    expect(main.match(/\breadMail\b/g)).toHaveLength(2);
    expect(main).toMatch(
      /import \{[^}]*\bpost,\s+read as readMail\b[^}]*\} from '\.\/engine\/mail';/,
    );
    expect(main).toMatch(/import \{[^}]*\bsend\b[^}]*\} from '\.\/engine\/signal';/);
  });

  // The engine has a run of its own for each way to begin one, and that one can read no mail.
  it('has an agent of the owner run with the inbox, whoever starts it: the page, or Helm', () => {
    const main = read('main/index.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

    expect(main).toContain("answer('agents:run', (name, id) => startAgent(name, id));");
    expect(main).toMatch(
      /answer\('helm:round', \(name\) =>\s+round\(name, \{ agent: startAgent, radar: startRadar, beacon: startBeacon \}\),?\s+\);/,
    );
    expect(main).toContain(
      'watch(() => void tick({ agent: startAgent, radar: startRadar, beacon: startBeacon }), strain);',
    );
    // Without this call Helm hears nothing of the sleep of the Mac, and `strain` nothing of its heat.
    expect(main).toMatch(/follow\(powerMonitor\);\s+watch\(/);
    // Each of the three is named in its import and in that one place, and nowhere else.
    for (const name of ['round', 'tick', 'watch', 'runAgent']) {
      const uses = main.match(new RegExp(`(?<!')\\b${name}\\b(?!')`, 'g'));
      expect(uses, name).toHaveLength(2);
    }
  });

  // A project that is added starts by itself. Its first round is one of Helm like any other, so it
  // needs the same three. `add` and `read` of the engine's other files start nothing.
  it('starts a new project from the main process, with what each round of Helm gets', () => {
    const main = read('main/index.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

    expect(main).toMatch(/import \{ add, known, read \} from '\.\/engine\/start';/);
    expect(main).toContain(
      'const alone = { helm: { agent: startAgent, radar: startRadar, beacon: startBeacon } };',
    );
    expect(main).toContain("answer('projects:add', (link) => add(link, alone));");
    expect(main).toContain(
      "answer('projects:read', (name, going) => read(name, alone, going === true));",
    );
    expect(main).toContain("answer('projects:known', (name) => known(name));");
    expect(read('preload/index.ts')).toContain(
      "read: (name, going) => ipcRenderer.invoke('projects:read', name, going),",
    );
  });

  it('gives the address of the live page to the engine as the page sent it, with the switch', () => {
    const main = read('main/index.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

    expect(main).toContain(
      "answer('services:speed', (name, on, url) => turnSpeed(name, on, url));",
    );
    expect(read('preload/index.ts')).toContain(
      "speed: (name, on, url) => ipcRenderer.invoke('services:speed', name, on, url),",
    );
  });

  // The run of Radar in the engine can measure nothing by itself: a window takes Electron. The test
  // above holds that Helm starts Radar with it too, by hand and by its timer.
  it('has Radar run with what measures the live page, whoever starts it: the page, or Helm', () => {
    const main = read('main/index.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

    expect(main).toMatch(/import \{ measure \} from '\.\/speed';/);
    expect(main).toContain('const startRadar = (name: unknown) => radar(name, { measure });');
    expect(main).toContain("answer('board:run', (name) => startRadar(name));");
    // The import and that one use: no other agent is started with it, and the page has no way to it.
    expect(main.match(/\bmeasure\b/g)).toHaveLength(2);
    // Helm gets the run under this name too, and its switch for Radar has a channel. Neither is
    // another way to start one.
    expect(main.match(/(?<!\/|'helm:)\bradar\b(?!:)/g)).toHaveLength(2);
  });

  // A message can start a run. The chat gets the three that each round of Helm gets, so such a run
  // measures the live page, asks a search engine and reads the inbox like any other. The tests
  // above and below hold that nothing starts an agent in another way.
  it('lets the page chat with an agent, and starts a run for a message with what Helm starts it with', () => {
    const main = read('main/index.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

    for (const channel of ['known', 'send', 'answered', 'allow', 'forget']) {
      expect(asked).toContain(`chat:${channel}`);
      expect(answered).toContain(`chat:${channel}`);
    }
    expect(main).toContain(
      "answer('chat:send', (name, to, text) => sendChat(name, to, text, alone.helm));",
    );
    expect(main).toContain(
      "answer('chat:allow', (name, id, at) => allow(name, id, at, alone.helm));",
    );
    // The page gives a message, and the number of a chat or of an agent. It gives no way to run.
    expect(read('preload/index.ts')).toContain(
      "send: (name, to, text) => ipcRenderer.invoke('chat:send', name, to, text),",
    );
  });

  // The run of Beacon in the engine asks no search engine by itself: without what asks one, it is
  // the check of the pages alone. The same holds for what looks at the live site. The tests above
  // hold that Helm and a new project start Beacon with both too.
  it('has Beacon run with what asks a search engine and what looks at the live site, whoever starts it: the page, or Helm', () => {
    const main = read('main/index.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

    expect(main).toMatch(/import \{ suggest \} from '\.\/engine\/suggest';/);
    expect(main).toMatch(/import \{ site \} from '\.\/engine\/seo';/);
    expect(main).toContain(
      'const startBeacon = (name: unknown) => runBeacon(name, { suggest, site: site() });',
    );
    expect(main).toContain("answer('beacon:run', (name) => startBeacon(name));");
    // The import and that one use, of each: nothing else reaches a search engine through it, the
    // page has no way to it, and Beacon has no run without it.
    expect(main.match(/\bsuggest\b(?!')/g)).toHaveLength(2);
    expect(main.match(/\brunBeacon\b/g)).toHaveLength(2);
  });
});
