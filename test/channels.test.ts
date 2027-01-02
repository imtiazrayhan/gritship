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
// A comment can hold the same words, so only the code is read.
const main = read('main/index.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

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

  it('runs no text as code in the page', () => {
    expect(read('main/index.ts')).not.toMatch(/executeJavaScript/);
  });

  // Electron has a way to answer without the check of `answer`. Nothing uses it.
  it('answers only through the check of who asks', () => {
    expect(all(read('main/index.ts'), /ipcMain\.(\w+)\(/g)).toEqual(['handle']);
  });

  // What the tools said last lets the page go on before they are asked. The app may not go on
  // before it has the PATH of the Terminal, so nothing but the answer of `ai:state` may fill it.
  it('remembers what the AI tools said only from the question that waits for the PATH', () => {
    expect(main).toContain("answer('ai:known', () => tools.known());");
    expect(main).toMatch(
      /answer\('ai:state', async \(\) => \{\s+await path;\s+return tools\.state\(\);\s+\}\);/,
    );
    // The import and that one use: the tools are asked through what remembers their answer.
    expect(main.match(/\baiState\b/g)).toHaveLength(2);
    expect(all(main, /\btools\.(\w+)\(/g)).toEqual(['known', 'state']);
  });

  it('lets the page ask what the agents did in a project', () => {
    // By its own name: many parts of the engine have a function `known`.
    expect(main).toMatch(/import \{ known as activityOf \} from '\.\/engine\/activity';/);
    expect(main).toMatch(/answer\('activity:known', \(name\) => activityOf\(name\)\);/);
  });

  // The app opens an address outside itself in one place only: the function `open`. The engine
  // makes each address that it gets, from the name of a project and a number, or takes it from
  // GitHub, as for a preview. The page of the app gives no part of one. Only an address of the web or of a mail gets out.
  it('opens no address outside the app but the six that the engine gives it', () => {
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
      ['sentinel:page', 'pullPage'],
      ['forge:page', 'page'],
      ['signal:mail', 'letter'],
      ['signal:page', 'source'],
    ]);
    // The fifth is a conversation at Gmail. The page gives its number, and the engine makes the
    // address from that and from the address of the owner.
    const talk = "answer('mailbox:page', (service, id) => open(talkAt(service, id, mailOf())));";
    expect(main).toContain(talk);
    // The sixth is the preview of a change. Its address comes from GitHub, and the engine holds it
    // to a page of the web. The page of the app hears only whether there is one.
    const flat = main.replace(/\s+/g, ' ');
    const asks = 'const found = await preview(name, id);';
    const there = "found && typeof found === 'object'";
    expect(flat).toContain(
      `answer('forge:preview', async (name, id) => { ${asks} return ${there} ? (found.build ? 'build' : 'ready') : found; });`,
    );
    expect(flat).toContain(
      `answer('forge:visit', async (name, id) => { ${asks} return open(${there} ? found.url : null); });`,
    );
    expect(main).toMatch(/import \{[^}]*\bpreview\b[^}]*\} from '\.\/engine\/forge';/);
    // `open` is named where it is written and in these six calls, and nowhere else.
    expect(main.match(/\bopen\b/g)).toHaveLength(1 + calls.length + 2);
    expect(main).toMatch(/import \{[^}]*\bpage as talkAt\b[^}]*\} from '\.\/engine\/mailbox';/);
    // The four that make an address are the engine's own.
    expect(main).toMatch(/import \{[^}]*\bpullPage\b[^}]*\} from '\.\/engine\/sentinel';/);
    expect(main).toMatch(/import \{[^}]*\bpage\b[^}]*\} from '\.\/engine\/forge';/);
    expect(main).toMatch(
      /import \{[^}]*\bletter\b[^}]*\bsource\b[^}]*\} from '\.\/engine\/signal';/,
    );
  });

  // Electron grants a page all that it asks for when nobody listens.
  it('shuts in the session of the page before there is a window', () => {
    expect(main).toMatch(/function start\(\): void \{\s+shutIn\(session\.defaultSession\);/);
  });

  // The engine takes a plain yes or no for a project that owes the question, and nothing else.
  it('gives the answer of the user about Forge to the engine as the page sent it', () => {
    expect(main).toContain("answer('helm:answer', (name, start) => agree(name, start));");
    // The import and that one use: nothing else in the app can agree for the user.
    expect(main.match(/\bagree\b/g)).toHaveLength(2);
    expect(read('preload/index.ts')).toContain(
      "answer: (name, start) => ipcRenderer.invoke('helm:answer', name, start),",
    );
  });

  // The page supplies mail credentials once. The Google key stays in the main process.
  // Neither kind of credential belongs in an answer to the page.
  it('limits keychain access to product outcomes, Pulse and four mail uses: to send a draft, to read the inbox for an agent, to read the Mailbox, and to send an answer from it', () => {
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
    // owner, in the shared options of the Mailbox, and for Pulse and product outcomes outside mail.
    expect(main).toContain(
      "answer('mail:connect', (form, project) => connectMail(form, { ...vault, project }));",
    );
    expect(main).toMatch(
      /const sendFrom =\s*\(name: unknown\): Post =>\s*\(\.\.\.email\) =>\s*post\(\.\.\.email, \{ \.\.\.vault, project: name \}\);/,
    );
    expect(main).toContain(
      "answer('signal:send', (name, id, service) => send(name, id, service, sendFrom(name)));",
    );
    expect(main.match(/\bsendFrom\b/g)).toHaveLength(3);
    expect(main).toMatch(
      /mailOf\(undefined, name\)\.some\(\(s\) => sameSender\(sender, s\)\) \? sendFrom\(name\) : undefined;/,
    );
    expect(main).toMatch(
      /const startAgent = \(name: unknown, id: unknown\) =>\s+runAgent\(name, id, \{ inbox: \(terms\) => readMail\(terms, vault\) \}\);/,
    );
    // A single scoped object carries the keychain methods into exactly the original six calls.
    expect(main).toContain(`const doors = (project: unknown, only?: Draft): Doors => {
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
};`);
    expect(main).toContain('read: (name) => mailboxOf(name, doors(name)),');
    expect(main).toContain(
      'changeOutreach(name, action, (only) => mailboxOf(name, doors(name, only)))',
    );
    expect(main).toContain("answer('mailbox:known', (name) => mailboxOf(name, doors(name)));");
    expect(main).toContain(
      "answer('mailbox:read', (name, service, id) => talk(name, service, id, doors(name)));",
    );
    expect(main).toContain('const searchPulse = pulse(vault);');
    expect(main).toContain('const productOutcomes = outcomes(vault);');
    expect(main).toContain('void jobs.track(productOutcomes.scheduled(name));');
    expect(main.match(/\bvault\b/g)).toHaveLength(7);
    // The door that sends an answer is used in one channel, with what the page gave and no more.
    expect(main).toMatch(
      /answer\('mailbox:answer', \(name, service, id, to, text\) =>\s+answerTalk\(name, service, id, to, text, doors\(name\)\),?\s+\);/,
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
    expect(main).toContain("answer('agents:run', (name, id) => startAgent(name, id));");
    expect(main).toMatch(
      /answer\('helm:round', \(name\) =>\s+round\(name, \{ agent: startAgent, radar: startRadar, beacon: startBeacon \}\),?\s+\);/,
    );
    expect(main).toMatch(
      /watch\(\s*\(\) => \{\s*void tick\(\{\s*\.\.\.alone\.helm,\s*pulse: startPulse,\s*resume: \(name\) => read\(name, alone\),?\s*\}\);\s*if \(!jobs\.waiting\) void jobs\.track\(checkMail\(\)\);\s*\},\s*strain,?\s*\);/,
    );
    // Without this call Helm hears nothing of the sleep of the Mac, and `strain` nothing of its heat.
    expect(main).toMatch(/follow\(powerMonitor\);\s+watch\(/);
    // Each of the four is named in its import and in that one place, and nowhere else.
    for (const name of ['round', 'tick', 'watch', 'runAgent']) {
      const uses = main.match(new RegExp(`(?<!')\\b${name}\\b(?!')`, 'g'));
      expect(uses, name).toHaveLength(2);
    }
  });

  // A project that is added starts by itself. Its first round is one of Helm like any other, so it
  // needs the same three. `add` and `read` of the engine's other files start nothing.
  it('starts a new project from the main process, with what each round of Helm gets', () => {
    expect(main).toMatch(/import \{ add, known, read, resumeOne \} from '\.\/engine\/start';/);
    expect(main).toMatch(
      /const alone = \{\s*helm: \{\s*agent: startAgent, radar: startRadar, beacon: startBeacon, post: selectedSender,?\s*\},?\s*\};/,
    );
    expect(main).toContain(
      "answer('projects:add', (link, liveUrl, choice) => add(link, alone, liveUrl, choice));",
    );
    expect(read('preload/index.ts')).toContain(
      "add: (link, liveUrl, choice) => ipcRenderer.invoke('projects:add', link, liveUrl, choice),",
    );
    expect(main).toContain(
      "answer('projects:read', (name, going) => read(name, alone, going === true));",
    );
    expect(main).toContain("answer('projects:known', (name) => known(name));");
    expect(main).toMatch(
      /answer\('helm:resume', \(name, another\) => \{\s*resumeOne\(name, alone, undefined, another\);\s*return helmOf\(name\);\s*\}\);/,
    );
    expect(read('preload/index.ts')).toContain(
      "resume: (name, another) => ipcRenderer.invoke('helm:resume', name, another),",
    );
    expect(read('preload/index.ts')).toContain(
      "read: (name, going) => ipcRenderer.invoke('projects:read', name, going),",
    );
  });

  it('asks for another review through the investigation with the task and usage from Harbor', () => {
    expect(read('preload/index.ts')).toContain(
      "reviewAgain: (name, task, used) => ipcRenderer.invoke('helm:review-again', name, task, used),",
    );
    expect(main).toMatch(
      /answer\('helm:review-again', \(name, task, used\) => \{\s*resumeOne\(name, alone, \{ task, used \}\);\s*return helmOf\(name\);\s*\}\);/,
    );
  });

  it('gives the address of the live page to the engine as the page sent it, with the switch', () => {
    expect(main).toContain(
      "answer('services:speed', (name, on, url) => turnSpeed(name, on, url));",
    );
    expect(read('preload/index.ts')).toContain(
      "speed: (name, on, url) => ipcRenderer.invoke('services:speed', name, on, url),",
    );
  });

  // The run of Radar in the engine can measure nothing by itself: a window takes Electron. The test
  // above holds that Helm starts Radar with it too, by hand and by its timer.
  it('passes live page checks to every Radar run and accepts an investigation only from Helm', () => {
    expect(main).toMatch(/import \{ browse, measure \} from '\.\/speed';/);
    expect(main).toContain("import type { Investigation } from './engine/investigation';");
    expect(main).toContain(
      'const startRadar = (name: unknown, investigation?: Investigation) =>\n' +
        '  radar(name, { measure, journey: checks.scheduled, investigation });',
    );
    expect(main).toContain("answer('board:run', (name) => startRadar(name));");
    // The import and that one use: no other agent is started with it, and the page has no way to it.
    expect(main).toContain('const checks = browserChecks(browse);');
    expect(main).toContain('void jobs.track(checks.scheduled(name));');
    expect(main.match(/\bmeasure\b/g)).toHaveLength(2);
    // Helm gets the run under this name too, and its switch for Radar has a channel. Neither is
    // another way to start one.
    expect(main.match(/(?<!\/|'helm:)\bradar\b(?!:)/g)).toHaveLength(2);
  });

  // A message can start a run. The chat gets the three that each round of Helm gets, so such a run
  // measures the live page, asks a search engine and reads the inbox like any other. The tests
  // above and below hold that nothing starts an agent in another way.
  it('requires confirmation in desktop chat and passes the same tools as Helm to approved runs', () => {
    expect(main).toMatch(
      /answer\('chat:send', \(name, to, text\) =>\s+sendChat\(name, to, text, \{ \.\.\.alone\.helm, confirmActions: true, changed: notifyChanged \}\),?\s+\);/,
    );
    expect(main).toContain(
      "answer('chat:allow', (name, id, at, choice) => allow(name, id, at, alone.helm, choice));",
    );
    expect(read('preload/index.ts')).toContain(
      "allow: (name, chat, at, choice) => ipcRenderer.invoke('chat:allow', name, chat, at, choice),",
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
