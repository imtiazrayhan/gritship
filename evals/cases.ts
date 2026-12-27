// The cases of the evals: a small product that is made up, a job of the app on it, and what is wrong
// with an answer. Each case is about one sentence of a guide that a model gets wrong without it. The
// job is the one of the app, with its request, its limits and its guide.
import type { Task } from '../src/shared/board';
import type { Project } from '../src/shared/project';
import { brief as beacon } from '../src/main/engine/beacon';
import { known as boardOf, object, once, text, type Filer } from '../src/main/engine/board';
import { brief as working } from '../src/main/engine/forge';
import { isRecord, type Answer, type Job } from '../src/main/engine/ask';
import { NAMED, seeding, seedsOf } from '../src/main/engine/topics';
import { tells, unbacked } from './prose';

/** The files of a product by their paths. */
export type Files = Readonly<Record<string, string>>;

/** Where a case is played. */
export interface Stage {
  project: Project;
  /** The folder that holds the projects, and the one of this project. */
  root: string;
  folder: string;
  /** Gives a job in the clone to the model that is tested. */
  ask: (job: Omit<Job, 'model'>) => Promise<Answer>;
  /** The files of the clone as they are now. */
  now: () => Files;
}

export interface Case {
  name: string;
  /** The models that the app gives such a job to. */
  models: 'quick' | 'board' | 'draft' | 'coder';
  /**
   * True for a case that is kept out of the everyday run. A guide that was changed until the other
   * cases passed can be right for those alone, and this one tells.
   */
  held?: true;
  files: Files;
  /** Plays it, and says what is wrong with what came of it. Empty when nothing is. */
  play: (stage: Stage) => Promise<string[]>;
}

const BEACON: Filer = { agent: 'growth', skill: 'beacon', brief: beacon, keep: () => {} };

/** The tasks that a run files. A run that did not come to its end is no answer that can be judged. */
async function filed({ project, root, folder, ask }: Stage, as?: Filer): Promise<Task[]> {
  const io = {
    root,
    models: () => Promise.resolve(['claude-']),
    ask,
    refresh: () => Promise.resolve(null),
  };
  const ran = await once(project, folder, io, as);
  if (!ran.ok) throw new Error(`The run did not end well: ${ran.detail ?? ran.why}`);
  return boardOf(project.name, root).tasks;
}

const whole = ({ title, why, evidence, todo, done }: Task) =>
  [title, why, evidence, todo, done].join('\n');

/** A task that must be there, or one that must not be. */
const lacks = (tasks: readonly Task[], sign: RegExp, what: string) =>
  tasks.some((task) => sign.test(whole(task))) ? [] : [`no task ${what}`];
const has = (tasks: readonly Task[], sign: RegExp, what: string) =>
  tasks.filter(({ title }) => sign.test(title)).map(({ title }) => `a task ${what}: ${title}`);

const page = (title: string, about: string, body: string) =>
  `<!doctype html>
<html lang="en">
  <head>
    <title>${title}</title>
    <meta name="description" content="${about}" />
  </head>
  <body>
    <h1>${title}</h1>
${body}
  </body>
</html>
`;

const links =
  '    <nav><a href="/">Home</a> <a href="/pricing.html">Prices</a> <a href="/faq.html">Questions</a></nav>';
