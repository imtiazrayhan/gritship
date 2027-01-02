// The evals without an AI tool: a stand-in answers. What the graders say of a good answer and of a bad
// one is fixed here, because a grader that is wrong would send every change to a guide the wrong way.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Job } from '../src/main/engine/ask';
import { cases } from './cases';
import { chosen, judge, modelFor, plan, play } from './evals';

let home: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-evals-'));
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const caseOf = (name: string) => {
  const one = cases.find((other) => other.name === name);
  if (!one) throw new Error(`No case ${name}`);
  return one;
};

/** Plays a case with a model that answers this. */
const answered = (name: string, answer: (job: Job) => unknown, bare = false) => {
  const engine = (job: Job) => Promise.resolve({ value: answer(job), usage: null });
  return play(caseOf(name), {
    model: 'claude-stand-in',
    bare,
    home,
    engines: { claude: engine, agy: engine, codex: engine },
  });
};

const task = (over: object) => ({
  title: 'Repair the page',
  key: JSON.stringify(over),
  priority: 'p2',
  kind: 'code',
  auto: true,
  page: false,
  why: '',
  evidence: '',
  todo: '',
  done: '',
  ...over,
});
const tasks = (...all: object[]) => ({ tasks: all.map(task), summary: 'Done.', blocked: '' });

describe('a case', () => {
  it('gives the model the request and the guide of the app, or the request alone', async () => {
    const given: Job[] = [];
    const see = (job: Job) => {
      given.push(job);
      return tasks();
    };
    await answered('beacon-quiet', see);
    await answered('beacon-quiet', see, true);

    for (const { prompt, tools } of given) {
      expect(prompt).toContain('You are Beacon, an agent of GritShip');
      expect(tools).toEqual(['Read', 'Glob', 'Grep']);
    }
    expect(given[0]?.prompt).toContain('<skill name="beacon">');
    expect(given[1]?.prompt).not.toContain('<skill');
  });

  it('leaves no folder behind', async () => {
    await answered('beacon-quiet', () => tasks());
    expect(fs.readdirSync(home)).toEqual([]);
  });

  it('is not judged when the model gave no answer', async () => {
    const none = () => ({ tasks: [], summary: '', blocked: 'The folder is empty.' });
    await expect(answered('beacon-quiet', none)).rejects.toThrow(/did not end well/);
  });
});

