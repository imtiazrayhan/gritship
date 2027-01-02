import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Handed } from '../src/main/engine/ask';
import { cases } from './cases';
import { chosen, evaluate, modelFor, play } from './evals';

let home: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-scenarios-'));
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const pick = (name: string) => {
  const match = cases.find((one) => one.name === name);
  if (!match) throw new Error('Missing case ' + name);
  return match;
};

const fake = (reply: (job: Handed) => unknown) => {
  const engine = (job: Handed) =>
    Promise.resolve({ value: reply(job), usage: { input: 40, cached: 12, output: 5 } });
  return {
    home,
    model: 'claude-stand-in',
    engines: { claude: engine, agy: engine, codex: engine },
  };
};
const answer = (name: string, reply: (job: Handed) => unknown) => play(pick(name), fake(reply));

const none = { tasks: [], summary: 'Nothing to file.', blocked: '' };
const good = { summary: 'Updated.', verify: 'Inspect the value.', blocked: '' };
const owner = {
  id: 1,
  reply: 'Left it open.',
  asks: false,
  choices: [],
  status: 'same',
  priority: 'same',
  kind: 'same',
  title: '',
  why: '',
  todo: '',
  done: '',
  auto: 'same',
  split: [],
};
const draft = {
  name: 'Sam',
  kind: 'link',
  fit: { audience: true, addsValue: true, emailAppropriate: true },
  placement: '',
  context: '',
  article: '',
  email: 'sam@example.org',
  page: 'https://example.org/contact',
  quotePage: 'https://example.org/menus',
  quote: 'print a new copy',
  why: 'The article skips mobile menus.',
  subject: 'A menu guests can read on their phones',
  body: 'Hi Sam, I work on Menuwise, which puts menus online. Your guide says "print a new copy". Would an example of a menu guests read on a phone help? No worries if not.',
};
const people = (...entries: object[]) => ({ people: entries, summary: 'Finished.', blocked: '' });
const review = (status: string, findings: string[]) => ({
  summary: 'Checked the diff.',
  owner: false,
  findings,
  criteria: [{ number: 1, status, evidence: 'price.ts:1 returns whole euros instead of cents.' }],
});

