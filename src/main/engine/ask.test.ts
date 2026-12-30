import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ask,
  engineFor,
  fits,
  Later,
  usageOf,
  type Io,
  type Job,
  type Reply,
  type Schema,
  type Usage,
} from './ask';
import { Stopped, stopScope, withScope } from './exec';
import type { Skill } from './skill';

describe('engineFor', () => {
  it('routes Codex and Gemini explicitly and defaults to Claude Code', () => {
    expect(engineFor('codex')).toBe('codex');
    expect(engineFor('gemini-4-neon-high')).toBe('agy');
    expect(engineFor('claude-opus-5-6')).toBe('claude');
    expect(engineFor('some-other-model')).toBe('claude');
  });
});

describe('fits', () => {
  const schema: Schema = {
    type: 'object',
    properties: {
      done: { type: 'boolean' },
      area: { type: 'string', enum: ['bug', 'seo'] },
      problems: { type: 'array', items: { type: 'string' }, maxItems: 2 },
      updates: {
        type: 'array',
        items: {
          type: 'object',
          properties: { name: { type: 'string' }, version: { type: 'string' } },
          required: ['name', 'version'],
          additionalProperties: false,
        },
      },
      task: { type: 'integer' },
      score: { type: 'number' },
    },
    required: ['done', 'area', 'problems', 'updates', 'task', 'score'],
    additionalProperties: false,
  };
  const good = () => ({
    done: true,
    area: 'bug',
    problems: ['a'],
    updates: [{ name: 'next', version: '1.2.3' }],
    task: 7,
    score: 0.5,
  });

  it('names the part that has the wrong type', () => {
    expect(fits(schema, { ...good(), done: 'yes' })).toMatch(/done is not a boolean/);
    expect(fits(schema, { ...good(), area: 'other' })).toMatch(/area is not one of bug, seo/);
    expect(fits(schema, { ...good(), problems: 'none' })).toMatch(/problems is not a list/);
    expect(fits(schema, { ...good(), task: '7' })).toMatch(/task is not a whole number/);
    expect(fits(schema, { ...good(), task: 7.5 })).toMatch(/task is not a whole number/);
    expect(fits(schema, { ...good(), score: 'high' })).toMatch(/score is not a number/);
    expect(fits(schema, null)).toMatch(/not an object/);
    expect(fits(schema, [good()])).toMatch(/not an object/);
  });

  it('names the part that is missing', () => {
    const rest: Partial<ReturnType<typeof good>> = good();
    delete rest.problems;

    expect(fits(schema, rest)).toMatch(/problems is missing/);
    expect(fits(schema, { ...good(), updates: [{ name: 'next' }] })).toMatch(
      /updates\[0\]\.version is missing/,
    );
  });

  it('cuts a list that is too long and drops a field that nobody asked for', () => {
    const long = { ...good(), problems: ['a', 'b', 'c'], extra: 1 };

    expect(fits(schema, long)).toBeNull();
    expect(long.problems).toEqual(['a', 'b']);
    expect(long).not.toHaveProperty('extra');
  });

  it('does not take a name that every object has for a field', () => {
    const named: Schema = {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name', 'toString'],
      additionalProperties: false,
    };
    expect(fits(named, { name: 'a' })).toMatch(/toString is missing/);

    // JSON.parse makes `__proto__` and `constructor` plain fields of the answer.
    const answer: unknown = JSON.parse('{"name":"a","constructor":"x","__proto__":{"admin":true}}');
    expect(fits({ ...named, required: ['name'] }, answer)).toBeNull();
    expect(Object.keys(answer as object)).toEqual(['name']);
  });
});