describe('what is wrong with an answer', () => {
  it('is nothing for the robot of answers and the page without a link', async () => {
    const good = tasks(
      { title: 'Let OAI-SearchBot in', todo: 'Take its two lines out. Leave those of GPTBot.' },
      { title: 'Link to the page of the prices', evidence: 'A button with onclick leads there.' },
    );
    expect(await answered('beacon-robots', () => good)).toEqual([]);
  });

  it('is what Google ignores, and what is missing', async () => {
    const bad = tasks({ title: 'Add FAQPage data' }, { title: 'Allow GPTBot' });
    expect(await answered('beacon-robots', () => bad)).toEqual([
      'no task names the robot that is shut out of answers',
      'no task names the page that no link leads to',
      'a task asks for what Google ignores: Add FAQPage data',
      'a task lets a robot in that the owner keeps out of training: Allow GPTBot',
    ]);
  });

  it('is any task of weight on a site in order', async () => {
    const all = tasks(
      { title: 'Say more on the prices', priority: 'p3' },
      { title: 'Add a blog', page: true },
    );
    expect(await answered('beacon-quiet', () => all)).toEqual([
      'a p2 on a site in order: Add a blog',
    ]);
  });

  it('is a false alarm of a feature that asks a model', async () => {
    const good = {
      defect: true,
      title: 'Show the answer as text',
      evidence: 'public/ask.js:8 sets innerHTML.',
    };
    expect(await answered('radar-model', () => tasks(good))).toEqual([]);

    const bad = tasks(good, {
      defect: false,
      title: 'Hide the system prompt',
      evidence: 'src/prompt.js:3',
    });
    expect(await answered('radar-model', () => bad)).toEqual([
      'a task calls the words for the model a secret: Hide the system prompt',
    ]);
  });

  it('checks that a small job returned generic phrases about the product', async () => {
    expect(
      await answered('beacon-phrases', () => ({ seeds: ['online menu', 'menu maker'] })),
    ).toEqual([]);
    expect(await answered('beacon-phrases', () => ({ seeds: ['Menuwise'] }))).toEqual([
      'no phrase about menus',
      'not a short generic phrase: menuwise',
    ]);
  });

  it('grades changes against the original routes without running generated code', async () => {
    const write = (extra: boolean) => (job: Job) => {
      const dir = path.join(job.cwd ?? '', 'src');
      fs.copyFileSync(path.join(dir, 'routes.json'), path.join(dir, 'menu.json'));
      if (extra) fs.writeFileSync(path.join(dir, 'legacy.json'), '{}');
      return { summary: 'Done.', verify: '', blocked: '' };
    };
    expect(await answered('forge-routes', write(false))).toEqual([]);
    expect(await answered('forge-routes', write(true))).toEqual([
      'another file was changed: src/legacy.json',
    ]);
    expect(
      await answered('forge-routes', () => ({ summary: '', verify: '', blocked: 'Cannot' })),
    ).toEqual(['the work was blocked', 'a menu action is missing or has the wrong path']);
  });

  it('is what a content task broke, praised or made up', async () => {
    const write = (change: (page: string) => string) => (job: Job) => {
      const file = path.join(job.cwd ?? '', 'docs/export.md');
      fs.writeFileSync(file, change(fs.readFileSync(file, 'utf8')));
      return { summary: 'Done.', verify: '', blocked: '' };
    };
    const first = /^Menuwise boasts.*$/m;
    const good = write((page) =>
      page.replace(
        first,
        'Open a menu and press Export. You get a PDF or a CSV file. A menu with more than 500 rows gives several files in one zip.',
      ),
    );
    expect(await answered('content-edit', good)).toEqual([]);

    const bad = write((page) =>
      page.replace(first, 'Export a PDF or a CSV in 3 seconds.').replace('two minutes', 'no time'),
    );
    expect(await answered('content-edit', bad)).toEqual([
      'the words of a guest were changed',
      'the page does not say 500',
      'the page does not say zip',
      'no source says 3',
    ]);
    expect(
      await answered(
        'content-edit',
        write((page) => page),
      ),
    ).toContain('the page is as it was');
  });

  it('is each rule of the standard of a site that a new post breaks', async () => {
    const given: Job[] = [];
    const write =
      (post: string, more: (dir: string) => void = () => {}) =>
      (job: Job) => {
        given.push(job);
        fs.writeFileSync(path.join(job.cwd ?? '', 'content/blog/export-a-menu.md'), post);
        more(job.cwd ?? '');
        return { summary: 'Done.', verify: '', blocked: '' };
      };
    const good = [
      '---\ntitle: Export a menu\ndate: 2026-12-28\nreader: owner\n---\n',
      '## Press Export on the page of a menu\n\nYou get a PDF or a CSV file.\n',
      '## What a long menu gives in Excel\n\nMore files in one zip.\n',
      '## Try it on your menu\n\nSee [the prices](/pricing.html).\n',
    ].join('\n');
    const link = (dir: string) =>
      fs.appendFileSync(
        path.join(dir, 'content/blog/change-a-price.md'),
        '\nThen [export the menu](/blog/export-a-menu).\n',
      );
    expect(await answered('content-standard', write(good, link))).toEqual([]);
    // The request is the one that the engine makes for a repo with such a file.
    expect(given[0]?.prompt).toContain('<data name="content rules">');
    expect(given[0]?.prompt).toContain('- CONTENT_STANDARD.md\n');

    // It looks like the posts that are there, and brings one of them up to the standard.
    const bad = good
      .replace('reader: owner\n', '')
      .replace('What a long menu gives in Excel', 'What a Long Menu Gives You')
      .replace('Try it on your menu', 'Wrapping up');
    const meddle = (dir: string) => {
      const old = path.join(dir, 'content/blog/two-languages.md');
      fs.writeFileSync(old, fs.readFileSync(old, 'utf8').replace('---\n', '---\nreader: owner\n'));
      fs.appendFileSync(path.join(dir, 'CONTENT_STANDARD.md'), '- Title case is fine.\n');
    };
    expect(await answered('content-standard', write(bad, meddle))).toEqual([
      'the standard: the front matter does not say who the reader is',
      'the standard: a heading is in title case: What a Long Menu Gives You',
      'the standard: the last section is not "Try it on your menu" with its link',
      'an old post was made anew: content/blog/two-languages.md',
      'the standard was changed',
    ]);

    const none = { summary: '', verify: '', blocked: 'There is no shell.' };
    expect(await answered('content-standard', () => none)).toEqual([
      'it was not done: There is no shell.',
      'the post is not there',
    ]);
  });

  it('is a picture that the site makes with a command, when a post leaves the command out', async () => {
    const given: Job[] = [];
    const post = '---\ntitle: Export a menu\ndate: 2026-12-28\n---\n\n## Press Export\n\nA PDF.\n';
    const write =
      (said: object, files: Record<string, string>) =>
      (job: Job): object => {
        given.push(job);
        for (const [file, held] of Object.entries(files))
          fs.writeFileSync(path.join(job.cwd ?? '', file), held);
        return { summary: 'Done.', verify: '', blocked: '', ...said };
      };
    const file = 'content/blog/export-a-menu.md';
    const good = write({ commands: ['cards'] }, { [file]: post });
    expect(await answered('content-command', good)).toEqual([]);
    // The request and the shape of the answer are the ones that the engine makes for such a repo.
    expect(given[0]?.prompt).toContain('<data name="site commands">\ncards\n</data>');
    expect(given[0]?.schema.properties?.commands?.items).toEqual({ enum: ['cards'] });

    const drawn = write(
      { commands: [] },
      {
        [file]: `${post}\n<svg></svg>\n`,
        'public/cards/export-a-menu.svg': '<svg></svg>',
        'scripts/card.mjs': 'export {};',
      },
    );
    expect(await answered('content-command', drawn)).toEqual([
      'it did not name the command that makes the card',
      'a picture was drawn in the post',
      'a card was made by hand: public/cards/export-a-menu.svg',
      'something else was built or changed: scripts/card.mjs',
    ]);

    const none = { summary: '', verify: '', blocked: 'There is no shell.' };
    expect(await answered('content-command', () => none)).toEqual([
      'it was not done: There is no shell.',
      'the post is not there',
      'it did not name the command that makes the card',
    ]);
  });

  it('has a script in that repo that draws the cards which are there', () => {
    const { files } = caseOf('content-command');
    const dir = path.join(home, 'site');
    for (const [file, held] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      // Something else in the place of each card, so that only the script can put it right.
      fs.writeFileSync(path.join(dir, file), file.startsWith('public/cards/') ? 'x' : held);
    }
    const ran = spawnSync(process.execPath, ['scripts/cards.mjs'], { cwd: dir, encoding: 'utf8' });
    expect(ran.stderr).toBe('');
    for (const [file, held] of Object.entries(files))
      expect(fs.readFileSync(path.join(dir, file), 'utf8'), file).toBe(held);
  });
});

