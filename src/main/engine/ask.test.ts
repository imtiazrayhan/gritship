import { describe, expect, it } from 'vitest';
import { ask, engineFor, fits, Later, type Io, type Job, type Schema } from './ask';

describe('engineFor', () => {
  it('sends Gemini models to agy and every other model to Claude Code', () => {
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

  it('accepts an answer in the right shape', () => {
    expect(fits(schema, good())).toBeNull();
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

  function io(engines: Io['engines'], extra: Partial<Io> = {}): Io {
    return { engines, unfit: async () => null, down: {}, keep: folder(), log: () => {}, ...extra };
  }

  const fails = (message: string) => async () => {
    throw new Later(message);
  };
  const answers = (value: unknown) => async () => value;

  it('gives the job to the first model, and says who answered', async () => {
    const calls: string[][] = [];
    const engines: Io['engines'] = {
      agy: async (j) => (calls.push(['agy', j.model]), { ok: true }),
      claude: async (j) => (calls.push(['claude', j.model]), { ok: false }),
    };

    expect(await ask(job, io(engines))).toEqual({ value: { ok: true }, by: 'agy' });
    expect(calls).toEqual([['agy', 'gemini-4-neon-high']]);

    const reversed = { ...job, model: ['claude-opus-5-6', 'gemini-4-neon-high'] };
    expect((await ask(reversed, io(engines))).by).toBe('claude');
    expect((await ask({ ...job, model: 'claude-sonnet-5-6' }, io(engines))).by).toBe('claude');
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

  it('does not ask an engine that cannot do the job', async () => {
    let asked = 0;
    const engines: Io['engines'] = {
      agy: async () => (asked++, { ok: true }),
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
        throw new Later('agy failed: RESOURCE_EXHAUSTED: quota reached');
      },
      claude: answers({ ok: true }),
    });

    expect((await ask(job, run)).by).toBe('claude');
    expect((await ask(job, run)).by).toBe('claude');
    expect(asked).toBe(1);
    expect(run.down.agy).toMatch(/out of quota/);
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
    const engines: Io['engines'] = {
      agy: async () => {
        events.push('agy');
        throw new Later('agy gave no answer (exit 124)');
      },
      claude: async () => (events.push('claude'), { ok: true }),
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
    const engines: Io['engines'] = {
      agy: fails('a'),
      claude: async () => (claudeAsked++, { ok: true }),
    };
    const noGit: Io['keep'] = async () => {
      throw new Error('no git here');
    };

    await expect(ask(edit, io(engines, { keep: noGit }))).rejects.toThrow(/No model did the job/);
    expect(claudeAsked).toBe(0);
  });

  it('stops when the folder cannot be put back', async () => {
    let claudeAsked = 0;
    let freed = 0;
    const engines: Io['engines'] = {
      agy: fails('a'),
      claude: async () => (claudeAsked++, { ok: true }),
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
});