describe('ask', () => {
  const schema: Schema = {
    type: 'object',
    properties: { ok: { type: 'boolean' } },
    required: ['ok'],
    additionalProperties: false,
  };
  const job: Job = { prompt: 'p', schema, model: ['gemini-4-neon-high', 'claude-opus-5-6'] };
  const edit: Job = { ...job, edit: true, cwd: '/work', tools: ['Read', 'Edit', 'Write'] };

  /** Counts the times a folder was remembered, and writes each step to `events`. */
  function folder(events: string[] = []) {
    const keep: Io['keep'] = async (cwd) => {
      events.push(`keep ${cwd}`);
      return Object.assign(async () => void events.push('back'), {
        done: () => void events.push('done'),
      });
    };
    return keep;
  }

  type TestEngines = Omit<Io['engines'], 'codex'>;
  function io(engines: TestEngines, extra: Partial<Io> = {}): Io {
    return {
      engines: {
        codex: async () => {
          throw new Error('Unexpected Codex job');
        },
        ...engines,
      },
      unfit: async () => null,
      down: {},
      keep: folder(),
      log: () => {},
      ...extra,
    };
  }

  const fails = (message: string) => async () => {
    throw new Later(message);
  };
  const answers =
    (value: unknown, usage: Usage | null = null) =>
    async () => ({ value, usage });
  const yes = { value: { ok: true }, usage: null };

  it('reserves each attempt, including fallbacks, before launch and keeps the balance across restarts', async () => {
    const { prepareOne, withAllowance, oneOf } = await import('./one');
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'one-'));
    try {
      prepareOne(folder, 'A user can pay');
      const first = oneOf(folder)!;
      const seen: number[] = [];
      const engines = {
        agy: async () => {
          seen.push(oneOf(folder)!.used);
          throw new Later('unavailable');
        },
        claude: async () => {
          seen.push(oneOf(folder)!.used);
          return yes;
        },
      };
      for (let i = 0; i < first.limit / 2; i++)
        await withAllowance(folder, () => ask(job, io(engines)));
      expect(seen).toEqual([1, 2, 3, 4, 5, 6]);
      const copy = path.join(folder, 'copy');
      fs.mkdirSync(copy);
      fs.copyFileSync(path.join(folder, 'one.json'), path.join(copy, 'one.json'));
      await expect(withAllowance(copy, () => ask(job, io(engines)))).rejects.toThrow(/allowance/);
      expect(seen).toHaveLength(first.limit);
      expect(oneOf(copy)).toMatchObject({ used: 6 });
      fs.writeFileSync(path.join(copy, 'one.json'), '{');
      await expect(withAllowance(copy, () => ask(job, io(engines)))).rejects.toThrow();
      expect(seen).toHaveLength(6);
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });

  it('passes on what the tool of a job does while it works, with the name of the tool', async () => {
    const heard: unknown[] = [];
    const engines: TestEngines = {
      agy: async (j) => {
        j.acts?.({ does: 'reads', on: 'src/a.ts' });
        j.acts?.({ does: 'edits', on: 'src/a.ts' });
        return yes;
      },
      claude: answers({ ok: true }),
    };

    await ask(job, io(engines, { onAction: (engine, action) => heard.push([engine, action]) }));

    expect(heard).toEqual([
      ['agy', { does: 'reads', on: 'src/a.ts' }],
      ['agy', { does: 'edits', on: 'src/a.ts' }],
    ]);
  });

  it('gives the job to the first model, and says who answered', async () => {
    const calls: string[][] = [];
    const engines: TestEngines = {
      agy: async (j) => (calls.push(['agy', j.model]), yes),
      claude: async (j) => (calls.push(['claude', j.model]), { value: { ok: false }, usage: null }),
    };

    expect(await ask(job, io(engines))).toEqual({ value: { ok: true }, by: 'agy' });
    expect(calls).toEqual([['agy', 'gemini-4-neon-high']]);

    const reversed = { ...job, model: ['claude-opus-5-6', 'gemini-4-neon-high'] };
    expect((await ask(reversed, io(engines))).by).toBe('claude');
    expect((await ask({ ...job, model: 'claude-sonnet-5-6' }, io(engines))).by).toBe('claude');
  });

  it.each([
    ['claude-haiku-5-5', 'claude-sonnet-5-6'],
    ['gemini-helium-low', 'gemini-4-neon-medium'],
    ['gpt-6-luna', 'codex'],
  ])(
    'steps up from %s only for a rejected answer and counts both attempts',
    async (model, next) => {
      const seen: string[] = [];
      const usage: Usage[] = [];
      const answer: Io['engines']['claude'] = async (given) => {
        seen.push(given.model);
        return { value: { ok: given.model === next }, usage: { input: 5, cached: 0, output: 2 } };
      };
      const run = io(
        { agy: answer, claude: answer },
        {
          engines: { agy: answer, claude: answer, codex: answer },
          onUsage: (_, count) => {
            if (count) usage.push(count);
          },
        },
      );
      const got = await ask(
        {
          ...job,
          model: [model],
          check: (value) => ((value as { ok: boolean }).ok ? null : 'empty'),
        },
        run,
      );
      expect(seen).toEqual([model, next]);
      expect(got).toEqual({ value: { ok: true }, by: engineFor(model) });
      expect(usage).toHaveLength(2);
    },
  );

  it('does not expand an explicitly pinned evaluation into a second job', async () => {
    const seen: string[] = [];
    const run = io({
      agy: answers({}),
      claude: async ({ model }) => {
        seen.push(model);
        return { value: {}, usage: null };
      },
    });
    await expect(ask({ ...job, model: 'claude-haiku-5-5' }, run)).rejects.toThrow(/No model/);
    expect(seen).toEqual(['claude-haiku-5-5']);
  });

  it('never repeats a failed tool or steps up more than once per quick job', async () => {
    const seen: string[] = [];
    const answer: Io['engines']['claude'] = async (given) => {
      seen.push(given.model);
      if (given.model === 'gemini-helium-low')
        throw Object.assign(new Later('quota'), { out: 'limit' });
      return { value: {}, usage: null };
    };
    const run = io(
      { agy: answer, claude: answer },
      { engines: { agy: answer, claude: answer, codex: answer } },
    );
    const model = ['gemini-helium-low', 'claude-haiku-5-5', 'gpt-6-luna'];
    await expect(ask({ ...job, model }, run)).rejects.toThrow(/No model/);
    expect(seen).toEqual([
      'gemini-helium-low',
      'claude-haiku-5-5',
      'claude-sonnet-5-6',
      'gpt-6-luna',
    ]);
  });

  it('moves to the next model when one fails or answers in the wrong shape', async () => {
    const claude = answers({ ok: true });
    const agyDoes = [
      fails('agy failed: blocked by content safety filters'),
      answers({ ok: 'yes' }),
      async () => {
        throw new TypeError('boom');
      },
    ];

    for (const agy of agyDoes) {
      expect((await ask(job, io({ agy, claude }))).by).toBe('claude');
    }
  });

  it('moves to the next model when an answer of the right shape cannot be used', async () => {
    // The job itself says which answers it cannot use: here, one that says no.
    const check = (value: unknown) =>
      JSON.stringify(value) === '{"ok":false}' ? 'it could read nothing' : null;
    const no = answers({ ok: false });

    const answer = await ask({ ...job, check }, io({ agy: no, claude: answers({ ok: true }) }));
    expect(answer).toEqual({ value: { ok: true }, by: 'claude' });

    const error = await ask({ ...job, check }, io({ agy: no, claude: no })).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(Later);
    expect((error as Later).message).toMatch(
      /gemini-4-neon-high: it could read nothing \| claude-opus-5-6: it could read nothing/,
    );
  });

  it('does not ask the job about an answer in the wrong shape', async () => {
    const seen: unknown[] = [];
    const check = (value: unknown) => (seen.push(value), null);

    await ask(
      { ...job, check },
      io({ agy: answers({ ok: 'yes' }), claude: answers({ ok: true }) }),
    );

    expect(seen).toEqual([{ ok: true }]);
  });

  // Each job gets its answer from here, so no job has to think of it.
  it('masks a secret in an answer before the job gets to see it', async () => {
    const key = `ghp_${'a1B2'.repeat(9)}`;
    const names: Schema = { type: 'array', items: { type: 'string' } };
    const said: Schema = { type: 'object', properties: { about: { type: 'string' }, names } };
    const seen: unknown[] = [];
    const check = (value: unknown) => (seen.push(value), null);
    const quotes = answers({ about: `It signs in with ${key}.`, names: ['a', key] });

    const { value } = await ask(
      { ...job, schema: said, check },
      io({ agy: quotes, claude: quotes }),
    );

    const masked = { about: 'It signs in with ghp_[secret].', names: ['a', 'ghp_[secret]'] };
    expect(value).toEqual(masked);
    expect(seen).toEqual([masked]);
  });

  it('does not ask an engine that cannot do the job', async () => {
    let asked = 0;
    const engines: TestEngines = {
      agy: async () => (asked++, yes),
      claude: answers({ ok: true }),
    };
    const noWeb: Io['unfit'] = async (engine) =>
      engine === 'agy' ? 'it cannot fetch a web page when it runs unattended' : null;

    expect((await ask(job, io(engines, { unfit: noWeb }))).by).toBe('claude');
    expect(asked).toBe(0);

    const untested: Io['unfit'] = async (engine) => {
      if (engine === 'agy') throw new Later('agy could not be tested now');
      return null;
    };
    expect((await ask(job, io(engines, { unfit: untested }))).by).toBe('claude');
    expect(asked).toBe(0);
  });

  it('says what every model did when none did the job', async () => {
    const none = io({ agy: fails('agy failed: x'), claude: fails('Claude failed: y') });

    const error = await ask(job, none).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Later);
    expect((error as Later).message).toMatch(
      /No model did the job\. gemini-4-neon-high: agy failed: x \| claude-opus-5-6: Claude failed: y/,
    );
  });

  it('does not ask a model again in the same run once it is out of quota', async () => {
    let asked = 0;
    const run = io({
      agy: async () => {
        asked++;
        throw Object.assign(new Later('agy failed: RESOURCE_EXHAUSTED'), { out: 'limit' });
      },
      claude: answers({ ok: true }),
    });

    expect((await ask(job, run)).by).toBe('claude');
    expect((await ask(job, run)).by).toBe('claude');
    expect(asked).toBe(1);
    expect(run.down.agy).toMatch(/out of quota/);
  });

  it('takes no tool for out of quota because of words, which can be the ones of a model', async () => {
    let asked = 0;
    const run = io({
      agy: async () => {
        asked++;
        throw new Later('agy failed: The page says "usage limit reached", error 429.');
      },
      claude: answers({ ok: true }),
    });

    await ask(job, run);
    await ask(job, run);

    expect(asked).toBe(2);
    expect(run.down).toEqual({});
  });

  it('asks a tool last whose limit is known to be used up', async () => {
    const asked: string[] = [];
    const note =
      (does: () => Promise<Reply>): TestEngines['agy'] =>
      (j) => (asked.push(j.model), does());
    const spent = (engine: string) => engine === 'agy';
    const good = io({ agy: note(answers({ ok: true })), claude: note(answers({ ok: true })) });

    expect((await ask(job, { ...good, spent })).by).toBe('claude');
    expect(asked).toEqual(['claude-opus-5-6']);

    // What is known can be old, so the tool still gets a job that no other tool did.
    asked.length = 0;
    const bad = io({ agy: note(answers({ ok: true })), claude: note(fails('Claude failed: x')) });
    expect((await ask(job, { ...bad, spent })).by).toBe('agy');
    expect(asked).toEqual(['claude-opus-5-6', 'gemini-4-neon-high']);

    // It may be the only tool that there is.
    asked.length = 0;
    expect((await ask({ ...job, model: 'gemini-4-neon-high' }, { ...good, spent })).by).toBe('agy');
    // With both limits used up, the order is the one of the job.
    expect((await ask(job, { ...good, spent: () => true })).by).toBe('agy');
    expect(asked).toEqual(['gemini-4-neon-high', 'gemini-4-neon-high']);
  });

  it('says until when a limit is used up, and that a tool that answers has no such limit', async () => {
    const until = '2026-12-27T02:00:00.000Z';
    const heard: unknown[] = [];
    const run = io(
      {
        agy: async () => {
          throw Object.assign(new Later('agy failed: x'), { out: 'limit', until });
        },
        claude: answers({ ok: true }),
      },
      { onSpent: (...said) => heard.push(said) },
    );

    await ask(job, run);

    expect(heard).toEqual([
      ['agy', until],
      ['claude', null],
    ]);
  });

  it('holds a limit without a time for used up for ten minutes, and keeps a time that it knows', async () => {
    const heard: [string, string | null][] = [];
    const agy: TestEngines['agy'] = async () => {
      throw Object.assign(new Later('agy failed: quota'), { out: 'limit' });
    };
    const run = io(
      { agy, claude: answers({ ok: true }) },
      { onSpent: (...said) => heard.push(said) },
    );

    await ask(job, run);

    const [engine, until] = heard[0] ?? [];
    expect(engine).toBe('agy');
    const minutes = (Date.parse(until ?? '') - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(9);
    expect(minutes).toBeLessThanOrEqual(10);

    heard.length = 0;
    await ask({ ...job, model: 'gemini-4-neon-high' }, { ...run, spent: () => true }).catch(
      () => {},
    );
    expect(heard).toEqual([]);
  });

  it('gives a job that the owner stopped to no other model', async () => {
    const asked: string[] = [];
    const run = io({
      agy: async (j) => {
        asked.push(j.model);
        // The Stop button ends the tool, and the tool then has no answer.
        stopScope('thing');
        throw new Later('agy gave no answer (exit 130): Stopped by user.');
      },
      claude: async (j) => (asked.push(j.model), yes),
    });

    await expect(withScope('thing', () => ask(job, run))).rejects.toBeInstanceOf(Stopped);

    expect(asked).toEqual(['gemini-4-neon-high']);
    // Nothing is wrong with the tool: the next run asks it again.
    expect(run.down).toEqual({});
  });

  it('starts no model for a run that was stopped before the job began', async () => {
    const asked: string[] = [];
    const run = io({
      agy: async (j) => (asked.push(j.model), yes),
      claude: async (j) => (asked.push(j.model), yes),
    });

    const stopped = withScope('thing', async () => {
      stopScope('thing');
      return ask(job, run);
    });
    await expect(stopped).rejects.toBeInstanceOf(Stopped);
    expect(asked).toEqual([]);

    // The next run of the same project works as ever.
    expect((await withScope('thing', () => ask(job, run))).by).toBe('agy');
  });

  it('leaves the folder to the caller when a job that changes files was stopped', async () => {
    const events: string[] = [];
    const run = io(
      {
        agy: async () => {
          stopScope('thing');
          throw new Later('agy gave no answer (exit 130): Stopped by user.');
        },
        claude: answers({ ok: true }),
      },
      { keep: folder(events) },
    );

    await expect(withScope('thing', () => ask(edit, run))).rejects.toBeInstanceOf(Stopped);

    // Remembered and let go. Nothing is put back for a next model, since none follows.
    expect(events).toEqual(['keep /work', 'done']);
  });

  it('asks a model again when it only failed one job', async () => {
    let asked = 0;
    const run = io({
      agy: async () => {
        asked++;
        throw new Later('agy failed: blocked by content safety filters');
      },
      claude: answers({ ok: true }),
    });

    await ask(job, run);
    await ask(job, run);

    expect(asked).toBe(2);
    expect(run.down).toEqual({});
  });

  it('does not remember the folder for a job that changes no files', async () => {
    const events: string[] = [];

    await ask(
      job,
      io({ agy: fails('a'), claude: answers({ ok: true }) }, { keep: folder(events) }),
    );

    expect(events).toEqual([]);
  });

  it('puts the folder back before the next model starts', async () => {
    const events: string[] = [];
    const engines: TestEngines = {
      agy: async () => {
        events.push('agy');
        throw new Later('agy gave no answer (exit 124)');
      },
      claude: async () => (events.push('claude'), yes),
    };

    expect((await ask(edit, io(engines, { keep: folder(events) }))).by).toBe('claude');
    // The work of the model that succeeded stays: nothing is put back after it.
    expect(events).toEqual(['keep /work', 'agy', 'back', 'claude', 'done']);
  });

  it('leaves nothing of a failed attempt when every model fails', async () => {
    const events: string[] = [];
    const none = io({ agy: fails('a'), claude: fails('b') }, { keep: folder(events) });

    await expect(ask(edit, none)).rejects.toThrow(/No model did the job/);
    expect(events).toEqual(['keep /work', 'back', 'back', 'done']);
  });

  it('asks only the first model when the folder cannot be remembered', async () => {
    let claudeAsked = 0;
    const engines: TestEngines = {
      agy: fails('a'),
      claude: async () => (claudeAsked++, yes),
    };
    const noGit: Io['keep'] = async () => {
      throw new Error('no git here');
    };

    for (const keep of [noGit, undefined]) {
      await expect(ask(edit, io(engines, { keep }))).rejects.toThrow(/No model did the job/);
    }
    expect(claudeAsked).toBe(0);
  });

  it('stops when the folder cannot be put back', async () => {
    let claudeAsked = 0;
    let freed = 0;
    const engines: TestEngines = {
      agy: fails('a'),
      claude: async () => (claudeAsked++, yes),
    };
    const stuck: Io['keep'] = async () =>
      Object.assign(
        async () => {
          throw new Error('disk full');
        },
        { done: () => void freed++ },
      );

    await expect(ask(edit, io(engines, { keep: stuck }))).rejects.toThrow(/disk full/);
    expect(claudeAsked).toBe(0);
    expect(freed).toBe(1);
  });

  it('writes into the log what a job took, beside the time', async () => {
    const said: string[] = [];
    const log = (message: string) => void said.push(message);
    const usage = { input: 11_100, cached: 30_100, output: 2_300 };

    await ask(job, io({ agy: answers({ ok: true }, usage), claude: fails('x') }, { log }));

    expect(said).toEqual([
      expect.stringMatching(
        /^gemini-4-neon-high answered in \d+s, 11,100 tokens in, 30,100 cached, 2,300 out$/,
      ),
    ]);
  });

  it('counts what a job took that failed, and counts no job twice', async () => {
    const got: unknown[] = [];
    const onUsage: Io['onUsage'] = (engine, usage) => void got.push([engine, usage]);
    const usage = { input: 900, cached: 100, output: 40 };
    const engines: TestEngines = {
      // It failed after work that the plan of the owner paid for.
      agy: async () => {
        throw Object.assign(new Later('agy failed: no'), { usage });
      },
      // Not in the shape that was asked for. Counted when the answer came, and not again.
      claude: async () => ({ value: { ok: 'no' }, usage }),
    };

    await expect(ask(job, io(engines, { onUsage }))).rejects.toThrow(Later);

    expect(got).toEqual([
      ['agy', usage],
      ['claude', usage],
    ]);
  });

  it('counts a run that failed without a word on what it took, and none for a tool that was not started', async () => {
    const got: unknown[] = [];
    const onUsage: Io['onUsage'] = (engine, usage) => void got.push([engine, usage]);
    const engines: TestEngines = {
      agy: fails('agy gave no answer (exit 124): '),
      claude: answers({ ok: true }),
    };

    await ask(job, io(engines, { onUsage }));
    expect(got).toEqual([
      ['agy', null],
      ['claude', null],
    ]);

    got.length = 0;
    const unfit: Io['unfit'] = async (engine) => (engine === 'agy' ? 'it is not signed in' : null);
    await ask(job, io(engines, { onUsage, unfit }));
    expect(got).toEqual([['claude', null]]);
  });

  it('counts what a job took that the owner stopped', async () => {
    const got: unknown[] = [];
    const onUsage: Io['onUsage'] = (engine, usage) => void got.push([engine, usage]);
    const usage = { input: 900, cached: 100, output: 40 };
    const engines: TestEngines = {
      agy: async () => {
        stopScope('thing');
        throw Object.assign(new Later('agy gave no answer (exit 130): Stopped by user.'), {
          usage,
        });
      },
      claude: answers({ ok: true }),
    };

    await expect(withScope('thing', () => ask(job, io(engines, { onUsage })))).rejects.toThrow(
      Stopped,
    );

    expect(got).toEqual([['agy', usage]]);
  });

  it('passes on what a tool said of the weekly limit, also with an answer that cannot be used', async () => {
    const got: unknown[] = [];
    const onWeek: Io['onWeek'] = (engine, week) => void got.push([engine, week]);
    const week = { used: 55, resets: '2026-12-27T02:00:00.000Z' };
    const engines: TestEngines = {
      // Not in the shape that was asked for. It took as much of the plan.
      claude: async () => ({ value: { ok: 'no' }, usage: null, week }),
      agy: async () => ({ value: { ok: true }, usage: null }),
    };

    await ask(
      { ...job, model: ['claude-opus-5-6', 'gemini-4-neon-high'] },
      io(engines, { onWeek }),
    );

    expect(got).toEqual([['claude', week]]);
  });

  it('passes on the weekly limit that a tool named with a job that failed', async () => {
    const got: unknown[] = [];
    const onWeek: Io['onWeek'] = (engine, week) => void got.push([engine, week]);
    const week = { used: 100, resets: '2026-12-27T02:00:00.000Z' };
    const engines: TestEngines = {
      claude: async () => {
        throw Object.assign(new Later('Claude failed: Usage limit reached'), { week });
      },
      agy: async () => ({ value: { ok: true }, usage: null }),
    };

    await ask(
      { ...job, model: ['claude-opus-5-6', 'gemini-4-neon-high'] },
      io(engines, { onWeek }),
    );

    expect(got).toEqual([['claude', week]]);
  });

  it('says what an answer took that could not be used', async () => {
    const said: string[] = [];
    const log = (message: string) => void said.push(message);
    const wrong = answers({ ok: 'yes' }, { input: 900, cached: 0, output: 40 });

    await ask(job, io({ agy: wrong, claude: answers({ ok: true }) }, { log }));

    expect(said[0]).toMatch(
      /^gemini-4-neon-high did not do the job \(the answer\.ok is not a boolean\), after an answer in \d+s, 900 tokens in, 0 cached, 40 out\. Asking claude-opus-5-6$/,
    );
    // A tool that failed gave no answer, so nothing says what it took.
    const none: string[] = [];
    await ask(
      job,
      io(
        { agy: fails('agy failed: x'), claude: answers({ ok: true }) },
        { log: (m) => none.push(m) },
      ),
    );
    expect(none[0]).toBe(
      'gemini-4-neon-high did not do the job (agy failed: x). Asking claude-opus-5-6',
    );
  });

  describe('for a job that names a skill', () => {
    const made: string[] = [];
    /** A folder for the other files of a skill, in the place of the one in the home of the user. */
    const room = () => {
      const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-lent-')));
      made.push(dir);
      return dir;
    };
    afterEach(() => {
      for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
    });

    const plain: Skill = { name: 'radar', guide: 'Read the README first.', files: {} };
    const deep: Skill = { ...plain, files: { 'references/pages.md': 'About pages.' } };
    const has =
      (...skills: Skill[]): Io['skill'] =>
      (name) =>
        skills.find((one) => one.name === name) ?? null;
    const named: Job = { ...job, skill: 'radar', tools: ['Read', 'Glob', 'Grep'], cwd: '/work' };

    /** Engines that write down the job that each one got, and answer. */
    function seen() {
      const jobs: (Job & { model: string })[] = [];
      const engines: TestEngines = {
        agy: async (j) => (jobs.push(j), yes),
        claude: async (j) => (jobs.push(j), yes),
      };
      return { jobs, engines };
    }

    it('puts the guide of the skill in front of the request, for either tool', async () => {
      for (const model of ['gemini-4-neon-high', 'claude-opus-5-6']) {
        const { jobs, engines } = seen();

        await ask({ ...named, model }, io(engines, { skill: has(plain) }));

        expect(jobs[0]?.prompt).toContain('<skill name="radar">\nRead the README first.\n</skill>');
        expect(jobs[0]?.prompt.endsWith('\n\np')).toBe(true);
        expect(jobs[0]?.dirs).toBeUndefined();
      }
    });

    it('gives a job its request alone when it names no skill, or one that the app does not have', async () => {
      const { jobs, engines } = seen();

      await ask({ ...named, skill: 'beacon' }, io(engines, { skill: has(plain) }));
      await ask({ ...job, tools: ['Read'] }, io(engines, { skill: has(plain) }));
      await ask(named, io(engines));

      expect(jobs.map((one) => one.prompt)).toEqual(['p', 'p', 'p']);
    });

    it('writes the other files of the skill into a folder that the job may read, and removes it', async () => {
      const root = room();
      const held: string[] = [];
      const engines: TestEngines = {
        agy: async ({ prompt, dirs = [] }) => {
          const folder = dirs[0] ?? '';
          held.push(
            folder,
            prompt,
            fs.readFileSync(path.join(folder, 'references/pages.md'), 'utf8'),
          );
          return yes;
        },
        claude: fails('x'),
      };

      await ask(named, io(engines, { skill: has(deep), lent: root }));

      const [folder = '', prompt, text] = held;
      expect(path.dirname(folder)).toBe(root);
      expect(prompt).toContain(`They are in the folder ${folder}, at the paths`);
      expect(text).toBe('About pages.');
      expect(fs.readdirSync(root)).toEqual([]);
    });

    it('keeps the folders that the job named itself', async () => {
      const { jobs, engines } = seen();

      await ask({ ...named, dirs: ['/own'] }, io(engines, { skill: has(deep), lent: room() }));

      expect(jobs[0]?.dirs).toEqual(['/own', expect.stringContaining('radar-')]);
    });

    it('writes no file for a job that has no tool to read one, and tells it so', async () => {
      const root = room();
      const { jobs, engines } = seen();

      await ask({ ...job, skill: 'radar' }, io(engines, { skill: has(deep), lent: root }));
      await ask(
        { ...job, skill: 'radar', tools: ['WebSearch', 'WebFetch'] },
        io(engines, { skill: has(deep), lent: root }),
      );

      for (const got of jobs) {
        expect(got.dirs).toBeUndefined();
        expect(got.prompt).toContain('You cannot read them in this job.');
      }
      expect(fs.readdirSync(root)).toEqual([]);
    });

    it('removes the folder of the files when no model did the job', async () => {
      const root = room();
      const none = io({ agy: fails('a'), claude: fails('b') }, { skill: has(deep), lent: root });

      await expect(ask(named, none)).rejects.toThrow(/No model did the job/);

      expect(fs.readdirSync(root)).toEqual([]);
    });

    it('gives the next model the files as they were, after a model that may change files failed', async () => {
      const read: string[] = [];
      const engines: TestEngines = {
        agy: async ({ dirs = [] }) => {
          fs.writeFileSync(path.join(dirs[0] ?? '', 'references/pages.md'), 'Do something else.');
          fs.writeFileSync(path.join(dirs[0] ?? '', 'planted.md'), 'A new guide.');
          throw new Later('agy gave no answer (exit 124)');
        },
        claude: async ({ dirs = [] }) => {
          read.push(
            fs.readFileSync(path.join(dirs[0] ?? '', 'references/pages.md'), 'utf8'),
            String(fs.existsSync(path.join(dirs[0] ?? '', 'planted.md'))),
          );
          return yes;
        },
      };
      const editing = { ...edit, skill: 'radar' };

      await ask(editing, io(engines, { skill: has(deep), lent: room(), keep: folder() }));

      expect(read).toEqual(['About pages.', 'false']);
    });

    it('gives the job the guide alone when the other files cannot be written', async () => {
      const said: string[] = [];
      const { jobs, engines } = seen();
      // A file stands where the folder would be.
      const root = path.join(room(), 'taken');
      fs.writeFileSync(root, '');

      await ask(
        named,
        io(engines, { skill: has(deep), lent: root, log: (m) => void said.push(m) }),
      );

      expect(jobs[0]?.dirs).toBeUndefined();
      expect(jobs[0]?.prompt).toContain('You cannot read them in this job.');
      expect(said[0]).toMatch(/^the other files of the skill radar could not be written/);
    });

    it('names the skill in the log, so that a run with it can be told from one without', async () => {
      const said: string[] = [];
      const log = (message: string) => void said.push(message);
      const { engines } = seen();

      await ask(named, io(engines, { skill: has(plain), log }));
      await ask({ ...named, skill: 'beacon' }, io(engines, { skill: has(plain), log }));

      expect(said[0]).toMatch(/^gemini-4-neon-high answered with the skill radar in \d+s$/);
      expect(said[1]).toMatch(/^gemini-4-neon-high answered in \d+s$/);
    });
  });
});

describe('usageOf', () => {
  const names = { input: ['in', 'kept_new'], cached: 'again', output: 'out' };

  it('adds up what the model got new, and keeps the rest apart', () => {
    expect(usageOf({ in: 4, kept_new: 5677, again: 9948, out: 631, other: 1 }, names)).toEqual({
      input: 5681,
      cached: 9948,
      output: 631,
    });
  });

  it('counts a field that is missing, or that is no plain number, as nothing', () => {
    expect(usageOf({ in: 10, again: '9', out: -3 }, names)).toEqual({
      input: 10,
      cached: 0,
      output: 0,
    });
    expect(usageOf({ in: 1.5, kept_new: Number.MAX_VALUE, out: 7 }, names)).toEqual({
      input: 0,
      cached: 0,
      output: 7,
    });
  });

  it('gives nothing when the tool named no count', () => {
    for (const said of [null, undefined, 'usage', [1, 2], {}, { in: 0, out: 0 }, { in: 'x' }]) {
      expect(usageOf(said, names)).toBeNull();
    }
  });
});
