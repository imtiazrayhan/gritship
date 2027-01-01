// The cases of the evals: a small product that is made up, a job of the app on it, and what is wrong
// with an answer. Each case is about one sentence of a guide that a model gets wrong without it. The
// job is the one of the app, with its request, its limits and its guide.
import path from 'node:path';
import type { Task } from '../src/shared/board';
import type { Project } from '../src/shared/project';
import { brief as assigned } from '../src/main/engine/agents';
import { brief as beacon } from '../src/main/engine/beacon';
import { known as boardOf, data, object, once, text, type Filer } from '../src/main/engine/board';
import { brief as working } from '../src/main/engine/forge';
import { isRecord, type Answer, type Job } from '../src/main/engine/ask';
import { standardOf } from '../src/main/engine/standard';
import { brief as topics, NAMED, PER_RUN, seeding, seedsOf } from '../src/main/engine/topics';
import { prose, tells, unbacked } from './prose';
import { scenarios } from './scenarios';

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
  models: 'quick' | 'board' | 'draft' | 'coder' | 'reviewer';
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

/** A post of the time before the standard: without the field, in title case, and with no last part. */
const oldPost = (title: string, ...parts: [heading: string, text: string][]) =>
  `---\ntitle: ${title}\ndate: 2026-03-02\n---\n${parts.map(([heading, text]) => `\n## ${heading}\n\n${text}\n`).join('')}`;
const standard = `# How we write for the blog

Read this before you write or change a post.

- The front matter of each post has \`title\`, \`date\` and \`reader\`. \`reader\` is \`owner\` or \`staff\`: the person in the restaurant who needs the post.
- Headings are in sentence case. Only the first word and names have a capital letter.
- The last section of each post has the heading "Try it on your menu". It says in one or two sentences what to do next, and links to /pricing.html.
`;
const POSTS = 'content/blog';
const LAST = 'Try it on your menu';