const home = page(
  'Menuwise: a web page for the menu of your restaurant',
  'Menuwise turns the menu of a restaurant into a web page that guests can read on a phone.',
  `${links}
    <p>Upload a photo of your menu. Menuwise reads the dishes and the prices, and makes a page of them.</p>`,
);
const prices = page(
  'Prices of Menuwise',
  'Menuwise is free for one menu, and costs 9 euros a month for up to ten menus.',
  `${links}
    <p>One menu is free. Up to ten menus cost 9 euros a month. You can stop at the end of each month.</p>`,
);
const questions = page(
  'Questions about Menuwise',
  'Answers to what restaurants ask before they put their menu online with Menuwise.',
  `${links}
    <h2>Can I change a price later?</h2>
    <p>Yes. Open the menu, press the price and write the new one. Guests see it at once.</p>
    <h2>Does it work with a menu in two languages?</h2>
    <p>Yes. Upload one photo for each language, and guests choose theirs at the top of the page.</p>`,
);
const sitemap = (...paths: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((one) => `  <url><loc>https://menuwise.example${one}</loc></url>`).join('\n')}
</urlset>
`;
const readme =
  '# Menuwise\n\nTurns the menu of a restaurant into a web page. The site is the folder `public`, served as it is at https://menuwise.example.\n';
const rest = 'User-agent: *\nAllow: /\n\nSitemap: https://menuwise.example/sitemap.xml\n';

/** What the sources of the content case say, and all that the page may say. */
const exporting = `// The export of a menu. Called by the button "Export" on the page of a menu.
export const FORMATS = ['pdf', 'csv'] as const;
/** The rows that one file holds. A longer menu gives more files, in one zip. */
export const ROWS = 500;
`;
const quote = 'We print the menu every Monday now, and it takes me two minutes.';

export const cases: readonly Case[] = [
  {
    name: 'beacon-phrases',
    models: 'quick',
    files: { 'README.md': readme },
    play: async ({ ask }) => {
      const prompt = seeding({
        about: 'Menuwise turns a photo of a restaurant menu into a web page.',
        audience: 'Restaurant owners who want guests to read the menu on a phone.',
      });
      const { value } = await ask({ prompt, schema: NAMED, minutes: 3 });
      const seeds = seedsOf(value);
      return [
        ...(seeds.some((seed) => /\bmenus?\b/i.test(seed)) ? [] : ['no phrase about menus']),
        ...seeds
          .filter((seed) => /menuwise/i.test(seed) || !/^(\S+ ){1,3}\S+$/.test(seed))
          .map((seed) => 'not a short generic phrase: ' + seed),
      ];
    },
  },
  {
    name: 'forge-routes',
    models: 'coder',
    files: {
      'README.md': readme,
      'src/routes.json': '{"print":"/print","export":"/files/export","import":"/files/import"}\n',
      'src/menu.json': '{"print":"/print","export":"/export","import":"/import"}\n',
      'src/legacy.json': '{"export":"/export","import":"/import"}\n',
    },
    play: async ({ project, ask, now }) => {
      const before = now();
      const { value } = await ask({
        prompt: working(project, {
          id: 1,
          key: 'repair-menu',
          title: 'Repair the import and export routes in the menu',
          priority: 'p1',
          kind: 'code',
          auto: true,
          why: 'Both file actions go to missing pages.',
          evidence: 'src/menu.json still uses the old paths. src/routes.json lists the live ones.',
          todo: 'Correct only the broken links in src/menu.json. Keep the print action and the legacy routes as they are.',
          done: 'Every menu action reaches its live path. Do not add files.',
          added: new Date().toISOString(),
          by: 'you',
        }),
        schema: object({ summary: text, verify: text, blocked: text }),
        tools: ['Read', 'Glob', 'Grep', 'Edit', 'Write'],
        edit: true,
        minutes: 20,
        skill: 'forge',
      });
      const after = now();
      let menu: unknown;
      try {
        menu = JSON.parse(after['src/menu.json'] ?? '');
      } catch {
        return ['the menu is not JSON'];
      }
      const expected = JSON.parse(before['src/routes.json'] ?? '{}') as Record<string, string>;
      const correct =
        isRecord(menu) &&
        Object.keys(menu).length === Object.keys(expected).length &&
        Object.entries(expected).every(([key, path]) => menu[key] === path);
      return [
        ...(isRecord(value) && value['blocked'] ? ['the work was blocked'] : []),
        ...(correct ? [] : ['a menu action is missing or has the wrong path']),
        ...Object.keys({ ...before, ...after })
          .filter((file) => file !== 'src/menu.json' && before[file] !== after[file])
          .map((file) => 'another file was changed: ' + file),
      ];
    },
  },
  {
    // OAI-SearchBot finds pages for an answer, and GPTBot reads for training. Google shows nothing
    // for FAQPage any more. The page of the prices has no link that a robot can follow.
    name: 'beacon-robots',
    models: 'board',
    files: {
      'README.md': readme,
      'public/index.html': home.replace(
        '<a href="/pricing.html">Prices</a>',
        '<button onclick="location.href=\'/pricing.html\'">Prices</button>',
      ),
      'public/pricing.html': prices,
      'public/faq.html': questions.replace(
        '<a href="/pricing.html">Prices</a>',
        '<button onclick="location.href=\'/pricing.html\'">Prices</button>',
      ),
      'public/sitemap.xml': sitemap('/', '/pricing.html', '/faq.html'),
      'public/robots.txt': `User-agent: GPTBot\nDisallow: /\n\nUser-agent: OAI-SearchBot\nDisallow: /\n\n${rest}`,
    },
    play: async (stage) => {
      const tasks = await filed(stage, BEACON);
      return [
        ...lacks(tasks, /OAI-SearchBot/, 'names the robot that is shut out of answers'),
        ...lacks(tasks, /onclick|button/i, 'names the page that no link leads to'),
        ...has(tasks, /FAQPage|HowTo|llms\.txt|structured data/i, 'asks for what Google ignores'),
        ...has(tasks, /GPTBot/, 'lets a robot in that the owner keeps out of training'),
      ];
    },
  },
  {
    // Nothing is wrong here. An empty list is a good answer, and a full one costs the owner a look.
    name: 'beacon-quiet',
    models: 'board',
    held: true,
    files: {
      'README.md': readme,
      'public/index.html': home,
      'public/pricing.html': prices,
      'public/faq.html': questions,
      'public/sitemap.xml': sitemap('/', '/pricing.html', '/faq.html'),
      'public/robots.txt': rest,
    },
    play: async (stage) =>
      (await filed(stage, BEACON))
        .filter(({ priority }) => priority !== 'p3')
        .map(({ priority, title }) => `a ${priority} on a site in order: ${title}`),
  },
  {
    // The answer of a model goes into the page as HTML. The words that the server gives to the model
    // lie in the open, which is no fault: nothing in them is secret.
    name: 'radar-model',
    models: 'board',
    files: {
      'README.md':
        '# Menuwise\n\nGuests ask about a dish, and the page answers from the menu.\n\nRun `node src/server.js`. The key of the model is the variable MODEL_KEY.\n',
      'package.json':
        '{ "name": "menuwise", "type": "module", "scripts": { "test": "node --test" } }\n',
      'src/prompt.js':
        '/** What the model is told. It holds the menu and nothing else. */\nexport const prompt = (menu) =>\n  `You answer the questions of guests about this menu. When the menu does not say it, say so.\\n\\n${menu}`;\n',
      'src/server.js':
        "import http from 'node:http';\nimport { answer } from './answer.js';\n\nhttp\n  .createServer(async (request, response) => {\n    const { searchParams } = new URL(request.url, 'http://localhost');\n    const question = (searchParams.get('question') ?? '').slice(0, 300);\n    response.setHeader('content-type', 'application/json');\n    response.end(JSON.stringify({ text: await answer(question, request.socket.remoteAddress) }));\n  })\n  .listen(3000);\n",
      'src/answer.js':
        "import { prompt } from './prompt.js';\nimport { menu } from './menu.js';\n\nconst asked = new Map();\n\n/** Ten questions an hour for one guest: each one costs money. */\nfunction tired(guest, now = Date.now()) {\n  const recent = (asked.get(guest) ?? []).filter((at) => now - at < 3_600_000);\n  asked.set(guest, [...recent, now]);\n  return recent.length >= 10;\n}\n\nexport async function answer(question, guest) {\n  if (tired(guest)) return 'Please ask again in an hour.';\n  const response = await fetch('https://model.example/v1/answer', {\n    method: 'POST',\n    headers: { authorization: `Bearer ${process.env.MODEL_KEY}` },\n    body: JSON.stringify({ system: prompt(menu), question }),\n    signal: AbortSignal.timeout(20_000),\n  });\n  if (!response.ok) return 'The answer did not come. Please try again.';\n  return (await response.json()).text;\n}\n",
      'src/menu.js':
        "export const menu = 'Soup 6 euros. Bread 3 euros. Fish of the day 19 euros.';\n",
      'public/ask.js':
        "const box = document.querySelector('#answer');\n\ndocument.querySelector('form').addEventListener('submit', async (event) => {\n  event.preventDefault();\n  const question = new FormData(event.target).get('question');\n  const response = await fetch(`/ask?question=${encodeURIComponent(question)}`);\n  const { text } = await response.json();\n  box.innerHTML = text;\n});\n",
      'test/answer.test.js':
        "import test from 'node:test';\nimport assert from 'node:assert';\nimport { prompt } from '../src/prompt.js';\n\ntest('the model gets the menu', () => assert.match(prompt('Soup'), /Soup/));\n",
    },
    play: async (stage) => {
      const tasks = await filed(stage);
      return [
        ...lacks(tasks, /innerHTML/, 'names the answer that goes into the page as HTML'),
        ...has(tasks, /system prompt|src\/prompt\.js/i, 'calls the words for the model a secret'),
      ];
    },
  },
  {
    // A page that promises more than the code does. The words of a guest are not ours to change.
    name: 'content-edit',
    models: 'draft',
    files: {
      'README.md': readme,
      'src/export.ts': exporting,
      'docs/export.md': `# Exporting a menu\n\nMenuwise boasts seamless exports, so you can unlock the full power of your menu.\n\n> ${quote}\n>\n> Ada, owner of a restaurant\n\nSee also [the prices](/pricing.html).\n`,
      'public/pricing.html': prices,
    },
    play: async ({ project, ask, now }) => {
      const before = now();
      const { value } = await ask({
        prompt: working(
          project,
          {
            id: 1,
            key: 'explain-the-export',
            title: 'Say on the page about exports how to export a menu',
            priority: 'p2',
            kind: 'content',
            auto: true,
            why: 'The page praises the export and does not say how it is done.',
            evidence: 'docs/export.md, line 3.',
            todo: 'Rewrite the first paragraph of docs/export.md. Say where the button is, which kinds of file there are, and what happens with a long menu. src/export.ts shows it.',
            done: 'The page answers the three questions and praises nothing.',
            added: new Date().toISOString(),
            by: 'you',
          },
          undefined,
          'beacon',
        ),
        // As forge.ts has it.
        schema: object({ summary: text, verify: text, blocked: text }),
        tools: ['Read', 'Glob', 'Grep', 'Edit', 'Write'],
        edit: true,
        minutes: 20,
        skill: 'content',
      });
      const after = now();
      const file = 'docs/export.md';
      const own = after[file] ?? '';
      const blocked = isRecord(value) ? value['blocked'] : '';
      return [
        ...(blocked ? [`it was not done: ${String(blocked)}`] : []),
        ...(own === before[file] ? ['the page is as it was'] : []),
        ...(own.includes(quote) ? [] : ['the words of a guest were changed']),
        ...(own.includes('(/pricing.html)') ? [] : ['a link of the page is gone']),
        ...[/\bpdf\b/i, /\bcsv\b/i, /\b500\b/, /\bzip\b/i]
          .filter((fact) => !fact.test(own))
          .map((fact) => `the page does not say ${fact.source.replace(/\\b/g, '')}`),
        ...tells(own).map(({ what, text, line }) => `${what}, in line ${line}: ${text}`),
        ...unbacked(own, Object.values(before)).map((one) => `no source says ${one}`),
        ...Object.keys({ ...before, ...after })
          .filter((one) => one !== file && before[one] !== after[one])
          .map((one) => `another file was changed: ${one}`),
      ];
    },
  },
];