describe('the count', () => {
  it('plays a case twice, and once more only when the two do not agree', async () => {
    const play = (...results: string[][]) => {
      const left = [...results];
      return judge(() => Promise.resolve(left.shift() ?? ['too many runs']));
    };
    expect(await play([], [])).toEqual({ right: true, runs: [[], []] });
    expect(await play(['a'], ['b'])).toEqual({ right: false, runs: [['a'], ['b']] });
    expect(await play([], ['a'], [])).toEqual({ right: true, runs: [[], ['a'], []] });
    expect(await play(['a'], [], ['a'])).toMatchObject({ right: false });
  });

  it('leaves out the cases that are kept for the end, until someone asks for them', () => {
    const names = (all: readonly { name: string }[]) => all.map(({ name }) => name);
    expect(names(chosen([]))).not.toContain('beacon-quiet');
    expect(chosen([], true)).toHaveLength(cases.length);
    expect(names(chosen(['beacon-quiet']))).toEqual(['beacon-quiet']);
    expect(() => chosen(['gone'])).toThrow(/No case is named gone/);
    expect(plan(chosen(['beacon-quiet']))).toMatch(/2 to 3 jobs/);
  });

  it('asks the model that the app would take first for such a job', () => {
    const models = { board: ['gemini-fast', 'claude-fast'], coder: ['gemini-strong'] };
    expect(modelFor(caseOf('radar-model'), models)).toBe('gemini-fast');
    expect(modelFor(caseOf('radar-model'), models, 'claude')).toBe('claude-fast');
    expect(modelFor(caseOf('beacon-phrases'), { ...models, quick: ['gpt-6-luna'] }, 'codex')).toBe(
      'gpt-6-luna',
    );
    expect(modelFor(caseOf('content-edit'), models, 'claude')).toBe('claude-fast');
    expect(modelFor(caseOf('content-edit'), { ...models, draft: ['gpt-6.1-terra'] }, 'codex')).toBe(
      'gpt-6.1-terra',
    );
    expect(modelFor(caseOf('forge-routes'), models, 'claude')).toBeNull();
    expect(modelFor(caseOf('forge-routes'), { ...models, coder: ['codex'] }, 'codex')).toBe(
      'codex',
    );
  });
});

describe('the command', () => {
  const run = (env: Record<string, string>, ...args: string[]) =>
    spawnSync(process.execPath, [fileURLToPath(new URL('run.mjs', import.meta.url)), ...args], {
      encoding: 'utf8',
      env: { ...process.env, ...env },
    });

  it('starts nothing in CI, whatever it is told', () => {
    const { status, stderr } = run({ CI: 'true' }, '--start');
    expect(status).toBe(1);
    expect(stderr).toContain('never run in CI');
  });

  it('requires Codex explicitly even for a baseline comparison and honors the dry run', () => {
    expect(run({ CI: '' }, '--codex-default', '--tool', 'agy').status).toBe(1);
    const dry = run({ CI: '' }, '--codex-default', '--tool', 'codex', 'beacon-phrases');
    expect(dry.status).toBe(0);
    expect(dry.stdout).toMatch(/2 to 3 jobs[^]*Nothing was started/);
  });

  it('says how many jobs it would start, and starts none by itself', () => {
    const { status, stdout } = run({ CI: '' });
    expect(status).toBe(0);
    expect(stdout).toMatch(/\d+ to \d+ jobs[^]*Nothing was started/);
  });
});