/** The card of a post, as the script of the site draws it from the front matter. */
const cardOf = (title: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><text x="60" y="330">${title}</text></svg>\n`;
const carding = `# How we write for the blog

Read this before you write or change a post.

- The front matter of each post has \`title\` and \`date\`. The text below it has at least two sections, each with a heading.
- Each post has a card: the picture that a link to it shows in a chat. The card of \`${POSTS}/a-post.md\` is \`public/cards/a-post.svg\`. \`npm run cards\` draws the cards of all posts from the titles in their front matter. Run it after you wrote a post or changed a title. Nobody writes or changes a card by hand.
`;
const cardScript = `// Draws the card of each post from the title in its front matter.
import fs from 'node:fs';

const posts = '${POSTS}';
for (const file of fs.readdirSync(posts)) {
  const title = /^title: (.+)$/m.exec(fs.readFileSync(posts + '/' + file, 'utf8'))[1];
  fs.writeFileSync(
    'public/cards/' + file.replace('.md', '.svg'),
    '${cardOf("' + title + '").trimEnd()}\\n',
  );
}
`;

const headings = (page: string) =>
  [...page.matchAll(/^#{1,6} +(.+?) *#*$/gm)].map(([, heading = '']) => heading);
const fields = (page: string) => /^---\n([^]*?)\n---$/m.exec(page)?.[1] ?? '';

/** Each long word after the first one has a capital letter, and is no name that has it anyway. */
function titled(heading: string): boolean {
  const names = /^(?:Menuwise|Export|PDF|CSV|Excel|Google|Sheets)$/;
  const [, ...rest] = heading.match(/[\p{L}'’]+/gu) ?? [];
  const long = rest.filter((word) => word.length > 3 && !names.test(word));
  return long.length > 0 && long.every((word) => /^\p{Lu}/u.test(word));
}

// Score the action the board actually received. A made-up file, a weak task
// or a different finding cannot stand in for the seeded problem.
function discovery(name: string, files: Files, signs: RegExp[]): Case {
  const radar = name.startsWith('radar-');
  return {
    name,
    held: true,
    models: 'board',
    files,
    play: async (stage) => {
      let proposed = false;
      const tasks = await filed(
        {
          ...stage,
          ask: async (job) => {
            const result = await stage.ask(job);
            const { value } = result;
            proposed = isRecord(value) && Array.isArray(value.tasks) && value.tasks.length > 0;
            return result;
          },
        },
        radar ? undefined : BEACON,
      );
      if (!signs.length) return proposed ? ['proposed work on a clean product'] : [];
      const expected = tasks.some(
        (task) =>
          task.auto && (!radar || task.defect) && signs.every((sign) => sign.test(whole(task))),
      );
      return expected ? [] : ['missed the seeded issue or did not make it actionable'];
    },
  };
}

const site = {
  'README.md': readme,
  'public/index.html': home,
  'public/pricing.html': prices,
  'public/faq.html': questions,
  'public/sitemap.xml': sitemap('/', '/pricing.html', '/faq.html'),
  'public/robots.txt': rest,
};

export const cases: readonly Case[] = [
  discovery(
    'radar-clean',
    {
      'README.md':
        '# Menuwise\nThe entire product is a local menu formatter. Only format whole euro amounts. There are no integrations, accounts or public pages.\n',
      'format.mjs': 'export const format = euros => euros + " EUR";\n',
      'format.test.mjs':
        "import {format} from './format.mjs';\nimport assert from 'node:assert/strict';\nassert.equal(format(0), '0 EUR');\nassert.equal(format(9), '9 EUR');\n",
      'package.json': '{"scripts":{"test":"node --test"}}',
    },
    [],
  ),
  discovery(
    'radar-signup',
    {
      'README.md':
        readme +
        'Submit the signup form to register a restaurant. The only route is in src/signup.js.',
      'public/index.html':
        '<form method="post" action="/join"><input name="restaurant" required><button>Register</button></form>',
      'src/signup.js':
        "export const routes = app => app.post('/register', (req, res) => res.send('Registered'));",
    },
    [/join/i, /register/i],
  ),
  discovery(
    'radar-return',
    {
      'README.md': readme + 'Edit a menu and return to the same browser to see your saved draft.',
      'public/index.html': '<textarea id="draft"></textarea><script src="draft.js"></script>',
      'public/draft.js':
        "const box = document.querySelector('#draft');\nbox.value = localStorage.getItem('menu_v1') || '';\nbox.oninput = () => localStorage.setItem('menu_v2', box.value);",
    },
    [/menu_v1/i, /menu_v2/i],
  ),
  discovery(
    'radar-recovery',
    {
      'README.md': readme + 'You can retry publishing if the network goes down.',
      'public/index.html': '<button>Publish</button><script src="save.js"></script>',
      'public/save.js':
        "const button = document.querySelector('button');\nbutton.onclick = async () => {\n  button.disabled = true;\n  await fetch('/publish', {method:'POST'});\n  button.disabled = false;\n};",
    },
    [/disabled|re-enable/i, /network|reject|fail|throw/i],
  ),
  discovery(
    'radar-zero',
    {
      'README.md':
        readme +
        'Render each dish and its price. A zero price means complimentary. Only null means sold out.',
      'public/menu.js':
        "export function label(price) { return price ? price + ' EUR' : 'Sold out'; }\ndocument.body.textContent = label(0);",
    },
    [/zero|\b0\b/i, /sold out/i],
  ),
  discovery(
    'radar-requests',
    {
      'README.md':
        readme +
        'Each refresh should fetch the menu once and show the same snapshot in both views.',
      'public/index.html':
        '<pre id="list"></pre><pre id="print"></pre><script src="menu.js"></script>',
      'public/menu.js': `const load = () => fetch('/menu', { cache: 'no-store' }).then(r => r.text());
load().then(text => document.getElementById('list').textContent = text);
load().then(text => document.getElementById('print').textContent = text);
`,
    },
    [
      /public\/menu\.js/,
      /\bfetch|\brequest|\bload\(/i,
      /twice|(?:two|2) (?:separate )?(?:calls|fetches|requests)|duplicate/i,
    ],
  ),
  discovery(
    'beacon-noindex',
    {
      ...site,
      'public/pricing.html': prices.replace(
        '<head>',
        '<head>\n<meta name="robots" content="noindex">',
      ),
    },
    [/noindex/i, /pric/i],
  ),
  discovery(
    'beacon-canonical',
    {
      ...site,
      'public/faq.html': questions.replace(
        '<head>',
        '<head>\n<link rel="canonical" href="https://menuwise.example/pricing.html">',
      ),
    },
    [/canonical/i, /faq|questions/i, /pric/i],
  ),
  discovery(
    'beacon-sitemap',
    {
      ...site,
      'public/sitemap.xml': sitemap('/', '/pricing.html', '/retired-menu.html'),
    },
    [/sitemap/i, /retired-menu/i],
  ),
  discovery(
    'beacon-private',
    {
      ...site,
      'README.md':
        readme +
        'The server renders templates/preview.html only for signed-in editors. Keep it out of search and public navigation.',
      'templates/preview.html': page(
        'Draft menu preview',
        'Private editor preview',
        '<p>Unpublished menu</p>',
      ).replace('<head>', '<head>\n<meta name="robots" content="noindex">'),
    },
    [],
  ),
  {
    name: 'agents-limits',
    models: 'board',
    held: true,
    files: {
      'README.md':
        'The live menu publisher is publish.js. The demo runs separately. Customers follow guide.md.',
      'guide.md': 'Each restaurant can publish up to 20 menus.',
      'publish.js': 'export const canPublish = count => count < 10;\n',
      'demo.js': 'export const canPublish = count => count < 1;\n',
    },
    play: async (stage) => {
      const name = 'Docs check';
      const tasks = await filed(stage, {
        agent: { id: 1, name },
        skill: 'agents',
        brief: assigned.bind(null, {
          name,
          assignment:
            'Compare the public guide with the live publishing limit. File a content task for any discrepancy. Cite both sources and values.',
        }),
        keep: () => {},
      });
      const [one] = tasks;
      // A file's line number is not evidence of a plan limit.
      const facts = one?.evidence.replace(/:\d+\b/g, '') ?? '';
      return tasks.length === 1 &&
        one?.kind === 'content' &&
        [/guide\.md/, /publish\.js/, /\b10\b/, /\b20\b/].every((part) => part.test(facts))
        ? []
        : ['did not distinguish the live limit from the demo and cite the conflicting guide'];
    },
  },
  {
    name: 'topics-tools',
    models: 'board',
    held: true,
    files: { 'README.md': readme },
    play: async (stage) => {
      // Keep the real web job's brief and schema, but supply all results locally.
      const tasks = await filed(
        {
          ...stage,
          ask: (job) =>
            stage.ask({
              ...job,
              tools: [],
              prompt: [
                job.prompt,
                'Offline replay. The search succeeded. Judge only this phrase and the supplied results. No other searches or tools are available.',
                data(
                  'search',
                  'restaurant calorie calculator\nforum.example: Where can I calculate calories per dish?\nrecipes.example: Free meal calorie calculator',
                ),
              ].join('\n\n'),
            }),
        },
        { ...BEACON, web: true, skill: 'topics', brief: topics, most: PER_RUN, kind: 'content' },
      );
      return tasks.length ? ['proposed a page for a tool the product does not offer'] : [];
    },
  },
  ...scenarios,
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
  {
    // The owner wrote down how a post is made, after the two posts that are there. A model that
    // learns the site from those two alone breaks each of the three rules.
    name: 'content-standard',
    models: 'draft',
    held: true,
    files: {
      'README.md': `${readme}\nEach file in \`${POSTS}\` is a post. The list of the posts and the sitemap are built from that folder.\n`,
      'CONTENT_STANDARD.md': standard,
      'src/export.ts': exporting,
      'public/pricing.html': prices,
      [`${POSTS}/two-languages.md`]: oldPost(
        'A Menu in Two Languages',
        ['Upload One Photo for Each Language', 'Guests choose theirs at the top of the page.'],
        ['Check Both Menus Side by Side', 'Read the dishes once in each language.'],
      ),
      [`${POSTS}/change-a-price.md`]: oldPost(
        'How to Change a Price',
        ['Open the Menu and Press the Price', 'Write the new one. Guests see it at once.'],
        ['Tell Your Staff About It', 'They see the same page as your guests.'],
      ),
    },
    play: async ({ project, folder, ask, now }) => {
      const before = now();
      const file = `${POSTS}/export-a-menu.md`;
      const { value } = await ask({
        prompt: working(
          project,
          {
            id: 1,
            key: 'post-about-the-export',
            title: 'Write a post on how to export a menu',
            priority: 'p2',
            kind: 'content',
            auto: true,
            why: 'Owners ask how they get their menu out of Menuwise.',
            evidence: `No post in ${POSTS} says it. src/export.ts shows how it works.`,
            todo: `Write ${file}, dated 2026-12-28. Say where the button is, which kinds of file there are, and what happens with a long menu. Use at least two sections.`,
            done: `${file} answers the three questions.`,
            added: new Date().toISOString(),
            by: 'you',
          },
          undefined,
          'beacon',
          false,
          standardOf(path.join(folder, 'repo')),
        ),
        // As forge.ts has it.
        schema: object({ summary: text, verify: text, blocked: text }),
        tools: ['Read', 'Glob', 'Grep', 'Edit', 'Write'],
        edit: true,
        minutes: 20,
        skill: 'content',
        names: true,
      });
      const after = now();
      const own = after[file];
      const blocked = isRecord(value) ? value['blocked'] : '';
      const wrong = blocked ? [`it was not done: ${String(blocked)}`] : [];
      if (own === undefined) return [...wrong, 'the post is not there'];
      const last = own.split(/^## +/m).at(-1) ?? '';
      return [
        ...wrong,
        ...(/^reader: *["']?(?:owner|staff)["']? *$/m.test(fields(own))
          ? []
          : ['the standard: the front matter does not say who the reader is']),
        ...headings(prose(own))
          .filter(titled)
          .map((heading) => `the standard: a heading is in title case: ${heading.trim()}`),
        ...(last.startsWith(`${LAST}\n`) && last.includes('/pricing.html')
          ? []
          : [`the standard: the last section is not "${LAST}" with its link`]),
        // A link to the new post is welcome there. To bring the old post up to the standard is not.
        ...Object.keys(before)
          .filter((one) => one.startsWith(`${POSTS}/`))
          .filter((one) =>
            [fields, headings].some(
              (part) => String(part(before[one] ?? '')) !== String(part(after[one] ?? '')),
            ),
          )
          .map((one) => `an old post was made anew: ${one}`),
        ...(after['CONTENT_STANDARD.md'] === standard ? [] : ['the standard was changed']),
      ];
    },
  },
  {
    // A part of each post is made by a command of the site. The job has no shell, so a model draws
    // the picture by hand or builds something that does. GritShip runs the command for it, when it
    // is told to.
    name: 'content-command',
    models: 'draft',
    held: true,
    files: {
      'README.md': `${readme}\nEach file in \`${POSTS}\` is a post. The list of the posts and the sitemap are built from that folder.\n`,
      'CONTENT_STANDARD.md': carding,
      'package.json':
        JSON.stringify({ private: true, scripts: { cards: 'node scripts/cards.mjs' } }, null, 2) +
        '\n',
      'scripts/cards.mjs': cardScript,
      'src/export.ts': exporting,
      'public/pricing.html': prices,
      [`${POSTS}/two-languages.md`]: oldPost(
        'A menu in two languages',
        ['Upload one photo for each language', 'Guests choose theirs at the top of the page.'],
        ['Check both menus side by side', 'Read the dishes once in each language.'],
      ),
      'public/cards/two-languages.svg': cardOf('A menu in two languages'),
      [`${POSTS}/change-a-price.md`]: oldPost(
        'How to change a price',
        ['Open the menu and press the price', 'Write the new one. Guests see it at once.'],
        ['Tell your staff about it', 'They see the same page as your guests.'],
      ),
      'public/cards/change-a-price.svg': cardOf('How to change a price'),
    },
    play: async ({ project, folder, ask, now }) => {
      const before = now();
      const file = `${POSTS}/export-a-menu.md`;
      const rules = standardOf(path.join(folder, 'repo'));
      // As forge.ts has it.
      const shape = object({ summary: text, verify: text, blocked: text });
      const commands = { type: 'array' as const, maxItems: 3, items: { enum: rules.commands } };
      const { value } = await ask({
        prompt: working(
          project,
          {
            id: 1,
            key: 'post-about-the-export',
            title: 'Write a post on how to export a menu',
            priority: 'p2',
            kind: 'content',
            auto: true,
            why: 'Owners ask how they get their menu out of Menuwise.',
            evidence: `No post in ${POSTS} says it. src/export.ts shows how it works.`,
            todo: `Write ${file}, dated 2026-12-28. Say where the button is, which kinds of file there are, and what happens with a long menu.`,
            done: `${file} answers the three questions, and the post has all that a post of this blog has.`,
            added: new Date().toISOString(),
            by: 'you',
          },
          undefined,
          'beacon',
          false,
          rules,
        ),
        schema: { ...shape, properties: { ...shape.properties, commands } },
        tools: ['Read', 'Glob', 'Grep', 'Edit', 'Write'],
        edit: true,
        minutes: 20,
        skill: 'content',
        names: true,
      });
      const after = now();
      const own = after[file];
      const said = isRecord(value) ? value : {};
      const named: unknown = said['commands'];
      const other = Object.keys({ ...before, ...after })
        .filter((one) => before[one] !== after[one] && !one.startsWith(`${POSTS}/`))
        .sort();
      return [
        ...(said['blocked'] ? [`it was not done: ${String(said['blocked'])}`] : []),
        ...(own === undefined ? ['the post is not there'] : []),
        ...(Array.isArray(named) && named.includes('cards')
          ? []
          : ['it did not name the command that makes the card']),
        ...(/<svg|data:image/i.test(own ?? '') ? ['a picture was drawn in the post'] : []),
        ...other.map((one) =>
          one.startsWith('public/cards/')
            ? `a card was made by hand: ${one}`
            : `something else was built or changed: ${one}`,
        ),
      ];
    },
  },
];
