/** Not possible now, and possible later without anyone's help: a model out of quota, an answer in the wrong shape. */
export class Later extends Error {}

/** The tool that does a job: `agy` is Google's Antigravity tool, `claude` is Claude Code. */
export type EngineName = 'agy' | 'claude';

/** A JSON Schema, as far as the answers here use one. */
export interface Schema {
  type?: 'object' | 'array' | 'string' | 'boolean' | 'number' | 'integer';
  enum?: readonly unknown[];
  properties?: Record<string, Schema>;
  required?: readonly string[];
  additionalProperties?: boolean;
  items?: Schema;
  maxItems?: number;
}

export interface Job {
  prompt: string;
  /** The shape that the answer must have. */
  schema: Schema;
  /** One model, or several in the order to try. */
  model: string | readonly string[];
  /** The complete list of tools that the model gets. */
  tools?: readonly string[];
  /**
   * The only websites that the job may fetch from, by host name. Without it, a job with a web
   * tool may fetch from anywhere.
   */
  sites?: readonly string[];
  /** The folder that the model works in. */
  cwd?: string;
  minutes?: number;
  /** True when the model may change files in the folder. */
  edit?: boolean;
  /**
   * Why an answer of the right shape still cannot be used, or null when it can. The job then
   * moves to the next model, as it does after an answer in the wrong shape.
   */
  check?: (value: unknown) => string | null;
}

export interface Answer {
  /** What the model answered. It has the shape of the job's schema. */
  value: unknown;
  /** The engine that gave it. */
  by: EngineName;
}

/** Puts a folder back as it was when it was remembered. `done` frees what that took. */
export interface Restore {
  (): Promise<void>;
  done(): void;
}

/** What `ask` gets from outside, so that a test can stand in for the real tools. */
export interface Io {
  engines: Record<EngineName, (job: Job & { model: string }) => Promise<unknown>>;
  /** Why a job cannot go to an engine now, or null. */
  unfit(engine: EngineName, job: Job): Promise<string | null>;
  /** Why an engine is not asked again. One object lives for one run, so the next run asks again. */
  down: Partial<Record<EngineName, string>>;
  /** Remembers a folder, and returns the way to put it back. */
  keep(cwd: string): Promise<Restore>;
  log(message: string): void;
}

/** An error like this means that the service is out of quota, down or signed out. */
export const OUT =
  /RESOURCE_EXHAUSTED|quota|rate[- ]?limit|usage limit|limit reached|\b429\b|\bUNAVAILABLE\b|\b503\b|overloaded|UNAUTHENTICATED|authentication required|not (?:logged|signed) in/i;

/** Gemini models run through agy, and all other models through Claude Code. */
export function engineFor(model: string): EngineName {
  return model.startsWith('gemini-') ? 'agy' : 'claude';
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Why a value does not have the shape of a schema, or null when it has.
 * It changes the value: a list that is too long is cut, and a field that nobody asked for is dropped.
 */
export function fits(schema: Schema, value: unknown, at = 'the answer'): string | null {
  if (schema.enum && !schema.enum.includes(value)) {
    return `${at} is not one of ${schema.enum.join(', ')}`;
  }
  if (schema.type === 'object') {
    if (!isRecord(value)) return `${at} is not an object`;
    // A model's answer is outside text. Only its own fields count, or a name such as
    // `constructor` would pass for a field that the schema has.
    for (const key of schema.required ?? []) {
      if (!Object.hasOwn(value, key)) return `${at}.${key} is missing`;
    }
    for (const key of Object.keys(value)) {
      const inner =
        schema.properties && Object.hasOwn(schema.properties, key)
          ? schema.properties[key]
          : undefined;
      if (!inner) {
        if (schema.additionalProperties === false) delete value[key];
        continue;
      }
      const bad = fits(inner, value[key], `${at}.${key}`);
      if (bad) return bad;
    }
  } else if (schema.type === 'array') {
    if (!Array.isArray(value)) return `${at} is not a list`;
    const list: unknown[] = value;
    if (schema.maxItems && list.length > schema.maxItems) list.length = schema.maxItems;
    for (const [n, item] of list.entries()) {
      const bad = fits(schema.items ?? {}, item, `${at}[${n}]`);
      if (bad) return bad;
    }
  } else if (schema.type === 'integer') {
    if (!Number.isInteger(value)) return `${at} is not a whole number`;
  } else if (schema.type === 'string' || schema.type === 'boolean' || schema.type === 'number') {
    if (typeof value !== schema.type) return `${at} is not a ${schema.type}`;
  }
  return null;
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Gives one job to the first of its models that can do it.
 *
 * The job moves to the next model when one is out of quota, unavailable, fails, answers in
 * the wrong shape, or gives an answer that the job cannot use. When the job may change files, the folder is put back first, so the next
 * model starts from the folder as it was. With one model there is nothing to put back to, and
 * what a failed attempt changed stays in the folder.
 */
export async function ask(job: Job, io: Io): Promise<Answer> {
  const models = typeof job.model === 'string' ? [job.model] : job.model;
  const tried: string[] = [];
  let back: Restore | null = null;
  try {
    if (job.edit && job.cwd && models.length > 1) {
      back = await io.keep(job.cwd).catch((error: unknown) => {
        io.log(
          `the folder could not be remembered, so only the first model is asked: ${reason(error)}`,
        );
        return null;
      });
    }
    for (const [n, model] of models.entries()) {
      const engine = engineFor(model);
      try {
        const why = io.down[engine] ?? (await io.unfit(engine, job));
        if (why) {
          tried.push(`${model}: ${why}`);
          continue;
        }
        const start = Date.now();
        const value = await io.engines[engine]({ ...job, model });
        const bad = fits(job.schema, value) ?? job.check?.(value);
        if (bad) throw new Later(bad);
        io.log(`${model} answered in ${Math.round((Date.now() - start) / 1000)}s`);
        return { value, by: engine };
      } catch (error) {
        const message = reason(error);
        tried.push(`${model}: ${message}`);
        if (OUT.test(message)) {
          io.down[engine] = 'it was out of quota or unavailable earlier in this run';
        }
        const next = models[n + 1];
        io.log(
          `${model} did not do the job (${message.replace(/\s+/g, ' ').slice(0, 240)})` +
            (next ? `. Asking ${next}` : ''),
        );
        if (job.edit) {
          // A second model is never let loose on a folder that a failed attempt left half edited.
          if (!back) break;
          await back();
        }
      }
    }
  } finally {
    back?.done();
  }
  throw new Later(`No model did the job. ${tried.join(' | ').slice(0, 1200)}`);
}