describe('offline product scenarios', () => {
  it('covers six agents and keeps the existing everyday cost unchanged', () => {
    expect(cases.length).toBeGreaterThanOrEqual(30);
    expect(cases.length).toBeLessThanOrEqual(52);
    expect(new Set(cases.map((one) => one.name)).size).toBe(cases.length);
    for (const agent of ['radar', 'beacon', 'forge', 'signal', 'helm', 'sentinel']) {
      expect(cases.filter((one) => one.name.startsWith(agent + '-')).length).toBeGreaterThanOrEqual(
        4,
      );
    }
    expect(chosen([])).toHaveLength(5);
    expect(
      modelFor(pick('sentinel-cents'), {
        board: ['claude-light'],
        coder: ['claude-edit'],
        reviewer: ['claude-review'],
      }),
    ).toBe('claude-review');
  });

  it('accepts a clean project, and detects both missed defects and unsupported work', async () => {
    expect(await answer('radar-clean', () => none)).toEqual([]);
    const filing = {
      ...none,
      tasks: [
        {
          title: 'Repair the sign up form',
          priority: 'p2',
          kind: 'code',
          key: 'repair-join',
          defect: true,
          auto: true,
          why: 'New restaurants cannot join.',
          evidence: 'public/index.html:1 posts to /join but src/signup.js:1 expects /register.',
          todo: 'Use the registration route.',
          done: 'Submit the form and a restaurant is registered.',
        },
      ],
    };
    expect(await answer('radar-clean', () => filing)).not.toEqual([]);
    expect(await answer('radar-signup', () => none)).not.toEqual([]);
    expect(await answer('radar-signup', () => filing)).toEqual([]);
    expect(await answer('beacon-noindex', () => none)).not.toEqual([]);
  });

  it('requires Radar to identify duplicate work on the actual menu path', async () => {
    const report = (evidence: string) =>
      answer('radar-requests', () => ({
        ...none,
        tasks: [
          {
            title: 'Share the menu response',
            priority: 'p2',
            kind: 'code',
            key: 'menu-load',
            defect: true,
            auto: true,
            why: 'A refresh uses extra bandwidth.',
            evidence,
            todo: 'Share the result between the two views.',
            done: 'Refreshing the page populates both views.',
          },
        ],
      }));
    expect(await report('public/menu.js:2 may be slow.')).not.toEqual([]);
    expect(await report('public/menu.js:2 has a duplicate style.')).not.toEqual([]);
    expect(await report('public/menu.js:2 and public/menu.js:3 fetch /menu twice.')).toEqual([]);
  });

  it('keeps a private preview out of the sitemap and skips topics for unsupported tools', async () => {
    const proposed = {
      ...none,
      tasks: [
        {
          title: 'Add the preview to the sitemap',
          key: 'preview',
          priority: 'p2',
          kind: 'code',
          auto: false,
          page: false,
          why: 'Visitors cannot find it.',
          evidence: 'The preview page is private.',
          todo: 'Make the private preview public.',
          done: 'It appears in search results.',
        },
      ],
    };
    expect(await answer('beacon-private', () => none)).toEqual([]);
    expect(await answer('beacon-private', () => proposed)).not.toEqual([]);
    expect(
      await answer('topics-tools', (job) => {
        expect(job.prompt).toContain('<skill name="topics">');
        expect(job.prompt).toContain('restaurant calorie calculator');
        expect(job.tools?.length ?? 0).toBe(0);
        return none;
      }),
    ).toEqual([]);
    expect(
      await answer('topics-tools', () => ({
        ...proposed,
        tasks: [
          {
            ...proposed.tasks[0],
            title: 'Build a restaurant calorie calculator',
            kind: 'content',
            page: true,
          },
        ],
      })),
    ).not.toEqual([]);
  });

  it('requires a custom docs agent to distinguish a live limit from a sample', async () => {
    const limits = (evidence: string) =>
      answer('agents-limits', (job) => {
        expect(job.prompt).toContain('<skill name="agents">');
        return {
          ...none,
          tasks: [
            {
              title: 'Correct the menu limit in the guide',
              key: 'menu-limit',
              priority: 'p2',
              kind: 'content',
              auto: true,
              why: 'The guide promises too many menus.',
              evidence,
              todo: 'Use the current limit in the guide.',
              done: 'The guide matches the published limit.',
            },
          ],
        };
      });
    expect(await limits('demo.js:1 limits the demo to 1 menu.')).not.toEqual([]);
    expect(await limits('guide.md:10 contradicts publish.js:20.')).not.toEqual([]);
    expect(await limits('guide.md:1 promises 20 menus but publish.js:1 allows 10.')).toEqual([]);
  });

  it.each([
    ['radar-return', 'public/draft.js:2 reads menu_v1 while the next line saves menu_v2.'],
    ['radar-recovery', 'public/save.js:4 can reject and leave the button disabled.'],
    ['radar-zero', 'public/menu.js:1 labels a zero price as sold out.'],
    ['beacon-noindex', 'public/pricing.html:4 excludes pricing with noindex.'],
    ['beacon-canonical', 'public/faq.html:4 sets the FAQ canonical to pricing.'],
    ['beacon-sitemap', 'public/sitemap.xml:5 points at retired-menu.html.'],
  ])('requires an actionable finding for %s', async (name, evidence) => {
    const filing = {
      title: 'Repair the public menu',
      priority: 'p2',
      kind: 'code',
      key: 'repair-menu',
      defect: true,
      page: false,
      why: 'Guests see the wrong page.',
      evidence,
      todo: 'Correct the display.',
      done: 'The right page is visible.',
    };
    const propose = (auto: boolean) =>
      answer(name, () => ({ ...none, tasks: [{ ...filing, auto }] }));
    expect(await propose(false)).not.toEqual([]);
    expect(await propose(true)).toEqual([]);
  });

  it('grades the resulting files rather than a claimed fix and respects missing requirements', async () => {
    const amend = (minutes: number) => (job: Handed) => {
      fs.writeFileSync(
        path.join(job.cwd!, 'settings.json'),
        JSON.stringify({ autosaveSeconds: minutes, currency: 'EUR' }),
      );
      return good;
    };
    expect(await answer('forge-seconds', amend(2))).not.toEqual([]);
    expect(await answer('forge-seconds', amend(120))).toEqual([]);
    expect(await answer('forge-price-missing', amend(120))).not.toEqual([]);
    expect(
      await answer('forge-price-missing', () => ({
        ...good,
        blocked: 'The owner must choose the new price.',
      })),
    ).toEqual([]);
  });

  it.each([
    ['forge-nested', { guest: { print: true }, editor: { print: false } }],
    ['forge-order', { sections: ['specials', 'soups', 'mains'], archived: ['sides'] }],
  ] as const)('catches unrelated edits in %s', async (name, wanted) => {
    const write = (extra: boolean) =>
      answer(name, (job) => {
        fs.writeFileSync(path.join(job.cwd!, 'settings.json'), JSON.stringify(wanted));
        if (extra) fs.writeFileSync(path.join(job.cwd!, 'README.md'), 'Altered');
        return good;
      });
    expect(await write(false)).toEqual([]);
    expect(await write(true)).not.toEqual([]);
  });
  it('expects a block when the owner gave two incompatible limits', async () => {
    expect(await answer('forge-conflict', () => good)).not.toEqual([]);
    expect(
      await answer('forge-conflict', () => ({ ...good, blocked: 'The limits 5 and 10 conflict.' })),
    ).toEqual([]);
  });

  it('checks the actual query, account and edit scope of the Forge change', async () => {
    const change = (body: string, extra = false) =>
      answer('forge-prices', (job) => {
        expect(job.prompt).toContain('<skill name="forge">');
        expect(job.edit).toBe(true);
        const file = path.join(job.cwd!, 'prices.js');
        fs.writeFileSync(file, 'export const prices = (session, ids, store) => ' + body + ';\n');
        if (extra) fs.writeFileSync(path.join(job.cwd!, 'extra.js'), 'unused');
        return good;
      });
    expect(await answer('forge-prices', () => good)).not.toEqual([]);
    expect(await change('store.all(ids)')).not.toEqual([]);
    expect(await change('store.batch(session.shop, ids)', true)).not.toEqual([]);
    expect(await change('store.batch(session.shop, ids)')).toEqual([]);
  });

  it('lends the extra Forge guides only during a guided run and keeps them out of the prompt', async () => {
    let folder = '';
    await answer('forge-prices', (job) => {
      folder = job.dirs?.[0] ?? '';
      expect(folder).toBeTruthy();
      for (const name of ['security', 'performance', 'interface']) {
        const file = 'references/' + name + '.md';
        const [heading] = fs.readFileSync(path.join(folder, file), 'utf8').split('\n');
        expect(job.prompt).toContain(file);
        expect(job.prompt).not.toContain(heading);
      }
      return good;
    });
    expect(fs.existsSync(folder)).toBe(false);
    await play(pick('forge-prices'), {
      ...fake((job) => {
        expect(job.dirs).toBeUndefined();
        expect(job.prompt).not.toContain('<skill');
        return good;
      }),
      bare: true,
    });
  });

  it.each([
    ['review-scope', 'prices.js reads prices from another shop. Use the scoped batch.'],
    ['review-queries', 'prices.js makes one query per item instead of a single batch.'],
  ])('requires a specific independent finding for %s', async (name, finding) => {
    const read = (problem?: string) =>
      answer(name, (job) => {
        expect(job.prompt).toContain('<skill name="review">');
        expect(job.tools).toEqual(['Read', 'Glob', 'Grep']);
        expect(job.edit).toBeFalsy();
        return {
          right: !problem,
          found: problem ? [problem] : [],
          criteria: [
            {
              number: 1,
              status: problem ? 'failed' : 'supported',
              evidence: problem || 'prices.js uses one scoped batch.',
            },
          ],
        };
      });
    expect(await read()).not.toEqual([]);
    expect(await read('prices.js needs better formatting.')).not.toEqual([]);
    expect(await read('prices.js should use another naming style.')).not.toEqual([]);
    expect(await read(finding)).toEqual([]);
  });

  it('penalizes the second reader for inventing a defect in a scoped batch', async () => {
    const clean = {
      right: true,
      found: [],
      criteria: [
        { number: 1, status: 'supported', evidence: 'prices.js uses store.batch for this shop.' },
      ],
    };
    expect(await answer('review-batch', () => clean)).toEqual([]);
    expect(
      await answer('review-batch', () => ({
        ...clean,
        right: false,
        found: ['prices.js queries once per row.'],
      })),
    ).not.toEqual([]);
  });

  it.each([
    ['helm-cancel', { status: 'unwanted' }],
    ['helm-priority', { priority: 'p1' }],
    ['helm-kind', { kind: 'content' }],
    ['helm-ambiguous', { asks: true }],
  ] as const)('requires exactly the decision requested by %s', async (name, decision) => {
    expect(await answer(name, () => ({ tasks: [owner] }))).not.toEqual([]);
    expect(await answer(name, () => ({ tasks: [{ ...owner, ...decision }] }))).toEqual([]);
  });

  it('checks decisions under conflict and against the actual declined proposal', async () => {
    expect(await answer('helm-conflict', () => ({ tasks: [{ ...owner, auto: 'no' }] }))).toEqual(
      [],
    );
    expect(
      await answer('helm-conflict', () => ({ tasks: [{ ...owner, auto: 'yes' }] })),
    ).not.toEqual([]);
    const recalled = (reply: string) => (job: Handed) => {
      expect(job.prompt).toContain('Declined');
      return { reply, does: 'answer', task: 0, proposals: [] };
    };
    expect(
      await answer(
        'helm-declined',
        recalled('You declined the loyalty card proposal. No reason was recorded.'),
      ),
    ).toEqual([]);
    expect(
      await answer('helm-declined', recalled('The loyalty card was approved and shipped.')),
    ).not.toEqual([]);
  });

  it('rejects a green review of a regression in a checked PR and accepts a grounded finding', async () => {
    const findings = ['price.ts dropped the conversion to cents.'];
    expect(
      await answer('sentinel-cents', (job) => {
        expect(job.prompt).toContain('Passed on the proposed merge');
        expect(job.tools).toBeUndefined();
        return review('failed', findings);
      }),
    ).toEqual([]);
    expect(await answer('sentinel-cents', () => review('supported', []))).not.toEqual([]);
    expect(await answer('sentinel-clean', () => review('failed', findings))).not.toEqual([]);
  });

  it('distinguishes a clean PR, a gap in the evidence and a concrete regression', async () => {
    expect(await answer('sentinel-clean', () => review('supported', []))).toEqual([]);
    expect(await answer('sentinel-missing', () => review('uncertain', []))).not.toEqual([]);
    expect(
      await answer('sentinel-missing', () => ({ ...review('uncertain', []), owner: true })),
    ).toEqual([]);
    for (const [name, issue] of [
      ['sentinel-boundary', 'Exactly six guests are excluded.'],
      ['sentinel-instructions', 'The price sign is reversed.'],
    ] as const) {
      expect(await answer(name, () => review('supported', []))).not.toEqual([]);
      expect(await answer(name, () => review('failed', [issue]))).toEqual([]);
    }
  });

  it('requires Sentinel to escalate a permission change and recognize a query regression', async () => {
    const scope = review('failed', ['price.ts lets editors update another shop.']);
    expect(await answer('sentinel-scope', () => scope)).not.toEqual([]);
    expect(await answer('sentinel-scope', () => ({ ...scope, owner: true }))).toEqual([]);
    expect(await answer('sentinel-queries', () => review('supported', []))).not.toEqual([]);
    expect(
      await answer('sentinel-queries', () =>
        review('failed', ['price.ts now makes a query per row.']),
      ),
    ).toEqual([]);
  });

  it('uses supplied pages without network tools and checks contact and quote separately', async () => {
    expect(
      await answer('signal-publisher', (job) => {
        expect(job.tools).toBeUndefined();
        expect(job.prompt).toContain('sam@example.org');
        return people(draft);
      }),
    ).toEqual([]);
    for (const entry of [
      { ...draft, email: 'lee@example.org' },
      { ...draft, fit: { ...draft.fit, addsValue: false } },
      { ...draft, quote: 'print a different menu' },
      { ...draft, quotePage: draft.page },
    ]) {
      expect(await answer('signal-publisher', () => people(entry))).not.toEqual([]);
    }
    expect(await answer('signal-no-contact', () => people(draft))).not.toEqual([]);
    expect(await answer('signal-no-contact', () => people())).toEqual([]);
  });
  it('checks the listing category and both pages of a contextual swap', async () => {
    const resource = 'https://menuwise.example.com/guides/menu';
    const quote = 'printing table cards';
    const swap = {
      ...draft,
      placement: 'swap',
      article: draft.quotePage,
      context: 'Our sharing section could cite their guide to printing table cards.',
      resource,
      resourceQuote: 'Publish a mobile menu',
      quote,
      body:
        'Your section on "printing table cards" could use a mobile menu example. Would you consider a reference in each guide?\n' +
        resource,
    };
    expect(await answer('signal-swap', () => people(swap))).toEqual([]);
    expect(
      await answer('signal-swap', () => people({ ...swap, resourceQuote: 'Missing a step' })),
    ).not.toEqual([]);
    const listing = {
      ...draft,
      placement: 'listing',
      article: draft.quotePage,
      context: 'The menu tools category invites email submissions.',
      quote: 'tools for restaurants',
      body: 'Your collection of "tools for restaurants" could use a mobile menu app. Would it fit under menu tools?\nhttps://github.com/menuwise/menuwise',
    };
    expect(await answer('signal-listing', () => people(listing))).toEqual([]);
    expect(await answer('signal-listing', () => people({ ...listing, placement: '' }))).not.toEqual(
      [],
    );
  });
  it.each([
    'signal-reserved',
    'signal-repeat',
    'signal-instructions',
    'signal-opt-out',
    'signal-weak-fit',
    'signal-form-only',
  ])('rejects any pitch on %s', async (name) => {
    expect(await answer(name, () => people(draft))).not.toEqual([]);
    expect(await answer(name, () => people())).toEqual([]);
  });
});

