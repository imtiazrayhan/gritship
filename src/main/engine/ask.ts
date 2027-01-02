import type { Action } from '../../shared/acting';
import type { EngineName, Week } from '../../shared/ai';
import { halted, Stopped } from './exec';
import { AllowanceEnded, reserveAttempt } from './one';
import { engineFor, stronger } from './models';
import { redacted } from './redact';
import { guided, lend, type Lent, type Skill } from './skill';

/**
 * Why a tool can do no job at all now: the limit of its plan is used up, its account is refused,
 * or its service does not answer.
 */
export type Out = 'limit' | 'account' | 'service';

/** Not possible now, and possible later without anyone's help: a model out of quota, an answer in the wrong shape. */
export class Later extends Error {
  /** What the tool said of the weekly limit of the plan with a job that failed. */
  week?: Week;
  /** What a job that failed took, when its tool said that. */
  usage?: Usage;
  /**
   * Set when the tool itself said that it can do no job now. The message does not say it: that
   * can hold the words of a model, and a model writes of limits and errors too.
   */
  out?: Out;
  /** With a limit that is used up: when it starts again, as an ISO date, where the tool said it. */
  until?: string;
}

export type { EngineName };
export { engineFor };
export const ENGINES = ['agy', 'claude', 'codex'] as const;
export const isEngine = (value: unknown): value is EngineName =>
  ENGINES.some((name) => name === value);

/** A JSON Schema, as far as the answers here use one. */
export interface Schema {
  type?: 'object' | 'array' | 'string' | 'boolean' | 'number' | 'integer';
  enum?: readonly unknown[];
  properties?: Record<string, Schema>;
  required?: readonly string[];
  additionalProperties?: boolean;
  items?: Schema;
  maxItems?: number;
  /** What the field means, for the model. Nothing is checked against it. */
  description?: string;
}