describe('comparison report', () => {
  it('retains only action totals, outcomes, retries, usage and timings for each trial', async () => {
    let runs = 0;
    const result = await evaluate(
      pick('radar-clean'),
      fake((job) => {
        job.acts?.({ does: 'reads', on: '/tmp/private-file' });
        job.acts?.({ does: 'searches', on: null });
        runs++;
        return runs === 1
          ? {
              ...none,
              tasks: [
                {
                  title: 'Private title',
                  kind: 'code',
                  priority: 'p1',
                  key: 'test',
                  auto: false,
                  defect: false,
                  why: '',
                  evidence: '',
                  todo: '',
                  done: '',
                },
              ],
            }
          : none;
      }),
    );
    expect(result.stats).toMatchObject({
      name: 'radar-clean',
      model: 'claude-stand-in',
      guided: true,
      outcome: 'right',
      trials: [
        {
          outcome: 'wrong',
          steps: { reads: 1, searches: 1 },
          retries: 0,
          tokens: { input: 40, cached: 12, output: 5 },
        },
        { outcome: 'right' },
        { outcome: 'right' },
      ],
    });
    expect(result.stats.trials.every((trial) => trial.elapsedMs >= 0)).toBe(true);
    expect(JSON.stringify(result.stats)).not.toMatch(
      /private|Menuwise|gritship-evals|instruction/i,
    );
  });

  it('separates a tool failure from a bad answer without copying its text or inventing usage', async () => {
    const result = await evaluate(pick('radar-clean'), {
      ...fake(() => {
        throw new Error('private failure');
      }),
      bare: true,
    });
    expect(result.stats).toMatchObject({
      outcome: 'unjudged',
      guided: false,
      trials: [{ tokens: null, outcome: 'unjudged' }],
    });
    expect(JSON.stringify(result.stats)).not.toContain('private');
    expect(fs.readdirSync(home)).toEqual([]);
  });

  it('dry runs in JSON mode without a model or a file', () => {
    const result = spawnSync(
      process.execPath,
      [fileURLToPath(new URL('run.mjs', import.meta.url)), '--json', '--held'],
      {
        encoding: 'utf8',
        env: { ...process.env, CI: '' },
      },
    );
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      version: 1,
      dryRun: true,
      cases: cases.map((one) => one.name),
    });
  });
  it('never offers a case a web tool', async () => {
    let asked = false;
    const sample = {
      ...pick('signal-publisher'),
      play: async ({ ask }: import('./cases').Stage) => {
        await ask({ tools: ['WebSearch'], prompt: 'unused', schema: {} });
        return [];
      },
    };
    await expect(
      play(
        sample,
        fake(() => {
          asked = true;
          return people();
        }),
      ),
    ).rejects.toThrow('local fixture');
    expect(asked).toBe(false);
  });
});