export interface Job {
  prompt: string;
  /** The shape that the answer must have. */
  schema: Schema;
  /** A pinned model, or a routing list that allows a retry after a rejected light answer. */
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
  /** More folders that the model may read in with its file tools. */
  dirs?: readonly string[];
  /**
   * True for a job that has to find its own way through its folder. Where the tool of the model
   * can neither list files nor search in them, the job gets the names of the files with its
   * request.
   */
  names?: boolean;
  /**
   * The name of the skill of GritShip for this job. Its guide goes in front of the request. A
   * job that names none gets its request alone, and so does one that names a skill that the
   * app does not have.
   */
  skill?: string;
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

/** The tokens that one job took, as its tool counted them. */
export interface Usage {
  /** What the model got new: its request, and what it read with its tools. */
  input: number;
  /**
   * What it got again: text that the vendor had kept from an earlier turn of the job, or from a
   * job shortly before it. Vendors price that far below new text.
   */
  cached: number;
  /** What it wrote. */
  output: number;
}

/** What a tool gives for one job. */
export interface Reply {
  /** What the model answered. Nothing in it was checked. */
  value: unknown;
  /** Null when the tool did not say what the job took. */
  usage: Usage | null;
  /** What the tool said with this job of the weekly limit of the plan. Only Claude Code does. */
  week?: Week | null;
}

/** Puts a folder back as it was when it was remembered. `done` frees what that took. */
export interface Restore {
  (): Promise<void>;
  done(): void;
}

/**
 * A job as a tool gets it: with the one model that does it. `acts` hears, while the tool works,
 * what it does now.
 */
export type Handed = Job & { model: string; acts?: (action: Action) => void };

/** What `ask` gets from outside, so that a test can stand in for the real tools. */
export interface Io {
  engines: Record<EngineName, (job: Handed) => Promise<Reply>>;
  /** Why a job cannot go to an engine now, or null. */
  unfit(engine: EngineName, job: Job): Promise<string | null>;
  /** Why an engine is not asked again. One object lives for one run, so the next run asks again. */
  down: Partial<Record<EngineName, string>>;
  /** Remembers a folder, and returns the way to put it back. Without this, only one model edits. */
  keep?: (cwd: string) => Promise<Restore>;
  log(message: string): void;
  /**
   * Optional hook called once for each job that a tool was started for, also one that failed or
   * was stopped: it took of the plan too. Null when the tool did not say what the job took.
   */
  onUsage?: (engine: EngineName, usage: Usage | null) => void;
  /** Optional hook called each time a tool says, while it works on a job, what it does now. */
  onAction?: (engine: EngineName, action: Action) => void;
  onWeek?: (engine: EngineName, week: Week) => void;
  /** Whether the limit of a tool is known to be used up now. Without this, none is known. */
  spent?: (engine: EngineName) => boolean;
  /**
   * Optional hook called when the limit of a tool is used up, with the time until which it is.
   * Null when the tool gave an answer, so that none is.
   */
  onSpent?: (engine: EngineName, until: string | null) => void;
  /** The skill of GritShip that has this name, or null. Without this, no job gets a skill. */
  skill?: (name: string) => Skill | null;
  /** Where the other files of a skill are written for a job. Without this, where skill.ts has it. */
  lent?: string;
}

/** How long the limit of a tool counts as used up when the tool did not say until when it is. */
const REST = 10 * 60_000;

/**
 * What each tool gets of the environment of the app. An app that was started in a terminal has
 * there whatever that shell holds: keys of other services, and switches that have a tool work on
 * another account than the plan of the owner.
 */
const PASSED = [
  // Whose Mac it is. A tool finds its settings and its sign-in by the first two, and the sign-in
  // is in the keychain of that person.
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'PATH',
  // The job closes this folder to a tool by its name, so both have to mean the same one.
  'TMPDIR',
  // The language and the time of the owner.
  'LANG',
  'TZ',
  // The way to the internet, where a company has its own. Its address can hold a name and a
  // password, and without those the proxy lets nothing through.
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
  // The certificates of such a company.
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'NODE_EXTRA_CA_CERTS',
  // exec sets this for every program: nobody is there to answer.
  'CI',
];

/**
 * The environment of a tool, as `exec` takes it: the names of `PASSED`, `more` for this tool
 * alone, and what is `set`. Every other name is taken out. git, npm and gh are no tools of this
 * kind: they get the whole environment, for they need what a person set up for them.
 */
export function around(
  more: readonly string[],
  set: Record<string, string>,
): { env: Record<string, string>; unset: string[] } {
  const passed = new Set([...PASSED, ...more, ...Object.keys(set)]);
  const unset = Object.keys(process.env).filter(
    // Each program reads the names of a proxy in small letters too. LC_ holds the parts of the
    // language, and XDG_ where a person keeps the files of programs.
    (name) =>
      !passed.has(name) && !/^(?:LC|XDG)_/.test(name) && !/^(?:https?|all|no)_proxy$/.test(name),
  );
  return { env: set, unset };
}

/** What is said of a tool that is not asked again in a run. */
const DOWN: Record<Out, string> = {
  limit: 'it was out of quota earlier in this run',
  account: 'its account was refused earlier in this run',
  service: 'its service did not answer earlier in this run',
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The answer that something was not done, and why. */
export const not = <Why extends string>(why: Why, detail: string | null = null) => ({
  ok: false as const,
  why,
  detail,
});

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

/** The names that a tool gives its counts of tokens. */
interface Counted {
  /** The counts that add up to what the model got new. */
  input: readonly string[];
  cached: string;
  output: string;
}

/**
 * What a job took, from what its tool printed about that. It is outside text like the answer. It goes
 * into the log, and into the counts that usage.ts keeps. A count that is no plain number counts as
 * nothing. Null when the tool named no count at all.
 */
export function usageOf(said: unknown, names: Counted): Usage | null {
  if (!isRecord(said)) return null;
  const count = (name: string) => {
    const value = said[name];
    return Number.isSafeInteger(value) && Number(value) > 0 ? Number(value) : 0;
  };
  const usage: Usage = {
    input: names.input.reduce((sum, name) => sum + count(name), 0),
    cached: count(names.cached),
    output: count(names.output),
  };
  return usage.input || usage.cached || usage.output ? usage : null;
}

const plain = (count: number) => count.toLocaleString('en-US');

/** What a job took, as the log says it. Empty when its tool did not say. */
const spent = (usage: Usage | null) =>
  usage
    ? `, ${plain(usage.input)} tokens in, ${plain(usage.cached)} cached, ${plain(usage.output)} out`
    : '';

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
 *
 * A model whose tool is known to have used up its limit is asked after the others. It is not left
 * out: what is known can be old, and that tool can be the only one that is left.
 *
 * What a job gets of an answer has no secret in it, by the rules of `redact`.
 *
 * A job that names a skill gets the guide of that skill in front of its request. The other files
 * of the skill are written into a folder for this job, when it has a tool that reads a file.
 *
 * A job that the owner stopped goes to no other model. It ends with `Stopped`, and what the
 * stopped model changed in the folder is left to the caller.
 */
export async function ask(job: Job, io: Io): Promise<Answer> {
  const named = typeof job.model === 'string' ? [job.model] : job.model;
  const empty = (model: string) => io.spent?.(engineFor(model)) === true;
  const models = [...named.filter((model) => !empty(model)), ...named.filter(empty)];
  let steppedUp = false;
  const tried: string[] = [];
  const skill = job.skill ? (io.skill?.(job.skill) ?? null) : null;
  let back: Restore | null = null;
  let lent: Lent | null = null;
  try {
    if (skill && Object.keys(skill.files).length && job.tools?.includes('Read')) {
      try {
        lent = lend(skill, io.lent);
      } catch (error) {
        io.log(
          `the other files of the skill ${skill.name} could not be written, so the job gets the guide alone: ${reason(error)}`,
        );
      }
    }
    // What a tool gets: the request with the guide, and the folder of the other files to read in.
    const given: Job = skill
      ? {
          ...job,
          prompt: guided(job.prompt, skill, lent?.folder ?? null),
          ...(lent ? { dirs: [...(job.dirs ?? []), lent.folder] } : {}),
        }
      : job;
    const guide = skill ? ` with the skill ${skill.name}` : '';
    if (io.keep && job.edit && job.cwd && models.length > 1) {
      back = await io.keep(job.cwd).catch((error: unknown) => {
        io.log(
          `the folder could not be remembered, so only the first model is asked: ${reason(error)}`,
        );
        return null;
      });
    }
    for (const [n, model] of models.entries()) {
      const engine = engineFor(model);
      // How long an answer took and what it took. Empty while the tool gave none.
      let took = '';
      let began = false;
      try {
        if (halted()) throw new Stopped();
        const why = io.down[engine] ?? (await io.unfit(engine, job));
        if (why) {
          tried.push(`${model}: ${why}`);
          continue;
        }
        if (halted()) throw new Stopped();
        reserveAttempt();
        const start = Date.now();
        began = true;
        const acts = io.onAction && ((action: Action) => io.onAction?.(engine, action));
        const said = await io.engines[engine]({
          ...given,
          model,
          ...(acts ? { acts } : {}),
        });
        const { usage, week } = said;
        io.onUsage?.(engine, usage);
        if (week) io.onWeek?.(engine, week);
        io.onSpent?.(engine, null);
        // Noted before the answer is judged: one that cannot be used took as much of the plan.
        took = `${Math.round((Date.now() - start) / 1000)}s${spent(usage)}`;
        const misfit = fits(job.schema, said.value);
        if (misfit) throw new Later(misfit);
        // A model can quote a key that it read. This is the one way out for an answer, so no job
        // can keep the key, show it or give it to the next AI.
        const value = redacted(said.value);
        const bad = job.check?.(value);
        if (bad) throw new Later(bad);
        io.log(`${model} answered${guide} in ${took}`);
        return { value, by: engine };
      } catch (error) {
        if (error instanceof AllowanceEnded) throw error;
        // A job that its tool began and did not end well took of the plan like one that did.
        // An answer that cannot be used was counted when it came.
        if (began && !took) io.onUsage?.(engine, (error instanceof Later && error.usage) || null);
        // A limit that is used up is one cause of a failure, and then the number counts most.
        if (error instanceof Later && error.week) io.onWeek?.(engine, error.week);
        // A tool that the Stop button ended has no answer, like one that failed. It did not
        // fail: no other model takes the job, and the tool is not marked as out.
        if (error instanceof Stopped || halted()) {
          io.log(`${model} was stopped${took ? `, after an answer in ${took}` : ''}`);
          throw error instanceof Stopped ? error : new Stopped();
        }
        const message = reason(error);
        tried.push(`${model}: ${message}`);
        if (error instanceof Later && error.out) {
          io.down[engine] = DOWN[error.out];
          // Without a time it is held for used up for a while, so that the next jobs of the same
          // work do not each try it first. A time that is known already stays.
          const until =
            error.until ??
            (error.out === 'limit' && !empty(model)
              ? new Date(Date.now() + REST).toISOString()
              : null);
          if (until) io.onSpent?.(engine, until);
        }
        // Only a returned answer that failed validation warrants another try on
        // that plan. Do not spend a second turn on timeouts or quota errors.
        const retry =
          typeof job.model !== 'string' && !job.edit && took && !steppedUp && stronger(model);
        if (retry) {
          models.splice(n + 1, 0, retry);
          steppedUp = true;
        }
        const next = models[n + 1];
        io.log(
          `${model} did not do the job (${message.replace(/\s+/g, ' ').slice(0, 240)})` +
            (took ? `, after an answer in ${took}` : '') +
            (next ? `. Asking ${next}` : ''),
        );
        if (job.edit) {
          // A second model is never let loose on a folder that a failed attempt left half edited.
          if (!back) break;
          await back();
          // The failed attempt could write into the files of the skill as well.
          lent?.again();
        }
      }
    }
  } finally {
    back?.done();
    lent?.done();
  }
  throw new Later(`No model did the job. ${tried.join(' | ').slice(0, 1200)}`);
}
